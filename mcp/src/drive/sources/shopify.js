// The Shopify Orders export reader (addendum 4, sections 4 and 5; Builder B). Pure parsing: every heading, label and map comes from data/sources/shopify.json (`file` block), as plain lists with no pattern.
// It accepts the simplified headings (order_id, financial, fulfillment, payment: the reduced copy in the 20 Dec sample) and Shopify's standard Orders export headings (Name, Financial Status, ... marked A in the data file).
// Only the fields the checks use are read into a row. Names, emails, phones, addresses and notes in the file are never read. Tag text is never kept: only a yes or no for "RTO or return".
// This module has no `classify` on purpose: the Shopify file route stays the legacy one (core.js readShopify, which asks shopify-file.js to parse), because an Orders export carries no account name for the engine's account pin.
import { parseCsv } from '../../../vendor/lib/csv.js';
import { loadSource } from '../engine/loader.js';
import { countedOrders } from '../orders-rule.js';

const key = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
const words = t => ' ' + String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const hasWords = (text, phrase) => { const p = words(phrase).trim(); return p.length > 0 && words(text).includes(' ' + p + ' '); };
const status = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '_');
const realDay = d => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };

let cached;
export function fileDef() {
  if (cached === undefined) { const l = loadSource('sources/shopify.json'); cached = l.ok && l.def.file?.columns ? l.def : null; }
  return cached;
}
export const resetDef = () => { cached = undefined; };

// Which data-file field each heading of this file maps to: { field: actual heading }.
function headingMap(headers, columns) {
  const by = new Map(headers.map(h => [key(h), h]));
  const found = {};
  for (const [field, list] of Object.entries(columns)) { const k = list.map(key).find(x => by.has(x)); if (k) found[field] = by.get(k); }
  return found;
}

export function isOrdersFile(text, def = fileDef()) {
  if (!def) return false;
  const first = String(text).replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] || '';
  const heads = first.split(/[,;\t]/).map(h => h.replace(/^"|"$/g, '').trim());
  const f = headingMap(heads, def.file.columns), d = def.file.detect;
  const raw = new Set(heads.map(key));
  return d.all.every(n => f[n]) && (d.any.some(n => f[n] && n !== 'payment') || d.or_heading.some(h => raw.has(key(h))));
}

export const cancelledValue = (v, def = fileDef()) => { const t = String(v ?? '').trim(); return t !== '' && !def.file.cancelled_false.includes(t.toLowerCase()); };

// Payment text to a row's payment: 'cod', 'prepaid', 'unknown'. Text that matches nothing in the data file's payment_map is counted by the caller and never kept.
export function paymentOf(text, def = fileDef()) {
  const t = String(text ?? '').trim();
  const cod = def.file.payment_map['Cash on delivery'];
  if (cod.some(p => hasWords(t, p))) return { payment: 'cod', mapped: true };
  if (def.file.payment_map['Online payment'].some(p => hasWords(t, p))) return { payment: 'prepaid', mapped: true };
  return { payment: 'unknown', mapped: t === '' || def.file.known_unknown.includes(t.toLowerCase()) };
}
export function carrierOf(text, def = fileDef()) {
  for (const [label, list] of Object.entries(def.file.carrier_map)) if (list.some(p => hasWords(text, p))) return label;
  return 'Other';
}

// Rows in the live read's shape, plus carrier and rto_tag when the file has those columns. A line-item row (same order number, nothing else) is not a second order.
// The array carries `.unmapped`: how many orders had payment text that matched no label (counted, never kept).
export function parseOrdersFile(text, def = fileDef()) {
  if (!def) throw new Error('data file');
  const t = parseCsv(text);
  const c = headingMap(t.headers, def.file.columns);
  const rows = [], seen = new Set();
  let unmapped = 0;
  for (const r of t.rows) {
    const id = String(c.order ? r[c.order] : '').trim();
    if (!id || seen.has(id)) continue;
    const created = String(c.created ? r[c.created] : '').trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(created)) continue;          // a continuation row, or a row with no date, is not an order
    if (!realDay(created)) throw new Error('not a real date');   // a date that is not a day: the whole file is refused, never half of it
    seen.add(id);
    const pay = String(c.payment ? r[c.payment] : ''), tags = String(c.tags ? r[c.tags] : '');
    const p = c.payment ? paymentOf(pay, def) : { payment: 'unknown', mapped: true };
    if (!p.mapped) unmapped++;
    const testFlag = c.test && String(r[c.test]).trim().toLowerCase() === 'true';
    const row = { order_id: id.startsWith('#') ? id : '#' + id, alt_id: null, created,
      test: testFlag || /bogus|\(test\)|^test$/i.test(pay) || /(^|,)\s*test\s*(,|$)/i.test(tags),
      cancelled: c.cancelled ? cancelledValue(r[c.cancelled], def) : false,
      financial: status(c.financial ? r[c.financial] : '') || 'pending', fulfillment: status(c.fulfillment ? r[c.fulfillment] : '') || 'unfulfilled',
      payment: p.payment, total: num(c.total ? r[c.total] : 0), refunded: num(c.refunded ? r[c.refunded] : 0) };
    if (c.shipping_method) row.carrier = carrierOf(String(r[c.shipping_method]), def);
    if (c.tags) row.rto_tag = def.file.rto_tags.some(p2 => hasWords(tags, p2));
    rows.push(row);
  }
  rows.unmapped = unmapped;
  return rows;
}

// The three counts the payment filters are compared with (shopify.json payment_filters): COD orders, prepaid orders, partly paid orders. Test and cancelled orders are not counted.
export function paymentCounts(rows) {
  const live = countedOrders(rows);      // run 3: the one order rule (orders-rule.js), so the prepaid and COD counts agree with the order count
  return { file_cod_orders: live.filter(r => r.payment === 'cod').length, file_prepaid_orders: live.filter(r => r.payment === 'prepaid').length, file_partly_paid_orders: live.filter(r => r.financial === 'partially_paid').length };
}
