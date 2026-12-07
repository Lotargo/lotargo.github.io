(function () {
  const mainScriptUrl = document.currentScript?.src;
  const root = document.documentElement;
  const themeToggle = document.querySelector('[data-js="theme-toggle"]');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const langToggle = document.querySelector('[data-js="lang-toggle"]');

  // 1. Translations dictionary
  const TRANSLATIONS = {
    "en": {
      "title": "Oleg Boiko / Lotargo — Projects & Experiments",
      "meta-desc": "Projects by Oleg Boiko / Lotargo: practical AI systems, RAG and retrieval infrastructure, experimental runtimes, developer tools, and research prototypes.",
      "og-title": "Oleg Boiko / Lotargo — Projects & Experiments",
      "og-desc": "Practical AI systems, experimental runtimes, retrieval infrastructure, developer tools, and projects grown from technical curiosity.",
      "theme-aria-light": "Switch to light theme",
      "theme-aria-dark": "Switch to dark theme",
      "lang-aria": "Switch to Russian language",
      "card-proof-label": "Materials: ",
      "card-stack-label": "Stack: ",
      "card-details": "Project details",
      "card-open-preview": "Open",
      "nav-aria": "Main navigation",
      "hero-title-aria": "Things worth using",
      "hero-actions-aria": "Primary actions",
      "capabilities-aria": "Areas of work",
      "filters-aria": "Project filters",
      "notifications-title": "Updates",
      "notifications-empty": "No updates yet.",
      "notifications-open": "Open updates",
      "notifications-close": "Close updates",
      "notifications-count": "active",
      "blog-page-title": "Lotargo Blog",
      "post-pagination-aria": "Post navigation"
    },
    "ru": {
      "title": "Олег Бойко / Lotargo — проекты, эксперименты и AI-системы",
      "meta-desc": "Проекты Олега Бойко / Lotargo: практические AI-системы, RAG и retrieval infrastructure, экспериментальные runtimes, developer tools и исследовательские прототипы.",
      "og-title": "Oleg Boiko / Lotargo — Projects & Experiments",
      "og-desc": "Практические AI-системы, экспериментальные runtimes, retrieval infrastructure, developer tools и проекты, выросшие из технического любопытства.",
      "theme-aria-light": "Переключить на светлую тему",
      "theme-aria-dark": "Переключить на темную тему",
      "lang-aria": "Переключить на английский язык",
      "card-proof-label": "Материалы: ",
      "card-stack-label": "Стек: ",
      "card-details": "О проекте",
      "card-open-preview": "Открыть",
      "nav-aria": "Основная навигация",
      "hero-title-aria": "Вещи, которыми хочется пользоваться",
      "hero-actions-aria": "Основные действия",
      "capabilities-aria": "Направления работы",
      "filters-aria": "Фильтры проектов",
      "notifications-title": "Обновления",
      "notifications-empty": "Пока нет обновлений.",
      "notifications-open": "Открыть обновления",
      "notifications-close": "Закрыть обновления",
      "notifications-count": "активных",
      "blog-page-title": "Блог Lotargo",
      "post-pagination-aria": "Навигация по статьям"
    }
  };

  const CATEGORY_LABELS = {
    ALL: { en: "ALL", ru: "ВСЕ" },
    AI: { en: "AI", ru: "ИИ" },
    INFRA: { en: "INFRA", ru: "ИНФРА" },
    AGENTIC: { en: "AGENTIC", ru: "АГЕНТЫ" },
    RUNTIME: { en: "RUNTIME", ru: "РАНТАЙМ" },
    UI: { en: "UI", ru: "UI" },
    VERIFY: { en: "VERIFY", ru: "ВЕРИФИКАЦИЯ" }
  };

  // 2. Language State and Switcher
  let currentLang = root.lang === 'ru' ? 'ru' : 'en';

  // 3. Theme Manager
  const themeStorageKey = 'lotargo-theme';

  function updateThemeAria() {
    const theme = root.dataset.theme;
    if (themeToggle) {
      themeToggle.setAttribute('aria-label', theme === 'light' 
        ? TRANSLATIONS[currentLang]["theme-aria-dark"] 
        : TRANSLATIONS[currentLang]["theme-aria-light"]);
    }
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    if (themeMeta) themeMeta.setAttribute('content', theme === 'light' ? '#f4f1e8' : '#000000');
    updateThemeAria();
  }

  function syncStoredTheme() {
    try {
      applyTheme(localStorage.getItem(themeStorageKey) === 'dark' ? 'dark' : 'light');
    } catch {}
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) syncStoredTheme();
  });
  window.addEventListener('storage', (event) => {
    if (event.key === themeStorageKey || event.key === null) syncStoredTheme();
  });

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const theme = root.dataset.theme === 'light' ? 'dark' : 'light';
      applyTheme(theme);
      try {
        localStorage.setItem(themeStorageKey, theme);
      } catch {}
    });
  }

  function safeText(value) {
    return String(value ?? '').replace(/[&<>"]/g, (match) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;'
    }[match]));
  }

  function getProp(obj, prop, lang) {
    const val = obj[prop];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val[lang] || val['en'] || '';
    }
    return val || '';
  }

  // 4. Static notification center
  const notifications = Array.isArray(window.PORTFOLIO_NOTIFICATIONS) ? window.PORTFOLIO_NOTIFICATIONS : [];
  const notificationRoot = document.querySelector('[data-js="notifications"]');
  const notificationToggle = document.querySelector('[data-js="notification-toggle"]');
  const notificationPanel = document.querySelector('[data-js="notification-panel"]');
  const notificationBadge = document.querySelector('[data-js="notification-badge"]');
  const notificationCount = document.querySelector('[data-js="notification-count"]');
  const notificationList = document.querySelector('[data-js="notification-list"]');
  const seenNotificationKey = 'lotargo-seen-notifications';

  function getSeenNotificationIds() {
    try {
      const parsed = JSON.parse(localStorage.getItem(seenNotificationKey) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function setSeenNotificationIds(ids) {
    try {
      localStorage.setItem(seenNotificationKey, JSON.stringify(Array.from(new Set(ids))));
    } catch (error) {}
  }

  function getUnseenNotifications() {
    const seenIds = new Set(getSeenNotificationIds());
    return notifications.filter((item) => !seenIds.has(item.id));
  }

  function updateNotificationBadge() {
    if (!notificationBadge || !notificationCount || !notificationToggle) return;
    const unseenCount = getUnseenNotifications().length;
    notificationBadge.textContent = String(unseenCount);
    notificationBadge.hidden = unseenCount === 0;
    notificationCount.textContent = `${unseenCount} ${TRANSLATIONS[currentLang]["notifications-count"]}`;
    notificationToggle.setAttribute(
      'aria-label',
      notificationPanel && !notificationPanel.hidden
        ? TRANSLATIONS[currentLang]["notifications-close"]
        : TRANSLATIONS[currentLang]["notifications-open"]
    );
    notificationToggle.setAttribute('aria-expanded', notificationPanel && !notificationPanel.hidden ? 'true' : 'false');
  }

  function renderNotifications() {
    if (!notificationList) return;

    if (!notifications.length) {
      notificationList.innerHTML = `<p class="notification-empty">${safeText(TRANSLATIONS[currentLang]["notifications-empty"])}</p>`;
      updateNotificationBadge();
      return;
    }

    notificationList.innerHTML = notifications.map((item) => {
      const type = getProp(item, 'type', currentLang);
      const title = getProp(item, 'title', currentLang);
      const text = getProp(item, 'text', currentLang);
      const url = item.url || '#';

      return `
        <a class="notification-item" href="${safeText(url)}">
          <span class="notification-meta">${safeText(item.date)} / ${safeText(type)}</span>
          <strong>${safeText(title)}</strong>
          <span>${safeText(text)}</span>
        </a>
      `;
    }).join('');

    updateNotificationBadge();
  }

  function openNotificationPanel() {
    if (!notificationPanel) return;
    notificationPanel.hidden = false;
    setSeenNotificationIds([
      ...getSeenNotificationIds(),
      ...notifications.map((item) => item.id)
    ]);
    updateNotificationBadge();
  }

  function closeNotificationPanel() {
    if (!notificationPanel) return;
    notificationPanel.hidden = true;
    updateNotificationBadge();
  }

  if (notificationToggle && notificationPanel) {
    notificationToggle.addEventListener('click', (event) => {
      event.stopPropagation();
      if (notificationPanel.hidden) {
        openNotificationPanel();
      } else {
        closeNotificationPanel();
      }
    });

    document.addEventListener('click', (event) => {
      if (!notificationRoot || notificationRoot.contains(event.target)) return;
      closeNotificationPanel();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeNotificationPanel();
    });
  }

  // 5. Projects Core Rendering & Filters
  const projects = Array.isArray(window.PORTFOLIO_PROJECTS) ? window.PORTFOLIO_PROJECTS : [];
  const grid = document.querySelector('[data-js="project-grid"]');
  const filters = document.querySelector('[data-js="filters"]');
  const moreProjects = document.querySelector('[data-js="project-more"]');
  const projectsPerPage = 6;

  const categories = ['ALL', ...Array.from(new Set(projects.map((project) => project.category).filter(Boolean))).sort()];
  let activeCategory = 'ALL';
  let projectLimit = projectsPerPage;

  function renderFilters() {
    if (!filters) return;
    filters.innerHTML = categories.map((category) => {
      const labelObj = CATEGORY_LABELS[category] || { en: category, ru: category };
      const displayLabel = labelObj[currentLang] || labelObj['en'];
      return `
        <button class="filter-button" type="button" data-category="${safeText(category)}" aria-pressed="${category === activeCategory}">
          ${safeText(displayLabel)}
        </button>
      `;
    }).join('');
  }

  function link(label, url, className = '') {
    if (!url) return '';
    const classAttr = className ? ` class="${safeText(className)}"` : '';
    return `<a href="${safeText(url)}"${classAttr} target="_blank" rel="noreferrer">${safeText(label)}</a>`;
  }

  function renderProjectCard(project) {
    const copy = TRANSLATIONS[currentLang];
    const title = safeText(project.title);
    const previewUrl = project.landingUrl || project.repoUrl;
    const previewImage = project.image
      ? `<img src="${safeText(project.image)}" alt="" loading="lazy" decoding="async">`
      : '';
    let preview = '';
    if (previewImage) {
      preview = previewUrl
        ? `<a class="project-visual" href="${safeText(previewUrl)}" target="_blank" rel="noreferrer" aria-label="${copy["card-open-preview"]} ${title}">${previewImage}</a>`
        : `<div class="project-visual">${previewImage}</div>`;
    }

    const showLanding = project.landingUrl &&
      project.landingUrl !== project.repoUrl &&
      !project.landingUrl.includes('github.com');
    const links = [
      showLanding && link(currentLang === 'ru' ? 'Лендинг' : 'Landing', project.landingUrl, 'btn-landing'),
      link(currentLang === 'ru' ? 'Репозиторий' : 'Repository', project.repoUrl, 'btn-repository'),
      link(currentLang === 'ru' ? 'Демо' : 'Demo', project.demoUrl),
      link(currentLang === 'ru' ? 'Документация' : 'Docs', project.docsUrl)
    ].filter(Boolean).join('');

    const description = getProp(project, 'description', currentLang);
    const status = getProp(project, 'status', currentLang);
    const proof = getProp(project, 'proof', currentLang);
    const stack = getProp(project, 'stack', currentLang);
    const detailLines = [
      status && `<div class="card-status">${safeText(status)}</div>`,
      proof && `<div class="card-proof">${safeText(copy["card-proof-label"] + proof)}</div>`,
      stack && `<div class="card-stack">${safeText(copy["card-stack-label"] + stack)}</div>`
    ].filter(Boolean).join('');

    return `
      <article class="project-card" data-category="${safeText(project.category)}">
        ${preview}
        <div class="card-body">
          <div class="card-top">
            <div class="card-meta">${safeText(project.category || 'SYSTEM')}</div>
            <h3 tabindex="-1">${title}</h3>
            ${description ? `<p class="card-description">${safeText(description)}</p>` : ''}
          </div>
          ${links ? `<div class="card-links">${links}</div>` : ''}
          ${detailLines ? `
            <details class="card-details">
              <summary aria-label="${copy["card-details"]} - ${title}">${copy["card-details"]}</summary>
              <div class="card-specs">${detailLines}</div>
            </details>` : ''}
        </div>
      </article>
    `;
  }

  function renderProjects(previousCount = 0) {
    if (!grid) return;
    const matchingProjects = activeCategory === 'ALL'
      ? projects
      : projects.filter((project) => project.category === activeCategory);
    const cards = matchingProjects.slice(previousCount, projectLimit).map(renderProjectCard).join('');

    if (previousCount) {
      grid.insertAdjacentHTML('beforeend', cards);
      grid.children[previousCount]?.querySelector('h3')?.focus();
    } else {
      grid.innerHTML = cards;
    }
    if (moreProjects) moreProjects.hidden = matchingProjects.length <= projectLimit;
  }

  if (grid && moreProjects) {
    moreProjects.addEventListener('click', () => {
      projectLimit += projectsPerPage;
      renderProjects(grid.children.length);
    });
  }

  if (filters) {
    filters.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-category]');
      if (!button || button.dataset.category === activeCategory) return;
      filters.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      activeCategory = button.dataset.category;
      projectLimit = projectsPerPage;
      button.setAttribute('aria-pressed', 'true');
      renderProjects();
    });
  }

  // 6. DOM Translation Engine
  function translatePage() {
    const isLandingPage = !!document.querySelector('[data-js="project-grid"]');
    root.lang = currentLang;

    if (isLandingPage) {
      document.title = TRANSLATIONS[currentLang]["title"];
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc) metaDesc.setAttribute('content', TRANSLATIONS[currentLang]["meta-desc"]);
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', TRANSLATIONS[currentLang]["og-title"]);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', TRANSLATIONS[currentLang]["og-desc"]);
    }

    const pageTitleKey = document.body?.dataset.titleI18n;
    if (!isLandingPage && pageTitleKey && TRANSLATIONS[currentLang][pageTitleKey]) {
      document.title = TRANSLATIONS[currentLang][pageTitleKey];
    }

    if (!isLandingPage && !pageTitleKey) {
      const localizedTitle = currentLang === 'ru' ? document.body?.dataset.titleRu : document.body?.dataset.titleEn;
      if (localizedTitle) document.title = localizedTitle;
    }

    // Localize accessibility attributes.
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      if (TRANSLATIONS[currentLang][key]) {
        el.setAttribute('aria-label', TRANSLATIONS[currentLang][key]);
      }
    });

    document.querySelectorAll('[data-i18n-attr-alt]').forEach((el) => {
      const key = el.getAttribute('data-i18n-attr-alt');
      if (TRANSLATIONS[currentLang][key]) {
        el.setAttribute('alt', TRANSLATIONS[currentLang][key]);
      }
    });

    updateThemeAria();

    if (langToggle) langToggle.setAttribute('aria-label', TRANSLATIONS[currentLang]["lang-aria"]);

    // 8. Re-render dynamic content to apply translated content
    renderNotifications();
    renderFilters();
    renderProjects();
  }

  // 7. Language Toggle Setup
  if (langToggle) {
    langToggle.addEventListener('click', () => {
      currentLang = currentLang === 'en' ? 'ru' : 'en';
      try {
        localStorage.setItem('lotargo-lang', currentLang);
      } catch (error) {}
      translatePage();
    });
  }

  // 8. Bootstrap i18n
  translatePage();

  const siteHeader = document.querySelector('[data-js="header"]');
  if (siteHeader && mainScriptUrl && window.LOTARGO_HEADER) {
    import(new URL('header-dock.js?v=20261207-1', mainScriptUrl).href)
      .then(({ mountHeaderDock }) => mountHeaderDock(siteHeader, {
        closeNotifications: closeNotificationPanel
      }))
      .catch(error => console.error('Could not initialize the site header.', error));
  }

  // The optional interaction layer is shared by generated and legacy articles.
  if (mainScriptUrl && !window.LOTARGO_ENGAGEMENT_LOADING) {
    window.LOTARGO_ENGAGEMENT_LOADING = true;
    const loadEngagement = () => {
      import(new URL('engagement/ui.js?v=20261114-6', mainScriptUrl).href).catch(() => {});
    };
    if (window.LOTARGO_FIREBASE) loadEngagement();
    else {
      const configScript = document.createElement('script');
      configScript.src = new URL('firebase-config.js?v=20261114-1', mainScriptUrl).href;
      configScript.async = true;
      configScript.onload = loadEngagement;
      document.head.appendChild(configScript);
    }
  }
})();
