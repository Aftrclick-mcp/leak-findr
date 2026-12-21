// Readiness round (addendum 5): the per-source lines and the "More checks" block of the report. Plain code; every sentence comes from data/readiness.wording.json (PROPOSED, hers to tweak after the test).
// The wording file is not in the package (*.wording.json is excluded), so a packaged build loads none of it: readiness() returns null and the report is as it was.
import fs from 'node:fs';
import { inr } from '../money.js';

let RW = null;
try { RW = JSON.parse(fs.readFileSync(new URL('./data/readiness.wording.json', import.meta.url), 'utf8')); } catch { RW = null; }
export const READINESS = RW;

const LABEL = { shopify: 'Shopify', meta_ads: 'Meta Ads', meta_events: 'Meta events', google_ads: 'Google Ads', google_analytics: 'Google Analytics', tag_manager: 'Tag Manager', search_console: 'Search Console', shipping: 'Shipping' };
export const SOURCE_ORDER = ['shopify', 'meta_ads', 'meta_events', 'google_ads', 'google_analytics', 'tag_manager', 'search_console', 'shipping'];
const fmt = (t, vars) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
const plural = (n, one, many) => fmt(n === 1 ? one : many, { n });

// the .wording.json beside each check module: its own "fired" line
const FIRED = {};
for (const g of ['money', 'tracking']) {
  try {
    const dir = new URL(`./checks/${g}/`, import.meta.url);
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.wording.json')) { try { const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')); if (typeof j.fired === 'string') FIRED[String(j.id).replace(/^n_/, '')] = j.fired; } catch { /* no line */ } }
  } catch { /* not in the package */ }
}

const money = (k, v) => (/amount/.test(k) ? '\u20b9' + inr(v) : v);
function measureOf(id, vars) {
  const t = RW.measure[id]; if (!t) return '';
  const v = Object.fromEntries(Object.entries(vars || {}).map(([k, x]) => [k, money(k, x)]));
  const need = s => [...String(s).matchAll(/\{(\w+)\}/g)].every(m => v[m[1]] !== undefined && v[m[1]] !== null);
  if (!need(t)) return '';
  let out = fmt(t, v);
  const add = RW.measure_add?.[id];
  if (add && (id === 'cod_split' ? vars.lower_bound === true : need(add))) out += fmt(add, v);
  return out;
}
const labelText = it => (it.label === 'cod_chat' ? RW.labels.cod_chat : fmt(RW.based_item, { source: LABEL[it.source] || it.source, label: RW.labels[it.label] }));
function basedOf(labels) {
  const seen = new Set(), items = [];
  for (const it of labels || []) { const t = labelText(it); if (!seen.has(t)) { seen.add(t); items.push(t); } }
  return items.length ? fmt(RW.based, { list: items.join('; ') }) : '';
}

function whyOf(r, input, needs) {
  const why = RW.why;
  if (r.reason === 'source_not_read') return fmt(why.source, { source: LABEL[r.source] || r.source });
  if (r.reason === 'no_cod_answer' || r.reason === 'no_host_prompt') return why.no_cod;
  if (r.reason === 'cod_dismissed') return why.cod_dismissed;
  if (r.reason === 'payment_unknown') return why.payment_unknown;
  if ((needs || []).some(n => input.sources?.[n]?.missing_columns)) return why.missing_heading;
  return why.other;
}

