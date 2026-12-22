// "What we saw" (slice A, L162, L163): for every source that was read, what its reader kept, with no second source needed.
// Plain code. Every sentence comes from data/observations.wording.json (PROPOSED; source tree only, so a packaged build prints none of it).
// Only figures and rows a reader already validated against its data file are used: no name, no address, no personal data. A campaign's cleaned name is never printed.
// Every line ends with the label of the figure(s) it rests on. A figure or list no specific line used is still printed by the generic lines, so nothing a reader kept is dropped.
import fs from 'node:fs';
import { inr, dayMonth, addDays, daysBetween } from '../money.js';
import { countedOrders, leftOutText } from './orders-rule.js';

let OW = null;
try { OW = JSON.parse(fs.readFileSync(new URL('./data/observations.wording.json', import.meta.url), 'utf8')); } catch { OW = null; }
export const OBS_WORDING = OW;

const fmt = (t, vars) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
const n0 = v => Number(v).toLocaleString('en-IN');
const n1 = v => (Math.round(v * 10) / 10).toLocaleString('en-IN');
const money = v => '\u20b9' + inr(Math.round(v));
const ORDER = ['unconfirmed', 'partial', 'owner_unverified', 'seen_once', 'matched', 'file', 'owner'];      // weakest first: a line takes the weakest label of what it rests on
const human = s => String(s).replace(/_/g, ' ');

// One source's observations: a builder that remembers which figures and lists a line used, so the generic lines can print the rest.
function make(view) {
  const used = new Set(), out = [];
  const fig = n => (view.figures[n] ? (used.add('f:' + n), view.figures[n]) : null);
  const list = pid => (view.lists[pid] ? (used.add('l:' + pid), view.lists[pid]) : null);
  const labelOf = items => {
    const ls = items.filter(Boolean).map(x => (x.label === 'partial' ? 'partial' : x.label));
    const w = ORDER.find(l => ls.includes(l)) || ls[0] || 'seen_once';
    if (w === 'partial') { const p = items.find(x => x && x.label === 'partial'); return p.of ? fmt(OW.label.partial, { n: p.n, of: p.of }) : fmt(OW.label.partial_open, { n: p.n }); }
    return OW.label[w] || w;
  };
  const roundedNote = items => (items.some(x => x && x.rounded) ? OW.label.rounded_note : '');
  const say = (text, ...items) => { if (text) out.push(fmt(OW.line, { text, label: labelOf(items) + roundedNote(items) })); };
  return { view, used, out, fig, list, say };
}

const num = v => Number(v) || 0;
const sum = (rows, k) => rows.reduce((t, r) => t + num(r[k]), 0);
const count = (rows, k) => { const m = new Map(); for (const r of rows) m.set(r[k], (m.get(r[k]) || 0) + 1); return m; };
const listOf = m => [...m].map(([k, v]) => `${String(k).toLowerCase()} ${v}`).join(', ');
const ageDays = a => { const m = /^(\d+) (\w+?)s? ago$/.exec(String(a)); if (!m) return null; const u = m[2]; return u === 'minute' ? 0 : u === 'hour' ? 0 : u === 'day' ? +m[1] : u === 'week' ? 7 * m[1] : u === 'month' ? 30 * m[1] : null; };

// ---- Shopify (read by the legacy reader: orders sit in tool memory)
export function shopifyLines(memory, view) {
  const S = make(view), W = OW.shopify, sh = memory?.sources?.shopify;
  const rows = memory?.data?.shopifyRows || [];
  const eng = view.figures;
  const label = sh?.via === 'file' ? 'file' : (sh && sh.countChecked ? 'matched' : 'seen_once');
  const item = { label };
  if (rows.length) {
    const live = countedOrders(rows), days = live.map(r => r.created).sort();
    const from = memory.store?.window?.from || days[0], to = memory.store?.window?.to || days[days.length - 1];
    if (live.length) {
      const span = Math.max(1, daysBetween(from, to) + 1);
      S.say(fmt(W.orders, { n: n0(live.length), left: leftOutText(rows), from: dayMonth(from), to: dayMonth(to), perday: n1(live.length / span) }), item);
      // week by week (weeks start on Monday), each divided by the days of that week inside the dates read
      const monday = d => { const w = new Date(Date.parse(d + 'T00:00:00Z')).getUTCDay(); return addDays(d, -((w + 6) % 7)); };
      const wk = new Map(); for (const r of live) { const k = monday(r.created); wk.set(k, (wk.get(k) || 0) + 1); }
      const items = [...wk].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, c]) => { const a = k < from ? from : k, b = addDays(k, 6) > to ? to : addDays(k, 6); return `${dayMonth(k)} ${n1(c / Math.max(1, daysBetween(a, b) + 1))}`; });
      S.say(fmt(W.weeks, { list: items.join(', ') }), item);
      const st = count(live, 'financial'); S.say(fmt(W.status, { list: [...st].map(([k, v]) => `${human(k)} ${v}`).join(', ') }), item);
      const cod = live.filter(r => r.payment === 'cod').length, pre = live.filter(r => r.payment === 'prepaid').length, unk = live.length - cod - pre;
       if (cod + pre > 0) { S.say(fmt(W.pay, { cod: n0(cod), prepaid: n0(pre), unknown: unk ? fmt(W.pay_unknown, { n: unk }) : '' }), item); S.used.add('f:file_cod_orders'); S.used.add('f:file_prepaid_orders'); }      // same facts as the file's own counts: said once
      const rto = live.filter(r => r.rto_tag === true).length; if (rows.some(r => 'rto_tag' in r)) S.say(fmt(W.rto, { n: rto }), item);
      const unsent = live.filter(r => r.fulfillment === 'unfulfilled').length; S.say(fmt(W.unsent, { n: unsent }), item);
      const total = sum(live, 'total'); if (total > 0) S.say(fmt(W.value, { amount: money(total) }), item);
    }
  }
  const a = S.fig('shop_capi_on'), b = S.fig('shop_pixel_on');
  if (a || b) S.say(fmt(W.capi, { state: a ? (a.value ? 'on' : 'off') : 'not shown', pixel: b ? (b.value ? 'on' : 'off') : 'not shown' }), a, b);
  return S;
}

