export const MAX_LIVE_STATS = 6;

// Keep a bounded set of listeners; hidden tabs hold no live subscriptions.
export function createLiveStatsController({ subscribe, onValue, onError, pinned = [] }) {
  const active = new Map();
  let visible = [];
  let ready = false;
  let enabled = true;
  function sync() {
    const wanted = new Set(ready && enabled ? [...new Set([...pinned, ...visible])].slice(0, MAX_LIVE_STATS) : []);
    for (const [scope, unsubscribe] of active) {
      if (!wanted.has(scope)) {
        unsubscribe();
        active.delete(scope);
      }
    }
    for (const scope of wanted) {
      if (active.has(scope)) continue;
      active.set(scope, subscribe(scope, (value) => onValue(scope, value), (error) => {
        active.delete(scope);
        onError?.(scope, error);
      }));
    }
  }
  return {
    setReady() { ready = true; sync(); },
    setVisible(scopes) { visible = scopes; sync(); },
    setEnabled(value) { enabled = value; sync(); },
    stop() { enabled = false; sync(); }
  };
}
