import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { buildPages, fetchLiveSnapshot, readSiteInputs, renderCounterValues, RELEASE_PATH, SNAPSHOT_PATH }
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

test('blog pages include article links, cards and image sizes before JavaScript runs', async () => {
  const { root, dispose } = await fixture();
  try {
    const snapshot = sample();
    snapshot.counts['next-post'] = { views: 7, likes: 1 };
    const posts = [
      { slug: 'example-post', title: { en: 'Earlier', ru: 'Раньше' } },
      { slug: 'next-post', title: { en: 'Next & latest', ru: 'Новая статья' } }
    ];
    await writeFile(path.join(root, 'assets/js/blog-posts.js'), `window.BLOG_POSTS = ${JSON.stringify(posts)};`);
    await mkdir(path.join(root, 'blog/content'));
    await mkdir(path.join(root, 'blog/assets'));
    await writeFile(path.join(root, 'blog/content/telegram-publications.json'), JSON.stringify({ posts: {
      'example-post': { post_url: 'https://t.me/channel/7?one=yes&two=no' },
      'next-post': { post_url: 'https://example.test/unverified' }
    } }));
    await writeFile(path.join(root, 'blog/assets/cover.png'), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII=', 'base64'));
    const article = `<article class="post-article">
      <div data-lang-content="en"><h1>Example</h1><p class="post-lead">Lead</p><img src="../assets/cover.png?v=1"></div>
      <div data-lang-content="ru"><h1>Статья</h1><p class="post-lead">Вступление</p></div>
      <nav class="post-pagination"><span>Placeholder</span></nav>
    </article>`;
    await writeFile(path.join(root, 'blog/posts/example-post.html'), article);
    await writeFile(path.join(root, 'blog/posts/next-post.html'), article);
    await writeFile(path.join(root, 'blog/index.html'), `<div data-js="blog-post-list">
      <!-- blog-cards -->Fallback<!-- /blog-cards -->
    </div>
    <script src="../assets/js/blog-posts.js?v=old"></script>
    <script src="../assets/js/blog-index.js?v=old"></script>
    `);
    const { outputDir } = await buildPages({ root, snapshot, previousSnapshot: snapshot });
    const prepared = await readFile(path.join(outputDir, 'blog/posts/example-post.html'), 'utf8');
    assert.match(prepared, /<article class="post-article" data-static-post-links>/);
    assert.equal((prepared.match(/data-telegram-article-action="true"/g) || []).length, 2);
    assert.match(prepared, /href="https:\/\/t\.me\/channel\/7\?one=yes&amp;two=no"/);
    assert.match(prepared, />Вступление<\/p>\s*<div class="post-telegram-publication"/);
    assert.match(prepared, /<img src="\.\.\/assets\/cover\.png\?v=1" width="1" height="1">/);
    assert.match(prepared, /class="post-page-link" href="\.\/next-post\.html"/);
    assert.match(prepared, /class="post-page-link is-disabled"/);
    assert.doesNotMatch(prepared, /Placeholder/);
    const next = await readFile(path.join(outputDir, 'blog/posts/next-post.html'), 'utf8');
    assert.doesNotMatch(next, /post-telegram-publication|example\.test/);
    assert.match(next, /class="post-page-link" href="\.\/example-post\.html"/);
    assert.equal(await readFile(path.join(root, 'blog/posts/example-post.html'), 'utf8'), article);
    const index = await readFile(path.join(outputDir, 'blog/index.html'), 'utf8');
    assert.ok(index.indexOf('data-article-slug="next-post"') < index.indexOf('data-article-slug="example-post"'));
    assert.match(index, />Next &amp; latest<\/span>/);
    assert.match(index, /data-state="snapshot">7<\/span>/);
    assert.doesNotMatch(index, /Fallback|blog-(?:posts|index)\.js/);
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


test('scheduled releases require matching public content as well as counter values', async () => {
  const { root, dispose } = await fixture();
  try {
    const snapshot = sample();
    const previousRelease = { repository: 'Lotargo/lotargo.github.io', branch: 'main', content_sha256: 'a'.repeat(64) };
    const options = { root, snapshot, previousSnapshot: snapshot, previousRelease, skipUnchanged: true };
    assert.equal((await buildPages({ ...options, release: previousRelease })).deploy, false);
    const release = { ...previousRelease, content_sha256: 'b'.repeat(64) };
    const result = await buildPages({ ...options, release });
    assert.equal(result.deploy, true);
    assert.deepEqual(JSON.parse(await readFile(path.join(result.outputDir, RELEASE_PATH), 'utf8')), release);
  } finally { await dispose(); }
});

test('disabled Firebase builds the Pages tree without accessing Firestore', async () => {
  const { root, dispose } = await fixture();
  try {
    await rm(path.join(root, 'assets/js/firebase-config.js'));
    const result = await buildPages({
      root, siteUrl: 'https://other.example/site/',
      release: { engagement: false, branch: 'main', content_sha256: 'a'.repeat(64) },
      fetchImpl: async (url) => assert.fail('Unexpected request to ' + url),
    });
    assert.equal(result.deploy, true);
    assert.equal(result.source, 'disabled');
    assert.equal(result.snapshot, undefined);
    await assert.rejects(readFile(path.join(result.outputDir, SNAPSHOT_PATH)), { code: 'ENOENT' });
  } finally { await dispose(); }
});

test('the engine source builds a Pages artifact without external requests', { skip: !process.env.LOTARGO_PAGES_SOURCE }, async () => {
  const root = path.resolve(process.env.LOTARGO_PAGES_SOURCE);
  const {projectId, scopes, posts} = await readSiteInputs(root);
  const snapshot = { version: 1, projectId, capturedAt: '2026-12-10T00:00:00.000Z',
    counts: Object.fromEntries(scopes.map((slug, index) => [slug, {views: 100 + index, likes: 1}])) };
  const release = { repository: 'Lotargo/lotargo.github.io', branch: 'main', built_commit: 'a'.repeat(40),
    content_sha256: 'a'.repeat(64) };
  const first = await buildPages({root, release, snapshot, previousSnapshot: snapshot,
    outputDir: path.join(root, '.pages-build-ci'),
    fetchImpl: async (url) => assert.fail('Unexpected request to ' + url)});
  assert.equal(first.deploy, true);
  assert.deepEqual(await readdir(first.outputDir).then(names => names.sort()), ['.nojekyll', 'assets', 'blog', 'index.html']);
  const compiled = await readFile(path.join(first.outputDir, 'blog/index.html'), 'utf8');
  assert.equal((compiled.match(/data-article-slug="/g) || []).length, posts.length);
  for (const {slug} of posts) {
    assert.match(await readFile(path.join(first.outputDir, 'blog/posts', slug + '.html'), 'utf8'), /data-static-post-links/);
  }
  assert.equal(JSON.parse(await readFile(path.join(first.outputDir, RELEASE_PATH), 'utf8')).built_commit, 'a'.repeat(40));
});
