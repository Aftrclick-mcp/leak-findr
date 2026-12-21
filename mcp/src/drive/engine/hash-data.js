// The sha256 of every packaged data file (data/sources/*.json, partners/*.json, checks-flags.json, thresholds.json), written to data/data-hashes.json.
// Run after ANY edit to one of those files:  node --input-type=module -e "import('./mcp/src/drive/engine/hash-data.js').then(m => m.writeHashes())"   (from v2/)
// The start-up check refuses a source whose file differs from this list (T-54); the suite fails the same way.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha } from './loader.js';

const DRIVE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function listDataFiles() {
  const out = ['checks-flags.json', 'thresholds.json'];
  for (const f of fs.readdirSync(path.join(DRIVE, 'data', 'sources')).sort()) if (f.endsWith('.json')) out.push('sources/' + f);
  if (fs.existsSync(path.join(DRIVE, 'data', 'problems.json'))) out.push('problems.json');      // round 2: the problem definitions are hashed too
  if (fs.existsSync(path.join(DRIVE, 'data', 'findings.json'))) out.push('findings.json');      // the finding-card wording and its limits (stale_days, match_quality_low) are hashed too
  if (fs.existsSync(path.join(DRIVE, 'data', 'pre-read-questions.json'))) out.push('pre-read-questions.json');      // run 3 item 13: the questions asked before each source is read are hashed too
  const pdir = path.join(DRIVE, 'partners');
  if (fs.existsSync(pdir)) for (const f of fs.readdirSync(pdir).sort()) if (f.endsWith('.json')) out.push('../partners/' + f);
  return out;
}
export const computeHashes = () => Object.fromEntries(listDataFiles().map(rel => [rel, sha(fs.readFileSync(path.join(DRIVE, 'data', rel)))]));
export function writeHashes() { fs.writeFileSync(path.join(DRIVE, 'data', 'data-hashes.json'), JSON.stringify(computeHashes(), null, 1) + '\n'); return listDataFiles().length; }
