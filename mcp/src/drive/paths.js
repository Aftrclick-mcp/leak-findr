// Where an exported file can have been saved. Reads settings only, writes nothing, makes no network call.
// Windows: Downloads comes from Windows' own known-folder setting (it is often moved), not from an assumed %USERPROFILE%\Downloads (ruling 7).
// Every OS: the download folder set in the owner's Chrome profile settings is looked at first, when it is set.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const SHELL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders';
const DOWNLOADS_GUID = '{374DE290-123F-4565-9164-39C4925E467B}';
const MAX_PREFS = 8 * 1024 * 1024;
const modFor = platform => (platform === 'win32' ? path.win32 : path.posix);

// %NAME% in a Windows path, from the environment (case-insensitive, as Windows does it). An unknown name is left as it is.
export function expandWinVars(v, env) {
  const upper = Object.fromEntries(Object.entries(env).map(([k, x]) => [k.toUpperCase(), x]));
  return String(v).replace(/%([^%]+)%/g, (m, k) => (upper[k.toUpperCase()] ?? m));
}

// Real registry read through reg.exe (a local program, Windows only). null when it cannot be read.
export function readRegistry(key, name) {
  try {
    const out = execFileSync('reg', ['query', key, '/v', name], { encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = out.match(/REG_(?:EXPAND_)?SZ\s+(.+?)\r?$/m);
    return m ? m[1].trim() : null;
  } catch { return null; }
}

export function systemDownloads({ platform = process.platform, env = process.env, home = null, reg = readRegistry } = {}) {
  if (platform === 'win32') {
    const profile = env.USERPROFILE || home;
    let v = null;
    try { v = reg(SHELL_KEY, DOWNLOADS_GUID); } catch { v = null; }
    if (v) {
      const p = expandWinVars(v, env);
      if (path.win32.isAbsolute(p) && !/%/.test(p)) return path.win32.normalize(p);
    }
    return profile ? path.win32.join(profile, 'Downloads') : null;
  }
  const h = home || env.HOME;
  return h ? path.posix.join(h, 'Downloads') : null;
}

export function chromeRoot({ platform = process.platform, env = process.env, home = null } = {}) {
  const m = modFor(platform), h = home || (platform === 'win32' ? env.USERPROFILE : env.HOME);
  if (platform === 'win32') { const base = env.LOCALAPPDATA || (h && m.join(h, 'AppData', 'Local')); return base ? m.join(base, 'Google', 'Chrome', 'User Data') : null; }
  if (!h) return null;
  return platform === 'darwin' ? m.join(h, 'Library', 'Application Support', 'Google', 'Chrome') : m.join(h, '.config', 'google-chrome');
}

const listDirDefault = d => fs.readdirSync(d, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
const readTextDefault = f => { const st = fs.statSync(f); if (!st.isFile() || st.size > MAX_PREFS) return null; return fs.readFileSync(f, 'utf8'); };

// v1, every profile. No longer used by exportFolders (ruling, 19 Dec: only the profile in use). Kept until the tests that name it can be retired.
export function chromeDownloadDirs({ platform = process.platform, env = process.env, home = null, listDir = listDirDefault, readText = readTextDefault } = {}) {
  const m = modFor(platform), root = chromeRoot({ platform, env, home });
  if (!root) return [];
  let profiles = [];
  try { profiles = listDir(root).filter(n => n === 'Default' || /^Profile \d{1,3}$/.test(n)).sort(); } catch { return []; }
  const out = [];
  for (const p of profiles) {
    try {
      const txt = readText(m.join(root, p, 'Preferences'));
      const d = txt ? JSON.parse(txt)?.download?.default_directory : null;
      if (typeof d === 'string' && d.length > 0 && d.length <= 1024 && !d.includes('\0') && m.isAbsolute(d)) out.push(m.normalize(d));
    } catch { /* unreadable settings are skipped */ }
  }
  return out;
}

// The download folder of the one Chrome profile in use. The AI names the profile; anything that is not "Default" or "Profile N" means Default. Only that one key of that one file is read.
export const profileName = v => (typeof v === 'string' && /^(Default|Profile \d{1,3})$/.test(v.trim()) ? v.trim() : 'Default');
export function chromeDownloadDir({ platform = process.platform, env = process.env, home = null, readText = readTextDefault, profile = 'Default' } = {}) {
  const m = modFor(platform), root = chromeRoot({ platform, env, home });
  if (!root) return null;
  try {
    const txt = readText(m.join(root, profileName(profile), 'Preferences'));
    const d = txt ? JSON.parse(txt)?.download?.default_directory : null;
    return typeof d === 'string' && d.length > 0 && d.length <= 1024 && !d.includes('\0') && m.isAbsolute(d) ? m.normalize(d) : null;
  } catch { return null; }
}

// Folders to look in, the profile in use's own setting first, then the system Downloads folder. No repeats.
export function exportFolders(opt = {}) {
  const platform = opt.platform || process.platform, m = modFor(platform);
  const list = [chromeDownloadDir(opt), systemDownloads(opt)].filter(Boolean);
  const seen = new Set(), out = [];
  for (const d of list) { const k = platform === 'win32' ? m.normalize(d).toLowerCase() : m.normalize(d); if (!seen.has(k)) { seen.add(k); out.push(d); } }
  return out;
}
