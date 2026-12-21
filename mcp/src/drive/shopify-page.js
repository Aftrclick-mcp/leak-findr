// The on-screen Shopify read (addendum 2, section 3.1): one page of the Orders list at a time, in a closed shape.
// There is no field that can hold a name, address, email, phone, note or tag, and a refusal never repeats a key or a value the AI sent.
import fs from 'node:fs';
import { storeHandle, windowFits } from './shopify-file.js';
import { loadSource } from './engine/loader.js';
import { check } from './engine/types.js';
import { mapRow } from './engine/rows.js';

// Shopify's badge names live in a data file, so a wrong name is one edit and no code change (Spec Critic F2b).
const FILE_STATUSES = JSON.parse(fs.readFileSync(new URL('./data/shopify-statuses.json', import.meta.url), 'utf8'));
// Builder B's Shopify data file (data/sources/shopify.json) may carry the two status enums and optional extra row fields (addendum 4, section 4). A file that fails to load changes nothing here.
const LOADED = loadSource('sources/shopify.json'), DEF = LOADED.ok ? LOADED.def : null;
export const STATUSES = { payment: DEF?.enums?.payment_status || FILE_STATUSES.payment, fulfilment: DEF?.enums?.fulfilment_status || FILE_STATUSES.fulfilment };
const CORE = new Set(['order', 'date', 'total', 'payment_status', 'fulfilment_status', 'payment_method']);
export const EXTRA_FIELDS = Object.fromEntries(Object.entries(DEF?.pages?.orders?.fields || {}).filter(([n]) => !CORE.has(n)));      // optional extras: cancelled, rto_tag, carrier, fulfill_by
export const EXTRA_ENUMS = DEF?.enums || {};
export const MAX_ORDERS = 1000, MAX_PAGE = 250;

const TOP = new Set(['store', 'from', 'to', 'page', 'shown', 'of', 'rows', 'last']);
const ROW_REQUIRED = ['order', 'date', 'total', 'payment_status', 'fulfilment_status'];
const ROW_ALLOWED = new Set([...ROW_REQUIRED, 'payment_method', ...Object.keys(EXTRA_FIELDS)]);
const ORDER = /^#\d{1,7}$/, TOTAL = /^\d{1,9}(\.\d{1,2})?$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
const METHODS = new Set(['cash_on_delivery', 'other']);
const STORE_TEXT = /^[A-Za-z0-9:/._-]{1,300}$/;       // the store's own address shape: no spaces, no free text
const isInt = v => Number.isInteger(v);
const realDay = d => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
const slug = v => String(v).toLowerCase().replace(/\s+/g, '_');

// Top-level keys a failing call may be told about: the page tool's own keys plus the engine keys merged into its schema. Closed set: an undeclared key is never named, and no value is ever repeated (T-41, live-4 F3).
const DECLARED_ELSEWHERE = ['page_id', 'account', 'figures', 'account_ok'];
export function badTopKeys(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return [];
  return DECLARED_ELSEWHERE.filter(k => Object.prototype.hasOwnProperty.call(a, k));
}

// The schema says a total is a money number (data/sources/shopify.json); the tool used to take only a string. A finite number with at most 2 decimals is turned into its string before the shape check.
export function normaliseTotals(a) {
  if (!a || typeof a !== 'object' || !Array.isArray(a.rows)) return a;
  if (!a.rows.some(r => r && typeof r === 'object' && typeof r.total === 'number')) return a;
  return { ...a, rows: a.rows.map(r => (r && typeof r === 'object' && typeof r.total === 'number' && Number.isFinite(r.total) && r.total >= 0 && Math.abs(r.total * 100 - Math.round(r.total * 100)) < 1e-6 ? { ...r, total: String(Math.round(r.total * 100) / 100) } : r)) };
}

