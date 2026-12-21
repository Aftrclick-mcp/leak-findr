// Inline SVG charts for the report, drawn from kept figures only (no script, no remote file). Same kinds as the approved design (21 Dec 2026):
// bars by day, before and after pairs, horizontal bars, a last-received timeline, one split bar. Every function takes plain data and returns an HTML string ('' when there is nothing to draw).
// Flat: ink #15171C, red #B8222A, grey lines. System font stack (no Satoshi).
const INK = '#15171C', RED = '#B8222A', MUTE = '#5A5D66', LINE = '#D4D4CD', GREY = '#9A9CA4', PAPER = '#F6F6F3';
const FONT = "system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif";
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = v => (Math.round(v * 10) / 10).toLocaleString('en-IN');
const n0 = v => Math.round(v).toLocaleString('en-IN');
const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dm = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso)); return m ? `${+m[3]} ${MON[+m[2] - 1]}` : String(iso); };
const dayMs = iso => Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z');

const svg = (w, h, body, label) => `<div class="chart"><svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}" font-family="${FONT}">${body}</svg></div>`;
const t = (x, y, s, size = 12, anchor = 'start', fill = MUTE, weight = 400) => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}" font-weight="${weight}">${esc(s)}</text>`;

// Horizontal bars. items: [{ name, value, note?, color?, text? }]. text = the printed value (default: the number).
export function hbars(items, label, { w = 400, row = 30, lw = 150 } = {}) {
  items = (items || []).filter(i => i && Number.isFinite(Number(i.value)));
  if (!items.length) return '';
  // run 3 item 10: nothing clips at 360 px. A long name wraps to two lines (the label column widens to fit the longest line), and the bar leaves room for the printed value.
  const wrap = name => { const words = String(name).split(/\s+/), lines = ['']; for (const wd of words) { const cur = lines[lines.length - 1]; if ((cur + ' ' + wd).trim().length <= 20 || !cur) lines[lines.length - 1] = (cur + ' ' + wd).trim(); else lines.push(wd); } return lines.slice(0, 2).map((l, k, a) => (k === 1 && a.length === 2 && lines.length > 2 ? l + '\u2026' : l)); };
  const lab = items.map(it => wrap(it.name)), tx = items.map(it => String(it.text ?? n0(it.value)));
  lw = Math.min(200, Math.max(lw, Math.ceil(Math.max(...lab.flat().map(l => l.length)) * 7.4) + 12));
  const tw = Math.max(...tx.map(x => x.length)) * 7.6 + 8, avail = Math.max(w - lw - tw - 14, 20);
  const mx = Math.max(...items.map(i => num(i.value))) || 1, twoLine = lab.some(l => l.length > 1), rowH = row + (items.some(i => i.note) ? 12 : 0) + (twoLine ? 8 : 0), out = [];
  items.forEach((it, i) => {
    const y = 6 + i * rowH, bw = Math.max(avail * num(it.value) / mx, 2), ly = y + (lab[i].length > 1 ? 14 : 19);
    lab[i].forEach((l, k) => out.push(t(lw - 8, ly + k * 13, l, 12, 'end', INK, 700)));
    out.push(`<rect x="${lw}" y="${y + 5}" width="${bw.toFixed(1)}" height="20" fill="${it.color || INK}"/>`, t(lw + bw + 6, y + 19, tx[i], 12, 'start', INK, 700));
    if (it.note) out.push(t(lw - 8, y + 31 + (lab[i].length > 1 ? 8 : 0), it.note, 10, 'end'));
  });
  return svg(w, rowH * items.length + 10, out.join(''), label);
}

