// The progress figure and the congrats lines (D9, ruling 1). A progress figure, not a measurement: a round figure, never "~".
// Denominator = the six sources minus the ones the owner skipped. An added tool with no reader never enters it.
// The figure shown never goes down. 100% = every source that was not skipped has been read.
export const SIX = ['shopify', 'meta_ads', 'courier', 'google_ads', 'google_analytics', 'tag_manager'];
export const NAMES = { shopify: 'Shopify', meta_ads: 'Meta Ads', courier: 'Shipping', google_ads: 'Google Ads', google_analytics: 'Google Analytics', tag_manager: 'Google Tag Manager' };

export function tally(read, skipped) {
  const sk = new Set(skipped || []), rd = new Set(read || []);
  const left = SIX.filter(id => !sk.has(id));
  return { total: left.length, read: left.filter(id => rd.has(id)).length };
}
export function percentOf(read, skipped) {
  const t = tally(read, skipped);
  if (!t.total || !t.read) return 0;
  if (t.read >= t.total) return 100;
  // nearest ten, a tie rounds up (25% shows 30%). Whole numbers only, so a tie is never lost to float rounding: floor(10r/t + 1/2) = floor((20r + t) / 2t).
  return Math.min(90, Math.floor((20 * t.read + t.total) / (2 * t.total)) * 10);
}
// previous = the figure already shown; the new one is never lower
export const nextPercent = (previous, read, skipped) => Math.max(previous || 0, percentOf(read, skipped));

export const percentLine = (W, p) => W.percent.replace('{p}', String(p));
// Her lines: the Shopify line, the "connected all" line and the "some" line. The other per-source lines are PROPOSED in the same voice.
export function congratsFor(W, id) { return W.congrats[id] || null; }
export function connectedLine(W, read, skipped) {
  const t = tally(read, skipped);
  if (!t.read) return null;
  if (t.read === SIX.length) return W.congrats_all;
  return t.read === 1 ? W.congrats_some_one : W.congrats_some.replace('{n}', String(t.read));
}
