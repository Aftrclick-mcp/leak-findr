// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in meta_vs_orders.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
import { figureValue } from '../../registry/contract.js';
export const id = 'n_meta_vs_orders';
export const needs = ['meta_ads', 'shopify'];
export const flag = 'n_meta_vs_orders';
import { countedOrders } from '../../orders-rule.js';
const live = rows => countedOrders(rows);      // run 3 item 3: the one order-count rule (orders-rule.js)
const DAY = 86400e3, near = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) <= DAY;
export function run(input) {
  const m = input.sources.meta_ads, S = input.sources.shopify.lists?.orders, C = m.lists?.campaigns;
  if (!S || !S.rows.length) return { state: 'not_run', reason: 'orders_not_matched' };      // round 2: runs on the counted rows, labelled
  let purchases = figureValue(m, 'meta_purchases');
  if (purchases === null && C && C.total_matched) purchases = Math.round(C.rows.reduce((a, r) => a + r.purchases, 0) * 100) / 100;
  if (purchases === null) return { state: 'not_run', reason: 'figure_not_confirmed' };
  const w = C?.window, ow = input.window;
  if (!w || typeof w !== 'object' || !ow || !near(w.from, ow.from) || !near(w.to, ow.to)) return { state: 'not_run', reason: 'windows_differ' };      // L149: the range is accepted and labelled, but only a matching range is compared
  const rows = live(S.rows), cod = rows.filter(r => r.cod === true).length;
  const vars = { meta_purchases: purchases, shopify_orders: rows.length, cod_orders: cod };
  return { state: purchases > rows.length ? 'fired' : 'clean', vars };      // fires only when Meta counts more purchases than Shopify has orders at all: a connection that cannot be true
}
