// Store walk (step 2 of the audit proposal, 21 Dec). The walk itself is the owner's AI reading the owner's own store in the owner's Chrome and sending pages to
// leak_findr_read_store_walk_page (data/sources/store_walk.json). There is no file route, so this module has no classify().
// What it does hold is the reference reader: scanPage(html) takes one saved or fetched storefront page and returns what the walk would keep from it, in the same closed shapes
// the page tool accepts. It is used by the tests and by the saved-storefront proof, and it shows the AI-facing rules in code: IDs only (never a value), event names only, counts only,
// Meta and Google Ads IDs as the last four characters, GA4 and Tag Manager IDs whole. It reads text it was given; it opens nothing and sends nothing.
const tail4 = s => String(s).replace(/[^A-Za-z0-9]/g, '').slice(-4);
const unescape = h => String(h).replace(/\\+"/g, '"').replace(/\\\//g, '/');
const EVENT_OF = { PageView: 'page_view', ViewContent: 'view_item', AddToCart: 'add_to_cart', InitiateCheckout: 'begin_checkout', AddPaymentInfo: 'add_payment_info' };
const EVENTS = new Set(['page_view', 'view_item_list', 'view_item', 'add_to_cart', 'view_cart', 'begin_checkout', 'add_payment_info']);

export function scanPage(html) {
  const raw = String(html || ''), t = unescape(raw);
  // tracking IDs
  const ids = [], seen = new Set();
  const add = (kind, full, whole) => { const k = kind + tail4(full); if (seen.has(k)) return; seen.add(k); ids.push({ kind, id_tail: tail4(full), ...(whole ? { id_value: String(full).replace(/[^A-Za-z0-9]/g, '') } : {}) }); };
  for (const m of t.matchAll(/\bG-[A-Z0-9]{8,12}\b/g)) add('GA4 measurement', m[0], true);
  for (const m of t.matchAll(/\bAW-(\d{8,12})\b/g)) add('Google Ads', m[1], false);
  for (const m of t.matchAll(/\bGTM-[A-Z0-9]{5,8}\b/g)) add('Google Tag Manager', m[0], true);
  for (const m of t.matchAll(/fbq\(\s*['"]init['"]\s*,\s*['"]?(\d{10,20})/g)) add('Meta pixel', m[1], false);
  for (const m of t.matchAll(/facebook\.com\/tr\/?\?[^"' ]*?\bid=(\d{10,20})/g)) add('Meta pixel', m[1], false);
  // events: Shopify's web-pixel settings list the events each Google tag is set up to send; fbq('track', Name) lists Meta's
  const ev = {};
  const bump = (name, tool) => { if (!EVENTS.has(name)) return; (ev[name] = ev[name] || { ga4: 0, ads: 0, meta: 0 })[tool]++; };
  for (const m of t.matchAll(/"type":"(\w+)","action_label":(\[[^\]]*\]|"[^"]*")/g)) {
    const labels = [...m[2].matchAll(/"([^"]+)"/g)].map(x => x[1]);
    if (labels.some(l => /^G-/.test(l))) bump(m[1], 'ga4');
    if (labels.some(l => /^AW-/.test(l))) bump(m[1], 'ads');
  }
  for (const m of t.matchAll(/fbq\(\s*['"]track['"]\s*,\s*['"](\w+)['"]/g)) if (EVENT_OF[m[1]]) bump(EVENT_OF[m[1]], 'meta');
  // logo: the image served from the store's own CDN whose address names a logo (host only is kept)
  const logo = /<img[^>]+(?:src|srcset)="((?:https?:)?\/\/[^"\s]*logo[^"\s,]*)/i.exec(raw);
  const logoHost = logo ? (/^(?:https?:)?\/\/([^/?#]+)/.exec(logo[1]) || [])[1] : null;
  // platform, currency, price, stock, reviews, policy links
  const platform = /cdn\.shopify\.com|\/cdn\/shop\/|Shopify\.theme/.test(raw) ? 'Shopify' : 'Other';
  const cur = /og:price:currency" content="(\w+)"/.exec(raw) || /"currency":"(\w+)"/.exec(t);
  const price = /"price":\{"amount":([0-9.]+)/.exec(t) || /og:price:amount" content="([0-9.]+)"/.exec(raw);
  const avail = [...t.matchAll(/"available":(true|false)/g)].map(m => m[1] === 'true');
  const reviews = /judge\.?me|loox|stamped\.io|yotpo|class="[^"]*\breviews?\b|data-review/i.test(raw);
  const refund = /href="[^"]*\/policies\/refund-policy/i.test(raw), shipping = /href="[^"]*\/policies\/shipping-policy/i.test(raw);
  return {
    ids, events: Object.fromEntries(Object.entries(ev)),
    store: { platform, ...(cur ? { currency: ['INR', 'USD'].includes(cur[1]) ? cur[1] : 'Other' } : {}), logo_found: !!logoHost, ...(logoHost ? { logo_host: logoHost } : {}), reviews_on_product: reviews, refund_policy_present: refund, shipping_policy_present: shipping },
    step: { ...(price ? { price_shown: Number(price[1]) } : {}), ...(avail.length ? { stock: avail.some(Boolean) ? 'in_stock' : 'out_of_stock' } : { stock: 'not_shown' }), reviews_shown: reviews, refund_policy_link: refund, shipping_policy_link: shipping },
    variants: { in_stock: avail.filter(Boolean).length, sold_out: avail.filter(x => !x).length },
  };
}
