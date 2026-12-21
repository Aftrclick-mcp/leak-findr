// The row mapper for the Shopify screen read (addendum 4, section 9; replaces `toRow`). B supplies column maps in data/sources/shopify.json and never edits this file.
// Returns a row in the shape the checks already read (the file route's shape). Keys the old toRow set are set exactly as before; new optional keys are added only when the page sent them.
const slug = v => String(v).toLowerCase().replace(/\s+/g, '_');

export function mapRow(r, hasMethod) {
  const row = { order_id: r.order, alt_id: null, created: r.date, test: false, cancelled: r.cancelled === true,
    financial: slug(r.payment_status) === 'payment_pending' ? 'pending' : slug(r.payment_status), fulfillment: slug(r.fulfilment_status),
    payment: hasMethod ? (r.payment_method === 'cash_on_delivery' ? 'cod' : 'prepaid') : 'unknown', total: Number(r.total), refunded: 0 };
  if ('carrier' in r) row.carrier = r.carrier;
  if ('rto_tag' in r) row.rto_tag = r.rto_tag === 'yes';
  if ('fulfill_by' in r) row.fulfill_by = r.fulfill_by;
  return row;
}
export const toRow = mapRow;

// The cash-on-delivery signal of a row (spec section 5). true, false or null (not known). `partlyPaid` is the owner's answer from the host prompt (null = not confirmed).
// A "partly paid" order counts as cash on delivery only when she said so; the result is a lower bound (a "Paid" order may be COD paid later).
export function codOf(row, { partlyPaid = null, marks = null } = {}) {
  if (row.payment === 'cod') return true;
  if (row.payment === 'prepaid') return false;
  const m = marks && marks.get(row.order_id);
  if (m === 'cod') return true; if (m === 'prepaid') return false; if (m === 'partly_paid') return partlyPaid === null ? null : partlyPaid;
  if (row.financial === 'partially_paid') return partlyPaid === null ? null : partlyPaid;
  return null;
}
