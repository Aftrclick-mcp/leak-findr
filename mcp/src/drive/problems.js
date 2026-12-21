// The nine business problems (approved audit proposal, 21 Dec 2026, step 3). Data only: no report wording, no rendering.
// Input = what every reader kept, as observed() returns it, one view per source id:
//   kept = { shopify: { figures: {n: {value, label}}, lists: {pid: {rows, label, n, of}}, window?, windows? }, shipping, meta_ads, meta_events, google_ads, google_analytics, tag_manager, search_console, walk }
// `window` ({from,to}, whole source) or `windows[name]` is optional; without it a same-days comparison says so instead of guessing.
// Output = plain JSON: problems with measurements, labels, unknowns (each with the export that would supply it) and a headline.
// A measurement is a gap or a count, never a verdict on a rate. A missing input never drops a problem: what can be computed is computed, the rest is marked unknown.
import fs from 'node:fs';
import { addDays, daysBetween } from '../money.js';
import { countedOrders } from './orders-rule.js';

let DEF = null;
try { DEF = JSON.parse(fs.readFileSync(new URL('./data/problems.json', import.meta.url), 'utf8')); } catch { DEF = null; }
export const PROBLEM_DEFS = DEF;

// Weakest first (same order as observations.js): a measurement takes the weakest label of the inputs it used.
const ORDER = ['unconfirmed', 'partial', 'owner_unverified', 'seen_once', 'matched', 'file', 'owner'];
const round = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const sum = (rows, k) => rows.reduce((t, r) => t + num(r[k]), 0);
const share = (a, b) => (b > 0 ? a / b : null);
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const ageDays = a => { const m = /^(\d+) (\w+?)s? ago$/.exec(String(a)); if (!m) return null; const u = m[2]; return u === 'minute' || u === 'hour' ? 0 : u === 'day' ? +m[1] : u === 'week' ? 7 * m[1] : u === 'month' ? 30 * m[1] : null; };

// ---- windows: only two real dates count as a window. A preset label such as "Last 28 days" is turned into dates from the read date (computeProblems gets `today`); without it the window is not known.
let TODAY = null;
const DAYRE = /^\d{4}-\d{2}-\d{2}$/;
export function realWindow(w, today = TODAY) {
  if (!w || typeof w !== 'object') return null;
  if (DAYRE.test(String(w.from)) && DAYRE.test(String(w.to))) return { from: w.from, to: w.to };
  const m = /^last (\d{1,3}) days$/i.exec(String(w.from || '').trim());
  if (m && w.from === w.to && today && DAYRE.test(today)) return { from: addDays(today, -Number(m[1])), to: addDays(today, -1) };
  return null;
}

// ---- resolving an input ref against the kept data
function look(kept, ref) {
  const [src, kind, name] = ref.split('.');
  const v = kept?.[src];
  if (!v) return null;
  if (kind === 'fig') { const f = v.figures?.[name]; return f && f.value !== undefined && f.value !== null ? { ref, kind, value: f.value, label: f.label || 'seen_once', window: v.windows?.[name] || v.window || null } : null; }
  if (kind === 'list') { const l = v.lists?.[name]; return l && Array.isArray(l.rows) ? { ref, kind, rows: l.rows, label: l.label || 'seen_once', n: l.n ?? l.rows.length, of: l.of ?? null, window: v.windows?.[name] || v.window || null } : null; }
  return null;
}
const labelOf = items => {
  const ls = items.filter(Boolean).map(x => x.label);
  if (!ls.length) return null;
  const w = ORDER.find(l => ls.includes(l)) || ls[0];
  if (w === 'partial') { const p = items.find(x => x && x.label === 'partial'); return p.of ? `partial ${p.n} of ${p.of}` : `partial ${p.n}`; }
  return w;
};

// ---- day series helpers
const dayList = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
function series(rows, dateKey, valueFn, from, to) {
  const m = new Map();
  for (const r of rows) { const d = String(r[dateKey] || '').slice(0, 10); if (d >= from && d <= to) m.set(d, (m.get(d) || 0) + valueFn(r)); }
  return dayList(from, to).map(date => ({ date, value: m.get(date) || 0 }));
}
const mean = a => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : 0);
// The split that best separates "before" from "after" (at least `min` days each side). fall = 1 - after/before.
function changePoint(s, min = 7) {
  if (s.length < 2 * min) return null;
  let best = null;
  for (let i = min; i <= s.length - min; i++) {
    const b = mean(s.slice(0, i).map(x => x.value)), a = mean(s.slice(i).map(x => x.value));
    const gap = b - a;
    if (!best || gap > best.gap) best = { i, before: b, after: a, gap };
  }
  return { split: s[best.i].date, before_per_day: round(best.before), after_per_day: round(best.after), fall: best.before > 0 ? round(1 - best.after / best.before, 3) : null, days_before: best.i, days_after: s.length - best.i };
}
const around = (s, split) => {
  const i = s.findIndex(x => x.date === split); if (i < 3 || s.length - i < 3) return null;
  const b = mean(s.slice(0, i).map(x => x.value)), a = mean(s.slice(i).map(x => x.value));
  return { before_per_day: round(b), after_per_day: round(a), change: b > 0 ? round(a / b - 1, 3) : null };
};

// ---- Shopify orders (kept rows: date, total, payment_status, payment_method, cancelled, rto_tag)
export const liveOrders = rows => countedOrders(rows);      // run 3 item 3: one rule everywhere (orders-rule.js): not test, not cancelled; a refunded order is still an order
const ordersWindow = (o, kept) => {
  const w = kept.shopify?.windows?.orders || kept.shopify?.window;
  const dates = o.rows.map(r => String(r.date).slice(0, 10)).sort();
  return w || (dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null);
};
const ordersInRange = (rows, from, to) => liveOrders(rows).filter(r => { const d = String(r.date).slice(0, 10); return d >= from && d <= to; });

// ======================================================================= measurements
// Each returns { value: {...} | null, unit, used: [refs], unknown: [{what, need}] } or null when nothing can be computed.
const M = {};

