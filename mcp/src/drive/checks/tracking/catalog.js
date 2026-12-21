// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_catalog';
export const flag = 'n_catalog';
export const needs = ['meta_events'];
// Catalogue: the platform's own error count, or a catalogue with no items while the shop has products (a broken connection). A different count is shown in vars and never fires (not a verdict on a total).
// The shop's product count comes from the Shopify products page when it is read (figure product_count); without it only the first two tests run.
export function run(input) {
  const s = input.sources.meta_events, items = figureValue(s, 'catalog_items'), errors = figureValue(s, 'catalog_errors');
  if (items === null || errors === null) return { state: 'not_run', reason: 'not_confirmed' };
  const products = figureValue(input.sources.shopify, 'product_count');
  const empty = items === 0 && products !== null && products > 0;
  return { state: errors > 0 || empty ? 'fired' : 'clean', vars: { items, errors, ...(products !== null ? { products } : {}), empty_catalogue: empty } };
}
