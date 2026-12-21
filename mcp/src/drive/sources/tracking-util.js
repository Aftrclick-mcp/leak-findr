// Small helpers shared by the tracking sources and checks (Builder C). Plain code: no network, no free text kept. Not a registry module (it has no `classify`).

// A tiny CSV reader (quotes, doubled quotes, CRLF). Returns rows of cells. Nothing is evaluated.
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
// "14,414.37", "8.00", "--" -> number (a dash is 0). null when it is not a number.
export function num(v) { const t = String(v ?? '').trim().replace(/[,₹\s]/g, ''); if (t === '' || /^[-—–]+$/.test(t)) return 0; return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; }
// The index of the first header row holding every wanted heading group (each group is a plain list of accepted headings), else -1.
export function findHeader(rows, groups, optional = []) {
  const norm = s => String(s).trim().toLowerCase();
  for (let i = 0; i < Math.min(rows.length, 12); i++) {
    const cells = rows[i].map(norm);
    const map = {}; let ok = true;
    for (const [field, names] of Object.entries(groups)) { const idx = cells.findIndex(c => names.map(norm).includes(c)); if (idx < 0) { if (!optional.includes(field)) { ok = false; break; } } else map[field] = idx; }
    if (ok) return { at: i, map };
  }
  return { at: -1, map: {} };
}
// Age text ("2 hours ago") -> hours, or null.
export function ageHours(s) {
  const m = /^(\d{1,3}) ([a-z]+) ago$/.exec(String(s)); if (!m) return null;
  const n = Number(m[1]), u = m[2].replace(/s$/, '');
  const h = { minute: 1 / 60, hour: 1, day: 24, week: 168, month: 720 }[u];
  return h === undefined ? null : n * h;
}
// The id a module compares an event or action by: lower-case letters and digits only.
export const key = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