// ---- Meta events (screen only)
function metaEventsLines(view) {
  const S = make(view), W = OW.meta_events;
  const ev = S.list('events');
  if (ev) {
    for (const r of ev.rows) {
      const q = r.emq !== undefined ? (r.rating ? fmt(W.quality, { emq: r.emq, rating: r.rating.toLowerCase() }) : fmt(W.quality_plain, { emq: r.emq })) : '';
      S.say(fmt(W.event, { event: r.event, received: n0(r.received), last: r.last_received, status: String(r.status).toLowerCase(), quality: q }), ev);
    }
    const quiet = ev.rows.filter(r => r.status !== 'Active').map(r => `${r.event} (${r.last_received})`);
    if (quiet.length) S.say(fmt(W.stopped, { list: quiet.join(', ') }), ev);
  }
  const days = S.list('event_days');
  if (days && days.rows.length) {
    const rows = [...days.rows].sort((a, b) => (a.date < b.date ? -1 : 1)), half = Math.floor(rows.length / 2), last = rows[rows.length - 1].date;
    for (const col of ['page_view', 'view_content', 'add_to_cart', 'initiate_checkout', 'purchase']) {
      const have = rows.filter(r => col in r); if (have.length < 2) continue;
      const mid = Math.floor(have.length / 2), a = have.slice(0, mid), b = have.slice(mid);
      const fa = sum(a, col) / a.length, fb = sum(b, col) / b.length;
      const dir = fb < fa * 0.8 ? W.dir_falling : fb > fa * 1.2 ? W.dir_rising : W.dir_steady;
      S.say(fmt(W.trend, { event: human(col), first: n1(fa), second: n1(fb), dir }), days);
      const lastDay = [...have].reverse().find(r => num(r[col]) > 0);
      if (lastDay && lastDay.date < last) S.say(fmt(W.stops, { event: human(col), day: dayMonth(lastDay.date) }), days);
    }
    void half;
  }
  for (const r of (S.list('datasets')?.rows || [])) S.say(fmt(W.dataset, { integration: String(r.integration), n: n0(r.events_28d), warn: r.warning ? W.warn : '' }), view.lists.datasets);
  const pe = S.fig('purchase_emq'); S.fig('purchase_emq_events');
  if (pe) S.say(fmt(W.purchase_quality, { emq: pe.value }), pe);
  const dw = S.fig('dedup_warning'); if (dw) S.say(dw.value ? W.dedup : W.dedup_no, dw);
  const dp = S.fig('dedup_percent'); if (dp) S.say(fmt(W.dedup_pct, { pct: dp.value }), dp);
  const bs = S.fig('browser_share'), ss = S.fig('server_share'); if (bs && ss) S.say(fmt(W.shares, { browser: bs.value, server: ss.value }), bs, ss);
  const fb = S.fig('fbc_missing'); if (fb) S.say(fb.value ? W.fbc : '', fb);
  const dm = S.list('domains'); if (dm) S.say(fmt(W.domain, { verified: dm.rows.filter(r => r.verified).length, n: dm.rows.length }), dm);
  const ci = S.fig('catalog_items'), ce = S.fig('catalog_errors'); if (ci && ce) S.say(fmt(W.catalog, { items: n0(ci.value), errors: n0(ce.value) }), ci, ce);
  return S;
}

