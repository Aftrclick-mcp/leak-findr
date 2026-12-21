// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_pixel_capi';
export const flag = 'n_pixel_capi';
export const needs = ['meta_events'];
const nr = reason => ({ state: 'not_run', reason });
// The Purchase row is relied on only when Purchase match quality reads the same in the events table and on the Purchase page (a second view), and the row's own figure equals it.
export function run(input) {
  const s = input.sources.meta_events, emq = figureValue(s, 'purchase_emq'), rows = s.lists?.events?.rows;
  if (emq === null || !rows) return nr('no_purchase_view');
  const p = rows.find(r => key(r.event) === 'purchase');
  if (!p) return nr('no_purchase_row');
  if (p.emq !== emq) return nr('views_differ');
  const quiet = p.status !== 'Active', oneSender = p.source !== 'Multiple';
  return { state: quiet || oneSender ? 'fired' : 'clean', vars: { purchase_quiet: quiet, one_sender: oneSender, browser_only: p.source === 'Meta pixel', server_only: p.source === 'Conversions API' } };
}
