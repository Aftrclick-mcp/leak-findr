// Leak Findr v0.5 journey: the pieces the guided panel and the leak_findr_next chain need. Plain code, no network, no disk writes.
// Files come from the drop folder (routes 1 and 2) and, only behind LEAK_FINDR_ROUTE3=1 (off until Q5), from the owner's Downloads folder (route 3).
// Every owner-facing sentence here is either her approved wording or marked PROPOSED in the change note.
import fs from 'node:fs';
import path from 'node:path';
import { openDrop, dropDir, homeDir, Refused, readSource, clearSource } from './read.js';
import { parseCsv } from '../vendor/lib/csv.js';
import { findPersonal } from '../vendor/lib/scrubber.js';
import { WORDING, IDS } from './run.js';
import { buildModel, head, youSaid } from './render.js';
import { range, fill } from './money.js';
const W5 = JSON.parse(fs.readFileSync(new URL('../data/wording-v05.json', import.meta.url), 'utf8'));

export const JOURNEY_SOURCES = [
  { id: 'shopify', name: 'Shopify' }, { id: 'meta_ads', name: 'Meta Ads' }, { id: 'courier', name: 'Shipping' },
  { id: 'google_ads', name: 'Google Ads' }, { id: 'google_analytics', name: 'Google Analytics' }, { id: 'tag_manager', name: 'Google Tag Manager' }];
export const NAME_OF = Object.fromEntries(JOURNEY_SOURCES.map(s => [s.id, s.name]));
// The percentage counts real, confirmed reads only: sources read / sources in the journey (six, plus any the owner added), rounded to the nearest whole number (L119: shown with a ~). Skipped sources are not done.
export const percent = (read, total) => (total > 0 ? Math.round((100 * read) / total) : 0);

