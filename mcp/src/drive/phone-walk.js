// Run 3 item 4: the phone walk, done by Leak Findr itself in the owner's own installed Chrome, Edge or Chromium, with nothing new to install.
// Why: the owner's Chrome window will not go below about 606 px, so the AI could never reach a real phone layout. aftrclick.com's own walker uses Playwright's Pixel 7 (412 x 915);
// here the same numbers are set through the browser's DevTools protocol (Node's built-in WebSocket and fetch, no new package).
// What it does: starts the browser HEADLESS with a fresh empty profile (no cookies, no sign-in, nothing of the owner's), sets a 412 x 915 phone screen, a phone user agent and touch,
// then walks home, collection, product, add to cart, cart, checkout start. At checkout it STOPS at the first place that asks for personal details or shows payment: it types nothing, clicks no pay button.
// It removes the one item it added (the store's own cart/clear endpoint) and closes the browser it started. It never touches another browser process.
// It returns rows in the closed shape of the store walk page (data/sources/store_walk.json) plus what it saw: load time, visible errors, whether the add to cart / checkout button is on the first screen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { scanPage } from './sources/store_walk.js';

export const PHONE = Object.freeze({ width: 412, height: 915, deviceScaleFactor: 2.625, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36', lang: 'en-IN' });
const STEPS = ['home', 'collection', 'product', 'cart', 'checkout'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---- finding the owner's browser (macOS, Windows, Linux). LEAK_FINDR_BROWSER names one explicitly.
export function browserCandidates({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  const out = [];
  if (env.LEAK_FINDR_BROWSER) out.push({ path: env.LEAK_FINDR_BROWSER, name: 'your browser' });
  if (platform === 'darwin') {
    for (const [app, bin, name] of [['Google Chrome', 'Google Chrome', 'Google Chrome'], ['Microsoft Edge', 'Microsoft Edge', 'Microsoft Edge'], ['Chromium', 'Chromium', 'Chromium'], ['Brave Browser', 'Brave Browser', 'Brave']]) {
      out.push({ path: `/Applications/${app}.app/Contents/MacOS/${bin}`, name }, { path: path.join(home, 'Applications', `${app}.app`, 'Contents', 'MacOS', bin), name });
    }
  } else if (platform === 'win32') {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    for (const r of roots) for (const [rel, name] of [['Google\\Chrome\\Application\\chrome.exe', 'Google Chrome'], ['Microsoft\\Edge\\Application\\msedge.exe', 'Microsoft Edge'], ['Chromium\\Application\\chrome.exe', 'Chromium']]) out.push({ path: path.win32.join(r, rel), name });
  } else {
    const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean).concat(['/usr/bin', '/usr/local/bin', '/snap/bin', '/opt/google/chrome']);
    for (const [bin, name] of [['google-chrome', 'Google Chrome'], ['google-chrome-stable', 'Google Chrome'], ['chromium', 'Chromium'], ['chromium-browser', 'Chromium'], ['microsoft-edge', 'Microsoft Edge'], ['microsoft-edge-stable', 'Microsoft Edge'], ['brave-browser', 'Brave']]) for (const d of dirs) out.push({ path: path.join(d, bin), name });
  }
  return out;
}
export function findBrowser(opts = {}, exists = p => { try { return fs.statSync(p).isFile(); } catch { return false; } }) {
  for (const c of browserCandidates(opts)) if (exists(c.path)) return c;
  return null;
}

// ---- the DevTools connection
class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = []; ws.addEventListener('message', ev => { let m; try { m = JSON.parse(String(ev.data)); } catch { return; } if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(m.error.message || 'cdp')) : res(m.result || {}); } else if (m.method) for (const l of this.listeners) l(m); }); ws.addEventListener('close', () => { for (const { rej } of this.pending.values()) rej(new Error('closed')); this.pending.clear(); }); }
  send(method, params = {}, sessionId) { const id = ++this.id; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 30000); }); }
  on(fn) { this.listeners.push(fn); }
  close() { try { this.ws.close(); } catch { /* closed */ } }
}