// Bars by day with a split date and dashed averages. days: [{ date, value }], split: 'YYYY-MM-DD' (bars from there are red).
export function barsByDay({ days, split = null, unit = 'Orders a day', caption = '' }, label) {
  days = (days || []).filter(d => d && /^\d{4}-\d{2}-\d{2}/.test(String(d.date)));
  if (days.length < 2) return '';
  const W = 400, H = 220, L = 42, R = 6, T = 14, B = 40, mx = Math.max(1, ...days.map(d => num(d.value)));
  const step = mx <= 10 ? 2 : mx <= 30 ? 5 : mx <= 100 ? 20 : Math.pow(10, Math.floor(Math.log10(mx))), top = Math.ceil(mx / step) * step;
  const pw = (W - L - R) / days.length, o = [];
  for (let v = 0; v <= top; v += step) { const y = T + (H - T - B) * (1 - v / top); o.push(`<line x1="${L}" x2="${W - R}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${LINE}" stroke-width="1"/>`, t(L - 6, y + 4, n0(v), 11, 'end')); }
  const si = split ? days.findIndex(d => String(d.date).slice(0, 10) >= split) : -1;
  days.forEach((d, i) => { const hgt = (H - T - B) * num(d.value) / top; o.push(`<rect x="${(L + i * pw + 1).toFixed(1)}" y="${(H - B - hgt).toFixed(1)}" width="${Math.max(pw - 2, 1).toFixed(1)}" height="${hgt.toFixed(1)}" fill="${si >= 0 && i >= si ? RED : INK}"/>`); });
  const avg = (a, b) => { const s = days.slice(a, b); return s.length ? s.reduce((x, d) => x + num(d.value), 0) / s.length : 0; };
  const periods = si > 1 && si < days.length - 1 ? [[0, si], [si, days.length]] : [[0, days.length]];
  for (const [a, b] of periods) { const r = avg(a, b), y = T + (H - T - B) * (1 - r / top); o.push(`<line x1="${(L + a * pw).toFixed(1)}" x2="${(L + b * pw).toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${GREY}" stroke-width="3" stroke-dasharray="6 4"/>`, `<text x="${(L + (a + b) / 2 * pw).toFixed(1)}" y="${(y - 6).toFixed(1)}" font-size="12" text-anchor="middle" fill="${INK}" font-weight="700" stroke="${PAPER}" stroke-width="6" paint-order="stroke">${f1(r)} a day</text>`); }
  if (si > 0) { const x = L + si * pw; o.push(`<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${T}" y2="${H - B}" stroke="${RED}" stroke-width="2"/>`, t(x + 4, T + 10, dm(days[si].date), 12, 'start', RED, 700)); }
  const last = days.length - 1, ticks = [0, Math.round(last / 3), Math.round(2 * last / 3), last];
  for (const i of [...new Set(ticks)]) o.push(t(L + i * pw + pw / 2, H - B + 16, dm(days[i].date), 11, i === last ? 'end' : i === 0 ? 'start' : 'middle'));
  o.push(t(L, H - 6, caption || (si > 0 ? 'Each bar is a day. Red: from the change. Dashed: average.' : 'Each bar is a day. Dashed: average.'), 11), `<text transform="translate(10,${(H - B) / 2 + 10}) rotate(-90)" font-size="11" fill="${MUTE}" text-anchor="middle">${esc(unit)}</text>`);
  return svg(W, H, o.join(''), label);
}

// Before and after pairs. groups: [{ name, before: { label, value, text }, after: { label, value, text } }]
export function beforeAfter(groups, label) {
  groups = (groups || []).filter(g => g && g.before && g.after).slice(0, 3);
  if (!groups.length) return '';
  const W = 400, H = 200, gw = (W - 20) / groups.length, o = [];
  groups.forEach((g, gi) => {
    const gx = 10 + gi * gw, mx = Math.max(num(g.before.value), num(g.after.value)) || 1, bw = (gw - 40) / 2 - 10;
    o.push(t(gx + gw / 2, 16, g.name, 12, 'middle', INK, 700));
    [g.before, g.after].forEach((b, bi) => { const bh = 120 * num(b.value) / mx, x = gx + 20 + bi * (bw + 20); o.push(`<rect x="${x.toFixed(1)}" y="${(160 - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${bi ? RED : INK}"/>`, t(x + bw / 2, 160 - bh - 6, b.text ?? f1(b.value), 12, 'middle', INK, 700), t(x + bw / 2, 178, b.label, 11, 'middle')); });
  });
  return svg(W, H, o.join(''), label);
}

