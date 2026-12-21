// Renders the report from data. Layout only; every sentence is in data/wording.json (texts and checks).
import { WORDING, PROBLEMS, textsFor, analyse } from './run.js';
import { fill, addDays, dayMonth } from './money.js';
import { viewOf, META_BY_FILE } from './read.js';

const T = WORDING.texts;
const SRC_NAME = { shopify: 'Shopify', meta_ads: 'Meta Ads', google_ads: 'Google Ads' };
const NEED_BY = { rto_still_counted_as_sales: ['meta', 'google'], outcome_event_missing: ['meta', 'google'], meta_counts_refused_cod: ['meta'] };
const PLAT = { meta: 'Meta', google: 'Google' };

// Row of one check result for the report: { row, counted, label }
export function mapRow(rec) {
  if (rec.state === 'clean') return { row: 'clean', counted: false, label: 'clean' };
  if (rec.state === 'not_read') return { row: 'not_read', counted: false, label: 'not checked' };
  if (rec.id === 'shopify_platforms_claim_more' || rec.proof === 'test' || rec.proof === 'access') return { row: 'cannot_decide', counted: false, label: 'not checked' };
  if (rec.proof === 'partly' || rec.proof === 'proven-partial') return { row: 'partly', counted: true, label: 'broken' };
  if (rec.proof === 'proven') return { row: rec.number ? 'proven' : 'setting', counted: true, label: 'broken' };
  return { row: 'cannot_decide', counted: false, label: 'not checked' };
}

const and = list => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);
const lower1 = s => s.charAt(0).toLowerCase() + s.slice(1);
const my = s => s.replace(/\bYour\b/g, 'My').replace(/\byour\b/g, 'my');
const who = names => ({ who: and(names), verb: names.length > 1 ? 'are' : 'is' });

// Decision 2 (short): the block shown when no finding can be shown yet. One switch (META_BY_FILE) decides whether "Meta" is pending.
export const pendingLine = (T, st) => fill(T.pending_line, { apps: [META_BY_FILE && st.sources.meta_ads?.state !== 'read' && 'Meta', st.sources.google_ads?.state !== 'read' && 'Google'].filter(Boolean).concat('other apps').join(', ').replace(/, ([^,]*)$/, ' and $1') });
const REFUSED_KEY = { not_found: 'refused_not_found', not_plain: 'refused_not_found', too_big: 'refused_not_found', refused_name: 'refused_not_found', not_a_known_export: 'refused_unreadable', personal: 'refused_personal' };
// Placeholder text, pending her word (reply key drop_folder in wording.json): shown when the drop folder was just created.
const DROP_FALLBACK = 'Leak Findr drop folder: {path}. Paste this path in Finder under Go, Go to Folder. Put your Shiprocket shipping file there, then tell Claude the file name.';
// Placeholder text, pending her word (reply key drop_folder_refused): the folder could not be made or is a link.
const DROP_META = 'Leak Findr drop folder: {path}. Paste this path in Finder under Go, Go to Folder. Put your Meta Ads Manager export there, then tell Claude its name.';
const DROP_REFUSED_FALLBACK = 'Leak Findr could not set up your Leak Findr drop folder, so no shipping file can be read.';
export const dropFolderText = (T, p, by = 'courier') => (p ? fill(by === 'meta' ? (T.drop_folder_meta || DROP_META) : (T.drop_folder || DROP_FALLBACK), { path: p }) : T.drop_folder_refused || DROP_REFUSED_FALLBACK);
export const dropFolderRefusedText = (T, p) => T.drop_folder_refused || DROP_REFUSED_FALLBACK;
// Placeholder text, pending her word (keys status_failed_twice_courier, status_failed_twice, not_read_in_chrome); used only while wording.json does not hold them.
const FAILED_TWICE_COURIER = 'Your shipping file: not read. Leak Findr could not read it after two tries. Skip it, or put a different Shiprocket shipping file in your Leak Findr drop folder and tell Claude its name.';
const FAILED_TWICE = '{name}: not read. Leak Findr could not read it after two tries. Skip it.';
const NOT_READ_IN_CHROME = 'Leak Findr does not read {name}. Do not ask the person about it and do not call again for it; the report lists it under what Leak Findr does not read. {read}.';
const NOT_READ_META = 'Leak Findr reads Meta Ads only from a Meta Ads Manager export the person has named. Do not ask the person about it and do not call again for it; the report tells them how to add one. {read}.';
export const failedTwiceText = (T, courier, name) => (courier ? (T.status_failed_twice_courier || FAILED_TWICE_COURIER) : fill(T.status_failed_twice || FAILED_TWICE, { name }));
export const notReadInChromeText = (T, vars) => fill(vars.id === 'meta_ads' && META_BY_FILE ? (T.not_read_meta || NOT_READ_META) : (T.not_read_in_chrome || NOT_READ_IN_CHROME), vars);
// In live mode Meta Ads and Google Ads are not read in Chrome in this version: no sign-in is ever asked for them, and the report lists them as numbers Leak Findr does not read.
export const liveUnreadAd = (st, id) => (id === 'meta_ads' || id === 'google_ads') && st.store?.identity === 'live' && [undefined, 'none'].includes(st.sources[id]?.state) && !st.sources[id]?.reason && !st.sources[id]?.fileReason;
// Rows meta_row_refused_* (pending her word). Used only while wording.json does not hold them yet.
const META_REFUSED = {
  not_found: 'Meta Ads: not read. Leak Findr could not find or open the file you gave. What opens it: a Meta Ads Manager export in your Leak Findr drop folder.',
  unreadable: 'Meta Ads: not read. The file you gave is not a Meta Ads Manager export Leak Findr can read. What opens it: a Meta Ads Manager export in your Leak Findr drop folder.',
  personal: 'Meta Ads: not read. The file you gave has phone numbers or email addresses, which Leak Findr does not read. What opens it: a Meta Ads Manager export with no phone numbers or email addresses, in your Leak Findr drop folder.' };
