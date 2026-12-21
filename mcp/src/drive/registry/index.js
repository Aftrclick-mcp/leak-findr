// The source registry, tag registry-v1 (addendum 4, section 9). One list: id, tool names, page ids, data file, owner. server.js builds SCHEMAS, the tool list and the skip enum from it;
// core.js builds the readers from it. Loaded from inside the package only.
import fs from 'node:fs';

const raw = JSON.parse(fs.readFileSync(new URL('./registry-v1.json', import.meta.url), 'utf8'));
const WORD = /^[a-z0-9_]{1,40}$/;
export const REGISTRY_VERSION = raw.version;
export const SOURCES = Object.freeze(raw.sources.map(s => Object.freeze({ ...s, tools: Object.freeze({ ...s.tools }), pages: Object.freeze([...s.pages]), engine_pages: Object.freeze([...(s.engine_pages || [])]) })));
export const byId = id => SOURCES.find(s => s.id === id) || null;
export const byJourneyKey = k => SOURCES.find(s => s.journey_key === k) || null;
export const byTool = name => { for (const s of SOURCES) { if (s.tools.file === name) return { source: s, kind: 'file' }; if (s.tools.page === name) return { source: s, kind: 'page' }; } return null; };
export const sourceTools = () => SOURCES.flatMap(s => [s.tools.file, s.tools.page]).filter(Boolean);
export const engineSources = () => SOURCES.filter(s => s.reader === 'engine');
// The ids the steps and skip tools accept: the journey keys (shipping is "courier" there), so the older callers keep working.
export const journeyKeys = () => SOURCES.map(s => s.journey_key);
export const skippableKeys = () => SOURCES.filter(s => s.id !== 'shopify').map(s => s.journey_key);

// A registry that breaks its own rules stops the server at start (a frozen list is only frozen if it is checked).
export function validateRegistry(list = SOURCES) {
  const ids = new Set(), tools = new Set(), keys = new Set();
  for (const s of list) {
    if (!WORD.test(s.id) || ids.has(s.id) || keys.has(s.journey_key)) throw new Error('registry: id');
    ids.add(s.id); keys.add(s.journey_key);
    if (!['A', 'B', 'C'].includes(s.owner) || !['money', 'tracking'].includes(s.group)) throw new Error('registry: owner');
    if (!s.pages.length || s.pages.some(p => !WORD.test(p))) throw new Error('registry: pages');
    if (!/^sources\/[a-z0-9_]+\.json$/.test(s.data_file) || !/^sources\/[a-z0-9_]+\.js$/.test(s.module)) throw new Error('registry: paths');
    for (const t of Object.values(s.tools)) { if (t === null) continue; if (!/^leak_findr_read_[a-z0-9_]+$/.test(t) || tools.has(t)) throw new Error('registry: tool'); tools.add(t); }
    if (!s.tools.page) throw new Error('registry: page tool');
    if ((s.engine_pages || []).length && (s.reader !== 'legacy_shopify' || s.engine_pages.some(p => !s.pages.includes(p)))) throw new Error('registry: engine pages');
  }
  return true;
}
validateRegistry();