M.rto_cod_vs_prepaid = (g, kept) => {
  const rc = g('shipping.fig.rto_cod'), rp = g('shipping.fig.rto_prepaid');
  const codN = g('shopify.fig.filter_cod_count'), preN = g('shopify.fig.filter_prepaid_count');
  const unknown = [], used = [rc, rp];
  // critic r2: a return rate divides returns by a base from the SAME dates. First choice: the shipping file's own parcels by payment type (same file, same dates). Second: Shopify counts or orders only for the shipping dates.
  // With no same-dates base there is no rate, and the returned counts are shown with their dates.
  const sw = realWindow(kept.shipping?.windows?.rto_cod || kept.shipping?.window);
  const sameWin = f => { const w = f && realWindow(f.window); return !!(sw && w && w.from === sw.from && w.to === sw.to); };
  let cod = null, pre = null, basis = null;
  const fc = g('shipping.fig.file_cod_parcels'), fp = g('shipping.fig.file_prepaid_parcels');
  if (fc && fp && num(fc.value) + num(fp.value) > 0) { cod = num(fc.value); pre = num(fp.value); basis = 'parcels'; used.push(fc, fp); }
  else if (codN && preN && sameWin(codN) && sameWin(preN)) { cod = num(codN.value); pre = num(preN.value); basis = 'orders'; used.push(codN, preN); }
  else if (sw) {
    const o = g('shopify.list.orders');
    if (o) { const live = ordersInRange(o.rows, sw.from, sw.to); const c = live.filter(r => r.payment_method === 'cash_on_delivery').length; if (c > 0 && live.length - c > 0) { cod = c; pre = live.length - c; basis = 'orders'; used.push(o); } }
  }
  const v = { returned_cod: num(rc.value), returned_prepaid: num(rp.value), cod_orders: cod, prepaid_orders: pre, basis, window: sw };
  if (cod === null || pre === null) {
    unknown.push({ what: 'orders sent as cash on delivery and as prepaid, for the same dates', need: 'shopify.fig.filter_cod_count, shopify.fig.filter_prepaid_count' });
    return { value: { ...v, cod_return_rate: null, prepaid_return_rate: null, gap_points: null, extra_cod_returns: null }, unit: 'orders', used, unknown };
  }
  const cr = share(v.returned_cod, cod), pr = share(v.returned_prepaid, pre);
  const extra = cr !== null && pr !== null ? Math.max(0, v.returned_cod - cod * pr) : null;
  return { value: { ...v, cod_return_rate: round(cr, 4), prepaid_return_rate: round(pr, 4), gap_points: cr !== null && pr !== null ? round((cr - pr) * 100, 1) : null, extra_cod_returns: round(extra, 1) }, unit: 'orders', used, unknown };
};

M.returns_by_courier = g => {
  const l = g('shipping.list.courier_summary');
  const rows = l.rows.map(r => ({ courier: r.courier, parcels: num(r.parcels), delivered: num(r.delivered), returned: num(r.rto), return_rate: round(share(num(r.rto), num(r.parcels)), 4), avg_days: round(share(num(r.days_total), num(r.delivered) || null), 1) }));
  const big = rows.filter(r => r.parcels >= 20 && r.return_rate !== null);
  const hi = big.reduce((a, b) => (!a || b.return_rate > a.return_rate ? b : a), null), lo = big.reduce((a, b) => (!a || b.return_rate < a.return_rate ? b : a), null);
  return { value: { rows, compared_with_at_least_20_parcels: big.length, highest: hi && { courier: hi.courier, return_rate: hi.return_rate }, lowest: lo && { courier: lo.courier, return_rate: lo.return_rate }, spread_points: hi && lo ? round((hi.return_rate - lo.return_rate) * 100, 1) : null }, unit: 'parcels', used: [l], unknown: [] };
};

M.returns_by_state = g => {
  const l = g('shipping.list.returns_by_state');
  const rows = l.rows.map(r => ({ state: r.state, returned: num(r.returned), delivered: num(r.delivered), return_rate: round(share(num(r.returned), num(r.returned) + num(r.delivered)), 4), top_return_courier: r.top_return_courier || null }));
  const tot = sum(rows, 'returned'), all = tot + sum(rows, 'delivered');
  return { value: { rows, overall_return_rate: round(share(tot, all), 4) }, unit: 'parcels', used: [l], unknown: [] };
};

M.ndr_unresolved = g => {
  const o = g('shipping.fig.ndr_open'), a = g('shipping.fig.ndr_cod_amount'), r = g('shipping.list.ndr_reasons');
  const unknown = [];
  if (!a) unknown.push({ what: 'cash on delivery value of the open undelivered orders', need: 'shipping.fig.ndr_cod_amount' });
  if (!r) unknown.push({ what: 'why delivery failed', need: 'shipping.list.ndr_reasons' });
  return { value: { open: num(o.value), cod_amount: a ? num(a.value) : null, reasons: r ? r.rows.map(x => ({ reason: x.reason, parcels: num(x.parcels) })) : null }, unit: 'parcels', used: [o, a, r], unknown };
};

M.dispatch_days_returned_vs_delivered = g => {
  const r = g('shipping.fig.dispatch_days_returned'), d = g('shipping.fig.dispatch_days_delivered');
  return { value: { returned_avg_days: num(r.value), delivered_avg_days: num(d.value), gap_days: round(num(r.value) - num(d.value), 1) }, unit: 'days', used: [r, d, g('shopify.fig.dispatch_days_average')], unknown: [] };
};

M.meta_spend_in_return_states = g => {
  const st = g('shipping.list.returns_by_state'), rg = g('meta_ads.list.regions');
  const states = new Map(st.rows.map(r => [norm(r.state), { rate: share(num(r.returned), num(r.returned) + num(r.delivered)), n: num(r.returned) + num(r.delivered) }]));
  const all = sum(st.rows, 'returned'), allN = all + sum(st.rows, 'delivered'), overall = share(all, allN);
  const rows = rg.rows.map(r => { const s = states.get(norm(r.region)); return { region: r.region, spend: num(r.spend), return_rate: s ? round(s.rate, 4) : null, parcels: s ? s.n : null, above_overall: s && s.n >= 10 && overall !== null ? s.rate > overall : null }; });
  const matched = rows.filter(r => r.above_overall !== null), total = sum(rg.rows, 'spend'), inHigh = sum(matched.filter(r => r.above_overall), 'spend');
  return { value: { regions_matched: matched.length, regions_total: rows.length, spend_total: round(total), spend_in_states_above_overall_return_rate: round(inHigh), share_of_spend: round(share(inHigh, total), 4), rows }, unit: 'rupees', used: [st, rg], unknown: [] };
};