async function launch(binary, { timeoutMs = 20000 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lf-phonewalk-'));
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio', '--hide-scrollbars', `--window-size=${PHONE.width},${PHONE.height}`, ...(process.platform === 'linux' && typeof process.getuid === 'function' && process.getuid() === 0 ? ['--no-sandbox'] : []), 'about:blank'];      // a root user on Linux cannot start the browser sandboxed; nobody else gets the flag
  const proc = spawn(binary, args, { stdio: 'ignore', detached: false });
  let exited = false; proc.on('exit', () => { exited = true; }); proc.on('error', () => { exited = true; });
  const cleanup = () => { try { if (!exited) proc.kill('SIGKILL'); } catch { /* gone */ } try { if (dir.startsWith(os.tmpdir())) fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } };
  const file = path.join(dir, 'DevToolsActivePort'), t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (exited) { cleanup(); throw new Error('browser_exited'); }
    try { const [port, wsPath] = fs.readFileSync(file, 'utf8').split('\n'); if (port && wsPath) { return { port: Number(port), wsPath, cleanup, proc }; } } catch { /* not written yet */ }
    await sleep(150);
  }
  cleanup(); throw new Error('browser_timeout');
}

const connect = url => new Promise((res, rej) => { const ws = new WebSocket(url); const t = setTimeout(() => rej(new Error('ws_timeout')), 10000); ws.addEventListener('open', () => { clearTimeout(t); res(ws); }); ws.addEventListener('error', () => { clearTimeout(t); rej(new Error('ws_error')); }); });

