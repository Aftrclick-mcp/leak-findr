// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in optimise_not_purchase.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
export const id = 'n_optimise_not_purchase';
export const needs = ['meta_ads'];
export const flag = 'n_optimise_not_purchase';
const PURCHASE = new Set(['Purchases', 'Value of purchases']);
export function run(input) {
  const L = input.sources.meta_ads.lists?.adsets;
  if (!L || !L.total_matched) return { state: 'not_run', reason: 'no_adset_list' };
  const sales = L.rows.filter(r => r.objective === 'Sales' && r.delivery === 'Active');      // a Sales ad set that is running and optimises for something else
  if (!sales.length) return { state: 'not_run', reason: 'no_active_sales_adsets' };
  const other = sales.filter(r => !PURCHASE.has(r.optimisation));
  return { state: other.length ? 'fired' : 'clean', vars: { active_sales_adsets: sales.length, optimising_other: other.length, first_other_event: other[0] ? other[0].optimisation : '' } };
}
