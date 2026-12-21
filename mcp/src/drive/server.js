#!/usr/bin/env node
// Leak Findr by aftrclick, v0.5 "the AI drives Chrome": the MCP server for the no-panel journey (stage 1). Its own entry; the old server.js is untouched.
// Local only: stdio to the AI tool, and one page server on 127.0.0.1 for the report. No network call to anything else. COUNT_URL and WALK_URL are not used here.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ListToolsRequestSchema, CallToolRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { createDrive } from './core.js';
import { STATUSES, EXTRA_FIELDS, EXTRA_ENUMS } from './shopify-page.js';
import { jsonType } from './engine/types.js';
import { SOURCES, journeyKeys, skippableKeys, byTool } from './registry/index.js';
import { pageToolJson, pageToolZod, fileToolJson, fileToolZod } from './engine/schema.js';

const TOOLS = JSON.parse(fs.readFileSync(new URL('./data/tools.json', import.meta.url), 'utf8'));
// One source for the badge names: data/shopify-statuses.json overwrites the two enums in the page tool, so one edit fixes both.
for (const tool of TOOLS) { const o = tool.inputSchema?.properties?.rows?.items?.properties; if (o?.payment_status) { o.payment_status.enum = [...STATUSES.payment]; o.fulfilment_status.enum = [...STATUSES.fulfilment]; for (const [n, f] of Object.entries(EXTRA_FIELDS)) o[n] = jsonType(f.type, f.enum ? EXTRA_ENUMS[f.enum] : null); } }
const META = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const src = z.enum([...journeyKeys(), 'other']);      // from the registry (shipping is 'courier' here, as before)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const SCHEMAS = {
  leak_findr_start_check: z.object({ chrome: z.enum(['ok', 'unreachable']), admin: z.enum(['ok', 'login', 'wrong_profile', 'none']).optional(), app: z.string().max(60).optional(), tool: z.string().max(60).optional(), chrome_profile: z.string().max(40).optional(), box_opened: z.boolean().optional() }).strict(),
  leak_findr_steps: z.object({ source: src, route: z.enum(['file', 'screen']).optional(), answer: z.array(z.string().max(30)).min(1).max(8).optional(), answer_code: z.string().max(40).optional() }).strict(),
  leak_findr_phone_walk: z.object({ store: z.string().max(120) }).strict(),
  leak_findr_read_shopify_page: z.record(z.any()),      // the shape is checked inside the tool, so a refusal never echoes a key or a value the AI sent
  leak_findr_read_shopify: z.object({ store: z.string().max(300), from: day, to: day, file_name: z.string().max(255).optional(), full_window: z.boolean().optional() }).strict(),
  leak_findr_skip: z.object({ source: z.enum(skippableKeys()) }).strict(),
  leak_findr_report: z.object({ opened: z.boolean().optional(), problems: z.array(z.enum(['rto_cod', 'roas_paper', 'meta_profitable', 'dashboard_mismatch', 'not_enough_orders', 'cant_figure'])).max(6).optional() }).strict(),
  leak_findr_delete: z.object({ finished: z.boolean().optional(), confirm: z.boolean().optional(), confirm_code: z.string().max(40).optional() }).strict(),
};
// Every engine source's tool pair, from the registry: the shapes are checked inside the engine, so a refusal never echoes what the AI sent (T-41).
for (const x of SOURCES) { if (x.reader !== 'engine') continue; if (x.tools.file) SCHEMAS[x.tools.file] = fileToolZod(); SCHEMAS[x.tools.page] = pageToolZod(); }
const carriesKey = (o, k, d = 0) => d < 4 && o && typeof o === 'object' && (Object.prototype.hasOwnProperty.call(o, k) || Object.values(o).some(v => carriesKey(v, k, d + 1)));
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

