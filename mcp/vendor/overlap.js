// Overlap map: for every Shopify order, which tools touched it and for which job. Two tools doing one job on one
// order (two senders of the same message, two RTO scorers) is the overlap we report. Built from order rows only.

export function joinOrders(shopify, vendorRows) {
  const byId = new Map();
  for (const o of shopify) { byId.set(o.order_id, o.order_id); if (o.alt_id) byId.set(o.alt_id, o.order_id); }
  const orders = new Map(shopify.map(o => [o.order_id, { order: o, tools: [] }]));
  const unmatched = {};
  for (const { vendor, jobs, rows } of vendorRows) {
    let miss = 0;
    for (const r of rows) {
      const id = byId.get(r.order_id);
      if (!id) { miss++; continue; }
      orders.get(id).tools.push({ vendor, jobs, action: r.action ?? null, row: r });
    }
    unmatched[vendor] = miss;
  }
  return { orders, unmatched };
}

export function overlapMap(shopify, vendorRows) {
  const { orders, unmatched } = joinOrders(shopify, vendorRows);
  const pairs = new Map(); // "job|action" → Map(vendorSetKey → order count)
  for (const { tools } of orders.values()) {
    const byJob = new Map();
    for (const t of tools) for (const j of t.jobs) {
      const k = j + '|' + (t.action || '');
      (byJob.get(k) || byJob.set(k, new Set()).get(k)).add(t.vendor);
    }
    for (const [k, set] of byJob) if (set.size > 1) {
      const vk = [...set].sort().join(' + ');
      const m = pairs.get(k) || pairs.set(k, new Map()).get(k);
      m.set(vk, (m.get(vk) || 0) + 1);
    }
  }
  const overlaps = [];
  for (const [k, m] of pairs) for (const [tools, count] of m) {
    const [job, action] = k.split('|');
    overlaps.push({ job, action: action || null, tools: tools.split(' + '), orders: count });
  }
  overlaps.sort((a, b) => b.orders - a.orders);
  const touched = [...orders.values()].filter(o => o.tools.length).length;
  return { orders: orders.size, touched, unmatched, overlaps };
}
