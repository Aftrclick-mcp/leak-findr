// The Meta Ads Campaigns export reader (addendum 4, section 4; L149; Builder B). Parsed by code; the engine validates every row against data/sources/meta_ads.json.
// L149 date rule: a `Day` column is filtered to the asked window; a file with only a reporting range is accepted and labelled with that range; dates never refuse a file.
// Campaign names are kept only as cleaned ids (letters and digits). Rows with a blank name are Meta's total line and are skipped.
import { parseCsv } from '../../../vendor/lib/csv.js';

export const extensions = /\.csv$/i;
const key = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) && n >= 0 ? n : 0; };
const round2 = v => Math.round(v * 100) / 100;
const day = v => { const s = String(v ?? '').trim().slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const t = Date.parse(s + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s ? s : null; };

export function classify(text, { def, window } = {}) {
  let t; try { t = parseCsv(text); } catch { return { fail: 'broken' }; }
  const cols = def?.file?.columns;
  if (!cols) return { fail: 'broken' };
  const by = new Map(t.headers.map(h => [key(h), h])), c = {};
  for (const [field, list] of Object.entries(cols)) { const k = list.map(key).find(x => by.has(x)); if (k) c[field] = by.get(k); }
  if (!c.spend || !c.name || !c.purchases) return { fail: 'wrong' };      // Amount spent, Campaign name and Purchases are the shape of this export
  const lines = t.rows.filter(r => String(r[c.name]).trim() !== '');
  if (!lines.length) return { fail: 'empty' };
  let rows = lines, label;
  if (c.day) {
    const dated = lines.map(r => [day(r[c.day]), r]).filter(([d]) => d);
    const inside = window ? dated.filter(([d]) => d >= window.from && d <= window.to) : dated;
    const use = inside.length ? inside : dated;                              // nothing in the window: accept every day and label its range, never refuse
    if (!use.length) return { fail: 'broken' };
    rows = use.map(([, r]) => r);
    const ds = use.map(([d]) => d).sort();
    label = { from: ds[0], to: ds[ds.length - 1] };
  } else {
    const starts = c.start ? lines.map(r => day(r[c.start])).filter(Boolean).sort() : [], ends = c.end ? lines.map(r => day(r[c.end])).filter(Boolean).sort() : [];
    if (starts.length && ends.length) label = { from: starts[0], to: ends[ends.length - 1] };
  }
  // one row per campaign (daily rows are added up), in the order first seen
  const by2 = new Map();
  for (const r of rows) {
    const k = String(r[c.name]).trim(), x = by2.get(k) || { name: k, deliveries: [], spend: 0, purchases: 0, value: 0, attribution: r[c.attribution] };
    x.spend += num(r[c.spend]); x.purchases += num(r[c.purchases]); if (c.purchase_value) x.value += num(r[c.purchase_value]);
    if (c.delivery) x.deliveries.push(String(r[c.delivery]).trim().toLowerCase());
    by2.set(k, x);
  }
  const E = def.enums, pick = (list, v, other) => list.find(m => m.toLowerCase() === String(v ?? '').trim().toLowerCase()) || other;
  const list = [...by2.values()].map(x => ({ name: x.name, delivery: pick(E.delivery, x.deliveries.includes('active') ? 'active' : x.deliveries[x.deliveries.length - 1], 'Other'),
    spend: round2(x.spend), purchases: round2(x.purchases), purchase_value: round2(x.value), attribution: pick(E.attribution, x.attribution, 'Other') }));
  const account = c.account ? lines[0][c.account] : null;
  return { ok: true, account, window: label, figures: { meta_purchases: round2(list.reduce((a, r) => a + r.purchases, 0)), meta_spend: round2(list.reduce((a, r) => a + r.spend, 0)), meta_purchase_value: round2(list.reduce((a, r) => a + r.purchase_value, 0)) }, lists: { campaigns: list }, notes: { unmapped: 0 } };
}