M.two_way_shipping_charges = g => ({ value: { amount: num(g('shipping.fig.return_freight_amount').value) }, unit: 'rupees', used: [g('shipping.fig.return_freight_amount')], unknown: [] });

M.cod_safeguards = g => {
  const ids = ['shipping.fig.cod_verification_on', 'shipping.fig.return_prediction_on', 'shopify.fig.cod_enabled', 'shopify.fig.cod_fee'];
  const it = ids.map(g), key = ['cod_verification_on', 'return_prediction_on', 'cod_enabled', 'cod_fee'];
  return { value: Object.fromEntries(key.map((k, i) => [k, it[i] ? it[i].value : null])), unit: 'settings', used: it, unknown: key.filter((k, i) => !it[i]).map(k => ({ what: 'setting ' + k.replace(/_/g, ' '), need: ids[key.indexOf(k)] })) };
};

// ---- problem 2
M.orders_timeline = (g, kept) => {
  const o = g('shopify.list.orders'), w = ordersWindow(o, kept);
  if (!w) return null;
  const O = series(liveOrders(o.rows), 'date', () => 1, w.from, w.to);
  const cp = changePoint(O);
  const unknown = [], used = [o], lines = {};
  const add = (name, ref, fn) => {
    const l = g(ref);
    if (!l) { unknown.push({ what: name + ' per day', need: ref }); return; }
    const key = name; used.push(l);
    const s = fn(l); lines[key] = { series: s, own_change: changePoint(s), around_split: cp ? around(s, cp.split) : null, label: l.label };
  };
  add('meta_spend', 'meta_ads.list.daily', l => series(l.rows, 'date', r => num(r.spend), w.from, w.to));
  add('google_spend', 'google_ads.list.daily', l => series(l.rows, 'date', r => num(r.spend), w.from, w.to));
  add('pixel_purchase_events', 'meta_events.list.event_days', l => series(l.rows, 'date', r => num(r.purchase), w.from, w.to));
  add('ga4_purchases', 'google_analytics.list.purchases_by_day', l => series(l.rows, 'date', r => num(r.purchases), w.from, w.to));
  const ex = g('google_ads.fig.balance_exhausted'), bs = g('google_ads.fig.billing_state');
  if (ex) used.push(ex); if (bs) used.push(bs);
  const balance = ex || bs ? { balance_exhausted: ex ? ex.value : null, billing_state: bs ? bs.value : null, dated: false } : null;
  if (!balance) unknown.push({ what: 'Google Ads balance', need: 'google_ads.fig.balance_exhausted' });
  const byWeek = (() => { const m = new Map(); for (const x of O) { const d = x.date; const wd = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; const k = addDays(d, -wd); const c = m.get(k) || { n: 0, days: 0 }; c.n += x.value; c.days += 1; m.set(k, c); } return [...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, c]) => ({ week_from: k, orders_per_day: round(c.n / c.days) })); })();
  const series_out = Object.fromEntries(Object.entries(lines).map(([k, v]) => [k, { around_split: v.around_split, own_change: v.own_change, label: v.label }]));
  return { value: { window: w, orders_total: O.reduce((t, x) => t + x.value, 0), orders_per_day_by_week: byWeek, change_point: cp, drop_found: !!cp && cp.fall !== null && cp.fall >= 0.25, other_series: series_out, google_balance: balance }, unit: 'orders per day', used, primary: [o], unknown, _dated: { O, lines } };
};

M.change_log_before_drop = (g, kept) => {
  const tl = M.orders_timeline(g, kept); if (!tl) return null;
  const cp = tl.value.change_point, o = g('shopify.list.orders');
  const used = [o], unknown = [], logs = [];
  const D = cp && cp.fall !== null && cp.fall >= 0.25 ? cp.split : null;
  const add = (tool, ref, dateKey, kindKey) => {
    const l = g(ref);
    if (!l) { unknown.push({ what: tool + ' change dates', need: ref }); return; }
    used.push(l);
    for (const r of l.rows) { const d = r[dateKey]; if (!d) continue; logs.push({ tool, kind: r[kindKey] ?? 'version ' + r.version, date: String(d).slice(0, 10), is_latest_of_its_kind: dateKey === 'last_date' }); }
  };
  add('Meta', 'meta_ads.list.activity', 'last_date', 'kind');
  add('Google Ads', 'google_ads.list.changes', 'last_date', 'kind');
  add('Tag Manager', 'tag_manager.list.versions', 'published', 'version');
  if (!D) return { value: { drop_date: null, candidates: [], first_change_before_drop: null, cause: { kind: 'none', note: 'no fall of a quarter or more was measured' }, all_logged_changes: logs }, unit: 'dates', used, unknown };
  // A log row holds only the latest change of its kind. A date at or before the drop is the latest before it for that kind; a date after the drop may hide an earlier change.
  const lead = logs.filter(c => c.date <= D && daysBetween(c.date, D) <= 14).sort((a, b) => (a.date < b.date ? -1 : 1));
  const hidden = logs.filter(c => c.is_latest_of_its_kind && c.date > D);
  const fellNear = Object.entries(tl.value.other_series).filter(([, s]) => s.own_change && s.own_change.fall >= 0.25 && Math.abs(daysBetween(s.own_change.split, D)) <= 2).map(([k]) => k);
  const near = lead.filter(c => daysBetween(c.date, D) <= 3);
  const proves = near.length > 0 && fellNear.length > 0;
  if (hidden.length) unknown.push({ what: 'changes of the same kind earlier than the dates kept (only the latest per kind is kept)', need: 'meta_ads.list.activity / google_ads.list.changes with every change dated' });
  return { value: { drop_date: D, candidates: lead, first_change_before_drop: lead[0] || null, later_changes_may_hide_earlier: hidden.map(c => ({ tool: c.tool, kind: c.kind, date: c.date })), series_that_fell_on_the_same_days: fellNear, cause: { kind: proves ? 'dates_prove' : 'inference', note: proves ? 'a logged change sits within 3 days before the drop and a tool series fell on the same days' : 'no logged change with a series that fell on the same days; the dates alone do not prove a cause' }, all_logged_changes: logs }, unit: 'dates', used, unknown };
};

