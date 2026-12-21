// Finds the NEW check modules (drive/checks/money/*.js and drive/checks/tracking/*.js) inside the package. Nothing runs them unless data/checks-flags.json says served:true (run.js, contract.js).
import fs from 'node:fs';
import { validateModule } from '../registry/contract.js';

export async function loadCheckModules() {
  const out = [];
  for (const group of ['money', 'tracking']) {
    const dir = new URL(`../checks/${group}/`, import.meta.url);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!/^[a-z0-9_]+\.js$/.test(f)) continue;
      try { const m = await import(new URL(f, dir).href); if (!validateModule(m)) out.push(m); } catch { /* a module that fails to load is simply absent */ }
    }
  }
  return out;
}