// ---- Tag Manager (screen and file)
function tagManagerLines(view) {
  const S = make(view), W = OW.tag_manager;
  const v = S.fig('live_version') || S.fig('file_version'), up = S.fig('unpublished_changes');
  if (v) S.say(fmt(W.version, { v: v.value, unpub: up && up.value ? fmt(W.unpub, { n: up.value }) : '' }), v, up);
  const tc = S.fig('tag_count') || S.fig('file_tag_count'); if (tc) S.say(fmt(W.tags, { n: tc.value }), tc);
  const parts = [['ga4', 'screen_tags_ga4', 'tags_ga4'], ['ads', 'screen_tags_ads', 'tags_ads'], ['meta', 'screen_tags_meta', 'tags_meta'], ['other', 'screen_tags_other', 'tags_other'], ['paused', null, 'tags_paused']];
  const got = parts.map(([k, a, b]) => [k, (a && S.fig(a)) || S.fig(b)]).filter(([, f]) => f);
  if (got.length) S.say(fmt(W.dest, { list: got.map(([k, f]) => fmt(W.dest_item, { n: f.value, name: W.dest_names[k] })).join(', ') }), ...got.map(([, f]) => f));
  for (const [g, key] of [['purchase', 'purchase'], ['checkout', 'checkout'], ['cart', 'cart']]) {
    const fs_ = ['ga4', 'meta', 'ads'].map(d => [d, S.fig(`${g}_${d}`)]).filter(([, f]) => f);
    if (!fs_.length) continue;
    const have = fs_.filter(([, f]) => f.value > 0).map(([d, f]) => `${f.value} ${W.dest_names[d]}`);
    S.say(fmt(W[key], { list: have.length ? have.join(', ') : W.none_dest }), ...fs_.map(([, f]) => f));
  }
  const dd = S.fig('purchase_dupes'); if (dd && dd.value > 0) S.say(fmt(W.dupes, { n: dd.value }), dd);
  const ct = S.fig('containers_in_account'), orph = S.fig('orphan_container');
  if (ct) S.say(fmt(W.containers, { n: ct.value, orphan: orph && orph.value ? W.orphan : '' }), ct, orph);
  return S;
}

// ---- Meta Ads (campaigns and ad sets, screen or file)
function metaAdsLines(view) {
  const S = make(view), W = OW.meta_ads;
  const c = S.list('campaigns');
  if (c) {
    const rows = c.rows, spend = sum(rows, 'spend');
    S.say(fmt(W.campaigns, { n: c.label === 'partial' && c.of ? `${rows.length} of ${c.of}` : rows.length, delivery: listOf(count(rows, 'delivery')) }), c);
    S.say(fmt(W.spend, { spend: money(spend), purchases: n1(sum(rows, 'purchases')), value: money(sum(rows, 'purchase_value')) }), c);
    const att = count(rows, 'attribution'); S.say(fmt(W.attribution, { list: [...att.keys()].map(k => String(k)).join('; ') }), c);
    if (rows.some(r => r.audience) && spend > 0) {
      const by = new Map(); for (const r of rows) { const k = r.audience || 'Not marked'; by.set(k, (by.get(k) || 0) + num(r.spend)); }
      const nameN = rows.filter(r => r.audience && r.audience_from_name).length;      // critic r1: a label the code read from the campaign name says so on this line too
      S.say(fmt(W.audience, { list: [...by].map(([name, amt]) => fmt(W.audience_item, { name: name.toLowerCase(), amount: money(amt), pct: Math.round((100 * amt) / spend) })).join(', ') }) + (nameN ? fmt(W.audience_from_name, { n: nameN, campaigns: nameN === 1 ? 'campaign' : 'campaigns' }) : ''), c);
    }
    const zero = rows.filter(r => num(r.spend) === 0);
    if (zero.length) {
      const za = count(zero.filter(r => r.audience), 'audience');
      S.say(fmt(W.zero, { n: zero.length, names: za.size ? [...za].map(([k, v]) => fmt(W.zero_by_audience, { audience: String(k).toLowerCase(), n: v })).join(', ') : W.zero_audience }), c);
    }
  }
  const a = S.list('adsets'); if (a) S.say(fmt(W.adsets, { n: a.rows.length, list: listOf(count(a.rows, 'optimisation')) }), a);
  const fs_ = ['meta_spend', 'meta_purchases', 'meta_purchase_value'].map(n => S.fig(n));
  if (fs_.every(Boolean)) S.say(fmt(W.file, { spend: money(fs_[0].value), purchases: n1(fs_[1].value), value: money(fs_[2].value) }), ...fs_);
  return S;
}

