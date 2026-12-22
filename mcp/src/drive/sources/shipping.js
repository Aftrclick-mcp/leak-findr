// The shipping partner export reader (addendum 4, section 4.1; Builder B). Finds the partner from the file's own headings (partners/<id>.json, hash-checked), maps the columns, and returns counts and amounts only.
// Phone, name, address, email and pincode columns are never read: only headings named in the partner file's `columns` are looked at, and a row holds no text at all. Rows read must equal the file's own data rows or `shipments` is not returned
// (the source then cannot pass). A heading that is missing leaves the figures that need it out ("Not checked", H8); the rest are read. Every figure here is parsed by code (label `file`).
import fs from 'node:fs';
import { parseCsv } from '../../../vendor/lib/csv.js';
import { readPartnerFile } from '../engine/loader.js';

export const extensions = /\.csv$/i;
const key = h => String(h).toLowerCase().replace(/[^a-z0-9]/g, '');
const words = t => ' ' + String(t ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
const hasWords = (text, p) => { const q = words(p).trim(); return q.length > 0 && words(text).includes(' ' + q + ' '); };
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) && n >= 0 ? n : 0; };
const blankCell = v => /^(n\/?a|-+|nan|null|none)?$/i.test(String(v ?? '').trim());      // an empty cell comes as N/A, -, nan
const money = v => Math.round(v * 100) / 100;
const MS = 86400e3;
export function toDay(v) {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s), y, mo, d;
  if (m) [, y, mo, d] = m; else if ((m = /^(\d{2})[-/](\d{2})[-/](\d{4})/.exec(s))) [, d, mo, y] = m;
  else if ((m = /^(\d{1,2}) ([A-Za-z]{3})[A-Za-z]* (\d{4})(?:\D|$)/.exec(s))) {       // "6 Dec 2026" and "6 Dec 2026, 11:18 PM" (the Shiprocket screen's own style)
    const n = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase());
    if (n < 0) return null;
    y = m[3]; mo = String(n + 1).padStart(2, '0'); d = m[1].padStart(2, '0');
  } else return null;
  const iso = `${y}-${mo}-${d}`, t = Date.parse(iso + 'T00:00:00Z');
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === iso ? iso : null;
}
const COURIERS = ['Delhivery', 'Blue Dart', 'Xpressbees', 'Ecom Express', 'DTDC', 'Shadowfax', 'Ekart', 'Amazon Shipping', 'India Post', 'Shiprocket'];
export const courierLabel = t => COURIERS.find(c => hasWords(t, c) || hasWords(String(t).replace(/\s+/g, ''), c.replace(/\s+/g, ''))) || 'Other';

export function partnerIds() {
  try { return fs.readdirSync(new URL('../partners/', import.meta.url)).filter(f => /^[a-z0-9_]{1,40}\.json$/.test(f)).map(f => f.slice(0, -5)).sort(); } catch { return []; }
}
function mapHeadings(headers, columns) {
  const by = new Map(headers.map(h => [key(h), h])), found = {};
  for (const [field, list] of Object.entries(columns)) { const k = list.map(key).find(x => by.has(x)); if (k) found[field] = by.get(k); }
  return found;
}
// The partner whose headings fit best (a partner needs its `all` fields and one of `any` or a marker heading). Unknown partner: null.
export function findPartner(headers) {
  let best = null;
  const raw = new Set(headers.map(key));
  for (const id of partnerIds()) {
    let p; try { p = readPartnerFile(id); } catch { continue; }
    const f = mapHeadings(headers, p.columns), d = p.detect;
    if (!d.all.every(n => f[n]) || !(d.any.some(n => f[n]) || d.marker_headings.some(h => raw.has(key(h))))) continue;
    const score = Object.keys(f).length;
    if (!best || score > best.score) best = { id, p, f, score };
  }
  return best;
}
const statusOf = (text, p) => { for (const s of p.status_order) if ((p.status_map[s] || []).some(w => hasWords(text, w))) return s; return 'other'; };
const payOf = (text, p) => (p.payment_map.cod.some(w => hasWords(text, w)) ? 'cod' : p.payment_map.prepaid.some(w => hasWords(text, w)) ? 'prepaid' : 'unknown');

