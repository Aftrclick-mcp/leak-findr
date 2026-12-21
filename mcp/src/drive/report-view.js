// The report page, drawn from one plain view model (the design Vaishali approved on 21 Dec 2026).
// Both logos at the top, one problem with its chart, finding cards (short headline, one line, evidence folded under "How we know"), a large red button after every finding,
// "What we saw" per source, "Not read yet" with the exact export. System font stack (no Satoshi). No script here, no remote file. No fix steps.
// View model: { storeName, storeLogoUrl?, window, headline?: { title, lead, chart?, notes[] }, findings: [{ headline, short, chart?, how[], tags[] }],
//               saw: [{ label, lines[], unconfirmed? }], notRead: [{ label, export }], notices[], moreChecks?: { head, lines[] }, lead: string }
import { AFTRCLICK_LOGO_SVG } from './report-logo.js';
import { drawChart, esc } from './report-charts.js';
import { RW } from './report-wording.js';

export const MAILTO = 'mailto:hello@aftrclick.com';
const subject = (s, n = 110) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return encodeURIComponent(t.length > n ? t.slice(0, n - 1) + '\u2026' : t); };

export const CSS = `*{box-sizing:border-box}
body{margin:0;background:#F6F6F3;color:#15171C;font:16px/25px system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif}
.w{max-width:760px;margin:0 auto;padding:20px 18px 64px}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px 16px;flex-wrap:wrap}.st{display:flex;align-items:center;gap:10px;min-width:0}.sn{font-weight:800;font-size:17px;line-height:22px;overflow-wrap:anywhere;min-width:0}
.lg-a{height:40px;width:auto;display:block}
.lg-s{display:inline-grid;place-items:center;position:relative;width:56px;height:56px;border:2px solid #15171C;border-radius:12px;font-weight:900;font-size:28px;background:#fff;overflow:hidden}
.lg-s img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#fff}
.with{font-size:13px;color:#5A5D66;font-weight:700}
.rule{display:flex;align-items:center;margin:18px 0}
.rule i{flex:1;height:2px;background:#15171C}
.rule b{width:12px;height:12px;border-radius:50%;background:#B8222A}
.kick{font-size:13px;font-weight:700;color:#5A5D66;margin:0}
h1{font-size:32px;line-height:38px;font-weight:900;letter-spacing:-.015em;margin:6px 0 10px}
h2{font-size:22px;line-height:28px;font-weight:900;margin:0 0 4px}
h3{font-size:19px;line-height:25px;font-weight:900;margin:0 0 6px}
p{margin:8px 0}
.mute{color:#5A5D66;font-size:14px;line-height:21px}
.lead{font-size:17px;line-height:26px}
.card{border:2px solid #15171C;border-radius:12px;padding:18px;margin:16px 0;background:#fff}
.num{font-size:13px;font-weight:900;color:#B8222A;margin:0 0 4px}
.short{font-size:16px;line-height:24px;margin:6px 0 10px}
details{margin:10px 0 4px;font-size:14px;line-height:21px;color:#5A5D66}
summary{cursor:pointer;font-weight:700;color:#15171C;padding:6px 0;list-style:none}
summary::-webkit-details-marker{display:none}
summary:before{content:"+\\00a0";font-weight:900}
details[open] summary:before{content:"\\2013\\00a0"}
details p{margin:6px 0}
.tag{display:inline-block;font-size:12px;font-weight:700;border:2px solid #15171C;border-radius:6px;padding:0 6px;margin:2px 6px 2px 0;line-height:19px;color:#15171C}
.fix{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:52px;margin:12px 0 0;padding:12px 16px;background:#B8222A;color:#fff;border:2px solid #15171C;border-radius:10px;font-weight:900;font-size:17px;text-decoration:none}
.fix:after{content:"\\2192";font-weight:900}
.fix.big{min-height:64px;font-size:20px}
.addr{font-size:13px;color:#5A5D66;text-align:center;margin:6px 0 0}
.chart{margin:10px 0 4px}
.chart svg{width:100%;max-width:560px;height:auto;display:block}
ul{margin:6px 0;padding-left:20px}
.nc,.saw{list-style:none;padding:0}
.nc li{border-top:2px solid #15171C;padding:10px 0}
.nc strong{display:block}
.src{border-top:2px solid #15171C;padding:10px 0}
.src strong{display:block}
.src ul{font-size:14px;line-height:21px}
.copy{padding:12px 18px;border:2px solid #15171C;background:#F6F6F3;color:#15171C;font:inherit;font-weight:700;border-radius:10px;cursor:pointer}
@media(max-width:480px){h1{font-size:26px;line-height:32px}.lg-a{height:30px}.lg-s{width:44px;height:44px;font-size:22px}.card{padding:14px}}`;

const rule = '<div class="rule"><i></i><b></b></div>';
const btn = (subj, { big = false, text = RW.cta } = {}) => `<a class="fix${big ? ' big' : ''}" href="${MAILTO}?subject=${subject(subj)}">${esc(text)}</a><p class="addr">${esc(RW.or_email)}</p>`;
const tags = list => (list || []).map(x => `<span class="tag">${esc(x)}</span>`).join('');
const para = s => `<p>${esc(s)}</p>`;

