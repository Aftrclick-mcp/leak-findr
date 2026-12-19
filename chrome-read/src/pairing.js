// The extension's half of pairing and the calls to the local connection (spec B2 to B4). Uses only WebCrypto and fetch,
// so the same file runs in the panel and in the tests. The code is typed by the owner and is NEVER sent: the extension proves first
// (HMAC over fresh nonces), checks the MCP's proof, then opens the sealed secret.
// The one request function of the bridge is `call`; the Shopify reader keeps its own single `get` in the tab.
export const EXTENSION_ID = 'gocpkjjiobahkemlkjeehifpofgepnem';   // derived from the public key in manifest.json "key"
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
async function hmac(keyBytes, msg) {
  const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;

// "51873-48291537" -> { port, code } or null
export function parseCodeString(s) {
  const m = /^\s*(\d{5})-(\d{8})\s*$/.exec(String(s || ''));
  if (!m) return null;
  const port = Number(m[1]);
  return port >= 49152 && port <= 65535 ? { port, code: m[2] } : null;
}

export const call = (port, path, body, headers) => fetch(`http://127.0.0.1:${port}${path}`, {
  method: 'POST', redirect: 'error', cache: 'no-store', headers: { 'content-type': 'application/json', ...(headers || {}) },
  body: typeof body === 'string' ? body : JSON.stringify(body || {}), signal: AbortSignal.timeout(8000) });

const sha256hex = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
// A request after pairing. The secret is never sent. The MCP first proves it knows the secret (so an impostor on the old port gets nothing);
// only then is the request sent, with a proof over (both nonces, the path, the body). Throws Error('send') on a wrong proof or a refusal, Error('net') on a timeout or network error.
export async function signedCall(port, path, bodyObj, secretHex) {
  try {
    const key = unhex(secretHex), nc = hex(crypto.getRandomValues(new Uint8Array(16)));
    const r1 = await call(port, '/challenge', { nc });
    if (r1.status !== 200) throw new Error('x');
    const { nm, proof } = await r1.json();
    if (!/^[0-9a-f]{32}$/.test(nm || '') || !/^[0-9a-f]{64}$/.test(proof || '') || !same(unhex(proof), await hmac(key, `mcp|${nc}|${nm}`))) throw new Error('x');
    const body = JSON.stringify(bodyObj || {});
    const auth = hex(await hmac(key, `ext|${nc}|${nm}|${path}|${await sha256hex(body)}`));
    const r2 = await call(port, path, body, { 'x-lf-nc': nc, 'x-lf-nm': nm, 'x-lf-auth': auth });
    if (r2.status !== 200) throw new Error('x');
    return r2;
  } catch (e) { throw new Error(e && e.message === 'x' ? 'send' : 'net'); }   // 'send' = the listener failed its proof or refused us; 'net' = timeout or network error, worth a retry
}

// Returns the 64-hex session secret or throws Error('pairing').
export async function pair(port, code) {
  const fail = () => { throw new Error('pairing'); };
  try {
    const ne = hex(crypto.getRandomValues(new Uint8Array(16)));
    const r1 = await call(port, '/pair/start', { ne });
    if (r1.status !== 200) fail();
    const { nm } = await r1.json();
    if (!/^[0-9a-f]{32}$/.test(nm || '')) fail();
    const proof = hex(await hmac(enc.encode(code), `ext|${nm}|${ne}`));
    const r2 = await call(port, '/pair/finish', { nm, proof });
    if (r2.status !== 200) fail();
    const { proof: mcpProof, sealed } = await r2.json();
    const expect = await hmac(enc.encode(code), `mcp|${ne}|${nm}`);
    if (typeof mcpProof !== 'string' || !/^[0-9a-f]{64}$/.test(mcpProof) || !same(unhex(mcpProof), expect)) fail();   // not our Claude: stop
    const raw = Uint8Array.from(atob(sealed), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', await hmac(enc.encode(code), `seal|${ne}|${nm}`), 'AES-GCM', false, ['decrypt']);
    const secret = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, key, raw.slice(12)));
    if (secret.length !== 32) fail();
    return hex(secret);
  } catch { fail(); }
}
