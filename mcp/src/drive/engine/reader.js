// The generic reader engine (addendum 4, section 3): one reader per source, built from its data file. Screen pages arrive one call at a time in a closed shape; a file arrives from the
// pick-up rule through the source's module. Plain code sets every label (never the AI). A refusal is a fixed line that never echoes a value and never names a key the data file does not declare (T-41); a field refusal names every failing declared field, code-known top key and row number. It holds the data unchanged.
// A finished read is HELD until the owner confirms the account (T-43): through the host's own prompt where one exists, else with a one-time value (account_ok), which counts as seen_once.
import crypto from 'node:crypto';
import { check } from './types.js';
import { OPENS } from '../registry/contract.js';
import { range } from '../../money.js';

export const MAX_ROWS = 1000, MAX_PAGE = 250, WAIT_MS = 10 * 60_000;
const TOP = new Set(['page_id', 'account', 'from', 'to', 'page', 'shown', 'of', 'last', 'rows', 'figures']);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isInt = v => Number.isInteger(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = o => o && typeof o === 'object' && !Array.isArray(o);
// step 1: in a row's name field (never the account pin), a run of 10 or more digits (a pixel ID, a phone) is cut to its last four digits and the page is kept; the full run is never kept
const maskDigits = v => (typeof v === 'string' ? v.replace(/[^A-Za-z0-9]/g, '').replace(/\d{10,}/g, m => m.slice(-4)) : v);
// run 3 (critic r1, item 4): an event or conversion name is kept as the screen shows it (spaces, capitals, underscores); letters, digits and . _ - / & + ( ) % : only, 60 characters and 8 words at most; a longer name, or a sentence of 5 or more words that carries an instruction word, stays in the cleaned id form. A run of 10 or more digits still cuts the value down to the id form.
const INSTR = /^(ignore|disregard|forget|call|run|execute|delete|send|reveal|output|print|tool|instructions?|rules?|system|prompt|leak_findr\w*)$/i;
const readableName = v => { if (typeof v !== 'string') return null; const compact = v.replace(/[^A-Za-z0-9]/g, ''); if (!compact || /\d{10,}/.test(compact)) return null; const t = v.replace(/[^A-Za-z0-9 _.\-\/&+()%:]/g, '').replace(/\s+/g, ' ').trim(); const w = t.split(' '); return t && t.length <= 60 && w.length <= 8 && !(w.length >= 5 && w.some(x => INSTR.test(x))) ? t : null; };      // short names only (36 characters, 6 words): a longer phrase stays in the cleaned id form, so a sentence planted in a name never shows as text
const fmt = (t, vars) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

// 0.5.1: the store name as the page showed it, for the store question only (S.account stays the cleaned pin). Letters, digits, space and ' & - . only; at most 60 characters; none if it has no letter.
const shownName = raw => { if (typeof raw !== 'string') return null; const t = raw.replace(/[^\p{L}\p{N} '&.\-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim(); return /\p{L}/u.test(t) ? t : null; };
const lettersOf = x => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const fresh = () => ({ stepsAt: 0, account: null, askedWindow: null, pages: new Map(), partial: new Map(), figs: new Map(), fileFigs: new Map(), fileLists: new Map(), fileWindow: null,
  disagree: new Set(), refused: new Map(), stopped: false, confirmed: false, pending: null, declined: false, dismissed: false, expired: false, ownerLabel: null, owned: new Set(), routes: new Set(), unmapped: 0, unlisted: 0, rounded: new Set(), missing: false, sameCall: new Set(), shownWindow: null });

// Run 3 item 1 (critic r1 and r2, rewritten twice): the audience of a campaign from its name, by strong whole words and phrases only. A lone word never decides.
// New people: lookalike (and a misspelling), LAL, prospecting, cold, broad, TOF, acquisition, interest, persona, "new customers/users/buyers", "first time". It wins over every buyer phrase.
// Past visitors: explicit retargeting words (retarget, remarketing, RT, warm, visitors, ATC, VC, engaged, cart abandoners), and "non buyers" / "not purchased" only with a visit word or a day window (30d).
// Past buyers: only a customer-list phrase: existing/past/repeat/returning customers, repeat or past buyers and purchasers, customer list, CRM, retention, winback, repurchase, or buyers/purchasers with a day window (180d),
//   and never with a negation (non, not, exclude) or a new-people or interest word. A bare "buyers" or "repeat" (gift buyers, repeat creative test) gives no label.
// Two groups of equal rank, or no strong phrase: no label (a wrong label is worse than none).
const NEW_WORDS = new Set(['cold', 'prospecting', 'prospect', 'prospects', 'tof', 'broad', 'acquisition', 'interest', 'interests', 'persona']);
const LAL_WORDS = new Set(['lal', 'lookalike', 'lookalikes', 'lla']);
const WARM_WORDS = new Set(['retarget', 'retargeting', 'retargetting', 'remarketing', 'rt', 'rtg', 'warm', 'visitors', 'atc', 'vc', 'engaged', 'engagers', 'engager', 'abandoners', 'mof', 'bof']);
const CUSTOMER_WORDS = new Set(['customers', 'customer', 'users', 'buyers', 'purchasers', 'shoppers']);
const NEG = new Set(['non', 'not', 'never', 'excl', 'exclude', 'excluding', 'exclusion', 'excludes', 'without', 'didnt', 'dont']);
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
const nearLookalike = t => t.length >= 7 && t.length <= 11 && lev(t, 'lookalike') <= 2;      // a misspelling such as "looaklike"
export function inferAudience(name) {
  if (typeof name !== 'string') return null;
  const toks = name.toLowerCase().replace(/([a-z])([0-9])/g, '$1 $2').replace(/[\u2019']/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const has = set => toks.some(t => set.has(t)), at = (i, set) => i >= 0 && i < toks.length && set.has(toks[i]);
  const isWin = t => /^\d{1,3}d$/.test(t);
  const hasWindow = toks.some((t, i) => isWin(t) || (/^\d{1,3}$/.test(t) && toks[i + 1] === 'd') || (/^\d{1,3}$/.test(t) && toks[i + 1] === 'days'));
  const neg = has(NEG);
  const lal = has(LAL_WORDS) || toks.some(nearLookalike), cold = has(NEW_WORDS);
  const newPeople = toks.some((t, i) => (t === 'new' && at(i + 1, CUSTOMER_WORDS)) || (t === 'first' && toks[i + 1] === 'time'));
  const isNew = lal || cold || newPeople;
  const cart = toks.some((t, i) => (t === 'cart' && (toks[i + 1] === 'abandoners' || toks[i + 1] === 'abandoned')) || (t === 'add' && toks[i + 1] === 'to' && toks[i + 2] === 'cart'));
  const warmWord = has(WARM_WORDS) || cart;
  const buyerNouns = new Set(['buyers', 'buyer', 'purchasers', 'purchaser']);
  const buyerPhrase = !neg && toks.some((t, i) => (
    (['existing', 'past', 'repeat', 'returning', 'previous'].includes(t) && at(i + 1, CUSTOMER_WORDS)) ||
    (t === 'customer' && toks[i + 1] === 'list') || (t === 'customers' && toks[i + 1] === 'list') ||
    (buyerNouns.has(t) && (isWin(toks[i + 1] || '') || (/^\d{1,3}$/.test(toks[i + 1] || '') && toks[i + 2] === 'd') || isWin(toks[i - 1] || ''))) ||
    ['crm', 'retention', 'winback', 'repurchase', 'lapsed', 'reactivation'].includes(t)));
  const negBuyers = toks.some((t, i) => NEG.has(t) && (buyerNouns.has(toks[i + 1]) || ['buy', 'bought', 'purchased', 'purchase'].includes(toks[i + 1]) || (toks[i + 1] === 'did' && toks[i + 2] === 'not') || toks[i + 1] === 'did'));
  if (isNew && warmWord) return null;
  if (isNew) return lal && !cold && !newPeople ? 'Lookalike' : 'Cold';
  if (negBuyers) return warmWord || hasWindow ? 'Warm retargeting' : null;
  if (warmWord && buyerPhrase) return null;
  if (warmWord) return 'Warm retargeting';
  if (buyerPhrase) return 'Repurchase';
  return null;
}
const sameAccount = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();      // an export may lower-case a name the page shows in mixed case
const whereRows = (rows, sr) => (rows && sr.where ? rows.filter(r => r[sr.where.field] === sr.where.equals) : rows);

// Evaluates every second read from scratch. Returns { labels, mismatch, sumMatched }. `mismatch` means two reads that should agree do not.
export function evaluate(def, S, pages = S.pages, figs = S.figs, fileFigs = S.fileFigs, lists = S.fileLists) {
  const labels = {}; let mismatch = false; const sumMatched = new Set(), listMismatch = new Set();
  const val = n => (figs.has(n) ? figs.get(n).value : fileFigs.has(n) ? fileFigs.get(n) : undefined);
  const listRows = pid => (pages.get(pid)?.complete ? pages.get(pid).rows : lists.get(pid) || null);
  for (const p of Object.values(def.pages)) {
    if (p.kind !== 'figures') continue;
    for (const [n, f] of Object.entries(p.figures)) {
      if (!figs.has(n)) continue;
      if (S.disagree.has(n)) { labels[n] = 'disagree'; continue; }
      const mine = figs.get(n).value, sr = f.second_read;
      const cmp = other => (other === undefined ? 'seen_once' : other === mine ? 'matched' : (mismatch = true, 'mismatch'));
      if (sr.kind === 'seen_once') labels[n] = 'seen_once';
      else if (sr.kind === 'owner') labels[n] = S.confirmed && S.owned.has(n) && S.ownerLabel ? S.ownerLabel : 'seen_once';
      else if (sr.kind === 'list_sum') { const rows = whereRows(listRows(sr.page), sr); labels[n] = cmp(rows ? rows.reduce((t, r) => t + (Number(r[sr.field]) || 0), 0) : undefined); }
      else if (sr.kind === 'list_count') { const rows = whereRows(listRows(sr.page), sr); labels[n] = cmp(rows ? rows.length : undefined); }
      else labels[n] = cmp(val(sr.figure));                         // same_as, file_figure
      if (S.sameCall && S.sameCall.has(n) && labels[n] === 'matched') labels[n] = 'seen_once';      // rt1 F2: a figure and its second read typed in one call are one read, not two
    }
  }
  for (const n of fileFigs.keys()) labels[n] = S.disagree.has(n) ? 'disagree' : 'file';
  for (const [pid, p] of Object.entries(def.pages)) if (p.sum_equals) {
    const rows = listRows(pid), fv = fileFigs.get(p.sum_equals.figure);
    // a campaign list held from the screen and from a file must agree in row count and in every money and number column, not only in the purchases sum
    const fr = lists.get(pid), sc = pages.get(pid);
    if (sc?.complete && fr) { const cols = Object.entries(p.fields).filter(([, f]) => ['count', 'num2', 'money'].includes(f.type)).map(([k]) => k), add = (rs, k) => Math.round(rs.reduce((t, x) => t + (Number(x[k]) || 0), 0) * 100) / 100; if (sc.rows.length !== fr.length || cols.some(k => add(sc.rows, k) !== add(fr, k))) { mismatch = true; listMismatch.add(pid); } }
    if (rows && fv !== undefined) { const sum = rows.reduce((t, r) => t + (Number(r[p.sum_equals.field]) || 0), 0); if (sum === fv) sumMatched.add(pid); else { mismatch = true; listMismatch.add(pid); } }
  }
  return { labels, mismatch, sumMatched, listMismatch };
}

export function createReader({ def, now = () => Date.now(), windowFits = () => true, today = () => '', getPrompt = () => null, W, onApplied = () => {} }) {
  let S = fresh();
  const final = new Map();      // run-level owner answers per account pin: kept outside the state that steps, skip and report time rebuild (red-team D3 F1). Only drop() (delete) clears it.
  let lastPin = null;
  // Slice A (L162, L163): what a read held when it was dropped unconfirmed, expired or left partial. Kept for the report's "What we saw" only: never given to a check, never a confirmed figure. Cleared by steps() and drop().
  let kept = { figs: new Map(), lists: new Map(), partial: new Map(), fileFigs: new Map(), fileLists: new Map(), rounded: new Set() };
  const clearKept = () => { kept = { figs: new Map(), lists: new Map(), partial: new Map(), fileFigs: new Map(), fileLists: new Map(), rounded: new Set() }; };
  const stash = () => {
    if (S.declined) return;      // a no from the owner (not my account) keeps nothing
    for (const [n, f] of S.figs) if (!S.confirmed) kept.figs.set(n, f.value);
    for (const [pid, p] of S.pages) if (p.kind === 'list' && p.complete && !S.confirmed) kept.lists.set(pid, p.rows);
    for (const [pid, p] of S.partial) kept.partial.set(pid, { rows: p.rows, of: p.of });
    if (!S.confirmed) { for (const [n, v] of S.fileFigs) kept.fileFigs.set(n, v); for (const [pid, rows] of S.fileLists) kept.fileLists.set(pid, rows); }
  };
  const pinKey = a => (a === null || a === undefined ? '' : String(a).toLowerCase());
  const E = W.engine;
  const R = (kind, extra = {}) => ({ ok: false, refused: kind, text: E['refuse_' + kind] || E.refuse_field, ...extra });
  // A field refusal names every failing field, only from a closed set: the code-known top keys, names the source's data file declares, and row numbers. Never a value, never an undeclared key (T-41).
  const NOT_IN_SCHEMA = 'a field that is not in the schema';
  const fieldText = (items, unknown) => {
    const all = [...items, ...(unknown ? [NOT_IN_SCHEMA] : [])];
    return all.length && E.refuse_field_named ? fmt(E.refuse_field_named, { fields: all.join('; ') }) : E.refuse_field;
  };
  const fieldR = (items, unknown) => R('field', { text: fieldText(items, unknown) });
  const refuse = (kind, key, base) => {
    const n = (S.refused.get(key) || 0) + 1; S.refused.set(key, n);
    const text = base || E['refuse_' + kind] || E.refuse_field;
    if (n >= 2) { S.stopped = true; return R(kind, { text: text + E.refuse_stop, stopped: true }); }
    return R(kind, { text });
  };
  const windowItem = p => p.window === 'asked' ? 'from and to (both dates as YYYY-MM-DD, from not after to)'
    : p.window === 'shown' ? `from and to (both exactly ${p.window_labels.map(l => '"' + l + '"').join(' or ')})` : 'from and to (both the word none)';
  const windowOf = (p, a) => {
    if (p.window === 'asked') return typeof a.from === 'string' && typeof a.to === 'string' && DAY.test(a.from) && DAY.test(a.to) && a.from <= a.to && windowFits(today(), a.from, a.to) ? { from: a.from, to: a.to } : null;
    if (p.window === 'shown') return a.from === a.to && typeof a.from === 'string' && p.window_labels.includes(a.from) ? { from: a.from, to: a.to } : null;
    return a.from === 'none' && a.to === 'none' ? { from: 'none', to: 'none' } : null;
  };
  // Both return { out, fails, unknown }: `fails` are declared names or row numbers (never a value), `unknown` is true when an undeclared key was sent (never named). out is set only when nothing failed.
  const MAX_NAMED_ROWS = 10;
  const typedRows = (p, rows, prefix = '') => {
    const out = [], fails = []; let unknown = false;
    rows.forEach((r, i) => {
      if (!plain(r)) { fails.push(`${prefix}row ${i + 1}`); return; }
      for (const k of Object.keys(r)) if (!own(p.fields, k)) unknown = true;
      const row = {}, bad = [];
      for (const [n, f] of Object.entries(p.fields)) {
        if (!own(r, n)) {
          if (f.fallback_from && own(r, f.fallback_from)) { const c0 = check(f.type, r[f.fallback_from], {}); if (c0.ok) { row[n] = c0.v; row[n + '_is_' + f.fallback_from] = true; continue; } }      // run 3 item 2: the one conversion column the table shows stands in, flagged, so the AI never copies it
          if (f.infer_from_name) { const nameField = Object.keys(p.fields)[0], g = own(r, nameField) ? inferAudience(r[nameField]) : null; if (g && own(def.enums, f.enum) && def.enums[f.enum].includes(g)) { row[n] = g; row[n + '_from_name'] = true; continue; } }      // run 3 item 1: an audience the AI did not send is read from the campaign name by code (never guessed when the name points two ways)
          if (!f.optional) bad.push(n); continue;
        }
        let c = check(f.type, f.type === 'id' ? maskDigits(r[n]) : r[n], { members: f.enum ? def.enums[f.enum] : null, rounded: !!f.rounded_ok });
        if (!c.ok && f.type === 'enum' && def.enums[f.enum].includes('Other') && typeof r[n] === 'string') { c = { ok: true, v: 'Other' }; S.unlisted++; }      // step 1: a word not on the closed list is kept as Other (never the word itself), counted
        if (c.ok && f.readable && f.type === 'id') { const rn = readableName(r[n]); if (rn && rn.replace(/[^A-Za-z0-9]/g, '').slice(0, 40) === c.v) c = { ok: true, v: rn }; }      // run 3: the name as seen, only when it cleans to the very same id
        if (!c.ok) { bad.push(n); continue; }
        row[n] = c.v;
      }
      if (bad.length) fails.push(`${prefix}row ${i + 1}: ${bad.join(', ')}`);
      out.push(row);
    });
    if (fails.length > MAX_NAMED_ROWS) { const more = fails.length - MAX_NAMED_ROWS; fails.length = MAX_NAMED_ROWS; fails.push(`${more} more rows`); }
    return { out: fails.length || unknown ? null : out, fails, unknown };
  };
  const typedFigures = (figDefs, obj) => {
    const out = {}, fails = []; let unknown = false;
    for (const [n, v] of Object.entries(obj)) {
      if (!own(figDefs, n)) {
        const home = Object.entries(def.pages).find(([, q]) => q.figures && own(q.figures, n));      // declared in this source's data file, on another page: named with that page_id (the name is declared, the value is never echoed)
        if (home) fails.push(`${n} belongs to page_id ${home[0]}`); else unknown = true;
        continue;
      }
      const f = figDefs[n]; let c = check(f.type, f.type === 'id' ? maskDigits(v) : v, { members: f.enum ? def.enums[f.enum] : null });
      if (!c.ok && f.type === 'enum' && def.enums[f.enum].includes('Other') && typeof v === 'string') { c = { ok: true, v: 'Other' }; S.unlisted++; }
      if (!c.ok) { fails.push(n); continue; }
      out[n] = c.v;
    }
    return { out: fails.length || unknown ? null : out, fails, unknown };
  };

  const askText = () => {
    const owners = [...S.figs.entries()].filter(([n]) => ownerFig(n)).slice(0, 3).map(([n, f]) => `${n.replace(/_/g, ' ')}: ${f.value}`);
    const acct = '';      // an account id is never echoed in a reply, digits-only or not (T-41)
    // {when} is never empty (rt1 F8): the asked dates, the file's own dates, the page's shown label, or "as it shows today"
    const asked = S.askedWindow && S.askedWindow.from !== 'none' ? S.askedWindow : null;
    const w = S.fileWindow && !asked ? `for the file's dates, ${range(S.fileWindow.from, S.fileWindow.to)}` : asked ? `for ${range(asked.from, asked.to)}` : S.shownWindow ? `for ${S.shownWindow.from} to ${S.shownWindow.to}` : 'as it shows today';
    return { acct, w, owners };
  };
  const ownerFig = n => { for (const p of Object.values(def.pages)) if (p.figures && own(p.figures, n)) return p.figures[n].second_read.kind === 'owner' || p.figures[n].owner === true; return false; };
  const newOwners = () => [...S.figs.keys()].some(n => ownerFig(n) && !S.owned.has(n));
  const complete = () => [...S.pages.values()].some(p => p.complete) || S.fileFigs.size > 0 || S.fileLists.size > 0;

  async function maybeAsk() {
    if ((S.pending && now() - S.pending.at <= WAIT_MS) || S.declined || S.dismissed || !complete() || (S.confirmed && !newOwners())) return null;      // a confirmed read asks again only for owner figures that arrived on a later page
    if (!E.acct_ask || !E.acct_ask_host) return null;      // the owner question is proposed wording and is not in the package: nothing is asked, nothing is confirmed
    const pk = pinKey(S.account); lastPin = pk;
    const t = final.get(pk);
    if (t && !S.confirmed) {      // an answer is final per source and account pin: no second ask (red-team D3 F1)
      if (t.kind === 'yes') { S.confirmed = true; S.ownerLabel = t.label; S.owned = new Set([...S.figs.keys()].filter(ownerFig)); const more = onApplied(); return { applied: true, text: E.acct_applied + (more ? '\n' + more : '') }; }
      S = { ...fresh(), stepsAt: S.stepsAt, declined: t.kind === 'declined', dismissed: t.kind === 'dismissed', expired: t.kind === 'expired' }; return { applied: false, text: E.acct_declined };
    }
    const { acct, w, owners } = askText();
    const vars = { name: def.label, account: def.account?.label || 'account', number: acct, window: w, when: w, figures: owners.length ? ' ' + fmt(E.acct_figures, { list: owners.join('; ') }) : '' };
    // 22 Dec (walk fix 2 and 3): the question reads like a person. The store walk names the domain walked (the store_domain figure, or "this" when not yet sent) and the store name shown;
    // a source whose label already ends in "store" (Shopify store) never gets "your store's Shopify store". Other sources keep the original wording.
    const walkQ = def.source === 'store_walk' && E.acct_ask_walk && E.acct_ask_host_walk, ownQ = !walkQ && /\bstore$/i.test(def.account?.label || '') && E.acct_ask_own && E.acct_ask_host_own;
    const dom = S.figs.get('store_domain')?.value;
    if (walkQ) {
      vars.domain = dom || 'this';
      // the page's own name for the store is added only when it says something the domain does not (never "yourstorecom", never "Store")
      const sh = S.accountShown, sl = lettersOf(sh), dl = lettersOf(dom), first = lettersOf(String(dom || '').replace(/^www\./i, '').split('.')[0]);
      vars.named = sh && sl && sl !== 'store' && sl !== dl && sl !== first ? ` Its own page calls it "${sh}".` : '';
    }
    const askT = walkQ ? E.acct_ask_walk : ownQ ? E.acct_ask_own : E.acct_ask, hostT = walkQ ? E.acct_ask_host_walk : ownQ ? E.acct_ask_host_own : E.acct_ask_host;
    const hostPrompt = getPrompt();
    if (hostPrompt) {
      let ans = null; try { ans = await hostPrompt({ kind: 'account', message: fmt(hostT, vars) }); } catch { ans = null; }
      // Host table (memo 2b): accept+yes confirms; accept+no and decline are a "no"; cancel is dismissed and a timeout is expired (neither goes to chat); no prompt or an error uses the chat route.
      const action = ans ? (ans.action || (ans.accepted === true ? 'accept' : 'decline')) : null;
      if (action === 'accept' && ans.accepted === true) { S.confirmed = true; S.ownerLabel = 'owner'; S.owned = new Set([...S.figs.keys()].filter(ownerFig)); final.set(pk, { kind: 'yes', label: 'owner' }); const more = onApplied(); return { applied: true, text: E.acct_applied + (more ? '\n' + more : '') }; }
      // round 2 (read failures 5, 11): a host that cancels or times out its own prompt (Claude Code does) is not the owner saying no: the question goes to chat. Only an answered no is a no.
      if (action === 'accept' || action === 'decline') {
        const kind = 'declined';
        final.set(pk, { kind });
        if (kind !== 'declined') stash();      // a dismissed or timed-out question keeps what was read, as unconfirmed
        if (S.confirmed) return { applied: false, text: E.acct_declined };      // the earlier confirmed read stands; the new owner figures stay seen_once
        S = { ...fresh(), stepsAt: S.stepsAt, declined: kind === 'declined', dismissed: kind === 'dismissed', expired: kind === 'expired' }; return { applied: false, text: E.acct_declined };
      }
    }
    const code = crypto.randomBytes(9).toString('base64url');
    S.pending = { code, at: now(), pin: pk, codes: new Set([...(S.pending && S.pending.pin === pk ? (S.pending.codes || [S.pending.code]) : []), code]) };      // run 3 item 10: an answer to an earlier code of the same question is still the answer to the current one
    return { applied: false, ask: true, text: fmt(askT, { ...vars, code }) };
  }

  const api = {
    steps() { const keep = S.stepsAt; clearKept(); S = fresh(); S.stepsAt = now() || keep || 1; },
    get stepsAt() { return S.stepsAt; },
    get stopped() { return S.stopped; },
    get confirmed() { return S.confirmed; },
    get accountId() { return S.account; },                  // the cleaned id: tool memory only, never in a reply (T-41)
    windowOf() { return S.fileWindow || S.askedWindow; },
    dropUnconfirmed() { stash(); if (!S.confirmed && S.pending) return; if (!S.confirmed) { const k = S.stepsAt; S = { ...fresh(), stepsAt: k, stopped: S.stopped, declined: S.declined, dismissed: S.dismissed, expired: S.expired }; } else S.partial.clear(); },      // a refusal, a no, a dismissal and an expiry survive the report-time drop: the report says what happened
    get pendingAsk() { return !!S.pending && now() - S.pending.at <= WAIT_MS; },
    holds() { return S.partial.size > 0 || (!!S.pending && now() - S.pending.at <= WAIT_MS); },
    drop() { S = fresh(); final.clear(); lastPin = null; clearKept(); },

    // account_ok: the one-time value from the ask, or the word no. Nothing else is accepted with it (T-43).
    confirm(v) {
      // round 2 (read failures 1, 2, 11, 12): the owner's answer is accepted whenever it comes in the same session while the question is pending; a late answer no longer wipes the read. A wrong value is refused and the question stays (three wrong values drop it, keeping the read as unconfirmed).
      const p = S.pending;
      if (!p) return { ok: false, refused: 'pending', text: E.refuse_pending };
      if (v === 'no') { S.pending = null; final.set(p.pin, { kind: 'declined' }); lastPin = p.pin; if (S.confirmed) return { ok: false, no: true, text: E.acct_declined }; S = { ...fresh(), stepsAt: S.stepsAt, declined: true }; return { ok: false, no: true, text: E.acct_declined }; }
      if (typeof v !== 'string' || !(v === p.code || (p.codes && p.codes.has(v)))) { p.bad = (p.bad || 0) + 1; if (p.bad >= 3) { S.pending = null; stash(); if (!S.confirmed) S = { ...fresh(), stepsAt: S.stepsAt }; } return { ok: false, refused: 'pending', text: E.refuse_pending }; }
      S.pending = null; S.expired = false; S.dismissed = false;
      S.confirmed = true; S.ownerLabel = 'owner_unverified'; S.owned = new Set([...S.figs.keys()].filter(ownerFig)); final.set(p.pin, { kind: 'yes', label: 'owner_unverified' }); lastPin = p.pin;
      const more = onApplied();
      return { ok: true, applied: true, text: E.acct_applied + (more ? '\n' + more : '') };
    },

    async page(a) {
      if (S.stopped) return R('stop');
      if (!S.stepsAt) return R('steps');
      if (!plain(a)) return R('field');
      if (own(a, 'account_ok')) return Object.keys(a).length === 1 ? api.confirm(a.account_ok) : R('field');
      const unknownTop = Object.keys(a).some(k => !TOP.has(k));
      if (typeof a.page_id !== 'string' || !own(def.pages, a.page_id)) {
        if (unknownTop) return fieldR(['page_id'], true);      // page_id is named only as a key, never its value
        return typeof a.page_id === 'string' && /^[a-z0-9_]{1,40}$/.test(a.page_id) ? R('built') : fieldR(['page_id']);
      }
      const pid = a.page_id, p = def.pages[pid], key = `${pid}:${isInt(a.page) ? a.page : 0}`;
      // every failing top key and field, collected so one refusal names them all
      const fails = [];
      const acc = check('id', a.account); if (!acc.ok) fails.push('account');
      const win = windowOf(p, a); if (!win) fails.push(windowItem(p));
      if (!isInt(a.page) || a.page < 1 || a.page > 1000) fails.push('page');
      if (!isInt(a.shown) || a.shown < 1 || a.shown > MAX_PAGE) fails.push('shown');
      if (a.of !== undefined && (!isInt(a.of) || a.of < 1 || a.of > 1e6)) fails.push('of');
      if (a.last !== undefined && typeof a.last !== 'boolean') fails.push('last');
      // the page body: its shape (which of rows / figures this page takes), then its typed fields
      const bodyShape = [];
      if (p.kind === 'figures') {
        if (own(a, 'rows')) bodyShape.push('rows');
        if (!plain(a.figures)) bodyShape.push('figures');
        if (a.page !== 1 && !fails.includes('page')) bodyShape.push('page');
        // round 2 (read failure 14): a figures page is one page, so last defaults to true; only a non-boolean last is refused (it is already in `fails`)
        if (a.of !== undefined && !fails.includes('of')) bodyShape.push('of');
      } else {
        if (own(a, 'figures')) bodyShape.push('figures');
        if (!Array.isArray(a.rows) || a.rows.length < 1 || a.rows.length > MAX_PAGE) bodyShape.push('rows');
      }
      const bodyOk = p.kind === 'figures' ? plain(a.figures) && Object.keys(a.figures).length >= 1 : Array.isArray(a.rows) && a.rows.length >= 1 && a.rows.length <= MAX_PAGE;
      const bodyTyped = () => !bodyOk ? { fails: [], unknown: false } : p.kind === 'figures' ? typedFigures(p.figures, a.figures) : typedRows(p, a.rows);
      if (unknownTop || fails.length) {
        const t = bodyTyped();
        const items = [...fails, ...bodyShape.filter(x => !fails.includes(x)), ...t.fails];
        return unknownTop ? fieldR(items, true) : refuse('field', key, fieldText(items, t.unknown));
      }
      const bad = (items = [], unknown = false) => refuse('field', key, fieldText(items, unknown));
      if (S.account !== null && !sameAccount(S.account, acc.v)) return refuse('account', key);
      if (p.window === 'asked' && S.askedWindow && (S.askedWindow.from !== win.from || S.askedWindow.to !== win.to)) return refuse('account', key);
      const prev = S.pages.get(pid);
      if (prev && prev.window && (prev.window.from !== win.from || prev.window.to !== win.to)) return refuse('account', key);

      if (p.kind === 'figures') {
        if (bodyShape.length) return bad(bodyShape);
        if (Object.keys(a.figures).length < 1) return refuse('count', key);
        const ft = typedFigures(p.figures, a.figures); if (!ft.out) return bad(ft.fails, ft.unknown);
        const f = ft.out;
        for (const [n, v] of Object.entries(f)) if (S.figs.has(n) && S.figs.get(n).value !== v) S.disagree.add(n);      // step 1: two different values for one figure are both kept as seen, the latest value shown, labelled disagree (never a headline)
        const figs = new Map(S.figs); for (const [n, v] of Object.entries(f)) figs.set(n, { value: v, page: pid });
        S.figs = figs; S.account = acc.v; S.accountShown = shownName(a.account); if (p.window === 'asked') S.askedWindow = win; if (p.window === 'shown') S.shownWindow = win;
        for (const n of Object.keys(f)) { const sr = p.figures[n].second_read; if (sr.kind === 'same_as' && own(f, sr.figure)) { S.sameCall.add(n); S.sameCall.add(sr.figure); } }
        S.pages.set(pid, { kind: 'figures', complete: true, window: win }); S.routes.add('screen'); S.refused.delete(key);
        const q = await maybeAsk();
        return { ok: true, held: Object.keys(f).length, ...(q ? { text: q.text, ask: !!q.ask, applied: q.applied } : { text: fmt(E.page_progress, { n: Object.keys(f).length, p: 1 }) }) };
      }

      // list page
      // rt1 F1: after the owner confirms, a later call cannot replace confirmed list rows. Run 3 (item 2): a list that was read only in part is not confirmed rows; its next page is
      // still accepted until the list reaches its stated total, so a second page is never refused with "already read and confirmed". Only a complete list is closed.
      if (S.confirmed && S.pages.get(pid)?.complete) return R('confirmed');
      if (bodyShape.length) return bad(bodyShape);
      const rt = typedRows(p, a.rows); if (!rt.out) return bad(rt.fails, rt.unknown);
      const rows = rt.out;
      if (Object.entries(p.fields).some(([k, fd]) => fd.rounded_ok && a.rows.some(r => typeof r[k] === 'string'))) { S.rounded.add(pid); kept.rounded.add(pid); }      // round 2: rounded as shown
      const carry = a.page === 1 ? null : S.partial.get(pid);
      if (a.page !== 1 && (!carry || a.page !== carry.page + 1)) return refuse('order', key);
      if (carry && (carry.from !== win.from || carry.to !== win.to)) return refuse('account', key);
      if (carry && carry.of !== null && a.of !== undefined && a.of !== carry.of) return refuse('of', key);
      const of = a.of !== undefined ? a.of : (carry ? carry.of : null);
      const all = [...(carry ? carry.rows : []), ...rows];
      const keyField = Object.keys(p.fields)[0], seenKeys = new Set();      // a row's first field is its key: the same key twice in one read is refused whole
      // step 1: a row whose key was already read is left out (the first one stays) and counted; more than MAX_ROWS rows keep the first MAX_ROWS, labelled partial
      for (let i = 0; i < all.length; i++) { const k = JSON.stringify(all[i][keyField]); if (seenKeys.has(k)) { all.splice(i, 1); i--; S.dupLeft = (S.dupLeft || 0) + 1; } else seenKeys.add(k); }
      let capped = false; if (all.length > MAX_ROWS) { all.length = MAX_ROWS; capped = true; }
      const last = a.last === true || (a.last === undefined && a.page === 1 && of !== null && all.length === of);      // round 2 (read failure 14): a single-page list that reaches its own total is last

      const ofText = E.refuse_of_last + (E.refuse_of_named ? fmt(E.refuse_of_named, { fields: 'of' }) : '');      // names the field only (closed set), never a value
      // step 1: rows that do not reach the total (or pass it) are kept and labelled partial; a missing required total is kept without the count match
      void ofText;
      const short = (last && of !== null && all.length !== of) || capped;
      if (!last || short) { S.partial.set(pid, { page: a.page, rows: all, of, from: win.from, to: win.to }); S.account = acc.v; S.accountShown = shownName(a.account); if (p.window === 'asked') S.askedWindow = win; if (p.window === 'shown') S.shownWindow = win; S.refused.delete(key); return { ok: true, held: all.length, text: short && of !== null && all.length < of && E.page_short_of ? fmt(E.page_short_of, { n: all.length, of, next: a.page + 1 }) : short && E.page_short ? fmt(E.page_short, { n: all.length }) : fmt(E.page_progress, { n: all.length, p: a.page }) }; }
      const pages = new Map(S.pages); pages.set(pid, { kind: 'list', complete: true, rows: all, totalMatched: of !== null, window: win });
      S.pages = pages; S.partial.delete(pid); S.account = acc.v; S.accountShown = shownName(a.account); if (p.window === 'asked') S.askedWindow = win; if (p.window === 'shown') S.shownWindow = win; S.routes.add('screen'); S.refused.delete(key);
      const q = await maybeAsk();
      if (S.confirmed && !q) onApplied();      // a list finished after the owner's yes joins the confirmed read: the report is rebuilt
      return { ok: true, held: all.length, ...(q ? { text: q.text, ask: !!q.ask, applied: q.applied } : { text: fmt(E.page_progress, { n: all.length, p: a.page }) }) };
    },

    // A file the pick-up rule found and the source's module parsed. Everything is validated again against the data file's own types here.
    async fileRead(payload, { quiet = false } = {}) {      // quiet: hold the figures without asking (the legacy Shopify file route; the ask comes with the payment_filters read)
      if (S.stopped) return R('stop');
      if (!plain(payload)) return R('field');
      // a file with no account name is accepted with account null (the owner confirm is still required); a name that is given must pass the id type and match the pin
      const noName = payload.account === undefined || payload.account === null || payload.account === '';
      const acc = noName ? { ok: true, v: null } : check('id', payload.account); if (!acc.ok) return fieldR(['account']);
      if (acc.v !== null && S.account !== null && !sameAccount(S.account, acc.v)) return R('account');
      if (S.confirmed && (S.fileFigs.size || S.fileLists.size)) return R('confirmed');      // after the owner confirms, a second file cannot replace the confirmed figures or lists; a fresh steps call and a fresh ask come first (same rule as the screen route)
      const ff = def.file?.figures || {};
      const ft = typedFigures(ff, payload.figures || {}); if (!ft.out) return fieldR(ft.fails, ft.unknown);
      const figures = ft.out;
      const lists = new Map();
      for (const [pid, rows] of Object.entries(payload.lists || {})) {
        if (!own(def.pages, pid) || def.pages[pid].kind !== 'list' || !Array.isArray(rows) || rows.length > MAX_ROWS) return R('field');
        const t = typedRows(def.pages[pid], rows, `${pid} `); if (!t.out) return fieldR(t.fails, t.unknown);
        lists.set(pid, t.out);
      }
      const fileFigs = new Map(S.fileFigs); for (const [n, v] of Object.entries(figures)) fileFigs.set(n, v);
      const fl = new Map(S.fileLists); for (const [pid, t] of lists) fl.set(pid, t);
      S.fileFigs = fileFigs; S.fileLists = fl; if (acc.v !== null) S.account = acc.v; S.routes.add('file'); S.unmapped += Number(payload.notes?.unmapped) || 0; if (Array.isArray(payload.notes?.missing) && payload.notes.missing.length) S.missing = true;
      if (payload.window && DAY.test(payload.window.from || '') && DAY.test(payload.window.to || '')) S.fileWindow = { from: payload.window.from, to: payload.window.to };
      const q = quiet ? null : await maybeAsk();
      return { ok: true, ...(q ? { text: q.text, ask: !!q.ask, applied: q.applied } : { text: E.file_read }) };
    },

    // Slice A: everything this source's reader kept, each with its label, for the "What we saw" section. Never feeds a check. { state: 'confirmed' | 'unconfirmed' | 'none', figures: {n: {value, label}}, lists: {pid: {rows, label, n, of}} }
    // Labels: a confirmed read keeps the label it earned (seen_once, matched, file, owner, owner_unverified); anything the owner never confirmed is 'unconfirmed'; a list not read to its end is 'partial' (n rows of `of`, or of null).
    observed() {
      const out = { state: 'none', figures: {}, lists: {} };
      const listLabel = l => (l.mismatch ? 'mismatch' : S.ownerLabel === 'owner_unverified' ? 'seen_once' : l.via === 'file' ? 'file' : l.total_matched ? 'matched' : 'seen_once');      // run 3: a page read on screen is not the owner's answer; a chat yes on the account is carried by the source's own confirm line, not by every row
      if (S.confirmed && !S.stopped) {
        const snap = api.snapshot();
        if (snap.state === 'read') {
          out.state = 'confirmed';
          for (const [n, f] of Object.entries(snap.figures)) out.figures[n] = { value: f.value, label: f.cross };
          for (const [pid, l] of Object.entries(snap.lists)) out.lists[pid] = { rows: l.rows.map(({ cross, ...r }) => r), label: listLabel(l), n: l.rows.length, of: l.rows.length };
        }
      } else if (!S.declined) {
        const U = 'unconfirmed', has = () => Object.keys(out.figures).length || Object.keys(out.lists).length;
        for (const [n, f] of S.figs) out.figures[n] = { value: f.value, label: U };
        for (const [n, v] of S.fileFigs) out.figures[n] = { value: v, label: U };
        for (const [pid, p] of S.pages) if (p.kind === 'list' && p.complete) out.lists[pid] = { rows: p.rows, label: U, n: p.rows.length, of: p.rows.length };
        for (const [pid, rows] of S.fileLists) if (!out.lists[pid]) out.lists[pid] = { rows, label: U, n: rows.length, of: rows.length };
        if (has() || kept.figs.size || kept.lists.size || kept.fileFigs.size || kept.fileLists.size || kept.partial.size) out.state = 'unconfirmed';
      }
      if (out.state !== 'confirmed' && S.declined) return out;
      const addKept = () => {
        for (const [n, v] of [...kept.figs, ...kept.fileFigs]) if (!out.figures[n]) out.figures[n] = { value: v, label: 'unconfirmed' };
        for (const [pid, rows] of [...kept.lists, ...kept.fileLists]) if (!out.lists[pid]) out.lists[pid] = { rows, label: 'unconfirmed', n: rows.length, of: rows.length };
      };
      if (out.state !== 'confirmed') addKept();
      const parts = new Map([...kept.partial, ...[...S.partial].map(([pid, p]) => [pid, { rows: p.rows, of: p.of }])]);
      for (const [pid, p] of parts) {
        if (out.lists[pid]) continue;      // a complete read of the same list wins
        out.lists[pid] = { rows: p.rows, label: 'partial', n: p.rows.length, of: p.of };
        if (out.state === 'none') out.state = 'unconfirmed';
      }
      // round 2 (problem analysis): the window every kept figure and list was read for, as {from,to}. out.window is the whole source; out.windows[name] is per figure name or page id.
      const winOf = w => (w && w.from !== undefined ? { from: w.from, to: w.to } : null);
      out.window = winOf(S.askedWindow || S.shownWindow || S.fileWindow); out.windows = {};
      for (const [pid, p] of S.pages) { const w = winOf(p.window); if (!w) continue; if (p.kind === 'list') out.windows[pid] = w; else for (const n of Object.keys(def.pages[pid]?.figures || {})) out.windows[n] = w; }
      for (const [pid, p] of [...kept.partial, ...S.partial]) if (p && p.from !== undefined && !out.windows[pid]) out.windows[pid] = { from: p.from, to: p.to };
      if (S.fileWindow) for (const n of [...Object.keys(out.figures), ...Object.keys(out.lists)]) if (!out.windows[n]) out.windows[n] = winOf(S.fileWindow);
      if (out.window) for (const n of [...Object.keys(out.figures), ...Object.keys(out.lists)]) if (!out.windows[n]) out.windows[n] = out.window;
      for (const pid of Object.keys(out.lists)) if (S.rounded.has(pid) || kept.rounded.has(pid)) out.lists[pid].rounded = true;
      return out;
    },

    // What the check input sees (confirmed reads only).
    snapshot() {
      const base = { account: def.account ? { label: def.account.label, pinned: true } : null, figures: {}, lists: {}, route: null, passes: false };
      if (!Object.keys(def.pages).length && !def.file?.figures) return { ...base, state: 'not_checked', reason: 'not_built' };
      if (S.stopped) return { ...base, state: 'not_checked', reason: 'refused_twice' };
      if (S.declined) return { ...base, state: 'not_checked', reason: 'owner_declined' };
      if (S.dismissed) return { ...base, state: 'not_checked', reason: 'prompt_dismissed' };
      if (S.expired && !S.confirmed) return { ...base, state: 'not_checked', reason: 'expired' };
      const ft = !S.confirmed ? final.get(S.account !== null ? pinKey(S.account) : lastPin) : null;      // a no or a dismissal stays after steps or a report-time drop
      if (ft && ft.kind !== 'yes') return { ...base, state: 'not_checked', reason: ft.kind === 'declined' ? 'owner_declined' : ft.kind === 'dismissed' ? 'prompt_dismissed' : 'expired' };
      if (!S.stepsAt) return { ...base, state: 'not_started', reason: 'not_started' };
      if (!S.confirmed) return { ...base, state: 'not_checked', reason: complete() ? 'not_started' : 'no_file' };
      const ev = evaluate(def, S);
      const un = S.ownerLabel === 'owner_unverified';      // run 3 (item 7): a chat yes on the account is not the owner's answer about the data: list rows read on screen are labelled seen_once (still opening no check, rt1 F3); only a figure the owner gave is labelled as the owner's answer, and the check lines keep the account-confirmed-in-chat note
      const figures = {};
      for (const [n, f] of S.figs) figures[n] = { value: f.value, cross: ev.labels[n] || 'seen_once', page: f.page };      // owner figures carry owner_unverified by their own rule; a figure cross-checked by code keeps matched, and the source label below still reaches every line
      for (const [n, v] of S.fileFigs) figures[n] = { value: v, cross: ev.labels[n] || 'file', page: 'file' };
      const mark = rows => (un ? rows.map(r => ({ ...r, cross: 'seen_once' })) : rows);
      const lists = {};
      for (const [pid, p] of S.pages) if (p.kind === 'list') lists[pid] = { rows: mark(p.rows), total_matched: (p.totalMatched || ev.sumMatched.has(pid)) && !ev.listMismatch.has(pid), mismatch: ev.listMismatch.has(pid), via: 'screen', window: p.window, rounded: S.rounded.has(pid) };      // step 1 kept a screen list that disagrees with its file; it must not count as matched (it used to be refused)
      for (const [pid, rows] of S.fileLists) if (!lists[pid]) lists[pid] = { rows: mark(rows), total_matched: true, via: 'file', window: S.fileWindow };
      const h = def.headline;
      const passes = !!h && (h.figure ? !!figures[h.figure] && OPENS.has(figures[h.figure].cross) : !!lists[h.list] && lists[h.list].total_matched);
      const counts = { pages: S.pages.size, rows: Object.values(lists).reduce((t, l) => t + l.rows.length, 0), figures: S.figs.size + S.fileFigs.size };
      return { ...base, state: 'read', reason: null, route: S.routes.size === 2 ? 'both' : [...S.routes][0] || null, passes, figures, lists, unmapped: S.unmapped, labels: un ? ['owner_unverified'] : [], confidence: S.ownerLabel, counts, confirm: S.ownerLabel, missing_columns: S.missing };
    },
  };
  return api;
}
