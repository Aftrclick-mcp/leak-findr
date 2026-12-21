// Reads: fixture folder (LEAK_FINDR_FIXTURE), a Shiprocket shipping file and a Meta Ads Manager export from the drop folder. Keeps one state per audit in memory (the only thing written to disk is the drop folder, made once at startup).
// No network call is made here. Shopify arrives from the Chrome extension through the local connection (bridge.js); Meta is read by file only; Google Ads is not read.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { canonStatus } from '../vendor/checks.js';
import { parseCsv, mapExport } from '../vendor/lib/csv.js';
import { findPersonal, scrambleId } from '../vendor/lib/scrubber.js';
import { joinOrders } from '../vendor/overlap.js';
import { summarizeShopify } from '../vendor/shopify.js';
import { metaFromCsv } from '../vendor/meta-export.js';

// One switch (her answer 13 = yes): Meta Ads numbers are read from a Meta Ads Manager export in the drop folder, by meta_file_path, or when the export is given as the shipping file. A code constant, not a setting.
export const META_BY_FILE = true;
export const SOURCES = ['shopify', 'meta_ads', 'google_ads', 'courier'];
export const NAMES = { shopify: 'Shopify', meta_ads: 'Meta Ads', google_ads: 'Google Ads', courier: 'courier' };
const DATA_KEYS = { shopify: ['shopifyRows', 'shopifyAcct', 'ga4'], meta_ads: ['meta', 'metaAds', 'outcomeMeta'], google_ads: ['gads', 'gadsDeep', 'outcomeGoogle'], courier: ['vendors'] };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const RECIPES = path.join(HERE, '..', 'vendor', 'recipes');
const EXAMPLE_DIR = path.join(HERE, '..', 'fixtures', 'example-store');
const MAX_FILE = 10 * 1024 * 1024;

export class Refused extends Error { constructor(msg, code = null) { super(msg); this.code = code; } }

// Tool names come from the recipes' own fixed labels, never from data. An unknown tool id gets a fixed generic name.
const recipeLabels = () => Object.fromEntries(fs.readdirSync(RECIPES).filter(f => /\.json$/.test(f)).map(f => {
  const r = JSON.parse(fs.readFileSync(path.join(RECIPES, f), 'utf8'));
  return [r.vendor, String(r.label || r.vendor).replace(/\s+orders$/i, '')];
}));


const clean = (s, n = 80) => String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// vendor-read text is quoted data: control characters out, 80 characters at most
function scrubDeep(v, key = '') {
  if (typeof v === 'string') return /^(date|created|delivered|rto_|from|to)$/.test(key) ? v : clean(v);
  if (Array.isArray(v)) return v.map(x => scrubDeep(x, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x, k)]));
  return v;
}
// Only the fields the checks use are kept (allowlist), so no name, email, phone or address can be kept in memory.
const SHOPIFY_FIELDS = ['order_id', 'alt_id', 'created', 'test', 'cancelled', 'financial', 'fulfillment', 'payment', 'total', 'refunded', 'src', 'carrier', 'rto_tag', 'fulfill_by'];
const PARCEL_FIELDS = ['order_id', 'alt_id', 'status', 'payment', 'amount', 'created', 'courier', 'action', 'rto_initiated', 'rto_delivered', 'delivered'];
const pickFields = (row, fields) => Object.fromEntries(fields.filter(f => row[f] !== undefined).map(f => [f, row[f]]));

// The key that scrambles order numbers before they are joined (spec s5): LEAK_FINDR_AUDIT_KEY (64 hex) if set, else a random key made once per
// server process and held in memory only. Nothing is written to disk.
let processKey = null;
export function auditKey(env) {
  const k = env.LEAK_FINDR_AUDIT_KEY;
  if (/^[0-9a-f]{64}$/.test(k || '')) return k;
  return processKey || (processKey = crypto.randomBytes(32).toString('hex'));
}
async function scrambleRows(rows, key) {
  const out = [];
  for (const r of rows) {
    const x = { ...r };
    x.order_id = await scrambleId(r.order_id, key);
    if (r.alt_id) x.alt_id = await scrambleId(r.alt_id, key);
    out.push(x);
  }
  return out;
}

