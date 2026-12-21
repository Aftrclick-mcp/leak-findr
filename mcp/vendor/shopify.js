// Shopify = the real orders. Every Meta and Google number in the report is checked against these, over the same
// India-time days. Rows come from runner/shopify.js (already cut down: no names, emails, phones or addresses).
//
// What's measured here is the store's own data, so ₹ amounts from it are allowed (orders, refunds, refused COD value,
// product cost). Nothing is estimated: when a number isn't there (e.g. cost price missing on most products), we say so.

const num = v => (v == null || v === '' ? 0 : Number(v));
const r2 = v => Math.round(v * 100) / 100;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const istDay = iso => new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10);

// Older REST rows (orders.json: payment_gateway_names, cancelled_at) still summarize the same way.
const fromRest = o => ({ id: String(o.id), createdAt: o.created_at || null, test: !!o.test, cancelled: !!o.cancelled_at, gateways: o.payment_gateway_names || [],
  financial: o.financial_status || null, total: num(o.total_price), current: num(o.current_total_price ?? o.total_price), refunded: 0, items: [], codes: [] });
const norm = o => ('payment_gateway_names' in o || 'cancelled_at' in o ? fromRest(o) : o);

export const isCod = o => (o.gateways || []).some(g => /cash on delivery|\bcod\b/i.test(g));
const META = /facebook|instagram|\bfb\b|\big\b|^fb|^ig|meta|messenger|audience.?network/i;
const GOOGLE = /google|gclid|adwords|youtube|gads/i;
// Where the order came from, by Shopify's own record of the buyer's visits (last visit first, then first visit).
export function platformOf(o) {
  const v = o.journey?.last || o.journey?.first;
  if (!v) return 'unknown';
  const said = [v.utm?.source, v.source, v.referrer].filter(Boolean).join(' ');
  if (META.test(said)) return 'meta';
  if (GOOGLE.test(said)) return 'google';
  if (!said || /^direct$/i.test(v.source || '')) return 'direct';
  return 'other';
}
const tagged = o => !!(o.journey?.last?.utm?.source || o.journey?.first?.utm?.source);

export function summarizeShopify(rows, info = {}) {
  const all = (rows || []).map(norm), test = all.filter(o => o.test), orders = all.filter(o => !o.test);
  const live = orders.filter(o => !o.cancelled), cod = orders.filter(isCod), codCancelled = cod.filter(o => o.cancelled);
  const revenue = live.reduce((t, o) => t + o.total, 0), refunded = live.reduce((t, o) => t + o.refunded, 0);

  // new vs returning, by Shopify's own count of the buyer's orders
  const idx = orders.map(o => o.orderIndex).filter(v => v != null);
  const buyers = { new: idx.filter(v => v === 1).length, returning: idx.filter(v => v > 1).length, unknown: orders.length - idx.length };

  // where orders came from
  const bySource = {};
  for (const o of live) { const k = platformOf(o), b = (bySource[k] ||= { orders: 0, revenue: 0, tagged: 0 }); b.orders++; b.revenue += o.total; if (tagged(o)) b.tagged++; }
  for (const b of Object.values(bySource)) b.revenue = r2(b.revenue);
  const journeyKnown = live.filter(o => o.journey?.last || o.journey?.first).length;
  const sourceNames = count(orders.map(o => o.sourceName || 'unknown'));

  // products: units and revenue, plus cost where Shopify has a cost price
  const prod = new Map(); let costed = 0, cost = 0, itemRevenue = 0;
  for (const o of live) for (const i of o.items || []) {
    const p = prod.get(i.productId) || prod.set(i.productId, { productId: i.productId, title: i.title, units: 0, revenue: 0, variants: new Set() }).get(i.productId);
    p.units += i.qty; p.revenue += i.total; if (i.variantId) p.variants.add(i.variantId);
    itemRevenue += i.total; if (i.unitCost != null && i.unitCost > 0) { costed += i.total; cost += i.unitCost * i.qty; }
  }
  const products = [...prod.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 30).map(p => ({ ...p, revenue: r2(p.revenue), variants: [...p.variants] }));
  const coverage = pct(costed, itemRevenue);
  // measured margin only when cost price covers most of what sold; otherwise it would be a guess
  const margin = { coverage, ...(coverage >= 80 && costed > 0 && { pct: Math.round(((costed - cost) / costed) * 100), on: r2(costed), cost: r2(cost) }) };

  const codes = new Map();
  for (const o of live) for (const c of o.codes || []) { const k = String(c).toUpperCase(), x = codes.get(k) || codes.set(k, { code: k, orders: 0, revenue: 0 }).get(k); x.orders++; x.revenue += o.total; }

  const daily = new Map();
  for (const o of live) if (o.createdAt) { const d = istDay(o.createdAt), x = daily.get(d) || daily.set(d, { date: d, orders: 0, revenue: 0 }).get(d); x.orders++; x.revenue += o.total; }

  const codRate = pct(codCancelled.length, cod.length);
  // payment method not visible (an export with no payment column, or the orders list on screen): no cash-on-delivery or prepaid number is made, never a guess
  const blind = !!info.paymentUnknown;

  return { shop: info.shop || null, currency: info.currency || orders.find(o => o.currency)?.currency || 'INR', timezone: info.timezone || null, plan: info.plan || null,
    orders: orders.length, testOrders: test.length, cancelled: orders.length - live.length, revenue: r2(revenue), refunded: r2(refunded), net: r2(revenue - refunded),
    paymentKnown: !blind,
    cod: blind ? null : cod.length, codCancelled: blind ? null : codCancelled.length, codRefusedValue: blind ? null : r2(codCancelled.reduce((t, o) => t + o.total, 0)), codRate: blind ? null : codRate, prepaid: blind ? null : orders.length - cod.length,
    buyers, journeyKnown: pct(journeyKnown, live.length), bySource, sourceNames, products, margin,
    codes: [...codes.values()].sort((a, b) => b.orders - a.orders).slice(0, 15).map(c => ({ ...c, revenue: r2(c.revenue) })),
    daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)).map(d => ({ ...d, revenue: r2(d.revenue) })) };
}
function count(list) {
  const m = list.reduce((t, k) => t.set(k, (t.get(k) || 0) + 1), new Map());
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, n]) => ({ k, n }));
}