// ---- problem 3
const AUD = { Cold: 'cold', Lookalike: 'cold', 'Warm retargeting': 'warm', 'Catalogue retargeting': 'warm', Repurchase: 'buyers', Mixed: 'mixed', Other: 'other' };
const OFF = new Set(['Inactive', 'Off', 'Not delivering', 'Completed', 'Archived', 'Rejected', 'Error']);
M.spend_share_by_audience = g => {
  const c = g('meta_ads.list.campaigns');
  const by = { cold: 0, warm: 0, buyers: 0, mixed: 0, other: 0, unlabelled: 0 };
  let fromName = 0, fromNameSpend = 0; for (const r of c.rows) { by[r.audience ? AUD[r.audience] || 'other' : 'unlabelled'] += num(r.spend); if (r.audience && r.audience_from_name) { fromName++; fromNameSpend += num(r.spend); } }
  const total = Object.values(by).reduce((t, x) => t + x, 0);
  const sh = Object.fromEntries(Object.entries(by).map(([k, v]) => [k, round(share(v, total), 4)]));
  return { value: { spend: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, round(v)])), share: sh, spend_total: round(total), unlabelled_campaigns: c.rows.filter(r => !r.audience).length, from_name_campaigns: fromName, from_name_spend: round(fromNameSpend) }, unit: 'share of spend', used: [c], unknown: by.unlabelled > 0 ? [{ what: 'audience of some campaigns', need: 'meta_ads.list.campaigns audience' }] : [] };
};
M.warm_off_while_audiences_exist = g => {
  const c = g('meta_ads.list.campaigns'), ga = g('google_ads.list.audiences'), ma = g('meta_ads.list.audiences');
  const kinds = { warm: ['Warm retargeting', 'Catalogue retargeting'], buyers: ['Repurchase'] };
  const out = {};
  for (const [k, names] of Object.entries(kinds)) { const rows = c.rows.filter(r => names.includes(r.audience)); out[k] = { campaigns: rows.length, switched_off: rows.filter(r => OFF.has(r.delivery)).length, spend: round(sum(rows, 'spend')) }; }
  const unknown = [];
  const aud = { google: ga ? ga.rows.map(r => ({ kind: r.kind, status: r.status, size_status: r.size_status || null, members: r.members ?? null, refresh_warning: !!r.refresh_warning })) : null, meta: ma ? ma.rows : null };
  if (!ga) unknown.push({ what: 'Google audiences', need: 'google_ads.list.audiences' });
  if (!ma) unknown.push({ what: 'Meta audiences (customer lists, visitors) and their size', need: 'meta_ads.list.audiences' });
  return { value: { ...out, audiences: aud }, unit: 'campaigns', used: [c, ga, ma], unknown };
};
M.optimise_event = g => {
  const a = g('meta_ads.list.adsets');
  const by = {}; for (const r of a.rows) { const k = r.optimisation || 'unknown'; const e = (by[k] ||= { adsets: 0, spend: 0 }); e.adsets++; e.spend += num(r.spend); }
  const buy = new Set(['Purchases', 'Value of purchases']), tot = sum(a.rows, 'spend');
  const buySpend = a.rows.filter(r => buy.has(r.optimisation)).reduce((t, r) => t + num(r.spend), 0);
  return { value: { by_event: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, { adsets: v.adsets, spend: round(v.spend) }])), share_of_spend_optimised_for_purchases: tot > 0 ? round(buySpend / tot, 4) : null }, unit: 'ad sets', used: [a], unknown: [] };
};
M.exclusions_frequency_window = g => {
  const a = g('meta_ads.list.adsets'), c = g('meta_ads.list.campaigns');
  const unknown = [], v = {};
  if (a) { const live = a.rows.filter(r => !OFF.has(r.delivery)); v.delivering_adsets = live.length; v.with_exclusions = live.filter(r => r.has_exclusions === true).length; } else unknown.push({ what: 'audience exclusions', need: 'meta_ads.list.adsets' });
  if (c) {
    const fr = c.rows.filter(r => r.frequency !== undefined && r.frequency !== null && num(r.spend) > 0);
    const w = sum(fr, 'spend');
    v.frequency_spend_weighted = w > 0 ? round(fr.reduce((t, r) => t + num(r.frequency) * num(r.spend), 0) / w) : null;
    const win = {}; for (const r of c.rows.filter(r => num(r.spend) > 0)) win[r.attribution || 'unknown'] = round((win[r.attribution || 'unknown'] || 0) + num(r.spend));
    v.attribution_window_by_spend = win;
    if (v.frequency_spend_weighted === null) unknown.push({ what: 'frequency', need: 'meta_ads.list.campaigns frequency' });
  }
  return { value: v, unit: 'ad sets', used: [a, c], unknown };
};
M.google_bidding_and_terms = g => {
  const c = g('google_ads.list.campaigns'), t = g('google_ads.list.search_terms');
  const rows = c.rows.map(r => ({ bid_strategy: r.bid_strategy, goal: r.goal || null, status: r.status_label, spend: r.spend === undefined ? null : num(r.spend), clicks_bid_but_purchases_goal: r.bid_strategy === 'Maximize clicks' && r.goal === 'Purchases' }));
  const unknown = [], v = { campaigns: rows };
  if (t) { const clicks = sum(t.rows, 'clicks'); const brand = sum(t.rows.filter(r => r.kind === 'Brand'), 'clicks'); v.search_term_clicks = clicks; v.brand_share_of_clicks = round(share(brand, clicks), 4); } else unknown.push({ what: 'search terms', need: 'google_ads.list.search_terms' });
  return { value: v, unit: 'campaigns', used: [c, t], unknown };
};