// `lists.courier_summary` is returned only when the data file declares that page (the engine refuses an undeclared list whole); with no def (unit tests) it is returned.
export function classify(text, { def } = {}) {
  let t; try { t = parseCsv(text); } catch { return { fail: 'broken' }; }
  if (!t.headers.length) return { fail: 'wrong' };
  const hit = findPartner(t.headers);
  if (!hit) return { fail: 'wrong' };
  if (!t.rows.length) return { fail: 'empty' };
  const { p, f } = hit;
  const has = n => !!f[n];
  const acc = { n: 0, bad: 0, repeated: 0, notCancelled: 0, cod: 0, prepaid: 0, delCod: 0, delPre: 0, rtoCod: 0, rtoPre: 0, ndr: 0, codAmt: 0, remitted: 0, wd: 0, wdAmt: 0 };
  const byCourier = new Map(); let lo = null, hi = null;
  const seenShipment = new Set();
  const awbOf = r => (has('awb') ? String(r[f.awb] ?? '').replace(/^['"\s]+|['"\s]+$/g, '') : '');
  // which orders have a filled AWB anywhere in the file (so a blank-AWB twin of such an order is not a shipment of its own)
  const awbsByOrder = new Map();
  for (const r of t.rows) { if (blankCell(r[f.awb])) continue; const a = awbOf(r), o = String(r[f.order_id] ?? '').trim().toLowerCase(); if (a && o) { if (!awbsByOrder.has(o)) awbsByOrder.set(o, new Set()); awbsByOrder.get(o).add(a.toLowerCase()); } }
  const amountPerOrder = has('amount') && key(f.amount) !== 'productprice';          // "Product Price" is a per-line price: summed over the first line only it would be too low, so it is not read as the order amount
  for (const r of t.rows) {
    // an empty cell is empty everywhere (N/A, -, nan), so an unshipped row is never an "Other" courier
    for (const h of Object.values(f)) if (blankCell(r[h])) r[h] = '';
    // rt1 HO-SP: a line is a shipment only with an order reference and a status that maps (or a dated RTO or delivery); anything else is not a row of the file and is left out, never counted
    const dated = (has('rto_initiated') && toDay(r[f.rto_initiated]) !== null) || (has('rto_delivered') && toDay(r[f.rto_delivered]) !== null) || (has('delivered') && toDay(r[f.delivered]) !== null);
    if (!String(r[f.order_id] ?? '').trim() || (statusOf(r[f.status], p) === 'other' && !dated)) { acc.bad++; continue; }
    // the real export has one row per product line: a shipment is counted once (by order id, and by AWB too where the file has one); a repeated row adds nothing, its amount included.
    // Checked after the row is known to be a shipment, so a line that is not one never hides a later real line. A line with no AWB next to a line of the same order that has one is the same shipment.
    const oid = String(r[f.order_id]).trim().toLowerCase(), awb = awbOf(r).toLowerCase();
    if ((!awb && awbsByOrder.get(oid)?.size) || seenShipment.has(oid + '|' + awb)) { acc.repeated++; continue; }
    seenShipment.add(oid + '|' + awb);
    acc.n++;
    let s = statusOf(r[f.status], p);
    const rtoDated = has('rto_initiated') && toDay(r[f.rto_initiated]) !== null;
    const rtoDone = has('rto_delivered') && toDay(r[f.rto_delivered]) !== null;
    if (rtoDated || rtoDone) s = 'rto';
    else if (has('delivered') && toDay(r[f.delivered]) !== null && s !== 'cancelled') s = 'delivered';
    const pay = has('payment_type') ? payOf(r[f.payment_type], p) : 'unknown';
    if (s !== 'cancelled') acc.notCancelled++;
    if (pay === 'cod') acc.cod++; else if (pay === 'prepaid') acc.prepaid++;
    if (s === 'delivered') { if (pay === 'cod') { acc.delCod++; if (amountPerOrder) acc.codAmt += num(r[f.amount]); } else if (pay === 'prepaid') acc.delPre++; }
    if (s === 'rto') { if (pay === 'cod') acc.rtoCod++; else if (pay === 'prepaid') acc.rtoPre++; }
    if (s === 'ndr' || (s !== 'delivered' && s !== 'rto' && s !== 'cancelled' && has('ndr') && p.ndr_open.some(w => hasWords(r[f.ndr], w)))) acc.ndr++;
    if (has('cod_remittance')) acc.remitted += num(r[f.cod_remittance]);
    if (has('weight_discrepancy')) { const w = num(r[f.weight_discrepancy]); if (w > 0) { acc.wd++; acc.wdAmt += w; } }
    const created = has('created') ? toDay(r[f.created]) : null;
    if (created) { if (!lo || created < lo) lo = created; if (!hi || created > hi) hi = created; }
    if (has('courier_name') && s !== 'self_fulfilled' && !blankCell(r[f.courier_name])) {         // a parcel the seller sent themselves is not a courier's result
      const c = courierLabel(r[f.courier_name]), x = byCourier.get(c) || { courier: c, parcels: 0, delivered: 0, rto: 0, days_total: 0, days_parcels: 0 };
      x.parcels++; if (s === 'delivered') { x.delivered++; const dd = has('delivered') ? toDay(r[f.delivered]) : null; if (dd && created) { x.days_total += Math.max(0, Math.round((Date.parse(dd) - Date.parse(created)) / MS)); x.days_parcels++; } }      // days_parcels: the delivered parcels the days were counted for (those with both dates)
      if (s === 'rto') x.rto++;
      byCourier.set(c, x);
    }
  }
  if (!acc.n) return { fail: 'empty' };
  const figures = {};
  const complete = acc.n > 0;       // lines that are not shipments are left out (HO-SP), so every line counted is a shipment
  if (complete) figures.shipments = acc.n;
  figures.shipments_not_cancelled = acc.notCancelled;
  if (has('payment_type')) { figures.file_cod_parcels = acc.cod; figures.file_prepaid_parcels = acc.prepaid; figures.file_delivered_cod = acc.delCod; figures.file_delivered_prepaid = acc.delPre; }
  if (has('payment_type') && has('rto_initiated')) { figures.file_rto_cod = acc.rtoCod; figures.file_rto_prepaid = acc.rtoPre; }
  figures.file_ndr_open = acc.ndr;
  if (has('payment_type') && amountPerOrder && has('cod_remittance')) { figures.file_cod_delivered_amount = money(acc.codAmt); figures.file_cod_remitted_amount = money(acc.remitted); }
  if (has('weight_discrepancy')) { figures.file_weight_disputes = acc.wd; figures.file_weight_disputed_amount = money(acc.wdAmt); }
  const lists = {};
  if (has('courier_name') && (!def || def.pages?.courier_summary)) lists.courier_summary = [...byCourier.values()].sort((a, b) => b.parcels - a.parcels);
  const missing = ['payment_type', 'rto_initiated'].filter(n => p.columns[n] && !has(n));      // the two headings behind the cash-on-delivery and returns split, when this file lacks one: a check that needs it reads "A column this check needs is missing from the file"
  return { ok: true, account: null, window: lo && hi ? { from: lo, to: hi } : undefined, figures, lists, notes: { unmapped: acc.bad, missing, repeated: acc.repeated } };
}
