// The report's data side: what the readers kept -> the nine problems (problems.js) -> one view model for report-view.js. Plain code, read-only, no wording about fixes.
// Never throws into the report: any part that cannot be built is left out and the page still renders (every audit ends with a report).
import { computeProblems } from './problems.js';
import { READINESS } from './readiness.js';
import { RW, SOURCE_LABEL, SOURCE_ORDER } from './report-wording.js';
import { dm } from './report-charts.js';
import { isCounted } from './orders-rule.js';
import { buildFindings, moreChecksLines, FINDING_DEFS, PROBLEM_TITLES, labelWords } from './findings.js';

const n0 = v => Math.round(Number(v)).toLocaleString('en-IN');
const f1 = v => (Math.round(Number(v) * 10) / 10).toLocaleString('en-IN');
const pct = v => `${Math.round(Number(v) * 1000) / 10}%`;
const money = v => '\u20b9' + n0(v);

const PAY_STATUS = { paid: 'Paid', partially_paid: 'Partially paid', refunded: 'Refunded' }, FUL_STATUS = { unfulfilled: 'Unfulfilled', fulfilled: 'Fulfilled' };      // only the states the problems read; any other state is left unset
// ---- the kept data, one view per source id, in the shape problems.js reads (its header documents it)
export function keptFromReaders({ readers = {}, memory = null } = {}) {
  const kept = {};
  for (const [id, r] of Object.entries(readers)) {
    let view = null;
    try { view = r && r.observed ? r.observed() : null; } catch { view = null; }
    if (!view || (view.state === 'none' && !Object.keys(view.figures || {}).length && !Object.keys(view.lists || {}).length)) continue;
    // critic r1 item 7: when the owner gives the shipping export only, its counts (file_rto_cod ...) stand in for the screen figure of the same name, so the cash on delivery and prepaid returns are used, not reported as not read
    if (id === 'shipping' && view.figures) { view = { ...view, figures: { ...view.figures } }; for (const n of Object.keys(view.figures)) if (n.startsWith('file_') && !(n.slice(5) in view.figures)) view.figures[n.slice(5)] = view.figures[n]; }
    kept[id === 'store_walk' ? 'walk' : id] = { figures: view.figures || {}, lists: view.lists || {}, ...(view.window ? { window: view.window } : {}) };
  }
  const rows = memory?.data?.shopifyRows;
  if (memory?.sources?.shopify?.state === 'read' && Array.isArray(rows) && rows.length) {
    const sh = kept.shopify || (kept.shopify = { figures: {}, lists: {} });
    const lab = memory.sources.shopify.via === 'file' ? 'file' : memory.sources.shopify.countChecked ? 'matched' : 'seen_once';
    if (!sh.lists.orders) sh.lists.orders = { rows: rows.map(r => ({ date: r.created, total: r.total, cancelled: !!r.cancelled, test: !!r.test, ...(PAY_STATUS[r.financial] ? { payment_status: PAY_STATUS[r.financial] } : {}), ...(FUL_STATUS[r.fulfillment] ? { fulfilment_status: FUL_STATUS[r.fulfillment] } : {}), payment_method: r.payment === 'cod' ? 'cash_on_delivery' : r.payment === 'prepaid' ? 'prepaid' : 'other' })), label: lab, n: rows.length, of: null };
    if (!sh.window && memory.store?.window?.from) sh.window = { from: memory.store.window.from, to: memory.store.window.to };
  }
  return kept;
}

export function reportProblems({ readers, memory, kept = null, today = null } = {}) {
  try {
    const k = kept || keptFromReaders({ readers, memory });
    const result = computeProblems(k, { today });
    return result ? { kept: k, ...result } : null;
  } catch { return null; }
}

// ---- the problem at the top
const TITLE = PROBLEM_TITLES;      // one list of the nine problems in the owner's words (data/findings.json)
const meas = (p, id) => p.measurements.find(m => m.id === id && m.value);

function dailyOrders(kept, window) {
  const l = kept?.shopify?.lists?.orders; if (!l || !Array.isArray(l.rows)) return [];
  const by = new Map();
  for (const r of l.rows) { if (!isCounted(r)) continue;      // the one order rule (orders-rule.js)
   const d = String(r.date || '').slice(0, 10); if (d) by.set(d, (by.get(d) || 0) + 1); }
  const ds = [...by.keys()].sort(); if (!ds.length) return [];
  const from = window?.from || ds[0], to = window?.to || ds[ds.length - 1], out = [];
  for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z') && out.length < 400; t += 864e5) { const d = new Date(t).toISOString().slice(0, 10); out.push({ date: d, value: by.get(d) || 0 }); }
  return out;
}

