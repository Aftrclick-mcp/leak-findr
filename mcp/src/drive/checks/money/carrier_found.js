// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in carrier_found.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
export const id = 'n_carrier_found';
export const needs = ['shopify'];
export const flag = 'n_carrier_found';
import { countedOrders } from '../../orders-rule.js';
const live = rows => countedOrders(rows);      // run 3 item 3: the one order-count rule (orders-rule.js)
const SHIPPED = new Set(['fulfilled', 'partially_fulfilled']);
export function run(input) {
  const L = input.sources.shopify.lists?.orders;
  if (!L || !L.rows.length) return { state: 'not_run', reason: 'orders_not_matched' };      // round 2: runs on the counted rows; the label count_not_confirmed travels with it
  const rows = live(L.rows);
  if (!rows.some(r => 'carrier' in r)) return { state: 'not_run', reason: 'no_carrier_field' };
  const shipped = rows.filter(r => SHIPPED.has(r.fulfillment));
  if (!shipped.length) return { state: 'not_run', reason: 'nothing_shipped' };
  const known = shipped.filter(r => typeof r.carrier === 'string' && r.carrier !== 'Other');
  const count = {}; for (const r of known) count[r.carrier] = (count[r.carrier] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  const vars = { shipped_orders: shipped.length, with_carrier: known.length, carriers_found: Object.keys(count).length, top_carrier: top ? top[0] : '' };
  return { state: known.length === 0 ? 'fired' : 'clean', vars };      // fires only when no shipped order names a carrier we know: the shipping partner cannot be found
}