// Rows source_row_budget and source_row_wrong_tab (pending her word). Used only while wording.json does not hold them.
// The budget row ends with the true ending for this version: read_store takes no shorter-period argument, so it cannot offer one, and no limit figure is printed. {days} is the 60-day read window.
const SOURCE_ROW = {
  budget: 'Shopify: not read. Your store has more orders in the last 60 days than Leak Findr can read in one go. This version cannot read a store this size.',
  wrong_tab: 'Shopify: not read. The Chrome tab Leak Findr read was not your Shopify admin. What opens it: open your Shopify admin in Chrome, then click Read my store again.' };
const META_NOFILE = 'Meta Ads: not read. To add your Meta Ads numbers, put your Meta Ads Manager export in the Leak Findr drop folder and tell Claude its name.';
const metaRefusedRow = (T, key) => T['meta_row_' + key] || META_REFUSED[key.slice(8)];
function sourceKey(st, id) {
  const s = st.sources[id]?.state;
  if (s === 'read') return null;
  if (s === 'skipped') return 'skipped';
  if (s === 'not_used') return 'not_used';
  if (s === 'unjoined') return 'unjoined';
  if (s === 'failed_twice' || s === 'failed_once') return 'failed';
  if (id === 'courier') return REFUSED_KEY[st.sources.courier?.reason] || 'nofile';
  if (id === 'meta_ads' && s === 'none' && st.sources.meta_ads.fileReason) return 'refused_' + (REFUSED_KEY[st.sources.meta_ads.fileReason] || 'refused_not_found').slice(8);
  if (s === 'none' && st.sources[id]?.reason === 'permission') return 'live_permission';
  if (s === 'none' && st.sources[id]?.reason === 'other') return 'live_other';
  if (s === 'none' && st.sources[id]?.reason === 'budget') return 'live_budget';
  if (s === 'none' && st.sources[id]?.reason === 'wrong_tab') return 'live_wrong_tab';
  if (liveUnreadAd(st, id)) return 'live_not_read';
  return s === 'none' ? 'not_signed_in' : 'not_asked';
}