function headlineFor(P, kept) {
  const H = P?.headline; if (!H || !H.n || (!H.measured && H.n !== 1)) return null;      // cash on delivery returns lead whenever shipping was read: with the counts that are known, never nothing
  const p = P.problems.find(x => x.n === H.n); if (!p) return null;
  let title = TITLE[p.n], lead = '', chart = null;
  if (p.n === 1) {
    const v = meas(p, 'rto_cod_vs_prepaid')?.value;
    if (v) {
      const wd = v.window ? ` (${dm(v.window.from)} to ${dm(v.window.to)}, from your shipping file)` : '', unit = v.basis === 'parcels' ? 'parcels' : 'orders';      // critic r2: the dates the rate rests on are stated
      lead = v.cod_orders !== null && v.cod_orders !== undefined ? `Of ${n0(v.cod_orders)} cash on delivery ${unit}${wd}, ${n0(v.returned_cod)} came back. Of ${n0(v.prepaid_orders)} prepaid ${unit}, ${n0(v.returned_prepaid)} came back.` : `${n0(v.returned_cod)} cash on delivery orders and ${n0(v.returned_prepaid)} prepaid orders came back${wd}. No count of orders for the same dates was available, so no rate is shown.`;
      chart = v.cod_return_rate !== null && v.cod_return_rate !== undefined ? { kind: 'hbars', label: 'Share of orders that came back, cash on delivery against prepaid', items: [{ name: 'Cash on delivery', value: v.cod_return_rate * 100, text: pct(v.cod_return_rate), color: '#B8222A' }, { name: 'Prepaid', value: v.prepaid_return_rate * 100, text: pct(v.prepaid_return_rate) }] } : { kind: 'hbars', label: 'Orders that came back', items: [{ name: 'Cash on delivery', value: v.returned_cod, color: '#B8222A' }, { name: 'Prepaid', value: v.returned_prepaid }] };
    }
    else {      // shipping was read, but not the two return counts: say what the courier or state read showed
      const c = meas(p, 'returns_by_courier')?.value, st = meas(p, 'returns_by_state')?.value;
      if (c?.highest && c?.lowest && c.highest.courier !== c.lowest.courier) lead = RW.returns_courier.replace('{hi}', c.highest.courier).replace('{hr}', pct(c.highest.return_rate)).replace('{lo}', c.lowest.courier).replace('{lr}', pct(c.lowest.return_rate));
      else if (st?.overall_return_rate !== null && st?.overall_return_rate !== undefined) lead = RW.returns_state.replace('{r}', pct(st.overall_return_rate));
      else lead = RW.returns_read;
    }
  } else if (p.n === 2) {
    const v = meas(p, 'orders_timeline')?.value, cp = v?.change_point;
    if (cp && v.drop_found) {
      title = `Fewer people are buying since ${dm(cp.split)}.`;
      lead = `From about ${f1(cp.before_per_day)} orders a day to about ${f1(cp.after_per_day)} a day from ${dm(cp.split)}.`;
      chart = { kind: 'bars_by_day', label: `Bar chart of orders per day, ${dm(v.window.from)} to ${dm(v.window.to)}`, days: dailyOrders(kept, v.window), split: cp.split };
    } else if (v) lead = `${n0(v.orders_total)} orders in ${dm(v.window.from)} to ${dm(v.window.to)}.`;
  } else if (p.n === 3) {
    const v = meas(p, 'spend_share_by_audience')?.value;
    if (v) { const names = { cold: 'People who do not know you', warm: 'People who visited', buyers: 'Past buyers', mixed: 'Mixed', other: 'Other', unlabelled: 'Not labelled' }; lead = `Meta spend by who the campaigns aim at, ${money(v.spend_total)} in all.`; chart = { kind: 'hbars', label: 'Meta spend by audience', items: Object.entries(v.spend).filter(([, x]) => x > 0).map(([k, x]) => ({ name: names[k], value: x, text: `${money(x)} (${pct(v.share[k])})`, color: k === 'cold' ? '#B8222A' : undefined })) }; }
  } else if (p.n === 5) {
    const v = meas(p, 'tools_vs_shopify')?.value;
    if (v && v.tools?.length) {
      const sh = v.tools.find(t => t.shopify_orders_same_days !== null && t.shopify_orders_same_days !== undefined);
      lead = 'Each tool\u2019s own count of purchases next to your Shopify orders.';
      chart = { kind: 'hbars', label: 'Sales as each tool counts them', items: [...(sh ? [{ name: 'Shopify orders', value: sh.shopify_orders_same_days }] : []), ...v.tools.map(t => ({ name: t.tool, value: t.purchases, color: '#B8222A' }))] };
    }
  }
  if (!lead && p.gap) lead = `We measured ${p.gap.basis}: ${pct(p.gap.strength)}.`;
  const notes = [];
  if (p.gap?.label) notes.push((p.n === 2 ? `Computed from your Shopify orders (${labelWords(p.gap.label)}).` : `Measured from ${labelWords(p.gap.label)}.`) + ' This audit shows what changed and where. It does not prove which change caused it.');
  const unk = [...new Set(p.unknowns.filter(u => u.export).map(u => u.export))].slice(0, 2);      // the exact export only: the unknown's own name is an internal id, not the owner's words
  const bothRead = p.n === 1 && (meas(p, 'rto_cod_vs_prepaid')?.value?.cod_return_rate ?? null) !== null;      // critic r2: once the rate was measured from both reads, "Not measured yet ... same dates" is not said
  if (unk.length && !bothRead) notes.push('Not measured yet. To measure it: ' + unk.join('; ') + '.');
  return { title, lead, chart, notes, cta: true, n: p.n };
}

