#!/usr/bin/env node
// Leak Findr MCP server: two tools, local first. `createServer({ env, now })` returns an unconnected SDK server;
// running this file starts stdio. Reads no network. The only thing it writes to disk is the drop folder, made once at startup; it reads only the fixture folder and ~/.leak-findr/drop/.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { SOURCES, NAMES, META_BY_FILE, Refused, prepareDrop, dropDir, newState, fixtureFor, setStore, readSource, clearSource, courierCounts, applyLive } from './read.js';
import { createBridge } from './bridge.js';
import { pendingLine, buildModel, renderReport, dropFolderText, dropFolderRefusedText, failedTwiceText, notReadInChromeText, liveUnreadAd } from './render.js';
import { WORDING } from './run.js';
import { fill, range } from './money.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOLS = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'data', 'tools.json'), 'utf8'));
const T = WORDING.texts;

const src = z.enum(['shopify', 'meta_ads', 'google_ads', 'courier']);
const SCHEMAS = {
  leak_findr_read_store: z.object({ sources: z.array(src).max(4).optional(), skip: z.array(src).max(4).optional(),
    not_used: z.array(z.enum(['meta_ads', 'google_ads'])).max(2).optional(), courier_file_path: z.string().max(255).optional(), ...(META_BY_FILE ? { meta_file_path: z.string().max(255).optional() } : {}) }).strict(),
  leak_findr_get_report: z.object({ problems: z.array(z.enum(['rto_cod', 'roas_paper', 'meta_profitable', 'dashboard_mismatch', 'not_enough_orders', 'cant_figure'])).max(6).optional(),
    open: z.number().int().min(1).max(100000).optional(), fix_list: z.boolean().optional() }).strict(),
};

const EXAMPLE_LINE = 'This is the example store, not your store.';
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });
const refusal = (tool, what) => text(fill(T.oversize, { tool, what }), true);

// Plain-code size check on the raw arguments, BEFORE zod sees them (zod < 4.6.6 spends memory on huge arrays even with .max()).
function tooBig(args) {
  if (args === undefined || args === null) return null;
  if (typeof args !== 'object' || Array.isArray(args)) return 'the arguments must be an object';
  const keys = Object.keys(args);
  if (keys.length > 8) return 'too many arguments';
  for (const k of keys) if (k.length > 40) return 'an argument name is too long';
  for (const k of keys) {
    const v = args[k];
    if (Array.isArray(v)) { if (v.length > 12) return `${k.slice(0, 40)} has too many items`; for (const x of v) if (typeof x === 'string' && x.length > 64) return `${k.slice(0, 40)} has an item that is too long`; }
    else if (typeof v === 'string' && v.length > (k === 'courier_file_path' || k === 'meta_file_path' ? 255 : 1024)) return `${k.slice(0, 40)} is too long`;
  }
  if (JSON.stringify(args).length > 4096) return 'the arguments are too large';
  return null;
}

