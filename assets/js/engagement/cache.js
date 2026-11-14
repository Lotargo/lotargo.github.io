import { validSlug } from './store.js?v=20261114-5';
import { publicStats } from './reactions.js?v=20261114-5';

export const STATS_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const STATS_CACHE_MAX_SCOPES = 200;

export function normalizeStatsSnapshot(value, { projectId, scopes } = {}) {
  const object = (item) => item && typeof item === 'object' && !Array.isArray(item);
  const only = (item, keys) => Object.keys(item).every((key) => keys.includes(key));
  if (!object(value) || !only(value, ['version', 'projectId', 'capturedAt', 'counts'])
    || value.version !== 1 || value.projectId !== projectId || !object(value.counts)
    || typeof value.capturedAt !== 'string' || !Number.isFinite(Date.parse(value.capturedAt))
    || new Date(value.capturedAt).toISOString() !== value.capturedAt) throw new Error('invalid-stats-snapshot');
  const entries = Object.entries(value.counts);
  if (!entries.length || entries.length > STATS_CACHE_MAX_SCOPES) throw new Error('invalid-stats-snapshot');
  for (const [scope, stats] of entries) {
    if (!(scope === '_site' || validSlug(scope)) || !object(stats) || !only(stats, ['views', 'likes', 'reactions'])
      || ![stats.views, stats.likes].every((number) => Number.isSafeInteger(number) && number >= 0)) {
      throw new Error('invalid-stats-snapshot');
    }
    try { publicStats(stats); } catch { throw new Error('invalid-stats-snapshot'); }
  }
  if (scopes && (entries.length !== scopes.length || scopes.some((scope) => !Object.hasOwn(value.counts, scope)))) {
    throw new Error('incomplete-stats-snapshot');
  }
  return { version: 1, projectId, capturedAt: value.capturedAt,
    counts: Object.fromEntries(entries.map(([scope, stats]) => [scope, publicStats(stats)])) };
}

// Only public totals belong here. Authentication and comment drafts use separate storage.
export function createStatsCache({ storage, projectId, mode, publishedSnapshot, now = Date.now }) {
  const key = `lotargo-stats-v2:${mode}:${projectId}`;
  const legacyKey = `lotargo-stats-v1:${mode}:${projectId}`;
  const entries = new Map();
  let baseline;
  if (mode === 'live') {
    try { baseline = normalizeStatsSnapshot(publishedSnapshot, { projectId }); } catch {}
  }
  const validScope = (scope) => scope === '_site' || validSlug(scope);
  const validStats = (value) => {
    if (!value || !Number.isSafeInteger(value.views) || !Number.isSafeInteger(value.likes)) return false;
    try { publicStats(value); return true; } catch { return false; }
  };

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
    const current = storage?.getItem(key);
    const saved = JSON.parse(current || storage?.getItem(legacyKey) || 'null');
    if (saved?.version === (current ? 2 : 1) && Array.isArray(saved.entries)) {
      saved.entries.forEach((entry) => {
        if (!Array.isArray(entry) || entry.length !== 2) return;
        const [scope, value] = entry;
        if (!validScope(scope) || !validStats(value) || !Number.isSafeInteger(value.savedAt)) return;
        entries.set(scope, { ...publicStats(value), savedAt: value.savedAt });
      });
    }
  } catch {}
  prune();

  return {
    snapshot() {
      prune();
      const result = new Map(Object.entries(baseline?.counts || {}));
      const capturedAt = baseline ? Date.parse(baseline.capturedAt) : 0;
      for (const [scope, { savedAt, ...stats }] of entries) {
        if (!result.has(scope) || savedAt >= capturedAt) result.set(scope, stats);
      }
      return result;
    },
    set(scope, value) {
      if (!validScope(scope) || !validStats(value)) return;
      entries.delete(scope);
      entries.set(scope, { ...publicStats(value), savedAt: now() });
      prune();
    },
    persist() {
      prune();
      try {
        storage?.setItem(key, JSON.stringify({ version: 2, entries: [...entries] }));
      } catch {}
    }
  };
}
