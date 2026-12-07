(function () {
  const currentScript = document.currentScript;
  const scriptUrl = currentScript && currentScript.src
    ? currentScript.src
    : new URL('./assets/js/telegram-ui.js', window.location.href).href;
  const telegramPostHostnames = new Set(['t.me', 'www.t.me', 'telegram.me', 'www.telegram.me']);

  function telegramIcon() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '17');
    svg.setAttribute('height', '17');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute(
      'd',
      'M21.7 3.3 18.5 19c-.2 1.1-.8 1.4-1.7.9l-4.8-3.5-2.3 2.2c-.3.3-.5.5-1 .5l.3-4.8 8.8-8c.4-.4-.1-.6-.6-.2L6.3 13l-4.7-1.5c-1-.3-1-1 .2-1.5l18.4-7.1c.9-.3 1.7.2 1.5 1.4Z'
    );
    svg.appendChild(path);
    return svg;
  }

  function currentArticleSlug(article) {
    const declared = article.dataset.articleSlug;
    if (declared) return declared;

    const filename = window.location.pathname.split('/').pop() || '';
    return filename.replace(/\.html$/, '');
  }

  function safeTelegramPostUrl(value) {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || !telegramPostHostnames.has(url.hostname)) return null;
      return url.href;
    } catch (error) {
      return null;
    }
  }

  function addArticlePostLink(article, postUrl) {
    const copy = {
      en: 'Russian publication on Telegram',
      ru: 'Читать и обсуждать в Telegram'
    };

    ['en', 'ru'].forEach((lang) => {
      const languageBlock = Array.from(article.children).find(
        (node) => node.dataset?.langContent === lang
      );
      if (!languageBlock || languageBlock.querySelector('[data-telegram-article-action]')) return;

      const anchor = languageBlock.querySelector('.post-lead') || languageBlock.querySelector('h1');
      if (!anchor) return;

      const wrapper = document.createElement('div');
      wrapper.className = 'post-telegram-publication';
      wrapper.dataset.telegramUi = 'true';

      const link = document.createElement('a');
      link.className = 'button telegram-action post-telegram-action';
      link.href = postUrl;
      link.target = '_blank';
      link.rel = 'noreferrer';
      link.dataset.telegramArticleAction = 'true';
      link.appendChild(telegramIcon());

      const label = document.createElement('span');
      label.textContent = copy[lang];
      link.appendChild(label);

      wrapper.appendChild(link);
      anchor.insertAdjacentElement('afterend', wrapper);
    });
  }

  async function loadArticlePostLink() {
    const article = document.querySelector('.post-article');
    if (!article) return;

    const slug = currentArticleSlug(article);
    if (!slug) return;

    const stateUrl = new URL('../../blog/content/telegram-publications.json', scriptUrl);
    try {
      const response = await fetch(stateUrl, { cache: 'no-store' });
      if (!response.ok) return;
      const state = await response.json();
      const postUrl = safeTelegramPostUrl(state?.posts?.[slug]?.post_url);
      if (postUrl) addArticlePostLink(article, postUrl);
    } catch (error) {
      // The Telegram state is optional and must never block article rendering.
    }
  }

  loadArticlePostLink();
})();
