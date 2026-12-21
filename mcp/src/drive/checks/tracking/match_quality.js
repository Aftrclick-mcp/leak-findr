// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_match_quality';
export const flag = 'n_match_quality';
export const needs = ['meta_events'];
// Meta's own rating text on the Purchase row ("Update recommended"). A Purchase row with a score and no rating text is clean (Meta showed no recommendation, A). Never a cut-off of ours.
export function run(input) {
  const s = input.sources.meta_events, emq = figureValue(s, 'purchase_emq'), rows = s.lists?.events?.rows;
  if (emq === null || !rows) return { state: 'not_run', reason: 'no_purchase_view' };
  const p = rows.find(r => key(r.event) === 'purchase');
  if (!p) return { state: 'not_run', reason: 'no_purchase_row' };
  if (p.emq !== emq) return { state: 'not_run', reason: 'views_differ' };
  const asked = p.rating === 'Update recommended';
  return { state: asked ? 'fired' : 'clean', vars: { purchase_update_recommended: asked, other_events_flagged: rows.filter(r => r !== p && r.rating === 'Update recommended').length } };
}