// The version has one source: package.json (the extension build and the .mcpb read it from there too).
const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export function createServer({ env = process.env, now = () => Date.now(), bridge: injected = null } = {}) {
  const server = new Server({ name: 'leak-findr', version: VERSION }, { capabilities: { tools: {} } });
  const audit = env.LEAK_FINDR_AUDIT || 'default';
  let memory = null;       // reads live in this process only : nothing is saved to disk, a restart starts empty
  const reportState = () => memory;
  // Live mode (the owner's Chrome): on when LEAK_FINDR_BRIDGE=1 or a bridge is injected, and no example folder is named.
  const bridge = injected || (env.LEAK_FINDR_BRIDGE === '1' && env.LEAK_FINDR_FIXTURE === undefined ? createBridge({ now }) : null);
  const live = !!bridge && env.LEAK_FINDR_FIXTURE === undefined;
  let shown = null, waits = 0, consumed = 0, reportSeq = 0;      // the code string on screen, and how many waiting answers this read has had
  let drop = { state: 'unprepared', path: null };            // the drop folder is made once at startup, by prepareDropFolder(), never by a tool call
  server.prepareDropFolder = () => { drop = prepareDrop(env); return drop; };
  // The folder-path line prints only when the shipping file is asked for by file WITHOUT a file name and is not read yet. A named file (found or not) never prints it.
  const asksByFile = a => {
    // Meta by file asked for by name with no file name: the same folder line, worded for the Meta Ads Manager export
    if (META_BY_FILE && a.sources?.includes('meta_ads') && !a.meta_file_path && !(a.skip || []).includes('meta_ads') && memory?.sources?.meta_ads?.state !== 'read' && !a.sources.includes('courier')) return 'meta';
    if (a.courier_file_path || (a.sources && !a.sources.includes('courier')) || (a.skip || []).includes('courier')) return false;
    if (!a.sources && memory?.sources?.shopify?.state !== 'read') return false;      // a plain "check my store" shows the code first, nothing else
    return memory?.sources?.courier?.state !== 'read' ? 'courier' : false;
  };
  const WAIT_MS = Number(env.LEAK_FINDR_WAIT_MS ?? 25000), MAX_WAITS = 24;
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const name = req.params.name;
    const schema = SCHEMAS[name];
    if (!schema) return text(`MCP error -32602: Tool ${name} not found`, true);
    const big = tooBig(req.params.arguments);
    if (big) return refusal(name, big);
    const parsed = schema.safeParse(req.params.arguments ?? {});
    if (!parsed.success) return text(`MCP error -32602: Input validation error: Invalid arguments for tool ${name}: ${parsed.error.issues.slice(0, 5).map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`, true);
    try {
      const r = name === 'leak_findr_read_store' ? await readStore(parsed.data, extra) : await getReport(parsed.data);
      // asking for the courier or Meta by file without a file name: say where the drop folder is (made at startup; no tool call writes anything)
      const by = name === 'leak_findr_read_store' && live && !r.isError ? asksByFile(parsed.data) : false;
      if (by) r.content.push({ type: 'text', text: drop.state === 'unavailable' ? dropFolderRefusedText(T, drop.path) : dropFolderText(T, drop.path || dropDir(env), by) });
      return r;
    } catch (e) {
      if (e instanceof Refused) return text(e.message, true);
      return text('Something went wrong inside Leak Findr. Ref LF-0100.', true);
    }
  });

  async function readStore(a, extra) {
    const fx = live ? null : fixtureFor(env);
    // a new session or a different store starts empty
    // a changed example folder (real path or any file content) starts every source empty; with the same identity a single-source retry keeps the others
    const identity = live ? 'live' : fx ? fx.identity : null;
    if (!memory || (memory.store?.identity || null) !== identity) memory = newState(audit);
    const st = memory;
    setStore(st, fx);
    if (live && !st.store.identity) st.store.identity = 'live';
    const skip = new Set(a.skip || []), notUsed = new Set(a.not_used || []);
    const wanted = a.sources ? [...a.sources] : [...SOURCES];
    if (a.courier_file_path && !wanted.includes('courier')) wanted.push('courier');
    if (a.meta_file_path && !wanted.includes('meta_ads')) wanted.push('meta_ads');
    const token = extra?._meta?.progressToken;
    let tick = 0;
    const progress = async message => {
      if (token === undefined) return;
      await extra.sendNotification({ method: 'notifications/progress', params: { progressToken: token, progress: ++tick, message } });
    };
    for (const id of skip) { clearSource(st, id); st.sources[id] = { state: 'skipped' }; }
    for (const id of notUsed) { clearSource(st, id); st.sources[id] = { state: 'not_used' }; }
    if (live) {
      const lr = await liveShopify(st, wanted.includes('shopify') && !skip.has('shopify') && !notUsed.has('shopify'), progress);
      if (lr) return lr;
    }
    let firstFail = null;
    const asked = [];
    for (const id of SOURCES) {
      if (!wanted.includes(id) || skip.has(id) || notUsed.has(id)) continue;
      if (live && (id === 'google_ads' || (id === 'meta_ads' && !a.meta_file_path)) && !a.sources) continue;   // a plain check never asks for what this version cannot read in Chrome
      if (live && id === 'shopify') { asked.push(id); continue; }
      asked.push(id);
      const r = await readSource(st, id, fx, { courierFile: a.courier_file_path, metaFile: a.meta_file_path, env });
      if (r.failedNow && r.first && !firstFail) firstFail = id;
      if (r.ok) {   // only counts of things really read
        if (id === 'shopify') await progress(`Shopify: ${st.data.shopifyRows.length} orders`);
        else if (id === 'courier') for (const c of courierCounts(st)) await progress(`${c.label}: ${c.parcels} parcels`);
      }
    }
    const readIds = SOURCES.filter(s => st.sources[s]?.state === 'read');
    if (firstFail) {
      const n = firstFail === 'courier' ? 'Your shipping file could not be read.' : `The ${NAMES[firstFail]} page did not load.`;
      const label = firstFail === 'courier' ? 'your shipping file' : NAMES[firstFail];
      return text(`${n} Retry once in 30 seconds with sources ["${firstFail}"]. If it fails again, stop retrying; it counts as failed twice, and leak_findr_get_report will list ${label} under places it could not look at. Ref LF-000${SOURCES.indexOf(firstFail) + 1}.`);
    }
    const missing = asked.find(id => id !== 'courier' && st.sources[id]?.state === 'none' && !st.sources[id]?.reason);
    const liveAd = live && asked.find(id => liveUnreadAd(st, id) && !st.sources[id]?.fileReason);
    if (liveAd) {
      const names = readIds.map(s => (s === 'courier' ? ((st.data.vendors || [])[0]?.label || 'your shipping file') : NAMES[s]));
      const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
      return text(notReadInChromeText(T, { name: NAMES[liveAd], id: liveAd, read: names.length ? `${list} ${names.length > 1 ? 'were' : 'was'} read` : 'Nothing has been read yet' }));
    }
    if (missing && !live && readIds.length) {
      const names = readIds.map(s => (s === 'courier' ? ((st.data.vendors || [])[0]?.label || 'your shipping file') : NAMES[s]));
      const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
      return text(fill(T.example_missing, { name: NAMES[missing], read: `${list} ${names.length > 1 ? 'were' : 'was'} read` }));
    }
    return text((st.store?.example ? EXAMPLE_LINE + '\n' : '') + statusText(st));
  }

  // Live Shopify read through the local connection. Returns a tool result when the call must end here (code shown, waiting, gave up), else null.
  async function liveShopify(st, asked, progress) {
    if (!asked) return null;
    const have = () => bridge.source('shopify');
    const note = () => (bridge.takeReuseNotice() ? '\n' + T.bridge_reuse_notice : '');
    let b = have();
    // a read this call already used is not read again: the owner clicks Read again for a new one
    if (b && b.seq <= consumed) { bridge.forget('shopify'); clearSource(st, 'shopify'); delete st.sources.shopify; b = null; }
    const take = async () => { b = have(); if (!b) return false; consumed = b.seq; await applyLive(st, 'shopify', b, env); waits = 0; await progress(`Shopify: ${st.data.shopifyRows?.length || 0} orders`); return true; };
    if (b) { await take(); return null; }
    if (!bridge.paired) {
      if (!bridge.pairingOpen() || !shown) shown = (await bridge.startPairing()).string;
      return text(fill(T.bridge_code, { code: shown }) + note());
    }
    if (st.sources.shopify?.state === 'read') return null;
    const until = Date.now() + WAIT_MS;
    while (Date.now() < until && !have()) await sleep(Math.min(200, Math.max(10, WAIT_MS / 50)));
    if (await take()) return null;
    if (!bridge.panelAlive() || ++waits > MAX_WAITS) { waits = 0; return text(T.bridge_gave_up); }
    return text(fill(T.bridge_waiting, { read: bridge.partsSeen('shopify') ? 'some of your Shopify orders' : 'nothing yet' }) + note());
  }

  function statusText(st) {
    const w = st.store?.window;
    const win = w?.from ? `orders ${range(w.from, w.to)}` : 'orders';
    const anyRead = SOURCES.some(s => st.sources[s]?.state === 'read');
    const lines = [anyRead && st.store?.name ? `Leak Findr status. ${st.store.name}, ${win}.` : `Leak Findr status. ${win.charAt(0).toUpperCase() + win.slice(1)}.`];
    const unread = [];
    let read = 0, skipped = 0, notUsed = 0, notRead = 0;
    for (const id of SOURCES) {
      const s = st.sources[id]?.state;
      if (!s || liveUnreadAd(st, id)) continue;
      const nm = NAMES[id];
      if (s === 'read') {
        read++;
        if (id === 'shopify') lines.push(SOURCES.every(x => x === 'shopify' || st.sources[x]?.state !== 'read') ? fill(T.read_line, { sources: 'Shopify orders' }) + '. ' + pendingLine(T, st) : `Read: Shopify, ${st.data.shopifyRows.length} orders.`);
        else if (id === 'courier') {
          for (const c of courierCounts(st)) lines.push(`Read: ${c.label}, ${c.parcels} parcels${c.matched != null ? `, ${c.matched} matched to your orders` : ''}.`);
          for (const v of st.data.vendors || []) if (v.file) lines.push(`File read: your shipping file (${v.file.bytes} bytes).`);
        } else { const mw = id === 'meta_ads' && st.sources.meta_ads.window ? st.sources.meta_ads.window : w; lines.push(`Read: ${nm}, ad numbers${mw?.from ? ` for ${range(mw.from, mw.to)}` : ''}.`); }
        if (id === 'meta_ads' && st.sources.meta_ads.file) lines.push(`File read: your Meta Ads file (${st.sources.meta_ads.file} bytes).`);
      } else if (s === 'skipped') { skipped++; unread.push(id); lines.push(`Skipped by the person: ${id === 'courier' ? 'your shipping file' : nm}.`); }
      else if (s === 'not_used') { notUsed++; lines.push(`Not used by the person: ${nm}.`); }
      else if (s === 'failed_twice') { notRead++; unread.push(id); lines.push(failedTwiceText(T, id === 'courier', nm)); }
      else if (st.sources[id]?.reason === 'permission') { notRead++; unread.push(id); lines.push(`Not read: ${nm}. Chrome did not let Leak Findr read this site.`); }
      else if (st.sources[id]?.reason === 'budget') { notRead++; unread.push(id); lines.push(`Not read: ${nm}. The store has more orders than Leak Findr can read in one go.`); }
      else if (st.sources[id]?.reason === 'wrong_tab') { notRead++; unread.push(id); lines.push(`Not read: ${nm}. The Chrome tab was not the Shopify admin.`); }
      else if (st.sources[id]?.reason === 'other') { notRead++; unread.push(id); lines.push(`Not read: ${nm}. Leak Findr could not finish reading it.`); }
      else { notRead++; unread.push(id); lines.push(`Not found on this computer: ${nm === 'courier' ? 'your shipping file' : nm}.`); }
    }
    let sum = `Sources read: ${read} of 4`;
    if (skipped) sum += `, ${skipped} skipped`;
    if (notUsed) sum += `, ${notUsed} not used`;
    if (notRead) sum += `, ${notRead} not read`;
    sum += '. Call leak_findr_get_report for the report';
    if (read > 0 && unread.length) {
      const who = unread.length === 1 ? (unread[0] === 'courier' ? 'your shipping file' : NAMES[unread[0]]) + ' will be' : (skipped === unread.length ? 'the skipped sources will be' : 'the sources not read will be');
      sum += `; ${who} listed under places it could not look at`;
    }
    lines.push(sum + '.');
    return lines.join('\n');
  }

  async function getReport(a) {
    // a Shopify read the panel sent after Claude stopped waiting is kept by the connection; "show my report" uses it without a new code.
    // A later "not read" is applied the same way, and applyLive clears the source's earlier data first, so a source that is not read contributes nothing.
    if (live && memory) { const b = bridge.source('shopify'); if (b && (b.rows || b.failed) && b.seq > consumed && b.seq > reportSeq && (b.failed || !memory.liveStore || memory.liveStore === b.store)) { reportSeq = b.seq; await applyLive(memory, 'shopify', b, env); } }
    const st = reportState();
    if (!st || !Object.keys(st.sources).length) return text(T.not_read_yet, true);
    const M = buildModel(st, now);
    const r = renderReport(M, M.st, a);
    return text((st.store?.example && !r.isError ? EXAMPLE_LINE + '\n' : '') + r.text, !!r.isError);
  }
  server.leakFindrState = () => memory;     // read-only view for tests (the release-gate test counts which checks ran)
  return server;
}

const isMain = process.argv[1] && (() => { try { return pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url; } catch { return false; } })();
if (isMain) {
  // running the file is the release: live Chrome read unless an example store or a bridge setting is named
  const env = { ...(process.env.LEAK_FINDR_FIXTURE === undefined && process.env.LEAK_FINDR_BRIDGE === undefined ? { LEAK_FINDR_BRIDGE: '1' } : {}), ...process.env };
  const server = createServer({ env });
  server.prepareDropFolder();     // the only thing the server ever creates, once, here
  await server.connect(new StdioServerTransport());
}
