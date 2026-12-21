// Tracking check (Builder C), registry-v1 contract. PROPOSED (H2): behind data/checks-flags.json served:false. Fires only on the platform's own rating or a broken connection, never on a rate or a total (memo H2(b)). No sentence here: the wording is in the .wording.json beside it.
import { figureValue } from '../../registry/contract.js';
import { key } from '../../sources/tracking-util.js';
export const id = 'n_sitemap_errors';
export const flag = 'n_sitemap_errors';
export const needs = ['search_console'];
// The sitemap's own status as Search Console shows it: Has errors or Couldn't fetch. Success and Pending are not findings.
export function run(input) {
  const l = input.sources.search_console.lists?.sitemaps;
  if (!l || !l.total_matched) return { state: 'not_run', reason: 'list_not_matched' };
  const bad = l.rows.filter(r => r.status === 'Has errors' || r.status === "Couldn't fetch").length;
  return { state: bad ? 'fired' : 'clean', vars: { sitemaps: l.rows.length, with_problem: bad } };
}
