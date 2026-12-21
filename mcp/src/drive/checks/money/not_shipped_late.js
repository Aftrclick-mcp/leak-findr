// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in not_shipped_late.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
export const id = 'n_not_shipped_late';
export const needs = ['shopify'];
export const flag = 'n_not_shipped_late';
import { countedOrders } from '../../orders-rule.js';
const live = rows => countedOrders(rows);      // run 3 item 3: the one order-count rule (orders-rule.js)
const OPEN = new Set(['unfulfilled', 'partially_fulfilled']);
export function run(input) {
  const L = input.sources.shopify.lists?.orders, to = input.window?.to;
  if (!L || !L.rows.length) return { state: 'not_run', reason: 'orders_not_matched' };      // round 2: runs on the counted rows; the label count_not_confirmed travels with it
  if (!to) return { state: 'not_run', reason: 'no_window' };
  const rows = live(L.rows).filter(r => OPEN.has(r.fulfillment) && r.financial !== 'refunded' && r.financial !== 'voided');
  const dated = rows.filter(r => typeof r.fulfill_by === 'string');
  if (!dated.length) return { state: 'not_run', reason: 'no_promise_dates' };      // the promise day is not in the file route; only the screen can carry it (A)
  const late = dated.filter(r => r.fulfill_by < to).length;
  const vars = { late_orders: late, with_promise: dated.length, not_shipped: rows.length };
  return { state: late > 0 ? 'fired' : 'clean', vars };
}
