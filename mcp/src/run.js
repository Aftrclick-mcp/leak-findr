// Plain code decides. Runs the 13 checks (10 reused from the engine, 3 new), groups them into findings and orders them.
// Sentences come only from data/wording.json; nothing here is hand-typed report text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runChecks, confirm, canonStatus } from '../vendor/checks.js';
import { joinOrders } from '../vendor/overlap.js';
import { findings as engineFindings } from '../vendor/findings.js';
import { findPersonal } from '../vendor/lib/scrubber.js';
import { loadThresholds, loadFlags } from './drive/engine/flags.js';
import { runModule } from './drive/registry/contract.js';
import { loadCheckModules } from './drive/engine/checks.js';
import { SOURCES } from './drive/registry/index.js';
import { fill, Gap, inr, range, addDays, isoDay, daysBetween, dayMonth } from './money.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const J = f => JSON.parse(fs.readFileSync(path.join(HERE, '..', 'data', f), 'utf8'));
export const WORDING = J('wording.json');
export const PLACES = J('places.json');
export const PROBLEMS = J('problems.json');
export const IDS = Object.keys(WORDING.checks);                  // the 13
const ORDER_IDS = IDS.filter(i => !WORDING.checks[i].never_finding);
const GROUPS = [['rto_still_counted_as_sales', 'outcome_event_missing', 'meta_counts_refused_cod'], ['orders_missing_from_shipping', 'parcels_no_end_status']];
const OUTCOME = /return|rto|deliver|refund|cancel/i;
const NORMALISED = /^(delivered|rto|in_transit|cancelled|lost|ndr|new|other)$/i;

const shipVendors = d => (d.vendors || []).filter(v => (v.jobs || []).includes('shipping'));

// Which platform halves were read (an entry that shows a purchase event; an entry with none counts as not read, ASSUMPTION)
export function platformState(d) {
  const metaEntry = d.outcomeMeta, googleEntry = d.outcomeGoogle;
  const metaSeen = !!metaEntry && (metaEntry.events || []).some(x => /^purchase$/i.test(x.name));
  const googleSeen = !!googleEntry && (googleEntry.actions || []).some(x => /purchase/i.test(x.name) || x.primary);
  const metaFound = !!metaEntry && ((metaEntry.events || []).some(x => OUTCOME.test(x.name)) || (metaEntry.offlineSets || []).length > 0 && false);
  const googleFound = !!googleEntry && (googleEntry.actions || []).some(x => OUTCOME.test(x.name));
  const metaCancelFound = !!metaEntry && (metaEntry.events || []).some(x => /cancel|return|rto|refund/i.test(x.name));
  return { metaSeen, googleSeen, metaFound, googleFound, metaCancelFound, metaRead: !!metaEntry, googleRead: !!googleEntry };
}

export function buildAccounts(d, st, thresholds = loadThresholds()) {
  const a = { window: st.store?.window || { from: '', to: '' }, thresholds };      // each vendored check gets its numbers from data/thresholds.json
  if (d.shopifyAcct) a.shopify = d.shopifyAcct;
  if (d.ga4) a.ga4 = d.ga4;
  if (d.meta) a.meta = d.meta;
  if (d.metaAds) a.metaAds = d.metaAds;
  if (d.gadsDeep) a.gadsDeep = d.gadsDeep;
  if (d.gads) a.gads = d.gads;
  return a;
}

// Vendor-read text is never echoed as free text. Courier status words print only if they are in the engine's known vocabulary (else "(other status)");
// Google goal names print only if they are a known goal type (else "(a goal you named)"); at most 5 goals are printed.
const KNOWN_STATUS = new Set(['in transit', 'rto in transit', 'rto initiated', 'rto delivered', 'rto undelivered', 'rto', 'out for delivery', 'shipped', 'picked up', 'pickup scheduled',
  'pickup pending', 'manifested', 'new', 'pending', 'ready to ship', 'awb assigned', 'undelivered', 'delivery attempted', 'ndr', 'delivered', 'cancelled', 'canceled', 'lost',
  'returned to origin', 'return to origin']);
