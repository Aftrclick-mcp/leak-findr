// Connected accounts (the founder's read-only "Connect Meta & Google"): what their own ad accounts heard over the
// last 30 full days. Raw API answers → small summaries → they settle the 'test' and 'access' leaks from findings.js.
// Summaries take the API's own shapes (see fixtures/connected) so runner/connected.js only fetches.

import { settleDeep } from './connected-deep.js';
import { summarizeShopify, settleShopify } from './shopify.js';
import { loadThresholds } from '../src/drive/engine/flags.js';      // the 80% and 50% lines of check 9 live in data/thresholds.json (addendum 4, section 6); the values are unchanged
export { summarizeShopify };

const num = v => (v == null || v === '' ? 0 : Number(v));

// Meta: /{dataset}/stats?aggregation=event_source&event=Purchase (hourly buckets) + dataset_quality.
// The Graph API names the bucket time `start_time`; the Meta Ads MCP calls it `timestamp`.
export function summarizeMeta(stats, quality, datasetId) {
  const buckets = stats?.data || stats?.stats || [];
  const p = { browser: 0, server: 0, hours: buckets.length, serverOnlyHours: 0, browserOnlyHours: 0 };
  for (const b of buckets) {
    const n = Object.fromEntries((b.data || []).map(d => [d.value, num(d.count)]));
    p.browser += n.BROWSER || 0; p.server += n.SERVER || 0;
    if (n.SERVER && !n.BROWSER) p.serverOnlyHours++;
    if (n.BROWSER && !n.SERVER) p.browserOnlyHours++;
  }
  const web = quality?.web || [];
  const emq = Object.fromEntries(web.filter(e => e.event_match_quality).map(e => [e.event_name, e.event_match_quality.composite_score]));
  const buy = web.find(e => e.event_name === 'Purchase');
  const keys = Object.fromEntries((buy?.event_match_quality?.match_key_feedback || []).map(k => [k.identifier, k.coverage?.percentage ?? null]));
  return { datasetId: datasetId || stats?.dataset_id || null, purchase: stats ? p : null, emq, purchaseKeys: keys };
}

// GA4 Data API runReport with metrics [ecommercePurchases, purchaseRevenue], no dimensions.
export function summarizeGa4(report, propertyId) {
  const m = report?.rows?.[0]?.metricValues || [];
  return { propertyId: propertyId || null, purchases: num(m[0]?.value), revenue: num(m[1]?.value) };
}

// Google Ads searchStream over conversion_action (name, category, primary_for_goal, status, metrics.all_conversions).
// searchStream returns an array of batches, each with `results`.
const BROWSING = ['PAGE_VIEW', 'ADD_TO_CART', 'BEGIN_CHECKOUT', 'ENGAGEMENT', 'STORE_VISIT', 'GET_DIRECTIONS', 'CONTACT'];
export function summarizeGoogleAds(batches, customerId) {
  const rows = (Array.isArray(batches) ? batches : [batches]).flatMap(b => b?.results || []);
  const by = {};
  for (const r of rows) { // one row per action per day when segmented by date; add them up
    const a = r.conversionAction || {};
    const k = a.resourceName || a.name;
    by[k] ||= { name: a.name, category: a.category, primary: a.primaryForGoal === true, status: a.status, conversions: 0 };
    by[k].conversions += num(r.metrics?.allConversions);
  }
  const actions = Object.values(by).filter(a => a.status !== 'REMOVED');
  const primary = actions.filter(a => a.primary && a.status === 'ENABLED');
  return { customerId: customerId || null, actions,
    primaryPurchase: primary.filter(a => a.category === 'PURCHASE'),
    primaryBrowsing: primary.filter(a => BROWSING.includes(a.category)) };
}

// Shopify: summarizeShopify and its checks live in rules/shopify.js.

