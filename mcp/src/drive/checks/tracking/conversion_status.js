// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_conversion_status';
export const flag = 'n_conversion_status';
export const needs = ['google_ads'];
// Google Ads' own tracking status on a Primary conversion action: Misconfigured or Needs attention. Awaiting conversions and Inactive are not errors and never fire.
export function run(input) {
  const s = input.sources.google_ads, l = s.lists?.conversions;
  if (!l || !l.total_matched) return { state: 'not_run', reason: 'list_not_matched' };
  const primary = l.rows.filter(r => r.optimisation === 'Primary'), bad = primary.filter(r => r.status === 'Misconfigured' || r.status === 'Needs attention');
  return { state: bad.length ? 'fired' : 'clean', vars: { primary_actions: primary.length, primary_with_problem: bad.length, purchase_goal_with_problem: bad.filter(r => r.goal === 'Purchases').length } };
}
