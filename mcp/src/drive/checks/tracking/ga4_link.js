// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_ga4_link';
export const flag = 'n_ga4_link';
export const needs = ['google_analytics'];
// Analytics Admin, Google Ads links: none, as confirmed by the owner. If Google Ads is read and lists a conversion action from Analytics while Analytics says not linked, the two disagree and the check says Not checked (never a finding on contradictory evidence).
export function run(input) {
  const v = figureValue(input.sources.google_analytics, 'linked');
  if (v === null) return { state: 'not_run', reason: 'not_confirmed' };
  const ads = input.sources.google_ads, rows = ads && ads.state === 'read' && ads.lists?.conversions?.total_matched ? ads.lists.conversions.rows : null;
  const adsSeesGa4 = !!rows && rows.some(r => r.source === 'Website (Google Analytics (GA4))');
  if (v === false && adsSeesGa4) return { state: 'not_run', reason: 'sources_disagree' };
  return { state: v ? 'clean' : 'fired', vars: { linked: v, ads_lists_ga4_action: adsSeesGa4 } };
}
