// Search Console file route (addendum 4, section 4): the Pages export, CSV only (a zip means screen only, A). The URL is judged by plain marks from the data file and then dropped (`is_product`, never kept).
// The export carries no property name (A): the account is the bare domain of its URLs, so the screen read must name the property by its bare domain for the two to join.
import { parseCsv, findHeader } from './tracking-util.js';

export const extensions = /\.csv$/i;
export function classify(text, { def }) {
  const cols = def?.file?.columns, marks = def?.file?.product_marks;
  if (!cols || !marks) return { fail: 'broken' };
  let rows; try { rows = parseCsv(text); } catch { return { fail: 'wrong' }; }
  const h = findHeader(rows, { url: cols.url });
  if (h.at < 0) return { fail: 'wrong' };
  let n = 0, product = 0, host = null;
  for (const r of rows.slice(h.at + 1)) {
    const u = String(r[h.map.url] ?? '').trim(); if (!u) continue;
    let p; try { p = new URL(u); } catch { return { fail: 'broken' }; }
    if (p.protocol !== 'https:' && p.protocol !== 'http:') return { fail: 'broken' };
    if (host === null) host = p.hostname.replace(/^www\./, ''); else if (p.hostname.replace(/^www\./, '') !== host) return { fail: 'broken' };   // one property only
    n++; if (marks.some(x => p.pathname.includes(x))) product++;
  }
  if (!n) return { fail: 'empty' };
  return { ok: true, account: host, figures: { file_pages: n, product_pages_not_indexed: product } };
}