// ---- Google Ads
function googleAdsLines(view) {
  const S = make(view), W = OW.google_ads;
  const c = S.list('campaigns');
  if (c) for (const r of c.rows) {
    const figs = r.spend !== undefined || r.clicks !== undefined || r.conversions !== undefined ? fmt(W.campaign_figures, { spend: r.spend !== undefined ? money(r.spend) : '-', clicks: r.clicks !== undefined ? n0(r.clicks) : '-', conv: r.conversions !== undefined ? n1(r.conversions) : '-' }) : '';
    const tail = (r.brand_terms_only ? W.brand : '') + (r.one_region_only ? W.region : '');
    S.say(fmt(r.goal ? W.campaign : W.campaign_plain, { bid: String(r.bid_strategy).toLowerCase(), goal: String(r.goal || '').toLowerCase(), status: `"${r.status_label}"`, figures: figs }) + tail, c);
  }
  const cv = S.list('conversions');
  if (cv) for (const r of cv.rows) S.say(fmt(W.conversion, { goal: ({ Purchases: 'Purchase', 'Add to cart': 'Add to cart', 'Begin checkout': 'Begin checkout' })[r.goal] || 'Other', status: String(r.status).toLowerCase(), optimisation: String(r.optimisation).toLowerCase(), conv: n1(r.conversions), value: r.conv_value !== undefined ? fmt(W.conversion_value, { amount: money(r.conv_value) }) : '' }), cv);
  const fc = S.fig('file_conversions'); if (fc) S.say(fmt(W.file_conv, { n: n1(fc.value) }), fc);
  const be = S.fig('balance_exhausted'), bb = S.fig('balance_banner_summary');
  const bal = be || bb; if (bal) S.say(bal.value ? W.balance : W.balance_no, be, bb);
  const pr = S.fig('purchases_results'); if (pr) S.say(fmt(W.results, { n: n1(pr.value) }), pr);
  const en = S.fig('enhanced_conversions'); if (en) S.say(fmt(W.enhanced, { state: String(en.value).toLowerCase() }), en);
  const m = ['merchant_eligible', 'merchant_limited', 'merchant_not_eligible', 'merchant_no_campaign', 'merchant_out_of_stock'].map(n => S.fig(n));
  if (m.some(Boolean)) S.say(fmt(W.merchant, { eligible: m[0]?.value ?? '-', limited: m[1]?.value ?? '-', not: m[2]?.value ?? '-', nocamp: m[3]?.value ?? '-', oos: m[4]?.value ?? '-' }), ...m);
  const au = S.list('audiences');
  if (au) for (const r of au.rows) S.say(fmt(W.audience, { kind: String(r.kind).toLowerCase(), members: r.members !== undefined ? fmt(W.audience_members, { n: n0(r.members) }) : '', size: String(r.size_status || r.status).toLowerCase(), refresh: r.refresh_warning ? W.refresh : '' }), au);
  return S;
}

// ---- Google Analytics
function googleAnalyticsLines(view, window) {
  const S = make(view), W = OW.google_analytics;
  const p = S.list('purchases_by_day');
  if (p && p.rows.length) {
    const rows = [...p.rows].sort((a, b) => (a.date < b.date ? -1 : 1));
    S.say(fmt(W.purchases, { n: n0(sum(rows, 'purchases')), from: dayMonth(rows[0].date), to: dayMonth(rows[rows.length - 1].date) }), p);
    const monday = d => { const w = new Date(Date.parse(d + 'T00:00:00Z')).getUTCDay(); return addDays(d, -((w + 6) % 7)); };
    const wk = new Map(); for (const r of rows) { const k = monday(r.date), e = wk.get(k) || { n: 0, d: 0 }; e.n += num(r.purchases); e.d++; wk.set(k, e); }
    S.say(fmt(W.weeks, { list: [...wk].map(([k, e]) => `${dayMonth(k)} ${n1(e.n / e.d)}`).join(', ') }), p);
  }
  const k = S.list('key_events');
  if (k) { const y = k.rows.filter(r => r.key_event).map(r => human(r.event)), no = k.rows.filter(r => !r.key_event).map(r => human(r.event)); S.say(fmt(W.keys, { yes: y.join(', ') || W.keys_none, no: no.join(', ') || W.keys_none }), k); }
  const yn = f => (f.value ? 'yes' : 'no');
  const pk = S.fig('purchase_key_event'); if (pk) S.say(fmt(W.purchase_key, { state: yn(pk) }), pk);
  const li = S.fig('linked'); if (li) S.say(fmt(W.linked, { state: yn(li) }), li);
  const sc = S.fig('search_console_linked'); if (sc) S.say(fmt(W.sc, { state: yn(sc) }), sc);
  const mc = S.fig('merchant_linked'); if (mc) S.say(fmt(W.mc, { state: yn(mc) }), mc);
  const fp = S.fig('purchases'), fr = S.fig('purchase_revenue');
  if (fp) S.say(fmt(W.file, { n: n0(fp.value), rev: fr ? fmt(W.rev, { amount: money(fr.value) }) : '' }), fp, fr);
  void window;
  return S;
}

// ---- Search Console
function searchConsoleLines(view) {
  const S = make(view), W = OW.search_console;
  const i = S.fig('indexed'), ni = S.fig('not_indexed'); if (i && ni) S.say(fmt(W.indexing, { indexed: n0(i.value), not: n0(ni.value) }), i, ni);
  const r = S.list('reasons'); if (r) S.say(fmt(W.reason, { list: r.rows.map(x => `${String(x.reason).toLowerCase()} (${x.pages})`).join('; ') }), r);
  const s = S.list('sitemaps'); if (s) S.say(fmt(W.sitemaps, { list: s.rows.map(x => `${String(x.status).toLowerCase()}, ${x.discovered} found`).join('; ') }), s);
  const m = S.fig('manual_action'), sec = S.fig('security_issue'); S.fig('security_screen');
  if (m && sec) S.say(fmt(W.manual, { state: m.value ? 'yes' : 'none', state2: sec.value ? 'yes' : 'none' }), m, sec);
  const fp = S.fig('file_pages'), pn = S.fig('product_pages_not_indexed'); if (fp && pn) S.say(fmt(W.file, { pages: n0(fp.value), products: n0(pn.value) }), fp, pn);
  return S;
}

