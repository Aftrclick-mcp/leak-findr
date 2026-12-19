// Packs the two things an early user installs and writes the checksums. It publishes and uploads nothing.
//   node chrome-read/pack.mjs [outDir] [--mcp <folder>]
// Output in outDir (default chrome-read/release):
//   leak-findr-live-read-<version>.zip   the Chrome extension (chrome-read/dist), to unzip and "Load unpacked"
//   leak-findr-mcp-<version>.mcpb        the Claude Desktop file (a zip with manifest.json): the MCP server, its two dependencies, the example store
//   SHA256SUMS                           check with:  cd <outDir> && shasum -a 256 -c SHA256SUMS
// The packs are reproducible: files sorted, times fixed, no extra attributes, so the same source gives the same bytes (spec T12).
// Needs `zip`. The .mcpb is NOT run through Anthropic's `mcpb validate` here (that downloads a tool); do that once by hand.
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync, statSync, utimesSync, chmodSync, existsSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), mi = args.indexOf('--mcp');
const mcpDir = resolve(mi >= 0 ? args[mi + 1] : join(here, '..', 'mcp'));
const outDir = resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--mcp' && args[i - 1] !== '--modules') || join(here, 'release'));
const FIXED = new Date('2026-01-01T00:00:00Z');
const walk = d => readdirSync(d).sort().flatMap(f => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');

function zipDir(dir, out) {
  rmSync(out, { force: true });
  const files = walk(dir).map(f => f.slice(dir.length + 1));
  for (const f of files) { utimesSync(join(dir, f), FIXED, FIXED); chmodSync(join(dir, f), 0o644); }
  execFileSync('zip', ['-X', '-q', out, '-@'], { cwd: dir, input: files.join('\n') + '\n' });
}

// 1. the extension: build it fresh, then zip it
const extBuild = mkdtempSync(join(tmpdir(), 'lf-build-'));      // its own build folder, not the shared dist
execFileSync(process.execPath, [join(here, 'build.mjs'), '--out', extBuild, '--mcp', mcpDir], { stdio: 'inherit' });
const ext = JSON.parse(readFileSync(join(extBuild, 'manifest.json'), 'utf8'));   // stamped with the MCP's version by build.mjs
mkdirSync(outDir, { recursive: true });
const extZip = join(outDir, `leak-findr-live-read-${ext.version}.zip`);
const extStage = mkdtempSync(join(tmpdir(), 'lf-ext-'));
cpSync(extBuild, join(extStage, 'leak-findr'), { recursive: true });
zipDir(extStage, extZip);

// 2. the MCP server as a .mcpb: its own files plus the production dependencies copied from the install next to it
const mcpPkg = JSON.parse(readFileSync(join(mcpDir, 'package.json'), 'utf8'));
const stage = mkdtempSync(join(tmpdir(), 'lf-mcpb-'));
for (const p of ['src', 'data', 'vendor', 'fixtures/example-store', 'package.json']) cpSync(join(mcpDir, p), join(stage, p), { recursive: true });
const ni = args.indexOf('--modules');
const nm = [ni >= 0 ? args[ni + 1] : null, 'node_modules', '../node_modules', '../../node_modules'].filter(Boolean).map(p => resolve(mcpDir, p)).find(p => existsSync(join(p, '@modelcontextprotocol')));
if (!nm) throw new Error('no node_modules with the MCP dependencies next to ' + mcpDir);
const seen = new Set();
function take(name) {
  if (seen.has(name)) return; seen.add(name);
  const dir = join(nm, name), pj = join(dir, 'package.json');
  if (!existsSync(pj)) return;      // optional or peer dependency that is not installed
  cpSync(dir, join(stage, 'node_modules', name), { recursive: true, filter: s => !/[\\/](test|tests|\.github|docs)$/.test(s) });
  for (const d of Object.keys(JSON.parse(readFileSync(pj, 'utf8')).dependencies || {})) take(d);
}
for (const d of Object.keys(mcpPkg.dependencies || {})) take(d);
const tools = JSON.parse(readFileSync(join(mcpDir, 'data', 'tools.json'), 'utf8'));
const manifest = {
  manifest_version: '0.4', name: 'leak-findr-live-read', display_name: 'Leak Findr by aftrclick', version: ext.version,
  description: 'Reads your Shopify orders in your Chrome, after you click Read, and hands them to the Leak Findr tool on your computer.',
  author: { name: 'aftrclick', url: 'https://aftrclick.com' }, homepage: 'https://github.com/Aftrclick-mcp/leak-findr',
  repository: { type: 'git', url: 'https://github.com/Aftrclick-mcp/leak-findr' }, license: 'Apache-2.0',
  server: { type: 'node', entry_point: 'src/server.js', mcp_config: { command: 'node', args: ['${__dirname}/src/server.js'], env: { LEAK_FINDR_BRIDGE: '1' } } },
  tools: (tools.tools || tools).map(t => ({ name: t.name, description: (d => { const c = d.slice(0, 200); return d.length <= 200 ? d : c.slice(0, c.lastIndexOf('. ') + 1); })(String(t.description).split('\n')[0]) }))
};
writeFileSync(join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2));
const mcpb = join(outDir, `leak-findr-mcp-${ext.version}.mcpb`);
zipDir(stage, mcpb);

// 3. checksums
const sums = [extZip, mcpb].map(f => `${sha(f)}  ${f.slice(outDir.length + 1)}`).join('\n') + '\n';
writeFileSync(join(outDir, 'SHA256SUMS'), sums);
rmSync(extStage, { recursive: true, force: true }); rmSync(stage, { recursive: true, force: true });
console.log(sums + 'Verify: cd ' + outDir + ' && shasum -a 256 -c SHA256SUMS');
