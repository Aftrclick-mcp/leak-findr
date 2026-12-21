// Run 3 item 11: the store's own logo and name for the top of the report.
// Leak Findr fetches the store's PUBLIC home page itself (https only, no cookies, no sign-in, a size and time limit) and takes the logo in this order:
//   1 the header logo image (Shopify themes: an img inside the header, class names with "logo", or the img inside the link to "/")
//   2 og:image, only when its address says logo
//   3 apple-touch-icon, then the favicon, whichever is largest
// The image is downloaded here (png, jpeg, webp or svg; under 300 KB; the file's own first bytes must match its type) and inlined as a data: address, so the report page makes no request of its own.
// An svg with a script, an event handler, an external reference or an embedded image is refused. If both routes fail the report keeps the initial letter, and the reason is written in "What we saw".
const MAX_HTML = 1_500_000, MAX_IMG = 300 * 1024, TIMEOUT = 8000;
const UA = 'Mozilla/5.0 (compatible; LeakFindr; +https://aftrclick.com)';
const strip = h => String(h || '').toLowerCase().replace(/^www\./, '');
const sameSite = (a, b) => { const x = strip(a), y = strip(b); return x === y || x.endsWith('.' + y) || y.endsWith('.' + x); };
const cdnOk = h => /(^|\.)cdn\.shopify\.com$|(^|\.)shopifycdn\.com$|(^|\.)shopify\.com$/.test(h);

async function limited(fetchFn, url, { max, accept, signal }) {
  const r = await fetchFn(url, { redirect: 'follow', credentials: 'omit', headers: { 'user-agent': UA, accept, 'accept-language': 'en-IN,en;q=0.8' }, signal });
  if (!r.ok) return { fail: 'status_' + r.status };
  const type = String(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const reader = r.body?.getReader?.(); const chunks = []; let n = 0;
  if (reader) { for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > max) { try { await reader.cancel(); } catch { /* done */ } return { fail: 'too_big' }; } chunks.push(value); } }
  else { const b = new Uint8Array(await r.arrayBuffer()); if (b.length > max) return { fail: 'too_big' }; chunks.push(b); n = b.length; }
  return { type, bytes: Buffer.concat(chunks.map(c => Buffer.from(c))), url: r.url || url };
}

const attrs = tag => { const o = {}; for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) o[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? ''; return o; };
const firstSrc = a => { const s = a.src || a['data-src'] || ''; if (s && !/^data:/.test(s)) return s; const set = a.srcset || a['data-srcset'] || ''; const c = set.split(',').map(x => x.trim().split(/\s+/)[0]).filter(Boolean); return c.length ? c[c.length - 1] : ''; };