// ---- Store walk (the AI walks the owner's store: home, collection, product, cart, checkout; phone and desktop). Added step 2, 21 Dec.
const WALK_STEPS = ['home', 'collection', 'product', 'cart', 'checkout'];
function storeWalkLines(view, _win, ctx = {}) {
  const S = make(view), W = OW.store_walk;
  const st = S.list('steps');
  const rowsOf = dev => (st ? st.rows : []).map(r => { const m = /^(\w+)_(phone|desktop)$/.exec(r.step_device); return m ? { ...r, step: m[1], device: m[2] } : null; }).filter(r => r && r.device === dev).sort((a, b) => WALK_STEPS.indexOf(a.step) - WALK_STEPS.indexOf(b.step));
  if (st) {
    const devs = ['phone', 'desktop'].filter(d => rowsOf(d).length);
    const REACHED = ['ok', 'out_of_stock', 'asks_phone', 'asks_contact'];      // run 3 item 5: a checkout that asks for a mobile number first was reached, not blocked
    const done = st.rows.filter(r => REACHED.includes(r.outcome)).length, total = WALK_STEPS.length * 2;
    const stopped = [];
    for (const d of ['phone', 'desktop']) for (const step of WALK_STEPS) { const r = rowsOf(d).find(x => x.step === step); if (!r) stopped.push(`${step} (${d}) not walked`); else if (!REACHED.includes(r.outcome)) stopped.push(`${step} (${d}) ${human(r.outcome)}`); }
    S.say(fmt(W.reached, { sizes: devs.length ? devs.join(' and ') : W.steps_none, done, total, stopped: stopped.length ? fmt(W.partial, { list: stopped.join(', ') }) : '' }), { label: stopped.length ? 'partial' : st.label, n: done, of: total });
    for (const d of devs) {
      const rows = rowsOf(d), by = (k, f) => rows.filter(r => r[k] !== undefined).map(r => f(r));
      const pr = rows.filter(r => r.price_shown !== undefined);
      if (pr.length) S.say(fmt(W.price, { device: d, list: pr.map(r => fmt(W.price_item, { step: r.step, amount: money(r.price_shown) })).join(', ') }) + (new Set(pr.map(r => r.price_shown)).size > 1 ? W.price_differs : ''), st);
      const sh = by('shipping_cost', r => `${r.step} ${money(r.shipping_cost)}`); if (sh.length) S.say(fmt(W.shipping, { device: d, list: sh.join(', ') }), st);
      const co = rows.find(r => r.step === 'checkout' && (r.cod_offered !== undefined || r.prepaid_offered !== undefined));
      if (co) S.say(fmt(W.pay, { device: d, cod: co.cod_offered ? 'offered' : 'not offered', prepaid: co.prepaid_offered ? 'offered' : 'not offered', fee: co.cod_fee !== undefined ? fmt(W.pay_fee, { amount: money(co.cod_fee) }) : '', advance: co.advance_amount !== undefined ? fmt(W.pay_advance, { amount: money(co.advance_amount) }) : '' }), st);
      const ld = by('load_seconds', r => fmt(W.load_item, { step: r.step, n: n1(r.load_seconds) })); if (ld.length) S.say(fmt(W.load, { device: d, list: ld.join(', ') }), st);
    }
    for (const [oc, key] of [['asks_phone', 'asks_phone'], ['asks_contact', 'asks_contact']]) { const ds = st.rows.filter(r => r.outcome === oc).map(r => (/_phone$/.test(r.step_device) ? 'phone' : 'desktop')); if (ds.length) S.say(fmt(W[key], { devices: [...new Set(ds)].join(' and ') }), st); }
    const pv = rowsOf('phone'), atc = pv.find(r => r.add_to_cart_visible !== undefined), cbv = pv.find(r => r.checkout_button_visible !== undefined);
    if (atc || cbv) S.say(fmt(W.fold, { list: [atc ? fmt(W.fold_item, { what: 'add to cart', state: atc.add_to_cart_visible ? 'is' : 'is not' }) : '', cbv ? fmt(W.fold_item, { what: 'checkout', state: cbv.checkout_button_visible ? 'is' : 'is not' }) : ''].filter(Boolean).join('; ') }), st);
    const errs = st.rows.filter(r => num(r.visible_errors) > 0).map(r => `${human(r.step_device)} ${r.visible_errors}`); if (errs.length) S.say(fmt(W.errors, { list: errs.join(', ') }), st);
    const oos = st.rows.filter(r => r.outcome === 'out_of_stock' || r.stock === 'out_of_stock').map(r => human(r.step_device)); if (oos.length) S.say(fmt(W.stock, { list: oos.join(', ') }), st);
    const br = st.rows.filter(r => num(r.broken_links) > 0).map(r => `${human(r.step_device)} ${r.broken_links}`); if (br.length) S.say(fmt(W.broken, { list: br.join(', ') }), st);
    const rv = st.rows.filter(r => r.reviews_shown === true).map(r => human(r.step_device)); if (rv.length) S.say(fmt(W.reviews, { list: rv.join(', ') }), st);
  }
  const ids = S.list('tracking_ids');
  if (ids) S.say(ids.rows.length ? fmt(W.ids, { list: ids.rows.map(r => fmt(W.ids_item, { kind: r.kind, tail: r.id_tail })).join(', ') }) : W.ids_none, ids);
  const ev = S.list('events');
  if (ev) for (const r of ev.rows) {
    const parts = ['meta', 'ga4', 'ads'].filter(t => r[`${t}_phone`] !== undefined || r[`${t}_desktop`] !== undefined).map(t => fmt(W.events_item, { tool: W.tools[t], phone: r[`${t}_phone`] ?? 'not read', desktop: r[`${t}_desktop`] ?? 'not read' }));
    if (parts.length) S.say(fmt(W.events, { event: human(r.event), list: parts.join('; ') }), ev);
  }
  const rp = S.fig('refund_policy_present'), sp = S.fig('shipping_policy_present');
  if (rp && sp) S.say(fmt(W.policies, { refund: rp.value ? 'present' : 'not found', shipping: sp.value ? 'present' : 'not found' }), rp, sp);
  const pvw = S.fig('phone_view'), pwd = S.fig('phone_width');
  if (pvw) S.say(fmt(pvw.value === 'emulated_phone' ? W.phone_emulated : pvw.value === 'resized_window' ? W.phone_resized : W.phone_not, { width: pwd ? pwd.value : '', }), pvw, ...(pwd ? [pwd] : []));
  if (ctx.logo) S.say(ctx.logo.ok ? W.logo_shown : fmt(W.logo_failed, { why: ctx.logo.why }), { label: 'seen_once' });
  const lh = S.fig('logo_host'); S.fig('logo_found'); if (lh) S.say(fmt(W.logo, { host: lh.value }), lh);
  return S;
}