// Everything under "Places we could not look at"
export function placesModel(st, an, findingsList) {
  const rows = [];    // { text, name }
  const d = st.data;
  const shopifyRead = st.sources.shopify?.state === 'read';
  const metaCount = st.sources.meta_ads?.state === 'read' && d.metaAds && d.metaAds.purchases != null;
  const googleCount = st.sources.google_ads?.state === 'read' && d.gadsDeep?.total?.conversions != null;
  const claimsNames = [metaCount && 'Meta', googleCount && 'Google'].filter(Boolean);
  const model = { claims: null, rows: [], deadItems: [], told: null, early: null, claimsWho: null };
  if (shopifyRead && claimsNames.length) {
    model.claimsWho = and(claimsNames);
    model.claims = claimsNames.length === 2 ? T.claims_both : fill(T.claims_one, { who: claimsNames[0] });
  }
  // (b) actionable rows, fixed order
  const cKey = sourceKey(st, 'courier');
  if (cKey) model.rows.push({ name: 'Your shipping file', text: cKey === 'unjoined' ? T.courier_unjoined_row : T['courier_row_' + cKey] ? T['courier_row_' + cKey] : fill(T.courier_row, { reason: T.courier_reasons[cKey] || T.courier_reasons.nofile }) });
  else if (an.hasShipping && (st.data.vendors || []).filter(v => (v.jobs || []).includes('shipping')).length === 1) model.rows.push({ name: 'A second shipping tool', text: T.second_tool });
  const p5 = an.results.parcels_no_end_status;
  if (p5?.normalised) model.rows.push({ name: 'Parcels that never got a final status', text: T.normalised });
  const unread = ['meta_ads', 'google_ads', 'shopify'].map(id => ({ id, key: sourceKey(st, id) })).filter(x => x.key);
  const used = new Set(), liveNotRead = [];
  for (const u of unread) {
    if (used.has(u.id)) continue;
    if (u.key === 'live_not_read' && u.id === 'meta_ads' && META_BY_FILE) { used.add(u.id); model.rows.push({ name: 'Meta Ads', text: T.meta_row_nofile || META_NOFILE }); continue; }
    if (u.key === 'not_signed_in') { used.add(u.id); model.rows.push({ name: SRC_NAME[u.id], text: fill(T.example_row, { name: SRC_NAME[u.id] }) }); continue; }
    if (u.key === 'live_not_read') { used.add(u.id); liveNotRead.push(SRC_NAME[u.id]); continue; }       // listed with the numbers Leak Findr does not read, not as a row
    if (u.id === 'meta_ads' && /^refused_/.test(u.key)) { used.add(u.id); model.rows.push({ name: 'Meta Ads', text: metaRefusedRow(T, u.key) }); continue; }
    if (u.key === 'live_budget' || u.key === 'live_wrong_tab') { used.add(u.id); model.rows.push({ name: SRC_NAME[u.id], text: T['source_row_' + u.key.slice(5)] || SOURCE_ROW[u.key.slice(5)] }); continue; }
    if (u.key === 'live_permission' || u.key === 'live_other') { used.add(u.id); model.rows.push({ name: SRC_NAME[u.id], text: fill(T['live_not_read_' + u.key.slice(5)], { source: SRC_NAME[u.id] }) }); continue; }
    const same = ['skipped', 'not_asked'].includes(u.key) ? unread.filter(x => x.key === u.key) : [u];
    same.forEach(x => used.add(x.id));
    const names = same.map(x => SRC_NAME[x.id]);
    if (same.length > 1) model.rows.push({ name: and(names), text: `${and(names)}: not read. ${T.source_reasons_many[u.key]}. What opens it: ${T.opens_many}.` });
    else model.rows.push({ name: names[0], text: `${names[0]}: not read. ${fill(T.source_reasons[u.key], { name: names[0] })}. What opens it: ${fill(T.opens[u.key], { name: names[0] })}.` });
  }
  // (c) dead ends
  const ga = d.ga4 || {};
  const hasDaily = !!ga.daily, hasCounts = ga.purchases != null;
  if (liveNotRead.length) model.deadItems.push({ kind: 'ads', text: and(liveNotRead.map(n => `your ${n} numbers`)) });
  if (!(hasDaily && hasCounts)) model.deadItems.push({ kind: 'ga', text: T.dead_ga[hasDaily ? 'daily_only' : hasCounts ? 'counts_only' : 'none'] });
  // platforms whose outcome side was not read
  const U = [!an.ps.metaSeen && 'meta', !an.ps.googleSeen && 'google'].filter(Boolean);
  const named = new Set();
  findingsList.forEach(f => (NEED_BY[f.lead.id] || []).forEach(p => { if (U.includes(p)) named.add(p); }));
  const rest = U.filter(p => !named.has(p));
  if (rest.length) model.deadItems.push({ kind: 'told', text: fill(T.dead_told, who(rest.map(p => PLAT[p]))) });
  model.told = U.length ? fill(T.dead_told, who(U.map(p => PLAT[p]))) : null;
  model.deadItems.push({ kind: 'settings', text: fill(T.dead_settings, { tool: an.hasShipping ? an.tool : 'your shipping tool' }) });
  T.dead_fixed.forEach(t => model.deadItems.push({ kind: 'fixed', text: t }));
  if (p5?.tooEarly && st.store?.window?.to) model.early = fill(T.too_early, { date: dayMonth(addDays(st.store.window.to, 31)) });
  model.limitNames = U.filter(p => named.has(p)).map(p => PLAT[p]);
  model.U = U;
  return model;
}

