// The local connection from the owner's Chrome to this MCP.
// Loopback only, random exclusive port, opened only after the owner asks to read. The code is never sent: the extension proves first
// (HMAC over fresh nonces), and only a verified proof gets the MCP's proof and a sealed one-time secret. Nothing is written to disk.
import http from 'node:http';
import crypto from 'node:crypto';
import { z } from 'zod';

export const EXTENSION_ID = 'gocpkjjiobahkemlkjeehifpofgepnem';   // derived from the public key in chrome-read/manifest.json
export const LIMITS = { codeMs: 120_000, tries: 3, idleMs: 5 * 60_000, partRows: 1000, readBytes: 1_000_000, smallBytes: 2048, maxParts: 40, maxRows: 40_000, partsMs: 60_000, pending: 16, pendingMs: 30_000 };
const hex = n => crypto.randomBytes(n).toString('hex');
const hmac = (code, msg) => crypto.createHmac('sha256', Buffer.from(code, 'utf8')).update(msg).digest();
const hmacKey = (key, msg) => crypto.createHmac('sha256', key).update(msg).digest();
const eq = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);

const ROW = z.object({ order_id: z.string().regex(/^#[A-Za-z0-9-]{1,32}$/), alt_id: z.string().regex(/^\d{1,20}$/).nullable(), created: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  test: z.boolean(), cancelled: z.boolean(), financial: z.enum(['paid', 'pending', 'refunded', 'partially_refunded', 'voided', 'authorized', 'partially_paid', 'other']),
  fulfillment: z.enum(['fulfilled', 'partial', 'unfulfilled', 'other']), payment: z.enum(['cod', 'prepaid']), total: z.number().min(0).max(1e9), refunded: z.number().min(0).max(1e9) }).strict();
const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const READ_SCHEMA = z.union([
  z.object({ v: z.literal(1), source: z.literal('shopify'), read_id: z.string().regex(/^[0-9a-f]{16}$/), store: z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/),
    window: z.object({ from: DAY, to: DAY }).strict(), part: z.number().int().min(1).max(LIMITS.maxParts), of: z.number().int().min(1).max(LIMITS.maxParts),
    total: z.number().int().min(0).max(LIMITS.maxRows), rows: z.array(ROW).max(LIMITS.partRows) }).strict(),
  z.object({ v: z.literal(1), source: z.enum(['shopify']), failed: z.enum(['permission', 'other', 'budget', 'wrong_tab']), read_id: z.string().regex(/^[0-9a-f]{16}$/).optional() }).strict(),
]);

// Nonces and used requests are timed by the process's own monotonic clock, which the system clock (set back or forward) cannot move.
const monotonic = () => Number(process.hrtime.bigint() / 1_000_000n);

