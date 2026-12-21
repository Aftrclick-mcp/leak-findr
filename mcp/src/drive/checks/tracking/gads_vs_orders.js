// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_gads_vs_orders';
export const flag = 'n_gads_vs_orders';
export const needs = ['google_ads', 'shopify'];
// Google Ads counted no purchase while the shop has orders: a broken connection. A smaller count than the shop's is not a finding (Ads only counts what its ads brought); both numbers go to vars.
export function run(input) {
  const results = figureValue(input.sources.google_ads, 'purchases_results'), orders = figureValue(input.sources.shopify, 'order_count');
  if (results === null || orders === null) return { state: 'not_run', reason: 'figure_not_confirmed' };
  return { state: results === 0 && orders > 0 ? 'fired' : 'clean', vars: { ads_purchases: results, shop_orders: orders } };
}
