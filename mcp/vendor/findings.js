// Evidence → candidate leaks. Plain rules, no model. Claude writes the founder-facing words afterwards
// and runs the "try to disprove it" pass; it may drop or relabel a candidate, never invent one.
//
// proof:  'proven'  we saw it ourselves
//         'test'    one test order settles it
//         'access'  only their ad account can show it
// sev:    'critical' | 'high' | 'medium' | 'low'
// service: one of our four, or 'tracking' (the foundation under all four)

import { settleByAccounts } from './connected.js';

const THIRD_PARTY_CHECKOUTS = ['Shiprocket checkout', 'GoKwik checkout', 'Shopflo checkout'];

// pre = the 5-phone-check walk (precheck2). When it ran, its messages and click-ID record decide the leaks below that
// overlap the report's phone rows, so a leak card can never contradict a row the founder saw.
// order = testorder.json when the founder agreed to a test order (see settleByOrder below).
// accounts = connected.json when the founder connected Meta/Google read-only (rules/connected.js); it runs last, since
// 30 days of their own account data outweighs one order.
export function findings({ page, walk, pre, checks, order, accounts, domain }) {
  const out = [], works = [];
  const calls = pre?.events?.length ? pre.events : walk?.calls || [];
  const PRE_CHECKOUT = { gokwik: 'GoKwik', shopflo: 'Shopflo', shiprocket: 'Shiprocket', pickrr: 'Shiprocket', fastrr: 'Shiprocket', razorpay: 'Razorpay' };
  const tools = (page?.tools || []).map(t => t.label);
  const tr = page?.tracking || {};
  const preBy = pre?.checkout?.reached ? Object.entries(PRE_CHECKOUT).find(([k]) => (pre.checkout.host || '').includes(k))?.[1] || null : null;
  const checkoutBy = walk?.checkout?.provider && walk.checkout.provider !== 'unknown' ? walk.checkout.provider : preBy || walk?.checkout?.provider || null;
  const thirdParty = checkoutBy && checkoutBy !== 'Shopify' ? checkoutBy : tools.find(t => THIRD_PARTY_CHECKOUTS.includes(t))?.split(' ')[0];

  // Google hears purchases only from Shopify's Google app, but buyers check out elsewhere.
  const gPurchase = (tr.googleAppEvents || []).find(e => e.event === 'purchase' && e.toGoogleAds);
  if (gPurchase && thirdParty) out.push({ id: 'google_purchase_unseen', sev: 'critical', proof: 'test', service: 'New customer orders and CAC', stop: 0,
    facts: { checkout: thirdParty, googleTags: tr.googleAds, via: "Shopify's Google app" } });

  // Meta is told about a purchase when the order is placed; nothing visible reports refusals back.
  const metaVia = tools.includes('CustomerLabs') ? 'CustomerLabs' : tr.metaPixelIds?.length ? 'Meta pixel' : null;
  if (metaVia && thirdParty) out.push({ id: 'meta_counts_refused_cod', sev: 'high', proof: 'test', service: 'Cut RTO', stop: 3,
    facts: { via: metaVia, checkout: thirdParty } });

  // Meta hears the checkout from two senders (e.g. CustomerLabs and the checkout app itself): a sale may count twice.
  const metaCalls = calls.filter(c => c.platform === 'Meta pixel' && c.eventId);
  const sender = id => /^cl[a-z0-9]{10,}/i.test(id) ? 'CustomerLabs' : /^ob3_plugin/.test(id) ? 'Meta button tracking' : /_[A-Z][a-zA-Z]+$/.test(id) ? (thirdParty || 'checkout app') : 'other';
  const atCheckout = new Set(metaCalls.filter(c => c.step === 'checkout' && !/SubscribedButtonClick/.test(c.event)).map(c => sender(c.eventId)));
  if (atCheckout.size > 1) out.push({ id: 'meta_two_senders', sev: 'high', proof: 'test', service: 'tracking', stop: 2,
    facts: { senders: [...atCheckout], events: metaCalls.filter(c => c.step === 'checkout').map(c => c.event + ' via ' + sender(c.eventId)) } });
  if (metaCalls.some(c => /^cl/.test(c.eventId))) var metaHasIds = true;

  // The store's data layer says one ₹ value, and Meta or GA4 were sent another at the same step (add to cart, checkout).
  const DL = { add_to_cart: { dl: /add_?to_?cart|addtocart/i, meta: /AddToCart/, ga4: /^add_to_cart$/ }, checkout: { dl: /begin_?checkout|^checkout$|initiate_?checkout/i, meta: /InitiateCheckout/, ga4: /^begin_checkout$/ } };
  const off = [];
  for (const [st, re] of Object.entries(DL)) {
    const dl = (pre?.dataLayer?.steps?.[st] || []).find(e => re.dl.test(e.event) && e.value > 0);
    if (!dl) continue;
    for (const c of calls.filter(c => c.step === st && ((c.platform === 'Meta pixel' && re.meta.test(c.event)) || (c.platform === 'GA4' && re.ga4.test(c.event))))) {
      const v = c.value == null || c.value === '' ? null : Number(c.value);
      if (v != null && v > 0 && Math.abs(v - dl.value) / dl.value > 0.05) off.push({ step: st, dataLayer: { event: dl.event, value: dl.value, currency: dl.currency }, sent: { platform: c.platform, event: c.event, value: v, currency: c.currency } });
    }
  }
  if (off.length) out.push({ id: 'datalayer_value_mismatch', sev: 'medium', proof: 'proven', service: 'tracking', stop: 1,
    facts: { mismatches: off.filter((m, i) => off.findIndex(x => x.step === m.step && x.sent.platform === m.sent.platform) === i).slice(0, 4) } });

  // Meta's click cookies written by a page script: Safari (every iPhone) deletes them after 7 days, or 1 day after an ad click,
  // so a buyer who comes back later is no longer tied to the ad. Set by the store's own server, they last.
  const metaCk = (pre?.cookies || []).filter(c => /^_fb[pc]$/.test(c.name));
  if (metaCk.length && metaCk.every(c => c.by === 'script'))
    out.push({ id: 'cookies_cleared_by_safari', sev: 'medium', proof: 'proven', service: 'tracking', stop: 0,
      facts: { cookies: (pre.cookies || []).map(c => ({ name: c.name, by: c.by })), server: pre.server?.tools || [] } });

  // Phone speed (median of three lab runs; real-visitor data when Google has it).
  const sp = checks?.speed, cx = checks?.crux;
  const lcp = cx?.ok && cx.lcpP75S ? cx.lcpP75S : sp?.ok ? sp.lcpS : null;
  if (lcp != null && lcp > 2.5) out.push({ id: 'slow_on_phone', sev: lcp > 4 ? 'high' : 'medium', proof: 'proven', service: 'Conversion rate', stop: 1,
    facts: { lcpS: lcp, source: cx?.ok ? 'real visitors, last 28 days' : `${sp.via || 'Google Lighthouse'} lab test, middle of ${sp.runs} runs`, range: sp?.lcpRangeS, mb: sp?.mb, heaviest: sp?.thirdParties?.slice(0, 3) } });

  // Google Ads told that browsing counts as a conversion.
  const browsing = (tr.googleAppEvents || []).filter(e => e.toGoogleAds && e.event !== 'purchase').map(e => e.event);
  const firedOnBrowse = calls.some(c => c.platform === 'Google Ads' && c.event === 'conversion' && ['landing', 'product'].includes(c.step));
  if (browsing.length && firedOnBrowse) out.push({ id: 'google_ads_browsing_goals', sev: 'medium', proof: 'access', service: 'New customer orders and CAC', stop: 0,
    facts: { events: browsing } });

  // The same Google tag loaded twice, or the same GA4 event sent twice in one step.
  const twice = sp?.tagsLoadedTwice || [];
  const dupEvents = dupes(calls, 'GA4');
  if (twice.length || dupEvents.length) out.push({ id: 'tags_twice', sev: 'medium', proof: 'proven', service: 'tracking', stop: 1,
    facts: { tagsLoadedTwice: twice, eventsSentTwice: dupEvents } });

  // Two checkout systems on one store.
  const checkouts = tools.filter(t => /checkout|cart/i.test(t) && /GoKwik|Shiprocket|Shopflo/.test(t));
  if (new Set(checkouts.map(t => t.split(' ')[0])).size > 1) out.push({ id: 'two_checkouts', sev: 'medium', proof: 'test', service: 'Conversion rate', stop: 2,
    facts: { loaded: checkouts, buyNowOpens: checkoutBy } });

  // A tracking pixel left behind for a checkout that no longer loads.
  const loadedVendors = tools.map(t => t.split(' ')[0].toLowerCase());
  const stale = (tr.customPixels || []).filter(n => /gokwik|shopflo|shiprocket/i.test(n) && !(checkoutBy || '').toLowerCase().includes(n.toLowerCase()) &&
    !tools.some(t => /checkout/i.test(t) && t.toLowerCase().startsWith(n.toLowerCase())));
  if (stale.length) out.push({ id: 'leftover_pixel', sev: 'low', proof: 'proven', service: 'tracking', stop: 2, facts: { pixels: stale, theme: tr.themeName } });

  // Best sellers missing sizes.
  const st = checks?.stock;
  if (st?.ok && st.withGaps) out.push({ id: 'best_sellers_missing_sizes', sev: st.withGaps >= 3 ? 'high' : 'medium', proof: 'proven', service: 'Conversion rate', stop: 1,
    facts: { checked: st.checked, items: st.items.filter(i => i.outOfStock.length && i.sizes.length > 1).map(i => ({ title: i.title, price: i.price, missing: i.outOfStock })) } });

  // Their emails may not reach the inbox.
  const em = checks?.email;
  if (em?.ok && em.verdict !== 'ok') out.push({ id: 'email_may_hit_spam', sev: 'medium', proof: 'proven-partial', service: 'Increase repeat orders', stop: 4,
    facts: { spf: em.spf, dmarc: em.dmarc, dkimFound: em.dkimSelectorsFound } });

  // Google's click ID doesn't follow the buyer into checkout (Meta's does).
  // The phone walk checks cookies, addresses and messages at checkout; the old walk only read frame addresses.
  const cf = (walk?.checkout?.frames || []).join(' '), pc = pre?.checkout?.reached ? pre.click?.checkout : null;
  const googleLost = pc ? pc.meta === true && pc.google === false : !!walk?.checkout && /fbc=/.test(cf) && !/gclid|gcl_aw|_gcl/.test(cf);
  if (googleLost && thirdParty) out.push({ id: 'google_click_lost_at_checkout', sev: 'medium', proof: 'test', service: 'New customer orders and CAC', stop: 2,
    facts: { checkout: thirdParty, metaClickPassed: true, googleClickPassed: false } });

  // What's working, so the report is fair.
  if (walk?.checkout?.prepaidOffer) works.push({ id: 'prepaid_offer', text: walk.checkout.prepaidOffer });
  if (tools.includes('Judge.me reviews')) works.push({ id: 'reviews' });
  if (tools.some(t => /Klaviyo|MoEngage|WebEngage|CleverTap/.test(t))) works.push({ id: 'repeat_email', tools: tools.filter(t => /Klaviyo|MoEngage|WebEngage|CleverTap/.test(t)) });
  if (tools.some(t => /WhatsApp/.test(t))) works.push({ id: 'whatsapp', tools: tools.filter(t => /WhatsApp/.test(t)) });
  if (metaVia === 'CustomerLabs') works.push({ id: 'meta_server_side', withEventIds: !!metaHasIds });
  if (checks?.history?.changes?.length) works.push({ id: 'history_note', changes: checks.history.changes });

  const testOrder = order ? settleByOrder(out, works, order, { calls, tr, pre, thirdParty, metaVia }) : null;
  const connected = accounts ? settleByAccounts(out, works, { ...accounts, domain: accounts.domain || domain }) : null;

  const rank = { critical: 0, high: 1, medium: 2, low: 3 };
  return { leaks: out.sort((a, b) => rank[a.sev] - rank[b.sev]), works, testOrder, connected };
}

