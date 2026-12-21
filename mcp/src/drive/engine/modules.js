// Loads each source's optional module (drive/sources/<id>.js) from inside the package, at start. A missing module means no file route; a module that fails to load is Not checked for that route only.
import fs from 'node:fs';
import { SOURCES } from '../registry/index.js';

export async function loadModules() {
  const out = {};
  for (const s of SOURCES) {
    const url = new URL('../' + s.module, import.meta.url);
    if (!fs.existsSync(url)) continue;
    try { const m = await import(url.href); if (typeof m.classify === 'function') out[s.id] = m; } catch { /* that source has no file route */ }
  }
  return out;
}
