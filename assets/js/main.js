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
      "card-proof-label": "Materials",
      "card-stack-label": "Stack",
      "card-status-label": "Status",
      "card-details": "Project details",
      "card-close": "Close project details",
      "card-repository": "Repository",
      "card-landing": "Project site",
      "card-demo": "Demo",
      "card-docs": "Docs",
      "nav-aria": "Main navigation",
      "hero-title-aria": "Things worth using",
      "hero-toggle-aria": "Things worth using. Switch fill and outline",
      "hero-actions-aria": "Primary actions",
      "capabilities-aria": "Areas of work",
      "filters-aria": "Project filters",
      "project-carousel-aria": "Project carousel",
      "project-carousel-prev": "Previous project",
      "project-carousel-next": "Next project",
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
      "card-proof-label": "Материалы",
      "card-stack-label": "Стек",
      "card-status-label": "Статус",
      "card-details": "О проекте",
      "card-close": "Закрыть карточку проекта",
      "card-repository": "Репозиторий",
      "card-landing": "Лендинг",
      "card-demo": "Демо",
      "card-docs": "Документация",
      "nav-aria": "Основная навигация",
      "hero-title-aria": "Вещи, которыми хочется пользоваться",
      "hero-toggle-aria": "Вещи, которыми хочется пользоваться. Переключить заливку и контур",
      "hero-actions-aria": "Основные действия",
      "capabilities-aria": "Направления работы",
      "filters-aria": "Фильтры проектов",
      "project-carousel-aria": "Карусель проектов",
      "project-carousel-prev": "Предыдущий проект",
      "project-carousel-next": "Следующий проект",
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
    VERIFY: { en: "Verification", ru: "Верификация", icon: "M8 2.25 13 4v3.5c0 3-2.1 5.3-5 6.25-2.9-.95-5-3.25-5-6.25V4L8 2.25Z m-2.5 5.5 1.5 1.5 3.25-3.25" },
    ...window.PORTFOLIO_CATEGORIES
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
  const projectEntries = projects.map((project, index) => ({ project, index }));
  const projectList = document.querySelector('[data-js="project-list"]');
  const grid = projectList?.querySelector('[data-js="project-grid"]');
  const projectOverflow = projectList?.querySelector('[data-js="project-overflow"]');
  const carouselView = projectList?.querySelector('[data-js="project-carousel-view"]');
  const carouselTrack = carouselView?.querySelector('[data-js="project-carousel"]');
  const viewControls = document.querySelector('[data-js="project-view-controls"]');
  const previousProject = viewControls?.querySelector('[data-js="project-carousel-prev"]');
  const nextProject = viewControls?.querySelector('[data-js="project-carousel-next"]');
  const carousel = carouselTrack && previousProject && nextProject
    ? window.createProjectCarousel?.(carouselTrack, previousProject, nextProject) : null;
  const filters = document.querySelector('[data-js="filters"]');
  const moreProjects = document.querySelector('[data-js="project-more"]');
  const projectDialog = document.querySelector('[data-js="project-dialog"]');

  const categories = ['ALL', ...Array.from(new Set(projects.map((project) => project.category).filter(Boolean))).sort()];
  let activeCategory = 'ALL';
  let showAllProjects = false;
  let matchingProjects = [];
  let carouselIndex = 1;
  let projectMotion;
  let projectScrollFrame = 0;

  function categoryIcon(category) {
    const path = PROJECT_CATEGORIES[category]?.icon;
    return path ? `<svg class="project-category-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor"
      stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${safeText(path)}"/></svg>` : '';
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

  function projectLink(label, url, primary = false) {
    if (!url) return '';
    const classes = primary ? 'button project-repository' : 'button';
    return `<a class="${classes}" href="${safeText(url)}" target="_blank" rel="noreferrer">${safeText(label)}</a>`;
  }

  function projectCategoryBadge(project) {
    const category = PROJECT_CATEGORIES[project.category]?.[currentLang] || project.category;
    return category ? `<span class="card-meta">${safeText(category)}</span>` : '';
  }

  function projectImage(project, loading) {
    const fitClass = project.imageFit === 'contain' ? ' class="project-image-contained"' : '';
    return project.image
      ? `<img${fitClass} src="${safeText(project.image)}" alt="" loading="${loading}" decoding="async">`
      : categoryIcon(project.category) || categoryIcon('ALL');
  }

  function renderProjectCard({ project, index }) {
    return `
      <article class="project-card" data-category="${safeText(project.category)}">
        <div class="project-visual">${projectImage(project, 'lazy')}</div>
        <div class="card-body">
          <div class="card-heading">
            <h3><button class="project-card-open" type="button" data-project-index="${index}"
                aria-haspopup="dialog" aria-controls="project-dialog">${safeText(project.title)}</button></h3>
            ${projectCategoryBadge(project)}
          </div>
          <span class="project-card-caption" aria-hidden="true">${TRANSLATIONS[currentLang]["card-details"]}</span>
        </div>
      </article>
    `;
  }

  function renderProjectDialog(project) {
    const copy = TRANSLATIONS[currentLang];
    const description = getProp(project, 'description', currentLang);
    const paragraphs = (Array.isArray(description) ? description : [description]).filter(Boolean);
    const summary = getProp(project, 'summary', currentLang);
    const facts = ['stack', 'status', 'proof'].map((field) => {
      const value = getProp(project, field, currentLang);
      return value ? `<div><dt>${copy[`card-${field}-label`]}</dt><dd>${safeText(value)}</dd></div>` : '';
    }).join('');
    const links = [
      projectLink(copy["card-repository"], project.repoUrl, true),
      project.landingUrl !== project.repoUrl && projectLink(copy["card-landing"], project.landingUrl),
      projectLink(copy["card-demo"], project.demoUrl),
      projectLink(copy["card-docs"], project.docsUrl)
    ].filter(Boolean).join('');

    return `
      <div class="project-dialog-content">
        <header class="project-dialog-header">
          <div class="project-dialog-cover">${projectImage(project, 'eager')}</div>
          <div class="project-dialog-heading">
            <h2 id="project-dialog-title">${safeText(project.title)}</h2>
            ${summary ? `<p class="project-dialog-summary">${safeText(summary)}</p>` : ''}
          </div>
          <form method="dialog">
            <button type="submit" class="button project-dialog-close" aria-label="${copy["card-close"]}" autofocus>×</button>
          </form>
        </header>
        ${paragraphs.length || facts ? `
          <div class="project-dialog-details">
            ${paragraphs.map((paragraph) => `<p>${safeText(paragraph)}</p>`).join('')}
            ${facts ? `<dl>${facts}</dl>` : ''}
          </div>` : ''}
        ${links ? `<footer class="project-dialog-links">${links}</footer>` : ''}
      </div>
    `;
  }

  function canShowCarousel() {
    return Boolean(carousel) && matchingProjects.length > 2;
  }

  function syncProjectViews() {
    const showCarousel = canShowCarousel() && !showAllProjects;
    carouselView.toggleAttribute('data-active', showCarousel);
    carouselView.inert = !showCarousel;
    projectOverflow.toggleAttribute('data-active', !showCarousel);
    projectOverflow.inert = showCarousel;
    viewControls.hidden = !canShowCarousel();
    previousProject.hidden = !showCarousel;
    nextProject.hidden = !showCarousel;
    moreProjects.setAttribute('aria-expanded', String(showAllProjects));
  }

  function renderCarousel(index) {
    carouselTrack.innerHTML = matchingProjects.map((entry) =>
      `<div class="project-slide">${renderProjectCard(entry)}</div>`).join('');
    carousel.refresh(index);
  }

  function clearCarousel() {
    carouselTrack.replaceChildren();
    carousel?.refresh();
  }

  function revealGridStart(behavior) {
    const first = grid.firstElementChild;
    if (!first) return;
    first.querySelector('.project-card-open').focus({ preventScroll: true });
    const start = projectList.getBoundingClientRect().top;
    const viewport = getComputedStyle(root);
    const top = (parseFloat(viewport.scrollPaddingTop) || 0) + 12;
    const bottom = root.clientHeight - (parseFloat(viewport.scrollPaddingBottom) || 0) - 12;
    const target = Math.max(top, Math.min(start, bottom - first.offsetHeight));
    if (start !== target) window.scrollBy({ top: start - target, behavior });
  }

  function stopProjectMotion() {
    projectMotion?.abort();
    cancelAnimationFrame(projectScrollFrame);
  }

  function renderProjects(index = carousel?.currentIndex() ?? carouselIndex) {
    if (!grid) return;
    matchingProjects = activeCategory === 'ALL'
      ? projectEntries
      : projectEntries.filter(({ project }) => project.category === activeCategory);
    stopProjectMotion();
    projectList.removeAttribute('data-motion');
    syncProjectViews();
    if (canShowCarousel() && !showAllProjects) {
      grid.replaceChildren();
      renderCarousel(index);
    } else {
      clearCarousel();
      grid.innerHTML = matchingProjects.map(renderProjectCard).join('');
    }
  }

  if (projectList && projectDialog) {
    projectList.addEventListener('click', (event) => {
      const trigger = event.target.closest('button[data-project-index]');
      if (!trigger || projectDialog.open) return;
      const project = projects[Number(trigger.dataset.projectIndex)];
      if (!project) return;

      projectDialog.innerHTML = renderProjectDialog(project);
      trigger.focus({ preventScroll: true });
      if (carousel?.centerCard(trigger)) {
        projectDialog.addEventListener('close', () => carousel.centerCard(trigger), { once: true });
      }
      projectDialog.showModal();
      projectDialog.scrollTop = 0;
    });
  }

  if (carousel && grid && moreProjects) {
    moreProjects.addEventListener('click', () => {
      if (!canShowCarousel()) return;
      const expanding = !showAllProjects;
      stopProjectMotion();
      const motion = new AbortController();
      projectMotion = motion;
      projectList.dataset.motion = expanding ? 'opening' : 'closing';
      window.scrollTo({ top: window.scrollY, behavior: 'instant' });

      if (expanding) {
        carouselIndex = carousel.currentIndex() ?? carouselIndex;
        if (!grid.firstElementChild) grid.innerHTML = matchingProjects.map(renderProjectCard).join('');
      } else {
        moreProjects.focus({ preventScroll: true });
        if (!carouselTrack.firstElementChild) renderCarousel(carouselIndex);
      }

      const buttonTop = moreProjects.getBoundingClientRect().top;
      let followingButton = !expanding;
      showAllProjects = expanding;
      syncProjectViews();

      const transitions = [carouselView, projectOverflow].flatMap((view) =>
        view.getAnimations().filter(({ transitionProperty }) => transitionProperty === 'grid-template-rows'));
      function followButton() {
        if (!followingButton) return;
        const shift = moreProjects.getBoundingClientRect().top - buttonTop;
        if (Math.abs(shift) >= 0.5) window.scrollBy({ top: shift, behavior: 'instant' });
      }

      function settle() {
        if (motion.signal.aborted) return;
        if (expanding) {
          clearCarousel();
        } else {
          followButton();
          grid.replaceChildren();
        }
        stopProjectMotion();
        projectList.removeAttribute('data-motion');
      }

      if (expanding) {
        revealGridStart(transitions.length ? 'smooth' : 'instant');
      } else if (transitions.length) {
        function letUserScroll() {
          followingButton = false;
          cancelAnimationFrame(projectScrollFrame);
        }
        const scrollListener = { passive: true, signal: motion.signal };
        window.addEventListener('wheel', letUserScroll, scrollListener);
        window.addEventListener('touchmove', letUserScroll, scrollListener);

        function trackButton() {
          followButton();
          projectScrollFrame = requestAnimationFrame(trackButton);
        }
        projectScrollFrame = requestAnimationFrame(trackButton);
      }

      if (transitions.length) Promise.allSettled(transitions.map((animation) => animation.finished)).then(settle);
      else settle();
    });
  }

  if (filters) {
    filters.addEventListener('click', (event) => {
      const button = event.target.closest('button[data-category]');
      if (!button || button.dataset.category === activeCategory) return;
      filters.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      activeCategory = button.dataset.category;
      showAllProjects = false;
      carouselIndex = 1;
      button.setAttribute('aria-pressed', 'true');
      renderProjects(carouselIndex);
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
      import(new URL('engagement/ui.js?v=20261210-2', mainScriptUrl).href).catch(() => {});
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
