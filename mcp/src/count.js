// The anonymous count (L103, L104). Sends exactly {"e":"install"|"report","v":"<version>"} and nothing else: no store, no shop data, no install id, no cookie, no host name.
// COUNT_URL ships EMPTY, so counting is OFF until Vaishali deploys the receiver and says so. One POST, 2 s timeout, no retry, a failure is silent, nothing waits for it.
export const COUNT_URL = '';
export function sendCount(event, { version, url = COUNT_URL, fetchImpl = globalThis.fetch, enabled = true } = {}) {
  if (!url || !enabled || (event !== 'install' && event !== 'report') || typeof fetchImpl !== 'function') return null;
  try {
    return Promise.resolve(fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ e: event, v: String(version) }),
      signal: AbortSignal.timeout(2000), redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' })).then(() => true, () => false);
  } catch { return null; }
}