// Pure: from the home page's HTML, the ordered list of logo candidates and the store's name.
export function logoCandidates(html) {
  const h = String(html || ''), out = [];
  const head = (/<header[\s\S]*?<\/header>/i.exec(h) || [''])[0].slice(0, 120000);
  const imgs = [...head.matchAll(/<img\b[^>]*>/gi)].map(m => { const a = attrs(m[0]), at = head.lastIndexOf('<a', m.index), anchor = at >= 0 ? attrs((/<a\b[^>]*>/i.exec(head.slice(at)) || [''])[0]) : {}; const inHome = at >= 0 && head.indexOf('</a>', at) > m.index && /^(\/|https?:\/\/[^/]+\/?)$/.test(anchor.href || ''); const cls = (a.class || '') + ' ' + (a.id || ''); const src = firstSrc(a); let score = 0; if (/logo/i.test(cls)) score += 3; if (/logo/i.test(src)) score += 2; if (/logo/i.test(a.alt || '')) score += 1; if (inHome) score += 2; return { src, score, kind: 'header' }; }).filter(x => x.src && x.score > 0).sort((p, q) => q.score - p.score);
  for (const i of imgs) out.push({ url: i.src, kind: 'header logo' });
  const og = /<meta\b[^>]*property=["']og:image["'][^>]*>/i.exec(h); if (og) { const u = attrs(og[0]).content || ''; if (/logo/i.test(u)) out.push({ url: u, kind: 'og:image' }); }
  const links = [...h.matchAll(/<link\b[^>]*>/gi)].map(m => attrs(m[0])).filter(a => /icon/i.test(a.rel || '') && a.href);
  const size = a => Number(String(a.sizes || '').split(/[x ]/i)[0]) || 0;
  for (const a of links.filter(a => /apple-touch-icon/i.test(a.rel)).sort((p, q) => size(q) - size(p))) out.push({ url: a.href, kind: 'apple-touch-icon' });
  for (const a of links.filter(a => !/apple-touch-icon/i.test(a.rel)).sort((p, q) => size(q) - size(p))) out.push({ url: a.href, kind: 'favicon' });
  const site = /<meta\b[^>]*property=["']og:site_name["'][^>]*>/i.exec(h); let name = site ? (attrs(site[0]).content || '') : '';
  // critic r1: no og:site_name means no name from here (a page title ends in a tagline as often as a name); the report then uses the store name the walk confirmed
  name = name.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim().slice(0, 60);
  return { candidates: out, name: /^[\p{L}\p{N} .,'&()\u2019-]{1,60}$/u.test(name) ? name : '' };
}

// Pure: is this svg safe to put on the page? (the report's own policy also blocks scripts; this keeps the file itself clean)
export function svgSafe(text) {
  const t = String(text || '');
  if (!/<svg[\s>]/i.test(t)) return false;
  return !/<\s*(script|foreignObject|iframe|object|embed|audio|video|animate|set|image)\b|\son[a-z]+\s*=|javascript:|data:text|<!ENTITY|<!DOCTYPE[^>]*\[|@import|(href|src)\s*=\s*["']\s*(https?:)?\/\//i.test(t);
}
const magic = (b, type) => (type === 'image/png' ? b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 : type === 'image/jpeg' ? b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff : type === 'image/webp' ? b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' : type === 'image/svg+xml' ? svgSafe(b.toString('utf8')) : false);
const TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']);
const guessType = (type, url) => (TYPES.has(type) ? type : (type === 'application/octet-stream' || type === '' || type === 'binary/octet-stream') ? ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' })[(/\.(png|jpe?g|webp|svg)(?:[?#]|$)/i.exec(url) || [])[1]?.toLowerCase().replace('jpg', 'jpeg')] || null : null);

async function takeImage(fetchFn, url, host, signal) {
  let u; try { u = new URL(url); } catch { return { fail: 'bad_address' }; }
  if (u.protocol !== 'https:') return { fail: 'not_https' };
  if (!sameSite(u.hostname, host) && !cdnOk(u.hostname)) return { fail: 'other_host' };
  const r = await limited(fetchFn, u.href, { max: MAX_IMG, accept: 'image/png,image/jpeg,image/webp,image/svg+xml,*/*;q=0.1', signal });
  if (r.fail) return r;
  const fin = new URL(r.url); if (fin.protocol !== 'https:' || (!sameSite(fin.hostname, host) && !cdnOk(fin.hostname))) return { fail: 'other_host' };
  const type = guessType(r.type, r.url); if (!type) return { fail: 'not_an_image' };
  if (!magic(r.bytes, type)) return { fail: type === 'image/svg+xml' ? 'unsafe_svg' : 'not_an_image' };
  return { dataUri: `data:${type};base64,${r.bytes.toString('base64')}` };
}

// domain in; { name, dataUri, reason } out. Never throws. fetchFn is injectable for tests.
export async function fetchStoreIdentity(domain, { fetchFn = globalThis.fetch, extraLogoUrl = null } = {}) {
  const res = { name: '', dataUri: null, reason: null };
  if (!domain || typeof fetchFn !== 'function') return { ...res, reason: 'no_address' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT * 3);
  try {
    let page = null;
    try { page = await limited(fetchFn, `https://${domain}/`, { max: MAX_HTML, accept: 'text/html,*/*;q=0.5', signal: ctl.signal }); } catch { page = { fail: 'unreachable' }; }
    let host = domain;
    if (!page.fail) {
      const fin = new URL(page.url); host = fin.hostname;
      if (fin.protocol !== 'https:' || (!sameSite(fin.hostname, domain) && !/\.myshopify\.com$/.test(domain))) page = { fail: 'redirected_elsewhere' };
    }
    const tried = [];
    if (!page.fail) {
      const { candidates, name } = logoCandidates(page.bytes.toString('utf8')); res.name = name;
      for (const c of candidates.slice(0, 6)) {
        let abs; try { abs = new URL(c.url, page.url).href; } catch { continue; }
        let r; try { r = await takeImage(fetchFn, abs, host, ctl.signal); } catch { r = { fail: 'unreachable' }; }
        if (r.dataUri) return { ...res, dataUri: r.dataUri, source: c.kind };
        tried.push(r.fail);
      }
      if (!candidates.length) tried.push('no_logo_on_page');
    } else tried.push('page_' + page.fail);
    if (extraLogoUrl) { let r; try { r = await takeImage(fetchFn, extraLogoUrl, host, ctl.signal); } catch { r = { fail: 'unreachable' }; } if (r.dataUri) return { ...res, dataUri: r.dataUri, source: 'walk logo' }; tried.push('walk_' + r.fail); }
    return { ...res, reason: [...new Set(tried)].join(', ') || 'no_logo' };
  } catch { return { ...res, reason: 'unreachable' }; } finally { clearTimeout(timer); }
}
export const logoReasonWords = reason => String(reason || '').split(', ').map(x => ({ no_logo_on_page: 'the home page shows no logo image', page_unreachable: 'the home page did not answer', page_redirected_elsewhere: 'the home page sends visitors to another site', unreachable: 'the logo address did not answer', not_https: 'the logo is not served over https', other_host: 'the logo is on an address that is not the store\'s or its image host', too_big: 'the logo file is over 300 KB', not_an_image: 'the logo file is not a png, jpeg, webp or svg image', unsafe_svg: 'the logo is an svg with scripts or outside references', bad_address: 'the logo address is not valid', no_address: 'the store address was not known', no_logo: 'no logo was found' })[x] || x.replace(/_/g, ' ')).join('; ');
