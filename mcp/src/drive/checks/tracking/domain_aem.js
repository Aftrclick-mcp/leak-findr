// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_domain_aem';
export const flag = 'n_domain_aem';
export const needs = ['meta_events'];
// Domains as Meta shows them: a domain not Verified, or Aggregated Event Measurement shown as Not configured. Relied on only when the domain list equals Meta's own count.
export function run(input) {
  const l = input.sources.meta_events.lists?.domains;
  if (!l || !l.total_matched) return { state: 'not_run', reason: 'list_not_matched' };
  const unverified = l.rows.filter(r => r.verified === false).length, aemOff = l.rows.filter(r => r.aem === 'Not configured').length;
  return { state: unverified || aemOff ? 'fired' : 'clean', vars: { domains: l.rows.length, unverified, aem_not_configured: aemOff } };
}
