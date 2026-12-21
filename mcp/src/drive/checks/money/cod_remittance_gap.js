// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in cod_remittance_gap.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
import { figureValue } from '../../registry/contract.js';
export const id = 'n_cod_remittance_gap';
export const needs = ['shipping'];
export const flag = 'n_cod_remittance_gap';
export function run(input) {
  const s = input.sources.shipping;
  let pending = figureValue(s, 'pending_amount');
  if (pending === null) { const d = figureValue(s, 'file_cod_delivered_amount'), r = figureValue(s, 'file_cod_remitted_amount'); if (d !== null && r !== null) pending = Math.max(0, Math.round((d - r) * 100) / 100); }
  if (pending === null) return { state: 'not_run', reason: 'figure_not_confirmed' };
  return { state: pending > 0 ? 'fired' : 'clean', vars: { pending_amount: pending } };
}
