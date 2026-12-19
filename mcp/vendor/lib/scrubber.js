// Scrubber: keeps only the recipe's listed fields, scrambles order IDs with the audit's key,
// and refuses the whole upload if any value looks like a phone number or email.
// Uses only WebCrypto, so the same code runs in the extension, the server and the tests.

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/i;
const PHONE = /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/;

export function findPersonal(s) {
  if (typeof s !== 'string') return null;
  if (EMAIL.test(s)) return 'email';
  if (PHONE.test(s)) return 'phone';
  return null;
}

export const normaliseId = v => String(v ?? '').trim().replace(/^#/, '').replace(/\s+/g, '').toUpperCase();

const hexToBytes = hex => new Uint8Array(hex.match(/../g).map(h => parseInt(h, 16)));
const keyCache = new Map();
async function hmacKey(hex) {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('audit key must be 64 hex characters');
  if (!keyCache.has(hex)) keyCache.set(hex, crypto.subtle.importKey('raw', hexToBytes(hex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']));
  return keyCache.get(hex);
}

export async function scrambleId(id, keyHex) {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(keyHex), new TextEncoder().encode(normaliseId(id)));
  return [...new Uint8Array(sig)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function getPath(obj, path) {
  if (path === '' || path == null) return obj;
  return String(path).replace(/\[(\d+)\]/g, '.$1').split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

const pad = n => String(n).padStart(2, '0');
function toDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') { const d = new Date(v < 1e12 ? v * 1000 : v); return isNaN(d) ? null : d.toISOString().slice(0, 10); }
  const s = String(v).trim();
  let m;
  if (/^0{4}-0{2}-0{2}/.test(s)) return null; // vendors' 'no date' value
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})/))) return `${m[3]}-${m[2]}-${m[1]}`;
  if ((m = s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4})/))) {
    const mon = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase());
    if (mon >= 0) return `${m[3]}-${pad(mon + 1)}-${pad(m[1])}`;
  }
  return null;
}

function coerce(v, f) {
  switch (f.type) {
    case 'number': { if (v == null || v === '') return null; const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[,₹\s]/g, '')); return Number.isFinite(n) ? n : null; }
    case 'date': return toDate(v);
    case 'boolean': return v == null ? null : ['true', '1', 'yes', 'y'].includes(String(v).toLowerCase());
    case 'enum': { if (v == null || v === '') return null; const s = String(v).trim().toLowerCase(); return f.values.includes(s) ? s : 'other'; }
    default: return v == null ? null : String(v).trim().slice(0, 200);
  }
}

export class PersonalDataError extends Error {
  constructor(field, kind) { super(`Looks like a ${kind} in field "${field}"; nothing was sent.`); this.code = 'PERSONAL_DATA'; this.field = field; this.kind = kind; }
}

export async function scrubRows(rawRows, recipe, keyHex) {
  const rows = [];
  for (const raw of rawRows) {
    const out = {};
    for (const f of recipe.fields) {
      const v = getPath(raw, f.path);
      if (f.type === 'orderId') { out[f.name] = v == null || v === '' ? null : await scrambleId(v, keyHex); continue; }
      const c = coerce(v, f);
      const hit = typeof c === 'string' ? findPersonal(c) : null;
      if (hit) throw new PersonalDataError(f.name, hit);
      out[f.name] = c;
    }
    rows.push(out);
  }
  return { rows };
}
