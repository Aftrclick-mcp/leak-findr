// Builds the cross-source check input (registry/contract.js) from the readers and tool memory. A check module never touches tool memory.
import { SOURCES } from '../registry/index.js';
import { codOf } from './rows.js';

// readers: { [id]: reader | null } (null = its data file failed to load); memory: the drive memory; extras: { window, thresholds, cod, hostPrompt, skipped:Set(journey keys), counts_as_cod }
export function buildCheckInput({ readers, memory, extras }) {
  const sources = {};
  for (const s of SOURCES) {
    const skipped = extras.skipped?.has(s.journey_key);
    if (s.reader === 'legacy_shopify') { sources[s.id] = shopifySource(memory, extras, readers[s.id]); continue; }
    const r = readers[s.id];
    if (s.id === 'shipping' && extras.shippingHeld) { sources[s.id] = { state: 'not_checked', reason: 'held_privacy', route: null, passes: false, account: null, figures: {}, lists: {} }; continue; }
    if (skipped) sources[s.id] = { state: 'skipped', reason: 'skipped', route: null, passes: false, account: null, figures: {}, lists: {} };
    else if (!r) sources[s.id] = { state: 'not_checked', reason: 'data_file_failed', route: null, passes: false, account: null, figures: {}, lists: {} };
    else { const x = r.snapshot(); sources[s.id] = { state: x.state, reason: x.reason, route: x.route, passes: x.passes, account: x.account, figures: x.figures, lists: x.lists, labels: x.labels || [], counts: x.counts, confirm: x.confirm, missing_columns: !!x.missing_columns }; }
  }
  return { contract: 'registry-v1', window: memory?.store?.window || null, thresholds: extras.thresholds, cod: { partly_paid_counts: extras.cod.partly_paid_counts, provenance: extras.cod.provenance || null, dismissed: !!extras.cod.dismissed, partly_unknown: partlyUnknown(memory), host_prompt: !!extras.hostPrompt, counts_as_cod: extras.counts_as_cod || [] }, sources };
}

// Partly paid orders whose payment method the read did not show: only these need the owner's cash-on-delivery answer (data first, memo 2c).
export const partlyUnknown = memory => (memory?.sources?.shopify?.state === 'read' ? (memory.data.shopifyRows || []).filter(r => r.financial === 'partially_paid' && r.payment !== 'cod' && r.payment !== 'prepaid').length : 0);

function shopifySource(memory, extras, reader) {
  if (!reader) return { state: 'not_checked', reason: 'data_file_failed', route: null, passes: false, account: null, figures: {}, lists: {} };      // its data file failed to load: only this source stops
  const sh = memory?.sources?.shopify;
  if (!sh || sh.state !== 'read') return { state: 'not_started', reason: 'not_started', route: null, passes: false, account: null, figures: {}, lists: {} };
  const rows = (memory.data.shopifyRows || []).map(r => ({ ...r, cod: codOf(r, { partlyPaid: extras.cod.partly_paid_counts, marks: extras.codMarks }) }));
  const checked = sh.via === 'screen' ? !!sh.countChecked : true;
  const snap = reader ? reader.snapshot() : null;
  const filterCount = !!snap && Object.keys(snap.figures || {}).some(n => /count$/.test(n));
  const labels = [...(sh.via === 'screen' && sh.hasMethod && !filterCount ? ['seen_once'] : []), ...(!checked ? ['count_not_confirmed'] : [])];      // round 2 (read failure 21): a list with no on-screen total still feeds the checks, labelled      // the AI types payment_method on each row: it is measured only with a payment filter count (memo 2b, D3 read F4)      // a screen read needs its on-screen total; a file read is parsed by code
  return { state: 'read', reason: null, route: sh.via === 'screen' ? 'screen' : 'file', passes: rows.length > 0, labels, counts: { rows: rows.length, figures: Object.keys(snap?.figures || {}).length }, confirm: sh.via === 'screen' && !checked ? 'seen_once' : null, account: { label: 'Shopify store', pinned: true },
    figures: { ...(reader ? (reader.snapshot().figures || {}) : {}), order_count: { value: rows.length, cross: sh.via === 'screen' ? (checked ? 'matched' : 'seen_once') : 'file', page: 'orders' } },
    lists: { orders: { rows, total_matched: checked, count_confirmed: checked, via: sh.via === 'screen' ? 'screen' : 'file', window: memory.store?.window || null } } };
}
