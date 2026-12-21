// NEW check, PROPOSED (addendum 4, section 6; memo H2). Behind the flag: served:false means it can reach no report. Plain code decides; no sentence here (wording is in weight_disputes.wording.json, proposed).
// Firing (H2(b) is hers): a counted fact on the platform's own data or a broken connection. Never a verdict on a rate or a total. No threshold is used.
import { figureValue } from '../../registry/contract.js';
export const id = 'n_weight_disputes';
export const needs = ['shipping'];
export const flag = 'n_weight_disputes';
export function run(input) {
  const s = input.sources.shipping, open = figureValue(s, 'disputes_open');
  if (open === null) return { state: 'not_run', reason: 'figure_not_confirmed' };
  const amt = figureValue(s, 'disputed_amount');
  return { state: open > 0 ? 'fired' : 'clean', vars: { disputes_open: open, ...(amt !== null ? { disputed_amount: amt } : {}) } };
}
