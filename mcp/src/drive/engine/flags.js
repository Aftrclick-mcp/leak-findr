// data/checks-flags.json and data/thresholds.json (addendum 4, section 6). Both load from their fixed package path, are in the start-up hash and the shape snapshot.
// A check runs only if `served` is true and it is not in `off`. A file that fails its hash or its shape stops the start: a loosened flag or threshold is never read.
import { readPackageFile, hashOk, DataFileError } from './loader.js';

const CHECK_ID = /^n_[a-z0-9_]{1,40}$/;
export function parseFlags(o, file = 'checks-flags.json') {
  if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => k !== 'served' && k !== 'off' && k !== 'seen_once_in_body')) throw new DataFileError(file, 'shape');
  if (typeof o.served !== 'boolean' || !Array.isArray(o.off) || o.off.some(x => typeof x !== 'string' || !CHECK_ID.test(x))) throw new DataFileError(file, 'shape');
  if (o.seen_once_in_body !== undefined && typeof o.seen_once_in_body !== 'boolean') throw new DataFileError(file, 'shape');
  return { served: o.served, off: new Set(o.off), seen_once_in_body: o.seen_once_in_body === true };      // H10 is hers: a figure seen once stays out of the report body unless she says so
}
export function parseThresholds(o, file = 'thresholds.json') {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new DataFileError(file, 'shape');
  for (const [k, v] of Object.entries(o)) if (!/^[a-z0-9_]{1,40}$/.test(k) || typeof v !== 'number' || !Number.isFinite(v)) throw new DataFileError(file, 'shape');
  return Object.freeze({ ...o });
}
const loadOne = (rel, parse) => { const buf = readPackageFile(rel); if (!hashOk(rel, buf)) throw new DataFileError(rel, 'hash_mismatch'); return parse(JSON.parse(buf.toString('utf8')), rel); };
let flags = null, thresholds = null;
export const loadFlags = () => (flags ||= loadOne('checks-flags.json', parseFlags));
export const loadThresholds = () => (thresholds ||= loadOne('thresholds.json', parseThresholds));
export const isServed = (id, f = loadFlags()) => f.served === true && !f.off.has(id);
