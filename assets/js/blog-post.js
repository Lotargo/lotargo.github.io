(function () {
  const currentScript = document.currentScript;
  const scriptUrl = currentScript && currentScript.src ? currentScript.src : '../../assets/js/blog-post.js';
  const imageViewerVersion = '20260715-3';

  function loadScript(src, errorMessage) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[src="' + src + '"]');
      if (existing) {
        if (existing.dataset.loaded === 'true') {
          resolve();
          return;
        }
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => reject(new Error(errorMessage)), { once: true });
        return;
      }

      const script = document.createElement('script');
      const timeout = window.setTimeout(() => {
        script.remove();
        reject(new Error(errorMessage));
      }, 5000);

      script.src = src;
      script.async = true;
      script.onload = () => {
        window.clearTimeout(timeout);
        script.dataset.loaded = 'true';
        resolve();
      };
      script.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error(errorMessage));
      };
      document.head.appendChild(script);
    });
  }

  function loadImageViewer() {
    if (!document.querySelector('[data-lightbox], .post-figure img, [data-gallery] img')) {
      return Promise.resolve();
    }

    return loadScript(
      new URL(`image-viewer.js?v=${imageViewerVersion}`, scriptUrl).href,
      'Failed to load image viewer'
    );
  }

  function loadBlogPostsManifest() {
    if (Array.isArray(window.BLOG_POSTS)) return Promise.resolve();
    return loadScript(new URL('blog-posts.js', scriptUrl).href, 'Failed to load blog posts manifest');
  }

  function localized(value, lang) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value[lang] || value.en || '';
    }
    return value || '';
  }

  function normalizePostPagination() {
    const pagination = document.querySelector('.post-pagination');
    if (!pagination) return;

    const posts = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];
    const currentFile = window.location.pathname.split('/').pop() || '';
    const currentSlug = currentFile.replace(/\.html$/, '');
    const currentIndex = posts.findIndex((post) => post.slug === currentSlug);
    if (currentIndex === -1) return;

    function appendLocalized(container, tag, copy) {
      for (const lang of ['en', 'ru']) {
        const node = document.createElement(tag);
        node.dataset.langContent = lang;
        node.textContent = localized(copy, lang);
        container.appendChild(node);
      }
    }

    function createDirectionLabel(direction) {
      const label = document.createElement('span');
      appendLocalized(label, 'span', direction === 'prev'
        ? { en: 'Previous', ru: 'Предыдущая' }
        : { en: 'Next', ru: 'Следующая' });
      return label;
    }

    function createEnabledLink(direction, post) {
      const link = document.createElement('a');
      link.className = 'post-page-link';
      link.href = post.href || `./${post.slug}.html`;

      link.appendChild(createDirectionLabel(direction));

      appendLocalized(link, 'strong', post.shortTitle || post.title || post.slug);
      return link;
    }

    function createDisabledLink(direction) {
      const node = document.createElement('span');
      node.className = 'post-page-link is-disabled';
      node.setAttribute('aria-disabled', 'true');

      node.appendChild(createDirectionLabel(direction));

      appendLocalized(node, 'strong', direction === 'prev'
        ? { en: 'No earlier post', ru: 'Нет более ранней статьи' }
        : { en: 'No later post', ru: 'Нет более поздней статьи' });
      return node;
    }

    pagination.replaceChildren(
      posts[currentIndex - 1] ? createEnabledLink('prev', posts[currentIndex - 1]) : createDisabledLink('prev'),
      posts[currentIndex + 1] ? createEnabledLink('next', posts[currentIndex + 1]) : createDisabledLink('next')
    );
  }

  loadImageViewer().catch(() => {});
  if (!document.querySelector('.post-article[data-static-post-links]')) {
    loadBlogPostsManifest().then(normalizePostPagination).catch(() => {});
    loadScript(
      new URL('telegram-ui.js?v=20261210-1', scriptUrl).href,
      'Failed to load Telegram UI'
    ).catch(() => {});
  }

  const mermaidBlocks = document.querySelectorAll('.mermaid');
  if (!mermaidBlocks.length) return;

  loadScript('https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js', 'Failed to load Mermaid')
    .then(() => {
      if (!window.mermaid) return;
      window.mermaid.initialize({
        startOnLoad: true,
        theme: document.documentElement.dataset.theme === 'light' ? 'default' : 'dark'
      });
    })
    .catch(() => {
      mermaidBlocks.forEach((block) => {
        block.classList.add('mermaid-fallback');
      });
    });
})();
