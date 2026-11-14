/*
  Blog index renderer.
  The canonical post order and metadata live in assets/js/blog-posts.js.
*/

(function () {
  const currentScript = document.currentScript;

  function loadTelegramUi() {
    if (window.__LOTARGO_TELEGRAM_UI__ || document.querySelector('script[data-telegram-ui-loader]')) return;

    const script = document.createElement('script');
    script.dataset.telegramUiLoader = 'true';
    script.src = new URL('telegram-ui.js?v=20260724-1', currentScript?.src || window.location.href).href;
    script.async = true;
    document.head.appendChild(script);
  }

  loadTelegramUi();

  const list = document.querySelector('[data-js="blog-post-list"]');
  if (!list) return;

  function localized(value, lang) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value[lang] || value.en || '';
    }
    return value || '';
  }

  function addLocalizedText(parent, tagName, value) {
    const en = document.createElement(tagName);
    en.dataset.langContent = 'en';
    en.textContent = localized(value, 'en');
    parent.appendChild(en);

    const ru = document.createElement(tagName);
    ru.dataset.langContent = 'ru';
    ru.textContent = localized(value, 'ru');
    parent.appendChild(ru);
  }

  function createPostCard(post) {
    const article = document.createElement('article');
    article.className = 'post-card';
    article.dataset.articleSlug = post.slug;

    const meta = document.createElement('div');
    meta.className = 'post-meta';

    const date = document.createElement('span');
    date.textContent = post.date || '';
    meta.appendChild(date);
    addLocalizedText(meta, 'span', post.type || 'Blog');
    article.appendChild(meta);

    const heading = document.createElement('h3');
    const headingLink = document.createElement('a');
    headingLink.href = post.indexHref || './posts/' + post.slug + '.html';
    addLocalizedText(headingLink, 'span', post.title || post.slug);
    heading.appendChild(headingLink);
    article.appendChild(heading);

    addLocalizedText(article, 'p', post.description || '');

    const counters = window.LOTARGO_ENGAGEMENT_SHELL?.createCardSummary(post.slug, headingLink.href);
    if (counters) article.appendChild(counters);

    const readLink = document.createElement('a');
    readLink.className = 'post-link';
    readLink.href = headingLink.href;
    readLink.dataset.i18n = 'post-read-note';
    readLink.textContent = 'Read note';
    article.appendChild(readLink);

    return article;
  }

  const posts = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];
  if (!posts.length) return;

  list.replaceChildren(...posts.slice().reverse().map(createPostCard));
})();
