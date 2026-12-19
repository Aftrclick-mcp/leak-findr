// The side panel runs the read (not the service worker, which Chrome may put to sleep mid-read).
// Order: the owner pastes the code from Claude and clicks Read (a real click), the panel pairs, Chrome's per-site permission is asked,
// the reader is injected into that one tab, the rows go to Claude in parts, then the permission is removed.
// Screens (panel design v1, revised): A code entry, B could not connect, C reading (live count), D done, E stuck (not accepted in time),
// F permission refused, G failed read or store over the read budget. A side panel has no sure way to close itself, so D has no button.
import { readShopifyInPage } from '../src/shopify-read.js';
import { parseCodeString, pair, signedCall } from '../src/pairing.js';
const SHOP = 'https://admin.shopify.com/*';
const $ = id => document.getElementById(id);
const storeOf = url => { const m = /^https:\/\/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]{0,59})\//.exec(url || ''); return m ? m[1] : null; };
const TEXT = {
  connect: 'Leak Findr could not connect to your Claude. Check the code, or ask Claude for a new one.',
  permission: 'Not read. Chrome did not allow it. Click Read my store and choose allow.',
  wrongTab: 'Not read. Open your Shopify admin in this tab, then click Read my store.',
  other: 'Not read. The read did not finish, or the page looked different. Click Read my store again.',
  budget: 'Not read. Your store has more orders than Leak Findr can read in one go.' };
const DAYS = 60;                 // the read window passed to the reader below
const STUCK_MS = () => globalThis.__LF_STUCK_MS || 60_000;   // no acceptance from Claude within this long: screen E (tests shorten it)
const sess = { get: async () => (await chrome.storage.session.get('lf')).lf || null, put: v => chrome.storage.session.set({ lf: v }), drop: () => chrome.storage.session.remove('lf') };
const activeTab = async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true, windowType: 'normal' }))[0];
const hex16 = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const num = n => Number(n).toLocaleString('en-IN');          // Indian digit grouping
const safeHandle = h => (/^[a-z0-9][a-z0-9-]{0,31}$/.test(h || '') ? h : null);

// One screen at a time. kind: 'entry' (A), 'connect' (B), 'reading' (C), 'done' (D), 'refused' (E), 'failed' (F)
function screen(kind, o = {}) {
  const stop = ['reading', 'done', 'refused', 'failed', 'stuck', 'budget', 'wrongtab'].includes(kind), note = kind === 'connect' || o.note;
  $('entry').hidden = stop;
  $('store').hidden = !(kind === 'reading');
  $('stop').hidden = !stop; $('note').hidden = !note;
  $('next').hidden = !(kind === 'done' || kind === 'budget');
  $('read').hidden = kind === 'done' || kind === 'budget';       // done: the next-step line is the one action; budget: reading again gives the same answer
  $('counter').hidden = !(kind === 'reading' || kind === 'done');       // a count only while reading and on the done screen
  if ($('counter').hidden) $('count').textContent = '';
  const m = $('marker'); m.className = 'marker' + (kind === 'reading' ? ' reading' : kind === 'done' ? ' read' : stop ? ' dashed' : '');
  (stop ? $('slot') : note ? $('noteslot') : document.querySelector('main')).appendChild($('result'));
  $('result').textContent = o.text || '';
  if (kind === 'reading') {
    const s = safeHandle(o.handle);
    $('store').textContent = `${s ? `Reading the Shopify store open in this Chrome: ${s}.` : 'Reading the Shopify store open in this Chrome.'} Orders from the last ${DAYS} days.`;
  }
}
let lastN = -1;
function progress(n, total) {
  $('result').textContent = total != null ? `Read ${num(n)} of ${num(total)} Shopify orders so far` : `Read ${num(n)} Shopify orders so far`;
  const c = $('count'); c.textContent = num(n);
  if (n !== lastN) { c.classList.remove('roll'); void c.offsetWidth; c.classList.add('roll'); const m = $('marker'); m.classList.add('rising'); clearTimeout(progress.t); progress.t = setTimeout(() => m.classList.remove('rising'), 1000); }
  lastN = n;
}
async function refresh() { $('read').disabled = !($('code').value.trim() || await sess.get()); }
$('code').addEventListener('input', refresh);
refresh();

const send = (s, payload) => signedCall(s.port, '/read', payload, s.secret);
async function sendRows(s, r, read_id) {
  const n = Math.max(1, Math.ceil(r.rows.length / 1000));
  let last = null;
  for (let i = 0; i < n; i++) { if (cancel.v) throw new Error('cancelled'); last = await (await send(s, { v: 1, source: 'shopify', read_id, store: r.store, window: r.window, part: i + 1, of: n, total: r.rows.length, rows: r.rows.slice(i * 1000, (i + 1) * 1000) })).json().catch(() => null); }
  return !!last?.ok && last.complete === true;       // the MCP says complete only when every part and the stated total are held
}

