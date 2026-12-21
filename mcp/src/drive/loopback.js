// The local page server, shared by the report page now and the start page later.
// Bound to 127.0.0.1 only (never 0.0.0.0, never a name), on every OS including Windows. An unguessable token sits in the link's path.
// Order of checks on every request: caller is loopback, Host (127.0.0.1:port or localhost:port only), method, Origin (any Origin that is not the server's own is refused, GET included; a state-changing request must carry it), Sec-Fetch-Site (when sent: same-origin, or none for a typed link, or any known value on a GET navigation with Sec-Fetch-Mode navigate and Dest document; state-changing: same-origin only), request line, token (each route has its own scope), route.
// A failed check never says which check failed. Nothing is written to disk, nothing is logged.
import http from 'node:http';
import crypto from 'node:crypto';

export const newToken = () => crypto.randomBytes(32).toString('base64url');
const STATE_CHANGING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_BODY = 1024;
const sameToken = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const isLoopback = a => a === '127.0.0.1' || a === '::ffff:127.0.0.1';

export function createLoopback({ token = newToken(), onHit = null } = {}) {
  const routes = new Map();             // "GET /report" -> { handler(req, ctx) => { status, type, body, headers }, scope }
  const scopes = new Map();             // scope name -> its own token; a link for one scope opens nothing in another (F4)
  let server = null, port = null;
  const tokenOf = scope => (scope ? (scopes.get(scope) || (scopes.set(scope, newToken()), scopes.get(scope))) : token);

  const base = () => `http://127.0.0.1:${port}`;
  const send = (res, status, type, body, extra = {}) => {
    res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...extra });
    res.end(body);
  };
  const refuse = res => send(res, 404, 'text/plain; charset=utf-8', 'Not found');

  async function handle(req, res) {
    try {
      if (!isLoopback(req.socket.remoteAddress)) return refuse(res);
      const host = req.headers.host;
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return refuse(res);   // any other name that points at this machine is refused first
      const method = req.method;
      if (method !== 'GET' && method !== 'HEAD' && !STATE_CHANGING.has(method)) return refuse(res);
      const origin = req.headers.origin;
      if (origin !== undefined && origin !== `http://${host}`) return refuse(res);             // any request that carries a foreign Origin, GET included
      if (STATE_CHANGING.has(method) && origin === undefined) return refuse(res);              // a state-changing request must carry the server's own Origin
      const sfs = req.headers['sec-fetch-site'];
      const isNav = method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document' && ['none', 'same-origin', 'same-site', 'cross-site'].includes(sfs);   // a top-level navigation the extension drives: the browser calls it cross-site. GET only (never HEAD, never a state-changing request); an unknown Sec-Fetch-Site value is not trusted
      if (sfs !== undefined && sfs !== 'same-origin' && !(sfs === 'none' && !STATE_CHANGING.has(method)) && !isNav) return refuse(res);   // a browser says where the request came from; another site is refused unless it is such a navigation (Host, Origin and token are still checked)
      if (typeof req.url !== 'string' || !/^\/[^/]/.test(req.url)) return refuse(res);      // an unparseable or protocol-relative request line gets the usual refusal, not an error
      let url; try { url = new URL(req.url, base()); } catch { return refuse(res); }
      const parts = url.pathname.split('/');                                              // ['', token, ...rest]
      if (parts.length < 3) return refuse(res);
      const entry = routes.get(`${method === 'HEAD' ? 'GET' : method} /${parts.slice(2).join('/')}`);
      if (!entry || !sameToken(parts[1], tokenOf(entry.scope))) return refuse(res);
      const route = entry.handler;
      let body = '';
      if (STATE_CHANGING.has(method)) {
        for await (const chunk of req) { body += chunk; if (body.length > MAX_BODY) return send(res, 413, 'text/plain; charset=utf-8', 'Too large'); }
      }
      const r = await route(req, { url, body });
      if (!r) return refuse(res);
      onHit?.(method, parts.slice(2).join('/'));
      send(res, r.status || 200, r.type || 'text/html; charset=utf-8', method === 'HEAD' ? '' : r.body ?? '', r.headers || {});
    } catch { try { send(res, 500, 'text/plain; charset=utf-8', 'Error'); } catch { /* connection already gone */ } }
  }

  return {
    token,
    get port() { return port; },
    get listening() { return !!server; },
    route(method, rest, handler, scope = null) { routes.set(`${method} /${String(rest).replace(/^\//, '')}`, { handler, scope }); },
    url(rest, scope = null) { return `${base()}/${tokenOf(scope)}/${String(rest).replace(/^\//, '')}`; },
    address() { return server?.address() || null; },
    async start() {
      if (server) return this;
      server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 10_000, headersTimeout: 5_000, keepAliveTimeout: 2_000 }, handle);
      server.maxConnections = 16;
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, resolve); });
      port = server.address().port;
      server.unref();             // the page server never keeps the tool alive on its own
      return this;
    },
    async close() {
      if (!server) return;
      const s = server; server = null;
      await new Promise(r => { s.close(() => r()); s.closeAllConnections?.(); });
      port = null;
    },
  };
}
