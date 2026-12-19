// The Shopify page reader. It is injected into the owner's own admin.shopify.com tab (isolated world, so it has its
// own `fetch` and cannot be changed by the page's scripts) only after a real Read click.
// It must stay ONE self-contained function: Chrome serialises it into the tab, so it cannot use imports or outer names.
//
// Rules it keeps:
//  - the one `get` function is the only place a request is made: no method option (the default is GET), a fixed path list,
//    `redirect: 'error'`, no header copied from the page, no body;
//  - new objects are built from an allowlist of fields; names, tags, notes, customers and addresses are never copied;
//  - a phone or email in any field that is read makes the whole source "not checked";
//  - "complete" is only true when the pages ended and the row count equals Shopify's own count for the same window;
//  - if the tab leaves the store mid-read, the read stops with "not checked".
// Returns { ok: true, source, store, window, rows } or { ok: false, why } where why is one of the words in WHY below.
export const WHY = ['not_signed_in', 'wrong_page', 'shape', 'personal', 'incomplete', 'moved', 'too_big', 'failed'];

export async function readShopifyInPage(handle, days, budget) {
  const WHY_LIST = ['not_signed_in', 'wrong_page', 'shape', 'personal', 'incomplete', 'moved', 'too_big', 'failed'];
  const ORIGIN = 'https://admin.shopify.com';
  const BASE = `/store/${handle}/admin/api/2025-10`;
  const FIELDS = 'id,name,created_at,test,cancelled_at,payment_gateway_names,financial_status,fulfillment_status,total_price,current_total_price';
  const MAX_PAGES = (budget && budget.pages) || 40, MAX_ORDERS = (budget && budget.orders) || 10000;
  const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
  const PHONE = /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/;
  const personal = s => typeof s === 'string' && (EMAIL.test(s) || PHONE.test(s));
  const stop = why => { const e = new Error(why); e.lf = why; return e; };
  const here = () => location.origin === ORIGIN && location.pathname.indexOf('/store/' + handle + '/') === 0;

  // the one request function
  const get = async (name, query) => {
    if (!here()) throw stop('moved');
    const path = name === 'orders' ? BASE + '/orders.json' : name === 'count' ? BASE + '/orders/count.json' : null;
    if (!path) throw stop('failed');
    const r = await fetch(ORIGIN + path + '?' + query, { credentials: 'include', redirect: 'error', headers: { Accept: 'application/json' } });
    if (r.status === 401 || r.status === 403) throw stop('not_signed_in');
    if (r.status !== 200) throw stop('failed');
    if (!/json/i.test(r.headers.get('content-type') || '')) throw stop('not_signed_in');
    let j; try { j = await r.json(); } catch { throw stop('not_signed_in'); }
    if (!here()) throw stop('moved');
    return { j, link: r.headers.get('link') || '' };
  };

  try {
    if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(String(handle))) return { ok: false, why: 'wrong_page' };
    if (!here()) return { ok: false, why: 'wrong_page' };
    const startedAt = new Date(), min = new Date(startedAt.getTime() - days * 864e5).toISOString(), max = startedAt.toISOString();
    const win = `status=any&created_at_min=${encodeURIComponent(min)}&created_at_max=${encodeURIComponent(max)}`;
    const istDay = iso => new Date(Date.parse(iso) + 5.5 * 3600e3).toISOString().slice(0, 10);
    const FIN = { paid: 1, pending: 1, refunded: 1, partially_refunded: 1, voided: 1, authorized: 1, partially_paid: 1 };
    const FUL = { fulfilled: 'fulfilled', partial: 'partial', restocked: 'other' };
    const rows = [];
    // progress for the panel: only counts (orders read so far, Shopify's own total when it gives one), once per page. It goes to the extension, never to the network.
    const tell = total => { try { chrome.runtime.sendMessage({ lf: 'progress', n: rows.length, total }); } catch (e) { /* the panel is not listening: the read goes on */ } };
    let total = null;
    try { const { j: c0 } = await get('count', win); if (c0 && Number.isInteger(c0.count) && c0.count >= 0) total = c0.count; } catch (e) { if (e && e.lf === 'moved') throw e; }
    tell(total);
    let query = `limit=250&${win}&fields=${FIELDS}`;
    for (let page = 0; query; page++) {
      if (page >= MAX_PAGES) throw stop('too_big');
      const { j, link } = await get('orders', query);
      if (!j || !Array.isArray(j.orders)) throw stop('shape');
      for (const o of j.orders) {
        if (!o || typeof o !== 'object') throw stop('shape');
        const gateways = Array.isArray(o.payment_gateway_names) ? o.payment_gateway_names : [];
        // every string that is read is checked before anything is kept
        for (const s of [o.name, o.created_at, o.financial_status, o.fulfillment_status, o.total_price, o.current_total_price, ...gateways]) if (personal(typeof s === 'string' ? s : s == null ? '' : String(s))) throw stop('personal');
        const name = String(o.name == null ? '' : o.name).replace(/^#/, '').trim();
        const total = Number(o.total_price), current = o.current_total_price == null ? total : Number(o.current_total_price);
        if (!/^[A-Za-z0-9-]{1,32}$/.test(name) || !/^\d{1,20}$/.test(String(o.id)) || !Number.isFinite(total) || !Number.isFinite(current) || typeof o.created_at !== 'string' || !(Date.parse(o.created_at) > 0)) throw stop('shape');
        const fin = String(o.financial_status || '').toLowerCase(), ful = o.fulfillment_status == null ? 'unfulfilled' : String(o.fulfillment_status).toLowerCase();
        rows.push({ order_id: '#' + name, alt_id: String(o.id), created: istDay(o.created_at), test: o.test === true, cancelled: !!o.cancelled_at,
          financial: FIN[fin] ? fin : 'other', fulfillment: ful === 'unfulfilled' ? 'unfulfilled' : FUL[ful] || 'other',
          payment: gateways.some(g => /cash on delivery|\bcod\b/i.test(String(g))) ? 'cod' : 'prepaid',
          total, refunded: Math.max(0, Math.round((total - current) * 100) / 100) });
        if (rows.length > MAX_ORDERS) throw stop('too_big');
      }
      tell(total);
      // the next page is rebuilt from the cursor token only, never from a link the page gives
      const m = /[?&]page_info=([A-Za-z0-9_.~%=-]{1,600})[^>]*>;\s*rel="next"/.exec(link);
      query = m ? `limit=250&fields=${FIELDS}&page_info=${m[1]}` : null;
    }
    const { j: c } = await get('count', win);
    if (!c || !Number.isInteger(c.count)) throw stop('shape');
    if (c.count !== rows.length) return { ok: false, why: 'incomplete' };
    return { ok: true, source: 'shopify', store: handle, window: { from: istDay(min), to: istDay(max) }, rows };
  } catch (e) {
    return { ok: false, why: e && e.lf && WHY_LIST.indexOf(e.lf) >= 0 ? e.lf : 'failed' };
  }
}
