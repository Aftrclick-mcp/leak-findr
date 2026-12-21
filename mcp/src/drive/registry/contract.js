// The cross-source check input contract, tag registry-v1 (addendum 4, section 9). A check module exports
//   export const id = 'n_<slug>';  export const needs = ['shopify', ...];  export const flag = 'n_<slug>';  export function run(input) { ... }
//   optional: export const needs_cod = true;   (the check reads the cash-on-delivery signal; with no answer it reads Not checked)
// run(input) returns { state: 'clean' | 'fired' | 'not_run', reason?, vars? }. Plain code decides; no sentence is returned (the module's own `.wording.json` holds it, PROPOSED).
// This file is the contract. Later changes: a written note from Builder A to both B and C.
export const CONTRACT_VERSION = 'registry-v1';
export const CROSS = Object.freeze(['matched', 'file', 'owner', 'owner_unverified', 'seen_once', 'mismatch', 'disagree']);
export const OPENS = new Set(['matched', 'file', 'owner']);             // only these can pass a source or be a headline; owner_unverified counts as seen_once
export const SOURCE_STATES = Object.freeze(['read', 'not_checked', 'skipped', 'not_started']);
export const REASONS = Object.freeze(['not_started', 'skipped', 'not_built', 'data_file_failed', 'refused_twice', 'owner_declined', 'expired', 'no_host_prompt', 'unmapped_heading', 'no_file', 'source_not_read', 'no_cod_answer', 'prompt_dismissed', 'cod_dismissed']);
export const RESULT_STATES = Object.freeze(['clean', 'fired', 'not_run']);

// The labelled number of a figure, or null when it is not there or not safe to rely on.
export const figureValue = (src, name) => { const f = src?.figures?.[name]; return f && OPENS.has(f.cross) ? f.value : null; };

export function validateModule(m) {
  if (!m || typeof m.id !== 'string' || !/^n_[a-z0-9_]{1,40}$/.test(m.id)) return 'id';
  if (!Array.isArray(m.needs) || !m.needs.length || m.needs.some(n => typeof n !== 'string')) return 'needs';
  if (typeof m.flag !== 'string' || m.flag !== m.id) return 'flag';
  if (typeof m.run !== 'function') return 'run';
  return null;
}

// With seen_once_in_body false (the default), a check never receives a figure that was seen once (or an owner answer nobody could verify), so none can reach the report body.
export function withoutSeenOnce(input) {
  const sources = {};
  for (const [id, s] of Object.entries(input.sources || {})) sources[id] = { ...s, figures: Object.fromEntries(Object.entries(s.figures || {}).filter(([, f]) => OPENS.has(f.cross))) };
  return { ...input, sources };
}
export const LABELLED = new Set(['seen_once', 'owner_unverified']);
// The labels a check inherits (addendum 5, D1b). Plain code collects them from every source in `needs` (and the cash-on-delivery answer when `needs_cod`), so no module has label code.
// Over-labelling is accepted: any labelled figure or row on a needed source labels the check. Returns [{ source, label }] with label seen_once, owner_unverified or cod_chat.
export function labelsOf(m, input) {
  const out = [];
  for (const n of m.needs) {
    const s = input.sources?.[n]; if (!s) continue;
    const set = new Set(s.labels || []);
    for (const f of Object.values(s.figures || {})) if (LABELLED.has(f.cross)) set.add(f.cross);
    for (const l of Object.values(s.lists || {})) for (const r of l.rows || []) if (r && LABELLED.has(r.cross)) set.add(r.cross);
    for (const label of ['seen_once', 'owner_unverified', 'count_not_confirmed']) if (set.has(label)) out.push({ source: n, label });
  }
  if (m.needs_cod === true && input.cod?.provenance === 'chat' && input.cod.partly_unknown > 0) out.push({ source: 'cod', label: 'cod_chat' });
  return out;
}
// With seen_once_in_body true a check receives the labelled figures (the label travels by labelsOf, taken from the original input), so a module reads them like any other figure.
const openLabelled = input => {
  const sources = {};
  for (const [id, s] of Object.entries(input.sources || {})) sources[id] = { ...s, figures: Object.fromEntries(Object.entries(s.figures || {}).map(([n, f]) => [n, LABELLED.has(f.cross) ? { ...f, cross: 'owner' } : f])) };
  return { ...input, sources };
};
// Runs one module under the flags. Returns null when the check is off (it is absent from every report), else { id, state, labels, ... }. Never throws.
export function runModule(m, input, flags) {
  if (validateModule(m)) return null;
  if (!flags || flags.served !== true || flags.off.has(m.id)) return null;
  const body = flags.seen_once_in_body === true;
  for (const n of m.needs) { const s = input.sources?.[n]; if (!s || s.state !== 'read' || (!s.passes && !body)) return { id: m.id, state: 'not_run', reason: 'source_not_read', source: n }; }
  if (m.needs_cod === true && input.cod?.partly_paid_counts === null && input.cod?.partly_unknown !== 0) return { id: m.id, state: 'not_run', reason: input.cod?.dismissed ? 'cod_dismissed' : input.cod?.host_prompt === false ? 'no_host_prompt' : 'no_cod_answer' };      // data first: with no partly paid order of unknown payment the answer is not needed (memo 2c)
  let r; try { r = m.run(body ? openLabelled(input) : withoutSeenOnce(input)); } catch { return { id: m.id, state: 'not_run', reason: 'module_failed' }; }
  if (!r || !RESULT_STATES.includes(r.state)) return { id: m.id, state: 'not_run', reason: 'module_failed' };
  const vars = {};
  if (r.vars && typeof r.vars === 'object') for (const [k, v] of Object.entries(r.vars)) if (/^[a-zA-Z0-9_]{1,40}$/.test(k) && (typeof v === 'number' && Number.isFinite(v) || typeof v === 'boolean' || typeof v === 'string' && v.length <= 80)) vars[k] = v;
  return { id: m.id, state: r.state, ...(r.state === 'not_run' ? { reason: typeof r.reason === 'string' ? r.reason.slice(0, 40) : 'not_run' } : {}), vars, labels: labelsOf(m, input) };
}
