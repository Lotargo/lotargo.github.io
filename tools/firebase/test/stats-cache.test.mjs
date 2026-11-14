import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStatsCache, STATS_CACHE_MAX_AGE_MS, STATS_CACHE_MAX_SCOPES }
  from '../../../assets/js/engagement/cache.js';

function fixture() {
  const data = new Map();
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  let timestamp = 1_800_000_000_000;
  const open = (options = {}) => createStatsCache({ storage, projectId: 'lotargo-blog',
    mode: 'live', now: () => timestamp, ...options });
  return { data, storage, open, advance: (ms) => { timestamp += ms; } };
}

test('a reload restores confirmed public totals without private fields', () => {
  const { open, data } = fixture();
  const cache = open();
  cache.set('example-post', { views: 42, likes: 3, uid: 'private-id', liked: true });
  cache.set('_site', { views: 120, likes: 0 });
  cache.persist();
  assert.deepEqual(open().snapshot(), new Map([
    ['example-post', { views: 42, likes: 3 }], ['_site', { views: 120, likes: 0 }]
  ]));
  assert.doesNotMatch([...data.values()][0], /private-id|liked|uid/);
  const snapshot = cache.snapshot();
  snapshot.get('example-post').views = 900;
  assert.equal(cache.snapshot().get('example-post').views, 42);
});

test('expired totals disappear while recently refreshed totals remain', () => {
  const { open, advance } = fixture();
  const cache = open();
  cache.set('old-post', { views: 1, likes: 0 });
  advance(STATS_CACHE_MAX_AGE_MS - 1);
  cache.set('new-post', { views: 2, likes: 0 });
  cache.persist();
  advance(1);
  assert.deepEqual(open().snapshot(), new Map([['new-post', { views: 2, likes: 0 }]]));
  assert.equal(cache.snapshot().has('old-post'), false);
});

test('demo mode and different Firebase projects cannot reuse live totals', () => {
  const { open } = fixture();
  const cache = open();
  cache.set('_site', { views: 7, likes: 0 });
  cache.persist();
  assert.equal(open({ mode: 'emulator' }).snapshot().size, 0);
  assert.equal(open({ projectId: 'another-project' }).snapshot().size, 0);
});

test('missing, corrupt, blocked, or full browser storage does not break counters', () => {
  const { open, data } = fixture();
  data.set('lotargo-stats-v1:live:lotargo-blog', '{broken');
  assert.equal(open().snapshot().size, 0);
  data.set('lotargo-stats-v1:live:lotargo-blog', JSON.stringify({ version: 2, entries: [] }));
  assert.equal(open().snapshot().size, 0);
  for (const storage of [undefined, {
    getItem() { throw new Error('blocked'); }, setItem() { throw new Error('quota'); }
  }]) {
    const cache = open({ storage });
    cache.set('_site', { views: 4, likes: 0 });
    assert.doesNotThrow(() => cache.persist());
    assert.equal(cache.snapshot().get('_site').views, 4);
  }
});

test('invalid scopes, invalid totals, and future timestamps are ignored', () => {
  const { open, data } = fixture();
  data.set('lotargo-stats-v1:live:lotargo-blog', JSON.stringify({ version: 1, entries: [
    null, ['bad/path', { views: 1, likes: 0, savedAt: 1_800_000_000_000 }],
    ['negative', { views: -1, likes: 0, savedAt: 1_800_000_000_000 }],
    ['string', { views: '3', likes: 0, savedAt: 1_800_000_000_000 }],
    ['future', { views: 1, likes: 0, savedAt: 1_800_000_000_001 }],
    ['valid', { views: 5, likes: 0, savedAt: 1_800_000_000_000 }]
  ] }));
  const cache = open();
  for (const value of [{ views: -1, likes: 0 }, { views: 1, likes: NaN },
    { views: Number.MAX_SAFE_INTEGER + 1, likes: 0 }]) cache.set('invalid', value);
  cache.set('bad/path', { views: 1, likes: 0 });
  assert.deepEqual(cache.snapshot(), new Map([['valid', { views: 5, likes: 0 }]]));
});