export function createDriveServer({ env = process.env, now = () => Date.now(), platform = process.platform, folders = null, requireTick = false, strictMarker = false, oneTimeConfirm = false, sourceDefs = null, thresholds = null, flags = null, phoneWalkFn = null, identityFn = null, askFirst = false } = {}) {
  const server = new Server({ name: 'leak-findr', title: META.displayName, version: META.version }, { capabilities: { tools: {} } });
  // The host's own prompt to the owner (MCP elicitation), where the host offers one (threat model D0, T-43). The answer comes back from the host, not as an argument the AI fills.
  // The wrapper returns the host's action (accept, decline, cancel) and tells a request timeout (JSON-RPC code -32001) from other errors, so the drive can tell "she said no" from "she dismissed it" from "the host failed".
  const hostPrompt = async ({ message }) => {
    try {
      const r = await server.elicitInput({ message, requestedSchema: { type: 'object', properties: { yes: { type: 'boolean', title: 'Yes' } }, required: ['yes'] } });
      return { action: r?.action ?? 'error', accepted: r?.action === 'accept' && r.content?.yes === true, answered: r?.action === 'accept' };
    } catch (e) { if (e && e.code === -32001) return { action: 'timeout', accepted: false, answered: false }; throw e; }
  };
  hostPrompt.available = () => !!server.getClientCapabilities?.()?.elicitation;
  const drive = createDrive({ env, now, platform, folders, requireTick, strictMarker, oneTimeConfirm, hostPrompt, sourceDefs, thresholds, flags, phoneWalkFn, identityFn, askFirst });
  server.drive = drive;
  server.prepareDropFolder = () => drive.prepareDropFolder();
  // The schemas the AI sees for the engine tools are generated from each source's data file (addendum 4, 3.1) and the registry; the steps and skip enums come from the registry too.
  const tools = TOOLS.map(t => {
    if (t.name === 'leak_findr_steps') return { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, source: { type: 'string', enum: [...journeyKeys(), 'other'] } } } };
    if (t.name === 'leak_findr_skip') return { ...t, inputSchema: { ...t.inputSchema, properties: { source: { type: 'string', enum: skippableKeys() } } } };
    const b = byTool(t.name);
    if (b && b.kind === 'page' && b.source.reader === 'legacy_shopify' && b.source.engine_pages.length) {      // the Shopify page tool also takes the engine shape for the payment filter page: page_id, account, figures, generated from shopify.json
      const full = drive.defOf(b.source.id) || { pages: {}, enums: {} }, e = pageToolJson({ ...full, pages: Object.fromEntries(Object.entries(full.pages).filter(([pid]) => b.source.engine_pages.includes(pid))) }, b.source.engine_pages);      // only the engine pages' figures
      const only = d => ({ description: `${d ? d + ' ' : ''}Only with page_id (the payment filter page); never on the orders list.` });      // B1: the orders list takes none of these
      const P = e.properties;
      return { ...t, inputSchema: { ...t.inputSchema, properties: { ...t.inputSchema.properties, page_id: { ...P.page_id, ...only('') }, account: { ...P.account, ...only(P.account.description) }, figures: { ...P.figures, ...only(P.figures.description) }, account_ok: { ...P.account_ok, ...only(P.account_ok.description) } } } };
    }
    if (!b || b.source.reader !== 'engine') return t;
    const def = drive.defOf(b.source.id);
    return { ...t, inputSchema: b.kind === 'page' ? pageToolJson(def || { pages: {}, enums: {} }, b.source.pages) : fileToolJson() };
  });
  // cod_ok is accepted alone on the two Shopify tools (answered before validation, below), so the schema the AI sees declares it and does not require the other fields for that shape; the fields are still required for a read (checked inside)
  const codOk = { type: 'string', maxLength: 40, description: 'May be sent alone, on its own, with only the value the tool gave, or the word no.' };
  for (let i = 0; i < tools.length; i++) if (tools[i].name === 'leak_findr_read_shopify' || tools[i].name === 'leak_findr_read_shopify_page') tools[i] = { ...tools[i], inputSchema: { ...tools[i].inputSchema, properties: { ...tools[i].inputSchema.properties, cod_ok: codOk }, required: [] } };
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.setRequestHandler(CallToolRequestSchema, async req => {
    const name = req.params.name, schema = SCHEMAS[name];
    if (!schema) return text(`MCP error -32602: Tool ${name} not found`, true);
    const raw = req.params.arguments ?? {};
    const bt = byTool(name), isPage = name === 'leak_findr_read_shopify_page' || (bt && bt.kind === 'page');
    if (typeof raw !== 'object' || Array.isArray(raw) || JSON.stringify(raw).length > (isPage ? 80_000 : 4096)) return text('The arguments are not valid.', true);
    // The cash-on-delivery answer is a field of the host prompt only; no tool takes it, so a call that carries the key is refused whole (spec 3.3).
    if (carriesKey(raw, 'partly_paid_is_cod')) return text('The arguments are not valid.', true);
    // cod_ok (the cash-on-delivery answer in chat) is accepted alone, on the two Shopify tools only; with any other key the call is refused whole.
    if ((name === 'leak_findr_read_shopify_page' || name === 'leak_findr_read_shopify') && Object.prototype.hasOwnProperty.call(raw, 'cod_ok')) {
      if (Object.keys(raw).length !== 1 || typeof raw.cod_ok !== 'string' || raw.cod_ok.length > 40) return text('The arguments are not valid.', true);
      const r = drive.codAnswer(raw.cod_ok); return text(r.text, !r.ok);
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) return text(`MCP error -32602: Input validation error: Invalid arguments for tool ${name}: ${parsed.error.issues.slice(0, 5).map(i => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`, true);
    const a = parsed.data;
    try {
      if (name === 'leak_findr_start_check') return text((await drive.startCheck({ ...a, tool: a.tool || server.getClientVersion?.()?.name })).text);
      if (name === 'leak_findr_steps') return text((await drive.steps(a)).text);
      if (name === 'leak_findr_phone_walk') { const r = await drive.phoneWalk(a); return text(r.text, !r.ok); }
      if (name === 'leak_findr_read_shopify') { const r = await drive.readShopify(a); return text(r.text, !r.ok); }
      if (name === 'leak_findr_read_shopify_page') { const engineShape = a && typeof a === 'object' && (Object.prototype.hasOwnProperty.call(a, 'page_id') || Object.prototype.hasOwnProperty.call(a, 'account_ok')); if (engineShape) { const r = await drive.readEnginePage('shopify', a); return text(r.text, !r.ok); } const r = await drive.readShopifyPage(a); return text(r.text, !r.ok); }
      if (bt && bt.source.reader === 'engine') { const r = bt.kind === 'page' ? await drive.readEnginePage(bt.source.id, a) : await drive.readEngineFile(bt.source.id, a); return text(r.text, !r.ok); }
      if (name === 'leak_findr_skip') { const r = drive.skip(a); return r.ok ? text(r.text) : text('Nothing changed.', true); }
      if (name === 'leak_findr_report') { const r = await drive.openReport(a); return text(r.text, !r.ok); }
      if (name === 'leak_findr_delete') return text((await drive.delete(a)).text);
    } catch { return text('Something went wrong inside Leak Findr. Ref LF-0200.', true); }
  });
  // The SDK's own parser silently drops a `__proto__` key before any handler sees it, so an unknown key would pass unseen. Look at the raw message first: such a call carries an unknown key, which every tool refuses whole.
  const connect = server.connect.bind(server);
  server.connect = async transport => {
    await connect(transport);
    const onmessage = transport.onmessage;
    transport.onmessage = (message, extra) => {
      const args = message?.method === 'tools/call' ? message.params?.arguments : null;
      if (args && typeof args === 'object' && Object.prototype.hasOwnProperty.call(args, '__proto__')) message.params = { ...message.params, arguments: { unknown_key: true } };
      return onmessage?.call(transport, message, extra);
    };
  };
  return server;
}

const isMain = process.argv[1] && (() => { try { return pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url; } catch { return false; } })();
if (isMain) {
  const server = createDriveServer({ requireTick: true, strictMarker: true, oneTimeConfirm: true, askFirst: true });      // the start box gates the journey in the real entry (L130)
  server.prepareDropFolder();      // the only thing made at startup: ~/.leak-findr/drop/
  await server.connect(new StdioServerTransport());
}