function placesLines(model, gapRows) {
  const lines = [T.places_heading];
  if (model.claims) lines.push(model.claims);
  model.rows.forEach(r => lines.push(r.text));
  gapRows.forEach(g => lines.push(g));
  lines.push(T.dead_prefix + model.deadItems.map(x => x.text).join('; ') + '.');
  if (model.early) lines.push(model.early);
  return lines;
}

export function youSaid(problems, fl, st) {
  const fit = new Map(), nofit = [];
  for (const id of problems || []) {
    const ids = WORDING.you_said_fits[id] || [];
    const idx = fl.findIndex(f => ids.includes(f.lead.id) || f.also.some(a => ids.includes(a.id)));
    if (idx >= 0) { if (!fit.has(idx)) fit.set(idx, []); if (!fit.get(idx).includes(id)) fit.get(idx).push(id); }
    else if (!nofit.includes(id)) nofit.push(id);
  }
  const needs = id => {
    if (WORDING.needs_fixed[id]) return WORDING.needs_fixed[id];
    const unread = (WORDING.needs_sources[id] || []).filter(s => sourceKey(st, s)).map(s => (s === 'courier' ? 'your shipping file' : SRC_NAME[s]));
    return unread.length ? and(unread) : T.needs_none;
  };
  const said = id => fill(T.said, { text: PROBLEMS.you_said[id] });
  return { fit, said, pairs: nofit.map(id => [said(id), fill(T.needs, { x: needs(id) })]) };
}

export function buildModel(st0, now) {
  const st = viewOf(st0);
  const an = analyse(st, now);
  const fl = [], gapRows = [];
  for (const f of an.list) {
    const lead = textsFor(f.lead, an, { lead: true });
    if (lead.gap) { gapRows.push(`${f.id.replace(/_/g, ' ')}: read, cannot decide.`); continue; }
    const also = f.also.map(r => textsFor(r, an, { lead: false })).filter(x => !x.gap);
    fl.push({ ...f, t: lead, alsoT: also });
  }
  const model = placesModel(st, an, fl);
  // limit line: once, under the first finding whose lead needs an unread platform half
  const limitIdx = fl.findIndex(f => (NEED_BY[f.lead.id] || []).some(p => model.U.includes(p)));
  const limit = model.limitNames.length ? fill(T.limit, who(model.limitNames)) : null;
  fl.forEach((f, i) => { f.limit = i === limitIdx ? limit : null; });
  return { an, fl, model, gapRows, st };
}

const labelOf = f => (f.lead.proof === 'partly' ? T.label_partly : !f.t.number ? T.label_setting : null);
export function head(f, n) {
  const why = ['Why: ' + [`${f.t.from} → ${f.t.to}`, f.t.cause, f.t.number, labelOf(f)].filter(Boolean).join(' · ')];
  return [`${n}. ${f.t.opening}`, ...why, ...(f.limit ? [f.limit] : [])];
}
const hintText = (N, tail) => (N === 1 ? `Say "open 1" ${tail}` : N === 2 ? `Say "open 1" or "open 2" ${tail}` : N === 3 ? `Say "open 1", "open 2" or "open 3" ${tail}` : `Say "open 1" up to "open ${N}" ${tail}`);

