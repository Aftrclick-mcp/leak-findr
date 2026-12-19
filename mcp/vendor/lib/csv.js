// Export upload: the founder drops in the tool's own CSV report. Parsed on the laptop; personal columns are never kept,
// because only the recipe's listed columns are read and then scrubbed like any other read.

export function parseCsv(text) {
  text = String(text).replace(/^﻿/, '');
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? undefined : text.indexOf('\n'));
  const delim = [',', ';', '\t'].map(d => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter(r => r.some(x => x.trim() !== ''));
  if (!clean.length) return { headers: [], rows: [] };
  const headers = clean[0].map(h => h.trim());
  return { headers, rows: clean.slice(1).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))) };
}

const key = h => h.toLowerCase().replace(/[^a-z0-9]/g, '');

// Maps export rows to the recipe's fields by column heading. Returns rows keyed by field name, plus which fields were found.
export function mapExport(parsed, recipe) {
  if (!recipe.export) throw new Error('This tool has no export mapping yet');
  const byKey = new Map(parsed.headers.map(h => [key(h), h]));
  const found = {}, missing = [];
  for (const [field, heads] of Object.entries(recipe.export.columns)) {
    const h = heads.map(key).find(k => byKey.has(k));
    if (h) found[field] = byKey.get(h); else missing.push(field);
  }
  const rows = parsed.rows.map(r => Object.fromEntries(Object.entries(found).map(([f, h]) => [f, r[h]])));
  return { rows, found: Object.keys(found), missing };
}

// The recipe, rewritten so each field reads from its own name (used for export and screen reads).
export const byFieldName = recipe => ({ ...recipe, fields: recipe.fields.map(f => ({ ...f, path: f.name })) });
