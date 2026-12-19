// Meta Ads Manager export (Reports → Export table data → CSV), read on the laptop. Gives the same summary as the
// connected reader: spend, purchases Meta counted and their value, for the dates in the file.
import { parseCsv } from './lib/csv.js';

const norm = h => h.toLowerCase().replace(/\s+/g, ' ').trim();
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };

export function metaFromCsv(text) {
  const { headers, rows } = parseCsv(text);
  const find = (...tests) => headers.find(h => tests.some(t => t(norm(h))));
  const spendCol = find(h => h.startsWith('amount spent'));
  if (!spendCol) throw new Error('This file has no "Amount spent" column. Export the Campaigns table from Ads Manager as CSV.');
  const purchCol = find(h => h === 'purchases', h => h === 'website purchases');
  const valueCol = find(h => h === 'purchases conversion value', h => h === 'website purchases conversion value');
  const resultsCol = find(h => h === 'results'), indicatorCol = find(h => h === 'result indicator');
  const nameCol = find(h => h === 'campaign name', h => h === 'ad set name', h => h === 'ad name');
  const accountCol = find(h => h === 'account name');
  const startCol = find(h => h === 'reporting starts'), endCol = find(h => h === 'reporting ends');
  // Rows with a blank name are Meta's total line: skip them so nothing is counted twice.
  const lines = rows.filter(r => !nameCol || String(r[nameCol]).trim() !== '');
  if (!lines.length) throw new Error('This file has no campaign rows.');
  const purchasesOf = r => purchCol ? num(r[purchCol])
    : resultsCol && /purchase/i.test(String(indicatorCol ? r[indicatorCol] : '')) ? num(r[resultsCol]) : 0;
  if (!purchCol && !(resultsCol && indicatorCol)) throw new Error('This file has no Purchases column. In Ads Manager, add Purchases and Purchases conversion value under Columns, then export again.');
  const dates = lines.flatMap(r => [startCol && r[startCol], endCol && r[endCol]]).filter(Boolean).sort();
  const currency = (spendCol.match(/\(([A-Z]{3})\)/) || [])[1] || null;
  const summary = { account: (accountCol && lines[0][accountCol]) || 'Meta ads export', currency,
    spend: lines.reduce((a, r) => a + num(r[spendCol]), 0), purchases: lines.reduce((a, r) => a + purchasesOf(r), 0),
    value: valueCol ? lines.reduce((a, r) => a + num(r[valueCol]), 0) : 0 };
  const from = dates[0] || null, to = dates[dates.length - 1] || null;
  const days = from && to ? Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1 : null;
  return { summary, window: { from, to, days }, campaigns: lines.length };
}
