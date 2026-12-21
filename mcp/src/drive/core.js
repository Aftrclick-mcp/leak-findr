// Leak Findr v0.5 "the AI drives Chrome": the journey state and every owner-facing line of stage 1. No panel, no code, no pairing.
// The tool never sees Chrome. The AI tells it what it did; the first evidence is the Shopify file found in Downloads (PRD section 3).
// Reads live in this process only. The one thing written to disk is a reduced copy of each picked-up export in the drop folder, removed again by delete.
// Every owner-facing sentence comes from data/wording.json (PRD lines, her lines, REUSE lines or PROPOSED lines listed in the change note).
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { prepareDrop, newState, setStore, applyLive, Refused } from '../read.js';
import { fill, range, isoDay } from '../money.js';
import { orderCounts, leftOutText } from './orders-rule.js';
import { runPhoneWalk } from './phone-walk.js';
import { fetchStoreIdentity, logoReasonWords } from './store-logo.js';
import { PRE_READ, hasQuestion, questionName, questionText, wrongText, evaluate as evaluateAnswer } from './pre-read.js';
import { exportFolders, profileName } from './paths.js';
import { isShopifyOrders, parseOrders, storeHandle, windowFits, expectedWindow, inWindow, reducedCopy, startsLate } from './shopify-file.js';
import { readExport, TOO_BIG, MAX_EXPORT } from './readfile.js';
import { pickUpFiles } from './engine/pickup.js';
import { SIX, NAMES, nextPercent, percentLine, connectedLine } from './progress.js';
import { createLoopback } from './loopback.js';
import { buildReportPage } from './report-page.js';
import { reportProblems } from './report-data.js';
import { reportParts, chatReport } from '../journey.js';
import { shapeProblem, badTopKeys, badFieldNames, normaliseTotals, toRow, MAX_ORDERS } from './shopify-page.js';
import { paymentCounts } from './sources/shopify.js';
import { buildStartPage, readMarker, writeMarker } from './start-box.js';
import { SOURCES, byJourneyKey, byId } from './registry/index.js';
import { loadSource } from './engine/loader.js';
import { createReader } from './engine/reader.js';
import { loadModules } from './engine/modules.js';
import { buildCheckInput } from './engine/input.js';
import { loadThresholds, loadFlags } from './engine/flags.js';
import { runModule, labelsOf } from './registry/contract.js';
import { loadCheckModules } from './engine/checks.js';
import { READINESS, readiness } from './readiness.js';
import { observations, OBS_WORDING } from './observations.js';

export const WORDING = JSON.parse(fs.readFileSync(new URL('./data/wording.json', import.meta.url), 'utf8'));
// Proposed owner-prompt lines live in data/owner-prompts.wording.json: read only when the file is in the source tree; the package excludes *.wording.json, so they are not served.
try { const pr = JSON.parse(fs.readFileSync(new URL('./data/owner-prompts.wording.json', import.meta.url), 'utf8')); for (const k of ['acct_figures', 'acct_ask', 'acct_ask_host', 'acct_ask_own', 'acct_ask_host_own', 'acct_ask_walk', 'acct_ask_host_walk', 'cod_ask_host', 'cod_ask']) if (typeof pr[k] === 'string') WORDING.engine[k] = pr[k]; } catch { /* not in the package: no owner question is served */ }
if (READINESS) { WORDING.engine.refuse_confirmed = READINESS.refuse_confirmed; WORDING.engine.missing_heading = READINESS.missing_heading; if (READINESS.refuse_of_short) WORDING.engine.refuse_of_short = READINESS.refuse_of_short; }      // proposed lines, source tree only
const W = WORDING;
const PROBLEM_IDS = ['rto_cod', 'roas_paper', 'meta_profitable', 'dashboard_mismatch', 'not_enough_orders', 'cant_figure'];
const CHECK_MODULES = await loadCheckModules();
const MODULES = await loadModules();                       // each source's optional file reader, loaded from inside the package
const ENGINE = SOURCES.filter(x => x.reader === 'engine');
const WITH_READER = SOURCES.filter(x => x.reader === 'engine' || (x.engine_pages || []).length);      // a legacy source with engine pages (Shopify payment filters) also gets an engine reader
const FRESH_MS = 30 * 60_000;                           // a file counts only if it was saved in the last 30 minutes (and after the steps were given)
const cleanName = (v, d) => { const t = typeof v === 'string' ? v.replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 40) : ''; return t || d; };

export function toolName(raw) {
  const r = String(raw || '');
  return /claude/i.test(r) ? 'Claude Code' : /codex/i.test(r) ? 'Codex' : cleanName(r, 'your AI tool');
}