export function sourceLines(input, { shippingHeld = false, seen = [] } = {}) {
  const saw = Object.fromEntries((seen || []).map(x => [x.id, x]));
  const exp = id => RW.export?.[id] || '';
  const out = [];
  for (const id of SOURCE_ORDER) {
    const label = LABEL[id], s = input.sources?.[id];
    if (id === 'shipping' && shippingHeld) { out.push(RW.held_privacy); continue; }
    if (!s) { out.push(fmt(RW.source_not, { label, reason: RW.reason.not_started })); continue; }
    const sw = saw[id], part = (sw?.partial || []).map(p => fmt(p.of ? RW.partial_what : RW.partial_what_open, { n: p.n, of: p.of, page: RW.partial_pages?.[p.page] || p.page })).join('; ');
    if (s.state === 'read') {
      const c = s.counts || {}, parts = [];
      if (c.pages) parts.push(plural(c.pages, RW.counts.pages_one, RW.counts.pages));
      if (c.rows) parts.push(plural(c.rows, RW.counts.rows_one, RW.counts.rows));
      if (c.figures) parts.push(plural(c.figures, RW.counts.figures_one, RW.counts.figures));
      const conf = [];
      if (s.route === 'file' || s.route === 'both') conf.push(RW.confirm.file);
      if (s.confirm === 'owner' || s.confirm === 'owner_unverified') conf.push(RW.confirm[s.confirm]);
      if (s.confirm === 'seen_once') conf.push(RW.confirm.seen_once);
      const counts = parts.join(', ') || RW.counts.rows.replace('{n}', '0');
      out.push(conf.length ? fmt(RW.source_read, { label, counts, confirm: conf.join(' ') }) : fmt(RW.source_read_plain, { label, counts }));
      if (part && RW.source_partial) out.push(fmt(RW.source_partial, { label, what: part, export: exp(id) }));      // slice A: a list not read to its end says how much was read and how to read the rest
      continue;
    }
    const reason = s.state === 'skipped' ? 'skipped' : s.reason;
    if (RW.source_not_export && exp(id) && s.state !== 'skipped') {      // slice A (L162): a source not read says which export to make and to give the file to the AI tool
      if (sw && sw.state === 'unconfirmed') { out.push(fmt(RW.source_unconfirmed, { label, export: exp(id) })); if (part) out.push(fmt(RW.source_partial, { label, what: part, export: exp(id) })); continue; }
      const nothing = reason === 'no_file' || reason === 'not_started';
      out.push(fmt(RW.source_not_export, { label, reason: nothing ? RW.reason_nothing : (RW.reason[reason] || '') + ' ', export: exp(id) })); continue;
    }
    out.push(fmt(RW.source_not, { label, reason: RW.reason[reason] || RW.reason.no_file }));
  }
  return out;
}

// One line per check that ran or was held. results: [{ id: 'n_x', state, reason?, source?, vars, labels }]; needsOf: id -> needs.
export function checkLines(results, input, needsOf, items = null) {
  const lines = [];
  for (const r of results) {
    const before = lines.length;
    const slug = r.id.replace(/^n_/, ''), name = RW.names[slug] || slug.replace(/_/g, ' ');
    const based = r.state === 'not_run' ? '' : basedOf(r.labels);
    if (r.state === 'fired') {
      const m = measureOf(slug, r.vars);
      const one = slug === 'cod_split' && r.vars?.cod_orders === 1 && m;      // one order: the quantifier sentence is left out (no singular form in the wording file); the counted line stands alone
      lines.push(fmt(RW.fired, { fired: one ? '' : FIRED[slug] || name, measure: m ? (one ? '' : ' ') + m : '', based }));
    } else if (r.state === 'clean') lines.push(fmt(RW.clean, { name, based }));
    else lines.push(fmt(RW.not_run, { name, why: whyOf(r, input, needsOf[r.id]) }));
    if (items) items.push({ slug, state: r.state, line: lines[before] });      // report-data drops a "no problem found" line when a finding card states a problem on the same subject
  }
  return lines;
}

export function readiness({ input, results, needsOf, shippingHeld, findingLabels = [], seen = [] }) {
  if (!RW) return null;
  const checkItems = [];
  return { findingBased: basedOf(findingLabels).trim(), sourcesHead: RW.sources_head, sourceLines: sourceLines(input, { shippingHeld, seen }), blockHead: RW.block_head, checkLines: results.length ? checkLines(results, input, needsOf, checkItems) : [], checkItems };
}
