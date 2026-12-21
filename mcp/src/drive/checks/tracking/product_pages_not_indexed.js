// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_product_pages_not_indexed';
export const flag = 'n_product_pages_not_indexed';
export const needs = ['search_console'];
// The Pages export lists the pages Search Console itself calls not indexed; a product address among them fires. The export is used only when it holds exactly as many pages as the screen's Not indexed figure (the export is capped, so a short one is Not checked).
export function run(input) {
  const s = input.sources.search_console, n = figureValue(s, 'product_pages_not_indexed'), total = figureValue(s, 'file_pages'), screen = figureValue(s, 'not_indexed');
  if (n === null || total === null) return { state: 'not_run', reason: 'no_file' };
  if (screen === null || total !== screen) return { state: 'not_run', reason: 'export_partial' };
  return { state: n > 0 ? 'fired' : 'clean', vars: { product_pages_not_indexed: n, not_indexed: screen } };
}
