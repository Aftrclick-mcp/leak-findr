// Tool schemas generated from the data file, so the schema the AI sees and the shape the engine enforces cannot differ (addendum 4, section 3.1).
// The zod side is deliberately loose (a record): the engine checks the shape inside, so a refusal never echoes a key or value the AI sent (T-41).
import { z } from 'zod';
import { jsonType } from './types.js';

export function pageToolJson(def, pageIds, base = {}) {
  const rowProps = {}, figProps = {}, rowOwners = {}, figOwners = {}, fromTo = [], listPages = [], figurePages = [], firstFields = [], totals = [];
  const ids = new Set(pageIds);
  for (const [pid, p] of Object.entries(def.pages)) {
    for (const [n, f] of Object.entries(p.fields || {})) {
      if (!rowProps[n] || f.rounded_ok) rowProps[n] = jsonType(f.type, f.enum ? def.enums[f.enum] : null, !!f.rounded_ok);
      if (ids.has(pid)) (rowOwners[n] = rowOwners[n] || []).push(`${pid} (${f.optional ? 'optional' : 'required'})`);
    }
    for (const [n, f] of Object.entries(p.figures || {})) {
      if (!figProps[n]) figProps[n] = jsonType(f.type, f.enum ? def.enums[f.enum] : null);
      if (ids.has(pid)) (figOwners[n] = figOwners[n] || []).push(`${pid} (optional: send it only if the page shows it)`);
    }
    if (!ids.has(pid)) continue;
    (p.kind === 'figures' ? figurePages : listPages).push(pid);
    if (p.kind !== 'figures' && p.total) totals.push(`${pid}: ${p.total.required ? 'required' : 'optional'}${p.total.label ? ', the screen shows "' + p.total.label + '"' : ''}`);
    if (p.kind !== 'figures') firstFields.push(`${pid}: ${Object.keys(p.fields)[0]}`);
    fromTo.push(`${pid}: ` + (p.window === 'asked' ? 'dates as YYYY-MM-DD, from not after to'
      : p.window === 'shown' ? `from and to both exactly ${p.window_labels.map(l => '"' + l + '"').join(' or ')}` : 'the word none in both from and to'));
  }
  for (const [n, o] of Object.entries(rowOwners)) rowProps[n] = { ...rowProps[n], description: `Row field of page_id ${o.join('; ')}.` };
  for (const [n, o] of Object.entries(figOwners)) figProps[n] = { ...figProps[n], description: `Figure of page_id ${o.join('; ')}.` };
  const rowsDesc = `For list pages only${listPages.length ? ` (${listPages.join(', ')})` : ''}; a figure page takes figures, not rows. The first field of a list page must differ on every row (${firstFields.join('; ')}).`;
  const figsDesc = `For figure pages only${figurePages.length ? ` (${figurePages.join(', ')})` : ''}; a list page takes rows, not figures.`;
  return { ...base, type: 'object', additionalProperties: false,
    properties: {
      page_id: { type: 'string', enum: [...pageIds] },
      account: { type: 'string', maxLength: 400, description: 'The account name the page shows, never its number. Send the same name on every page of one source. Letters and digits only are kept.' },
      from: { type: 'string', description: `Per page_id, send: ${fromTo.join('; ')}.` },
      to: { type: 'string', description: `Per page_id, send: ${fromTo.join('; ')}.` },
      page: { type: 'integer', minimum: 1, maximum: 1000 }, shown: { type: 'integer', minimum: 1, maximum: 250 }, of: { type: 'integer', minimum: 1, description: `The total the screen itself shows, for list pages only. Per page_id: ${totals.join('; ')}. Where it is required, send it on the last page at least, or the read is refused. It must equal all the rows you sent across the pages of that read.` }, last: { type: 'boolean' },
      rows: { type: 'array', maxItems: 250, description: rowsDesc, items: { type: 'object', additionalProperties: false, properties: rowProps } },
      figures: { type: 'object', additionalProperties: false, description: figsDesc, properties: figProps },
      account_ok: { type: 'string', maxLength: 40, description: 'Send alone, with only the value the tool gave, or the word no.' },
    }, required: [] };
}
export const pageToolZod = () => z.record(z.any());
export const fileToolJson = base => ({ ...base, type: 'object', additionalProperties: false, properties: { file_name: { type: 'string', maxLength: 255 }, account_ok: { type: 'string', maxLength: 40 } }, required: [] });
export const fileToolZod = () => z.record(z.any());
