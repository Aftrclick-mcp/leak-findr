// Copies the live-read extension to dist/ (load unpacked). No bundler, no runtime dependency.
//   node chrome-read/build.mjs        -> chrome-read/dist       (the manifest as shipped)
//   node chrome-read/build.mjs test   -> chrome-read/dist-test  (tests only: site access granted up front so no one has to click Chrome's prompt; never shipped)
// The pinned extension key (manifest "key") is not set yet: see the change note (the guard blocked making the key pair).
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
//   --out <folder> builds into that folder instead (tests and packing use their own temporary folders, so parallel runs never share dist)
const root = fileURLToPath(new URL('.', import.meta.url)), test = process.argv[2] === 'test', oi = process.argv.indexOf('--out');
const out = oi > 0 ? process.argv[oi + 1].replace(/\/?$/, '/') : root + (test ? 'dist-test/' : 'dist/');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
for (const p of ['manifest.json', 'icons', 'panel', 'src']) cpSync(root + p, out + p, { recursive: true });
// the version has one source, the MCP's package.json: --mcp <folder>, else ../mcp
const mi = process.argv.indexOf('--mcp');
const mcpPkg = [mi > 0 ? process.argv[mi + 1] + '/package.json' : null, root + '../mcp/package.json'].filter(Boolean).find(existsSync);
if (!mcpPkg) throw new Error('cannot find the MCP package.json to take the version from');
const stamped = JSON.parse(readFileSync(out + 'manifest.json', 'utf8'));
stamped.version = JSON.parse(readFileSync(mcpPkg, 'utf8')).version;
writeFileSync(out + 'manifest.json', JSON.stringify(stamped, null, 2));
if (test) {
  const m = JSON.parse(readFileSync(out + 'manifest.json', 'utf8'));
  m.name += ' (test)'; m.host_permissions = [...(m.host_permissions || []), ...(m.optional_host_permissions || [])];
  writeFileSync(out + 'manifest.json', JSON.stringify(m, null, 2));
}
console.log('built', out);
