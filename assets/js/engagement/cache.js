import { validSlug } from './store.js?v=20261114-3';

export const STATS_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const STATS_CACHE_MAX_SCOPES = 200;

// Only public totals belong here. Authentication and comment drafts use separate storage.
export function createStatsCache({ storage, projectId, mode, now = Date.now }) {
  const key = `lotargo-stats-v1:${mode}:${projectId}`;
  const entries = new Map();
  const validScope = (scope) => scope === '_site' || validSlug(scope);
  const validStats = (value) => value && Number.isSafeInteger(value.views) && value.views >= 0
    && Number.isSafeInteger(value.likes) && value.likes >= 0;

  function prune() {
    const timestamp = now();
    for (const [scope, value] of entries) {
      if (timestamp - value.savedAt >= STATS_CACHE_MAX_AGE_MS || value.savedAt > timestamp) {
        entries.delete(scope);
      }
    }
    while (entries.size > STATS_CACHE_MAX_SCOPES) entries.delete(entries.keys().next().value);
  }

  try {
    const saved = JSON.parse(storage?.getItem(key) || 'null');
    if (saved?.version === 1 && Array.isArray(saved.entries)) {
      saved.entries.forEach((entry) => {
        if (!Array.isArray(entry) || entry.length !== 2) return;
        const [scope, value] = entry;
        if (!validScope(scope) || !validStats(value) || !Number.isSafeInteger(value.savedAt)) return;
        entries.set(scope, { views: value.views, likes: value.likes, savedAt: value.savedAt });
      });
    }
  } catch {}
  prune();

  return {
    snapshot() {
      prune();
      return new Map([...entries].map(([scope, { views, likes }]) => [scope, { views, likes }]));
    },
    set(scope, value) {
      if (!validScope(scope) || !validStats(value)) return;
      entries.delete(scope);
      entries.set(scope, { views: value.views, likes: value.likes, savedAt: now() });
      prune();
    },
    persist() {
      prune();
      try {
        storage?.setItem(key, JSON.stringify({ version: 1, entries: [...entries] }));
      } catch {}
    }
  };
}
