// The findings layer: kept data + problems.js output -> finding cards (the reasons behind the one problem). Plain code, read-only, no fix steps, no store text.
// Wording lives in data/findings.json (templates and fragments). This file only computes the figures and fills the templates; a template whose figure is missing is left out.
// A card: { id, problem, reasonFor, headline, short, how[], tags[], chart }. "How we know" names the source, the page or screen or file, the window and the label of every input, from the kept data itself.
import fs from 'node:fs';
import { readPackageFile, hashOk } from './engine/loader.js';
import { addDays } from '../money.js';
import { ageDays, realWindow } from './problems.js';
import { countedOrders } from './orders-rule.js';
import { dm } from './report-charts.js';
import { SOURCE_LABEL } from './report-wording.js';

// The definitions load from the package only and must match their packed hash (data/data-hashes.json), like the source files. A file that fails either leaves no definitions; the report page then says the reasons could not be built.
let DEF = null, ERR = null;
try { const buf = readPackageFile('findings.json'); if (!hashOk('findings.json', buf)) throw new Error('hash_mismatch'); DEF = JSON.parse(buf.toString('utf8')); } catch (e) { DEF = null; ERR = String(e.reason || e.message || e).slice(0, 60); }
export const FINDINGS_LOAD_ERROR = ERR;
export const FINDING_DEFS = DEF;
export const PROBLEM_TITLES = DEF ? Object.fromEntries(Object.entries(DEF.problem_titles).map(([k, v]) => [Number(k), v])) : {};
const LABEL_WORDS = DEF?.label_words || {};
export const labelWords = l => { const s = String(l || ''); if (s.startsWith('partial')) { const rest = s.replace(/^partial\s*/, '').trim(); return rest ? `a partial read (${rest})` : 'a partial read'; } return LABEL_WORDS[s] || s; };

const DAYRE = /^\d{4}-\d{2}-\d{2}$/;
const n0 = v => Math.round(Number(v)).toLocaleString('en-IN');
const f1 = v => (Math.round(Number(v) * 10) / 10).toLocaleString('en-IN');
const pct = v => `${Math.round(Number(v) * 1000) / 10}%`;
const money = v => '\u20b9' + n0(v);
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const has = v => v !== undefined && v !== null && v !== '';
const words = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1));
// two tools are set side by side (a ratio) only when both counted over the same real dates
const sameWindow = (a, b) => { const x = realWindow(a, null), y = realWindow(b, null); return !!x && !!y && x.from === y.from && x.to === y.to; };
const winText = w => (!w ? '' : DAYRE.test(String(w.from)) && DAYRE.test(String(w.to)) ? `${dm(w.from)} to ${dm(w.to)}` : w.from && w.from === w.to ? String(w.from).toLowerCase() : '');