let cancel = { v: false };   // set when the stuck screen shows: no further part is sent
let reading = null;       // { tabId } of the read in progress: only progress from that tab counts
chrome.runtime.onMessage.addListener((m, sender) => {
  if (!reading || sender.id !== chrome.runtime.id || sender.tab?.id !== reading.tabId) return;
  if (m && m.lf === 'progress' && Number.isInteger(m.n) && m.n >= 0 && (m.total === null || Number.isInteger(m.total))) progress(m.n, m.total);
});

$('read').addEventListener('click', async ev => {
  if (!ev.isTrusted) return;
  $('read').disabled = true; $('result').textContent = '';
  let granted = false, s = null;
  try {
    // Chrome only allows a permission request inside the click, so it is the first thing awaited (before any pairing request)
    granted = await chrome.permissions.request({ origins: [SHOP] });
    const typed = $('code').value.trim();
    if (typed) {
      const pc = parseCodeString(typed);
      if (!pc) { screen('connect', { text: TEXT.connect }); return; }
      s = { port: pc.port, secret: await pair(pc.port, pc.code) };
      await sess.put(s); $('code').value = '';
    } else s = await sess.get();
    if (!s) { screen('connect', { text: TEXT.connect }); return; }
    // Claude must be there before anything is read from the store (a restarted Claude answers 401 to the old secret)
    if (!typed) await signedCall(s.port, '/ping', {}, s.secret);   // throws unless that listener proves it knows the secret
    let result = null, failed = null, why = null; const readId = hex16();
    if (!granted) failed = 'permission';
    else {
      const t = await activeTab(), handle = storeOf(t?.url);
      if (!handle) failed = 'wrong_tab';      // checked before anything is read
      else {
      lastN = -1; reading = { tabId: t.id };
      screen('reading', { handle }); progress(0, null);
      const [res] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: readShopifyInPage, args: [handle, DAYS, null] });
      const again = await activeTab();
      result = res?.result;
      if (!result?.ok || again?.id !== t.id || storeOf(again?.url) !== handle) { why = result?.why || null; result = null; failed = 'other'; }
      }
    }
    let stuck = false; cancel = { v: false };
    if (!failed) {
      // the tick and "Read ..." show only when Claude has accepted every part; after STUCK_MS without that, screen E
      const timer = new Promise(r => setTimeout(() => r('late'), STUCK_MS()));
      const sent = await Promise.race([sendRows(s, result, readId), timer]);
      if (sent === 'late') stuck = true; else if (!sent) failed = 'other';
    }
    if (stuck) { cancel.v = true; await send(s, { v: 1, source: 'shopify', failed: 'other', read_id: readId }).catch(() => {}); screen('stuck', { text: TEXT.other }); return; }   // the read is cancelled, so Claude never reports a read the panel called not read
    if (failed) {
      const reason = failed === 'permission' ? 'permission' : failed === 'wrong_tab' ? 'wrong_tab' : why === 'too_big' ? 'budget' : 'other';
      await send(s, { v: 1, source: 'shopify', failed: reason }).catch(() => {});
      if (reason === 'permission') screen('refused', { text: TEXT.permission });
      else if (reason === 'wrong_tab') screen('wrongtab', { text: TEXT.wrongTab });
      else if (reason === 'budget') screen('budget', { text: TEXT.budget });
      else screen('failed', { text: TEXT.other });
      return;
    }
    screen('done', { text: `Read ${num(result.rows.length)} Shopify orders from the last ${DAYS} days.` }); $('count').textContent = num(result.rows.length);
  } catch (e) {
    if (e?.message !== 'net') await sess.drop().catch(() => {});     // a timeout keeps the session so the owner can click again
    const gone = e?.message === 'pairing' || e?.message === 'send' || e?.message === 'net';
    screen(gone ? 'connect' : 'failed', { text: gone ? TEXT.connect : TEXT.other });
  }
  finally { reading = null; if (granted) await chrome.permissions.remove({ origins: [SHOP] }).catch(() => {}); await refresh(); }
});
// one ping every 10 s while the panel is open; a 401 means Claude restarted, so the secret is dropped
let netFails = 0;   // the session is dropped when the proof fails, or when three pings in a row cannot reach the listener (it is gone); one timeout is retried
setInterval(async () => { const s = await sess.get(); if (!s) return; try { await signedCall(s.port, '/ping', {}, s.secret); netFails = 0; } catch (e) { if (e?.message === 'net' && ++netFails < 3) return; netFails = 0; await sess.drop(); refresh(); } }, 10_000);
