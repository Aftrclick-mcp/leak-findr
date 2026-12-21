// J2, the start page: one checkbox, unticked at the start, and the owner's tick remembered in one small marker file (~/.leak-findr/start-box).
// Served by the same loopback server as the report (token, Host, Origin, loopback only). Nothing here sends anything: the count stays off (COUNT_URL empty).
// The marker holds {"ticked":true,"terms":version,"at":tick time} (strict mode, real entry) or only {"ticked":true} (library default). It is the one file this tool writes outside the drop folder; delete does not remove it (the tick is remembered across runs).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { homeDir } from '../read.js';
import { COUNT_URL } from '../count.js';

export const PRIVACY_URL = 'https://aftrclick.com/leak-findr/privacy/';   // WordPress page 626 (L121). Not edited by us.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const WIN = process.platform === 'win32';

// The terms text the tick was given for. A marker with any other version (older, newer or unknown) counts as unticked (T-29, exact match).
export const TERMS_VERSION = 'draft-2026-12-20';
const SAFE_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export const markerPath = env => { const h = homeDir(env); return h ? path.join(h, '.leak-findr', 'start-box') : null; };

// strict: the marker must hold the current terms version and a tick time (v0.5 real entry). Not strict: the old {"ticked":true} shape still counts (library default).
export function readMarker(env, { strict = false } = {}) {
  const f = markerPath(env); if (!f) return false;
  try {
    const st = fs.lstatSync(f);
    if (!st.isFile() || st.size > 200) return false;                       // a link, a folder or a big file is not our marker
    const v = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!v || v.ticked !== true) return false;
    if (!strict) return true;
    return v.terms === TERMS_VERSION && typeof v.at === 'string' && SAFE_AT.test(v.at) && !Number.isNaN(Date.parse(v.at));
  } catch { return false; }
}

// Returns true if the marker now matches the wish; false if it could not be written (the tick still holds for this run).
export function writeMarker(env, ticked, { strict = false, at = new Date() } = {}) {
  const f = markerPath(env); if (!f) return false;
  try {
    const dir = path.dirname(f);
    let st = null; try { st = fs.lstatSync(dir); } catch { st = null; }
    if (st && (st.isSymbolicLink() || !st.isDirectory())) return false;
    if (!st) fs.mkdirSync(dir, { mode: 0o700 });
    if (!ticked) { fs.rmSync(f, { force: true }); return true; }
    let ex = null; try { ex = fs.lstatSync(f); } catch { ex = null; }
    if (ex && (ex.isSymbolicLink() || !ex.isFile())) return false;
    const tmp = `${f}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, (strict ? JSON.stringify({ ticked: true, terms: TERMS_VERSION, at: at.toISOString() }) : '{"ticked":true}') + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, f);
    return true;
  } catch { return false; }
}

export function buildStartPage(W, { ticked }) {
  const script = `var c=document.getElementById('lfbox'),m=document.getElementById('lfmsg'),T=${JSON.stringify({ on: W.box_done, off: W.box_off, err: W.box_error }).replace(/</g, '\\u003c')};c.onchange=function(){var on=c.checked;fetch('tick',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticked:on})}).then(function(r){if(!r.ok)throw 0;m.textContent=on?T.on:T.off}).catch(function(){c.checked=!on;m.textContent=T.err})}`;
  const hash = "'sha256-" + crypto.createHash('sha256').update(script).digest('base64') + "'";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Leak Findr by aftrclick</title></head><body style="margin:0;background:#F6F6F3">
<div style="max-width:560px;margin:0 auto;padding:24px 20px;color:#15171C;font:16px/24px system-ui,'Segoe UI',Roboto,Arial,sans-serif">
<p style="margin:0 0 12px;font-weight:900;font-size:20px;letter-spacing:-.02em">aftrclick</p>
<div style="height:2px;background:#15171C;position:relative;margin:0 0 28px"><span style="position:absolute;right:0;top:-4px;width:10px;height:10px;border-radius:50%;background:#B8222A"></span></div>
<p style="margin:0 0 20px;font-size:24px;line-height:30px;font-weight:900">Leak Findr by aftrclick</p>
<label style="display:flex;gap:14px;align-items:flex-start;border:2px solid #15171C;border-radius:10px;padding:16px;background:#fff;cursor:pointer"><input type="checkbox" id="lfbox"${ticked ? ' checked' : ''} style="flex:none;width:28px;height:28px;margin:0;accent-color:#B8222A"><span style="font-weight:700">${esc(COUNT_URL ? W.box_label : (W.box_start || 'Start my audit'))}</span></label>
<p style="margin:14px 0 0;font-size:14px">${esc(W.start_privacy)}</p>
<p style="margin:10px 0 0;font-size:14px"><a href="${PRIVACY_URL}" target="_blank" rel="noopener noreferrer" style="color:#15171C;font-weight:700">${esc(W.box_privacy)}</a></p>
<p id="lfmsg" aria-live="polite" style="margin:14px 0 0;min-height:24px;color:#5A5D66"></p>
</div><script>${script}</script></body></html>`;
  return { html, csp: `default-src 'none'; style-src 'unsafe-inline'; script-src ${hash}; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` };
}
void WIN;