const SPECIFIC = { store_walk: storeWalkLines, meta_events: metaEventsLines, tag_manager: tagManagerLines, meta_ads: metaAdsLines, google_ads: googleAdsLines, google_analytics: googleAnalyticsLines, search_console: searchConsoleLines };

// The plain lines (0.5.1, ledger L175): whatever a reader kept that no specific line used is told in the owner's words, from `figures` and `lists` in observations.wording.json (one entry per key, by source).
// A key with no entry prints NOTHING (never the raw key); tests/mcp-plain-report-lines.test.js fails when a declared key has neither a specific line nor an entry. An entry may be a sentence with {v},
// a {yes, no} pair for a flag, or {hide: true}. A list entry has `text` with {rows}, `row`, optional `many` (more than 15 rows), or is count-only (`text` with {n}, {sum_<field>}, {kinds}).
// Fields of type id or order_no are never printed (names, places, pages, order numbers); the one exception an entry may name in `allow` is the last four characters of a tracking ID.
const MAX_ROWS = 15;
const NEVER_PRINT = new Set(['id', 'order_no']);
const typeOfFigure = (def, k) => { for (const p of Object.values(def?.pages || {})) if (p.figures && p.figures[k]) return p.figures[k].type; return def?.file?.figures?.[k]?.type; };
function showValue(type, v) {
  if (typeof v === 'boolean') return v ? OW.yes : OW.no;
  if (type === 'count') return n0(v);
  if (type === 'num2') return n1(v);
  if (type === 'money') return money(v);
  if (type === 'day') return dayMonth(v);
  if (type === 'enum') return String(v).toLowerCase();
  return String(v);
}
// "|" in a list template separates clauses. A clause whose value is missing is left out (never "not read" in the middle of a sentence); a missing first clause drops the whole text.
function clauses(t, vars) {
  const parts = String(t).split('|'), out = [];
  for (let i = 0; i < parts.length; i++) {
    const ok = !/\{\w+\}/.test(parts[i].replace(/\{(\w+)\}/g, (m, k) => (k in vars ? '' : m)));
    if (!ok) { if (i === 0) return ''; continue; }
    out.push(fmt(parts[i], vars));
  }
  return out.join('').replace(/:,\s*/g, ': ').replace(/\s+([.,])/g, '$1');
}
// A count of one reads as one ("1 parcel was ...", "1 trigger fires ...").
const SING = { parcels: 'parcel', orders: 'order', ads: 'ad', triggers: 'trigger', sitelinks: 'sitelink', products: 'product', checkouts: 'checkout', customers: 'customer', buyers: 'buyer', visits: 'visit', pages: 'page', audiences: 'audience', conversions: 'conversion', partners: 'partner', apps: 'app', IDs: 'ID', versions: 'version', payouts: 'payout', days: 'day', weeks: 'week', reasons: 'reason', issues: 'issue', kinds: 'kind', channels: 'channel', couriers: 'courier', states: 'state', regions: 'region', places: 'place', purchases: 'purchase', clicks: 'click', views: 'view', events: 'event', items: 'item', 'device types': 'device type', changes: 'change', disputes: 'dispute' };
const MID_RE = new RegExp('(?<![\\d.,\\u20b9])\\b1 (' + Object.keys(SING).sort((a, b) => b.length - a.length).join('|') + ')\\b', 'g');
const NOUN_RE = new RegExp('\\b(' + Object.keys(SING).sort((a, b) => b.length - a.length).join('|') + ')\\b');
const VERB = { were: 'was', are: 'is', have: 'has', fire: 'fires', sit: 'sits' };
function agree(t) {
  let x = String(t);
  if (/^1 /.test(x)) {
    if (!/^1 of /.test(x)) x = x.replace(NOUN_RE, w => SING[w]);
    x = x.replace(/\b(were|are|have|fire|sit)\b/, v => VERB[v]);
  }
  return x.replace(MID_RE, (m, w) => '1 ' + SING[w]);
}
function listLine(e, l, def, pid) {
  const rows = l.rows || [], fields = def?.pages?.[pid]?.fields || {};
  if (!rows.length || !e || e.hide) return '';
  if (e.row && rows.length > MAX_ROWS && !e.many) return '';      // never show a cut-off list as if it were whole
  const allow = new Set(e.allow || []);
  const printable = k => !!fields[k] && (!NEVER_PRINT.has(fields[k].type) || allow.has(k));
  const cell = (r, k) => (k in r && printable(k) ? (fields[k].type === 'enum' ? String(r[k]) : showValue(fields[k].type, r[k])) : null);      // a word from a closed list reads as the list has it, in a row
  const rowText = r => {
    const vars = {};
    for (const k of Object.keys(fields)) { const c = cell(r, k); if (c !== null) vars[k] = c; }
    if (e.special === 'courier') {
      if (vars.courier === 'Other') vars.courier = 'Other couriers';
      // an average is told only when the days cover exactly the parcels it is divided by (days_parcels: delivered parcels that had both dates)
      vars.avg_clause = num(r.days_parcels) > 0 && r.days_total !== undefined ? fmt(e.avg_clause, { avg: n1(num(r.days_total) / num(r.days_parcels)) }) : '';
    }
    return clauses(e.row, vars);
  };
  const vars = { n: n0(rows.length) };
  for (const [k, fd] of Object.entries(fields)) {
    if (!['count', 'num2', 'money'].includes(fd.type)) continue;
    const have = rows.filter(r => k in r);
    if (!have.length) continue;
    vars['sum_' + k] = (have.length < rows.length ? 'at least ' : '') + showValue(fd.type, sum(have, k));      // rows that did not carry a value are never counted as 0
  }
  if (e.kinds) { const m = new Map(); for (const r of rows) if (r[e.kinds] !== undefined) m.set(String(r[e.kinds]).toLowerCase(), (m.get(String(r[e.kinds]).toLowerCase()) || 0) + 1); vars.kinds = [...m].map(([k, v]) => `${k} ${v}`).join(', '); }
  if (e.special === 'versions') { const d = rows.map(r => r.published).filter(Boolean).sort(); if (d.length) vars.last = dayMonth(d[d.length - 1]); }
  const long = !!e.many && rows.length > MAX_ROWS, t = long ? e.many : e.text;
  if (e.row && !long) { const shown = rows.slice(0, MAX_ROWS).map(rowText).filter(Boolean); if (!shown.length) return ''; vars.rows = shown.join('; '); }
  return agree(clauses(t, vars));
}
function rest(S, defOf, sid) {
  const FW = OW.figures?.[sid] || {}, LW = OW.lists?.[sid] || {};
  for (const [n, f] of Object.entries(S.view.figures)) {
    if (S.used.has('f:' + n)) continue;
    const e = FW[n]; if (!e || e.hide) continue;
    const type = typeOfFigure(defOf, n);
    let text;
    if (typeof e === 'object' && 'yes' in e) text = f.value ? e.yes : e.no;
    else { const t = typeof e === 'string' ? e : e.text; let v = showValue(type, f.value); if (e.map && e.map[String(f.value)] !== undefined) v = e.map[String(f.value)]; text = fmt(t, { v }); }
    S.say(typeOfFigure(defOf, n) === 'count' || typeOfFigure(defOf, n) === 'num2' ? agree(text) : text, f);
  }
  for (const [pid, l] of Object.entries(S.view.lists)) {
    if (S.used.has('l:' + pid)) continue;
    const text = listLine(LW[pid], l, defOf, pid);
    if (text) S.say(text, l);
  }
}

