import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { buildPages, fetchLiveSnapshot, renderCounterValues }
  from '../scripts/build-pages.mjs';
import { normalizeStatsSnapshot } from '../../../assets/js/engagement/cache.js';

const projectId = 'lotargo-blog';
const scopes = ['_site', 'example-post'];
const sample = () => ({ version: 1, projectId, capturedAt: new Date(Date.now() - 1000).toISOString(),
  counts: { _site: { views: 42, likes: 0 }, 'example-post': { views: 12, likes: 3 } } });
const counter = (scope, field) => `<span class="engagement-counter" data-engagement-scope="${scope}" data-engagement-field="${field}"><span data-engagement-label="${field}">${field}</span> <span class="engagement-value" data-state="loading">−</span></span>`;

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'lotargo-pages-test-'));
  await mkdir(path.join(root, 'assets/js'), { recursive: true });
  await mkdir(path.join(root, 'assets/css'), { recursive: true });
  await mkdir(path.join(root, 'blog/posts'), { recursive: true });
  await mkdir(path.join(root, 'tools/private'), { recursive: true });
  await writeFile(path.join(root, 'assets/js/firebase-config.js'), `window.LOTARGO_FIREBASE = { enabled:true, firebaseConfig:{projectId:'${projectId}'}, allowedHosts:['lotargo.github.io'] };`);
  await writeFile(path.join(root, 'assets/js/blog-posts.js'), 'window.BLOG_POSTS = [{slug:"example-post"}];');
  await writeFile(path.join(root, 'assets/js/site-preferences.js'), "document.documentElement.lang = 'ru';");
  await writeFile(path.join(root, 'assets/css/styles.css'), 'body { color: black; }');
  await writeFile(path.join(root, 'index.html'), `<script src="./assets/js/site-preferences.js"></script><link rel="stylesheet" href="./assets/css/styles.css"><script src="./assets/js/firebase-config.js?v=old"></script>${counter('_site', 'views')}`);
  await writeFile(path.join(root, 'blog/posts/example-post.html'),
    '<script src="../../assets/js/site-preferences.js?v=old"></script>' + counter('example-post', 'views') + counter('example-post', 'likes'));
  await writeFile(path.join(root, 'gha-creds-private.json'), 'PRIVATE_CREDENTIAL_SENTINEL');
  await writeFile(path.join(root, 'tools/private/key.json'), 'PRIVATE_TOOL_SENTINEL');
  return { root, dispose: () => rm(root, { recursive: true, force: true }) };
}

test('publication contains numeric first-paint counters and no workspace credentials', async () => {
  const { root, dispose } = await fixture();
  try {
    const snapshot = sample();
    const before = await readFile(path.join(root, 'index.html'), 'utf8');
    const result = await buildPages({ root, snapshot, fetchImpl: async () => new Response('', { status: 404 }) });
    assert.equal(result.deploy, true);
    const html = await readFile(path.join(result.outputDir, 'index.html'), 'utf8');
    assert.match(html, /data-state="snapshot">42<\/span>/);
    assert.match(html, /firebase-config\.js\?v=[a-f0-9]{16}/);
    assert.match(html, /styles\.css\?v=[a-f0-9]{16}/);
    const preferences = html.match(/site-preferences\.js\?v=[a-f0-9]{16}/)?.[0];
    assert.ok(preferences);
    assert.equal(await readFile(path.join(root, 'index.html'), 'utf8'), before, 'source files stay unchanged');
    const article = await readFile(path.join(result.outputDir, 'blog/posts/example-post.html'), 'utf8');
    assert.ok(article.includes(`../../assets/js/${preferences}`));
    assert.doesNotMatch(article, /−/);
    assert.match(article, />12<\/span>/);
    const config = { window: {} };
    vm.runInNewContext(await readFile(path.join(result.outputDir, 'assets/js/firebase-config.js'), 'utf8'), config);
    assert.equal(config.window.LOTARGO_ENGAGEMENT_SNAPSHOT.counts['example-post'].likes, 3);
    assert.deepEqual((await readdir(result.outputDir)).sort(), ['.nojekyll', 'assets', 'blog', 'index.html']);
    assert.doesNotMatch(JSON.stringify(config.window.LOTARGO_ENGAGEMENT_SNAPSHOT), /PRIVATE_|uid|token/i);
  } finally { await dispose(); }
});

test('Firestore export reads only known stats IDs and selects public fields', async () => {
  const urls = [];
  const result = await fetchLiveSnapshot({ projectId, scopes, token: 'test-token', fetchImpl: async (url, options) => {
    urls.push(url);
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    return Response.json({ name: url.replace('https://firestore.googleapis.com/v1/', ''), fields: {
      views: { integerValue: '7' }, likes: { integerValue: '0' }, uid: { stringValue: 'PRIVATE_UID' }
    } });
  } });
  assert.equal(urls.length, 2);
  assert.equal(urls.every((url) => url.includes('/documents/siteStats/')), true);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_UID|uid/);
});

test('an absent article counter is zero, but a missing site/database cannot erase totals', async () => {
  const fetchImpl = async (url) => url.endsWith('/_site')
    ? Response.json({ name: url.replace('https://firestore.googleapis.com/v1/', ''), fields: { views: { integerValue: '8' }, likes: { integerValue: '0' } } })
    : new Response('', { status: 404 });
  const value = await fetchLiveSnapshot({ projectId, scopes, token: 'test', fetchImpl });
  assert.deepEqual(value.counts['example-post'], { views: 0, likes: 0 });
  await assert.rejects(fetchLiveSnapshot({ projectId, scopes, token: 'test', fetchImpl: async () => new Response('', { status: 404 }) }));
});

