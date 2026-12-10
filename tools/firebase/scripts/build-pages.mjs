// Build only public site assets. Credentials and snapshots never enter Git history.
import { readFile, writeFile, mkdir, readdir, lstat, copyFile, rm, appendFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { normalizeStatsSnapshot, STATS_CACHE_MAX_SCOPES } from '../../../assets/js/engagement/cache.js';
import { EXTRA_REACTIONS, publicStats, reactionCounts } from '../../../assets/js/engagement/reactions.js';
import { readTelegramPublications, renderBlogFirstPaint } from './blog-first-paint.mjs';

export const SNAPSHOT_PATH = 'assets/data/engagement-snapshot.json';
export const RELEASE_PATH = 'assets/data/page-release.json';
const PUBLIC_DIRECTORIES = ['assets', 'blog'];
const PUBLIC_FILES = ['index.html', '404.html', 'CNAME', 'robots.txt', 'sitemap.xml', '.nojekyll'];
const validScope = (scope) => typeof scope === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(scope);

function readWindowScript(source, filename) {
  const context = { window: {} };
  vm.runInNewContext(source, context, { filename, timeout: 1000 });
  return structuredClone(context.window);
}

export async function readSiteInputs(root, { engagement } = {}) {
  const config = engagement === false ? { enabled: false } :
    readWindowScript(await readFile(path.join(root, 'assets/js/firebase-config.js'), 'utf8'),
      'firebase-config.js').LOTARGO_FIREBASE;
  const posts = readWindowScript(await readFile(path.join(root, 'assets/js/blog-posts.js'), 'utf8'),
    'blog-posts.js').BLOG_POSTS;
  if (typeof config?.enabled !== 'boolean'
    || (config.enabled && !/^[a-z][a-z0-9-]{4,29}$/.test(config.firebaseConfig?.projectId))
    || !Array.isArray(posts)) throw new Error('invalid-site-inputs');
  const slugs = posts.map((post) => post.slug);
  if (slugs.some((slug) => !validScope(slug)) || new Set(slugs).size !== slugs.length
    || slugs.length + 1 > STATS_CACHE_MAX_SCOPES) throw new Error('invalid-site-scopes');
  return { projectId: config.firebaseConfig?.projectId, scopes: ['_site', ...slugs], config, posts };
}

export async function fetchLiveSnapshot({ projectId, scopes, token, fetchImpl = fetch, now = Date.now }) {
  if (!token) throw new Error('missing-export-credentials');
  const read = async (scope) => {
    const name = `projects/${projectId}/databases/(default)/documents/siteStats/${scope}`;
    const response = await fetchImpl(`https://firestore.googleapis.com/v1/${name}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000), redirect: 'error'
    });
    if (response.status === 404 && scope !== '_site') return { views: 0, likes: 0 };
    if (!response.ok) throw new Error(`stats-read-failed-${response.status}`);
    const document = await response.json();
    if (document.name !== name) throw new Error('unexpected-stats-document');
    const integer = (value) => {
      const raw = value?.integerValue;
      if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
        throw new Error('invalid-server-stats');
      }
      return Number(raw);
    };
    // Explicit selection prevents other document fields from reaching the snapshot.
    const reactions = {};
    if (document.fields?.reactions) {
      const map = document.fields.reactions.mapValue;
      if (!map || typeof map !== 'object' || Array.isArray(map)) throw new Error('invalid-server-stats');
      const fields = map.fields || {};
      if (typeof fields !== 'object' || Array.isArray(fields)) throw new Error('invalid-server-stats');
      for (const id of EXTRA_REACTIONS) if (fields[id]) reactions[id] = integer(fields[id]);
    }
    return publicStats({ views: integer(document.fields?.views), likes: integer(document.fields?.likes), reactions });
  };
  // The established site counter must exist, even if all article counters are absent.
  const counts = { _site: await read('_site') };
  let offset = 1;
  let failure;
  await Promise.all(Array.from({ length: Math.min(6, scopes.length - 1) }, async () => {
    while (offset < scopes.length && !failure) {
      const scope = scopes[offset++];
      try { counts[scope] = await read(scope); } catch (error) { failure = error; }
    }
  }));
  if (failure) throw failure;
  return normalizeStatsSnapshot({ version: 1, projectId, capturedAt: new Date(now()).toISOString(),
    counts: Object.fromEntries(scopes.map((scope) => [scope, counts[scope]])) }, { projectId, scopes });
}

export function renderCounterValues(html, snapshot) {
  const pattern = /(<span\b(?=[^>]*\bclass="[^"]*\bengagement-counter\b[^"]*")([^>]*)>[\s\S]*?<span\b(?=[^>]*\bclass="[^"]*\bengagement-value\b[^"]*")[^>]*>)([^<]*)(<\/span>)/g;
  let rendered = 0;
  const result = html.replace(pattern, (match, prefix, attributes, previous, close) => {
    const scope = attributes.match(/\bdata-engagement-scope="([^"]+)"/)?.[1];
    const field = attributes.match(/\bdata-engagement-field="(views|likes|reaction-[a-z]+)"/)?.[1];
    if (!scope || !field || !Object.hasOwn(snapshot.counts, scope)) throw new Error('unmapped-public-counter');
    rendered++;
    const count = field.startsWith('reaction-')
      ? reactionCounts(snapshot.counts[scope])[field.slice(9)] : snapshot.counts[scope][field];
    if (!Number.isSafeInteger(count)) throw new Error('unmapped-public-counter');
    return prefix.replace('data-state="loading"', 'data-state="snapshot"') + count + close;
  });
  const expected = [...html.matchAll(/<span\b[^>]*\bclass="[^"]*\bengagement-counter\b[^"]*"[^>]*>/g)].length;
  if (rendered !== expected) throw new Error('unrendered-public-counter');
  return result;
}

function sameCounts(left, right, scopes) {
  return scopes.every((scope) => left.counts[scope].views === right.counts[scope].views
    && left.counts[scope].likes === right.counts[scope].likes
    && EXTRA_REACTIONS.every((id) => (left.counts[scope].reactions?.[id] || 0) === (right.counts[scope].reactions?.[id] || 0)));
}

async function copyPublicTree(source, destination) {
  const info = await lstat(source);
  if (info.isSymbolicLink()) throw new Error('public-symlink-not-allowed');
  const name = path.basename(source);
  if ((name.startsWith('.') && name !== '.nojekyll') || /^(?:gha-creds-|node_modules$|service-account|.*firebase-adminsdk)/i.test(name)) {
    throw new Error('non-public-file-in-site-assets');
  }
  if (info.isDirectory()) {
    await mkdir(destination, { recursive: true });
    for (const entry of await readdir(source)) await copyPublicTree(path.join(source, entry), path.join(destination, entry));
  } else if (info.isFile()) {
    if (/\.(?:json|js|html|md|txt)$/i.test(name)) {
      const content = await readFile(source, 'utf8');
      if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|"type"\s*:\s*"service_account"/.test(content)) {
        throw new Error('credential-material-in-public-assets');
      }
    }
    await copyFile(source, destination);
  }
}

async function htmlFiles(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await htmlFiles(file));
    else if (entry.isFile() && entry.name.endsWith('.html')) result.push(file);
  }
  return result;
}

export async function buildPages({ root, outputDir = path.join(root, '.pages-build'), token,
  snapshot, previousSnapshot, fetchImpl = fetch, siteUrl = 'https://lotargo.github.io/',
  skipUnchanged = false, release, previousRelease, now = Date.now, log = () => {} }) {
  root = path.resolve(root);
  outputDir = path.resolve(outputDir);
  const relative = path.relative(root, outputDir);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)
    || relative.split(path.sep).length !== 1
    || !/^\.pages-build(?:-|$)/.test(relative.split(path.sep)[0])) throw new Error('unsafe-pages-output');
  try { if ((await lstat(outputDir)).isSymbolicLink()) throw new Error('unsafe-pages-output'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const { projectId, scopes, config, posts } = await readSiteInputs(root, { engagement: release?.engagement });
  const site = new URL(siteUrl);
  if (site.protocol !== 'https:' || site.username || site.password || site.port
    || (config.enabled && !config.allowedHosts?.includes(site.hostname))) {
    throw new Error('untrusted-snapshot-site');
  }
  let previous;
  let current;
  let source = config.enabled ? 'live' : 'disabled';
  if (config.enabled) {
    try {
      if (previousSnapshot) previous = normalizeStatsSnapshot(previousSnapshot, { projectId, scopes });
      else {
        const previousUrl = new URL(SNAPSHOT_PATH, site);
        previousUrl.searchParams.set('snapshot-check', String(now()));
        const response = await fetchImpl(previousUrl.href,
          { signal: AbortSignal.timeout(15000), redirect: 'error', cache: 'no-store' });
        if (response.ok) previous = normalizeStatsSnapshot(await response.json(), { projectId, scopes });
      }
    } catch { /* An unavailable old snapshot is safe when a live export succeeds. */ }
    if (snapshot) current = normalizeStatsSnapshot(snapshot, { projectId, scopes });
    else {
      try { current = await fetchLiveSnapshot({ projectId, scopes, token, fetchImpl, now }); }
      catch (error) {
        const code = /^[a-z0-9-]+$/.test(error.message) ? error.message : 'network-read-error';
        if (!previous) throw new Error(`no-complete-stats-snapshot-${code}`);
        current = previous;
        source = 'previous';
        log('Live statistics unavailable; using the last published snapshot.');
      }
    }
  }
  if (release && !/^[a-f0-9]{64}$/.test(release.content_sha256)) throw new Error('invalid-release-digest');
  let identicalContent = !release;
  if (release && skipUnchanged) {
    try {
      if (!previousRelease) {
        const receiptUrl = new URL(RELEASE_PATH, site);
        receiptUrl.searchParams.set('receipt-check', String(now()));
        const response = await fetchImpl(receiptUrl.href,
          { signal: AbortSignal.timeout(15000), redirect: 'error', cache: 'no-store' });
        if (response.ok) previousRelease = await response.json();
      }
      identicalContent = previousRelease?.repository === release.repository && previousRelease?.branch === release.branch
        && previousRelease?.content_sha256 === release.content_sha256
        && previousRelease?.pages_recipe_sha256 === release.pages_recipe_sha256;
    } catch { /* Without a verified receipt, build a new artifact. */ }
  }
  const identicalStats = !config.enabled || (previous && sameCounts(current, previous, scopes));
  if (skipUnchanged && identicalContent && identicalStats) return { deploy: false, source };
  // The verified output path is disposable build output, never a source directory.
  await rm(outputDir, { recursive: true, force: true });
  await mkdir(outputDir, { recursive: true });
  for (const directory of PUBLIC_DIRECTORIES) await copyPublicTree(path.join(root, directory), path.join(outputDir, directory));
  for (const name of PUBLIC_FILES) {
    try { await copyPublicTree(path.join(root, name), path.join(outputDir, name)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  await writeFile(path.join(outputDir, '.nojekyll'), '');
  let version = null;
  if (current || release) await mkdir(path.join(outputDir, 'assets/data'), { recursive: true });
  if (current) {
    const payload = JSON.stringify(current);
    version = createHash('sha256').update(payload).digest('hex').slice(0, 16);
    const configFile = path.join(outputDir, 'assets/js/firebase-config.js');
    await appendFile(configFile, `
window.LOTARGO_ENGAGEMENT_SNAPSHOT = Object.freeze(${payload});
`);
    await writeFile(path.join(outputDir, SNAPSHOT_PATH), payload + '\n');
  }
  if (release) {
    const { repository, branch, source_commit, source_commits, install_commit, built_commit, content_sha256, pages_recipe_sha256, run_id } = release;
    await writeFile(path.join(outputDir, RELEASE_PATH), JSON.stringify({
      repository, branch, source_commit, source_commits, install_commit, built_commit, content_sha256, pages_recipe_sha256, run_id,
    }) + '\n');
  }
  const assetVersions = new Map();
  for (const asset of [
    'assets/css/styles.css',
    'assets/css/projects.css',
    'assets/css/image-viewer.css',
    'assets/css/engagement.css',
    'assets/css/sonata-research.css',
    'assets/js/firebase-config.js',
    'assets/js/engagement-shell.js',
    'assets/js/site-preferences.js',
    'assets/js/main.js',
    'assets/js/projects.js',
    'assets/js/project-carousel.js',
    'assets/js/blog-posts.js',
    'assets/js/blog-index.js',
    'assets/js/blog-post.js'
  ]) {
    try {
      const content = await readFile(path.join(outputDir, asset));
      assetVersions.set(asset, createHash('sha256').update(content).digest('hex').slice(0, 16));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // The installed-tree fallback also reads the current ledger of public message links.
  if (!release) {
    try {
      await copyPublicTree(path.join(root, 'content/site/telegram-publications.json'),
        path.join(outputDir, 'blog/content/telegram-publications.json'));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const telegramPosts = await readTelegramPublications(outputDir);
  const blog = { outputDir, site, posts, telegramPosts, sizes: new Map() };
  for (const file of await htmlFiles(outputDir)) {
    const filename = path.relative(outputDir, file).split(path.sep).join('/');
    const prepared = await renderBlogFirstPaint(await readFile(file, 'utf8'), filename, blog);
    let html = current ? renderCounterValues(prepared, current) : prepared;
    html = html.replace(/(assets\/(?:css|js)\/[a-z-]+\.(?:css|js))(?:\?[^"']*)?/g, (match, assetPath) => {
      const assetVersion = assetVersions.get(assetPath);
      return assetVersion ? `${assetPath}?v=${assetVersion}` : match;
    });
    await writeFile(file, html);
  }
  return { deploy: true, source, snapshot: current, version, outputDir };
}

async function main() {
  const args = process.argv.slice(2);
  const engineReport = args.indexOf('--engine-report');
  const release = engineReport >= 0 ? JSON.parse(await readFile(args[engineReport + 1], 'utf8')) : undefined;
  let root = process.cwd();
  if (release) {
    if (path.resolve(release.output) !== path.resolve(root, '.pages-source')) throw new Error('invalid-engine-output');
    root = path.resolve(release.output);
    release.run_id = process.env.GITHUB_RUN_ID ? Number(process.env.GITHUB_RUN_ID) : null;
    const recipe = createHash('sha256');
    for (const relative of ['build-pages.mjs', 'blog-first-paint.mjs', '../package-lock.json']) {
      recipe.update(await readFile(new URL(relative, import.meta.url)));
    }
    release.pages_recipe_sha256 = recipe.digest('hex');
  }
  const snapshotFile = args.indexOf('--snapshot-file');
  const snapshot = snapshotFile >= 0 ? JSON.parse(await readFile(args[snapshotFile + 1], 'utf8')) : undefined;
  const siteUrl = release ? release.base_url.replace(/\/$/, '') + '/' : undefined;
  const result = await buildPages({ root, snapshot, release, siteUrl, token: process.env.FIRESTORE_ACCESS_TOKEN,
    skipUnchanged: process.env.PAGES_SKIP_UNCHANGED === 'true', log: (message) => process.stdout.write(message + '\n') });
  const count = Object.keys(result.snapshot?.counts || {}).length;
  process.stdout.write(result.deploy ? `Pages ready: ${result.source} snapshot, ${count} counters.
`
    : 'Site content and statistics unchanged.\n');
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `deploy=${result.deploy}\nsource=${result.source}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const code = /^[a-z0-9-]+$/.test(error.message) ? error.message : 'unexpected-build-error';
    process.stderr.write(`Pages build failed (${code}); no complete, safe publication was produced.\n`);
    process.exitCode = 1;
  });
}