// For the test: the plain lines for one source's view, as rest() tells them when no specific line used anything.
export function plainLines(id, view, def) { if (!OW) return []; const S = make(view); rest(S, def, id); return S.out; }

// readers: { id: reader|null }, defs: { id: def }, labels: { id: 'Meta Ads' }. Returns [{ id, label, state, lines }] for every source that has anything to show. Null where the wording file is not in the package.
export function observations({ readers, defs = {}, memory, labels, logo = null, answers = [] }) {
  if (!OW) return null;
  const res = [];
  const ids = ['store_walk', 'shopify', 'meta_ads', 'meta_events', 'google_ads', 'google_analytics', 'tag_manager', 'search_console', 'shipping'];
  for (const id of ids) {
    const r = readers[id];
    const view = r && r.observed ? r.observed() : { state: 'none', figures: {}, lists: {} };
    const mine = answers.find(a => a.id === id);
    const shopRead = id === 'shopify' && memory?.sources?.shopify?.state === 'read';
    if (view.state === 'none' && !shopRead) { if (mine) res.push({ id, label: labels?.[id] || id, state: 'owner_answer', lines: mine.lines.map(t => fmt(OW.line, { text: t, label: OW.label.owner_answer })), partial: [] }); continue; }
    const S = id === 'shopify' ? shopifyLines(memory, view) : (SPECIFIC[id] || (v => make(v)))(view, memory?.store?.window, { logo });
    rest(S, defs[id], id);
    if (mine) S.out.unshift(...mine.lines.map(t => fmt(OW.line, { text: t, label: OW.label.owner_answer })));
    if (!S.out.length) continue;
    const partial = Object.entries(view.lists).filter(([, l]) => l.label === 'partial').map(([pid, l]) => ({ page: pid, n: l.n, of: l.of }));
    res.push({ id, label: labels?.[id] || id, state: id === 'shopify' ? 'confirmed' : view.state, lines: S.out, partial });
  }
  return res;
}