test('cache size stays bounded and keeps the most recently refreshed scopes', () => {
  const { open } = fixture();
  const cache = open();
  for (let i = 0; i < STATS_CACHE_MAX_SCOPES; i++) cache.set(`post-${i}`, { views: i, likes: 0 });
  cache.set('post-0', { views: 1000, likes: 0 });
  cache.set('new-post', { views: 1, likes: 0 });
  cache.persist();
  const snapshot = open().snapshot();
  assert.equal(snapshot.size, STATS_CACHE_MAX_SCOPES);
  assert.equal(snapshot.get('post-0').views, 1000);
  assert.equal(snapshot.has('post-1'), false);
  assert.equal(snapshot.has('new-post'), true);
});

test('a first-time visitor receives the published snapshot without writing it as fresh browser data', () => {
  const { open, data } = fixture();
  const publishedSnapshot = { version: 1, projectId: 'lotargo-blog',
    capturedAt: new Date(1_800_000_000_000).toISOString(), counts: { _site: { views: 42, likes: 0 } } };
  const cache = open({ publishedSnapshot });
  assert.equal(cache.snapshot().get('_site').views, 42);
  cache.persist();
  assert.equal(JSON.parse([...data.values()][0]).entries.length, 0);
  assert.equal(open({ mode: 'emulator', publishedSnapshot }).snapshot().size, 0);
});

test('the newer of the published snapshot and each browser-cache entry wins', () => {
  const { open, advance } = fixture();
  const old = open();
  old.set('_site', { views: 1, likes: 0 });
  old.persist();
  advance(1000);
  const publishedSnapshot = { version: 1, projectId: 'lotargo-blog',
    capturedAt: new Date(1_800_000_001_000).toISOString(), counts: { _site: { views: 42, likes: 0 } } };
  const current = open({ publishedSnapshot });
  assert.equal(current.snapshot().get('_site').views, 42);
  advance(1000);
  current.set('_site', { views: 43, likes: 0 });
  current.persist();
  assert.equal(open({ publishedSnapshot }).snapshot().get('_site').views, 43);
});

test('invalid published data cannot crash counters or replace valid saved values', () => {
  const { open } = fixture();
  const cache = open();
  cache.set('_site', { views: 3, likes: 0 });
  cache.persist();
  for (const publishedSnapshot of [null, { uid: 'private' },
    { version: 1, projectId: 'other-project', capturedAt: new Date().toISOString(), counts: { _site: { views: 99, likes: 0 } } }]) {
    assert.equal(open({ publishedSnapshot }).snapshot().get('_site').views, 3);
  }
});

test('emoji totals survive reload while private fields and impossible totals cannot enter the cache', () => {
  const { open, data } = fixture();
  const cache = open();
  cache.set('example-post', { views: 12, likes: 4, reactions: { fire: 2, clap: 1 }, uid: 'PRIVATE_ID', reaction: 'fire' });
  cache.set('invalid-post', { views: 1, likes: 1, reactions: { fire: 2 } });
  cache.persist();
  assert.deepEqual(open().snapshot().get('example-post'), { views: 12, likes: 4, reactions: { fire: 2, clap: 1 } });
  assert.equal(open().snapshot().has('invalid-post'), false);
  assert.doesNotMatch([...data.values()][0], /PRIVATE_ID|uid|"reaction":/);
});

test('an old open tab cannot overwrite emoji totals in the new cache format', () => {
  const { open, data } = fixture();
  const cache = open();
  cache.set('example-post', { views: 12, likes: 1, reactions: { fire: 1 } });
  cache.persist();
  data.set('lotargo-stats-v1:live:lotargo-blog', JSON.stringify({ version: 1, entries: [
    ['example-post', { views: 12, likes: 1, savedAt: 1_800_000_000_000 }]
  ] }));
  assert.deepEqual(open().snapshot().get('example-post'), { views: 12, likes: 1, reactions: { fire: 1 } });
});