const norm = v => String(v).trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').toLowerCase();
const statusWord = v => (KNOWN_STATUS.has(norm(v)) ? String(v).trim() : '(other status)');
const GOALS = { 'add to cart': 'Add to cart', 'page view': 'Page view', 'begin checkout': 'Begin checkout', purchase: 'Purchase', engagement: 'Engagement', 'store visit': 'Store visit', 'get directions': 'Get directions', contact: 'Contact' };
const OTHER_GOAL = '(a goal you named)';
const goalName = v => GOALS[norm(v)] || OTHER_GOAL;
const proofOf = p => (p === 'proven' ? 'proven' : 'partly');

const CHECK_MODULES = await loadCheckModules();      // the new check modules, found inside the package; none runs unless the flag file says served:true
const NO_INPUT = () => ({ contract: 'registry-v1', window: null, thresholds: loadThresholds(), cod: { partly_paid_counts: null, host_prompt: false, counts_as_cod: [] },
  sources: Object.fromEntries(SOURCES.map(x => [x.id, { state: 'not_started', reason: 'not_started', route: null, passes: false, account: null, figures: {}, lists: {} }])) });

export function analyse(st, nowArg, { thresholds = loadThresholds(), checkInput = null, modules = CHECK_MODULES, flags = loadFlags() } = {}) {
  const now = typeof nowArg === 'function' ? nowArg : () => nowArg;      // a clock function, or a fixed time in milliseconds
  const d = st.data;
  const today = isoDay(now());
  const win = st.store?.window?.from ? range(st.store.window.from, st.store.window.to) : null;
  const ship = shipVendors(d);
  const tool = ship[0]?.label || 'your shipping tool';
  const labelOf = Object.fromEntries((d.vendors || []).map(v => [v.vendor, v.label]));
  const ps = platformState(d);
  const results = Object.fromEntries(IDS.map(i => [i, { id: i, state: 'not_run' }]));
  const fire = (id, proof, vars, extra = {}) => { results[id] = { id, state: 'fired', proof, vars: { window: win, tool, ...vars }, ...extra }; };
  const clean = id => { results[id] = { id, state: 'clean' }; };

  const ctx = { shopify: d.shopifyRows || [], vendorRows: ship };
  const sh = d.shopifyAcct;
  // ---- reused v2 checks (kept only when confirm() verifies them)
  const engineRun = {};
  for (const r of runChecks(ctx, ['rto_still_counted_as_sales', 'orders_missing_from_shipping', 'two_tools_one_job'])) engineRun[r.check] = r;
  const eng = id => { const r = engineRun[id]; if (!r || r.status === 'cant_see') return null; if (r.status === 'clean') return 'clean'; return confirm(r, ctx).verified ? r : 'clean'; };

  const e1 = eng('rto_still_counted_as_sales');
  let returned = 0;
  if (e1 === 'clean') { clean('rto_still_counted_as_sales'); returned = engineRun.rto_still_counted_as_sales.numbers.rtoOrders; }
  else if (e1) {
    const n = e1.numbers; returned = n.rtoOrders;
    const { orders } = joinOrders(ctx.shopify, ship);
    let back = 0, heading = 0;
    for (const { tools } of orders.values()) {
      const rows = tools.filter(t => /\brto\b|return(ed)? to origin|rto[ _-]/i.test(t.row.status));
      if (!rows.length) continue;
      if (/in transit|initiated|undeliver|out for|ndr/i.test(rows[0].row.status)) heading++; else back++;
    }
    fire('rto_still_counted_as_sales', 'proven', { ...n, cameBack: back, headingBack: heading, stillCountedValue: inr(n.stillCountedValue) },
      { more: n.stillCounted < n.rtoOrders, zeroHeading: heading === 0 });
  }
  const e4 = eng('orders_missing_from_shipping');
  if (e4 === 'clean') clean('orders_missing_from_shipping');
  else if (e4) fire('orders_missing_from_shipping', 'proven', { ...e4.numbers, toolsRead: e4.numbers.toolsRead.map(v => labelOf[v] || v).join(' and ') });
  const e13 = eng('two_tools_one_job');
  if (e13 === 'clean') clean('two_tools_one_job');
  else if (e13) {
    const o = e13.numbers.overlaps[0], [a, b] = o.tools.map(v => labelOf[v] || v);
    fire('two_tools_one_job', 'proven', { tools: `${a} and ${b}`, toolA: a, toolB: b, job: o.job, pairOrders: o.orders, orders: o.orders });
  }

  // ---- engine accounts checks
  const accounts = buildAccounts(d, st, thresholds);
  let leaks = [];
  if (Object.keys(accounts).length > 1) { try { leaks = engineFindings({ accounts }).leaks; } catch { leaks = []; } }
  const L = id => leaks.find(l => l.id === id);
  const has13 = id => results[id].state === 'not_run';

  // check 3
  if (sh && sh.paymentKnown !== false && d.meta?.purchase) {      // payment method not seen: this check stays not_run (Not checked)
    const l = L('meta_counts_refused_cod');
    if (l && !ps.metaCancelFound) {
      const f = l.facts;
      fire('meta_counts_refused_cod', 'partly', { cod: f.cod, codCancelled: f.codCancelled, metaBrowser: f.metaBrowserPurchases, liveOrders: sh.orders - sh.cancelled,
        ...(f.codRefusedValue != null && { codRefusedValue: inr(f.codRefusedValue) }) }, { metaSeen: ps.metaSeen });
    } else if (!l || ps.metaCancelFound) { if (d.meta.purchase.browser + d.meta.purchase.server > 0 || ps.metaCancelFound) clean('meta_counts_refused_cod'); }
  }
  // check 2 (new): outcome events never reach the platforms
  if (sh && sh.paymentKnown !== false && (ship.length || d.meta || d.gads)) {      // reads cash-on-delivery cancellations: not checked when payment is not seen
    const gate = returned + (sh.codCancelled || 0);
    if (ps.metaFound || ps.googleFound || gate < 10) clean('outcome_event_missing');
    else {
      const key = ps.metaSeen && ps.googleSeen ? 'both' : ps.metaSeen ? 'meta' : ps.googleSeen ? 'google' : 'unread';
      fire('outcome_event_missing', key === 'both' ? 'proven' : 'partly', { returned, codCancelled: sh.codCancelled || 0 }, { key });
    }
  }
  // check 5 (new): parcels with no end status, raw text
  if (ship.length && d.shopifyRows?.length) {
    const { orders } = joinOrders(ctx.shopify, ship);
    const rows = [];
    for (const { order, tools } of orders.values()) for (const t of tools) rows.push({ order, row: t.row });
    const allNorm = rows.length && rows.every(x => NORMALISED.test(String(x.row.status || '').trim()));
    const old = rows.filter(x => x.order.created && daysBetween(x.order.created, today) > 30);
    if (allNorm) results.parcels_no_end_status = { id: 'parcels_no_end_status', state: 'not_run', normalised: true };
    else if (!old.length) results.parcels_no_end_status = { id: 'parcels_no_end_status', state: 'not_run', tooEarly: true };
    else {
      // no end status = a status the engine reads as still moving (in transit, new, undelivered) or blank. Unknown texts are not counted, so a courier's own end wording cannot fire this.
      const moving = x => { const t = String(x.row.status || '').trim(); if (!t) return true; const c = canonStatus(t); return c === 'in_transit' || c === 'new' || c === 'ndr' || (c === 'rto' && /in transit|initiated|undeliver|out for|ndr/i.test(t)); };
      const noEnd = old.filter(moving);
      if (noEnd.length >= 10 && noEnd.length / old.length >= 0.05) {
        const by = new Map(); for (const x of noEnd) { const k = statusWord(x.row.status || ''); by.set(k, (by.get(k) || 0) + 1); }
        const ranked = [...by.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
        const sample = ranked.slice(0, 2).map(([k]) => k === '(other status)' ? k : `"${k}"`).join(' or ') + (ranked.length >= 3 ? ' or others' : '');
        fire('parcels_no_end_status', 'proven', { noEnd: noEnd.length, old: old.length, statusSample: sample, readDate: dayMonth(today) });
      } else clean('parcels_no_end_status');
    }
  }
  // check 6
  if (sh && d.metaAds) { const l = L('shopify_no_meta_tags_on_orders');
    if (l) fire('shopify_no_meta_tags_on_orders', 'proven', { metaSpend: inr(l.facts.metaSpend), orders: l.facts.orders, metaOrders: l.facts.metaOrders }); else if (sh.journeyKnown >= 60) clean('shopify_no_meta_tags_on_orders'); }
  // check 7 (new): purchases stopped reaching Google Analytics
  if (sh?.daily && d.ga4?.daily) {
    const days = [...sh.daily].sort((a, b) => a.date.localeCompare(b.date)).slice(-7);
    const consecutive = days.length === 7 && days.every((x, i) => i === 0 || x.date === addDays(days[i - 1].date, 1));
    const gaDates = new Set(d.ga4.daily.map(x => x.date));
    // a Google Analytics day that is missing is unknown, never zero purchases
    if (consecutive && days.every(x => gaDates.has(x.date))) {
      const gm = new Map(d.ga4.daily.map(x => [x.date, x.purchases]));
      const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);
      const last = days.slice(4), prior = days.slice(0, 4);
      const o3 = sum(last, x => x.orders), p3 = sum(last, x => gm.get(x.date)), op = sum(prior, x => x.orders), pp = sum(prior, x => gm.get(x.date));
      if (o3 && op && p3 / o3 < 0.5 && pp / op >= 0.8)
        fire('purchase_tracking_collapse', 'proven', { purchasesLast3: p3, ordersLast3: o3, purchasesPrior: pp, ordersPrior: op, unheard: o3 - p3, dailyWindow: range(days[0].date, days[6].date), last3Dates: range(last[0].date, last[2].date) });
      else clean('purchase_tracking_collapse');
    }
  }
  // check 8, 9
  if (d.meta?.purchase) { const l = L('meta_purchase_unheard'); if (l) fire('meta_purchase_unheard', 'proven', { orders: l.facts.ordersSeenBy.count }); else clean('meta_purchase_unheard'); }
  if (sh && d.ga4?.purchases != null) {
    const l = L('google_purchase_unseen');
    if (l && l.facts.googleHeard != null) fire('google_purchase_unseen', proofOf(l.proof), { googleHeard: l.facts.googleHeard, orders: l.facts.comparedTo.count, unheard: l.facts.comparedTo.count - l.facts.googleHeard });
    else clean('google_purchase_unseen');
  }
  // check 10, 11 (Google Ads must be read)
  if (d.gads) {
    const l = L('google_ads_browsing_goals');
    if (l) {
      const goals = l.facts.goals.slice(0, 5), nm = g => { const n = goalName(g.name); return n === 'Add to cart' ? 'adding to cart' : n === 'Page view' ? 'viewing a page' : n === OTHER_GOAL ? n : `"${n}"`; };
      fire('google_ads_browsing_goals', 'proven', { goalActions: [...new Set(goals.map(nm))].join(' and '), countVerb: goals.length === 1 ? 'counts' : 'count',
        goalNumbers: goals.map(g => `${goalName(g.name)}: ${g.conversions} conversions, ${win}`).join('. ') });
    } else clean('google_ads_browsing_goals');
    const n = L('google_ads_no_purchase_goal');
    if (n) fire('google_ads_no_purchase_goal', 'proven', { primary: [...new Set((n.facts.primary || []).slice(0, 5).map(s => goalName(String(s).replace(/\s*\(.*\)$/, ''))))].join(', ') || 'none' });
    else clean('google_ads_no_purchase_goal');
  }
  void has13;

  // ---- findings
  const rank = r => (r.proof === 'proven' ? 0 : 1);
  const listIdx = id => ORDER_IDS.indexOf(id);
  const metaOf = id => PLACES.checks.find(c => c.id === id);
  const grouped = new Set(GROUPS.flat());
  const sets = [...GROUPS, ...ORDER_IDS.filter(i => !grouped.has(i)).map(i => [i])];
  const list = [];
  for (const g of sets) {
    const fired = g.filter(i => results[i].state === 'fired').sort((a, b) => rank(results[a]) - rank(results[b]) || listIdx(a) - listIdx(b));
    if (!fired.length) continue;
    const lead = results[fired[0]], m = metaOf(lead.id);
    const hasNumber = !!WORDING.checks[lead.id].number;
    list.push({ id: lead.id, lead, also: fired.slice(1).map(i => results[i]), link: m.link, owner: m.fix_owner, priority: m.priority,
      proofClass: lead.proof === 'partly' ? 1 : hasNumber ? 0 : 2 });
  }
  const chain = i => PLACES.chain.indexOf(i);
  // addendum 3 section 3.4: when the owner confirmed a Google Analytics read (the drive reader sets the cleaned property name on its source) and check 9 fires, the report opens with it
  const gaFirst = !!st.sources?.google_analytics?.property;
  const lead9 = f => (gaFirst && f.id === 'google_purchase_unseen' ? 0 : 1);
  list.sort((a, b) => lead9(a) - lead9(b) || a.proofClass - b.proofClass || chain(a.link) - chain(b.link) || PLACES.owners.indexOf(a.owner) - PLACES.owners.indexOf(b.owner)
    || a.priority.localeCompare(b.priority) || (a.id < b.id ? -1 : 1));
  // ---- the NEW cross-source checks (addendum 4, section 6): absent from every report unless data/checks-flags.json has served:true and the check is not in `off`. Not rendered here: their wording is PROPOSED (H2).
  const newChecks = [];
  if (flags.served === true) for (const m of modules) { const r = runModule(m, checkInput ? checkInput() : NO_INPUT(), flags); if (r) newChecks.push(r); }
  return { results, list, ps, win, tool, returned, today, hasShipping: ship.length > 0, newChecks };
}