// acct = { window: {from, to}, meta?, ga4?, gads?, shopify? } (summaries above). Mutates out/works like settleByOrder.
export function settleByAccounts(out, works, acct) {
  const { meta, ga4, gads, shopify } = acct;
  const T = acct.thresholds || loadThresholds();      // run.js hands each check its numbers; a caller that does not gets the packaged file
  settleDeep(out, works, acct); // campaign, ad set and ad detail (only present when CONNECT_DEEP=1 read it)
  const drop = id => { const i = out.findIndex(l => l.id === id); if (i >= 0) out.splice(i, 1); };
  const find = id => out.find(l => l.id === id);
  const set = (id, fields, facts) => { const l = find(id) || (out.push({ id, ...fields }), out.at(-1)); Object.assign(l, fields, { facts: { ...l.facts, ...facts } }); };
  const base = { window: acct.window, from: 'connected accounts' };
  // What to measure Google against: real orders when Shopify is connected, else Meta's browser pixel (both are counts we read).
  const ref = shopify ? { source: 'Shopify orders', count: shopify.orders } : meta?.purchase?.browser ? { source: 'Meta pixel purchases from the browser', count: meta.purchase.browser } : null;
  const summary = { connected: Object.keys(acct).filter(k => !['window', 'errors', 'founder'].includes(k) && acct[k]), ref };

  // Meta
  if (meta?.purchase) { // counts read (pixel stats); with ads_read alone only match quality comes back
    const p = meta.purchase, heard = p.browser + p.server;
    if (!heard && (shopify?.orders || ga4?.purchases)) {
      set('meta_purchase_unheard', { sev: 'critical', proof: 'proven', service: 'tracking', stop: 0 }, { ...base, metaHeard: 0, ordersSeenBy: ref || { source: 'Google Analytics', count: ga4.purchases } });
      drop('meta_two_senders'); drop('meta_counts_refused_cod');
    } else if (heard) {
      drop('meta_purchase_unheard');
      if (!p.server) out.push({ id: 'meta_browser_only', sev: 'high', proof: 'proven', service: 'tracking', stop: 1, facts: { ...base, browser: p.browser, server: 0 } });
      const ratio = p.browser ? p.server / p.browser : null;
      if (ratio != null && p.browser >= 5 && ratio >= 1.8) // two server senders per browser one; whether Meta keeps one depends on shared event IDs
        set('meta_two_senders', { sev: 'high', proof: 'proven-partial', service: 'tracking', stop: 2 }, { ...base, browser: p.browser, server: p.server, ratio: Math.round(ratio * 10) / 10 });
      else if (ratio != null && ratio <= 1.2) { drop('meta_two_senders'); works.push({ id: 'meta_purchase_once', browser: p.browser, server: p.server }); }
    }
  }
  if (meta) {
    const s = meta.emq.Purchase;
    if (s != null && s < 6) out.push({ id: 'meta_low_match', sev: 'medium', proof: 'proven', service: 'tracking', stop: 1, facts: { ...base, score: s, keys: meta.purchaseKeys } });
    else if (s >= 8) works.push({ id: 'meta_match_good', score: s });
  }

  // Google Analytics vs the reference count
  if (ga4 && ref?.count) {
    const share = ga4.purchases / ref.count, facts = { ...base, googleHeard: ga4.purchases, comparedTo: ref };
    if (share < T.ga4_orders_critical) set('google_purchase_unseen', { sev: 'critical', proof: 'proven', service: 'New customer orders and CAC', stop: 0 }, facts);
    else if (share < T.ga4_orders_share) set('google_purchase_unseen', { sev: 'high', proof: 'proven-partial', service: 'New customer orders and CAC', stop: 0 }, facts);
    else { drop('google_purchase_unseen'); works.push({ id: 'google_heard_purchase', heard: ga4.purchases, of: ref }); }
  }

  // Google Ads: what the bidding is told to chase
  if (gads) {
    if (!gads.primaryPurchase.length) out.push({ id: 'google_ads_no_purchase_goal', sev: 'high', proof: 'proven', service: 'New customer orders and CAC', stop: 0,
      facts: { ...base, primary: gads.actions.filter(a => a.primary).map(a => a.name + ' (' + a.category + ')') } });
    else if (gads.primaryPurchase.every(a => !a.conversions) && ref?.count)
      set('google_purchase_unseen', { sev: 'critical', proof: 'proven', service: 'New customer orders and CAC', stop: 0 }, { ...base, googleAdsHeard: 0, actions: gads.primaryPurchase.map(a => a.name), comparedTo: ref });
    if (gads.primaryBrowsing.length) set('google_ads_browsing_goals', { sev: 'medium', proof: 'proven', service: 'New customer orders and CAC', stop: 0 },
      { ...base, goals: gads.primaryBrowsing.map(a => ({ name: a.name, category: a.category, conversions: a.conversions })) });
    else drop('google_ads_browsing_goals');
  }

  // Shopify: refused COD orders that the ad platforms were told were sales
  if (shopify?.codCancelled && meta?.purchase && meta.purchase.browser + meta.purchase.server)
    set('meta_counts_refused_cod', { sev: 'high', proof: 'proven-partial', service: 'Cut RTO', stop: 3 }, { ...base, cod: shopify.cod, codCancelled: shopify.codCancelled, metaBrowserPurchases: meta.purchase.browser,
      ...(shopify.codRefusedValue != null && { codRefusedValue: shopify.codRefusedValue, currency: shopify.currency }) });
  // Shopify against Meta and Google: claims vs real orders, sources, new-customer cost, contact details, pincodes
  settleShopify(out, works, acct);
  return summary;
}