const ALLOW = /\.(csv|txt|json)$/i;
const clean = (s, n = 60) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// What kind of export a file is, from its own header only. null = not one we know.
export function classifyFile(text, name = '') {
  const head = String(text).slice(0, 6000);
  if (/\.json$/i.test(name) || /^\s*\{/.test(head)) return /"containerVersion"|"exportFormatVersion"/.test(String(text).slice(0, 400000)) ? 'tag_manager' : null;
  const first = head.replace(/^\uFEFF/, '').split(/\r?\n/).find(l => l.trim() && !l.startsWith('#')) || '';
  if (/amount spent/i.test(first)) return 'meta_ads';
  if (/event name/i.test(head) && /event count/i.test(head)) return 'google_analytics';
  if (/order/i.test(first) && /status/i.test(first)) return 'courier';
  return null;
}

// ---- Google Analytics: the Events report CSV, purchase row (count and revenue). Same reading as the engine's ga4FromCsv.
const norm = h => String(h).toLowerCase().replace(/\s+/g, ' ').replace(/[.]/g, '').trim();
const num = v => { const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(n) ? n : 0; };
const ymd = s => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : s);
export function ga4FromText(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  const meta = lines.slice(0, 15).join('\n');
  const at = lines.findIndex(l => !l.startsWith('#') && (h => h.includes('event name') && h.includes('event count'))(parseCsv(l).headers.map(norm)));
  if (at < 0) throw new Refused('unreadable', 'not_a_known_export');
  const t = parseCsv(lines.slice(at).join('\n'));
  const nameCol = t.headers.find(h => norm(h) === 'event name'), countCol = t.headers.find(h => norm(h) === 'event count');
  const revCol = t.headers.find(h => ['purchase revenue', 'total revenue', 'revenue'].includes(norm(h)));
  const row = t.rows.find(r => norm(r[nameCol]) === 'purchase');
  const from = ymd(meta.match(/start date:\s*(\d{8})/i)?.[1] || null), to = ymd(meta.match(/end date:\s*(\d{8})/i)?.[1] || null);
  // Added for the Google Analytics reader (addendum 3): the property name (letters and digits only, 40 at most, so no space, symbol, markup or link survives), the number of event rows,
  // and whether the "# Events: Event name" line is in the first 15 lines. Old callers read only summary and window.
  const property = (meta.match(/^#\s*Property:[ \t]*(.*)$/im)?.[1] || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  const events = t.rows.filter(r => String(r[nameCol] ?? '').trim()).length;
  const header = /^#\s*Events:\s*Event name\s*$/im.test(meta);
  return { summary: { propertyId: null, purchases: row ? num(row[countCol]) : 0, revenue: row && revCol ? num(row[revCol]) : 0, from: 'export' }, window: from && to ? { from, to } : null, property, events, header };
}

// ---- Tag Manager: the container export. Read and list: which tags look like purchase tags. Names are cleaned and capped; nothing is judged.
export function gtmFromText(text) {
  let j; try { j = JSON.parse(text); } catch { throw new Refused('unreadable', 'not_a_known_export'); }
  const tags = j?.containerVersion?.tag;
  if (!Array.isArray(tags)) throw new Refused('unreadable', 'not_a_known_export');
  const purchase = [];
  for (const t of tags.slice(0, 2000)) {
    const params = Object.fromEntries((t.parameter || []).filter(p => p && typeof p.key === 'string').map(p => [p.key, String(p.value ?? '')]));
    const nm = clean(t.name, 60), body = (params.html || '').slice(0, 20000);
    let kind = null;
    if (t.type === 'gaawe' && /^purchase$/i.test(params.eventName || '')) kind = 'Google Analytics purchase';
    else if (t.type === 'awct') kind = 'Google Ads conversion';
    else if (t.type === 'html' && /fbq\(\s*['"]track['"]\s*,\s*['"]Purchase['"]/i.test(body)) kind = 'Meta purchase';
    else if (/purchase|transaction/i.test(nm)) kind = 'named like a purchase tag';
    if (kind && !findPersonal(nm)) purchase.push({ name: nm, kind });
  }
  return { tags: tags.length, purchaseTags: purchase.slice(0, 12) };
}

// ---- Finding and applying a file the owner has sent. Newest first. Never writes. Nothing outside the two named folders is looked at.
const downloadsDir = env => (homeDir(env) ? path.join(homeDir(env), 'Downloads') : null);
function candidates(env, since) {
  const out = [];
  const add = (dir, minMtime) => {
    let names; try { names = fs.readdirSync(dir); } catch { return; }
    for (const n of names) {
      if (!ALLOW.test(n) || n.length > 255 || /[\\/\0]/.test(n)) continue;
      let st; try { st = fs.lstatSync(path.join(dir, n)); } catch { continue; }
      if (!st.isFile() || st.size > 10 * 1024 * 1024 || st.mtimeMs < minMtime) continue;
      out.push({ dir, name: n, mtime: st.mtimeMs });
    }
  };
  try { add(dropDir(env), 0); } catch { /* no HOME */ }
  if (env.LEAK_FINDR_ROUTE3 !== '0' && downloadsDir(env)) add(downloadsDir(env), Date.now() - 30 * 60_000);   // route 3 (ruled ON, main route): the export just downloaded, last 30 minutes only; LEAK_FINDR_ROUTE3=0 turns it off
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 12);
}

// Returns { read: true, line } | { wrong: true } | { none: true } | { refused: message }
export async function pickUp(st, source, env, since) {
  // A read that does not succeed must not wipe what was read before (L86): the state is put back if this attempt fails.
  const snap = { sources: { ...st.sources }, data: { ...st.data }, extra: st.extra };
  const r = await pickUpInner(st, source, env, since);
  if (!r.read) { st.sources = snap.sources; st.data = snap.data; st.extra = snap.extra; }
  return r;
}
async function pickUpInner(st, source, env, since) {
  let wrong = false;
  for (const c of candidates(env, since)) {
    let t;
    try { t = openDrop(c.name, env, 'file', { dir: c.dir, allow: ALLOW }); } catch { continue; }
    const kind = classifyFile(t.text, c.name);
    if (!kind) continue;
    if (kind !== source) { wrong = true; continue; }
    try {
      if (source === 'meta_ads') {
        const r = await readSource(st, 'meta_ads', null, { metaFile: c.name, env, dir: c.dir });
        if (!r.ok) { wrong = true; continue; }
        const w = st.sources.meta_ads.window;
        return { read: true, line: `Read: Meta Ads, ad numbers${w?.from ? ` for ${range(w.from, w.to)}` : ''}.` };     // her wording, L57
      }
      if (source === 'courier') {
        const r = await readSource(st, 'courier', null, { courierFile: c.name, env, dir: c.dir });
        if (!r.ok) { wrong = true; continue; }
        const v = st.data.vendors[0];
        return { read: true, line: `Read: ${v.label}, ${v.rows.length} parcels.` };
      }
      if (source === 'google_analytics') {
        const g = ga4FromText(t.text);
        st.extra = { ...(st.extra || {}), ga4: g.summary };
        if (st.sources.shopify?.state === 'read') st.data.ga4 = g.summary;
        st.sources.google_analytics = { state: 'read', file: t.size, window: g.window };
        return { read: true, line: `Read: Google Analytics, ${g.summary.purchases} purchases${g.window ? ` for ${range(g.window.from, g.window.to)}` : ''}.` };   // PROPOSED shape
      }
      if (source === 'tag_manager') {
        const g = gtmFromText(t.text);
        st.extra = { ...(st.extra || {}), gtm: g };
        st.sources.tag_manager = { state: 'read', file: t.size };
        return { read: true, line: `Read: Google Tag Manager, ${g.tags} tags.` };   // PROPOSED shape
      }
    } catch (e) { if (e instanceof Refused) { if (e.code === 'not_a_known_export') { wrong = true; continue; } return { refused: e.message }; } throw e; }
  }
  return wrong ? { wrong: true } : { none: true };
}

// ---- Google Ads: the Summary page read in Chrome (goals with name, category, primary flag, status, count).
const CAT = { purchase: 'PURCHASE', 'page view': 'PAGE_VIEW', 'add to cart': 'ADD_TO_CART', 'begin checkout': 'BEGIN_CHECKOUT', engagement: 'ENGAGEMENT', 'store visit': 'STORE_VISIT', 'get directions': 'GET_DIRECTIONS', contact: 'CONTACT' };
const BROWSING = ['PAGE_VIEW', 'ADD_TO_CART', 'BEGIN_CHECKOUT', 'ENGAGEMENT', 'STORE_VISIT', 'GET_DIRECTIONS', 'CONTACT'];
export function applyGoogleAds(st, ev) {
  clearSource(st, 'google_ads');
  const actions = ev.goals.map(g => ({ name: clean(g.name, 80), category: CAT[norm(g.category)] || 'DEFAULT', primary: !!g.primary,
    status: /remov/i.test(g.status) ? 'REMOVED' : /hidden|inactive|paused|no recent|unverified/i.test(g.status) ? 'HIDDEN' : 'ENABLED', conversions: Number(g.count) || 0 })).filter(a => a.status !== 'REMOVED');
  const primary = actions.filter(a => a.primary && a.status === 'ENABLED');
  st.data.gads = { customerId: null, actions, primaryPurchase: primary.filter(a => a.category === 'PURCHASE'), primaryBrowsing: primary.filter(a => BROWSING.includes(a.category)), from: 'page' };
  st.data.outcomeGoogle = { actions: actions.map(a => ({ name: a.name, primary: a.primary })) };
  st.sources.google_ads = { state: 'read', live: true, goals: actions.length };
  return { read: true, line: `Read: Google Ads, ${actions.length} goals.` };     // PROPOSED shape; the PRD tile reads "Read. {n} goals."
}

// ---- The audit: which places were checked, in the owner's words, with real counts. PROPOSED labels (the Designer's annex 3.12 examples where they exist). No verdicts.
const LABEL = {
  rto_still_counted_as_sales: ['Shipping parcels and Shopify orders', st => `${(st.data.vendors?.[0]?.rows.length ?? 0)} parcels`],
  outcome_event_missing: ['What Meta and Google are told about returns', st => `${st.data.shopifyRows?.length ?? 0} orders`],
  meta_counts_refused_cod: ['Meta ad numbers and Shopify orders', st => `${st.data.shopifyRows?.length ?? 0} orders`],
  orders_missing_from_shipping: ['Shopify orders and shipping parcels', st => `${st.data.shopifyRows?.length ?? 0} orders`],
  parcels_no_end_status: ['Parcels and their last status', st => `${st.data.vendors?.[0]?.rows.length ?? 0} parcels`],
  shopify_no_meta_tags_on_orders: ['Meta ads and Shopify orders', st => `${st.data.shopifyRows?.length ?? 0} orders`],
  purchase_tracking_collapse: ['Google Analytics purchases and Shopify orders', st => `${st.data.ga4?.purchases ?? 0} purchases`],
  meta_purchase_unheard: ['Meta purchases and Shopify orders', st => `${st.data.shopifyRows?.length ?? 0} orders`],
  google_purchase_unseen: ['Google Analytics purchases and Shopify orders', st => `${st.data.ga4?.purchases ?? 0} purchases`],
  google_ads_browsing_goals: ['Google Ads goals', st => `${st.data.gads?.actions?.length ?? 0} goals`],
  google_ads_no_purchase_goal: ['Google Ads goals', st => `${st.data.gads?.actions?.length ?? 0} goals`],
  shopify_platforms_claim_more: null,
  two_tools_one_job: ['Two shipping tools and one job', st => `${st.data.vendors?.length ?? 0} tools`],
};
export function auditRows(M) {
  const rows = []; const seen = new Set();
  for (const id of IDS) {
    const r = M.an.results[id];
    if (!r || r.state === 'not_run' || !LABEL[id]) continue;
    const [label, count] = LABEL[id];
    if (seen.has(label)) continue;
    seen.add(label);
    rows.push({ id, label, count: count(M.st) });
  }
  const g = M.st.extra?.gtm;
  if (g && M.st.sources.tag_manager?.state === 'read') rows.push({ id: 'gtm_list', label: 'Tag Manager purchase tags', count: `${g.purchaseTags.length} found` });
  return rows;
}

// ---- The report as chat text (always available) and as a page (S3). Plain code; the AI never writes either.
const ASK = 'Do you want aftrclick to fix these?';          // her L44 line, lower case spelling as in wording.json offer
export const MAIL = 'mailto:hello@aftrclick.com?subject=Leak%20Findr%20report';          // empty body on purpose (PRD 5.2, L72)
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function readLine(st, engine = []) {
  const bits = [];
  if (st.sources.shopify?.state === 'read') bits.push(`Shopify ${st.data.shopifyRows?.length ?? 0} orders` + (st.sources.shopify.via === 'screen' ? ', read on screen' + (st.sources.shopify.countChecked ? '' : ', count not confirmed') : ''));      // PROPOSED label; not confirmed = no total (of) was given to check against
  if (st.sources.meta_ads?.state === 'read') bits.push(`Meta ${st.sources.meta_ads.window?.from ? range(st.sources.meta_ads.window.from, st.sources.meta_ads.window.to) : 'ad numbers'}`);
  for (const v of st.data.vendors || []) bits.push(`${v.label} ${v.rows.length} parcels`);
  if (st.sources.google_ads?.state === 'read') bits.push(`Google Ads ${st.sources.google_ads.goals} goals`);
  if (st.sources.google_analytics?.state === 'read') bits.push(`Google Analytics ${st.data.ga4?.purchases ?? st.extra?.ga4?.purchases ?? 0} purchases`);
  if (st.sources.tag_manager?.state === 'read') bits.push(`Tag Manager ${st.extra?.gtm?.tags ?? 0} tags`);
  for (const e of engine) if (e.state === 'read' && st.sources[e.id]?.state !== 'read') bits.push(e.label);      // an engine read shows by its source name only; no new sentence
  return bits.length ? 'Read: ' + bits.join(' · ') : '';      // PROPOSED shape (PRD 5.2 item 2)
}
const PAY_UNKNOWN = 'This read could not see how customers paid, so cash on delivery was not checked.';      // PROPOSED (addendum 2 section 3.2); sits in the report, never before it
// The four sources that have a line of their own in the Not checked block (the drive journey, addendum 3 section 3.4); they are no longer listed under "Skipped for now" there.
const NOT_CHECKED_IDS = ['meta_ads', 'google_ads', 'tag_manager', 'google_analytics'];
export function skippedLine(journey, st, { notChecked } = {}) {
  const ids = new Set([...journey.skipped, ...Object.keys(st?.sources || {}).filter(id => st.sources[id]?.state === 'skipped')]);
  const names = [...ids].filter(id => !(notChecked && NOT_CHECKED_IDS.includes(id))).map(id => NAME_OF[id]).filter(Boolean);
  return names.length ? `Skipped for now: ${names.join(', ')}.` : '';       // PROPOSED (PRD 5.5)
}

// engine: [{ id, label, state, reason }] from the check input (drive core). A read source joins the Read line by name; a not checked source gets one line in the existing "<name>: not checked" shape with its reason code.
export const engineNotChecked =(engine, st) => engine.filter(e => e.state === 'not_checked' && e.reason && e.reason !== 'not_built' && !NOT_CHECKED_IDS.includes(e.id) && st.sources[e.id]?.state !== 'read').map(e => `${e.label}: not checked (${e.reason}).`);
export function reportParts(st0, now, journey, { notChecked, engine = [], readiness = null, seen = null, seenHead = '', codAnswer = null } = {}) {
  const M = buildModel(st0, now), st = M.st, N = M.fl.length;
  const ys = youSaid(journey.problems, M.fl, st);
  const rows = auditRows(M);
  const s = {
    window: M.an.win, read: readLine(st, engine), said: ys.pairs, skipped: skippedLine(journey, st, { notChecked }), notChecked: [...(notChecked ? NOT_CHECKED_IDS.filter(id => st.sources[id]?.state !== 'read').map(id => notChecked[id]).filter(Boolean) : []), ...engineNotChecked(engine, st)], payNote: st.sources.shopify?.state === 'read' && st.data.shopifyAcct?.paymentKnown === false && !codAnswer?.answered ? PAY_UNKNOWN : '', rows, one: !Object.keys(st.sources).some(id => id !== 'shopify' && st.sources[id]?.state === 'read'),
    count: N ? (N === 1 ? WORDING.texts.headline_one : WORDING.texts.headline_many.replace('{N}', N).replace('{partly}', '')) : (rows.length && Object.keys(st.sources).some(id => id !== 'shopify' && st.sources[id]?.state === 'read')) ? fill(W5.checked_places, { k: rows.length }) : W5.only_shopify,
    findings: M.fl.map((f, i) => { const h = head(f, i + 1); return { id: f.id, opening: f.t.opening, why: h[1].replace(/^Why: /, ''), read: readiness?.findingBased && f.t.read.length ? [`${f.t.read[0]} ${readiness.findingBased}`, ...f.t.read.slice(1)] : readiness?.findingBased ? [readiness.findingBased] : f.t.read }; }),      // a finding that rests on a labelled value says so on its own lines (addendum 5, D1b)
    broken: N, hasShopify: st.sources.shopify?.state === 'read' };
  s.saw = seen && seen.length ? seen : null; s.sawHead = seenHead;      // slice A: "What we saw", one block per source that was read; null in a packaged build
  if (readiness) { s.notChecked = readiness.sourceLines; s.sourcesHead = readiness.sourcesHead; s.block = readiness.checkLines.length ? { head: readiness.blockHead, lines: readiness.checkLines, items: readiness.checkItems || null } : null; }      // addendum 5: one line per source replaces the stale not-checked lines; the new checks follow the existing content
  if (N === 1 && M.fl[0].lead.proof !== 'proven') s.count = s.count.replace('.', '') + ', and it is partly proven.';
  return { M, s };
}

export function chatReport(parts, offer) {
  const { s } = parts;
  const L = [];
  L.push(`Your report${s.window ? ' · ' + s.window : ''}`);
  if (s.read) L.push(s.read);
  for (const p of s.said) L.push('', ...p);
  L.push('', s.count, '');
  s.findings.forEach((f, i) => { L.push(`${i + 1}. ${f.opening}`, `Why: ${f.why}`); for (const r of f.read) L.push(`How we checked: ${r}`); if (f.limit) L.push(f.limit); L.push(''); });
  if (!s.one) { L.push('What we checked:'); for (const r of s.rows) L.push(`✓ ${r.label} (${r.count})`); }
  if (s.saw) { L.push('', s.sawHead); for (const b of s.saw) L.push('', `${b.label}:`, ...b.lines.map(x => '- ' + x)); }
  if (s.notChecked?.length) L.push('', ...(s.sourcesHead ? [s.sourcesHead] : []), ...s.notChecked);
  if (s.skipped) L.push('', s.skipped);
  if (s.payNote) L.push('', s.payNote);
  if (s.block) L.push('', s.block.head, ...s.block.lines);
  L.push('', s.broken ? (offer || ASK) : W5.second_look);       // the second line is PROPOSED (PRD 5.2 item 8)
  L.push('Email aftrclick: hello@aftrclick.com');
  return L.join('\n');
}

// One self-contained page: aftrclick look per the annex (ink #15171C, paper #F6F6F3, 2px borders, the rule ending in the red dot). Inline only, no script, no remote file.
export function reportHtml(parts, { storeName, offer } = {}) {
  const { s } = parts;
  const logo = '<span style="font-weight:900;font-size:20px;letter-spacing:-.02em">aftrclick</span>';
  const tile = `<span style="display:inline-grid;place-items:center;width:44px;height:44px;border:2px solid #15171C;border-radius:10px;font-weight:900;font-size:22px">${esc((storeName || 'S').charAt(0).toUpperCase())}</span>`;
  const rule = '<div style="display:flex;align-items:center;margin:14px 0"><div style="flex:1;height:1px;background:#D4D4CD"></div><div style="width:10px;height:10px;border-radius:50%;background:#B8222A"></div></div>';
  const p = (t, st = '') => `<p style="margin:8px 0;${st}">${esc(t)}</p>`;
  const out = [];
  out.push(`<div style="max-width:640px;margin:0 auto;padding:20px;background:#F6F6F3;color:#15171C;font:16px/24px system-ui,'Segoe UI',Roboto,Arial,sans-serif">`);
  out.push(`<div style="display:flex;justify-content:space-between;align-items:center">${logo}<span style="display:flex;gap:10px;align-items:center">${tile}<strong>${esc(storeName || 'Your store')}</strong></span></div>${rule}`);
  out.push(p(`Your report${s.window ? ' · ' + s.window : ''}`, 'font-weight:700'));
  if (s.read) out.push(p(s.read, 'color:#5A5D66;font-size:14px'));
  for (const q of s.said) out.push(...q.map(x => p(x, 'color:#5A5D66;font-size:14px')));
  out.push(p(s.count, 'font-size:24px;line-height:30px;font-weight:900'));
  s.findings.forEach((f, i) => {
    out.push(`<div style="border:2px solid #15171C;border-radius:10px;padding:12px 14px;margin:12px 0;background:#fff"><p style="margin:0 0 6px;font-weight:700">${i + 1}. ${esc(f.opening)}</p><p style="margin:0 0 6px;font-size:14px">Where: ${esc(f.why)}</p>${f.read.map(r => `<p style="margin:0;font-size:14px;color:#5A5D66">How we checked: ${esc(r)}</p>`).join('')}${f.limit ? `<p style="margin:6px 0 0;font-size:14px;color:#5A5D66">${esc(f.limit)}</p>` : ''}</div>`);
  });
  out.push(rule);
  if (!s.one) out.push(p('What we checked', 'font-weight:700'), ...s.rows.map(r => p(`✓ ${r.label} (${r.count})`, 'font-size:14px;margin:2px 0')));
  if (s.saw) out.push(p(s.sawHead, 'font-weight:700'), ...s.saw.flatMap(b => [p(b.label + ':', 'font-size:14px;font-weight:700;margin:8px 0 2px'), ...b.lines.map(x => p(x, 'font-size:14px;margin:2px 0'))]));
  if (s.notChecked?.length) out.push(...(s.sourcesHead ? [p(s.sourcesHead, 'font-size:13px;font-weight:700')] : []), ...s.notChecked.map(x => p(x, 'font-size:13px;color:#5A5D66')));
  if (s.skipped) out.push(p(s.skipped, 'font-size:13px;color:#5A5D66'));
  if (s.payNote) out.push(p(s.payNote, 'font-size:13px;color:#5A5D66'));
  if (s.block) out.push(p(s.block.head, 'font-weight:700'), ...s.block.lines.map(x => p(x, 'font-size:14px;margin:2px 0')));
  out.push(rule, p(s.broken ? (offer || ASK) : W5.second_look, 'font-weight:700'));
  out.push(`<p id="delq" style="margin:20px 0 0;font-weight:700">${esc(W5.delete_ask)}</p>`);
  out.push(`<p><a href="${MAIL}" style="display:inline-block;padding:14px 20px;border:2px solid #15171C;background:#15171C;color:#F6F6F3;font-weight:700;text-decoration:none;border-radius:10px">Email aftrclick</a></p>`);
  out.push(p('hello@aftrclick.com', 'font-size:13px;color:#5A5D66'), '</div>');
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Your Leak Findr report</title></head><body style="margin:0;background:#F6F6F3">' + out.join('\n') + '</body></html>';
}