export function newState(audit) { return { audit, store: null, sources: {}, data: {}, attempts: {} }; }
// A source that is not in state "read" contributes nothing: its saved data is dropped.
export function clearSource(st, id) { for (const k of DATA_KEYS[id]) delete st.data[k]; }
// The report is built from this view only: sources whose state is read.
export function viewOf(st) {
  const data = {};
  for (const id of SOURCES) if (st.sources[id]?.state === 'read') for (const k of DATA_KEYS[id]) if (st.data[k] !== undefined && st.data[k] !== null) data[k] = st.data[k];
  // a shipping file none of whose order numbers join to a Shopify order is "not checked", never a guess (spec s5)
  let sources = st.sources;
  if (data.shopifyRows?.length && data.vendors) {
    const kept = data.vendors.filter(v => [...joinOrders(data.shopifyRows, [v]).orders.values()].some(o => o.tools.length));
    if (kept.length !== data.vendors.length) {
      if (kept.length) data.vendors = kept; else { delete data.vendors; sources = { ...sources, courier: { state: 'unjoined' } }; }
    }
  }
  return { ...st, data, sources };
}

const MAX_FIXTURE = 5 * 1024 * 1024;
const FIXTURE_FILES = ['store.json', 'shopify-orders.json', 'vendors.json', 'accounts.json'];

// The example data folder. Identity = real path plus a hash of the four files, so any change of folder or content starts every source empty.
// A linked file, or one over 5 MB, is refused.
export function fixtureFor(env) {
  // the example store runs only when asked: LEAK_FINDR_FIXTURE=example (the one shipped in the package) or a folder path
  const asked = env.LEAK_FINDR_FIXTURE === 'example';
  const dir = asked ? EXAMPLE_DIR : env.LEAK_FINDR_FIXTURE;
  if (!dir || !fs.existsSync(dir)) return null;
  const hash = crypto.createHash('sha256'), got = {};
  if (fs.lstatSync(dir).isSymbolicLink()) throw new Refused('The example data folder is a link, so it was not read.');
  hash.update(fs.realpathSync(dir) + '\n');
  for (const f of FIXTURE_FILES) {
    const p = path.join(dir, f);
    if (!fs.existsSync(p)) { hash.update(f + ':none\n'); got[f] = null; continue; }
    const st = fs.lstatSync(p);
    if (st.isSymbolicLink() || !st.isFile() || st.nlink > 1) throw new Refused('The example data folder holds a linked or non-plain file, so it was not read.');
    if (st.size > MAX_FIXTURE) throw new Refused('The example data folder holds a file over 5 MB, so it was not read.');
    const raw = fs.readFileSync(p);
    hash.update(f + ':').update(raw).update('\n');
    got[f] = JSON.parse(raw.toString('utf8'));
  }
  return { example: asked, identity: hash.digest('hex'), store: got['store.json'] || {}, shopify: got['shopify-orders.json'] || [], vendors: got['vendors.json'] || [], accounts: got['accounts.json'] || {} };
}

