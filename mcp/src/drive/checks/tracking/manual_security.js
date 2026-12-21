// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_manual_security';
export const flag = 'n_manual_security';
export const needs = ['search_console'];
// Manual actions and Security issues as the owner reads them on her own screen (host prompt). Either one fires; both must be confirmed to be clean.
export function run(input) {
  const s = input.sources.search_console, m = figureValue(s, 'manual_action'), x = figureValue(s, 'security_issue');
  if (m === true || x === true) return { state: 'fired', vars: { manual_action: m === true, security_issue: x === true } };
  if (m === null || x === null) return { state: 'not_run', reason: 'not_confirmed' };
  return { state: 'clean', vars: { manual_action: false, security_issue: false } };
}