// which page of its source each kept figure came from (from the source data files), so "How we know" names a screen, not a figure
const FIGPAGE = {};
try {
  const dir = new URL('./data/sources/', import.meta.url);
  for (const f of fs.readdirSync(dir)) { const d = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')), src = (d.id || f.replace(/\.json$/, '')).replace(/^store_walk$/, 'walk'); for (const [pid, pg] of Object.entries(d.pages || {})) for (const n of Object.keys(pg.figures || {})) FIGPAGE[`${src}.${n}`] = pid; }
} catch { /* without it a figure is named by its own name */ }

// ---- templates: {name} filled from vars; a template with a missing figure is null
export function fill(tpl, vars) {
  let miss = false;
  const out = String(tpl).replace(/\{(\w+)\}/g, (_, k) => { if (!has(vars[k])) { miss = true; return ''; } return String(vars[k]); });
  return miss ? null : out;
}
const T = (name, vars = {}) => (DEF?.frags?.[name] ? fill(DEF.frags[name], vars) : null);

// ---- context over the kept data and the problems
function context(P, kept, today) {
  const ms = new Map();
  for (const p of P.problems) for (const m of p.measurements) if (m.value && !ms.has(m.id)) ms.set(m.id, m);
  const look = ref => {
    const [src, kind, name] = ref.split('.'), v = kept?.[src]; if (!v) return null;
    const win = v.windows?.[name] || v.window || null;
    if (kind === 'fig') { const f = v.figures?.[name]; return f && has(f.value) ? { ref, src, name: FIGPAGE[`${src}.${name}`] || name, value: f.value, label: f.label || 'seen_once', window: win } : null; }
    if (kind === 'list') { const l = v.lists?.[name]; return l && Array.isArray(l.rows) ? { ref, src, name, rows: l.rows, label: l.label || 'seen_once', n: l.n ?? l.rows.length, of: l.of ?? null, window: win } : null; }
    return null;
  };
  return { P, kept, today, mv: id => ms.get(id)?.value ?? null, mm: id => ms.get(id) || null, L: look, F: ref => look(ref)?.value ?? null };
}

// ---- the figures for each finding id: { flags, vars, chart?, computed? } or null when it does not apply
const FACTS = {
  events_stopped(c) {
    const l = c.L('meta_events.list.events'); if (!l) return null;
    const win = c.kept.meta_events?.window, today = c.today || (DAYRE.test(win?.to) ? win.to : null);
    const rows = l.rows.map(r => { const age = ageDays(r.last_received); return { name: r.event, age, last: age !== null && today ? addDays(today, -age) : null }; }).filter(r => r.age !== null);
    const stale = rows.filter(r => r.age >= DEF.stale_days), live = rows.filter(r => r.age < DEF.stale_days);
    if (!stale.length) return null;
    const ew = n => DEF.event_words[norm(n)] || String(n), lasts = stale.map(r => r.last).filter(Boolean).sort();
    // run 3 item 6: the headline and line name at most 3 standard events in plain words, then "and N custom events"; the whole list goes under How we know
    const std = r => has(DEF.event_words[norm(r.name)]);
    const short = list => { const st = list.filter(std), shown = st.slice(0, 3).map(r => ew(r.name)), rest = list.length - shown.length; const one = rest === 1 ? '_one' : ''; return !rest ? words(shown) : !shown.length ? T('custom_only' + one, { n: String(rest) }) : words([...shown, T((list.filter(x => !std(x)).length === rest ? 'and_custom' : 'and_more') + one, { n: String(rest) })]); };
    const w = short(stale), vars = { stopped: w, stopped_cap: cap(w), stopped_n: String(stale.length), all_n: String(rows.length), days_min: String(Math.min(...stale.map(r => r.age))), stopped_full: T('stopped_full', { list: words(stale.map(r => ew(r.name))) }) };
    if (live.length) vars.live_cap = cap(short(live));
    if (lasts.length) Object.assign(vars, { since: dm(lasts[0]), first: dm(lasts[0]), last: dm(lasts.at(-1)) });
    const from = DAYRE.test(win?.from) ? win.from : today ? addDays(today, -28) : null;
    const chart = lasts.length && from ? { kind: 'last_received', label: T('chart_last_received'), events: rows.filter(r => r.last).map(r => ({ name: std(r) ? cap(ew(r.name)) : String(r.name), last: r.last }))      /* critic r2: a custom event keeps its name as seen on screen */, from, to: today, mark: lasts[0] } : null;
    return { flags: { dated_some_live: !!lasts.length && !!live.length, dated: !!lasts.length }, vars, chart };
  },
  spend_and_balance(c) {
    const tl = c.mv('orders_timeline'); if (!tl) return null;
    const os = tl.other_series || {}, ms = os.meta_spend?.around_split, gs = os.google_spend?.around_split, gb = tl.google_balance, cp = tl.change_point;
    const meta = !!(ms && ms.change !== null && ms.change <= -0.25), google = !!(gb && (gb.balance_exhausted === true || /exhaust|run out/i.test(gb.billing_state || '')));
    if (!meta && !google) return null;
    const vars = {};
    if (cp) Object.assign(vars, { split: dm(cp.split), ord_before: f1(cp.before_per_day), ord_after: f1(cp.after_per_day) });
    if (ms) Object.assign(vars, { meta_before: money(ms.before_per_day), meta_after: money(ms.after_per_day) });
    if (gs) Object.assign(vars, { g_before: money(gs.before_per_day), g_after: money(gs.after_per_day) });
    if (google) vars.google_state = gb.billing_state || T('balance_exhausted');
    const chart = meta && cp ? { kind: 'before_after', label: T('chart_spend_orders'), groups: [
      { name: T('chart_meta_spend'), before: { label: `${T('chart_before')} ${dm(cp.split)}`, value: ms.before_per_day, text: money(ms.before_per_day) }, after: { label: T('chart_after'), value: ms.after_per_day, text: money(ms.after_per_day) } },
      { name: T('chart_orders_day'), before: { label: `${T('chart_before')} ${dm(cp.split)}`, value: cp.before_per_day, text: f1(cp.before_per_day) }, after: { label: T('chart_after'), value: cp.after_per_day, text: f1(cp.after_per_day) } }] } : null;
    return { flags: { meta_and_google: meta && google && !!cp, meta: meta && !!cp, google }, vars, chart, computed: true };
  },
  change_log(c) {
    const v = c.mv('change_log_before_drop'); if (!v || !v.drop_date || !v.candidates?.length) return null;
    const f = v.first_change_before_drop;
    return { flags: { candidates: true }, vars: { n: String(v.candidates.length), drop: dm(v.drop_date), first_tool: f.tool, first_kind: String(f.kind), first_date: dm(f.date), cause: cap(v.cause.note) + '.', hidden: v.later_changes_may_hide_earlier?.length ? T('log_hidden') : '' } };
  },
  cold_vs_warm(c) {
    const v = c.mv('spend_share_by_audience'); if (!v || !(v.spend_total > 0) || v.share.cold === null) return null;
    // run 3 item 1: unlabelled spend is never shown as 0% for new people. When most of the spend has no audience, the card is dropped; when some has none, the card says what share.
    if (num(v.share.unlabelled) > 0.5) return null;
    const unl = num(v.share.unlabelled), fromName = num(v.from_name_campaigns);
    const w = c.mv('warm_off_while_audiences_exist');
    const names = DEF.audience_words;
    const chart = { kind: 'hbars', label: T('chart_meta_by_audience'), items: Object.entries(v.spend).filter(([, x]) => x > 0).map(([k, x]) => ({ name: names[k], value: x, text: `${money(x)} (${pct(v.share[k])})`, color: k === 'cold' ? '#B8222A' : undefined })) };
    return { flags: { majority_cold: v.share.cold > 0.5 }, computed: true, chart, vars: { ...(unl > 0 ? { unlabelled_line: T('aud_unlabelled', { share: pct(unl), spend: money(v.spend.unlabelled) }) } : {}), ...(fromName > 0 ? { from_name: T('aud_from_name', { n: String(fromName) }) } : {}), cold_share: pct(v.share.cold), cold_spend: money(v.spend.cold), total: money(v.spend_total), warm_spend: money(v.spend.warm), buyers_spend: money(v.spend.buyers), warm_off: w && (w.warm.campaigns || w.buyers.campaigns) ? T('warm_off', { a: String(w.warm.campaigns), b: String(w.warm.switched_off), c: String(w.buyers.campaigns), d: String(w.buyers.switched_off) }) : '' } };
  },
  optimise_event(c) {
    const v = c.mv('optimise_event'); if (!v || v.share_of_spend_optimised_for_purchases === null) return null;
    const buy = new Set(['Purchases', 'Value of purchases']), others = Object.entries(v.by_event).filter(([k]) => !buy.has(k));
    if (v.share_of_spend_optimised_for_purchases >= 1 || !others.length) return null;
    return { flags: { some_not_purchases: true }, computed: true, vars: { buy_share: pct(v.share_of_spend_optimised_for_purchases), others: others.map(([k, x]) => `${k} (${money(x.spend)})`).join(', ') }, chart: { kind: 'hbars', label: T('chart_adset_spend'), items: Object.entries(v.by_event).map(([k, x]) => ({ name: k, value: x.spend, text: money(x.spend), color: buy.has(k) ? undefined : '#B8222A' })) } };
  },
  audience_limits(c) {
    const v = c.mv('exclusions_frequency_window'); if (!v) return null;
    const without = has(v.delivering_adsets) ? v.delivering_adsets - (v.with_exclusions || 0) : 0, freq = v.frequency_spend_weighted;
    if (!(v.delivering_adsets > 0 && without === v.delivering_adsets) && !has(freq)) return null;
    const win = v.attribution_window_by_spend && Object.keys(v.attribution_window_by_spend).filter(k => k !== 'unknown');
    return { flags: { no_exclusions: v.delivering_adsets > 0 && without === v.delivering_adsets && v.with_exclusions === 0, freq: has(freq) }, computed: true, vars: { without: String(without), delivering: String(v.delivering_adsets), ...(has(freq) ? { freq: f1(freq) } : {}), ...(win?.length ? { window: T('attribution', { list: win.join(', ') }) } : {}) } };
  },
  google_bid_and_actions(c) {
    const v = c.mv('google_bidding_and_terms'), con = c.L('google_ads.list.conversions'); if (!v && !con) return null;
    const bidRows = (v?.campaigns || []).filter(r => r.clicks_bid_but_purchases_goal), mis = (con?.rows || []).filter(r => r.status === 'Misconfigured');
    if (!bidRows.length && !mis.length) return null;
    const GW = { Purchases: 'Purchase', 'Add to cart': 'Add to cart', 'Begin checkout': 'Begin checkout' };
    const vars = { mis_n: String(String(con?.label || '').startsWith('partial') ? T('at_least', { n: String(mis.length) }) : mis.length) };      // run 3 item 2: a count from a list read only in part is never stated as the whole
    if (bidRows.length) Object.assign(vars, { bid_n: String(bidRows.length), bid: bidRows[0].bid_strategy, goal: bidRows[0].goal, camp_status: bidRows[0].status || T('no_status') });
    if (mis.length) { const cnt = new Map(); for (const it of mis.map(r => T('mis_item', { goal: GW[r.goal] || T('goal_other'), optimisation: String(r.optimisation || '').toLowerCase(), status: String(r.status).toLowerCase(), conv: f1(r.conversions), conv_word: r.conversions_is_all_conv ? T('conv_word_all') : T('conv_word') })).filter(Boolean)) cnt.set(it, (cnt.get(it) || 0) + 1);      // critic r1: every action is listed; two with the same description show once with a count
      vars.mis_list = [...cnt].map(([it, n]) => (n > 1 ? `${it} (${n} actions like this)` : it)).join('; '); }
    if (has(v?.brand_share_of_clicks)) vars.brand = T('brand_share', { share: pct(v.brand_share_of_clicks) });
    return { flags: { bid_and_actions: bidRows.length > 0 && mis.length > 0, bid: bidRows.length > 0, actions: mis.length > 0 }, vars, computed: has(v?.brand_share_of_clicks) };
  },
  conversion_dedup(c) {
    const v = c.mv('once_only'); if (!v) return null;
    const g = v.google_ads_counting?.length ? T('google_counting', { modes: [...new Set(v.google_ads_counting.map(x => String(x.counts).toLowerCase()))].join(', ') }) : '';
    const d = has(v.meta_purchase_dedup_percent) ? v.meta_purchase_dedup_percent : (v.meta || []).find(r => norm(r.event) === 'purchase')?.dedup_percent;
    if (!has(d)) return null;
    return { flags: { dedup: has(d) }, vars: { ...(has(d) ? { dedup: n0(d) } : {}), google_counting: g } };
  },
  tag_coverage(c) {
    const v = c.mv('tag_coverage'); if (!v) return null;
    const names = { ga4_tags: 'Google Analytics', ads_tags: 'Google Ads', meta_tags: 'Meta' };
    const missing = Object.entries(names).filter(([k]) => has(v[k]) && num(v[k]) === 0).map(([, n]) => n), orphan = c.F('tag_manager.fig.orphan_container') === true;
    if (!missing.length && !orphan) return null;
    const flagsOn = x => (x === true ? T('on') : x === false ? T('off') : null);
    const sf = has(v.shopify_pixel_on) || has(v.shopify_capi_on) ? T('shopify_flags', { pix: flagsOn(v.shopify_pixel_on) ?? T('unknown_state'), capi: flagsOn(v.shopify_capi_on) ?? T('unknown_state') }) : '';
    // a container that is not the store's cannot show what the store sends: the card then says what was read and that it is not the store's
    const all = missing.length === 3 && num(v.tags_in_container) > 0;
    return { used: { flagsShown: !!sf }, flags: { missing_all: all && !orphan, missing_some: missing.length > 0 && !all && !orphan, orphan_empty: all && orphan, orphan_some: missing.length > 0 && !all && orphan, orphan: orphan && !missing.length }, vars: { tag_count: String(v.tags_in_container ?? ''), ga4_tags: String(v.ga4_tags ?? ''), ads_tags: String(v.ads_tags ?? ''), meta_tags: String(v.meta_tags ?? ''), other: String(c.F('tag_manager.fig.screen_tags_other') ?? ''), missing: words(missing), orphan: orphan ? T('orphan') : '', shopify_flags: sf } };
  },
  capi_and_match(c) {
    const v = c.mv('tag_coverage'), ev = c.L('meta_events.list.events'), fbc = c.F('meta_events.fig.fbc_missing') === true;
    const conflict = !!v && v.meta_shows_capi_on === true && v.shopify_capi_on === false;
    // only an event scored below the stated threshold is a reason; a healthy score is never listed
    const emq = (ev?.rows || []).filter(r => has(r.emq) && num(r.emq) < DEF.match_quality_low).map(r => `${cap(DEF.event_words[norm(r.event)] || r.event)} ${f1(r.emq)}`).join(', ');
    if (!conflict && !fbc && !emq) return null;
    return { flags: { conflict, fbc, emq: !!emq }, vars: { fbc: fbc ? T('fbc_missing') : '', emq, threshold: String(DEF.match_quality_low) }, used: { conflict, fbc, emq: !!emq } };
  },
  meta_vs_orders(c) {
    const v = c.mv('tools_vs_shopify'); if (!v?.tools?.length) return null;
    const t = v.tools.find(x => /^Meta pixel/.test(x.tool)) || v.tools.find(x => /^Meta/.test(x.tool)); if (!t) return null;
    const ok = t.same_days && has(t.shopify_orders_same_days) && t.shopify_orders_same_days > 0, tw = winText(t.window) || t.window_label || '', sw = winText(v.shopify_window);
    const vars = { count: n0(t.purchases), window: tw, shop_window: sw };
    let chart;
    if (ok) {
      Object.assign(vars, { orders: n0(t.shopify_orders_same_days), times: f1(t.ratio_to_shopify) });
      chart = { kind: 'hbars', label: T('chart_sales_by_tool'), items: [{ name: T('shopify_orders'), value: t.shopify_orders_same_days, note: tw }, { name: t.tool, value: t.purchases, color: '#B8222A', note: tw }] };
    } else {
      const all = v.tools.length ? c.F('shopify.fig.orders_total') : null; void all;
      const o = c.L('shopify.list.orders'); const total = o ? countedOrders(o.rows).length : null;
      if (total !== null) { vars.all_orders = n0(total); chart = { kind: 'hbars', label: T('chart_sales_by_tool'), items: [{ name: T('shopify_orders'), value: total, note: sw }, { name: t.tool, value: t.purchases, color: '#B8222A', note: tw || undefined }] }; }
    }
    return { flags: { many: ok && t.ratio_to_shopify >= 1.5, fewer: ok && t.ratio_to_shopify <= 0.67, comparable: ok, windows_differ: !ok }, vars, chart, computed: true, used: { tool: t, ok } };
  },
  tools_disagree(c) {
    const v = c.mv('tools_vs_shopify'); if (!v?.tools || v.tools.length < 2) return null;
    const o = c.L('shopify.list.orders'), parts = v.tools.map(t => T('tool_item', { tool: t.tool, n: n0(t.purchases) }) + (winText(t.window) || t.window_label ? ` (${winText(t.window) || t.window_label})` : ''));
    const ga = v.tools.find(t => /Analytics/.test(t.tool)), me = v.tools.find(t => /^Meta pixel/.test(t.tool)) || v.tools.find(t => /^Meta/.test(t.tool));
    const gaOk = ga && has(ga.ratio_to_shopify);
    const vars = { tool_list: [o ? T('shop_item', { n: n0(countedOrders(o.rows).length) }) + (winText(v.shopify_window) ? ` (${winText(v.shopify_window)})` : '') : null, ...parts].filter(Boolean).join('; '), meta_vs_ga: me && ga && ga.purchases > 0 && sameWindow(me.window, ga.window) ? T('meta_vs_ga', { x: f1(me.purchases / ga.purchases) }) : '' };
    if (gaOk) vars.ga_share = pct(ga.ratio_to_shopify);
    const items = [...(o ? [{ name: T('shopify_orders'), value: countedOrders(o.rows).length, note: winText(v.shopify_window) }] : []), ...v.tools.map(t => ({ name: t.tool, value: t.purchases, color: '#B8222A', note: winText(t.window) || t.window_label || undefined }))];
    return { flags: { ga4_share: !!gaOk, several: true }, vars, computed: true, used: { tools: v.tools }, chart: { kind: 'hbars', label: T('chart_sales_by_tool'), items } };
  },
  cod_share_and_unsent(c) {
    const o = c.L('shopify.list.orders'); if (!o) return null;
    const live = countedOrders(o.rows); if (!live.length) return null;
    const part = live.filter(r => r.payment_status === 'Partially paid'), unsentRows = live.filter(r => r.fulfilment_status === 'Unfulfilled'), cod = live.filter(r => r.payment_method === 'cash_on_delivery');
    const figUnsent = c.F('shopify.fig.orders_waiting_to_ship'), unsent = has(figUnsent) ? num(figUnsent) : unsentRows.length;
    if (!part.length && !unsent && !cod.length) return null;
    const today = c.today, old = today ? unsentRows.filter(r => String(r.date).slice(0, 10) < addDays(today, -3)).length : 0;
    const vars = { total: n0(live.length), part: n0(part.length), part_share: pct(part.length / live.length), unsent: n0(unsent), cod: cod.length ? T('cod_n', { n: n0(cod.length), total: n0(live.length) }) : '', cod_n: n0(cod.length), cod_share: pct(cod.length / live.length), unsent_old: old ? T('unsent_old', { old: n0(old), unsent: n0(unsentRows.length) }) : '', part_unsent: part.length && unsentRows.length ? T('part_unsent', { n: n0(unsentRows.filter(r => r.payment_status === 'Partially paid').length) }) : '' };
    const by = new Map(); for (const r of part) { const m = String(r.date).slice(0, 7); if (m.length === 7) by.set(m, (by.get(m) || 0) + 1); }
    const tot = new Map(); for (const r of live) { const m = String(r.date).slice(0, 7); if (m.length === 7) tot.set(m, (tot.get(m) || 0) + 1); }
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const chart = part.length && tot.size >= 2 ? { kind: 'hbars', label: T('chart_part_paid'), items: [...tot].sort().map(([m, t]) => ({ name: MON[+m.slice(5) - 1], value: by.get(m) || 0, text: T('of_n', { a: n0(by.get(m) || 0), b: n0(t) }), color: '#B8222A' })) } : null;
    return { flags: { part_and_unsent: part.length > 0 && unsent > 0, part: part.length > 0, unsent: unsent > 0, cod_only: cod.length > 0 }, vars, chart, computed: true };
  },
  returns_by_courier(c) {
    const v = c.mv('returns_by_courier'); if (!v?.highest || !v.lowest || v.highest.courier === v.lowest.courier || !(v.spread_points > 0)) return null;
    const rows = v.rows.filter(r => r.parcels >= 20 && r.return_rate !== null);
    return { flags: { spread: true }, computed: true, vars: { hi: v.highest.courier, hr: pct(v.highest.return_rate), lo: v.lowest.courier, lr: pct(v.lowest.return_rate) }, chart: { kind: 'hbars', label: T('chart_return_by_courier'), items: rows.map(r => ({ name: r.courier, value: r.return_rate * 100, text: pct(r.return_rate), color: r.courier === v.highest.courier ? '#B8222A' : undefined })) } };
  },
  returns_by_state(c) {
    const v = c.mv('returns_by_state'); if (!v) return null;
    const rows = v.rows.filter(r => r.return_rate !== null && r.returned + r.delivered >= 10).sort((a, b) => b.return_rate - a.return_rate).slice(0, 5); if (!rows.length) return null;
    return { flags: { top: true }, computed: true, vars: { s1: rows[0].state, top_list: rows.slice(0, 3).map(r => `${r.state} ${pct(r.return_rate)}`).join(', '), overall: pct(v.overall_return_rate) }, chart: { kind: 'hbars', label: T('chart_return_by_state'), items: rows.map((r, i) => ({ name: r.state, value: r.return_rate * 100, text: pct(r.return_rate), color: i === 0 ? '#B8222A' : undefined })) } };
  },
  ndr_unresolved(c) {
    const v = c.mv('ndr_unresolved'); if (!v || !(v.open > 0)) return null;
    const rs = v.reasons ? v.reasons.filter(r => r.parcels > 0).sort((a, b) => b.parcels - a.parcels).slice(0, 4) : [];
    return { flags: { open: true }, vars: { open: n0(v.open), amount: has(v.cod_amount) ? T('ndr_amount', { amt: money(v.cod_amount) }) : T('ndr_open_line'), reasons: rs.length ? T('ndr_reasons', { list: rs.map(r => `${r.reason} ${n0(r.parcels)}`).join(', ') }) : '' }, chart: rs.length ? { kind: 'hbars', label: T('chart_ndr'), items: rs.map(r => ({ name: r.reason, value: r.parcels })) } : null };
  },
  dispatch_days(c) {
    const v = c.mv('dispatch_days_returned_vs_delivered'); if (!v) return null;
    return { flags: { later: v.gap_days > 0 }, computed: true, vars: { ret: f1(v.returned_avg_days), del: f1(v.delivered_avg_days), gap: f1(Math.abs(v.gap_days)) } };
  },
  meta_spend_in_return_states(c) {
    const v = c.mv('meta_spend_in_return_states'); if (!v || !(v.spend_in_states_above_overall_return_rate > 0)) return null;
    return { flags: { some: true }, computed: true, vars: { amount: money(v.spend_in_states_above_overall_return_rate), total: money(v.spend_total), matched: String(v.regions_matched), regions: String(v.regions_total) } };
  },
  return_freight(c) { const v = c.mv('two_way_shipping_charges'); return v && v.amount > 0 ? { flags: { amount: true }, vars: { amount: money(v.amount) } } : null; },
  cod_safeguards(c) {
    const v = c.mv('cod_safeguards'); if (!v) return null;
    const W = { cod_verification_on: T('w_verification'), return_prediction_on: T('w_prediction') }, off = Object.keys(W).filter(k => v[k] === false);
    if (!off.length) return null;
    const known = [...Object.keys(W).filter(k => typeof v[k] === 'boolean').map(k => T('state_item', { name: W[k], state: v[k] ? T('on') : T('off') })), ...(typeof v.cod_enabled === 'boolean' ? [T('state_item', { name: T('w_cod'), state: v.cod_enabled ? T('on') : T('off') })] : [])];
    return { flags: { off: true }, vars: { off_list: words(off.map(k => W[k])), state_list: known.join(', ') } };
  },
  remittance(c) {
    const v = c.mv('remitted_vs_pending'); if (!v || !(v.pending > 0)) return null;
    return { flags: { pending: true }, computed: true, vars: { pending: money(v.pending), remitted: money(v.remitted), payouts: String(v.remittances), delivered_not_remitted: has(v.delivered_not_remitted) && v.delivered_not_remitted > 0 ? T('not_remitted', { amt: money(v.delivered_not_remitted) }) : '' } };
  },
  weight_disputes(c) { const v = c.mv('weight_disputes'); return v && v.open > 0 ? { flags: { open: true }, vars: { open: n0(v.open), amount: has(v.amount) ? T('disputed_amount', { amt: money(v.amount) }) : T('disputes_line') } } : null; },
  refunds(c) { const v = c.mv('shopify_refunds'); return v && v.refunded_orders > 0 ? { flags: { some: true }, vars: { n: n0(v.refunded_orders) } } : null; },
  funnel(c) {
    const v = c.mv('funnel_drop_step'); if (!v?.drop_step) return null;
    const d = v.drop_step, sw = DEF.step_words, sv = DEF.step_verbs, st = v.steps, r = st.find(x => x.from === d.from && x.to === d.to);
    const pts = [{ step: st[0].from, n: st[0].reached_from }, ...st.map(x => ({ step: x.to, n: x.reached_to }))];
    const walk = (v.walk_findings_at_step || []).map(x => x.finding).filter(Boolean);
    return { flags: { walk: walk.length > 0 }, computed: true, vars: { from_word: sw[d.from]?.toLowerCase() || d.from, to_word: sw[d.to]?.toLowerCase() || d.to, from_verb: sv[d.from] || d.from, to_verb: sv[d.to] || d.to, a: n0(r.reached_from), b: n0(r.reached_to), walk: walk.join('; ') }, chart: { kind: 'hbars', label: T('chart_funnel'), items: pts.map(p => ({ name: sw[p.step] || p.step, value: p.n, text: n0(p.n), color: p.step === d.to ? '#B8222A' : undefined })) } };
  },
  abandoned_checkouts(c) {
    const v = c.mv('abandoned_checkouts'); if (!v || !(v.abandoned_checkouts > 0)) return null;
    return { flags: { share: has(v.share_of_checkouts), n: true }, computed: has(v.share_of_checkouts), vars: { abandoned: n0(v.abandoned_checkouts), ...(has(v.sessions_reached_checkout) ? { reached: n0(v.sessions_reached_checkout), share: pct(v.share_of_checkouts) } : {}) } };
  },
  phone_vs_desktop(c) {
    const v = c.mv('phone_vs_desktop'); const rows = (v?.rows || []).filter(r => r.purchases_per_100_sessions !== null); if (rows.length < 2) return null;
    return { flags: { two: true }, computed: true, vars: { list: rows.map(r => `${r.device} ${f1(r.purchases_per_100_sessions)}`).join(', ') }, chart: { kind: 'hbars', label: T('chart_per_100'), items: rows.map(r => ({ name: cap(String(r.device)), value: r.purchases_per_100_sessions, text: f1(r.purchases_per_100_sessions) })) } };
  },
  pages_not_indexed(c) {
    const v = c.mv('indexed_and_advertised'); if (!v?.pages || !(v.pages.not_indexed > 0)) return null;
    const rs = c.L('search_console.list.reasons'), p = v.product_pages;
    return { flags: { pages: true }, computed: true, vars: { not_indexed: n0(v.pages.not_indexed), indexed: n0(v.pages.indexed), total: n0(v.pages.indexed + v.pages.not_indexed), products: p && p.not_indexed > 0 ? T('product_pages_not_indexed', { pt: n0(p.indexed + p.not_indexed), pn: n0(p.not_indexed) }) : '', reasons: rs?.rows?.length ? T('index_reasons', { list: rs.rows.slice(0, 5).map(r => `${n0(r.pages)} ${r.reason}`).join(', ') }) : '' }, chart: { kind: 'split', label: T('chart_indexed'), parts: [{ label: T('indexed'), value: v.pages.indexed }, { label: T('not_indexed'), value: v.pages.not_indexed }] } };
  },
  products_not_advertised(c) {
    const v = c.mv('indexed_and_advertised'); if (!v?.products || !(v.products.no_campaign > 0)) return null;
    const oos = c.F('google_ads.fig.merchant_out_of_stock');
    return { flags: { all: v.products.share_no_campaign === 1, some: v.products.share_no_campaign < 1 }, computed: true, vars: { total: n0(v.products.total), no_campaign: n0(v.products.no_campaign), oos: has(oos) && num(oos) > 0 ? T('out_of_stock', { n: n0(oos) }) : '' }, chart: { kind: 'split', label: T('chart_advertised'), parts: [{ label: T('advertised'), value: v.products.total - v.products.no_campaign }, { label: T('not_advertised'), value: v.products.no_campaign }] } };
  },
  feed_issues(c) {
    const v = c.mv('feed_and_stock_issues'); if (!v) return null;
    const gOk = c.framing?.google_ads !== 'paused';      // critic r1: on an account the owner called paused or old, the Google part is not stated here (it stays in What we saw)
    const l = [[gOk ? v.google_disapproved : null, 'feed_disapproved'], [v.meta_catalogue_errors, 'feed_meta_errors']].filter(([n]) => has(n) && n > 0).map(([n, k]) => T(k, { n: n0(n) })).filter(Boolean);
    for (const i of (v.search_console_merchant_issues || []).filter(x => x.items > 0).slice(0, 3)) l.push(T('feed_issue', { n: n0(i.items), issue: i.issue }));
    return l.length ? { flags: { issues: true }, vars: { list: l.join(', '), ...(gOk && has(v.google_disapproved) && v.google_disapproved > 0 ? { g_used: '1' } : {}) } } : null;
  },
  repeat_buyers(c) {
    const v = c.mv('repeat_buyers'); if (!v) return null;
    if (has(v.share_bought_once) && has(v.customers)) return { flags: { share: true }, computed: true, vars: { once: pct(v.share_bought_once), repeat: n0(v.repeat_buyers), customers: n0(v.customers) }, chart: { kind: 'split', label: T('chart_repeat'), parts: [{ label: T('bought_once'), value: v.customers - v.repeat_buyers }, { label: T('bought_again'), value: v.repeat_buyers }] } };
    return v.repeat_buyers > 0 ? { flags: { n: true }, vars: { repeat: n0(v.repeat_buyers) } } : null;
  },
  repurchase_campaigns(c) {
    const v = c.mv('repurchase_campaigns'); if (!v) return null;
    const g = v.google_customer_lists, lists = g?.length ? T('google_lists', { n: String(g.length), stale: String(g.filter(x => x.stale).length) }) : '';
    const many = v.meta_repurchase_campaigns !== 1;
    return { flags: { none: v.meta_repurchase_campaigns === 0, off: v.meta_repurchase_campaigns > 0 && v.switched_off > 0 }, vars: { lists, cw: many ? 'campaigns' : 'campaign', be: many ? 'are' : 'is', n: String(v.meta_repurchase_campaigns), off: String(v.switched_off), spend: money(v.spend) } };
  },
  audience_lists(c) {
    const w = c.mv('warm_off_while_audiences_exist'); if (!w?.audiences) return null;
    const g = w.audiences.google || [], m = w.audiences.meta || [];
    const small = g.filter(r => /too small/i.test(r.size_status || '')), stale = g.filter(r => r.refresh_warning), terms = m.filter(r => /accept terms/i.test(r.status || '')), msmall = m.filter(r => /small/i.test(r.status || ''));
    if (!small.length && !stale.length && !terms.length && !msmall.length) return null;
    const mk = (k, a) => (a.length ? T(k, { n: String(a.length) }) : '');
    const fresh = [...(g.length ? [T('g_lists', { n: String(g.length) })] : []), ...(m.length ? [T('m_lists', { n: String(m.length) })] : [])];
    return { flags: { any: true }, vars: { g_small: mk('g_small', small), g_stale: mk('g_stale', stale), m_terms: mk('m_terms', terms), m_small: mk('m_small', msmall), g_list: fresh[0] || '', m_list: fresh[1] || '' } };
  }
};

// ---- the reads a card's figure actually used (a card never cites a read it did not use). A finding with no entry here cites the inputs of its measurement.
const TOOL_REF = { 'Meta Ads Manager': 'meta_ads.list.campaigns', 'Meta pixel and server events': 'meta_events.list.events', 'Google Ads': 'google_ads.list.conversions' };
const toolRef = t => TOOL_REF[t.tool] || (/purchases by day/.test(t.how) ? 'google_analytics.list.purchases_by_day' : 'google_analytics.fig.funnel_purchase');
const USED = {
  events_stopped: () => ['meta_events.list.events'],
  spend_and_balance: (c, r) => ['shopify.list.orders', 'meta_ads.list.daily', ...(r.vars.google_state ? ['google_ads.fig.balance_exhausted', 'google_ads.fig.billing_state'] : []), ...(r.vars.g_before ? ['google_ads.list.daily'] : [])],
  cold_vs_warm: () => ['meta_ads.list.campaigns'],
  meta_vs_orders: (c, r) => [{ ref: 'shopify.list.orders', window: r.used.ok ? r.used.tool.window : undefined }, toolRef(r.used.tool)],
  tools_disagree: (c, r) => ['shopify.list.orders', ...r.used.tools.map(toolRef)],
  tag_coverage: (c, r) => ['tag_manager.fig.tag_count', 'tag_manager.fig.screen_tags_ga4', 'tag_manager.fig.screen_tags_ads', 'tag_manager.fig.screen_tags_meta', 'tag_manager.fig.screen_tags_other', 'tag_manager.fig.orphan_container', ...(r.used.flagsShown ? ['shopify.fig.shop_pixel_on', 'shopify.fig.shop_capi_on'] : [])],
  capi_and_match: (c, r) => [...(r.used.conflict ? ['shopify.fig.shop_capi_on', 'meta_events.fig.shop_capi_on'] : []), ...(r.used.fbc ? ['meta_events.fig.fbc_missing'] : []), ...(r.used.emq ? ['meta_events.list.events'] : [])],
  pages_not_indexed: (c, r) => ['search_console.fig.indexed', 'search_console.fig.not_indexed', ...(r.vars.products ? ['search_console.fig.product_pages_indexed', 'search_console.fig.product_pages_not_indexed_screen'] : []), ...(r.vars.reasons ? ['search_console.list.reasons'] : [])],
  products_not_advertised: (c, r) => ['google_ads.fig.merchant_no_campaign', 'google_ads.fig.merchant_not_eligible', 'google_ads.fig.merchant_eligible', 'google_ads.fig.merchant_limited', ...(r.vars.oos ? ['google_ads.fig.merchant_out_of_stock'] : [])],
  feed_issues: (c, r) => [...(r.vars.g_used ? ['google_ads.fig.merchant_disapproved'] : []), 'meta_events.fig.catalog_errors', 'search_console.list.merchant_issues'],
  funnel: c => (['funnel_sessions', 'funnel_view_item', 'funnel_add_to_cart', 'funnel_begin_checkout', 'funnel_purchase'].filter(n => c.F('google_analytics.fig.' + n) !== null).length >= 2 ? ['funnel_sessions', 'funnel_view_item', 'funnel_add_to_cart', 'funnel_begin_checkout', 'funnel_purchase'].map(n => 'google_analytics.fig.' + n) : ['sessions_total', 'sessions_added_to_cart', 'sessions_reached_checkout', 'sessions_completed'].map(n => 'shopify.fig.' + n)),
  audience_lists: (c, r) => [...(r.vars.g_small || r.vars.g_stale || r.vars.g_list ? ['google_ads.list.audiences'] : []), ...(r.vars.m_terms || r.vars.m_small || r.vars.m_list ? ['meta_ads.list.audiences'] : [])]
};

// ---- the "How we know" lines, from the inputs the measurement used (source, page or file, window, label)
function howLines(c, refs) {
  const seen = new Set(), items = [];
  for (const r of refs) { const ref = typeof r === 'string' ? r : r.ref, it = c.L(ref); if (it && !seen.has(ref)) { seen.add(ref); items.push(typeof r === 'string' || !r.window ? it : { ...it, window: r.window }); } }      // an input shows the window of the comparison actually made, when the card says so
  if (!items.length) return { lines: [], tags: [], partial: [] };
  const page = it => DEF.pages[`${it.src}.${it.name}`] || it.name.replace(/_/g, ' ');
  const where = [...new Set(items.map(it => `${SOURCE_LABEL[it.src] || (it.src === 'walk' ? SOURCE_LABEL.store_walk : it.src)}, ${page(it)}${winText(it.window) ? ' (' + winText(it.window) + ')' : ''}`))];
  const how = [...new Set(items.map(it => `${page(it)}: ${labelWords(it.label)}`))];
  const tags = [...new Set(items.map(it => (String(it.label).startsWith('partial') ? DEF.label_tags.partial : DEF.label_tags[it.label] || labelWords(it.label))))];
  const partial = items.filter(it => String(it.label).startsWith('partial')).map(it => (it.of ? T('partial_note', { n: String(it.n), of: String(it.of), page: page(it) }) : T('partial_note_unknown', { n: String(it.n), page: page(it) }))).filter(Boolean);
  return { lines: [T('where', { list: where.join('; ') }), T('how_checked', { list: how.join('; ') })].filter(Boolean), tags, partial };
}

// "More checks" lines are derived from the same findings: a clean line is kept only when no card states a problem on its subject.
export function moreChecksLines(block, statedIds) {
  if (!block) return block;
  if (!block.items || !DEF) return block;
  const stated = new Set(statedIds), covers = DEF.check_covers || {};
  const lines = block.items.filter(i => !(i.state === 'clean' && (covers[i.slug] || []).some(id => stated.has(id)))).map(i => i.line);
  return { ...block, lines };
}

export function buildFindings({ problems, kept, today = null, skipIds = [], framing = {} } = {}) {
  if (!DEF || !problems?.problems || !kept) return [];
  const c = context(problems, kept, today), out = [], skip = new Set(skipIds); c.framing = framing;
  for (const d of DEF.findings) {
    if ((d.replaces || []).some(id => skip.has(id))) continue;
    let r = null; try { r = FACTS[d.id] ? FACTS[d.id](c) : null; } catch { r = null; }
    if (!r) continue;
    if (framing.google_ads === 'paused' && d.id === 'spend_and_balance') {      // critic r1: a billing card on an account the owner called paused is background, never a live reason; the Meta part may still stand
      for (const k of ['google_state', 'g_before', 'g_after']) delete r.vars[k]; r.flags = { ...r.flags, meta_and_google: false, google: false };
    }
    const vars = r.vars || {};
    let card = null;
    for (const v of d.variants) {
      if (v.when && !r.flags?.[v.when]) continue;
      const headline = fill(v.headline, vars); if (!headline) continue;
      const lineT = Array.isArray(v.line) ? v.line : [v.line];
      const line = lineT.map(x => fill(x, vars)).filter(Boolean).join(' '); if (!line) continue;
      const ev = (v.evidence || []).map(x => fill(x, vars)).filter(Boolean);
      const sing = s => (s ? s.replace(/\b1 (orders|campaigns|events|actions|items|products|tags|errors|issues|rows|parcels)\b/g, (m, w) => '1 ' + w.replace(/s$/, '')).replace(/^(1 order could not be delivered) and are still open/, '$1 and is still open') : s);      // critic r1: never "1 orders"
      card = { headline: sing(headline), line: sing(line), ev: ev.map(sing) };
      break;
    }
    if (!card) continue;
    const m = d.measure ? c.mm(d.measure) : null;
    const refs = (USED[d.id] ? USED[d.id](c, r) : null) || [...(m?.inputs || []).filter(i => i.state === 'kept').map(i => i.ref), ...(d.refs || [])];
    const h = howLines(c, refs);
    // run 3 item 13: the owner said the Google Ads account is paused or old. What was read there is background: a card that rests only on it never states a live problem, and a card that also rests on other tools says so in one line.
    const refStr = refs.map(x => (typeof x === 'string' ? x : x.ref)), onGoogle = refStr.filter(x => x.startsWith('google_ads.')).length;
    const paused = framing.google_ads === 'paused' && onGoogle > 0;
    const allGoogle = paused && onGoogle === refStr.length;
    if (allGoogle) { card.headline = T('paused_headline', { text: card.headline[0].toLowerCase() + card.headline.slice(1) }) || card.headline; }
    out.push({ id: d.id, problem: allGoogle ? null : d.problem, background: allGoogle, reasonFor: allGoogle ? '' : (PROBLEM_TITLES[d.problem] || ''), headline: card.headline, short: [card.line, ...h.partial, ...(paused ? [T(allGoogle ? 'paused_note' : 'paused_part_note')] : [])].join(' '), how: [...card.ev, ...h.lines], tags: [...h.tags, ...(paused ? [T('paused_tag')] : []), ...(r.computed ? [DEF.label_tags.computed || 'Computed'] : [])], chart: r.chart || null });
  }
  return out;
}
