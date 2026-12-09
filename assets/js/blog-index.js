/*
  Blog index renderer.
  The canonical post order and metadata live in assets/js/blog-posts.js.
*/

(function () {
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

    const body = document.createElement('div');
    body.className = 'post-card-body';
    article.appendChild(body);

    const meta = document.createElement('div');
    meta.className = 'post-meta';

    const date = document.createElement('span');
    date.textContent = post.date || '';
    meta.appendChild(date);
    addLocalizedText(meta, 'span', post.type || 'Blog');
    body.appendChild(meta);

    const heading = document.createElement('h3');
    const headingLink = document.createElement('a');
    headingLink.href = post.indexHref || './posts/' + post.slug + '.html';
    addLocalizedText(headingLink, 'span', post.title || post.slug);
    heading.appendChild(headingLink);
    body.appendChild(heading);

    addLocalizedText(body, 'p', post.description || '');

    const readLink = document.createElement('a');
    readLink.className = 'post-link';
    readLink.href = headingLink.href;
    addLocalizedText(readLink, 'span', { en: 'Read note', ru: 'Читать заметку' });

    const footer = document.createElement('div');
    footer.className = 'post-card-footer';
    footer.appendChild(readLink);
    const counters = window.LOTARGO_ENGAGEMENT_SHELL?.createCardSummary(post.slug, headingLink.href);
    if (counters) footer.appendChild(counters);
    body.appendChild(footer);

    if (post.image) {
      const image = document.createElement('img');
      image.className = 'post-card-cover';
      image.alt = '';
      image.loading = 'lazy';
      image.decoding = 'async';
      image.addEventListener('error', () => image.remove(), { once: true });
      image.src = post.image;
      article.appendChild(image);
    }

    return article;
  }

  const posts = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];
  if (!posts.length) return;

  list.replaceChildren(...posts.slice().reverse().map(createPostCard));
})();