export function createBridge({ now = () => Date.now(), mono = monotonic, onChange = () => {}, idleMs = LIMITS.idleMs } = {}) {
  let srv = null, port = null, idleTimer = null;
  let pairing = null;                // { code, expiresAt, tries, used }
  let secret = null;                 // Buffer, one live secret
  const challenges = new Map();      // nm -> { ne, at }
  const sources = {};                // source -> { store, window, rows } or { failed }
  const partial = {};                // source -> { read_id, of, total, parts: Map, at, store, window }
  let lastPing = 0, reuseSeen = false, everPaired = false;
  const stats = { evaluated: 0 };
  const cancelled = new Set();       // read_ids the panel declared not read: a part of such a read that lands later is dropped
  let seq = 0;                       // every accepted source gets a number, so a caller can tell a read it has already used

  const reset = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => close(), idleMs); idleTimer.unref?.(); };
  function close() { clearTimeout(idleTimer); const s = srv; srv = null; port = null; secret = null; pairing = null; challenges.clear(); used.clear(); if (s) { s.close(); s.closeAllConnections?.(); } }
  const empty = (res, code) => { res.writeHead(code, { 'content-length': 0, 'cache-control': 'no-store' }); res.end(); };
  const send = (res, obj) => { const b = JSON.stringify(obj); res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(b), 'cache-control': 'no-store' }); res.end(b); };
  // Signed requests (F1): the secret is never sent. The extension first asks /challenge, checks that the answer proves the MCP knows the secret,
  // and only then sends the real request with a proof over (its nonce, the MCP's nonce, the path, the body hash).
  // The MCP keeps nothing for a challenge (the nonce starts with the time), so unauthenticated /challenge calls cannot fill a table and starve the owner.
  // Only a request that passed its proof is remembered (to refuse a replay), and nobody can add entries without the secret.
  const used = new Map();            // nm -> time, only after a valid proof
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const stamp = () => Math.floor(mono() / 1000).toString(16).padStart(8, '0');   // seconds on the monotonic clock
  const fresh = nm => /^[0-9a-f]{32}$/.test(nm) && Math.abs(Math.floor(mono() / 1000) - parseInt(nm.slice(0, 8), 16)) <= LIMITS.pendingMs / 1000;
  function body(req, res, cap, cb) {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > cap) { empty(res, 413); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => { if (n > cap) return; let j; try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return empty(res, 400); } if (!j || typeof j !== 'object' || Array.isArray(j)) return empty(res, 400); cb(j); });
  }

  function handle(req, res) {
    if (req.headers.host !== `127.0.0.1:${port}`) return empty(res, 421);
    if (req.headers.origin !== `chrome-extension://${EXTENSION_ID}`) return empty(res, 403);
    if (req.method !== 'POST' || !['/pair/start', '/pair/finish', '/challenge', '/read', '/ping'].includes(req.url)) return empty(res, 404);
    // /ping and /read: no valid secret gets the same empty 401 before anything is parsed, and does not keep the listener open
    if (req.url === '/challenge') return body(req, res, LIMITS.smallBytes, j => {
      if (!secret || !/^[0-9a-f]{32}$/.test(j.nc || '')) return empty(res, 401);
      const nm = stamp() + hex(12);
      send(res, { nm, proof: hmacKey(secret, `mcp|${j.nc}|${nm}`).toString('hex') });
    });
    if (req.url === '/ping' || req.url === '/read') {
      const nm = req.headers['x-lf-nm'], nc = req.headers['x-lf-nc'], auth = req.headers['x-lf-auth'];
      if (!secret || typeof nm !== 'string' || !fresh(nm) || used.has(nm) || typeof nc !== 'string' || !/^[0-9a-f]{32}$/.test(nc) || typeof auth !== 'string' || !/^[0-9a-f]{64}$/.test(auth)) { req.resume(); return empty(res, 401); }
      let n = 0; const chunks = []; const cap = req.url === '/read' ? LIMITS.readBytes : LIMITS.smallBytes, url = req.url;
      req.on('data', c => { n += c.length; if (n > cap) { empty(res, 413); req.destroy(); return; } chunks.push(c); });
      req.on('end', () => {
        if (n > cap) return;
        const raw = Buffer.concat(chunks);
        // the proof is checked on the raw bytes before they are parsed
        if (!secret || used.has(nm) || !eq(Buffer.from(auth, 'hex'), hmacKey(secret, `ext|${nc}|${nm}|${url}|${sha(raw)}`))) return empty(res, 401);
        for (const [k, t] of used) if (mono() - t > 2 * LIMITS.pendingMs) used.delete(k);
        used.set(nm, mono());
        reset(); lastPing = now();
        let j; try { j = JSON.parse(raw.toString('utf8')); } catch { return empty(res, 400); }
        if (!j || typeof j !== 'object' || Array.isArray(j)) return empty(res, 400);
        if (url === '/ping') return send(res, {});
        onRead(j, res);
      });
      return;
    }
    if (req.url === '/pair/start') return body(req, res, LIMITS.smallBytes, j => {
      if (pairing && pairing.used) reuseSeen = true;
      const open = pairing && !pairing.used && now() < pairing.expiresAt && pairing.tries < LIMITS.tries;
      if (!open || !/^[0-9a-f]{32}$/.test(j.ne || '')) return empty(res, 401);
      for (const [k, v] of challenges) if (mono() - v.at > LIMITS.pendingMs) challenges.delete(k);
      if (challenges.size >= LIMITS.pending) return empty(res, 429);
      const nm = hex(16); challenges.set(nm, { ne: j.ne, at: mono() });
      reset();
      send(res, { nm });
    });
    return body(req, res, LIMITS.smallBytes, j => finish(j, res));   // /pair/finish
  }

  function finish(j, res) {
    const p = pairing;
    if (!p) return empty(res, 401);
    if (p.used) { reuseSeen = true; return empty(res, 401); }
    // only a finish that names a live challenge is a try (garbage cannot burn the owner's code). The try is counted BEFORE the proof is
    // looked at, on a counter that belongs to the code, so any number of connections share it.
    const ch = typeof j.nm === 'string' ? challenges.get(j.nm) : null;
    if (!ch || mono() - ch.at > LIMITS.pendingMs) return empty(res, 401);
    challenges.delete(j.nm);
    p.tries++;
    if (p.tries > LIMITS.tries || now() >= p.expiresAt) return empty(res, 401);
    if (typeof j.proof !== 'string' || !/^[0-9a-f]{64}$/.test(j.proof)) return empty(res, 401);
    stats.evaluated++;
    if (!eq(Buffer.from(j.proof, 'hex'), hmac(p.code, `ext|${j.nm}|${ch.ne}`))) return empty(res, 401);
    p.used = true; secret = crypto.randomBytes(32); lastPing = now(); everPaired = true;
    for (const k of Object.keys(sources)) delete sources[k];       // a new pairing starts with nothing read
    for (const k of Object.keys(partial)) delete partial[k];
    const iv = crypto.randomBytes(12), key = hmac(p.code, `seal|${ch.ne}|${j.nm}`);
    const c = crypto.createCipheriv('aes-256-gcm', key, iv), ct = Buffer.concat([c.update(secret), c.final()]);
    send(res, { proof: hmac(p.code, `mcp|${ch.ne}|${j.nm}`).toString('hex'), sealed: Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64') });
    onChange();
  }

  function onRead(j, res) {
    const r = READ_SCHEMA.safeParse(j);
    if (!r.success) return empty(res, 400);
    const d = r.data;
    if (d.failed && d.read_id && sources[d.source]?.read_id && sources[d.source].read_id !== d.read_id) { cancelled.add(d.read_id); return send(res, { ok: true }); }   // "not read" for another read must not replace a newer one that landed
    if (d.failed) { if (d.read_id) { cancelled.add(d.read_id); if (cancelled.size > 32) cancelled.delete(cancelled.values().next().value); } delete partial[d.source]; sources[d.source] = { failed: d.failed, seq: ++seq }; onChange(); return send(res, { ok: true }); }
    if (cancelled.has(d.read_id)) { delete partial[d.source]; return send(res, { ok: true, complete: false }); }     // the panel already said "not read" for this read
    const cur = partial[d.source];
    if (!cur || cur.read_id !== d.read_id) { partial[d.source] = { read_id: d.read_id, of: d.of, total: d.total, parts: new Map(), at: now(), store: d.store, window: d.window }; delete sources[d.source]; }
    const pt = partial[d.source];
    if (pt.of !== d.of || pt.total !== d.total || pt.store !== d.store || d.part > pt.of) { delete partial[d.source]; return empty(res, 400); }
    pt.parts.set(d.part, d.rows);
    let complete = false;
    if (pt.parts.size === pt.of) {
      const rows = [...pt.parts.keys()].sort((a, b) => a - b).flatMap(k => pt.parts.get(k));
      delete partial[d.source];
      if (rows.length !== pt.total) { sources[d.source] = { failed: 'other', seq: ++seq }; onChange(); return send(res, { ok: false }); }
      sources[d.source] = { store: pt.store, window: pt.window, rows, seq: ++seq, read_id: d.read_id };
      complete = true;
      onChange();
    }
    send(res, { ok: true, complete });     // complete only when every part and the stated total are held
  }

  const sweep = () => { for (const [k, v] of Object.entries(partial)) if (now() - v.at > LIMITS.partsMs) { delete partial[k]; sources[k] = { failed: 'other', seq: ++seq }; } };

  // Opens the listener (if closed), issues a new code and revokes the old secret. Resolves with the string the owner types, only once the bind succeeded.
  async function startPairing() {
    secret = null; challenges.clear(); used.clear(); reuseSeen = false;
    if (!srv) {
      for (let i = 0; i < 40 && !srv; i++) {
        const p = 49152 + crypto.randomInt(0, 65536 - 49152);
        const s = http.createServer(handle);
        s.maxConnections = 64; s.headersTimeout = 5000; s.requestTimeout = 10_000; s.keepAliveTimeout = 2000; s.maxHeadersCount = 40;
        const ok = await new Promise(resolve => { s.once('error', () => resolve(false)); s.listen({ port: p, host: '127.0.0.1', exclusive: true }, () => resolve(true)); });
        if (ok) { srv = s; port = p; s.on('error', () => {}); } else s.close?.();
      }
      if (!srv) throw new Error('no port');
    }
    const code = String(crypto.randomInt(0, 100_000_000)).padStart(8, '0');
    pairing = { code, expiresAt: now() + LIMITS.codeMs, tries: 0, used: false };
    reset();
    return { port, code, string: `${port}-${code}` };
  }

  return {
    startPairing, close, sweep,
    stats, get address() { return srv ? srv.address() : null; },
    get port() { return port; }, get listening() { return !!srv; },
    get paired() { return !!secret; }, get everPaired() { return everPaired; },
    pairingOpen: () => !!(pairing && !pairing.used && now() < pairing.expiresAt && pairing.tries < LIMITS.tries),
    source: id => { sweep(); return sources[id] || null; },
    partsSeen: id => partial[id]?.parts.size || 0,
    panelAlive: () => !!secret && now() - lastPing < 30_000,
    takeReuseNotice: () => { const r = reuseSeen; reuseSeen = false; return r; },
    forget: id => { delete sources[id]; delete partial[id]; },
  };
}
