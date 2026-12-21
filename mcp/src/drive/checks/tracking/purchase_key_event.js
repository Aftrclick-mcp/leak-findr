// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_purchase_key_event';
export const flag = 'n_purchase_key_event';
export const needs = ['google_analytics'];
// Analytics Admin, Key events: purchase is not marked, as confirmed by the owner.
export function run(input) {
  const v = figureValue(input.sources.google_analytics, 'purchase_key_event');
  if (v === null) return { state: 'not_run', reason: 'not_confirmed' };
  return { state: v ? 'clean' : 'fired', vars: { purchase_is_key_event: v } };
}
