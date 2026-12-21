// The Shopify orders export (CSV): is it one, what is in it, and does it fit the store and the 60-day window (D2).
// Only the fields the checks use are kept (the same allowlist as the live read). Names, emails, phone numbers and addresses in the file are never read into a row.
import { parseCsv } from '../../vendor/lib/csv.js';
import { addDays, daysBetween } from '../money.js';

import { isOrdersFile, parseOrdersFile } from './sources/shopify.js';

// The headings, labels and maps now live in data/sources/shopify.json and are read by sources/shopify.js (addendum 4, Builder B). Both heading styles are accepted.
export const isShopifyOrders = text => isOrdersFile(text);

const realDay = d => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
const status = v => String(v ?? '').trim().toLowerCase().replace(/\s+/g, '_');

// Rows in the live read's shape (see sources/shopify.js). A line-item row (same order number, nothing else) is not a second order.
export const parseOrders = text => parseOrdersFile(text);

// The store handle from what the AI saw in the admin address: admin.shopify.com/store/{handle}, {handle}.myshopify.com, or the handle alone.
// The address is parsed, and the host must match exactly (F-lookalikes): no other host, no user-info, no port, no other scheme, no trailing dot.
const HANDLE = /^[a-z0-9][a-z0-9-]{0,31}$/;
export function storeHandle(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || s.length > 300 || /[\s\u0000-\u001f\u007f\\]/.test(s)) return null;
  if (HANDLE.test(s)) return s;
  let u; try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : 'https://' + s); } catch { return null; }
  if (/^[a-z][a-z0-9+.-]*:/.test(s) && !/^https?:\/\//.test(s)) return null;      // javascript:, data:, host:port and the like
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.port) return null;
  if (u.hostname === 'admin.shopify.com') { const m = u.pathname.match(/^\/store\/([a-z0-9][a-z0-9-]{0,31})(?:\/|$)/); return m ? m[1] : null; }
  const h = u.hostname.match(/^([a-z0-9][a-z0-9-]{0,31})\.myshopify\.com$/);
  return h ? h[1] : null;
}

// The 60 days: today and the 59 before it. The AI says which dates it set in the admin; they must be these (a day either side for time zones).
export const WINDOW_DAYS = 60;
export function expectedWindow(todayIso) { return { from: addDays(todayIso, -(WINDOW_DAYS - 1)), to: todayIso }; }
export function windowFits(todayIso, from, to) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) return false;
  const e = expectedWindow(todayIso);
  return Math.abs(daysBetween(e.from, from)) <= 1 && Math.abs(daysBetween(e.to, to)) <= 1;      // each edge may be a day off (time zones)
}
// The earliest order date in the file, or null. Used to ask once whether a file that starts late is the full window.
export const GAP_DAYS = 7;
export function earliest(rows) { let m = null; for (const r of rows) if (m === null || r.created < m) m = r.created; return m; }
export const startsLate = (rows, from) => { const m = earliest(rows); return m !== null && daysBetween(from, m) > GAP_DAYS; };
// Every order date must lie inside the window the file was asked for (a day of slack at the end).
export const inWindow = (rows, from, to) => rows.every(r => r.created >= from && r.created <= addDays(to, 1));

// A copy that holds only the columns Leak Findr uses, so the copy in the drop folder carries no customer name, email, phone or address.
export function reducedCopy(rows) {
  const head = ['order_id', 'created', 'test', 'cancelled', 'financial', 'fulfillment', 'payment', 'total', 'refunded'];
  return [head.join(','), ...rows.map(r => head.map(h => JSON.stringify(r[h] ?? '')).join(','))].join('\n') + '\n';
}