// ---- problem 4 (steps: view_item, add_to_cart, begin_checkout, purchase)
const STEPS = [
  { step: 'view_item', meta: 'viewcontent', ga: 'funnel_view_item', ads: null, dayKey: 'view_content' },
  { step: 'add_to_cart', meta: 'addtocart', ga: 'funnel_add_to_cart', ads: 'Add to cart', dayKey: 'add_to_cart' },
  { step: 'begin_checkout', meta: 'initiatecheckout', ga: 'funnel_begin_checkout', ads: 'Begin checkout', dayKey: 'initiate_checkout' },
  { step: 'purchase', meta: 'purchase', ga: 'funnel_purchase', ads: 'Purchases', dayKey: 'purchase' }
];
M.step_reach = (g, kept) => {
  const walk = g('walk.list.walk_steps'), ev = g('meta_events.list.events'), days = g('meta_events.list.event_days'), con = g('google_ads.list.conversions');
  const used = [walk, ev, days, con], unknown = [], cells = [];
  const gaAny = ['funnel_view_item', 'funnel_add_to_cart', 'funnel_begin_checkout', 'funnel_purchase'].map(n => g('google_analytics.fig.' + n));
  used.push(...gaAny);
  if (!walk) unknown.push({ what: 'which steps the store itself fires', need: 'walk.list.walk_steps' });
  if (!ev && !days) unknown.push({ what: 'what Meta received per step', need: 'meta_events.list.events' });
  if (!gaAny.some(Boolean)) unknown.push({ what: 'what Google Analytics received per step', need: 'google_analytics.fig.funnel_*' });
  if (!con) unknown.push({ what: 'what Google Ads received per step', need: 'google_ads.list.conversions' });
  for (const s of STEPS) {
    const w = walk ? walk.rows.find(r => r.step === s.step) : null;
    const store = w ? { fires: !!w.fires, value: w.fires ? 'yes' : 'no' } : { fires: null, value: 'unknown' };
    let meta = { value: 'unknown' };
    const er = ev ? ev.rows.find(r => norm(r.event) === s.meta) : null;
    if (er) { const lr = ageDays(er.last_received); meta = { value: er.status === 'Active' ? 'yes' : 'no', status: er.status, received: num(er.received), last_received_days: lr }; }
    else if (ev) meta = { value: 'no', note: 'event not in the dataset list' };
    if (days && days.rows.length) { const tot = days.rows.reduce((t, r) => t + num(r[s.dayKey]), 0); const half = Math.floor(days.rows.length / 2); const late = days.rows.slice(half).reduce((t, r) => t + num(r[s.dayKey]), 0); meta.per_day_events = { total: tot, second_half_of_days: late }; if (!er) meta.value = late > 0 ? 'yes' : 'no'; }
    const gv = g('google_analytics.fig.' + s.ga);
    const ga4 = gv ? { value: num(gv.value) > 0 ? 'yes' : 'no', users: num(gv.value) } : { value: 'unknown' };
    let ads = { value: s.ads ? 'unknown' : 'not_applicable' };
    if (s.ads && con) { const rs = con.rows.filter(r => r.goal === s.ads); ads = rs.length ? { value: rs.some(r => r.status === 'Active' || num(r.all_conv) > 0 || num(r.conversions) > 0) ? 'yes' : 'no', statuses: [...new Set(rs.map(r => r.status))] } : { value: 'no', note: 'no conversion action for this step' }; }
    cells.push({ step: s.step, store, meta, ga4, google_ads: ads });
  }
  const dest = c => ['meta', 'ga4', 'google_ads'].map(d => c[d].value);
  let no = 0, known = 0, storeNoAlso = 0;
  for (const c of cells) for (const v of dest(c)) { if (v === 'yes' || v === 'no') { known++; if (v === 'no') no++; } }
  for (const c of cells) if (c.store.value === 'no') storeNoAlso++;
  if (!used.some(Boolean)) return null;
  return { value: { steps: cells, cells_known: known, cells_not_arrived: no, share_not_arrived: round(share(no, known), 4), steps_not_fired_by_store: storeNoAlso }, unit: 'step and destination cells', used, unknown };
};
M.once_only = g => {
  const ev = g('meta_events.list.events'), dd = g('meta_events.fig.dedup_percent'), con = g('google_ads.list.conversions');
  const unknown = [], v = {};
  if (ev) { v.meta = ev.rows.filter(r => r.dedup_percent !== undefined && r.dedup_percent !== null).map(r => ({ event: r.event, dedup_percent: num(r.dedup_percent), source: r.source })); if (!v.meta.length) unknown.push({ what: 'Meta deduplication per event', need: 'meta_events.list.events dedup_percent' }); }
  if (dd) v.meta_purchase_dedup_percent = num(dd.value);
  if (!ev && !dd) unknown.push({ what: 'Meta deduplication', need: 'meta_events.fig.dedup_percent' });
  if (con) v.google_ads_counting = con.rows.filter(r => r.goal === 'Purchases').map(r => ({ counts: r.count_mode, status: r.status, optimisation: r.optimisation })); else unknown.push({ what: 'how Google Ads counts purchases', need: 'google_ads.list.conversions' });
  return { value: v, unit: 'events', used: [ev, dd, con], unknown };
};
M.tag_coverage = g => {
  const keys = ['tag_count', 'screen_tags_ga4', 'screen_tags_ads', 'screen_tags_meta'], f = Object.fromEntries(keys.map(k => [k, g('tag_manager.fig.' + k)]));
  const sp = g('shopify.fig.shop_pixel_on'), sc = g('shopify.fig.shop_capi_on'), mc = g('meta_events.fig.shop_capi_on');
  const val = x => (x ? x.value : null);
  const unknown = keys.filter(k => !f[k]).map(k => ({ what: k.replace(/_/g, ' '), need: 'tag_manager.fig.' + k }));
  return { value: { tags_in_container: val(f.tag_count), ga4_tags: val(f.screen_tags_ga4), ads_tags: val(f.screen_tags_ads), meta_tags: val(f.screen_tags_meta), shopify_pixel_on: val(sp), shopify_capi_on: val(sc), meta_shows_capi_on: val(mc) }, unit: 'tags', used: [...Object.values(f), sp, sc, mc], unknown };
};

