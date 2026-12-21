// Tag Manager file route (addendum 4, section 4): the container export JSON, parsed by code only. Kept: counts and flags. Never kept or returned: tag code, names, trigger names, IDs (a tag's text is only searched for marks).
// Which tag reaches GA4, Meta or Google Ads is judged from the tag's type (data file `file.detect`) and, for a custom HTML tag, from fixed marks in its code. Paused tags are counted apart and never counted as reaching a tool.
import { key } from './tracking-util.js';

export const extensions = /\.json$/i;
const MAX = 2_000_000;
const arr = v => (Array.isArray(v) ? v : []);
const str = v => (typeof v === 'string' ? v : '');
// every string value of a tag's parameters (code, event names), flattened; searched, never returned
function texts(o, out = [], depth = 0) {
  if (depth > 6) return out;
  if (typeof o === 'string') out.push(o); else if (Array.isArray(o)) o.forEach(x => texts(x, out, depth + 1)); else if (o && typeof o === 'object') Object.values(o).forEach(x => texts(x, out, depth + 1));
  return out;
}
export function classify(text, { def }) {
  const det = def?.file?.detect; if (!det) return { fail: 'broken' };
  if (typeof text !== 'string' || text.length > MAX) return { fail: 'broken' };
  let j; try { j = JSON.parse(text); } catch { return { fail: 'wrong' }; }
  const cv = j && j.containerVersion; if (!cv || typeof cv !== 'object' || !Array.isArray(cv.tag)) return { fail: 'wrong' };
  const version = Number(cv.containerVersionId); if (!Number.isInteger(version) || version < 0 || version > 9999999) return { fail: 'broken' };
  const account = key(cv.container && cv.container.name) || null;
  const trig = new Map(arr(cv.trigger).map(t => [str(t.triggerId), key(t.name) + ' ' + texts(t.customEventFilter).map(key).join(' ')]));
  const has = (marks, hay) => marks.some(m => hay.includes(key(m)));
  const f = { file_version: version, file_tag_count: cv.tag.length, tags_paused: 0, tags_other: 0, tags_ga4: 0, tags_meta: 0, tags_ads: 0, purchase_dupes: 0 };
  for (const g of ['purchase', 'checkout', 'cart']) for (const d of ['ga4', 'meta', 'ads']) f[`${g}_${d}`] = 0;
  for (const t of cv.tag) {
    const type = str(t.type).toLowerCase(), code = texts(t.parameter).join(' ');
    const dest = det.ga4_types.includes(type) || (type === 'html' && /gtag\(|G-[A-Z0-9]{6,}/.test(code)) ? 'ga4'
      : det.ads_types.includes(type) || (type === 'html' && /AW-\d{6,}/.test(code)) ? 'ads'
      : type === 'html' && /fbq\(/.test(code) ? 'meta' : null;
    if (t.paused === true) { f.tags_paused++; continue; }
    if (dest) f['tags_' + dest]++; else f.tags_other++;
    const hay = key(t.name) + ' ' + key(type) + ' ' + arr(t.firingTriggerId).map(id => trig.get(str(id)) || '').join(' ') + ' ' + texts(t.parameter).map(key).join(' ');
    // the destination of a tag we cannot place (a vendor's own script) counts to none of the three
    if (dest && has(det.purchase, hay)) f[`purchase_${dest}`]++;
    if (dest && has(det.checkout, hay)) f[`checkout_${dest}`]++;
    if (dest && has(det.cart, hay)) f[`cart_${dest}`]++;
  }
  f.purchase_dupes = ['ga4', 'meta', 'ads'].filter(d => f[`purchase_${d}`] > 1).length;
  // Step 1: the tracking IDs written inside Custom HTML tags. Only the kind and the last four characters leave this module (a pixel ID is a long run of digits and is never kept whole).
  const seen = new Set(), ids = [];
  for (const t of cv.tag) {
    if (str(t.type).toLowerCase() !== 'html') continue;
    const code = texts(t.parameter).join(' ');
    const found = [['GA4 measurement', /G-[A-Z0-9]{6,12}/g], ['Google Ads', /AW-\d{6,12}/g], ['Meta pixel', /fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{10,20})/g]];
    for (const [kind, re] of found) for (const m of code.matchAll(re)) {
      const tail = String(m[1] || m[0]).replace(/[^A-Za-z0-9]/g, '').slice(-4), k = kind + tail;
      if (tail.length === 4 && !seen.has(k) && ids.length < 20) { seen.add(k); ids.push({ id_tail: tail, kind }); }
    }
  }
  return { ok: true, account, figures: f, lists: ids.length ? { ids_in_html: ids } : {} };
}
