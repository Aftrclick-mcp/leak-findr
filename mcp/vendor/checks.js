// Check registry + confirm gate.
// Every check is plain code over stored order rows. A finding counts as verified only when the gate re-runs the check
// on the stored data and gets the same numbers. Numbers from anywhere else (a person, an AI draft, the screen) never
// count as verified. A check without the data it needs says "cant_see", never "clean" (rule C9).
import { joinOrders, overlapMap } from './overlap.js';

export function canonStatus(s) {
  const t = String(s || '').toLowerCase();
  if (/\brto\b|return(ed)? to origin|rto[ _-]/.test(t)) return 'rto';
  if (/undeliver|ndr|failed delivery|delivery attempt/.test(t)) return 'ndr';
  if (/deliver/.test(t)) return 'delivered';
  if (/cancel/.test(t)) return 'cancelled';
  if (/transit|shipped|picked|out for|dispatch|manifest/.test(t)) return 'in_transit';
  if (/new|pending|ready|awb/.test(t)) return 'new';
  return 'other';
}

const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const money = v => Math.round(v);
const shippingRows = ctx => ctx.vendorRows.filter(v => v.jobs.includes('shipping'));
const cantSee = why => ({ status: 'cant_see', numbers: {}, detail: why });

export const CHECKS = [
  {
    id: 'rto_still_counted_as_sales',
    problems: ['bank-never-matches', 'roas-fine-no-money', 'cod-cancellation-rising'],
    title: 'Parcels that came back are still counted as sales in Shopify',
    run(ctx) {
      const ship = shippingRows(ctx);
      if (!ctx.shopify.length) return cantSee('Shopify orders not connected');
      if (!ship.length) return cantSee('No shipping tool was read');
      const { orders } = joinOrders(ctx.shopify, ship);
      let n = 0, value = 0, rto = 0;
      for (const { order, tools } of orders.values()) {
        if (!tools.some(t => canonStatus(t.row.status) === 'rto')) continue;
        rto++;
        if (!order.cancelled && !(order.refunded > 0) && !order.test) { n++; value += order.total; }
      }
      const numbers = { rtoOrders: rto, stillCounted: n, stillCountedValue: money(value) };
      return n > 0 ? { status: 'leak', numbers, detail: `${n} of ${rto} returned parcels are still open, paid-looking orders in Shopify` } : { status: 'clean', numbers };
    }
  },
  {
    id: 'courier_rto_gap',
    problems: ['one-courier-returns-more', 'cod-cancellation-rising'],
    title: 'One courier returns far more parcels than the others',
    run(ctx) {
      const ship = shippingRows(ctx).flatMap(v => v.rows);
      if (!ship.length) return cantSee('No shipping tool was read');
      if (!ship.some(r => r.courier)) return cantSee('The shipping read has no courier names');
      const by = {};
      for (const r of ship) {
        const s = canonStatus(r.status); if (s !== 'rto' && s !== 'delivered') continue;
        const c = r.courier || 'unknown'; (by[c] ||= { delivered: 0, rto: 0 })[s]++;
      }
      const couriers = Object.entries(by).map(([name, x]) => ({ name, done: x.delivered + x.rto, rto: x.rto, rate: pct(x.rto, x.delivered + x.rto) }))
        .filter(c => c.done >= 20).sort((a, b) => b.rate - a.rate);
      if (couriers.length < 2) return cantSee('Fewer than two couriers with 20+ finished parcels');
      const worst = couriers[0], best = couriers[couriers.length - 1];
      const numbers = { couriers, worst: worst.name, worstRate: worst.rate, best: best.name, bestRate: best.rate };
      return worst.rate >= best.rate * 1.5 && worst.rate - best.rate >= 5 ? { status: 'leak', numbers, detail: `${worst.name} returns ${worst.rate}% vs ${best.name} ${best.rate}%` } : { status: 'clean', numbers };
    }
  },
  {
    id: 'orders_missing_from_shipping',
    problems: ['bank-never-matches'],
    title: 'Orders that never show up in the shipping tool',
    run(ctx) {
      const ship = shippingRows(ctx);
      if (!ctx.shopify.length) return cantSee('Shopify orders not connected');
      if (!ship.length) return cantSee('No shipping tool was read');
      const last = ctx.shopify.map(o => o.created).filter(Boolean).sort().pop();
      if (!last) return cantSee('Shopify orders have no dates');
      const cutoff = new Date(Date.parse(last) - 7 * 86400e3).toISOString().slice(0, 10);
      const { orders } = joinOrders(ctx.shopify, ship);
      const due = [...orders.values()].filter(({ order }) => !order.cancelled && !order.test && order.created && order.created <= cutoff);
      const missing = due.filter(o => !o.tools.length);
      const numbers = { dueOrders: due.length, missing: missing.length, missingShare: pct(missing.length, due.length), toolsRead: ship.map(v => v.vendor) };
      return missing.length >= 10 && numbers.missingShare >= 5 ? { status: 'leak', numbers, detail: `${missing.length} orders older than a week are not in ${numbers.toolsRead.join(', ')}` } : { status: 'clean', numbers };
    }
  },
  {
    id: 'two_tools_one_job',
    problems: ['same-message-twice', 'paying-for-unused-tools', 'add-remove-switch-vendor'],
    title: 'Two tools doing the same job on the same orders',
    run(ctx) {
      if (!ctx.shopify.length) return cantSee('Shopify orders not connected');
      if (ctx.vendorRows.length < 2) return cantSee('Fewer than two tools were read');
      const m = overlapMap(ctx.shopify, ctx.vendorRows);
      const big = m.overlaps.filter(o => o.orders >= 5);
      const numbers = { overlaps: big, ordersTouched: m.touched };
      return big.length ? { status: 'leak', numbers, detail: big.map(o => `${o.tools.join(' and ')} both do ${o.job}${o.action ? ' (' + o.action + ')' : ''} on ${o.orders} orders`).join('; ') } : { status: 'clean', numbers };
    }
  }
];

export function runChecks(ctx, ids) {
  return CHECKS.filter(c => !ids || ids.includes(c.id)).map(c => {
    let r;
    try { r = c.run(ctx); } catch (e) { r = { status: 'cant_see', numbers: {}, detail: 'check failed: ' + e.message }; }
    return { check: c.id, title: c.title, problems: c.problems, ...r };
  });
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Confirm gate: a claim is verified only if re-running the check on stored data gives the same status and numbers.
export function confirm(claim, ctx) {
  const c = CHECKS.find(x => x.id === claim.check);
  if (!c) return { verified: false, reason: 'unknown check' };
  const fresh = runChecks(ctx, [c.id])[0];
  if (fresh.status !== 'leak') return { verified: false, reason: `re-run says ${fresh.status}`, fresh };
  if (!same(fresh.numbers, claim.numbers)) return { verified: false, reason: 'numbers do not match a re-run', fresh };
  return { verified: true, fresh };
}
