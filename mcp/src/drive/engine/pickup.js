// The one pick-up rule (addendum 3, section 3.1), moved here from core.js unchanged (addendum 4, section 3.2); each source passes a `classify` built from its `file` block.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readExport, TOO_BIG } from '../readfile.js';


const ALLOW = /\.csv$/i;
// Shared by every source. Only .csv files, directly inside the given folders, saved strictly after `since`
// (the steps call or 30 minutes ago, whichever is later), at most 12 judged, the size cap in readExport. `classify(text)` returns { ok: true, ...payload } or { fail: 'wrong'|'empty'|'outside'|'broken' }.
// Returns every file that passed (one only counts when it is the only one: two means ask), the failure kinds seen, and the keys of files passed over by naming another.
// `allow` is .csv unless a source names another extension in its `file` block (the Tag Manager container export is .json); the rule is otherwise unchanged.
export function pickUpFiles({ dirs, since, fileName, declined, applied, classify, allow = ALLOW }) {
  const cand = [], others = [];
  for (const dir of dirs) {
    let names; try { names = fs.readdirSync(dir); } catch { continue; }
    for (const n of names) {
      if (!allow.test(n) || n.length > 255 || /[\\/\0]/.test(n)) continue;
      let st; try { st = fs.lstatSync(path.join(dir, n)); } catch { continue; }
      if (!st.isFile() || st.mtimeMs <= since) continue;
      const k = `${dir}|${n}|${st.mtimeMs}`;
      if (fileName ? n !== fileName : declined.has(k)) { if (fileName) others.push(k); continue; }
      cand.push({ dir, name: n, mtime: st.mtimeMs, size: st.size });
    }
  }
  cand.sort((a, b) => b.mtime - a.mtime);
  const flags = { wrong: false, empty: false, outside: false, big: false, broken: false };
  const good = [];                                   // every file that passes every check; one is used only when it is the only one (F1)
  const passedNames = new Set();                     // same name in both folders: the newer is judged first; an older one is looked at only if the newer failed
  for (const c of cand.slice(0, 12)) {
    if (passedNames.has(c.name)) continue;
    const text = readExport(c.dir, c.name);
    if (text === TOO_BIG) { flags.big = true; continue; }
    if (text === null) continue;
    let r; try { r = classify(text); } catch { r = { fail: 'broken' }; }
    if (r.fail) { flags[r.fail] = true; continue; }
    passedNames.add(c.name);
    const sig = crypto.createHash('sha256').update(text).digest('hex');
    const key = `${c.dir}|${c.name}|${c.mtime}`;
    const dup = good.find(g => g.sig === sig);
    if (!dup) good.push({ ...r, sig, key, name: c.name, size: c.size, mtime: c.mtime, applied: applied.has(key) }); else if (applied.has(key)) dup.applied = true;    // the same file saved twice is one file
  }
  return { good, flags, others };
}

