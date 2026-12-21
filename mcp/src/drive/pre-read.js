// Run 3 item 13: the one short question asked just BEFORE each source is read (Vaishali, L166). The whole list is data/pre-read-questions.json (hashed like the other data files);
// this file only asks it and works out what an answer means. Adding GoKwik, Shopflo, WATI or Unicommerce later is an entry in that file, not code.
// The answer is the owner's word, relayed in chat by the AI with a one-time code: it is labelled "your answer" in What we saw, and it is never made up by the tool.
import { readPackageFile, hashOk } from './engine/loader.js';

let DEF = null;
try { const buf = readPackageFile('pre-read-questions.json'); if (!hashOk('pre-read-questions.json', buf)) throw new Error('hash_mismatch'); DEF = JSON.parse(buf.toString('utf8')); } catch { DEF = null; }
export const PRE_READ = DEF;
const fmt = (t, v) => String(t).replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
export const hasQuestion = key => !!DEF?.tools?.[key];
export const questionName = key => DEF?.tools?.[key]?.name || key;

export function questionText(key, code) {
  const q = DEF.tools[key], A = DEF.ask, list = q.choices.map(c => `${c.label} (id ${c.id})`).join('; ');
  return [fmt(A.head, { name: q.name }), fmt(A.question, { question: q.question }), fmt(q.pick === 'any' ? A.pick_any : A.pick_one, { list }), fmt(A.after, { ids: q.choices.map(c => c.id).join(', '), code })].join('\n');
}
export const wrongText = () => DEF.ask.wrong;

// ids: the choice ids the owner picked. Returns { ok:false } or { ok:true, read, framed, stop, notes[], ids, said[] }.
//   read: the source is read; framed: read, with the owner's description kept (for example 'paused'); stop: this version cannot go on; notes: one sentence each for What we saw.
export function evaluate(key, ids) {
  const q = DEF?.tools?.[key]; if (!q || !Array.isArray(ids) || !ids.length || ids.length > q.choices.length) return { ok: false };
  const set = [...new Set(ids)]; if (set.length !== ids.length || set.some(i => !q.choices.some(c => c.id === i))) return { ok: false };
  if (q.pick === 'one' && set.length !== 1) return { ok: false };
  const ch = set.map(i => q.choices.find(c => c.id === i));
  const read = ch.some(c => c.action === 'read' || c.action === 'read_framed'), stop = !read && ch.some(c => c.action === 'stop');
  const framed = ch.find(c => c.action === 'read_framed')?.frame || null;
  return { ok: true, ids: set, read, framed, stop, notes: ch.filter(c => c.note && !(c.action === 'read')).map(c => c.note), said: ch.map(c => c.label) };
}
