// Run 3 item 3: ONE rule for how many orders there are, used by the Shopify read reply, the "What we saw" line, the finding cards and the checks.
// An order is counted unless it is a test order, was cancelled, or was fully refunded (the sale did not stand). This is the rule the approved first audit used (226 rows, 3 fully refunded at 0 = 223) and the cards already used;
// the read reply and the report page used to leave out cancelled orders only, which is how 223, 221 and 220 appeared together. Now every place uses this rule and says what was left out, once.
// Rows come in two shapes: the read rows (cancelled, test, financial) and the kept rows (cancelled, test, payment_status).
const refunded = r => r.financial === 'refunded' || r.payment_status === 'Refunded';
export const isCounted = r => !!r && !r.cancelled && !r.test && !refunded(r);
export const countedOrders = rows => (rows || []).filter(isCounted);
export function orderCounts(rows) {
  const all = rows || [];
  return { counted: all.filter(isCounted).length, cancelled: all.filter(r => r.cancelled && !r.test).length, test: all.filter(r => r.test).length, refunded: all.filter(r => !r.cancelled && !r.test && refunded(r)).length, read: all.length };
}
const join = a => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a.at(-1) : a[0] || '');
// "2 cancelled and 3 fully refunded left out"; empty when nothing was left out.
export function leftOutList(rows) {
  const c = orderCounts(rows), out = [];
  if (c.cancelled) out.push(`${c.cancelled} cancelled`);
  if (c.test) out.push(`${c.test} test`);
  if (c.refunded) out.push(`${c.refunded} fully refunded`);
  return out.length ? `${join(out)} left out` : '';
}
export const leftOutText = rows => { const l = leftOutList(rows); return l ? ` (${l})` : ''; };