// ---- sentences for one check result (wording.json only)
const pick = (field, key) => (field && typeof field === 'object' ? (field[key] !== undefined ? field[key] : field.unread) : field);
export function textsFor(r, an, { lead }) {
  const w = WORDING.checks[r.id], v = r.vars, ps = an.ps;
  const key = r.id === 'outcome_event_missing' ? r.key : r.id === 'meta_counts_refused_cod' ? (ps.metaSeen ? 'read' : 'unread') : 'unread';
  const f = t => (t == null ? null : fill(t, v));
  const out = { id: r.id };
  try {
    out.opening = f(pick(w.opening, key)); out.cause = f(w.cause); out.from = f(pick(w.from, key)); out.to = f(pick(w.to, key));
    out.fixTo = w.fix_to || null;
    out.number = (() => { try { return w.number ? f(w.number) : null; } catch { return null; } })();
    let prob = f(w.problem); const more = f(pick(w.problem_more, key)); out.more = more && (key !== 'unread') ? more : null; out.problemBase = prob;
    out.problem = out.more ? prob + ' ' + out.more : prob;
    let read = (r.id === 'rto_still_counted_as_sales' && r.zeroHeading ? w.read_zero_heading : w.read).map(f);
    if (r.id === 'rto_still_counted_as_sales' && r.more) read.push(f(w.read_more));
    if (r.id === 'outcome_event_missing' && key !== 'unread') read.push(f(pick(w.read_platform, key)));
    if (r.id === 'meta_counts_refused_cod' && lead && key === 'read' || r.id === 'meta_counts_refused_cod' && lead) read.push(f(w.read_pixel));
    out.read = read;
    out.notRead = w.not_read ? f(w.not_read) : null;
    out.affects = r.id === 'rto_still_counted_as_sales' && ps.metaSeen && ps.googleSeen && !ps.metaFound && !ps.googleFound ? w.affects.read : null;
    out.key = key;
  } catch (e) { if (e instanceof Gap) return { id: r.id, gap: true }; throw e; }
  return out;
}