// ---------- checks: Shopify against Meta and Google ----------
// Cautious thresholds: a leak needs a clear gap on real volume. Attribution windows differ between platforms, so
// "platform claims more than the store saw" is proven only on totals; by-source comparisons are 'partly'.
const MIN_ORDERS = 20;
export function settleShopify(out, works, acct) {
  const s = acct.shopify; if (!s?.buyers || !s.orders || s.orders < MIN_ORDERS) return; // no buyers: an old REST-only summary
  const { meta, metaAds, ga4, gadsDeep: gd } = acct, base = { window: acct.window, from: 'connected accounts' }, cur = s.currency;
  const live = s.orders - s.cancelled;

  // 1. Meta's pixel against real orders
  if (meta?.purchase) {
    const heard = Math.max(meta.purchase.browser, meta.purchase.server);
    if (heard > live * 1.15 && heard - live >= 5)
      out.push({ id: 'shopify_meta_pixel_overcounts', sev: 'high', proof: 'proven', service: 'tracking', stop: 1, facts: { ...base, metaHeard: heard, browser: meta.purchase.browser, server: meta.purchase.server, orders: live } });
    else if (heard && heard < live * 0.7)
      out.push({ id: 'shopify_meta_pixel_misses', sev: 'high', proof: 'proven', service: 'tracking', stop: 1, facts: { ...base, metaHeard: heard, orders: live, missed: live - heard } });
    else if (heard) works.push({ id: 'shopify_meta_pixel_matches', heard, orders: live });
  }

  // 2. Google Analytics: more purchases or more revenue than the store had (under-counting is google_purchase_unseen)
  if (ga4?.purchases > live * 1.15 && ga4.purchases - live >= 5)
    out.push({ id: 'shopify_ga4_overcounts', sev: 'medium', proof: 'proven', service: 'tracking', stop: 1, facts: { ...base, ga4: ga4.purchases, orders: live } });
  if (ga4?.revenue && s.revenue && (ga4.revenue > s.revenue * 1.15 || ga4.revenue < s.revenue * 0.7))
    out.push({ id: 'shopify_ga4_value_off', sev: 'medium', proof: 'proven', service: 'tracking', stop: 1, facts: { ...base, currency: cur, ga4Revenue: r2(ga4.revenue), storeRevenue: s.revenue, share: pct(ga4.revenue, s.revenue) } });

  // 3. Meta and Google together claim more sales (or more money) than the store took
  const metaClaims = num(metaAds?.purchases), metaValue = num(metaAds?.value), gClaims = num(gd?.total?.conversions), gValue = num(gd?.total?.value);
  const claims = metaClaims + gClaims, value = metaValue + gValue;
  if (claims >= 10 && claims > live)
    out.push({ id: 'shopify_platforms_claim_more', sev: claims > live * 1.3 ? 'high' : 'medium', proof: 'proven', service: 'tracking', stop: 0,
      facts: { ...base, currency: cur, metaClaims, googleClaims: r2(gClaims), claims: r2(claims), orders: live, claimedValue: r2(value), storeRevenue: s.revenue, googleRead: !!gd } });

  // 4. by source: what each platform claims vs the orders Shopify saw arrive from it (needs most orders' visits known)
  if (s.journeyKnown >= 60) {
    const seen = k => s.bySource[k]?.orders || 0;
    if (metaClaims >= 10 && metaClaims > 2 * seen('meta') + 5)
      out.push({ id: 'shopify_meta_claims_vs_source', sev: 'medium', proof: 'partly', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, claims: metaClaims, seen: seen('meta'), journeyKnown: s.journeyKnown } });
    if (gClaims >= 10 && gClaims > 2 * seen('google') + 5)
      out.push({ id: 'shopify_google_claims_vs_source', sev: 'medium', proof: 'partly', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, claims: r2(gClaims), seen: seen('google'), journeyKnown: s.journeyKnown } });
    // 5. Meta spends, yet no order carries a Meta tag: the store can't tell which ads sold
    if (num(metaAds?.spend) > 0 && live >= 30 && !(s.bySource.meta?.tagged))
      out.push({ id: 'shopify_no_meta_tags_on_orders', sev: 'high', proof: 'proven', service: 'tracking', stop: 0,
        facts: { ...base, currency: cur, metaSpend: r2(num(metaAds.spend)), orders: live, metaOrders: seen('meta'), journeyKnown: s.journeyKnown } });
  }

  // 6. the real cost of a new customer: ad spend ÷ first-time buyers (only when Shopify knows new vs returning for ~all orders)
  const spend = num(metaAds?.spend) + num(gd?.total?.cost);
  if (spend > 0 && s.buyers.new > 0 && s.buyers.unknown <= s.orders * 0.1) {
    const trueCac = r2(spend / s.buyers.new), claimedCpa = claims ? r2(spend / claims) : null;
    if (claimedCpa && trueCac >= claimedCpa * 1.5)
      out.push({ id: 'shopify_new_customer_cost', sev: 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, spend: r2(spend), newBuyers: s.buyers.new, returning: s.buyers.returning, trueCac, claimedCpa, googleRead: !!gd } });
    else works.push({ id: 'shopify_new_customer_cost_ok', trueCac, claimedCpa });
  }

  // 7. margin from Shopify's own cost prices: measured, so the report may use ₹ with it
  if (s.margin?.pct != null) works.push({ id: 'shopify_margin_measured', pct: s.margin.pct, coverage: s.margin.coverage });

  // 8 and 9 (contact details not sent to Meta; COD refusals by pincode) need Level 2 customer data: parked until it's requested.

  // 10. best sellers that Google Shopping / Performance Max spends nothing on (Google's IDs end in the variant ID)
  const gp = (gd?.products || []).filter(p => p.m?.cost > 0), withSpend = new Set(gp.map(p => String(p.id || '').split('_').pop()));
  if (gp.length) {
    const top = s.products.slice(0, 10).filter(p => p.revenue > 0), missed = top.filter(p => !p.variants.some(v => withSpend.has(String(v))));
    if (top.length >= 5 && missed.length >= 3)
      out.push({ id: 'shopify_best_sellers_no_google_spend', sev: 'low', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
        facts: { ...base, currency: cur, of: top.length, missed: missed.slice(0, 5).map(p => ({ title: p.title, revenue: p.revenue, units: p.units })) } });
  }
}
