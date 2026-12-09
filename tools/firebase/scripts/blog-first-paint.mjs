import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { imageSizeFromFile } from 'image-size/fromFile';

const LANGUAGES = ['en', 'ru'];
const TELEGRAM_HOSTS = new Set(['t.me', 'www.t.me', 'telegram.me', 'www.telegram.me']);
const ICONS = {
  telegram: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M21.7 3.3 18.5 19c-.2 1.1-.8 1.4-1.7.9l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.8 8.8-8c.4-.4-.1-.6-.6-.2L6.3 13l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.7.2 1.5 1.4Z"/></svg>',
  likes: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z"/></svg>',
  views: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function localizedText(tag, value) {
  return LANGUAGES.map((language) => {
    const text = value && typeof value === 'object' ? value[language] || value.en || '' : value || '';
    return `<${tag} data-lang-content="${language}">${escapeHtml(text)}</${tag}>`;
  }).join('');
}

function safeTelegramUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && TELEGRAM_HOSTS.has(url.hostname) && !url.username && !url.password
      ? url.href : null;
  } catch {
    return null;
  }
}

function renderTelegramLinks(html, url) {
  if (!url || html.includes('data-telegram-article-action=')) return html;
  // Article templates put the heading and optional lead first in each language block.
  const intro = /(<div\s+data-lang-content="(en|ru)">\s*<h1\b[^>]*>[\s\S]*?<\/h1>)(\s*<p\b[^>]*\bclass="post-lead"[^>]*>[\s\S]*?<\/p>)?/g;
  return html.replace(intro, (match, _heading, language) => {
    const label = language === 'ru' ? 'Читать и обсуждать в Telegram' : 'Russian publication on Telegram';
    return match + `\n        <div class="post-telegram-publication" data-telegram-ui="true"><a class="button telegram-action post-telegram-action" href="${escapeHtml(url)}" target="_blank" rel="noreferrer" data-telegram-article-action="true">${ICONS.telegram}<span>${label}</span></a></div>`;
  });
}

function renderPaginationLink(post, previous) {
  const direction = previous ? { en: 'Previous', ru: 'Предыдущая' } : { en: 'Next', ru: 'Следующая' };
  const absent = previous
    ? { en: 'No earlier post', ru: 'Нет более ранней статьи' }
    : { en: 'No later post', ru: 'Нет более поздней статьи' };
  const label = `<span>${localizedText('span', direction)}</span>`;
  const title = localizedText('strong', post?.shortTitle || post?.title || post?.slug || absent);
  if (!post) return `<span class="post-page-link is-disabled" aria-disabled="true">${label}${title}</span>`;
  return `<a class="post-page-link" href="${escapeHtml(post.href || `./${post.slug}.html`)}">${label}${title}</a>`;
}

function renderCounter(slug, field, label) {
  return `<span class="engagement-counter" data-engagement-scope="${slug}" data-engagement-field="${field}">${ICONS[field]}<span class="engagement-sr-only" data-engagement-label="${label}">${label === 'views' ? 'Views' : 'Reactions'}</span><span class="engagement-value" data-state="loading">−</span></span>`;
}

function renderPostCard(post) {
  const href = escapeHtml(post.indexHref || `./posts/${post.slug}.html`);
  const title = localizedText('span', post.title || post.slug);
  const meta = `<span>${escapeHtml(post.date || '')}</span>${localizedText('span', post.type || 'Blog')}`;
  const description = localizedText('p', post.description);
  const read = localizedText('span', { en: 'Read note', ru: 'Читать заметку' });
  const counters = `<div class="engagement-summary engagement-summary--card" data-realtime-scope="${post.slug}">
    <a href="${href}#feedback">${renderCounter(post.slug, 'likes', 'reactions')}</a>
    ${renderCounter(post.slug, 'views', 'views')}
    <a href="${href}#comments" data-engagement-copy="comments">${localizedText('span', { en: 'Comments', ru: 'Комментарии' })}</a>
  </div>`;
  const image = post.image ? `<img class="post-card-cover" src="${escapeHtml(post.image)}" alt="" loading="lazy" decoding="async">` : '';
  return `<article class="post-card" data-article-slug="${post.slug}">
    <div class="post-card-body">
      <div class="post-meta">${meta}</div>
      <h3><a href="${href}">${title}</a></h3>
      ${description}
      <div class="post-card-footer"><a class="post-link" href="${href}">${read}</a>${counters}</div>
    </div>
    ${image}
  </article>`;
}

