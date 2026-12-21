// Google Ads file route (addendum 4, section 4; A: the Conversions table download is not confirmed to exist). Parsed by code. Headings are the plain lists in the data file's `file.columns`.
// Only enum labels the data file declares and numbers leave this module; the action name becomes an `id` the engine cleans and never returns. The download has no account line (A), so the account is null (no placeholder name).
import { parseCsv, num, findHeader } from './tracking-util.js';

export const extensions = /\.csv$/i;
export function classify(text, { def }) {
  const cols = def?.file?.columns; if (!cols) return { fail: 'broken' };
  let rows; try { rows = parseCsv(text); } catch { return { fail: 'wrong' }; }
  const need = { name: cols.name, status: cols.status, conversions: cols.conversions };
  const h = findHeader(rows, { ...need, source: cols.source, optimisation: cols.optimisation, count_mode: cols.count_mode, all_conv: cols.all_conv, goal: cols.goal }, ['source', 'optimisation', 'count_mode', 'all_conv', 'goal']);
  if (h.at < 0) return { fail: 'wrong' };
  const m = h.map, e = def.enums;
  const pick = (cell, list, dflt) => { const t = String(cell ?? '').trim(); const hit = list.find(x => x.toLowerCase() === t.toLowerCase()); return hit || dflt; };
  let unmapped = 0; const out = []; let total = null;
  for (const r of rows.slice(h.at + 1)) {
    const first = String(r[m.name] ?? '').trim();
    if (!first) continue;
    if ((def.file.total_row || []).some(t => first.toLowerCase().startsWith(t.toLowerCase()))) { const v = num(r[m.conversions]); if (v !== null && total === null) total = v; continue; }
    const conv = num(r[m.conversions]); if (conv === null) return { fail: 'broken' };
    const all = m.all_conv === undefined ? conv : num(r[m.all_conv]); if (all === null) return { fail: 'broken' };
    const st = pick(r[m.status], e.status, null), so = m.source === undefined ? 'Other' : pick(r[m.source], e.source, null);
    const op = m.optimisation === undefined ? null : pick(r[m.optimisation], e.optimisation, null), cm = m.count_mode === undefined ? null : pick(r[m.count_mode], e.count_mode, null);
    if (st === null) unmapped++; if (so === null) unmapped++;
    if (op === null || cm === null) return { fail: 'wrong' };         // a file with no Primary or Secondary, or no count column, cannot be read as the conversions table
    const row = { name: first, source: so === null ? 'Other' : so, status: st === null ? 'Other' : st, optimisation: op, count_mode: cm, conversions: conv, all_conv: all };
    if (m.goal !== undefined) { const g = pick(r[m.goal], e.goal, null); if (g) row.goal = g; else unmapped++; }
    out.push(row);
  }
  if (!out.length) return { fail: 'empty' };
  const sum = Math.round(out.reduce((t, r) => t + r.conversions, 0) * 100) / 100;
  return { ok: true, account: null, figures: { file_conversions: total === null ? sum : total }, lists: { conversions: out }, notes: { unmapped } };
}
