// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_tag_coverage';
export const flag = 'n_tag_coverage';
export const needs = ['tag_manager'];
// Tag coverage (settled in memo section 8; no storefront read). For each tool another source read (Analytics, Events Manager, Google Ads) the container must hold a live purchase tag that reaches it; two live purchase tags on one tool is a duplicate.
// IDs are not compared: the 10-digit rule refuses a Google Ads or pixel ID, so the comparison is by destination (open item for A). Checkout and add-to-cart coverage are shown in vars and never fire.
export function run(input) {
  const tm = input.sources.tag_manager, f = n => figureValue(tm, n);
  const want = [['ga4', 'google_analytics'], ['meta', 'meta_events'], ['ads', 'google_ads']].filter(([, s]) => input.sources[s] && input.sources[s].state === 'read' && input.sources[s].passes).map(([d]) => d);
  if (!want.length) return { state: 'not_run', reason: 'no_destination_read' };
  const missing = [], vars = { tools_read: want.length };
  for (const d of want) {
    const p = f('purchase_' + d), c = f('checkout_' + d), a = f('cart_' + d);
    if (p === null || c === null || a === null) return { state: 'not_run', reason: 'file_not_read' };
    if (p === 0) missing.push(d);
    vars['purchase_' + d] = p; vars['checkout_' + d] = c; vars['cart_' + d] = a;
  }
  const dupes = f('purchase_dupes'), paused = f('tags_paused');
  if (dupes === null || paused === null) return { state: 'not_run', reason: 'file_not_read' };
  return { state: missing.length || dupes > 0 ? 'fired' : 'clean', vars: { ...vars, purchase_missing: missing.length, purchase_duplicated: dupes, tags_paused: paused } };
}