// Names for a refused page: the call's own keys, and "row N: field" for the first rows that fail. A closed set of names only: an unknown key is called "an unknown field", and no value is ever repeated.
export function badFieldNames(a, today) {
  const out = [];
  if (!a || typeof a !== 'object' || Array.isArray(a)) return ['the call itself'];
  for (const k of Object.keys(a)) if (!TOP.has(k)) out.push(DECLARED_ELSEWHERE.includes(k) ? k : 'an unknown field');
  const top = { store: v => typeof v === 'string' && STORE_TEXT.test(v) && !!storeHandle(v), from: v => typeof v === 'string' && DAY.test(v) && realDay(v), to: v => typeof v === 'string' && DAY.test(v) && realDay(v), page: v => isInt(v) && v >= 1 && v <= 1000, shown: v => isInt(v) && v >= 1 && v <= MAX_PAGE };
  for (const [k, f] of Object.entries(top)) if (!f(a[k])) out.push(k);
  if (typeof a.from === 'string' && typeof a.to === 'string' && a.from > a.to) out.push('from (after to)');
  else if (!out.includes('from') && !out.includes('to') && DAY.test(a.from) && DAY.test(a.to) && !windowFits(today, a.from, a.to)) out.push('from and to (outside the allowed dates)');
  if (a.of !== undefined && (!isInt(a.of) || a.of < 1 || a.of > 1e6)) out.push('of');
  if (a.last !== undefined && typeof a.last !== 'boolean') out.push('last');
  if (!Array.isArray(a.rows) || a.rows.length < 1 || a.rows.length > MAX_PAGE) { out.push('rows'); return out; }
  const fieldOk = { order: r => ORDER.test(r.order), date: r => DAY.test(r.date) && realDay(r.date) && r.date >= a.from && r.date <= a.to, total: r => TOTAL.test(r.total), payment_status: r => STATUSES.payment.includes(r.payment_status), fulfilment_status: r => STATUSES.fulfilment.includes(r.fulfilment_status) };
  for (let i = 0; i < a.rows.length && out.length < 12; i++) {
    const r = a.rows[i];
    if (!r || typeof r !== 'object' || Array.isArray(r)) { out.push(`row ${i + 1}`); continue; }
    for (const k of Object.keys(r)) if (!ROW_ALLOWED.has(k)) out.push(`row ${i + 1}: an unknown field`);
    for (const k of ROW_REQUIRED) { if (typeof r[k] !== 'string') out.push(`row ${i + 1}: ${k}`); else if (!fieldOk[k](r)) out.push(`row ${i + 1}: ${k}`); }
    for (const [n, f] of Object.entries(EXTRA_FIELDS)) if (n in r && !check(f.type, r[n], { members: f.enum ? EXTRA_ENUMS[f.enum] : null }).ok) out.push(`row ${i + 1}: ${n}`);
    if ('payment_method' in r && (typeof r.payment_method !== 'string' || !METHODS.has(r.payment_method))) out.push(`row ${i + 1}: payment_method`);
  }
  return [...new Set(out)].slice(0, 12);
}

// Shape of the whole call. Returns null when the shape is fine, else 'field'.
export function shapeProblem(a, today) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return 'field';
  for (const k of Object.keys(a)) if (!TOP.has(k)) return 'field';
  if (typeof a.store !== 'string' || !STORE_TEXT.test(a.store) || !storeHandle(a.store)) return 'field';
  if (typeof a.from !== 'string' || typeof a.to !== 'string' || !DAY.test(a.from) || !DAY.test(a.to) || !realDay(a.from) || !realDay(a.to) || a.from > a.to) return 'field';
  if (!windowFits(today, a.from, a.to)) return 'field';
  if (!isInt(a.page) || a.page < 1 || a.page > 1000) return 'field';
  if (!isInt(a.shown) || a.shown < 1 || a.shown > MAX_PAGE) return 'field';
  if (a.of !== undefined && (!isInt(a.of) || a.of < 1 || a.of > 1e6)) return 'field';
  if (a.last !== undefined && typeof a.last !== 'boolean') return 'field';
  if (!Array.isArray(a.rows) || a.rows.length < 1 || a.rows.length > MAX_PAGE) return 'field';
  let withMethod = 0;
  for (const r of a.rows) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return 'field';
    for (const k of Object.keys(r)) if (!ROW_ALLOWED.has(k)) return 'field';
    for (const k of ROW_REQUIRED) if (typeof r[k] !== 'string') return 'field';
    if (!ORDER.test(r.order) || !DAY.test(r.date) || !realDay(r.date) || r.date < a.from || r.date > a.to || !TOTAL.test(r.total)) return 'field';
    if (!STATUSES.payment.includes(r.payment_status) || !STATUSES.fulfilment.includes(r.fulfilment_status)) return 'field';
    for (const [n, f] of Object.entries(EXTRA_FIELDS)) if (n in r && !check(f.type, r[n], { members: f.enum ? EXTRA_ENUMS[f.enum] : null }).ok) return 'field';
    if ('payment_method' in r) { if (typeof r.payment_method !== 'string' || !METHODS.has(r.payment_method)) return 'field'; withMethod++; }
  }
  if (withMethod && withMethod !== a.rows.length) return 'method';      // present on some rows of one page and not others
  return null;
}

// A row in the shape the checks already read (the file route's shape): the mapper now lives in engine/rows.js (addendum 4, section 9).
export { mapRow as toRow };
