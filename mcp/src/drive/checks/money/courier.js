// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in courier.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
export const id = 'n_courier';
export const needs = ['shipping'];
export const flag = 'n_courier';
export function run(input) {
  const L = input.sources.shipping.lists?.courier_summary;
  if (!L || !L.total_matched) return { state: 'not_run', reason: 'no_courier_list' };      // needs the courier_summary page id (note to Builder A)
  const rows = L.rows.filter(r => r.courier !== 'Other' || r.parcels > 0);
  if (!rows.length) return { state: 'not_run', reason: 'no_parcels' };
  const withRto = rows.filter(r => r.rto > 0).sort((a, b) => b.rto - a.rto);
  // An average is stated only over the delivered parcels the days were counted for (days_parcels: those with both dates). A row that carries no days_parcels (a screen read) keeps its delivered count.
  const covered = r => (r.days_parcels === undefined ? r.delivered : r.days_parcels);
  const days = rows.filter(r => covered(r) > 0);
  const vars = { couriers: rows.length, couriers_with_returns: withRto.length, most_returns_courier: withRto[0] ? withRto[0].courier : '', most_returns: withRto[0] ? withRto[0].rto : 0,
    ...(days.length ? { delivery_days_total: days.reduce((a, r) => a + r.days_total, 0), delivered_parcels: days.reduce((a, r) => a + covered(r), 0) } : {}) };
  return { state: withRto.length ? 'fired' : 'clean', vars };
}