test('an unavailable live database retains a complete old snapshot without leaking credentials to Pages', async () => {
  const { root, dispose } = await fixture();
  try {
    const previous = sample();
    const result = await buildPages({ root, token: 'PRIVATE_BEARER', fetchImpl: async (url, options) => {
      if (url.startsWith('https://lotargo.github.io/')) {
        assert.equal(options.headers, undefined, 'cloud credentials never go to the static host');
        return Response.json(previous);
      }
      return new Response('', { status: 403 });
    } });
    assert.equal(result.source, 'previous');
    assert.equal(result.snapshot.capturedAt, previous.capturedAt);
    assert.equal(result.snapshot.counts._site.views, 42);
    await assert.rejects(buildPages({ root, fetchImpl: async () => new Response('', { status: 403 }) }), /no-complete/);
  } finally { await dispose(); }
});

test('unchanged scheduled counts avoid a deployment and incomplete or private snapshots are rejected', async () => {
  const { root, dispose } = await fixture();
  try {
    const snapshot = sample();
    const result = await buildPages({ root, snapshot, previousSnapshot: snapshot, skipUnchanged: true });
    assert.equal(result.deploy, false);
    assert.equal((await readdir(root)).includes('.pages-build'), false);
    assert.throws(() => normalizeStatsSnapshot({ ...snapshot, uid: 'private' }, { projectId, scopes }));
    assert.throws(() => normalizeStatsSnapshot({ ...snapshot, counts: { _site: snapshot.counts._site } }, { projectId, scopes }));
    assert.throws(() => normalizeStatsSnapshot({ ...snapshot, counts: { ...snapshot.counts, 'example-post': { views: 1, likes: 0, name: 'private' } } }, { projectId, scopes }));
  } finally { await dispose(); }
});

test('the builder refuses source output paths and credential files inside public assets', async () => {
  const { root, dispose } = await fixture();
  try {
    const snapshot = sample();
    await assert.rejects(buildPages({ root, snapshot, outputDir: root }), /unsafe-pages-output/);
    await assert.rejects(buildPages({ root, snapshot, outputDir: path.join(root, 'assets') }), /unsafe-pages-output/);
    await writeFile(path.join(root, 'assets/js/unsafe.json'), '{"type":"service_account","private_key":"secret"}');
    await assert.rejects(buildPages({ root, snapshot, fetchImpl: async () => new Response('', { status: 404 }) }), /credential-material/);
  } finally { await dispose(); }
});

test('counter rendering fails when a new scope has no confirmed value', () => {
  assert.throws(() => renderCounterValues(counter('unknown-post', 'views'), sample()), /unmapped/);
});

test('first-visit emoji counters distinguish legacy hearts and other reactions', () => {
  const snapshot = sample();
  snapshot.counts['example-post'] = { views: 12, likes: 4, reactions: { fire: 2, clap: 1 } };
  const html = renderCounterValues(counter('example-post', 'reaction-heart') + counter('example-post', 'reaction-fire'), snapshot);
  assert.match(html, /data-state="snapshot">1<\/span>/);
  assert.match(html, /data-state="snapshot">2<\/span>/);
  assert.throws(() => normalizeStatsSnapshot({ ...snapshot, counts: {
    ...snapshot.counts, 'example-post': { views: 1, likes: 1, reactions: { fire: 2 } }
  } }, { projectId, scopes }));
});

test('changing emoji with the same total still triggers a snapshot deployment', async () => {
  const { root, dispose } = await fixture();
  try {
    const previous = sample();
    const snapshot = sample();
    snapshot.counts['example-post'].reactions = { fire: 1 };
    const result = await buildPages({ root, snapshot, previousSnapshot: previous, skipUnchanged: true });
    assert.equal(result.deploy, true);
    assert.equal(result.snapshot.counts['example-post'].reactions.fire, 1);
  } finally { await dispose(); }
});

test('Firestore emoji export selects only public counts and never exports nested private fields', async () => {
  const result = await fetchLiveSnapshot({ projectId, scopes, token: 'test', fetchImpl: async (url) => Response.json({
    name: url.replace('https://firestore.googleapis.com/v1/', ''), fields: {
      views: { integerValue: '12' }, likes: { integerValue: '3' },
      reactions: { mapValue: { fields: { fire: { integerValue: '1' }, private: { stringValue: 'PRIVATE_UID' } } } }
    }
  }) });
  assert.deepEqual(result.counts['example-post'], { views: 12, likes: 3, reactions: { fire: 1 } });
  assert.doesNotMatch(JSON.stringify(result), /private|PRIVATE_UID/);
});

test('an empty Firestore map keeps legacy hearts readable in snapshots', async () => {
  const result = await fetchLiveSnapshot({ projectId, scopes, token: 'test', fetchImpl: async (url) => Response.json({
    name: url.replace('https://firestore.googleapis.com/v1/', ''), fields: {
      views: { integerValue: '12' }, likes: { integerValue: '3' }, reactions: { mapValue: {} }
    }
  }) });
  assert.deepEqual(result.counts['example-post'], { views: 12, likes: 3 });
});