// Last received timeline. events: [{ name, last: 'YYYY-MM-DD' }], from/to: window days, mark: 'YYYY-MM-DD' (red line). A dot is red when the event stopped before `to`.
export function lastReceived({ events, from, to, mark = null }, label) {
  events = (events || []).filter(e => e && e.last);
  if (!events.length || !from || !to) return '';
  // run 3 (critic r1, item 4): a long event name wraps to two lines and the label column widens to fit, so nothing is cut at 360 px
  const wrapN = name => { const words = String(name).split(/\s+/), lines = ['']; for (const wd of words) { const cur = lines[lines.length - 1]; if ((cur + ' ' + wd).trim().length <= 20 || !cur) lines[lines.length - 1] = (cur + ' ' + wd).trim(); else lines.push(wd); } const out = []; for (const l of lines) { for (let i = 0; i < l.length; i += 24) out.push(l.slice(i, i + 24)); } return out.slice(0, 3); };
  const labs = events.map(e => wrapN(e.name)), tall = labs.some(l => l.length > 1);
  const W = 400, row = tall ? 38 : 26, L = Math.min(190, Math.max(118, Math.ceil(Math.max(...labs.flat().map(l => l.length)) * 7.4) + 14)), a = dayMs(from), b = dayMs(to), span = Math.max(1, (b - a) / 864e5), H = row * events.length + 44, o = [];
  const X = d => L + (W - L - 20) * Math.min(Math.max((dayMs(d) - a) / 864e5, 0), span) / span;
  for (const d of [from, mark, to].filter(Boolean)) o.push(`<line x1="${X(d).toFixed(1)}" x2="${X(d).toFixed(1)}" y1="6" y2="${H - 34}" stroke="${d === mark ? RED : LINE}" stroke-width="${d === mark ? 2 : 1}"/>`, t(X(d), H - 20, dm(d), 11, 'middle', d === mark ? RED : MUTE));
  events.forEach((e, i) => { const y = 18 + i * row, live = String(e.last).slice(0, 10) >= to, x = X(e.last); labs[i].forEach((l, k) => o.push(t(L - 8, y + 4 - (labs[i].length - 1) * 6 + k * 13, l, 12, 'end', INK, 700))); o.push( `<line x1="${L}" x2="${x.toFixed(1)}" y1="${y}" y2="${y}" stroke="${live ? INK : GREY}" stroke-width="3"/>`, `<circle cx="${x.toFixed(1)}" cy="${y}" r="7" fill="${live ? INK : RED}"/>`); });
  o.push(t(6, H - 4, 'Dot: the last day it arrived. Red: it stopped before the end.', 11));
  return svg(W, H, o.join(''), label);
}

// One split bar. parts: [{ label, value, color? }] (first = ink, second = red)
export function splitBar(parts, label) {
  parts = (parts || []).filter(p => p && num(p.value) >= 0);
  const tot = parts.reduce((s, p) => s + num(p.value), 0);
  if (parts.length < 2 || !tot) return '';
  const W = 400, H = 70, o = []; let x = 10;
  parts.slice(0, 2).forEach((p, i) => { const w = (W - 20) * num(p.value) / tot; o.push(`<rect x="${x.toFixed(1)}" y="10" width="${w.toFixed(1)}" height="26" fill="${p.color || (i ? RED : INK)}"/>`); x += w; });
  o.push(t(14, 56, `${n0(parts[0].value)} ${parts[0].label}`, 13, 'start', INK, 700), t(W - 10, 56, `${n0(parts[1].value)} ${parts[1].label}`, 13, 'end', RED, 700));
  return svg(W, H, o.join(''), label);
}

// Render a chart spec: { kind: 'bars_by_day'|'before_after'|'hbars'|'last_received'|'split', label, ...data } -> html or ''.
export function drawChart(c) {
  if (!c || typeof c !== 'object') return '';
  try {
    if (c.kind === 'bars_by_day') return barsByDay(c, c.label || 'Bar chart by day');
    if (c.kind === 'before_after') return beforeAfter(c.groups, c.label || 'Before and after');
    if (c.kind === 'hbars') return hbars(c.items, c.label || 'Bar chart');
    if (c.kind === 'last_received') return lastReceived(c, c.label || 'Last received');
    if (c.kind === 'split') return splitBar(c.parts, c.label || 'Split');
  } catch { /* a chart that cannot be drawn is left out; the card still reads */ }
  return '';
}
