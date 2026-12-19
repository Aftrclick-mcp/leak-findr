// Number and date formatting for the report. Pure functions, no clock of their own.
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Indian digit grouping: 126000 -> 1,26,000
export function inr(n) {
  const v = Math.round(Number(n));
  const s = String(Math.abs(v));
  const last3 = s.slice(-3), rest = s.slice(0, -3);
  const grouped = rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
  return (v < 0 ? '-' : '') + grouped;
}
const parts = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return { y, m, d }; };
export const dayMonth = iso => { const p = parts(iso); return p.d + ' ' + MON[p.m - 1]; };
// "1 to 30 Nov"; across a month end "30 Oct to 2 Nov"
export function range(from, to) {
  const a = parts(from), b = parts(to);
  return a.m === b.m && a.y === b.y ? `${a.d} to ${b.d} ${MON[b.m - 1]}` : `${dayMonth(from)} to ${dayMonth(to)}`;
}
export const addDays = (iso, n) => new Date(Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10);
export const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400e3);
// text with {placeholders}; a missing value throws so the caller can make a "cannot decide" row
export class Gap extends Error {}
export function fill(tpl, vars) {
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => {
    if (vars[k] === undefined || vars[k] === null) throw new Gap('missing ' + k);
    return String(vars[k]);
  });
}