const BAD = (what, code, arg = 'courier_file_path') => new Refused(`MCP error -32602: Input validation error: Invalid arguments for tool leak_findr_read_store: ${arg} ${what}`, code);
// On Windows the home folder is USERPROFILE. Windows has no unix owner or mode bits, so those two checks are skipped there; the link, plain-file, size and folder checks stay (README: Windows built, not yet tested).
const WIN = process.platform === 'win32';
export const homeDir = env => env.HOME || (WIN ? env.USERPROFILE : null) || null;
export const dropDir = env => { const h = homeDir(env); if (!h) throw BAD('cannot be used because this server was started without a HOME setting', 'not_found'); return path.join(h, '.leak-findr', 'drop'); };
// A file argument is a bare file name that exists inside ~/.leak-findr/drop/ (nothing is created automatically). No separator, "..", absolute path or symlink escape.
// Test seam only: a hook that runs after the folder checks and before the file is opened (a test swaps the file or folder here, as a hostile process could).
export const __drop = { afterCheck: null, afterStat: null, afterRead: null };
const OWNER = typeof process.getuid === 'function' ? process.getuid() : null;
const realOwnedDir = d => { let st = null; try { st = fs.lstatSync(d); } catch { return null; } return !st.isSymbolicLink() && st.isDirectory() && (OWNER === null || st.uid === OWNER) && (WIN || !(st.mode & 0o022)) ? st : null; };
export function openDrop(name, env, arg, opt = {}) {
  if (typeof name !== 'string' || !name || name.length > 255) throw BAD('is not a file name', 'refused_name', arg);
  if (/[\\/\0]/.test(name) || name === '.' || name.includes('..') || path.isAbsolute(name)) throw BAD('must be a bare file name inside the Leak Findr drop folder', 'refused_name', arg);
  if (!(opt.allow || /\.(csv|txt)$/i).test(name)) throw BAD(opt.allow ? 'is not a file type Leak Findr reads' : 'must be a .csv or .txt file', 'refused_name', arg);
  const dir = opt.dir || dropDir(env), parent = path.dirname(dir), file = path.join(dir, name);
  // nothing outside the real drop folder is read: both folders must be real folders of this user that no one else can write to (a link is refused, not followed)
  const p0 = realOwnedDir(parent), d0 = realOwnedDir(dir);
  if (!p0 || !d0) { let there = true; try { fs.lstatSync(dir); } catch { there = false; } throw there ? BAD('is not inside a real Leak Findr drop folder', 'not_plain', arg) : BAD('was not found in the Leak Findr drop folder', 'not_found', arg); }
  if (__drop.afterCheck) __drop.afterCheck(file, dir);
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); }   // a link is not followed; a named pipe cannot make the open wait
  catch (e) { throw e && e.code === 'ENOENT' ? BAD('was not found in the Leak Findr drop folder', 'not_found', arg) : BAD('is not a plain file in the drop folder', 'not_plain', arg); }
  try {
    const st = fs.fstatSync(fd);                                                          // everything below is about the file that was actually opened
    if (!st.isFile() || st.nlink > 1 || (OWNER !== null && st.uid !== OWNER)) throw BAD('is not a plain file in the drop folder', 'not_plain', arg);
    const p1 = realOwnedDir(parent), d1 = realOwnedDir(dir);                              // the folders were not swapped for links while the file was opened
    if (!p1 || !d1 || p1.ino !== p0.ino || d1.ino !== d0.ino) throw BAD('is not inside a real Leak Findr drop folder', 'not_plain', arg);
    if (st.size > MAX_FILE) throw BAD('is over 10 MB', 'too_big', arg);
    if (__drop.afterStat) __drop.afterStat(file, dir);
    // read at most the cap plus one byte from the handle: a file that grew after the size check is refused, not read in full
    const chunk = Buffer.alloc(MAX_FILE + 1); let got = 0;
    for (;;) { const n = fs.readSync(fd, chunk, got, chunk.length - got, null); if (!n) break; got += n; if (got > MAX_FILE) break; }
    if (got > MAX_FILE) throw BAD('is over 10 MB', 'too_big', arg);
    const buf = chunk.subarray(0, got);
    if (__drop.afterRead) __drop.afterRead(file, dir);
    // the name must still lead to the very file that was read (a folder swapped to a link and back around the open would lead elsewhere): otherwise the data is discarded
    let now; try { now = fs.lstatSync(file); } catch { now = null; }
    const p2 = realOwnedDir(parent), d2 = realOwnedDir(dir);
    if (!now || !now.isFile() || now.ino !== st.ino || now.dev !== st.dev || !p2 || !d2 || p2.ino !== p0.ino || d2.ino !== d0.ino) throw BAD('is not a plain file in the drop folder', 'not_plain', arg);
    return { text: buf.toString('utf8'), size: buf.length };
  } finally { fs.closeSync(fd); }
}
// At startup (never in a tool call) the server makes ONLY ~/.leak-findr/drop/ (mode 0700). A real folder is left as it is; a link or a non-folder, or a home that cannot be written,
// is recorded as unavailable. It never throws, so a failure cannot stop the server, and it writes no file.
export function prepareDrop(env) {
  let dir;
  try { dir = dropDir(env); } catch { return { state: 'unavailable', path: null }; }
  try {
    let created = false;
    for (const d of [path.dirname(dir), dir]) {
      let st = null; try { st = fs.lstatSync(d); } catch { st = null; }
      if (st) { if (st.isSymbolicLink() || !st.isDirectory() || (OWNER !== null && st.uid !== OWNER) || (!WIN && (st.mode & 0o022))) return { state: 'unavailable', path: dir }; continue; }   // a folder the owner made is left as it is, unless someone else could write to it
      fs.mkdirSync(d, { mode: 0o700 });                                   // made 0700 from the start (the umask can only tighten it)
      const made = fs.lstatSync(d); if (made.isSymbolicLink() || !made.isDirectory() || (!WIN && (made.mode & 0o077)) || (OWNER !== null && made.uid !== OWNER)) return { state: 'unavailable', path: dir };
      if (d === dir) created = true;
    }
    return { state: created ? 'created' : 'ready', path: dir };
  } catch { return { state: 'unavailable', path: dir }; }
}
// An Ads Manager export: only its numbers and dates are kept, never a campaign or account name.
function metaOf(text, name, size) {
  // phone numbers and email addresses are refused anywhere in the file, like a shipping file's mapped columns
  for (const line of text.split(/\r?\n/)) if (findPersonal(line)) throw new Refused('That file holds an email address or phone number, so it was not read. Remove that column and give the file again.', 'personal');
  let m; try { m = metaFromCsv(text); } catch { throw new Refused('unreadable', 'not_a_known_export'); }
  const n = Number, ok = v => Number.isFinite(n(v)) && n(v) >= 0, day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
  if (![m.summary.spend, m.summary.purchases, m.summary.value].every(ok)) throw new Refused('unreadable', 'not_a_known_export');
  // a file without its own dates cannot be told apart from another period, so it is not read
  if (!day(m.window.from) || !day(m.window.to)) throw new Refused('unreadable', 'not_a_known_export');
  return { metaFile: { spend: n(m.summary.spend), purchases: n(m.summary.purchases), value: n(m.summary.value), window: { from: day(m.window.from), to: day(m.window.to) } }, file: { name, bytes: size } };
}
// meta_file_path: the Meta Ads Manager export route (offered in tools.json).
export function metaFromFile(name, env, opt = {}) { const { text, size } = openDrop(name, env, 'meta_file_path', opt); return metaOf(text, name, size); }
export function courierFromFile(name, env, opt = {}) {
  const { text, size } = openDrop(name, env, 'courier_file_path', opt);
  // An Ads Manager export given as the shipping file is read as Meta's file (her answer 13). With META_BY_FILE off it falls through and is refused as not a shipping file.
  if (META_BY_FILE && /amount spent/i.test(text.slice(0, 4000).split('\n')[0] || '')) return metaOf(text, name, size);
  const parsed = parseCsv(text);
  for (const rf of fs.readdirSync(RECIPES).filter(f => /orders\.json$/.test(f))) {
    const recipe = JSON.parse(fs.readFileSync(path.join(RECIPES, rf), 'utf8'));
    if (!recipe.export || !(recipe.jobs || []).includes('shipping')) continue;
    const m = mapExport(parsed, recipe);
    if (m.missing.some(f => ['order_id', 'status', 'created'].includes(f))) continue;
    // another tool's CSV that only shares column names is not read as this recipe unless every status word is one the engine knows
    const words = new Set(m.rows.map(r => String(r.status ?? '').trim()).filter(Boolean));
    if (!words.size || [...words].some(w => canonStatus(w) === 'other')) continue;
    const rows = [];
    for (const r of m.rows) {
      for (const v of Object.values(r)) if (findPersonal(String(v ?? ''))) throw new Refused('That file holds an email address or phone number in a column Leak Findr reads, so it was not read. Remove that column and give the file again.', 'personal');
      rows.push({ order_id: '#' + String(r.order_id).trim().replace(/^#/, ''), status: clean(r.status || ''), payment: /cod|cash/i.test(r.payment || '') ? 'cod' : 'prepaid',
        amount: Number(String(r.amount || '0').replace(/[^\d.]/g, '')) || 0, created: String(r.created || '').slice(0, 10), courier: clean(r.courier || ''),
        rto_initiated: null, rto_delivered: null, delivered: null });
    }
    return { vendor: recipe.vendor, label: String(recipe.label || recipe.vendor).replace(/\s+orders$/i, ''), jobs: recipe.jobs, rows, file: { name, bytes: size } };
  }
  throw new Refused('unreadable', 'not_a_known_export');
}

// One read of one source. It first drops everything saved for that source, so a skipped, failed or empty read leaves nothing behind.
// fail counts come from the fixture's store.failReads (a harness key).
export async function readSource(st, id, fx, opts) {
  clearSource(st, id);
  st.sources[id] = { state: 'none' };
  const n = (st.attempts[id] = (st.attempts[id] || 0) + 1);
  const failN = fx?.store?.failReads?.[id] || 0;
  if (n <= failN) { st.sources[id] = { state: n >= 2 ? 'failed_twice' : 'failed_once' }; return { failedNow: true, first: n === 1 }; }
  const key = auditKey(opts.env || {});
  if (id === 'courier' && opts.courierFile) {
    try {
      const v = courierFromFile(opts.courierFile, opts.env || {}, { dir: opts.dir });
      if (v.metaFile) {     // the file is Meta's: it fills Meta Ads, and the shipping file stays "not given"
        clearSource(st, 'meta_ads'); st.data.metaAds = { purchases: v.metaFile.purchases, value: v.metaFile.value, spend: v.metaFile.spend };
        st.sources.meta_ads = { state: 'read', file: v.file.bytes, forStore: st.liveStore ?? null, window: v.metaFile.window }; delete st.sources.courier;
        return { ok: false };
      }
      v.rows = await scrambleRows(v.rows, key);
      st.data.vendors = [v]; st.sources.courier = { state: 'read', forStore: st.liveStore ?? null };
      return { ok: true };
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      st.sources.courier = { state: 'none', reason: e.code || 'not_a_known_export' };
      if (e.code === 'not_a_known_export') return { ok: false };
      throw e;
    }
  }
  if (META_BY_FILE && id === 'meta_ads' && opts.metaFile) {
    let v;
    try { v = metaFromFile(opts.metaFile, opts.env || {}, { dir: opts.dir }); }     // a refusal propagates as an error text, like the courier file
    catch (e) { if (!(e instanceof Refused)) throw e; st.sources.meta_ads = { state: 'none', fileReason: e.code || 'not_a_known_export' }; if (e.code === 'not_a_known_export') return { ok: false }; throw e; }
    st.data.metaAds = { purchases: v.metaFile.purchases, value: v.metaFile.value, spend: v.metaFile.spend };
    st.sources.meta_ads = { state: 'read', file: v.file.bytes, forStore: st.liveStore ?? null, window: v.metaFile.window };
    return { ok: true };
  }
  if (!fx) { st.sources[id] = { state: 'none' }; return { ok: false }; }
  const a = fx.accounts || {};
  if (id === 'shopify') {
    if (!a.shopify && !(fx.shopify || []).length) { st.sources[id] = { state: 'none' }; return { ok: false }; }
    st.data.shopifyRows = await scrambleRows(fx.shopify.map(r => pickFields(scrubDeep(r), SHOPIFY_FIELDS)), key); st.data.shopifyAcct = a.shopify || null; st.data.ga4 = a.ga4 || null;
  }
  if (id === 'meta_ads') {
    if (!a.meta && !a.metaAds) { st.sources[id] = { state: 'none' }; return { ok: false }; }
    st.data.meta = a.meta || null; st.data.metaAds = a.metaAds || null; st.data.outcomeMeta = a.outcomeEvents?.meta || null;
  }
  if (id === 'google_ads') {
    if (!a.gads && !a.gadsDeep) { st.sources[id] = { state: 'none' }; return { ok: false }; }
    st.data.gads = scrubDeep(a.gads || null); st.data.gadsDeep = scrubDeep(a.gadsDeep || null); st.data.outcomeGoogle = a.outcomeEvents?.google || null;
  }
  if (id === 'courier') {
    const ship = [], labels = recipeLabels();
    for (const v of fx.vendors || []) ship.push({ vendor: scrubDeep(v.vendor), label: labels[v.vendor] || 'another shipping tool', jobs: v.jobs, rows: await scrambleRows((v.rows || []).map(r => pickFields(scrubDeep(r), PARCEL_FIELDS)), key) });
    if (!ship.some(v => v.rows.length)) { st.sources.courier = { state: 'none' }; return { ok: false }; }
    st.data.vendors = ship;
  }
  st.sources[id] = { state: 'read' };
  return { ok: true };
}

// the store name is echoed in the status: control characters out, 60 characters, nothing that looks like an email or phone number
export const safeName = v => { if (!v) return null; const t = String(v).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); return !t || findPersonal(String(v)) || findPersonal(t) ? null : t; };
export function setStore(st, fx) {
  if (fx) st.store = { example: !!fx.example, identity: fx.identity, name: safeName(fx.store.name), currency: fx.store.currency || 'INR', window: fx.store.window || fx.accounts?.window || null };
  else if (!st.store) st.store = { name: null, currency: 'INR', window: null };
}