// ---- problem 5
M.tools_vs_shopify = (g, kept) => {
  const o = g('shopify.list.orders'); if (!o) return null;
  const used = [o], unknown = [], tools = [], ow = ordersWindow(o, kept);
  const orders = (from, to) => (from && to ? ordersInRange(o.rows, from, to).length : null);
  const add = (tool, count, win, it, how) => {
    const rw = realWindow(win), same = !!rw;
    const sh = same ? orders(rw.from, rw.to) : null;
    used.push(...it);
    tools.push({ tool, how, purchases: round(count, 1), window: rw || win || null, window_label: win && !rw ? String(win.from) : null, shopify_orders_same_days: sh, ratio_to_shopify: sh ? round(count / sh, 3) : null, gap_orders: sh !== null ? round(count - sh, 1) : null, same_days: same });
    if (!same) unknown.push({ what: `the dates ${tool} counted over, to compare with Shopify orders on the same days`, need: 'window on ' + it[0].ref });
  };
  const mc = g('meta_ads.list.campaigns'), me = g('meta_events.list.events'), gd = g('google_analytics.list.purchases_by_day'), gf = g('google_analytics.fig.funnel_purchase'), con = g('google_ads.list.conversions');
  if (mc) add('Meta Ads Manager', sum(mc.rows, 'purchases'), mc.window, [mc], 'sum of campaign purchases');
  else unknown.push({ what: 'Meta Ads Manager purchases', need: 'meta_ads.list.campaigns' });
  if (me) { const r = me.rows.find(r => norm(r.event) === 'purchase'); if (r) add('Meta pixel and server events', num(r.received), me.window, [me], 'Purchase events received'); }
  else unknown.push({ what: 'Meta purchase events', need: 'meta_events.list.events' });
  if (gd) add('Google Analytics', sum(gd.rows, 'purchases'), gd.window || { from: gd.rows.map(r => r.date).sort()[0], to: gd.rows.map(r => r.date).sort().at(-1) }, [gd], 'purchases by day');
  else if (gf) add('Google Analytics', num(gf.value), gf.window, [gf], 'purchase users in the funnel');
  else unknown.push({ what: 'Google Analytics purchases', need: 'google_analytics.list.purchases_by_day' });
  if (con) { const rs = con.rows.filter(r => r.goal === 'Purchases'); if (rs.length) add('Google Ads', Math.max(...rs.map(r => num(r.conversions))), con.window, [con], 'largest purchase action'); }
  else unknown.push({ what: 'Google Ads purchases', need: 'google_ads.list.conversions' });
  const dated = tools.filter(t => t.ratio_to_shopify !== null);
  const claimed = dated.reduce((t, x) => t + x.purchases, 0);
  return { value: { shopify_window: ow, tools, tools_compared: dated.length, max_gap: dated.length ? round(Math.max(...dated.map(t => Math.abs(t.ratio_to_shopify - 1))), 3) : null, tools_claim_together_vs_orders: dated.length > 1 ? 'tools together claim ' + round(claimed, 0) + ' purchases; Shopify orders are counted per tool window, so only compare tool by tool' : null }, unit: 'purchases', used, unknown };
};

// ---- problem 6
M.remitted_vs_pending = g => {
  const r = g('shipping.list.remittances'), p = g('shipping.fig.pending_amount'), d = g('shipping.fig.cod_delivered_amount');
  const rem = sum(r.rows, 'amount'), pend = num(p.value);
  const unknown = d ? [] : [{ what: 'cash on delivery value of delivered orders, to compare with what was remitted', need: 'shipping.fig.cod_delivered_amount' }];
  return { value: { remitted: round(rem), pending: round(pend), remittances: r.rows.length, share_pending: round(share(pend, rem + pend), 4), cod_delivered: d ? num(d.value) : null, delivered_not_remitted: d ? round(num(d.value) - rem) : null }, unit: 'rupees', used: [r, p, d], unknown };
};
M.weight_disputes = g => { const n = g('shipping.fig.disputes_open'), a = g('shipping.fig.disputed_amount'); return { value: { open: num(n.value), amount: a ? num(a.value) : null }, unit: 'disputes', used: [n, a], unknown: a ? [] : [{ what: 'value of open weight disputes', need: 'shipping.fig.disputed_amount' }] }; };
M.shopify_refunds = g => { const n = g('shopify.fig.refunded_orders'); return { value: { refunded_orders: num(n.value) }, unit: 'orders', used: [n], unknown: [] }; };

