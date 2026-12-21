// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_dedup';
export const flag = 'n_dedup';
export const needs = ['meta_events'];
// Meta's own deduplication warning, confirmed by the owner (host prompt). Unconfirmed (owner_unverified or seen_once) is never used.
export function run(input) {
  const w = figureValue(input.sources.meta_events, 'dedup_warning');
  if (w === null) return { state: 'not_run', reason: 'not_confirmed' };
  return { state: w ? 'fired' : 'clean', vars: { dedup_warning: w } };
}
