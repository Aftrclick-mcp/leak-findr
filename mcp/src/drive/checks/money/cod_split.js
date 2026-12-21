// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in cod_split.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
export const id = 'n_cod_split';
export const needs = ['shopify'];
export const flag = 'n_cod_split';
export const needs_cod = true;
import { countedOrders } from '../../orders-rule.js';
const live = rows => countedOrders(rows);      // run 3 item 3: the one order-count rule (orders-rule.js)
export function run(input) {
  const L = input.sources.shopify.lists?.orders;
  if (!L || !L.rows.length) return { state: 'not_run', reason: 'orders_not_matched' };      // round 2: runs on the counted rows; the label count_not_confirmed travels with it
  const rows = live(L.rows);
  if (!rows.length) return { state: 'not_run', reason: 'no_orders' };
  const cod = rows.filter(r => r.cod === true).length, pre = rows.filter(r => r.cod === false).length, unknown = rows.filter(r => r.cod === null || r.cod === undefined).length;
  const partly = rows.filter(r => r.financial === 'partially_paid').length;
  const vars = { orders: rows.length, cod_orders: cod, prepaid_orders: pre, unknown_orders: unknown, partly_paid_orders: partly, lower_bound: unknown > 0 || partly > 0 || rows.some(r => r.payment === 'unknown') };
  if (cod > 0) return { state: 'fired', vars };
  if (unknown > 0) return { state: 'not_run', reason: 'payment_unknown', vars };      // a gap that cannot be closed is never "clean"
  return { state: 'clean', vars };
}