// ---- problem 7
M.funnel_drop_step = g => {
  const keys = [['view_item', 'funnel_view_item'], ['add_to_cart', 'funnel_add_to_cart'], ['begin_checkout', 'funnel_begin_checkout'], ['purchase', 'funnel_purchase']];
  const used = [], pts = [];
  const sess = g('google_analytics.fig.funnel_sessions'); if (sess) { used.push(sess); pts.push({ step: 'session', n: num(sess.value) }); }
  for (const [s, f] of keys) { const x = g('google_analytics.fig.' + f); if (x) { used.push(x); pts.push({ step: s, n: num(x.value) }); } }
  const unknown = [];
  if (pts.length < 2) {
    const sh = [['session', 'sessions_total'], ['add_to_cart', 'sessions_added_to_cart'], ['begin_checkout', 'sessions_reached_checkout'], ['purchase', 'sessions_completed']];
    pts.length = 0; for (const [s, f] of sh) { const x = g('shopify.fig.' + f); if (x) { used.push(x); pts.push({ step: s, n: num(x.value) }); } }
  }
  if (pts.length < 2) return null;
  const rates = [];
  for (let i = 1; i < pts.length; i++) rates.push({ from: pts[i - 1].step, to: pts[i].step, reached_from: pts[i - 1].n, reached_to: pts[i].n, pass_rate: round(share(pts[i].n, pts[i - 1].n), 4), lost_share: round(1 - share(pts[i].n, pts[i - 1].n), 4) });
  const afterCart = rates.filter(r => r.from === 'add_to_cart' || r.from === 'begin_checkout');
  const worst = (afterCart.length ? afterCart : rates).reduce((a, b) => (!a || b.pass_rate < a.pass_rate ? b : a), null);
  const walk = g('walk.list.walk_findings'); if (walk) used.push(walk);
  const here = walk ? walk.rows.filter(r => r.step === worst.from || r.step === worst.to).map(r => ({ step: r.step, finding: r.finding })) : null;
  if (!walk) unknown.push({ what: 'what the store walk found at that step', need: 'walk.list.walk_findings' });
  return { value: { steps: rates, drop_step: { from: worst.from, to: worst.to, lost_share: worst.lost_share, lost_shoppers: worst.reached_from - worst.reached_to }, walk_findings_at_step: here, step_choice: 'lowest pass rate from add to cart onward (earlier steps always lose most shoppers)' }, unit: 'share', used, unknown };
};
M.abandoned_checkouts = g => {
  const a = g('shopify.fig.abandoned_checkouts'), c = g('shopify.fig.sessions_reached_checkout');
  return { value: { abandoned_checkouts: num(a.value), sessions_reached_checkout: c ? num(c.value) : null, share_of_checkouts: c ? round(share(num(a.value), num(c.value)), 4) : null }, unit: 'checkouts', used: [a, c], unknown: c ? [] : [{ what: 'sessions that reached checkout', need: 'shopify.fig.sessions_reached_checkout' }] };
};
M.phone_vs_desktop = g => {
  const d = g('google_analytics.list.by_device');
  const rows = d.rows.map(r => ({ device: r.device, sessions: num(r.sessions), purchases: r.purchases === undefined ? null : num(r.purchases), purchases_per_100_sessions: r.purchases === undefined ? null : round(100 * share(num(r.purchases), num(r.sessions)), 2) }));
  return { value: { rows }, unit: 'purchases per 100 sessions', used: [d], unknown: rows.some(r => r.purchases === null) ? [{ what: 'purchases by device', need: 'google_analytics.list.by_device purchases' }] : [] };
};

// ---- problem 8
M.indexed_and_advertised = g => {
  const ix = g('search_console.fig.indexed'), nx = g('search_console.fig.not_indexed'), pi = g('search_console.fig.product_pages_indexed'), pn = g('search_console.fig.product_pages_not_indexed_screen');
  const nc = g('google_ads.fig.merchant_no_campaign'), ne = g('google_ads.fig.merchant_not_eligible'), el = g('google_ads.fig.merchant_eligible'), li = g('google_ads.fig.merchant_limited');
  const unknown = [], v = {};
  if (ix && nx) v.pages = { indexed: num(ix.value), not_indexed: num(nx.value), share_not_indexed: round(share(num(nx.value), num(ix.value) + num(nx.value)), 4) }; else unknown.push({ what: 'pages in Google and not', need: 'search_console.fig.indexed, not_indexed' });
  if (pi && pn) v.product_pages = { indexed: num(pi.value), not_indexed: num(pn.value), share_not_indexed: round(share(num(pn.value), num(pi.value) + num(pn.value)), 4) }; else unknown.push({ what: 'product pages in Google and not', need: 'search_console.fig.product_pages_indexed' });
  if (nc && ne) { const tot = num(ne.value) + num(el?.value) + num(li?.value); v.products = { total: tot, no_campaign: num(nc.value), share_no_campaign: round(share(num(nc.value), tot), 4) }; }
  else unknown.push({ what: 'products with no campaign', need: 'google_ads.fig.merchant_no_campaign' });
  return { value: v, unit: 'pages and products', used: [ix, nx, pi, pn, nc, ne, el, li], unknown };
};
M.feed_and_stock_issues = g => {
  const keys = ['google_ads.fig.merchant_disapproved', 'google_ads.fig.merchant_out_of_stock', 'meta_events.fig.catalog_errors', 'meta_events.fig.catalog_items'], it = keys.map(g), mi = g('search_console.list.merchant_issues');
  return { value: { google_disapproved: it[0] ? num(it[0].value) : null, google_out_of_stock: it[1] ? num(it[1].value) : null, meta_catalogue_errors: it[2] ? num(it[2].value) : null, meta_catalogue_items: it[3] ? num(it[3].value) : null, search_console_merchant_issues: mi ? mi.rows.map(r => ({ issue: r.issue, items: num(r.items) })) : null }, unit: 'items', used: [...it, mi], unknown: [] };
};

// ---- problem 9
M.repeat_buyers = g => {
  const r = g('shopify.fig.repeat_buyers'), c = g('shopify.fig.customer_count'), o = g('shopify.list.orders');
  const orders = o ? liveOrders(o.rows).length : null;
  const unknown = c ? [] : [{ what: 'how many customers bought, to turn the repeat count into a share', need: 'shopify.fig.customer_count' }];
  return { value: { repeat_buyers: num(r.value), customers: c ? num(c.value) : null, share_repeat: c ? round(share(num(r.value), num(c.value)), 4) : null, share_bought_once: c ? round(1 - share(num(r.value), num(c.value)), 4) : null, orders_in_window: orders }, unit: 'customers', used: [r, c, o], unknown };
};
M.repurchase_campaigns = g => {
  const c = g('meta_ads.list.campaigns'), ga = g('google_ads.list.audiences');
  const rows = c.rows.filter(r => r.audience === 'Repurchase');
  const unknown = [];
  const lists = ga ? ga.rows.filter(r => r.kind === 'Customer list').map(r => ({ status: r.status, members: r.members ?? null, size_status: r.size_status || null, stale: !!r.refresh_warning })) : null;
  if (!ga) unknown.push({ what: 'Google customer lists', need: 'google_ads.list.audiences' });
  if (!rows.length) unknown.push({ what: 'whether any Meta campaign targets past buyers (none is labelled that way)', need: 'meta_ads.list.campaigns audience' });
  return { value: { meta_repurchase_campaigns: rows.length, switched_off: rows.filter(r => OFF.has(r.delivery)).length, spend: round(sum(rows, 'spend')), google_customer_lists: lists }, unit: 'campaigns', used: [c, ga], unknown };
};