// ---- page scripts (run inside the page, read-only except the one cart add and the cart clear)
const JS = {
  state: `(() => { const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const t = (document.body && document.body.innerText || '').slice(0, 4000);
    const errs = [...document.querySelectorAll('[role=alert],.error,.errors,.alert-error')].filter(e => vis(e) && (e.innerText || '').trim().length > 0 && !/^(optional)$/i.test(e.innerText.trim()));
    const bad = /^(404|page not found|not found|something went wrong|oops|this site can.t be reached)/i.test((document.title || '').trim()) || /^(404|page not found)/i.test(((document.querySelector('h1') || {}).innerText || '').trim());
    return JSON.stringify({ width: innerWidth, height: innerHeight, touch: navigator.maxTouchPoints > 0, title: document.title, url: location.href, errors: errs.length + (bad ? 1 : 0), bad, text: t.length }); })()`,
  links: `(() => { const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const a = [...document.querySelectorAll('a[href]')].filter(e => vis(e)).map(e => e.href).filter(h => { try { return new URL(h).origin === location.origin; } catch { return false; } });
    const pick = re => a.find(h => re.test(new URL(h).pathname));
    return JSON.stringify({ collection: pick(/^\\/collections\\/[^/]+\\/?$/) || null, product: pick(/^\\/(collections\\/[^/]+\\/)?products\\/[^/]+\\/?$/) || null }); })()`,
  product: `(async () => { const out = { price: null, available: null, variant: null };
    try { const p = location.pathname.replace(/\\/$/, '').replace(/^\\/collections\\/[^/]+/, ''); const r = await fetch(p + '.js', { credentials: 'same-origin' }); if (r.ok) { const j = await r.json(); const v = (j.variants || []).find(x => x.available) || (j.variants || [])[0]; out.available = !!(j.available); if (v) { out.price = v.price / 100; out.variant = v.id; } } } catch (e) {}
    if (out.price === null) { const m = document.querySelector('meta[property="product:price:amount"],meta[property="og:price:amount"]'); if (m) out.price = Number(m.content) || null; }
    const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const cands = [...document.querySelectorAll('form[action*="/cart/add"] [type=submit],button[name=add],[data-add-to-cart],button,input[type=submit]')].filter(e => vis(e) && (/add to (cart|bag|basket)|buy now|buy it now|^add$/i.test((e.innerText || e.value || '').trim()) || e.matches('form[action*="/cart/add"] [type=submit],button[name=add],[data-add-to-cart]')));
    const b = cands[0] || null; out.button = !!b; out.above = !!b && b.getBoundingClientRect().top < innerHeight && b.getBoundingClientRect().bottom > 0; if (b) { b.setAttribute('data-lf-add', '1'); }
    return JSON.stringify(out); })()`,
  click: sel => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return 'none'; e.scrollIntoView({block:'center'}); e.click(); return 'clicked'; })()`,
  cart: `(async () => { try { const r = await fetch('/cart.js', { credentials: 'same-origin' }); const j = await r.json(); const i = (j.items || [])[0]; return JSON.stringify({ count: j.item_count || 0, price: i ? i.final_price / 100 : null }); } catch (e) { return JSON.stringify({ count: -1, price: null }); } })()`,
  addByEndpoint: id => `(async () => { try { const r = await fetch('/cart/add.js', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ items: [{ id: ${Number(id) || 0}, quantity: 1 }] }) }); return r.ok ? 'ok' : 'no'; } catch (e) { return 'no'; } })()`,
  clear: `(async () => { try { await fetch('/cart/clear.js', { method: 'POST', credentials: 'same-origin' }); const r = await fetch('/cart.js', { credentials: 'same-origin' }); const j = await r.json(); return j.item_count === 0 ? 'emptied' : 'left'; } catch (e) { return 'unknown'; } })()`,
  logo: `(() => { const q = ['header img[class*=logo i]', 'header a[href="/"] img', 'header img[alt*=logo i]', 'img[class*=logo i]', 'header img']; for (const sel of q) { const e = document.querySelector(sel); if (e) { const u = e.currentSrc || e.src; if (u && /^https:/.test(u)) return u; } } return null; })()`,
  checkoutBtn: `(() => { const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const c = [...document.querySelectorAll('button[name=checkout],[name=checkout],a[href*="/checkout"],button,a')].filter(e => vis(e) && (e.matches('button[name=checkout],[name=checkout],a[href*="/checkout"]') || /^(check ?out|proceed to checkout|continue to checkout|place order)/i.test((e.innerText || '').trim())) && !/\\b(pay now|place order|complete order)\\b/i.test((e.innerText || '')));
    const b = c[0] || null; if (b) b.setAttribute('data-lf-checkout', '1'); return JSON.stringify({ found: !!b, above: !!b && b.getBoundingClientRect().top < innerHeight && b.getBoundingClientRect().bottom > 0 }); })()`,
  checkout: `(() => { const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const f = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea')].filter(vis);
    const first = f[0] || null; const desc = first ? [first.type, first.name, first.autocomplete, first.placeholder, first.getAttribute('aria-label'), first.id].join(' ').toLowerCase() : '';
    const t = (document.body && document.body.innerText || '');
    return JSON.stringify({ url: location.href, fields: f.length, firstPhone: /tel|phone|mobile/.test(desc), firstContact: !!first && !/tel|phone|mobile/.test(desc) && /(email|name|address|pin|postal|zip|city)/.test(desc), cod: /cash on delivery|\\bcod\\b/i.test(t), prepaid: /\\bupi\\b|credit card|debit card|net ?banking|prepaid|pay online|razorpay/i.test(t), text: t.length }); })()`
};

// ---- network events the page sent, by step (event names only; never a value)
const META_EV = { PageView: 'page_view', ViewContent: 'view_item', AddToCart: 'add_to_cart', InitiateCheckout: 'begin_checkout', AddPaymentInfo: 'add_payment_info' };
const GA_EV = new Set(['page_view', 'view_item_list', 'view_item', 'add_to_cart', 'view_cart', 'begin_checkout', 'add_payment_info']);
export function eventOfRequest(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const h = u.hostname;
  if (/(^|\.)facebook\.(com|net)$/.test(h) && /\/tr\/?$/.test(u.pathname)) { const e = META_EV[u.searchParams.get('ev')]; return e ? { tool: 'meta', event: e } : null; }
  if (/(^|\.)(google-analytics|analytics\.google)\.com$/.test(h) && /collect$/.test(u.pathname)) { const e = u.searchParams.get('en'); return e && GA_EV.has(e) ? { tool: 'ga4', event: e } : null; }
  if (/(googleadservices|doubleclick|googlesyndication)\.com$|(^|\.)google\.com$/.test(h) && /(conversion|ccm\/collect|1p-conversion)/.test(u.pathname)) { const e = u.searchParams.get('en'); return e && GA_EV.has(e) ? { tool: 'ads', event: e } : null; }
  return null;
}

// ---- the walk. opts.base is the store's origin (https in the product; a local http address in tests).
export async function walkPhone({ base, binary, browserName = 'your browser', timeoutMs = 20000, settleMs = 1200, launchFn = launch } = {}) {
  const t0 = Date.now(); const rows = [], notes = { cart_emptied: null, stopped_at: null }, events = new Map(), htmls = [];
  let L = null, cdp = null, sessionId = null, curStep = 'home';
  const outcomeRow = (step, o) => rows.push({ step_device: `${step}_phone`, ...o });
  try {
    L = await launchFn(binary, { timeoutMs });
    const ws = await connect(`ws://127.0.0.1:${L.port}${L.wsPath}`); cdp = new Cdp(ws);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    ({ sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true }));
    const S = (m, p) => cdp.send(m, p, sessionId);
    cdp.on(m => { if (m.sessionId !== sessionId || m.method !== 'Network.requestWillBeSent') return; const e = eventOfRequest(m.params?.request?.url || ''); if (e) { const k = `${e.event}|${curStep}`; const row = events.get(k) || { event: e.event, step: curStep, meta: 0, ga4: 0, ads: 0 }; row[e.tool]++; events.set(k, row); } });
    await S('Page.enable'); await S('Network.enable'); await S('Runtime.enable');
    await S('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height: PHONE.height, deviceScaleFactor: PHONE.deviceScaleFactor, mobile: true });
    await S('Emulation.setUserAgentOverride', { userAgent: PHONE.ua, acceptLanguage: PHONE.lang, platform: 'Linux armv81' });
    await S('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const ev = async (expr, awaitPromise = true) => { const r = await S('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true }); return r.result?.value; };
    const go = async url => {      // returns seconds to load, or null when the page did not load
      let done = false, status = 0; const off = m => { if (m.sessionId !== sessionId) return; if (m.method === 'Page.loadEventFired') done = true; if (m.method === 'Network.responseReceived' && m.params?.type === 'Document' && !status) status = m.params.response?.status || 0; }; cdp.on(off);
      const s = Date.now(); let nav; try { nav = await S('Page.navigate', { url }); } catch { return { sec: null, error: true }; }
      while (!done && Date.now() - s < timeoutMs) await sleep(100);
      const sec = done ? (Date.now() - s) / 1000 : null; if (done) await sleep(settleMs); cdp.listeners = cdp.listeners.filter(l => l !== off);
      return { sec, status, error: !!nav.errorText || sec === null || status >= 400, errorText: nav.errorText || null };      // an address the store answers with 404 or 500 is an error even when the page draws something
    };
    const info = async () => { try { return JSON.parse(await ev(JS.state)); } catch { return null; } };
    const keepHtml = async () => { try { const h = await ev('document.documentElement.outerHTML'); if (typeof h === 'string') htmls.push(h.slice(0, 600000)); } catch { /* skip */ } };
    const fail = (step, outcome) => { outcomeRow(step, { outcome }); notes.stopped_at = notes.stopped_at || step; for (const s of STEPS.slice(STEPS.indexOf(step) + 1)) outcomeRow(s, { outcome: 'not_reached' }); };
    const row = (step, g, i, extra = {}) => ({ outcome: 'ok', ...(g.sec !== null ? { load_seconds: Math.round(g.sec * 10) / 10 } : {}), visible_errors: i ? i.errors : 0, ...extra });

    // home
    curStep = 'home'; let g = await go(base + '/'); let i = await info();
    if (g.error || !i || i.bad) { fail('home', g.error ? 'page_error' : 'page_error'); return finish(); }
    await keepHtml(); outcomeRow('home', row('home', g, i));
    notes.width = i.width; notes.touch = !!i.touch; try { notes.logo_url = (await ev(JS.logo)) || null; } catch { notes.logo_url = null; } const links = JSON.parse(await ev(JS.links));
    // collection
    curStep = 'collection'; g = await go(links.collection || base + '/collections/all'); i = await info();
    let cl = links;      // a collection page that does not open is a finding, and the walk goes on to the product from the home page
    if (g.error || !i || i.bad) outcomeRow('collection', { outcome: 'link_broken', visible_errors: i ? i.errors : 0 }); else { outcomeRow('collection', row('collection', g, i)); cl = JSON.parse(await ev(JS.links)); }
    // product
    curStep = 'product'; const productUrl = cl.product || links.product;
    if (!productUrl) { fail('product', 'not_reached'); return finish(); }
    g = await go(productUrl); i = await info();
    if (g.error || !i || i.bad) { fail('product', 'link_broken'); return finish(); }
    await keepHtml(); const pr = JSON.parse(await ev(JS.product));
    if (pr.available === false) { outcomeRow('product', row('product', g, i, { outcome: 'out_of_stock', stock: 'out_of_stock', ...(pr.price !== null ? { price_shown: pr.price } : {}), add_to_cart_visible: pr.above })); notes.stopped_at = 'product'; for (const s of ['cart', 'checkout']) outcomeRow(s, { outcome: 'not_reached' }); return finish(); }
    outcomeRow('product', row('product', g, i, { stock: pr.available === true ? 'in_stock' : 'not_shown', ...(pr.price !== null ? { price_shown: pr.price } : {}), add_to_cart_visible: !!pr.above }));
    // add to cart (one click, quantity one); if the button did not do it, the store's own add endpoint does the same
    curStep = 'cart'; let cart = JSON.parse(await ev(JS.cart));
    if (pr.button) { await ev(JS.click('[data-lf-add="1"]'), false); await sleep(2500); cart = JSON.parse(await ev(JS.cart)); }
    if (cart.count < 1 && pr.variant) { await ev(JS.addByEndpoint(pr.variant)); await sleep(500); cart = JSON.parse(await ev(JS.cart)); notes.added_by_endpoint = cart.count >= 1; }
    if (cart.count < 1) { fail('cart', 'page_error'); return finish(); }
    // cart
    g = await go(base + '/cart'); i = await info(); cart = JSON.parse(await ev(JS.cart));
    if (g.error || !i || i.bad) { fail('cart', 'page_error'); return finish(); }
    const cb = JSON.parse(await ev(JS.checkoutBtn));
    outcomeRow('cart', row('cart', g, i, { ...(cart.price !== null ? { price_shown: cart.price } : {}), checkout_button_visible: cb.above }));
    // checkout start: click the store's own checkout button, or open /checkout. Nothing is typed; no pay button is ever clicked.
    curStep = 'checkout'; const before = Date.now();
    if (cb.found) { await ev(JS.click('[data-lf-checkout="1"]'), false); } else { await go(base + '/checkout'); }
    let c = null, tries = 0; await sleep(1500);
    while (tries++ < 8) { try { c = JSON.parse(await ev(JS.checkout)); } catch { c = null; } if (c && (c.fields > 0 || c.cod || c.prepaid)) break; await sleep(1000); }
    const sec = (Date.now() - before) / 1000; i = await info();
    if (!c || !/checkout|checkouts|pay|order/i.test(c.url || '')) { outcomeRow('checkout', { outcome: 'not_reached', load_seconds: Math.round(sec * 10) / 10, visible_errors: i ? i.errors : 0 }); notes.stopped_at = 'checkout'; return finish(); }
    const payShown = c.cod || c.prepaid;
    const outcome = payShown && !c.firstPhone && !c.firstContact ? 'ok' : c.firstPhone ? 'asks_phone' : c.firstContact ? 'asks_contact' : 'ok';
    outcomeRow('checkout', { outcome, load_seconds: Math.round(sec * 10) / 10, visible_errors: i ? i.errors : 0, ...(payShown ? { cod_offered: !!c.cod, prepaid_offered: !!c.prepaid } : {}) });
    notes.payment_step_reached = outcome === 'ok' && payShown; notes.stopped_at = notes.stopped_at || 'checkout';
    return finish();
  } catch (e) {
    notes.error = String(e && e.message || e).slice(0, 60);
    return finish(true);
  }

  async function finish(crashed = false) {
    // empty the cart: the one removal allowed. Done from the store's own page, then the browser is closed.
    if (cdp && sessionId) { try { const S = (m, p) => cdp.send(m, p, sessionId); await S('Page.navigate', { url: base + '/' }); await sleep(1200); const r = await S('Runtime.evaluate', { expression: JS.clear, awaitPromise: true, returnByValue: true }); notes.cart_emptied = r.result?.value || 'unknown'; } catch { notes.cart_emptied = 'unknown'; } }
    try { if (cdp) await cdp.send('Browser.close'); } catch { /* the kill below covers it */ }
    try { cdp?.close(); } catch { /* closed */ }
    try { L?.cleanup(); } catch { /* best effort */ }
    for (const s of STEPS) if (!rows.some(r => r.step_device === `${s}_phone`)) rows.push({ step_device: `${s}_phone`, outcome: 'not_reached' });
    rows.sort((a, b) => STEPS.indexOf(a.step_device.replace(/_phone$/, '')) - STEPS.indexOf(b.step_device.replace(/_phone$/, '')));
    const scans = htmls.map(h => scanPage(h)); const ids = []; const seen = new Set(); for (const s of scans) for (const x of s.ids) { const k = x.kind + x.id_tail; if (!seen.has(k)) { seen.add(k); ids.push({ ...x, seen_on_phone: true }); } }
    const store = scans.find(s => s.store) ? scans.map(s => s.store).find(Boolean) : null;
    const evRows = new Map(); for (const e of events.values()) { const r = evRows.get(e.event) || { event: e.event, meta_phone: 0, ga4_phone: 0, ads_phone: 0 }; r.meta_phone += e.meta; r.ga4_phone += e.ga4; r.ads_phone += e.ads; evRows.set(e.event, r); }
    return { ok: !crashed && rows.some(r => r.outcome !== 'not_reached'), crashed, method: 'headless_browser', browser: browserName, viewport: { width: PHONE.width, height: PHONE.height }, seconds: Math.round((Date.now() - t0) / 1000), rows, events: [...evRows.values()], tracking_ids: ids, logo_url: notes.logo_url || null, store: store ? { platform: store.platform, ...(store.currency ? { currency: store.currency } : {}) } : null, notes };
  }
}

// ---- the tool: a store domain in, a closed result out. Only a public store domain is accepted (no address, no port, no local name).
export const STORE_DOMAIN = /^(?=.{4,80}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,23}$/;
export const cleanDomain = v => { const s = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); return STORE_DOMAIN.test(s) && !/(^|\.)(localhost|local|internal|lan|home|corp|test|invalid|example)$/.test(s) ? s : null; };

export async function runPhoneWalk({ store, env = process.env, platform = process.platform, exists, walk = walkPhone, base = null } = {}) {
  const domain = cleanDomain(store); if (!domain && !base) return { ok: false, reason: 'bad_domain' };
  const b = findBrowser({ platform, env }, exists);
  if (!b) return { ok: false, reason: 'no_browser', domain };
  try { const r = await walk({ base: base || `https://${domain}`, binary: b.path, browserName: b.name }); return { ...r, domain }; } catch (e) { return { ok: false, reason: 'launch_failed', detail: String(e && e.message || e).slice(0, 60), domain, browser: b.name }; }
}
