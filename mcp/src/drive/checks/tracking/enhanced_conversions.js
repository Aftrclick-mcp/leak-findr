// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_enhanced_conversions';
export const flag = 'n_enhanced_conversions';
export const needs = ['google_ads'];
// Google Ads' own enhanced conversions status, confirmed by the owner. Recording is clean; Not recording or Not configured yet fires.
export function run(input) {
  const v = figureValue(input.sources.google_ads, 'enhanced_conversions');
  if (v === null) return { state: 'not_run', reason: 'not_confirmed' };
  return { state: v === 'Recording' ? 'clean' : 'fired', vars: { recording: v === 'Recording', not_configured: v === 'Not configured yet' } };
}