// hostPrompt: async ({kind, message}) => { accepted, answered } supplied by the host's own prompt to the owner (spec 3.3), or null where the host has none. sourceDefs and thresholds are for tests only.
export function createDrive({ env = process.env, now = () => Date.now(), platform = process.platform, folders = null, audit = 'default', offer, requireTick = false, strictMarker = false, oneTimeConfirm = false, hostPrompt = null, sourceDefs = null, thresholds = null, flags: flagsArg = null, phoneWalkFn = null, identityFn = null, askFirst = false } = {}) {
  let memory = null;
  let loop = null, report = null, reportOpened = false;
  const journey = { skipped: new Set(), problems: [] };
  let ticked = false, confirmCode = null;
  const applied = new Set();                              // files this tool already read: dir|name|mtime
  const declined = new Set();                             // files the owner passed over by naming the other one: never counted as fresh later
  let screenSteps = false, held = null, refused = new Map();      // on-screen read: steps given for route screen, the unfinished read, refusals per page number
  const chatRoute = env.LEAK_FINDR_CONFIRM_ROUTE === 'chat';      // test switch: skip the host prompt, use the chat route for the account and for cash on delivery
  const shippingHeld = env.LEAK_FINDR_SHIPPING_READ === 'held';      // 21 Dec (L164): she approved the shipping privacy sentence, so shipping is read by default; only an explicit opt-out (LEAK_FINDR_SHIPPING_READ=held) holds it
  const livePrompt = () => (!chatRoute && hostPrompt && (typeof hostPrompt.available !== 'function' || hostPrompt.available()) ? hostPrompt : null);      // a host with no owner-only prompt gives null
  const appliedOnce = new Set();
  const cod = { partly_paid_counts: null, provenance: null, dismissed: false };      // the owner's answer: from the host prompt or, in chat, from cod_ok with its one-time value; never written to a file
  let codAsk = null;                                       // { code, at, handle, from, to, partly }: bound to the read, burns on first use
  const codMarks = new Map();
  const listedBy = {};                                       // per engine source: the names from the latest 'several files' reply
  const defs = {}, readers = {};
  for (const src of WITH_READER) {
    let def = null;
    if (sourceDefs && sourceDefs[src.id]) def = sourceDefs[src.id]; else { const l = loadSource(src.data_file); if (l.ok) def = l.def; }
    defs[src.id] = def;
    readers[src.id] = def ? createReader({ def, now, today: () => isoDay(now()), windowFits, getPrompt: livePrompt, W, onApplied: () => applyEngine(src.id) }) : null;
  }
  const built = id => !!defs[id] && (Object.keys(defs[id].pages).length > 0 || !!defs[id].file?.figures);
  const engineRead = id => { const s = byJourneyKey(id); const r = readers[s?.id]; return s?.reader === 'engine' && !!r && r.confirmed; };
  const ownerAnswers = new Map(), pendingAsk = new Map(), openingSaid = new Set();      // run 3 item 13: per source (journey key) what the owner said before it was read, and the open question's one-time code
  let walkLogoUrl = null, identity = null;      // run 3 item 11: the logo the phone walk saw (a fallback address), and the store's name and logo taken for the report
  let listed = null, shown = 0, stepsAt = 0, copies = [], pinned = null, profile = 'Default', gapOk = false, drop = { state: 'unprepared', path: null };

  const lines = (...l) => l.filter(Boolean).join('\n');
  const win = () => memory?.store?.window || null;
  const winText = () => (win() ? range(win().from, win().to) : (w => range(w.from, w.to))(expectedWindow(isoDay(now()))));
  const isTicked = () => ticked || (ticked = readMarker(env, { strict: strictMarker }));
  const ensureLoop = async () => {
    if (loop) return loop;
    loop = createLoopback();
    loop.route('GET', 'report', () => (report ? { status: 200, body: report.html, headers: { 'content-security-policy': report.csp } } : null), 'report');   // its own token: the start link in the first chat line does not open the report (F4)
    loop.route('GET', 'start', () => { const b = buildStartPage(W, { ticked: isTicked() }); return { status: 200, body: b.html, headers: { 'content-security-policy': b.csp } }; });
    loop.route('POST', 'tick', (req, { body }) => {
      let v; try { v = JSON.parse(body); } catch { return null; }
      if (!v || typeof v.ticked !== 'boolean' || Object.keys(v).length !== 1) return null;
      ticked = v.ticked; writeMarker(env, v.ticked, { strict: strictMarker });
      return { status: 200, type: 'application/json', body: '{"ok":true}' };
    });
    await loop.start();
    return loop;
  };
  const gated = async () => (requireTick && !isTicked() ? fill(W.box_wait, { link: (await ensureLoop()).url('start') }) : null);
  // Called by the reader once the owner confirmed the account: carries what the older checks read into tool memory, and gives the progress lines (memory only; nothing is written to disk).
  function applyEngine(id) {
    const r = readers[id], key = byId(id).journey_key;
    if (byId(id).reader !== 'engine') return '';      // Shopify's payment filter figures join the check input only; the Shopify read and its progress line come from the orders read
    const first = !appliedOnce.has(id); appliedOnce.add(id);
    const L = [];
    if (id === 'google_analytics') {
      const p = r.snapshot().figures?.purchases;
      if (p) {
        if (!memory) { memory = newState(audit); setStore(memory, null); memory.store.identity = 'live'; }
        memory.extra = { ...(memory.extra || {}), ga4: { purchases: p.value, revenue: 0 } };
        memory.data.ga4 = { purchases: p.value, revenue: 0 };
        memory.sources.google_analytics = { state: 'read', window: r.windowOf(), property: r.accountId };
        L.push(fill(W.ga_read, { n: p.value, window: r.windowOf() ? range(r.windowOf().from, r.windowOf().to) : '' }));
      }
    }
    if (report) report.stale = true;
    if (first && SIX.includes(key)) { shown = nextPercent(shown, readIds(), journey.skipped); L.push(W.congrats[key], percentLine(W, shown)); }
    return L.filter(Boolean).join('\n');
  }
  // the store's public address as the walk confirmed it (the store_domain figure)
  const storeDomain = () => { try { const f = readers.store_walk?.observed?.().figures || {}; const dom = v => (typeof v === 'string' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(v) && !/(^|\.)(shopify|shopifycdn|cloudfront|googleapis)\.com$|cdn/i.test(v) ? v : null); return dom(f.store_domain?.value) || dom(f.logo_host?.value) || (pinned && storeWalkRead() ? `${pinned}.myshopify.com` : null); } catch { return null; } };      // critic r1: the address the walk confirmed, else the host the walk saw the logo on, else the confirmed Shopify store's own address (it redirects to the primary domain); never for a store whose walk was not read
  const storeWalkRead = () => { try { const o = readers.store_walk?.observed?.(); return !!o && o.state !== 'none' && Object.keys(o.figures || {}).length > 0; } catch { return false; } };
  const storeNameFromRead = () => { try { const a = readers.store_walk?.accountId; return a ? String(a) : null; } catch { return null; } };
  async function resolveIdentity() {
    const d = storeDomain();
    if (!d) { if (storeWalkRead() && !identity) identity = { name: '', dataUri: null, reason: 'no_address', domain: null }; return; }      // critic r1: say why in What we saw when no address was given
    // the fetch is off under the test runner (so no test reaches a real store) unless a test turns it on or injects identityFn; LEAK_FINDR_LOGO_FETCH=off turns it off for an owner who wants no outside request
    if (!identityFn && (env.LEAK_FINDR_LOGO_FETCH === 'off' || (env.NODE_TEST_CONTEXT && env.LEAK_FINDR_LOGO_FETCH !== 'on'))) return;
    if (identity && identity.domain === d) return;      // one fetch per store per session
    const r = await (identityFn || fetchStoreIdentity)(d, { extraLogoUrl: walkLogoUrl });
    identity = { ...r, domain: d }; if (report) report.stale = true;
  }
  // critic r2: only a real parse or shape failure says the file is wrong (those are decided before this point). An error inside Leak Findr itself says so plainly, asks for no new export, keeps the other sources going, and is logged to stderr.
  const internalFail = e => { try { process.stderr.write(`[leak-findr] read failed inside the tool: ${e && e.stack ? e.stack : e}\n`); } catch { /* none */ } return { text: W.read_problem, ok: false, internal: true }; };
  const readIds = () => SIX.filter(id => memory?.sources?.[id]?.state === 'read' || engineRead(id));

  return {
    prepareDropFolder() { drop = prepareDrop(env); return drop; },
    get hasReport() { return !!report; },
    get memory() { return memory; },
    get journey() { return journey; },
    get shown() { return shown; },
    get copies() { return [...copies]; },

    // ---- J1: the start check (section 3). AI-reported; nothing is read here.
    // J2 first: until the owner has ticked the start box, the line is the box (nothing else starts). Unreachable Chrome still wins (PRD section 3).
    async startCheck({ chrome, admin, app, tool, chrome_profile: prof, box_opened: boxOpened }) {
      profile = profileName(prof);
      if (chrome !== 'ok') return { text: fill(W.start_no_chrome, { tool: toolName(tool) }), stop: true };
      if (requireTick && !isTicked()) {
        const link = (await ensureLoop()).url('start');
        return { text: fill(boxOpened === false ? W.box_blocked : W.box_open, { link }), stop: true, box: true, link };
      }
      if (admin !== 'ok') return { text: fill(W.start_login, { app: cleanName(app, 'Shopify') }), stop: true };
      return { text: W.start_ok, stop: false };
    },

    // ---- the exact steps for one source, with this store's dates once they are known
    async steps({ source, route, answer, answer_code: answerCode }) {
      const wait = await gated(); if (wait) return { text: wait };
      const reg = byJourneyKey(source);
      let framing = '';
      if (askFirst && PRE_READ && reg && hasQuestion(reg.journey_key) && !(reg.id === 'shipping' && shippingHeld)) {      // one question per tool, just before it is read; never all at the start
        const k = reg.journey_key, have = ownerAnswers.get(k);
        if (!have) {
          const p = pendingAsk.get(k);
          if (answer !== undefined) {
            const ev = p && typeof answerCode === 'string' && answerCode === p.code ? evaluateAnswer(k, answer) : { ok: false };
            if (!ev.ok) { const code = crypto.randomBytes(9).toString('base64url'); pendingAsk.set(k, { code }); return { text: lines(wrongText(), questionText(k, code)), ask: true }; }
            pendingAsk.delete(k); ownerAnswers.set(k, ev);
            if (report) report.stale = true;
            if (ev.stop) return { text: ev.notes.join(' ') || W.steps_stopped, stop: true };
            if (!ev.read) { journey.skipped.add(k); if (SIX.includes(k)) { const pct = nextPercent(shown, readIds(), journey.skipped); if (pct !== shown) shown = pct; } return { text: lines(ev.notes.join(' '), W.steps_left_out), skipped: true }; }
          } else { const code = crypto.randomBytes(9).toString('base64url'); pendingAsk.set(k, { code }); return { text: questionText(k, code), ask: true }; }
        } else if (!have.read) return { text: lines(have.notes.join(' '), W.steps_left_out), skipped: !have.stop };
        const done = ownerAnswers.get(k); framing = done?.framed ? W.steps_framed : '';
      }
      if (reg?.id === 'shipping' && shippingHeld) return { text: READINESS ? READINESS.held_privacy : fill(W.engine.not_built, { name: reg.label }) };
      const key = reg ? reg.journey_key : 'other';
      const name = reg ? (NAMES[key] || reg.label) : (NAMES.other || 'your other tool');
      const screen = key === 'shopify' && route === 'screen';
      const eng = reg && reg.reader === 'engine' && built(reg.id);
      let steps = screen ? W.steps_screen : (W.steps[key] || []);
      if (eng) steps = key === 'google_analytics' && route === 'file' ? [...(W.steps[key] || [])] : [...(W.steps_engine[key] || [])];      // round 2 (read failure 16): on-screen steps and export steps are separate; the binding never-click and never-open lists come first
      if (key === 'shopify' && !screen && !eng) steps = [W.steps_screen[2].replace(/^Never click Export\.\s*/, '').replace(/\s*Click nothing except[^.]*\.\s*/, ' ').trim(), ...steps];      // rt1 HO-NC: the file route carries the never-click list too (without the screen route's "never click Export")
      if (eng && READINESS?.steps_list && Object.values(defs[reg.id]?.pages || {}).some(p => p.kind === 'list')) steps = [...steps, READINESS.steps_list, ...(reg.tools.file && READINESS.steps_export ? [READINESS.steps_export] : [])];      // B2: a virtualised list shows fewer rows than its total; proposed AI-facing lines, source tree only
      const body = steps.map((t, i) => `${i + 1}. ${fill(t, { window: winText(), tool: reg?.tools.page.replace(/^leak_findr_read_|_page$/g, '') || '' })}`);
      if (key === 'shopify') { readers.shopify?.steps(); stepsAt = now(); listed = null; held = null; refused = new Map(); screenSteps = screen; }      // a new Shopify steps call drops an unfinished screen read
      if (reg && reg.reader === 'engine') { readers[reg.id]?.steps(); listedBy[reg.id] = null; journey.skipped.delete(key); }      // a new steps call drops a read that waits for the owner
      const tail = key === 'shopify' || eng ? [] : [W.steps_no_reader];
      const openKey = reg?.id === 'shipping' ? 'ship_opening' : key === 'shopify' ? 'shopify_opening' : null;      // L167: the approved counts-only line, said once before the Shopify read and once before the shipping read
      const opening = openKey && !openingSaid.has(openKey) && W[openKey] ? (openingSaid.add(openKey), [W[openKey], '']) : [];
      return { text: lines(...opening, framing, fill(W.steps_head, { name, window: winText() }), ...body, ...tail) };
    },

    // ---- Run 3 item 4: the phone size of the store walk, done by Leak Findr in the owner's own installed browser (see phone-walk.js). The rows go back to the AI to send to the store walk page.
    async phoneWalk({ store }) {
      const wait = await gated(); if (wait) return { text: wait, ok: false };
      const r = await (phoneWalkFn || runPhoneWalk)({ store, env, platform });
      if (r.reason === 'bad_domain') return { text: W.phone_walk.bad_domain, ok: false };
      if (r.reason === 'no_browser') return { text: W.phone_walk.no_browser, ok: false, fallback: true };
      if (r.reason === 'launch_failed' || !r.rows) return { text: fill(W.phone_walk.launch_failed, { browser: r.browser || 'your browser' }), ok: false, fallback: true };
      const out = { rows: r.rows, store_figures: { phone_view: 'emulated_phone', phone_width: r.viewport.width }, events: r.events, tracking_ids: r.tracking_ids };
      const emptied = r.notes?.cart_emptied === 'emptied';
      if (r.logo_url) walkLogoUrl = r.logo_url;
      return { text: lines(fill(W.phone_walk.done, { browser: r.browser, width: r.viewport.width, height: r.viewport.height }), emptied ? W.phone_walk.emptied : W.phone_walk.not_emptied, r.notes?.stopped_at ? fill(W.phone_walk.stopped, { step: r.notes.stopped_at }) : '', W.phone_walk.send, JSON.stringify(out)), ok: true, result: r };
    },

    // ---- J4 and "read my store again" (D10): find the export, check it (D2), read it. A failed read leaves everything as it was (L86).
    async readShopify({ store, from, to, file_name: fileName, full_window: fullWindow }) {
      const wait = await gated(); if (wait) return { text: wait, ok: false };
      const today = isoDay(now());
      const handle = storeHandle(store);
      if (!handle) return { text: W.unknown_store, ok: false };
      if (pinned && pinned !== handle) return { text: W.other_store, ok: false };
      const ew = expectedWindow(today), expected = range(ew.from, ew.to);
      if (!windowFits(today, from, to)) return { text: fill(W.window_args, { window: expected }), ok: false };

      // Pick-up rule R1 (addendum 1, section 2): the tool, not the AI, picks the file. Only .csv files saved (modification time) after the steps call and in the last 30 minutes,
      // directly inside the Chrome download folder and the system Downloads folder. No steps call: nothing is read.
      if (!stepsAt) return { text: W.steps_not_given, ok: false };
      // A file_name is accepted only if it is on the list in the latest "several files" reply.
      if (fileName && !(listed && listed.has(fileName))) return { text: W.not_on_list, ok: false };
      const dirs = folders || exportFolders({ platform, env, profile });
      const since = Math.max(now() - FRESH_MS, stepsAt);      // strictly later than the steps call and than 30 minutes ago
      const { good, flags, others } = pickUpFiles({ dirs, since, fileName, declined, applied, classify: text => {
        if (!isShopifyOrders(text)) return { fail: 'wrong' };
        let rows; try { rows = parseOrders(text); } catch { return { fail: 'broken' }; }
        if (!rows.length) return { fail: 'empty' };
        if (!inWindow(rows, from, to)) return { fail: 'outside' };
        return { ok: true, rows };
      } });
      const { wrong, empty, outside, big, broken } = flags;
      // a file this tool already read is not a rival of the one that came after it (read my store again); with no newer file, the same file is read again
      const fresh = good.filter(g => !g.applied), pool = fresh.length ? fresh : good;
      if (pool.length > 1) { listed = new Set(pool.map(g => g.name)); return { text: fill(W.two_files, { names: pool.map(g => g.name).join(', ') }), ok: false, ask: true }; }
      if (pool.length === 1) {
        const { rows } = pool[0];
        if (fullWindow === true) gapOk = true;
        if (!gapOk && startsLate(rows, from)) return { text: fill(W.gap_ask, { window: expected }), ok: false, ask: true };
        try { const r = await this._apply(rows, handle, from, to, pool[0].name); applied.add(pool[0].key); for (const k of others) declined.add(k); listed = null; return r; } catch (e) { return internalFail(e); }   // F2: the held read is untouched when the new one fails. critic r2: a failure inside Leak Findr is not the owner's file
      }
      const text = big ? fill(W.file_big, { mb: MAX_EXPORT / (1024 * 1024) }) : broken ? W.bad_file : outside ? fill(W.window_file, { window: expected }) : empty ? fill(W.empty_file, { window: expected }) : wrong ? fill(W.wrong_file, { name: 'Shopify' }) : W.not_arrived;
      return { text, ok: false };
    },

    // ---- the file route of every engine source (addendum 4, 3.2): the pick-up rule finds the file, the source's module parses it, the engine validates and holds it. The first read is held
    // until the owner confirms the account (host prompt, else account_ok with the one-time value). The tool cannot see who said yes; the hook log checks that.
    async readEngineFile(id, a = {}) {
      const wait = await gated(); if (wait) return { text: wait, ok: false };
      const r = readers[id], src = byId(id), mod = MODULES[id], nm = src.label;
      if (id === 'shipping' && shippingHeld) return { text: READINESS ? READINESS.held_privacy : fill(W.engine.not_built, { name: nm }), ok: false };
      if (!r || !built(id)) return { text: fill(W.engine.not_built, { name: nm }), ok: false };
      if (a && typeof a === 'object' && Object.keys(a).some(k => k !== 'file_name' && k !== 'account_ok')) return { text: W.engine.refuse_field, ok: false };
      if (a.account_ok !== undefined) { if (a.file_name !== undefined || typeof a.account_ok !== 'string') return { text: W.engine.refuse_field, ok: false }; const x = r.confirm(a.account_ok); return { text: x.text, ok: !!x.ok, ...(x.no ? { no: true } : {}) }; }
      if (!mod) return { text: fill(W.engine.file_no_reader, { name: nm }), ok: false };
      if (!r.stepsAt) return { text: W.engine.refuse_steps, ok: false };
      if (a.file_name && !(listedBy[id] && listedBy[id].has(a.file_name))) return { text: W.not_on_list, ok: false };
      const today = isoDay(now()), ew = expectedWindow(today), expected = range(ew.from, ew.to);
      const dirs = folders || exportFolders({ platform, env, profile });
      const since = Math.max(now() - FRESH_MS, r.stepsAt);
      const { good, flags } = pickUpFiles({ dirs, since, fileName: a.file_name, declined: new Set(), applied: new Set(), allow: mod.extensions || /\.csv$/i,
        classify: text => mod.classify(text, { def: defs[id], today, window: ew, helpers: {} }) });
      if (good.length > 1) { listedBy[id] = new Set(good.map(x => x.name)); return { text: id === 'google_analytics' ? fill(W.ga_two_files, { names: good.map(x => x.name).join(', ') }) : fill(W.engine.two_files, { name: nm, names: good.map(x => x.name).join(', ') }), ok: false, ask: true }; }
      if (good.length === 1) {
        listedBy[id] = null;
        const g = good[0];
        const res = await r.fileRead({ account: g.account, window: g.window, figures: g.figures, lists: g.lists, notes: g.notes });
        return { text: res.text, ok: !!res.ok, ask: !!res.ask };
      }
      const { big, broken, outside, empty, wrong } = flags;
      const k = big ? 'big' : broken ? 'broken' : outside ? 'outside' : empty ? 'empty' : wrong ? 'wrong' : 'not_arrived';
      const gaText = { big: fill(W.file_big, { mb: MAX_EXPORT / (1024 * 1024) }), broken: W.ga_bad, outside: fill(W.ga_window, { window: expected }), empty: fill(W.ga_empty, { window: expected }), wrong: fill(W.wrong_file, { name: nm }), not_arrived: W.ga_not_arrived };
      const text = id === 'google_analytics' || k === 'big' ? gaText[k] : fill(W.engine['file_' + k], { name: nm });
      return { text, ok: false };
    },
    readGoogleAnalytics(a = {}) { return this.readEngineFile('google_analytics', a); },

    // ---- the screen route of every engine source: one page per call, closed shape from the data file
    async readEnginePage(id, a) {
      const wait = await gated(); if (wait) return { text: wait, ok: false };
      const r = readers[id];
      if (id === 'shipping' && shippingHeld) return { text: READINESS ? READINESS.held_privacy : fill(W.engine.not_built, { name: byId(id).label }), ok: false };
      if (!r || !built(id)) return { text: fill(W.engine.not_built, { name: byId(id).label }), ok: false };
      if (a && typeof a === 'object' && !Array.isArray(a) && Object.prototype.hasOwnProperty.call(a, 'partly_paid_is_cod')) return { text: W.engine.refuse_field, ok: false };
      const x = await r.page(a);
      return { text: x.text, ok: !!x.ok, ...(x.ask ? { ask: true } : {}) };
    },

    // The cross-source check input (registry/contract.js), built from the readers and memory.
    checkInput() { return buildCheckInput({ readers, memory, extras: { thresholds: thresholds || loadThresholds(), cod, codMarks, hostPrompt: livePrompt(), skipped: journey.skipped, window: win(), shippingHeld } }); },
    get cod() { return { ...cod, host_prompt: !!livePrompt() }; },
    // cod_ok (alone, on a Shopify tool): the one-time value or "no". Accepted only while a cash-on-delivery ask is outstanding, bound to this source, store, dates and partly paid row count; any use burns it (memo 2b, 2c).
    codAnswer(v) {
      const a = codAsk, no = { text: W.engine.refuse_pending, ok: false };      // a wrong, reused or mismatched value changes nothing (and keeps the ask); success burns it
      const partlyNow = (memory?.data?.shopifyRows || []).filter(r => r.financial === 'partially_paid').length;
      if (!a || typeof v !== 'string') return no;
      if (now() - a.at > 10 * 60_000) { codAsk = null; return no; }
      if (!memory || pinned !== a.handle || win()?.from !== a.from || win()?.to !== a.to || partlyNow !== a.partly) return no;
      if (v !== 'no' && v !== a.code) return no;
      codAsk = null; cod.partly_paid_counts = v !== 'no'; cod.provenance = 'chat';
      if (report) report.stale = true;
      return { text: W.engine.acct_applied, ok: true };
    },
    defOf(id) { return defs[id] || null; },
    reader(id) { return readers[id] || null; },

    // ---- the on-screen route (addendum 2): one page of the Orders list per call. Nothing is applied until last:true is accepted; a refused page changes nothing held.
    async readShopifyPage(a) {
      const wait = await gated(); if (wait) return { text: wait, ok: false };
      if (!stepsAt || !screenSteps) return { text: W.screen_steps_first, ok: false };
      const pageKey = a && Number.isInteger(a.page) ? a.page : 0;
      const refuse = (kind, vars = {}, override = null) => {
        const n = (refused.get(pageKey) || 0) + 1; refused.set(pageKey, n);
        if (n >= 2 && kind !== 'cap') { held = null; screenSteps = false; }      // the same page refused twice stops the read: a new steps call starts it again
        return { text: (override || fill(W['refuse_' + kind], vars)) + (n >= 2 && kind !== 'cap' ? W.refuse_stop : ''), ok: false, refused: kind };
      };
      a = normaliseTotals(a);
      const bad = shapeProblem(a, isoDay(now()));
      if (bad) { const named = bad === 'field' ? badFieldNames(a, isoDay(now())) : []; return refuse(bad, {}, named.length && W.engine.refuse_field_named ? fill(W.engine.refuse_field_named, { fields: named.join('; ') }) : null); }      // B1: names the declared top keys that do not belong here, never a value
      const handle = storeHandle(a.store);
      if (pinned && pinned !== handle) return { text: W.other_store, ok: false };
      const rows = a.rows;
      if (rows.length !== a.shown) return refuse('count', { k: rows.length, x: a.shown });
      const ids = new Set(rows.map(r => r.order));
      const carry = a.page === 1 ? null : held;            // page 1 restarts the read, so nothing held is compared with it
      if (ids.size !== rows.length || (carry && rows.some(r => carry.ids.has(r.order)))) return refuse('dup');
      if (a.page === 1 ? false : !held || a.page !== held.page + 1) return refuse('order', { e: a.page === 1 ? 1 : held ? held.page + 1 : 1 });
      if (carry && (carry.handle !== handle || carry.from !== a.from || carry.to !== a.to)) return refuse('store');
      if (carry && carry.of !== null && a.of !== undefined && a.of !== carry.of) return refuse('of');
      const of = a.of !== undefined ? a.of : (carry ? carry.of : null);
      const hasMethod = 'payment_method' in rows[0];
      if (carry && carry.hasMethod !== hasMethod) return refuse('method');
      const total = (carry ? carry.rows.length : 0) + rows.length;
      if (total > MAX_ORDERS) return refuse('cap');
      if (a.last === true && of !== null && total !== of) return refuse('of_last');
      // accepted
      const next = { handle, from: a.from, to: a.to, page: a.page, of, hasMethod, ids: new Set([...(carry ? carry.ids : []), ...ids]), rows: [...(carry ? carry.rows : []), ...rows.map(r => toRow(r, hasMethod))] };
      refused = new Map();
      if (a.last !== true) { held = next; return { text: fill(W.page_progress, { n: next.rows.length, p: a.page }), ok: true, held: next.rows.length }; }
      try {
        const r = await this._apply(next.rows, handle, a.from, a.to, null, { screen: true, countChecked: of !== null, hasMethod });
        held = null; screenSteps = false;       // the read is applied once; another read starts with a new steps call
        return r;
      } catch (e) { held = null; return internalFail(e); }
    },

    // only reached with a file that passed every check
    async _apply(rows, handle, from, to, fileName, via = null) {
      if (!memory) { memory = newState(audit); setStore(memory, null); memory.store.identity = 'live'; }
      const first = memory.sources.shopify?.state !== 'read';
      await applyLive(memory, 'shopify', { rows, store: handle, window: { from, to } }, env, { keep: true });
      pinned = handle;
      if (via?.screen) Object.assign(memory.sources.shopify, { via: 'screen', countChecked: via.countChecked, hasMethod: !!via.hasMethod });
      this._copyReduced(rows);
      memory.extra = { ...(memory.extra || {}), unmapped_payment: rows.unmapped || 0 };      // counted, never kept: how many orders had payment text that matched no label
      // the file route feeds the engine's file figures (payment filter counts); the owner confirm still comes with the payment_filters page read
      if (!via?.screen && readers.shopify) { try { await readers.shopify.fileRead({ account: null, window: { from, to }, figures: paymentCounts(rows), notes: { unmapped: rows.unmapped || 0 } }, { quiet: true }); } catch { /* the orders read stands */ } }
      // Whether partly paid orders are cash on delivery is asked once, and only when a partly paid order's payment method is not shown (data first, memo 2c). Host table: accept yes or no is the answer (provenance host);
      // decline is a no; cancel or a timeout is "dismissed" (no chat ask); no prompt or an error goes to chat (cod_ok with a one-time value).
      codAsk = null;
      let codText = '';
      const partlyRows = rows.filter(r => r.financial === 'partially_paid');
      if (partlyRows.some(r => r.payment !== 'cod' && r.payment !== 'prepaid') && cod.partly_paid_counts === null && !cod.dismissed) {
        const hp = livePrompt(); let chat = true;
        if (hp && W.engine.cod_ask_host) {
          let a = null; try { a = await hp({ kind: 'cod', message: W.engine.cod_ask_host }); } catch { a = null; }
          const act = a ? (a.action || (a.answered === true ? (a.accepted === true ? 'accept' : 'decline') : null)) : null;
          if (act === 'accept' && a.accepted === true) { cod.partly_paid_counts = true; cod.provenance = 'host'; chat = false; }
          else if (act === 'accept' || act === 'decline') { cod.partly_paid_counts = false; cod.provenance = 'host'; chat = false; }

        }
        if (chat && W.engine.cod_ask) {
          const code = crypto.randomBytes(9).toString('base64url');
          codAsk = { code, at: now(), handle, from, to, partly: partlyRows.length };
          codText = W.engine.cod_ask.replace('{code}', code);
        }
      }
      if (report) report.stale = true;
      const oc = orderCounts(rows);      // run 3 item 3 (critic r1): the reply states the counted number and what was left out, the same figure every card and line uses
      const one = t => t.replace(/^(Read: Shopify, 1) orders/, '$1 order');      // critic r2: never "1 orders"
      const L = via?.screen ? [one(fill(W.read_screen, { n: oc.counted, left: leftOutText(rows) }))] : [one(fill(W.read_shopify, { n: oc.counted, left: leftOutText(rows) })), fill(W.read_file, { name: fileName })];
      if (first) {
        shown = nextPercent(shown, readIds(), journey.skipped);
        L.push(W.congrats.shopify, percentLine(W, shown), fill(W.dates_line, { window: range(from, to) }));
      }
      return { text: lines(...L, codText), ok: true, n: rows.length, counted: oc.counted, first };
    },

    // The drop-folder copy: only the columns the checks use. A newer read replaces the older copy of the same source.
    _copyReduced(rows) {
      try {
        if (drop.state === 'unprepared') drop = prepareDrop(env);
        if (drop.state === 'unavailable' || !drop.path) return;
        const dest = path.join(drop.path, `shopify-${now()}.csv`);
        fs.writeFileSync(dest, reducedCopy(rows), { flag: 'wx', mode: 0o600 });
        for (const old of copies) { try { fs.rmSync(old, { force: true }); } catch { /* already gone */ } }
        copies = [dest];
      } catch { /* a copy that cannot be made is not an error for the read */ }
    },

    // ---- skip (L92). A source already read is never changed by a skip (L86).
    skip({ source }) {
      const reg = byJourneyKey(source);
      if (reg && reg.reader === 'engine') readers[reg.id]?.dropUnconfirmed();      // a skip clears the wait for the owner's answer, never a confirmed read (L86)
      if (!reg || reg.id === 'shopify' || memory?.sources?.[source]?.state === 'read' || (reg.reader === 'engine' && readers[reg.id]?.confirmed)) return { text: '', ok: false };
      journey.skipped.add(source);
      const L = [fill(W.skipped, { apps: NAMES[source] || reg.label })];
      if (SIX.includes(source)) { const p = nextPercent(shown, readIds(), journey.skipped); if (p !== shown) { shown = p; L.push(percentLine(W, p)); } }
      return { text: lines(...L), ok: true };
    },

    // ---- J7: the line before the audit, from what was really read
    connectedLine() { return connectedLine(W, readIds(), journey.skipped); },

    // ---- J8 and section 4: build the report, serve it on 127.0.0.1, give the AI the link
    async openReport({ opened, problems } = {}) {
      // every audit ends with a report: open it when anything was read, not only Shopify (live-read failures, row 8). Unconfirmed and partial reads count: they are shown, labelled.
      const readSomething = memory?.sources?.shopify?.state === 'read' || Object.values(readers).some(r => { try { const v = r?.observed?.(); return !!v && v.state !== 'none'; } catch { return false; } });
      if (!readSomething) return { text: W.report_none, ok: false };
      if (!memory) { memory = newState(audit); setStore(memory, null); memory.store.identity = 'live'; }
      held = null; for (const r of Object.values(readers)) r?.dropUnconfirmed();      // an unfinished screen read, and any engine read nobody confirmed, are dropped at report time; nothing from them is applied
      if (Array.isArray(problems)) journey.problems = problems.filter(p => PROBLEM_IDS.includes(p)).slice(0, 6);
      await ensureLoop();
      await resolveIdentity();
      if (!report || report.stale || Array.isArray(problems)) {
        const b = buildReportPage(memory, now, journey, this._reportOptions());
        report = { html: b.html, csp: b.csp, stale: false, broken: b.broken };
      }
      const link = loop.url('report', 'report');
      if (opened === false) return { text: fill(W.report_blocked, { link }), ok: true, link };
      reportOpened = true;
      return { text: fill(W.report_model, { link, line: W.report_open }), ok: true, link };
    },
    get reportOpened() { return reportOpened; },
    // the report's own inputs: the source lines and the 24 new checks (proposed wording), built from the check input and the flags
    _reportOptions() {
      const input = this.checkInput(), flags = flagsArg || loadFlags();
      const results = flags.served ? CHECK_MODULES.map(m => runModule(m, input, flags)).filter(Boolean) : [];      // the 24 new checks, one result each (memo D1); proposed wording
      const answers = [...ownerAnswers].map(([k, ev]) => { const reg = byJourneyKey(k); return reg ? { id: reg.id, label: reg.label, lines: ev.notes.length ? ev.notes : [fill(W.owner_said_use, { name: questionName(k), said: ev.said.join(', ').toLowerCase() })] } : null; }).filter(Boolean);
      const seen = observations({ readers, defs, memory, answers, labels: Object.fromEntries(SOURCES.map(x => [x.id, x.label])), logo: identity ? (identity.dataUri ? { ok: true } : { ok: false, why: logoReasonWords(identity.reason) }) : null });      // slice A: what each read source kept, printed as "What we saw" (null in a packaged build)
      const rd = readiness({ seen: seen || [], findingLabels: labelsOf({ needs: ['shopify', 'google_analytics'], needs_cod: true }, input), input, results, needsOf: Object.fromEntries(CHECK_MODULES.map(m => [m.id, m.needs])), shippingHeld });
      return { offer, notChecked: W.not_checked, framing: Object.fromEntries([...ownerAnswers].filter(([, e]) => e.framed).map(([k, e]) => [byJourneyKey(k)?.id, e.framed])), storeLogoUrl: identity?.dataUri || null, storeName: identity?.name || storeNameFromRead() || null, readiness: rd, seen, seenHead: OBS_WORDING ? OBS_WORDING.head : '', problems: reportProblems({ readers, memory, today: isoDay(now()) }), shippingHeld, codAnswer: { answered: cod.partly_paid_counts !== null, provenance: cod.provenance }, engine: SOURCES.filter(x => x.reader === 'engine').map(x => { const s = input.sources[x.id]; return { id: x.id, label: x.label, state: s.state, reason: s.reason }; }) };
    },
    // dev only (replay): the check results as run, and the report as chat text
    checkResults() { const input = this.checkInput(), flags = flagsArg || loadFlags(); return { input, flags, results: CHECK_MODULES.map(m => ({ m, r: runModule(m, input, { ...flags, served: true }) })) }; },
    reportText() { return memory ? chatReport(reportParts(memory, now, journey, this._reportOptions()), offer) : ''; },

    // ---- section 5: delete. Memory, the reduced copies this tool made, and the page. Downloads is never touched. Nothing is deleted before the report exists.
    async delete({ confirm, finished, confirm_code: confirmCode_ }) {
      // L144: three states, checked in this order. `finished` is read from the call only and held nowhere.
      const shopifyPending = !!held || (stepsAt > 0 && memory?.sources?.shopify?.state !== 'read');
      // every engine source whose reader is built: steps given and neither read nor skipped, or a read that waits for the owner's answer (a pending ask older than 10 minutes is dead)
      const gaPendingState = ENGINE.some(x => { const r = readers[x.id]; return !!r && built(x.id) && (r.holds() || (r.stepsAt > 0 && !r.confirmed && !journey.skipped.has(x.journey_key) && !r.stopped)); });
      if (!report || report.stale || shopifyPending || gaPendingState) return { text: W.delete_early, done: false };
      const ask = { finish_ask: W.finish_ask, delete_ask: W.delete_ask };
      if (finished !== true) return { text: fill(W.finish_needed, ask), done: false };
      if (oneTimeConfirm) {
        // F3 (T-21): the question carries a one-time value; the confirm call must hand it back. A wrong or missing value is refused and a fresh one is issued.
        if (confirm !== true || !confirmCode || typeof confirmCode_ !== 'string' || confirmCode_ !== confirmCode) {
          confirmCode = crypto.randomBytes(9).toString('base64url');
          return { text: fill(W.delete_refused_code, { ...ask, code: confirmCode }), done: false };
        }
        confirmCode = null;
      } else if (confirm !== true) return { text: fill(W.delete_refused, ask), done: false };
      for (const f of copies) { try { fs.rmSync(f, { force: true }); } catch { /* already gone */ } }
      copies = [];
      ownerAnswers.clear(); pendingAsk.clear(); identity = null; walkLogoUrl = null; held = null; screenSteps = false; refused = new Map(); memory = null; report = null; reportOpened = false; applied.clear(); declined.clear(); confirmCode = null; pinned = null; listed = null; shown = 0; stepsAt = 0; for (const r of Object.values(readers)) r?.drop(); for (const k of Object.keys(listedBy)) listedBy[k] = null; appliedOnce.clear(); cod.partly_paid_counts = null; cod.provenance = null; cod.dismissed = false; codAsk = null; codMarks.clear(); gapOk = false; profile = 'Default';
      journey.skipped.clear(); journey.problems = [];
      if (loop) { const l = loop; loop = null; await l.close(); }
      return { text: W.deleted, done: true };
    },
    async close() { if (loop) { const l = loop; loop = null; await l.close(); } },
  };
}
export { Refused };
