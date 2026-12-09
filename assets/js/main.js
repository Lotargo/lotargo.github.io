(function () {
  const mainScriptUrl = document.currentScript?.src;
  const root = document.documentElement;
  const themeToggle = document.querySelector('[data-js="theme-toggle"]');
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const langToggle = document.querySelector('[data-js="lang-toggle"]');
  const heroToggle = document.querySelector('[data-js="hero-title-toggle"]');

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
      "hero-toggle-aria": "Things worth using. Switch fill and outline",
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
      "hero-toggle-aria": "Вещи, которыми хочется пользоваться. Переключить заливку и контур",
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

  const PROJECT_CATEGORIES = {
    ALL: { en: "All", ru: "Все", icon: "M2.5 2.5h4v4h-4z M9.5 2.5h4v4h-4z M2.5 9.5h4v4h-4z M9.5 9.5h4v4h-4z" },
    "3D": { en: "3D", ru: "3D", icon: "M8 1.75 13.5 5v6L8 14.25 2.5 11V5L8 1.75Z M2.5 5 8 8.25 13.5 5 M8 8.25v6" },
    AGENTIC: { en: "Agents", ru: "Агенты", icon: "M6.5 2.5h3v3h-3z M2.5 10.5h3v3h-3z M10.5 10.5h3v3h-3z M8 5.5V8 M4 10.5V8h8v2.5" },
    AI: { en: "AI", ru: "ИИ", icon: "M8 2 9.55 6.45 14 8l-4.45 1.55L8 14 6.45 9.55 2 8l4.45-1.55L8 2Z" },
    INFRA: { en: "Infra", ru: "Инфра", icon: "M2.5 3.5h11v3h-11z M2.5 9.5h11v3h-11z M5 5h.01 M5 11h.01" },
    RAG: { en: "RAG", ru: "RAG", icon: "M11 11l2.5 2.5 M12 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z" },
    RUNTIME: { en: "Runtime", ru: "Рантайм", icon: "m3.5 4.5 3.5 3.5-3.5 3.5 M8.5 11.5h4" },
    UI: { en: "UI", ru: "UI", icon: "M2 3h12v10H2z M2 6h12 M6 6v7" },
    VERIFY: { en: "Verification", ru: "Верификация", icon: "M8 2.25 13 4v3.5c0 3-2.1 5.3-5 6.25-2.9-.95-5-3.25-5-6.25V4L8 2.25Z m-2.5 5.5 1.5 1.5 3.25-3.25" }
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

  if (heroToggle) {
    heroToggle.addEventListener('pointerenter', () => heroToggle.removeAttribute('data-clicked'));
    heroToggle.addEventListener('click', () => {
      const pressed = heroToggle.getAttribute('aria-pressed') === 'true';
      heroToggle.setAttribute('aria-pressed', String(!pressed));
      heroToggle.setAttribute('data-clicked', '');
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
  const initialProjectCount = 6;

  const categories = ['ALL', ...Array.from(new Set(projects.map((project) => project.category).filter(Boolean))).sort()];
  let activeCategory = 'ALL';
  let showAllProjects = false;

  function categoryIcon(category) {
    const path = PROJECT_CATEGORIES[category]?.icon;
    return path ? `<svg class="project-category-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${path}"/></svg>` : '';
  }

  function renderFilters() {
    if (!filters) return;
    filters.innerHTML = categories.map((category) => {
      const label = PROJECT_CATEGORIES[category]?.[currentLang] || category;
      return `
        <button class="filter-button" type="button" data-category="${safeText(category)}" aria-pressed="${category === activeCategory}" aria-controls="project-grid">
          ${categoryIcon(category)}${safeText(label)}
        </button>
      `;
    }).join('');
  }

  function link(label, url) {
    if (!url) return '';
    return `<a href="${safeText(url)}" target="_blank" rel="noreferrer">${safeText(label)}</a>`;
  }

  function renderProjectCard(project) {
    const copy = TRANSLATIONS[currentLang];
    const title = safeText(project.title);
    const category = PROJECT_CATEGORIES[project.category]?.[currentLang] || project.category;
    const previewUrl = project.landingUrl || project.repoUrl;
    const previewContent = project.image
      ? `<img src="${safeText(project.image)}" alt="" loading="lazy" decoding="async">`
      : categoryIcon(project.category) || categoryIcon('ALL');
    const preview = previewUrl
      ? `<a class="project-visual" href="${safeText(previewUrl)}" target="_blank" rel="noreferrer" aria-label="${copy["card-open-preview"]} ${title}">${previewContent}</a>`
      : `<div class="project-visual">${previewContent}</div>`;

    const showLanding = project.landingUrl &&
      project.landingUrl !== project.repoUrl &&
      !project.landingUrl.includes('github.com');
    const links = [
      showLanding && link(currentLang === 'ru' ? 'Лендинг' : 'Landing', project.landingUrl),
      link(currentLang === 'ru' ? 'Репозиторий' : 'Repository', project.repoUrl),
      link(currentLang === 'ru' ? 'Демо' : 'Demo', project.demoUrl),
      link(currentLang === 'ru' ? 'Документация' : 'Docs', project.docsUrl)
    ].filter(Boolean).join('');

    const description = getProp(project, 'description', currentLang);
    const status = getProp(project, 'status', currentLang);
    const proof = getProp(project, 'proof', currentLang);
    const stack = getProp(project, 'stack', currentLang);
    const detailLines = [
      description && `<p class="card-description">${safeText(description)}</p>`,
      status && `<p class="card-status">${safeText(status)}</p>`,
      proof && `<p>${safeText(copy["card-proof-label"] + proof)}</p>`,
      stack && `<p>${safeText(copy["card-stack-label"] + stack)}</p>`,
      links && `<div class="card-links">${links}</div>`
    ].filter(Boolean).join('');

    return `
      <article class="project-card" data-category="${safeText(project.category)}">
        ${preview}
        <div class="card-body">
          <div class="card-heading">
            <h3 tabindex="-1">${title}</h3>
            ${category ? `<span class="card-meta">${safeText(category)}</span>` : ''}
          </div>
          ${detailLines ? `
            <details class="card-details">
              <summary aria-label="${copy["card-details"]} - ${title}">${copy["card-details"]}</summary>
              <div class="card-specs">${detailLines}</div>
            </details>` : ''}
        </div>
      </article>
    `;
  }

  function renderProjects(keepVisibleCards = false) {
    if (!grid) return;
    const matchingProjects = activeCategory === 'ALL'
      ? projects
      : projects.filter((project) => project.category === activeCategory);
    const visibleCount = showAllProjects ? matchingProjects.length : initialProjectCount;
    const previousCount = keepVisibleCards ? grid.childElementCount : 0;
    const cards = matchingProjects.slice(previousCount, visibleCount).map(renderProjectCard).join('');

    if (keepVisibleCards) {
      Array.from(grid.children).slice(visibleCount).forEach((card) => card.remove());
      grid.insertAdjacentHTML('beforeend', cards);
    } else {
      grid.innerHTML = cards;
    }
    if (moreProjects) {
      moreProjects.hidden = matchingProjects.length <= initialProjectCount;
      moreProjects.setAttribute('aria-expanded', String(showAllProjects));
    }
  }

  if (grid && moreProjects) {
    moreProjects.addEventListener('click', () => {
      showAllProjects = !showAllProjects;
      renderProjects(true);
      if (showAllProjects) {
        grid.children[initialProjectCount]?.querySelector('h3')?.focus();
      } else {
        moreProjects.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
    });
  }

  if (filters) {
    filters.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-category]');
      if (!button || button.dataset.category === activeCategory) return;
      filters.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      activeCategory = button.dataset.category;
      showAllProjects = false;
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