export async function readTelegramPublications(outputDir) {
  try {
    return JSON.parse(await readFile(path.join(outputDir, 'blog/content/telegram-publications.json'), 'utf8'))?.posts || {};
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return {};
    throw error;
  }
}

function localAssetPath(source, pageUrl, outputDir) {
  try {
    const url = new URL(source, pageUrl);
    if (url.origin !== pageUrl.origin) return null;
    const name = decodeURIComponent(url.pathname);
    if (!/^\/(?:blog\/)?assets\//.test(name)) return null;
    const filename = path.resolve(outputDir, '.' + name);
    return filename.startsWith(outputDir + path.sep) ? filename : null;
  } catch {
    return null;
  }
}

async function sizeArticleImages(html, pageUrl, outputDir, sizes) {
  const tags = [...html.matchAll(/<(img|source)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)];
  const replacements = await Promise.all(tags.map(async ([tag, kind]) => {
    if (/\s(?:width|height)\s*=/i.test(tag)) return tag;
    const attribute = kind.toLowerCase() === 'img' ? 'src' : 'srcset';
    const source = tag.match(new RegExp(`\\s${attribute}=(["'])(.*?)\\1`, 'i'))?.[2].trim().split(/\s+/)[0];
    const filename = source && localAssetPath(source, pageUrl, outputDir);
    if (!filename) return tag;
    if (!sizes.has(filename)) sizes.set(filename, imageSizeFromFile(filename).catch(() => null));
    const size = await sizes.get(filename);
    if (!size) return tag;
    const { width, height, orientation } = size;
    if (![width, height].every((dimension) => Number.isSafeInteger(dimension) && dimension > 0)) return tag;
    const rotated = orientation >= 5 && orientation <= 8;
    return tag.replace(/(\s*\/?>)$/, ` width="${rotated ? height : width}" height="${rotated ? width : height}"$1`);
  }));
  let index = 0;
  return html.replace(/<(img|source)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, () => replacements[index++]);
}

export async function renderBlogFirstPaint(html, filename, { outputDir, site, posts, telegramPosts, sizes }) {
  if (filename === 'blog/index.html') {
    const template = /<!-- blog-cards -->[\s\S]*?<!-- \/blog-cards -->/;
    if (!template.test(html)) return html;
    return html.replace(template, () => posts.slice().reverse().map(renderPostCard).join('\n'))
      .replace(/^[ \t]*<script src="\.\.\/assets\/js\/blog-(?:posts|index)\.js(?:\?[^"]*)?"><\/script>\r?\n/gm, '');
  }

  const slug = filename.match(/^blog\/posts\/([a-z0-9-]+)\.html$/)?.[1];
  if (!slug) return html;
  const index = posts.findIndex((post) => post.slug === slug);
  if (index < 0) return html;
  const article = /<article\b(?=[^>]*\bclass="[^"]*\bpost-article\b[^"]*")[^>]*>/;
  if (!article.test(html)) return html;

  const navigation = /(<nav\b(?=[^>]*\bclass="post-pagination")[^>]*>)[\s\S]*?(<\/nav>)/;
  const links = renderPaginationLink(posts[index - 1], true) + renderPaginationLink(posts[index + 1], false);
  const prepared = renderTelegramLinks(html, safeTelegramUrl(telegramPosts[slug]?.post_url))
    .replace(navigation, (_match, open, close) => `${open}\n        ${links}\n      ${close}`)
    .replace(article, (tag) => tag.replace(/>$/, ' data-static-post-links>'));
  return sizeArticleImages(prepared, new URL(filename, site), outputDir, sizes);
}