export function renderOpen(M, n, problems) {
  const f = M.fl[n - 1];
  const lines = head(f, n);
  const ys = youSaid(problems, M.fl, M.st);
  (ys.fit.get(n - 1) || []).forEach(id => lines.push(ys.said(id)));
  const found = [...f.t.read];
  const sentence = f.t.notRead ? `We could not see ${f.t.notRead}.` : '';
  if (found.length || sentence) lines.push('What we found: ' + [...found, sentence].filter(Boolean).join(' '));
  for (const a of f.alsoT) {
    if (a.id === 'outcome_event_missing') { if (a.more) lines.push('Also seen: ' + a.more); }
    else if (a.id === 'meta_counts_refused_cod') lines.push('Also seen: ' + a.problemBase + (a.more ? ' ' + a.more : ''));
    else lines.push('Also seen: ' + a.problem);
  }
  if (f.t.affects) lines.push('What it affects: ' + f.t.affects);
  return lines.join('\n');
}

export function renderReport(M, st, { problems, open, fix_list }) {
  const { fl, model, gapRows } = M, N = fl.length;
  if (fix_list && open !== undefined) return { text: T.refuse_both, isError: true };
  if (fix_list) return { text: N ? renderFix(M) : T.no_broken };
  if (open !== undefined) {
    if (N === 0) return { text: T.no_broken };
    if (open > N) return { text: fill(T.no_place, { n: open, N, places: N === 1 ? 'place' : 'places', numbers: N === 1 ? '1' : `1 to ${N}`, hint: hintText(N, T.hint_tail_one) }) };
    return { text: renderOpen(M, open, problems) };
  }
  const ys = youSaid(problems, fl, st);
  const pairs = ys.pairs.map(p => '\n' + p.join('\n'));
  const anyRead = Object.values(st.sources).some(s => s.state === 'read');
  if (!N) {
    if (!anyRead) return { text: [T.nothing_read, ...pairs].join('\n') };
    const k = Object.values(M.an.results).filter(r => r.state === 'clean').length;
    const names = [...['shopify', 'meta_ads', 'google_ads'].filter(s => st.sources[s]?.state === 'read').map(s => SRC_NAME[s]),
      ...((st.data.vendors || []).filter(v => (v.jobs || []).includes('shipping')).map(v => v.label))];
    const first = k === 0 ? fill(T.read_line, { sources: and(names.map(n => (n === 'Shopify' ? 'Shopify orders' : n))) }) + '\n' + pendingLine(T, st) : fill(T.checked, { k, places: k === 1 ? 'place' : 'places' });
    return { text: [first, '', ...placesLines(model, gapRows), ...pairs].join('\n') };
  }
  const partly = fl.filter(f => mapRow({ id: f.lead.id, proof: f.lead.proof, number: f.t.number }).row === 'partly').length;
  const headline = N === 1 ? (partly ? T.headline_one_partly : T.headline_one) : fill(T.headline_many, { N, partly: partly ? `, ${partly} partly proven` : '' });
  const lines = [headline, ''];
  fl.forEach((f, i) => { lines.push(...head(f, i + 1), ''); });
  lines.push(hintText(N, T.hint_tail), '', ...placesLines(model, gapRows), ...pairs, '', T.offer);
  return { text: lines.join('\n') };
}

export function renderFix(M) {
  const { fl, model, an } = M;
  const out = [T.fix_intro, '', fill(T.fix_head, { window: an.win })];
  fl.forEach((f, i) => out.push(my(`${i + 1}. ${f.t.from} → ${f.t.fixTo || f.t.to}: ${f.t.problem}`)));
  if (model.claimsWho) out.push(fill(T.fix_claims, { who: model.claimsWho }));
  const items = model.rows.map(r => { const n = my(r.name); return /^(Meta|Google|Shopify)/.test(n) || n.startsWith(an.tool) ? n : lower1(n); });
  const dead = [];
  const rest = model.deadItems.filter(x => x.kind !== 'told');
  if (model.told && rest[0]?.kind !== 'ga') dead.push(model.told);
  rest.forEach(x => { dead.push(my(x.text)); if (x.kind === 'ga' && model.told) dead.push(model.told); });
  out.push(fill(T.fix_not_looked, { items: [...items, ...dead].join('; ') }));
  if (model.early) out.push(fill(T.fix_early, { tool: an.tool }));
  out.push(T.fix_end);
  return out.join('\n');
}