export function storeMark(name, logoUrl, { withName = false } = {}) {
  const initial = esc(String(name || 'Your store').trim().charAt(0).toUpperCase() || 'S');
  const img = logoUrl && (/^https:\/\/[^\s"'<>]+$/.test(logoUrl) || /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(logoUrl)) ? `<img src="${esc(logoUrl)}" alt="" referrerpolicy="no-referrer">` : '';
  return `${withName && name ? `<span class="sn">${esc(name)}</span>` : ''}<span class="lg-s" role="img" aria-label="${esc(name || 'Your store')}">${initial}${img}</span>`;
}

function card(f, n) {
  const how = (f.how || []).filter(Boolean).map(para).join('');
  const lab = f.tags && f.tags.length ? `<p>${tags(f.tags)}</p>` : '';
  const sub = `Leak Findr report: fix finding ${n}, ${f.headline}`;
  return `<section class="card" id="f${n}"><p class="num">${esc(RW.finding.replace('{n}', n))}</p><h3>${esc(f.headline)}</h3>${f.reasonFor ? `<p class="mute">${esc(RW.reason_for.replace('{title}', f.reasonFor))}</p>` : ''}${f.short ? `<p class="short">${esc(f.short)}</p>` : ''}${drawChart(f.chart)}${how || lab ? `<details><summary>${esc(RW.how)}</summary>${how}${lab}</details>` : ''}${btn(sub)}</section>`;
}

export function renderReport(vm, { extraTail = '' } = {}) {
  const logoA = AFTRCLICK_LOGO_SVG.replace('<svg ', '<svg role="img" aria-label="aftrclick" class="lg-a" ');
  const o = [];
  o.push(`<div class="w">`);
  o.push(`<div class="top">${logoA}<span class="st"><span class="with">${esc(RW.with)}</span>${storeMark(vm.storeName, vm.storeLogoUrl, { withName: true })}</span></div>${rule}`);
  o.push(`<p class="kick">${esc(RW.kicker)}${vm.window ? ' \u00b7 ' + esc(vm.window) : ''}</p>`);
  const h = vm.headline;
  if (h) {
    o.push(`<h1>${esc(h.title)}</h1>`);
    if (h.lead) o.push(`<p class="lead">${esc(h.lead)}</p>`);
    o.push(drawChart(h.chart));
    for (const n of h.notes || []) o.push(`<p class="mute">${esc(n)}</p>`);
    if (h.cta) o.push(btn(`Leak Findr report: fix ${h.title}`, { big: true }));
  } else {
    o.push(`<h1>${esc(vm.lead || RW.none_headline)}</h1>`);
    for (const n of vm.leadNotes || []) o.push(`<p class="mute">${esc(n)}</p>`);
  }
  for (const n of vm.notices || []) o.push(`<p class="mute">${esc(n)}</p>`);
  if (vm.findings.length) {
    o.push(rule, `<h2>${esc(h ? (((n) => (n === 1 ? RW.reasons_one : RW.reasons.replace('{n}', n)))(vm.findings.filter(f => !f.background).length || vm.findings.length)) : RW.found_many)}</h2><p class="mute">${esc(RW.cards_hint)}</p>`);
    vm.findings.forEach((f, i) => o.push(card(f, i + 1)));
  }
  if (vm.saw && vm.saw.length) {
    o.push(rule, `<h2>${esc(RW.saw_head)}</h2><p class="mute">${esc(RW.saw_hint)}</p>`);
    for (const b of vm.saw) o.push(`<div class="src"><strong>${esc(b.label)}${b.unconfirmed ? ' <span class="tag">' + esc(RW.saw_unconfirmed) + '</span>' : ''}</strong><ul>${b.lines.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
  }
  if (vm.notRead && vm.notRead.length) {
    o.push(rule, `<h2>${esc(RW.not_read_head)}</h2><p class="mute">${esc(RW.not_read_hint)}</p><ul class="nc">${vm.notRead.map(x => (x.held ? `<li>${esc(x.export)}</li>` : `<li><strong>${esc(x.label)}</strong>${esc(x.export)}</li>`)).join('')}</ul>`);
  }
  if (vm.moreChecks && vm.moreChecks.lines.length) o.push(rule, `<h2>${esc(vm.moreChecks.head || RW.more_checks)}</h2>`, ...vm.moreChecks.lines.map(x => `<p class="mute">${esc(x)}</p>`));
  if (vm.findings.length) o.push(rule, `<h2>${esc(RW.cta_all_head)}</h2><p class="lead">${esc(RW.cta_all_lead)}</p>`, btn('Leak Findr report: fix all findings', { big: true, text: RW.cta_all }));
  else o.push(rule, `<p class="addr">${esc(RW.email)}</p>`);
  o.push(`<p class="mute" style="margin-top:24px">${esc(RW.footer)}</p>`, `<p class="mute">${esc(RW.privacy_foot)}</p>`);
  if (extraTail) o.push(extraTail);
  o.push('</div>');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(RW.title)}</title><style>${CSS}</style></head><body>${o.join('\n')}</body></html>`;
}