// ---- charts on cards, from the same measurements (numbers across sources)
const SALES_IDS = new Set(['purchase_tracking_collapse', 'meta_purchase_unheard', 'google_purchase_unseen', 'meta_counts_refused_cod']);
function chartForFinding(f, P) {
  if (!f.id || !P) return null;
  if (SALES_IDS.has(f.id)) {
    const p5 = P.problems.find(x => x.n === 5), v = meas(p5 || { measurements: [] }, 'tools_vs_shopify')?.value;
    if (v && v.tools?.length) { const sh = v.tools.find(t => t.shopify_orders_same_days !== null && t.shopify_orders_same_days !== undefined); return { kind: 'hbars', label: 'Sales as each tool counts them', items: [...(sh ? [{ name: 'Shopify orders', value: sh.shopify_orders_same_days }] : []), ...v.tools.map(t => ({ name: t.tool, value: t.purchases, color: '#B8222A' }))] }; }
  }
  return null;
}

// ---- sources: which were read, what we saw, what is not read yet
const exportFor = id => READINESS?.export?.[id] || (id === 'store_walk' ? RW.export_walk : RW.export_generic);
function sourceStates({ st, engine, seen }) {
  const read = new Set(), seenBy = Object.fromEntries((seen || []).map(b => [b.id, b]));
  for (const id of Object.keys(st?.sources || {})) if (st.sources[id]?.state === 'read') read.add(id);
  for (const e of engine || []) if (e.state === 'read') read.add(e.id);
  for (const b of seen || []) if (b.state !== 'unconfirmed' && b.state !== 'none') read.add(b.id);
  return { read, seenBy };
}

export function buildViewModel({ state, parts, problems = null, kept = null, seen = null, engine = [], storeLogoUrl = null, storeNameOverride = null, framing = {}, codAnswer = null, shippingHeld = false, today = null }) {
  const s = parts.s, st = state;
  const { read, seenBy } = sourceStates({ st, engine, seen });
  const labelOf = id => (engine.find(e => e.id === id)?.label) || seenBy[id]?.label || SOURCE_LABEL[id] || id;
  const findings = s.findings.map(f => ({ headline: f.opening, short: f.why, how: (f.read || []), chart: f.chart || chartForFinding(f, problems), id: f.id }));
  const headline = problems ? headlineFor(problems, kept) : null;
  // the reasons the data layer found (data/findings.json): the headline's own problem first, then the rest in problem order; a reason the approved-text model already states is not repeated
  const fresh = problems ? buildFindings({ problems, kept: kept || problems.kept, today, skipIds: findings.map(f => f.id), framing }) : [];
  const rank = f => (f.background ? 2 : f.problem === problems?.headline?.n ? 0 : 1);      // critic r1: background cards (a paused Google Ads account) come after the reasons
  fresh.sort((a, b) => rank(a) - rank(b));
  findings.push(...fresh.map(f => ({ headline: f.headline, short: f.short, how: f.how, tags: f.tags, chart: f.chart, id: f.id, reasonFor: f.reasonFor, problem: f.problem, background: !!f.background })));
  const notRead = [], ids = [...new Set([...SOURCE_ORDER, ...engine.map(e => e.id)])];
  for (const id of ids) { if (read.has(id)) continue; if (id === 'shipping' && shippingHeld) { notRead.push({ label: labelOf(id), export: READINESS?.held_privacy || RW.held_shipping, held: true }); continue; }      // Shipping waits for her privacy word: the page says so and never asks for the export
    if (id === 'store_walk' && !engine.some(e => e.id === 'store_walk')) continue; notRead.push({ label: labelOf(id), export: exportFor(id) }); }
  const saw = (seen || []).map(b => ({ label: b.label, lines: b.lines, unconfirmed: b.state === 'unconfirmed' })).filter(b => b.lines.length);
  const notices = [];
  if (problems && !FINDING_DEFS) notices.push(RW.findings_unavailable);      // the reasons could not be built: the page says so instead of showing an empty section
  if (codAnswer?.answered) notices.push(codAnswer.provenance === 'host' ? RW.cod_answer_host : RW.cod_answer_chat);
  else if (s.payNote) notices.push(s.payNote);
  const none = !headline && !findings.length;
  const vm = { storeName: storeNameOverride || st.store?.name, storeLogoUrl, window: s.window, headline, lead: none ? (s.count || (saw.length ? RW.nothing_found : RW.none_headline)) : '', leadNotes: none && notRead.length ? [RW.partial_report] : [], findings, saw, notRead, notices, moreChecks: moreChecksLines(s.block || null, findings.map(f => f.id)) };
  if (!headline && findings.length) { const f = findings.shift(); vm.headline = { title: f.headline, lead: f.short, chart: f.chart, notes: f.how, cta: true }; vm.findings = findings; vm.headline.fromFinding = true; }
  return vm;
}
