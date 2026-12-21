// The closed list of field types (addendum 4, section 3.3; threat model T-40). A data file names a type; it can never define one, a pattern or a regex.
// Every checker returns { ok: true, v } with the cleaned value, or { ok: false }. Nothing here ever returns or echoes the value it was given.
// Numbers must arrive as JSON numbers: a numeric string, NaN, Infinity, -0 and exponent forms are refused. No type admits a run of 10 or more digits (a shopper's phone, T-44).
const BAD = { ok: false };
const good = v => ({ ok: true, v });
const MAX_RUN = 10;                                                    // a run of this many digits or more is refused anywhere
export const hasLongDigitRun = s => new RegExp('\\d{' + MAX_RUN + ',}').test(String(s));

const decimals = n => { const s = String(n); if (/e/i.test(s)) return 99; const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
const intDigits = n => String(Math.trunc(Math.abs(n))).length;
const plainNumber = v => typeof v === 'number' && Number.isFinite(v) && !Object.is(v, -0) && v >= 0;
const numberOf = (maxInt, maxDec, lo = 0, hi = Infinity) => v => (plainNumber(v) && v >= lo && v <= hi && intDigits(v) <= maxInt && decimals(v) <= maxDec ? good(v) : BAD);
const realDay = d => { const t = Date.parse(d + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === d; };
const UNITS = new Set(['minute', 'minutes', 'hour', 'hours', 'day', 'days', 'week', 'weeks', 'month', 'months']);

// How many digits each number type allows, for the loader's "a number type with no digit maximum" check and for the shape snapshot.
export const DIGITS = { count: { int: 9, dec: 0 }, num2: { int: 7, dec: 2 }, money: { int: 9, dec: 2 }, count_k: { int: 4, dec: 1 }, percent: { int: 3, dec: 2 }, score10: { int: 2, dec: 1 }, order_no: { int: 7, dec: 0 }, age: { int: 3, dec: 0 } };
export const NUMBER_TYPES = ['count', 'num2', 'money', 'count_k', 'percent', 'score10', 'age', 'order_no'];
export const TYPE_NAMES = ['enum', 'count', 'num2', 'money', 'count_k', 'percent', 'score10', 'age', 'day', 'order_no', 'domain', 'flag', 'id'];

export const CHECKERS = {
  // `members` is the enum's fixed word list, matched whole.
  enum: (v, { members }) => (typeof v === 'string' && Array.isArray(members) && members.includes(v) ? good(v) : BAD),
  // round 2 (read failure 17): a field that declares rounded_ok also takes the screen's rounded count ("733.7K", "1.2M"), kept as the rounded number; the reader labels it
  count: (v, ctx = {}) => (ctx.rounded && typeof v === 'string' ? CHECKERS.count_k(v) : Number.isInteger(v) ? numberOf(9, 0)(v) : BAD),
  num2: numberOf(7, 2),
  money: numberOf(9, 2),
  count_k: v => { if (typeof v !== 'string') return BAD; const m = /^(\d{1,4})(?:\.(\d))?([KM])$/.exec(v); return m ? good(Math.round(Number(m[1] + (m[2] ? '.' + m[2] : '')) * (m[3] === 'M' ? 1e6 : 1000))) : BAD; },
  percent: numberOf(3, 2, 0, 100),
  score10: numberOf(2, 1, 0, 10),
  age: v => { if (typeof v !== 'string') return BAD; const m = /^(\d{1,3}) ([a-z]+) ago$/.exec(v); return m && UNITS.has(m[2]) ? good(v) : BAD; },
  day: v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && realDay(v) ? good(v) : BAD),
  order_no: v => (typeof v === 'string' && /^#\d{1,7}$/.test(v) ? good(v) : BAD),
  domain: v => (typeof v === 'string' && v.length <= 80 && !hasLongDigitRun(v) && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(v) ? good(v) : BAD),
  flag: v => (typeof v === 'boolean' ? good(v) : BAD),
  // the only way a name enters: letters and digits, cut at 40, refused if empty or if it holds a run of 10 or more digits. Never returned in a tool reply.
  id: v => { if (typeof v !== 'string' || v.length > 400) return BAD; const c = v.replace(/[^A-Za-z0-9]/g, '').slice(0, 40); return c && !hasLongDigitRun(c) ? good(c) : BAD; },
};

export function check(type, v, ctx = {}) { const f = CHECKERS[type]; return f ? f(v, ctx) : BAD; }

// JSON Schema for a field of this type, for the schema the AI sees (generated from the data file, so the two cannot differ).
export function jsonType(type, members, rounded = false) {
  if (rounded && type === 'count') return { anyOf: [{ type: 'integer', minimum: 0, maximum: 999999999 }, { type: 'string', pattern: '^\\d{1,4}(\\.\\d)?[KM]$' }] };
  switch (type) {
    case 'enum': return { type: 'string', enum: [...members] };
    case 'count': return { type: 'integer', minimum: 0, maximum: 999999999 };
    case 'num2': return { type: 'number', minimum: 0, maximum: 9999999.99 };
    case 'money': return { type: 'number', minimum: 0, maximum: 999999999.99 };
    case 'count_k': return { type: 'string', pattern: '^\\d{1,4}(\\.\\d)?[KM]$' };
    case 'percent': return { type: 'number', minimum: 0, maximum: 100 };
    case 'score10': return { type: 'number', minimum: 0, maximum: 10 };
    case 'age': return { type: 'string', pattern: '^\\d{1,3} [a-z]+ ago$' };
    case 'day': return { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
    case 'order_no': return { type: 'string', pattern: '^#\\d{1,7}$' };
    case 'domain': return { type: 'string', maxLength: 80 };
    case 'flag': return { type: 'boolean' };
    case 'id': return { type: 'string', maxLength: 400 };
    default: return {};
  }
}
