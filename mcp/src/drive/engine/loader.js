// The data-file loader (addendum 4, section 3.3; threat model T-40, T-54). A data file is security code: it is checked against a closed shape, loaded only from inside the package
// by a fixed path, and compared with the hash packed with the code. A file that fails any check stops THAT source (it reads Not checked); it never loosens a limit and never passes as "fine".
// An error carries the file name and a fixed reason code, never a value from the file.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TYPE_NAMES, NUMBER_TYPES, DIGITS, hasLongDigitRun } from './types.js';

export const DATA_DIR = new URL('../data/', import.meta.url);
export class DataFileError extends Error { constructor(file, reason) { super(`${file}: ${reason}`); this.file = file; this.reason = reason; } }

const FORBIDDEN_KEYS = new Set(['pattern', 'regex', 'string', 'text']);
const FORBIDDEN_TYPES = new Set(['string', 'text', 'regex', 'pattern', 'url']);
const WINDOWS = new Set(['asked', 'shown', 'none']);
const SECOND_READ = new Set(['list_sum', 'list_count', 'same_as', 'file_figure', 'owner', 'seen_once']);
const LABEL = /^[A-Za-z0-9 _.,%()/+'-]{1,60}$/;
const WORD = /^[a-z0-9_]{1,40}$/;                         // enum members, page ids, field and figure names
export const MAX_OWNER_FIGURES = 3, MAX_ENUM = 30;      // at most 30 members per enum (threat model T-40(2))

const TOP_KEYS = new Set(['schema', 'source', 'label', 'status', 'account', 'enums', 'pages', 'filters', 'file', 'headline', 'cod', 'notes']);
const PAGE_KEYS = new Set(['kind', 'window', 'window_labels', 'total', 'fields', 'figures', 'feeds', 'maps_to', 'note', 'sum_equals']);
const FIELD_KEYS = new Set(['type', 'enum', 'optional', 'rounded_ok', 'fallback_from', 'infer_from_name', 'readable']);      // run 3: fallback_from = another field of the same page whose value stands in when this one is not sent (the row is flagged); infer_from_name = code may fill this enum from the row's name field
const FIGURE_KEYS = new Set(['type', 'enum', 'second_read', 'owner']);
const SR_KEYS = new Set(['kind', 'page', 'field', 'figure', 'where']);

const fail = (file, reason) => { throw new DataFileError(file, reason); };
const plain = o => o && typeof o === 'object' && !Array.isArray(o);
const noExtra = (file, o, allowed, what) => { for (const k of Object.keys(o)) { if (FORBIDDEN_KEYS.has(k)) fail(file, 'forbidden_key'); if (!allowed.has(k)) fail(file, `extra_key_${what}`); } };
// forbidden key names anywhere in the file, at any depth (a pattern, regex, string or text key)
const scanKeys = (file, v) => { if (Array.isArray(v)) v.forEach(x => scanKeys(file, x)); else if (plain(v)) for (const [k, x] of Object.entries(v)) { if (FORBIDDEN_KEYS.has(k)) fail(file, 'forbidden_key'); scanKeys(file, x); } };

function checkField(file, f, enums, { figure = false } = {}) {
  if (!plain(f)) fail(file, 'bad_field');
  noExtra(file, f, figure ? FIGURE_KEYS : FIELD_KEYS, 'field');
  if (typeof f.type !== 'string' || FORBIDDEN_TYPES.has(f.type) || !TYPE_NAMES.includes(f.type)) fail(file, 'unknown_type');
  if (NUMBER_TYPES.includes(f.type)) { const d = DIGITS[f.type]; if (!d || !Number.isInteger(d.int) || d.int >= 10) fail(file, 'number_without_digit_maximum'); }
  if (f.fallback_from !== undefined && (typeof f.fallback_from !== 'string' || !WORD.test(f.fallback_from) || f.optional !== true)) fail(file, 'fallback_from');
  if (f.infer_from_name !== undefined && (f.infer_from_name !== true || f.type !== 'enum' || f.optional !== true)) fail(file, 'infer_from_name');
  if (f.type === 'enum') { if (typeof f.enum !== 'string' || !Array.isArray(enums[f.enum])) fail(file, 'enum_not_declared'); } else if (f.enum !== undefined) fail(file, 'enum_on_non_enum');
}

// Validates one parsed data file. Returns a frozen-shape definition; throws DataFileError.
export function parseDataFile(obj, file = 'data file') {
  if (!plain(obj)) fail(file, 'not_an_object');
  scanKeys(file, obj);
  noExtra(file, obj, TOP_KEYS, 'top');
  if (obj.schema !== 1) fail(file, 'schema');
  if (typeof obj.source !== 'string' || !WORD.test(obj.source)) fail(file, 'source');
  if (typeof obj.label !== 'string' || !LABEL.test(obj.label)) fail(file, 'label');
  const enums = obj.enums === undefined ? {} : obj.enums;
  if (!plain(enums)) fail(file, 'enums');
  for (const [name, list] of Object.entries(enums)) {
    if (!WORD.test(name) || !Array.isArray(list) || list.length < 1 || list.length > MAX_ENUM) fail(file, 'enum_shape');
    for (const m of list) { if (typeof m !== 'string' || m.length > 60) fail(file, 'enum_label_long'); if (!LABEL.test(m) || hasLongDigitRun(m)) fail(file, 'enum_label_symbols'); }
    if (new Set(list).size !== list.length) fail(file, 'enum_duplicate');
  }
  if (!plain(obj.pages)) fail(file, 'pages');
  const figureNames = new Set(), pageIds = Object.keys(obj.pages);
  let owners = 0;
  for (const [pid, p] of Object.entries(obj.pages)) {
    if (!WORD.test(pid) || !plain(p)) fail(file, 'page');
    noExtra(file, p, PAGE_KEYS, 'page');
    if (p.kind !== 'list' && p.kind !== 'figures') fail(file, 'page_kind');
    if (!WINDOWS.has(p.window)) fail(file, 'page_window');
    if (p.window === 'shown') { if (!Array.isArray(p.window_labels) || !p.window_labels.length || p.window_labels.some(l => typeof l !== 'string' || !LABEL.test(l) || hasLongDigitRun(l))) fail(file, 'window_labels'); }
    else if (p.window_labels !== undefined) fail(file, 'window_labels');
    if (p.feeds !== undefined && (!Array.isArray(p.feeds) || p.feeds.some(x => typeof x !== 'string' || !/^[a-z0-9_]{1,60}$/.test(x)))) fail(file, 'feeds');
    if (p.kind === 'list') {
      if (!plain(p.fields) || !Object.keys(p.fields).length) fail(file, 'list_fields');
      if (p.figures !== undefined) fail(file, 'list_has_figures');
      if (!plain(p.total) || typeof p.total.required !== 'boolean' || typeof p.total.label !== 'string' || !LABEL.test(p.total.label) || Object.keys(p.total).some(k => k !== 'label' && k !== 'required')) fail(file, 'total_missing');   // every list page declares its total (T-40(4)); "no total" is an explicit required:false
      for (const [n, f] of Object.entries(p.fields)) { if (!WORD.test(n)) fail(file, 'field_name'); checkField(file, f, enums); }
    } else {
      if (!plain(p.figures) || !Object.keys(p.figures).length) fail(file, 'page_figures');
      if (p.fields !== undefined || p.total !== undefined) fail(file, 'figures_page_shape');
      for (const [n, f] of Object.entries(p.figures)) {
        if (!WORD.test(n) || figureNames.has(n)) fail(file, 'figure_name');
        figureNames.add(n);
        checkField(file, f, enums, { figure: true });
        if (!plain(f.second_read)) fail(file, 'figure_without_second_read');
        noExtra(file, f.second_read, SR_KEYS, 'second_read');
        if (!SECOND_READ.has(f.second_read.kind)) fail(file, 'second_read_kind');
        const sr = f.second_read;
        if (['list_sum', 'list_count', 'same_as'].includes(sr.kind) && !pageIds.includes(sr.page)) fail(file, 'second_read_page');
        if (sr.kind === 'list_sum' && (typeof sr.field !== 'string' || !plain(obj.pages[sr.page]?.fields) || !obj.pages[sr.page].fields[sr.field])) fail(file, 'second_read_field');
        if ((sr.kind === 'list_sum' || sr.kind === 'list_count') && obj.pages[sr.page]?.kind !== 'list') fail(file, 'second_read_page');
        if (sr.where !== undefined) {      // an optional enum filter on the rows summed or counted: { field, equals } (no pattern, no free text)
          const w = sr.where, wf = obj.pages[sr.page]?.fields?.[w?.field];
          if (!['list_sum', 'list_count'].includes(sr.kind) || !plain(w) || Object.keys(w).some(k => k !== 'field' && k !== 'equals') || !wf || wf.type !== 'enum' || !(enums[wf.enum] || []).includes(w.equals)) fail(file, 'second_read_where');
        }
        if (sr.kind === 'same_as' && typeof sr.figure !== 'string') fail(file, 'second_read_figure');
        if (sr.kind === 'file_figure' && typeof sr.figure !== 'string') fail(file, 'second_read_figure');
        if (f.owner === true || sr.kind === 'owner') owners++;
      }
    }
  }
  // figures that only the file route produces (parsed by code, label `file`): declared in file.figures, no second_read of their own
  const fileFigures = new Set();
  if (obj.file !== undefined) {
    if (!plain(obj.file)) fail(file, 'file_block');
    if (obj.file.figures !== undefined) {
      if (!plain(obj.file.figures)) fail(file, 'file_block');
      for (const [n, f] of Object.entries(obj.file.figures)) { if (!WORD.test(n) || figureNames.has(n)) fail(file, 'figure_name'); checkField(file, f, enums); figureNames.add(n); fileFigures.add(n); }
    }
  }
  for (const p of Object.values(obj.pages)) if (p.sum_equals !== undefined) {
    const e = p.sum_equals;
    if (p.kind !== 'list' || !plain(e) || Object.keys(e).some(k => k !== 'field' && k !== 'figure') || !p.fields[e.field] || !['count', 'num2', 'money'].includes(p.fields[e.field].type) || !fileFigures.has(e.figure)) fail(file, 'sum_equals');
  }
  // same_as targets must exist as figures somewhere in the file
  for (const p of Object.values(obj.pages)) for (const f of Object.values(p.figures || {})) if (f.second_read.kind === 'same_as' && !figureNames.has(f.second_read.figure)) fail(file, 'second_read_figure');
  if (owners > MAX_OWNER_FIGURES) fail(file, 'too_many_owner_figures');
  if (obj.headline !== undefined) {
    const h = obj.headline;
    if (!plain(h) || Object.keys(h).some(k => k !== 'figure' && k !== 'list')) fail(file, 'headline');
    if ((h.figure === undefined) === (h.list === undefined)) fail(file, 'headline');
    if (h.figure !== undefined && !figureNames.has(h.figure)) fail(file, 'headline');
    if (h.list !== undefined && obj.pages[h.list]?.kind !== 'list') fail(file, 'headline');
  }
  if (obj.account !== undefined && (!plain(obj.account) || typeof obj.account.label !== 'string' || !LABEL.test(obj.account.label) || Object.keys(obj.account).some(k => k !== 'label'))) fail(file, 'account');
  if (obj.filters !== undefined) {
    if (!plain(obj.filters)) fail(file, 'filters');
    for (const [id, f] of Object.entries(obj.filters)) {
      if (!WORD.test(id) || !plain(f) || Object.keys(f).some(k => !['label', 'page', 'maps_to', 'maps_field'].includes(k))) fail(file, 'filters');
      if (typeof f.label !== 'string' || !LABEL.test(f.label) || !pageIds.includes(f.page) || typeof f.maps_to !== 'string' || !WORD.test(f.maps_to)) fail(file, 'filters');
    }
  }
  if (obj.cod !== undefined && !plain(obj.cod)) fail(file, 'cod_block');
  return { source: obj.source, label: obj.label, status: obj.status || null, account: obj.account || null, enums, pages: obj.pages, filters: obj.filters || {}, file: obj.file || null, headline: obj.headline || null, cod: obj.cod || null, figureNames: [...figureNames], ownerFigures: owners };
}

// ---- loading from the package only (T-54). The path is built here from a fixed folder and a registry id that must be a plain word; nothing is read from any other folder.
export const sha = buf => crypto.createHash('sha256').update(buf).digest('hex');
export function readPackageFile(rel) {
  if (typeof rel !== 'string' || !/^[a-z0-9_/.-]+$/.test(rel) || rel.includes('..') || rel.startsWith('/')) throw new DataFileError(String(rel).slice(0, 40), 'path');
  return fs.readFileSync(new URL(rel, DATA_DIR));
}
let hashes = null;
export function packedHashes() { if (!hashes) { try { hashes = JSON.parse(fs.readFileSync(new URL('data-hashes.json', DATA_DIR), 'utf8')); } catch { hashes = {}; } } return hashes; }
export function resetHashCache() { hashes = null; }
// Compare one packaged file with the hash packed with the code. A missing hash is a mismatch.
export function hashOk(rel, buf) { const h = packedHashes()[rel]; return typeof h === 'string' && h === sha(buf); }

// Load one source's data file by its registry path (e.g. "sources/google_analytics.json"). Never throws: returns { ok, def } or { ok:false, error }.
export function loadSource(rel, { verify = true } = {}) {
  try {
    const buf = readPackageFile(rel);
    if (verify && !hashOk(rel, buf)) return { ok: false, error: new DataFileError(rel, 'hash_mismatch') };
    return { ok: true, def: parseDataFile(JSON.parse(buf.toString('utf8')), rel) };
  } catch (e) { return { ok: false, error: e instanceof DataFileError ? e : new DataFileError(String(rel).slice(0, 60), 'unreadable') }; }
}

// Partner files (shipping): partners/<id>.json beside the code, same rules: package only, plain-word id, hash-checked. Returns the parsed JSON or throws DataFileError.
export function readPartnerFile(id) {
  if (typeof id !== 'string' || !/^[a-z0-9_]{1,40}$/.test(id)) throw new DataFileError('partner', 'path');
  const buf = fs.readFileSync(new URL(`../partners/${id}.json`, import.meta.url));
  if (!hashOk(`../partners/${id}.json`, buf)) throw new DataFileError(`partners/${id}.json`, 'hash_mismatch');
  scanKeys(`partners/${id}.json`, JSON.parse(buf.toString('utf8')));
  return JSON.parse(buf.toString('utf8'));
}