// ---- Round 2 (21 Dec): the kept shape problems.js reads, one view per source id, plus `walk`.
// kept[id] = reader.observed() (figures, lists, window, windows[name]); Shopify's orders list comes from the tool's own memory; kept.walk.lists.walk_steps / walk_findings are built from the store_walk source:
//   walk_steps    rows { step, fires, fires_phone, fires_desktop }  <- store_walk `events` rows (event name = step: view_item, add_to_cart, begin_checkout ...; fires = any phone or desktop count above 0 on Meta, Google Analytics or Google Ads)
//   walk_findings rows { step, finding, device, walk_step }         <- store_walk `steps` rows whose outcome is not ok ("product_phone" + link_broken -> step view_item, finding link_broken, device phone); product -> view_item, cart -> add_to_cart, checkout -> begin_checkout, others keep their own name
const WALK_TO_FUNNEL = { product: 'view_item', cart: 'add_to_cart', checkout: 'begin_checkout' };
export function keptForProblems({ readers = {}, memory } = {}) {
  const kept = {};
  for (const [id, r] of Object.entries(readers)) if (r && r.observed) { const v = r.observed(); if (v.state !== 'none') kept[id] = v; }
  const rows = memory?.sources?.shopify?.state === 'read' ? (memory.data?.shopifyRows || []) : null;
  if (rows && rows.length) {
    const label = memory.sources.shopify.via === 'file' ? 'file' : memory.sources.shopify.countChecked ? 'matched' : 'seen_once';
    const w = memory.store?.window ? { from: memory.store.window.from, to: memory.store.window.to } : null;
    const base = kept.shopify || { state: 'confirmed', figures: {}, lists: {}, windows: {} };
    base.lists = { ...base.lists, orders: { rows, label, n: rows.length, of: memory.sources.shopify.countChecked === false ? null : rows.length } };
    base.window = base.window || w; base.windows = { ...(base.windows || {}), orders: w };
    kept.shopify = base;
  }
  const sw = kept.store_walk;
  if (sw) {
    const ev = sw.lists.events, st = sw.lists.steps;
    const lists = {};
    if (ev) lists.walk_steps = { rows: ev.rows.map(r => { const p = ['meta_phone', 'ga4_phone', 'ads_phone'].some(k => (r[k] || 0) > 0), d = ['meta_desktop', 'ga4_desktop', 'ads_desktop'].some(k => (r[k] || 0) > 0); return { step: r.event, fires: p || d, fires_phone: p, fires_desktop: d }; }), label: ev.label, n: ev.n, of: ev.of };
    if (st) lists.walk_findings = { rows: st.rows.filter(r => r.outcome && !['ok', 'asks_phone', 'asks_contact'].includes(r.outcome)).map(r => { const m = /^(.*)_(phone|desktop)$/.exec(r.step_device) || [null, r.step_device, null]; return { step: WALK_TO_FUNNEL[m[1]] || m[1], walk_step: m[1], device: m[2], finding: r.outcome }; }), label: st.label, n: st.n, of: st.of };
    kept.walk = { state: sw.state, figures: {}, lists, window: sw.window || null, windows: {} };
  }
  return kept;
}