// A live read that arrived through the local connection (already cut down to allowed fields inside Chrome). Order numbers are scrambled like any other read.
export async function applyLive(st, id, b, env, opt = {}) {
  if (opt.keep && (!b || b.failed) && st.sources[id]?.state === 'read') return false;      // L86: a failed or refused re-read never wipes an earlier read
  // L86: the new rows are made first (the only await); the old rows are replaced after it with no await in between, so a reader never sees the source empty
  const scrambled = (b && !b.failed && id === 'shopify') ? await scrambleRows(b.rows.map(r => pickFields(r, SHOPIFY_FIELDS)), auditKey(env || {})) : null;
  // F2 (T-21): everything derived from the new rows is made before anything held is touched, so a read that fails half-way leaves the old read exactly as it was.
  let acct = null;
  if (b && !b.failed && id === 'shopify') {
    const rest = b.rows.map(r => ({ id: r.alt_id || r.order_id, created_at: r.created + 'T06:30:00Z', test: r.test, cancelled_at: r.cancelled ? r.created + 'T06:30:00Z' : null,
      payment_gateway_names: [r.payment === 'cod' ? 'Cash on Delivery (COD)' : r.payment === 'unknown' ? 'Not checked' : 'Online'], financial_status: r.financial, total_price: String(r.total), current_total_price: String(Math.max(0, r.total - r.refunded)) }));
    acct = summarizeShopify(rest, { source: 'Shopify admin', paymentUnknown: b.rows.some(r => r.payment === 'unknown') });
  }
  clearSource(st, id);
  if (!b || b.failed) { st.sources[id] = { state: 'none', reason: b?.failed || 'other' }; return false; }
  if (id === 'shopify') {
    st.data.shopifyRows = scrambled; // the account summary the checks read (counts, COD, cancelled) is made from the same rows; the page gives no visit sources, so journeyKnown is 0 and no source check can fire
    st.data.shopifyAcct = acct; st.data.ga4 = st.extra?.ga4 ?? null;
    // a file given before this store was read, or for another store, is not joined to this store's orders (F2): sources are tied to the store they were given for
    for (const f of ['courier', 'meta_ads']) {
      const x = st.sources[f];
      if (x && (f === 'courier' ? x.state === 'read' || x.state === 'none' : x.file) && (x.forStore ?? null) !== b.store) { clearSource(st, f); delete st.sources[f]; }
    }
    st.liveStore = b.store;
    // the handle is printed only in a fixed safe shape (letters, digits, hyphens, 32 at most); anything else is left out
    st.store = { ...(st.store || {}), name: /^[a-z0-9][a-z0-9-]{0,31}$/.test(b.store) ? b.store : 'your store', window: b.window };
  }
  st.sources[id] = { state: 'read', live: true };
  return true;
}

export function courierCounts(st) {
  const ship = (st.data.vendors || []).filter(v => (v.jobs || []).includes('shipping'));
  return ship.map(v => {
    let matched = null;
    if (st.data.shopifyRows?.length) matched = [...joinOrders(st.data.shopifyRows, [v]).orders.values()].reduce((t, o) => t + o.tools.length, 0);
    return { label: v.label, parcels: v.rows.length, matched };
  });
}
