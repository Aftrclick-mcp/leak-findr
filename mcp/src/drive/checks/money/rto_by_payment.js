// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in rto_by_payment.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
import { figureValue } from '../../registry/contract.js';
export const id = 'n_rto_by_payment';
export const needs = ['shipping'];
export const flag = 'n_rto_by_payment';
export function run(input) {
  const s = input.sources.shipping, cod = figureValue(s, 'rto_cod'), pre = figureValue(s, 'rto_prepaid');
  if (cod === null || pre === null) return { state: 'not_run', reason: 'figure_not_confirmed' };
  return { state: cod + pre > 0 ? 'fired' : 'clean', vars: { rto_cod: cod, rto_prepaid: pre } };
}