// The test order (testorder.json): what the browser sent when a real COD order went through. It settles the 'test'
// leaks above one way or the other, and adds what only an order can show. Only a placed order counts; a failed or
// dry run changes nothing and is just reported. We see browser messages only: a server-side sender (CustomerLabs,
// Shopify's server link) may still tell Meta, so "Meta never heard" stays proof 'access' when one is loaded.
function settleByOrder(out, works, order, { calls, tr, pre, thirdParty, metaVia }) {
  const summary = { result: order.result, reason: order.reason || null, orderNo: order.orderNo || null, at: order.at || null, cancelled: order.cancelled ?? null };
  if (order.result !== 'placed') return summary;
  const drop = id => { const i = out.findIndex(l => l.id === id); if (i >= 0) out.splice(i, 1); };
  const find = id => out.find(l => l.id === id);
  const buy = order.purchase || [];
  const metaBuy = buy.filter(c => c.platform === 'Meta pixel' && /^purchase$/i.test(c.event));
  const gBuy = buy.filter(c => (c.platform === 'GA4' && c.event === 'purchase') || (c.platform === 'Google Ads' && c.event === 'conversion'));
  const metaOn = calls.some(c => c.platform === 'Meta pixel') || !!tr.metaPixelIds?.length;
  const googleOn = calls.some(c => c.platform === 'GA4' || c.platform === 'Google Ads') || !!tr.googleAds?.length;
  const msg = c => ({ platform: c.platform, event: c.event, value: c.value, currency: c.currency, eventId: c.eventId, carriedClick: /LFTEST_/.test(c.click || '') });
  const base = { orderNo: summary.orderNo, at: summary.at, checkout: thirdParty || null };
  summary.heard = { meta: metaBuy.map(msg), google: gBuy.map(msg) };

  // Meta
  if (metaOn && !metaBuy.length) {
    const server = metaVia === 'CustomerLabs' || pre?.server?.capi || pre?.server?.tools?.length;
    out.push({ id: 'meta_purchase_unheard', sev: server ? 'high' : 'critical', proof: server ? 'access' : 'proven', service: 'tracking', stop: 0,
      facts: { ...base, serverTool: server ? (metaVia === 'CustomerLabs' ? 'CustomerLabs' : (pre?.server?.tools || []).join(', ') || "Shopify's server link") : null } });
    drop('meta_counts_refused_cod'); drop('meta_two_senders');
  } else if (metaBuy.length) {
    const cod = find('meta_counts_refused_cod');
    if (cod) Object.assign(cod, { proof: 'proven-partial', facts: { ...cod.facts, ...base, purchase: metaBuy.map(msg) } }); // the cancel-back part stays unseen
    const ids = new Set(metaBuy.map((c, i) => c.eventId || 'none ' + i)); // no event ID = Meta can't drop the repeat
    if (metaBuy.length > 1 && ids.size > 1) {
      const two = find('meta_two_senders') || (out.push({ id: 'meta_two_senders', sev: 'high', service: 'tracking', stop: 2, facts: {} }), out.at(-1));
      Object.assign(two, { proof: 'proven', facts: { ...two.facts, ...base, purchases: metaBuy.map(msg) } });
    } else { drop('meta_two_senders'); works.push({ id: 'meta_purchase_once', messages: metaBuy.length, eventId: metaBuy[0].eventId }); }
    if (!metaBuy.some(c => /LFTEST_/.test(c.click || ''))) out.push({ id: 'meta_click_lost_at_purchase', sev: 'high', proof: 'proven', service: 'New customer orders and CAC', stop: 2,
      facts: { ...base, purchase: metaBuy.map(msg) } });
  }

  // Google
  if (googleOn && !gBuy.length) {
    const g = find('google_purchase_unseen');
    if (g) Object.assign(g, { proof: 'proven', facts: { ...g.facts, ...base } });
    else out.push({ id: 'google_purchase_unseen', sev: 'critical', proof: 'proven', service: 'New customer orders and CAC', stop: 0, facts: { ...base, googleTags: tr.googleAds } });
  } else if (gBuy.length) {
    drop('google_purchase_unseen'); works.push({ id: 'google_heard_purchase', messages: gBuy.map(msg) });
    const ads = gBuy.filter(c => c.platform === 'Google Ads');
    if (ads.length) { // only Google Ads messages carry the click (gclaw); GA4 keeps it in a cookie we can't tie to the order
      const lost = find('google_click_lost_at_checkout');
      if (ads.some(c => /LFTEST_/.test(c.click || ''))) drop('google_click_lost_at_checkout');
      else if (lost) Object.assign(lost, { proof: 'proven', facts: { ...lost.facts, ...base, purchase: ads.map(msg) } });
    }
  }

  // A purchase with no ₹ value: the ad platform can't tell a ₹300 order from a ₹3,000 one.
  const noValue = [...metaBuy, ...gBuy].filter(c => c.value == null || c.value === '' || Number(c.value) === 0);
  if (noValue.length) out.push({ id: 'purchase_no_value', sev: 'high', proof: 'proven', service: 'tracking', stop: 1,
    facts: { ...base, messages: noValue.map(msg) } });
  return summary;
}

function dupes(calls, platform) {
  const seen = {}, d = new Set();
  for (const c of calls.filter(c => c.platform === platform && c.event && !/page_view/.test(c.event))) {
    const k = c.step + '|' + c.event + '|' + (c.id || '');
    if (seen[k]) d.add(c.event + ' (' + c.step + ')'); seen[k] = 1;
  }
  return [...d];
}
