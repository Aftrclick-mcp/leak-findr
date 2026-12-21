// The Analytics file reader (addendum 3, kept; addendum 4, section 4): the Events export. Parsed by code; the engine validates what it returns against data/sources/google_analytics.json.
// Written by Builder A on the engine; Builder C may extend it. Only the total purchases is read from the file (the Events export has no daily rows).
import { ga4FromText } from '../../journey.js';
import { windowFits } from '../shopify-file.js';

export const extensions = /\.csv$/i;
export function classify(text, { today }) {
  let g; try { g = ga4FromText(text); } catch { return { fail: 'wrong' }; }
  if (!g.header) return { fail: 'wrong' };
  if (!g.window || !windowFits(today, g.window.from, g.window.to)) return { fail: 'outside' };
  if (!g.events) return { fail: 'empty' };
  if (!g.property) return { fail: 'broken' };
  return { ok: true, account: g.property, window: g.window, figures: { purchases: g.summary.purchases, purchase_revenue: Math.round(Number(g.summary.revenue) || 0) }, revenue: g.summary.revenue };
}