// ======================================================================= strength (comparable 0..1 share per problem, with its basis)
const STRENGTH = {
  1: m => { const v = m.rto_cod_vs_prepaid?.value; return v && v.cod_return_rate !== null && v.cod_return_rate !== undefined ? v.cod_return_rate : null; },
  2: m => { const v = m.orders_timeline?.value; return v && v.drop_found ? v.change_point.fall : null; },
  3: m => { const v = m.spend_share_by_audience?.value; return v && v.share.cold !== null && !(v.share.unlabelled > 0.5) ? v.share.cold : null; },      // run 3: most spend not labelled is not a measured gap
  4: m => m.step_reach?.value?.share_not_arrived ?? null,
  5: m => { const v = m.tools_vs_shopify?.value; return v && v.max_gap !== null ? Math.min(1, v.max_gap) : null; },
  6: m => m.remitted_vs_pending?.value?.share_pending ?? null,
  7: m => m.funnel_drop_step?.value?.drop_step?.lost_share ?? null,
  8: m => { const v = m.indexed_and_advertised?.value; if (!v) return null; const c = [v.pages?.share_not_indexed, v.product_pages?.share_not_indexed, v.products?.share_no_campaign].filter(x => x !== null && x !== undefined); return c.length ? Math.max(...c) : null; },
  9: m => m.repeat_buyers?.value?.share_bought_once ?? null
};

// ======================================================================= engine
export function computeProblems(kept, { defs = DEF, today = null } = {}) {
  if (!defs) return null;
  TODAY = today;
  const problems = [];
  for (const P of defs.problems) {
    const ms = {}, outMs = [];
    for (const md of P.measurements) {
      const found = md.needs.map(n => ({ n, got: look(kept, n.ref) }));
      const missingReq = found.filter(x => x.n.req && !x.got);
      const g = ref => look(kept, ref);
      const inputs = found.map(x => ({ ref: x.n.ref, state: x.got ? 'kept' : 'missing', label: x.got ? labelOf([x.got]) : null }));
      const miss = found.filter(x => !x.got).map(x => ({ what: x.n.ref, export: defs.exports[x.n.export] || x.n.export }));
      let r = null;
      if (!missingReq.length && found.some(x => x.got)) { try { r = M[md.id](g, kept); } catch (e) { r = null; miss.push({ what: 'could not compute: ' + e.message, export: '' }); } }
      const unknown = [];
      if (r) for (const u of r.unknown || []) { const n = found.find(x => u.need && u.need.includes(x.n.ref)); unknown.push({ what: u.what, export: n ? defs.exports[n.n.export] : null, needs: u.need }); }
      if (!r) for (const x of missingReq) unknown.push({ what: x.n.ref, export: defs.exports[x.n.export] || x.n.export, needs: x.n.ref });
      const seen = new Set(unknown.map(u => u.needs));
      for (const x of found) if (!x.got && !x.n.req && !seen.has(x.n.ref) && !(r && r.unknown?.some(u => u.need && u.need.includes(x.n.ref)))) unknown.push({ what: x.n.ref, export: defs.exports[x.n.export], needs: x.n.ref });
      const usedItems = r ? (r.primary || r.used || []).filter(Boolean) : [];      // a measurement is labelled by the inputs of its primary measure; side series carry their own labels
      const state = !r ? 'unknown' : unknown.length ? 'partial' : 'computed';
      const out = { id: md.id, state, value: r ? r.value : null, unit: r ? r.unit : null, label: r ? labelOf(usedItems) : null, inputs, unknown };
      if (r && r._dated) delete r._dated;
      ms[md.id] = r ? { value: r.value } : null;
      outMs.push(out);
    }
    const prim = outMs.find(x => x.id === P.primary);
    const strength = prim && prim.state !== 'unknown' ? (STRENGTH[P.n](ms) ?? null) : null;
    const states = outMs.map(m => m.state);
    const pstate = states.every(s => s === 'unknown') ? 'unknown' : states.every(s => s === 'computed') ? 'computed' : 'partial';
    problems.push({
      n: P.n, id: P.id, owner_words: P.owner_words, state: pstate,
      gap: strength === null ? null : { measurement: P.primary, strength: round(strength, 4), basis: P.strength_basis, label: prim.label },
      measurements: outMs,
      unknowns: outMs.flatMap(m => m.unknown.map(u => ({ measurement: m.id, ...u })))
    });
  }
  return { schema: 1, problems, headline: chooseHeadline(problems, kept, defs) };
}

const confident = l => l && !['unconfirmed', 'owner_unverified'].includes(String(l).split(' ')[0]);
export function chooseHeadline(problems, kept, defs = DEF) {
  const H = defs.headline, lead = H.lead_when_kept;
  const kv = look(kept, 'shipping.fig.rto_cod') || look(kept, 'shipping.fig.rto_prepaid') || look(kept, 'shipping.list.courier_summary') || look(kept, 'shipping.list.returns_by_state');
  const ranking = problems.filter(p => p.gap).map(p => ({ n: p.n, id: p.id, strength: p.gap.strength, label: p.gap.label, basis: p.gap.basis })).sort((a, b) => b.strength - a.strength);
  if (kv) {
    const p = problems.find(x => x.n === lead.problem);
    return { n: p.n, id: p.id, owner_words: p.owner_words, reason: 'shipping_kept', measured: !!p.gap, gap: p.gap, ranking };
  }
  if (!ranking.length) return { n: null, id: null, reason: 'no_gap_measured', measured: false, gap: null, ranking };
  const top = ranking[0].strength;
  const rank = n => H.priority.indexOf(n);
  const pool = ranking.filter(r => top - r.strength <= H.tie_gap);
  const sureFirst = pool.filter(r => confident(r.label));
  const pick = (sureFirst.length ? sureFirst : ranking.filter(r => confident(r.label)).length ? ranking.filter(r => confident(r.label)).slice(0, 1) : pool).sort((a, b) => rank(a.n) - rank(b.n))[0];
  const p = problems.find(x => x.n === pick.n);
  return { n: p.n, id: p.id, owner_words: p.owner_words, reason: pool.length > 1 ? 'strongest_gap_tie_by_priority' : 'strongest_gap', measured: true, gap: p.gap, ranking };
}
