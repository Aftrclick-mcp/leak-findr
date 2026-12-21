// The report as one page (the design Vaishali approved on 21 Dec 2026), built by plain code: report-data.js makes one view model, report-view.js draws it, report-charts.js draws the charts.
// The report parts (journey.js reportParts) still give the findings, the "What we saw" blocks and the source lines; problems.js gives the one problem at the top.
// The delete question line is not on the page (the AI asks it in chat, section 5). A "Copy my list" button is added with one inline script the page's security policy allows by hash. No fix text anywhere.
import crypto from 'node:crypto';
import { reportParts } from '../journey.js';
import { buildViewModel } from './report-data.js';
import { renderReport } from './report-view.js';
import { RW } from './report-wording.js';

const COPY_SCRIPT = "document.getElementById('lfcopy').onclick=function(){var b=this;try{navigator.clipboard.writeText(JSON.parse(document.getElementById('lflist').textContent)).then(function(){b.textContent='Copied'},function(){})}catch(e){}}";
export const SCRIPT_HASH = "'sha256-" + crypto.createHash('sha256').update(COPY_SCRIPT).digest('base64') + "'";
const jsonInHtml = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// What "Copy my list" copies: the broken places as the report states them. Opening, where, how we checked. No fix.
export function listText(s, extra = []) {
  const L = [s.count, ''];
  s.findings.forEach((f, i) => { L.push(`${i + 1}. ${f.opening}`, `Where: ${f.why}`); for (const r of f.read) L.push(`How we checked: ${r}`); L.push(''); });
  extra.forEach((f, i) => { L.push(`${s.findings.length + i + 1}. ${f.headline}`, f.short); for (const r of f.how || []) L.push(r); L.push(''); });
  return L.join('\n').trim();
}

const isoToday = now => { try { return new Date(typeof now === 'function' ? now() : now).toISOString().slice(0, 10); } catch { return null; } };
const DATA_LOGO = /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/;      // run 3 item 11: the logo is inlined, so the page makes no request for it
const safeLogo = u => (typeof u === 'string' && ((/^https:\/\/[^\s"'<>]+$/.test(u) && u.length < 500) || (DATA_LOGO.test(u) && u.length < 450000)) ? u : null);

export function buildReportPage(state, now, journey, { offer, notChecked, engine = [], readiness = null, seen = null, seenHead = '', problems = null, codAnswer = null, storeLogoUrl = null, storeName = null, framing = {}, shippingHeld = false } = {}) {
  const parts = reportParts(state, now, journey, { notChecked, engine, readiness, seen, seenHead, codAnswer });
  const logo = safeLogo(storeLogoUrl);
  const vm = buildViewModel({ state, parts, problems, kept: problems?.kept || null, seen, engine, storeLogoUrl: logo, storeNameOverride: storeName, framing, codAnswer, shippingHeld, today: isoToday(now) });
  const tail = `<p><button id="lfcopy" class="copy" type="button">${RW.copy}</button></p>\n<script type="application/json" id="lflist">${jsonInHtml(listText(parts.s, vm.findings.filter(f => f.problem)))}</script>\n<script>${COPY_SCRIPT}</script>`;
  const html = renderReport(vm, { extraTail: tail });
  const img = logo ? (logo.startsWith('data:') ? ' img-src data:;' : ` img-src ${new URL(logo).origin};`) : '';
  return { html, parts, vm, broken: parts.s.broken, csp: `default-src 'none'; style-src 'unsafe-inline';${img} script-src ${SCRIPT_HASH}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` };
}
