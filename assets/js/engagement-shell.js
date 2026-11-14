// Paint the permanent counter rows before loading any Firebase modules.
(function () {
  const config = window.LOTARGO_FIREBASE;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const requestedMode = new URLSearchParams(location.search).get('firebase');
  const mode = local ? (['emulator', 'live'].includes(requestedMode) ? requestedMode : null)
    : (config?.allowedHosts?.includes(location.hostname) ? 'live' : null);
  const enabled = Boolean(config?.enabled && mode);
  const cached = new Map();
  const savedTimes = new Map();
  const copy = {
    en: { views: 'Views', visits: 'Visits', likes: 'Likes', comments: 'Comments', like: 'Like',
      cached: 'Last saved value. Updating in the background.', unknown: 'Waiting for the first update.' },
    ru: { views: 'Просмотры', visits: 'Визиты', likes: 'Лайки', comments: 'Комментарии', like: 'Нравится',
      cached: 'Последнее сохранённое значение. Обновляется в фоне.', unknown: 'Ожидание первого обновления.' }
  };
  function initialLanguage() {
    const requested = new URLSearchParams(location.search).get('lang');
    if (requested === 'ru' || requested === 'en') return requested;
    try {
      const saved = localStorage.getItem('lotargo-lang');
      if (saved === 'ru' || saved === 'en') return saved;
    } catch {}
    return document.documentElement.lang === 'ru' ? 'ru' : 'en';
  }
  document.documentElement.lang = initialLanguage();
  function language() { return document.documentElement.lang === 'ru' ? 'ru' : 'en'; }
  if (enabled) {
    const snapshot = window.LOTARGO_ENGAGEMENT_SNAPSHOT;
    if (mode === 'live' && snapshot?.version === 1 && snapshot.projectId === config.firebaseConfig.projectId
      && Number.isFinite(Date.parse(snapshot.capturedAt)) && snapshot.counts && typeof snapshot.counts === 'object') {
      for (const [scope, value] of Object.entries(snapshot.counts)) {
        if (!(scope === '_site' || /^[a-z0-9][a-z0-9-]{0,79}$/.test(scope)) || !value) continue;
        if (![value.views, value.likes].every((number) => Number.isSafeInteger(number) && number >= 0)) continue;
        cached.set(scope, { views: value.views, likes: value.likes });
        savedTimes.set(scope, Date.parse(snapshot.capturedAt));
      }
    }
    try {
      const saved = JSON.parse(localStorage.getItem(`lotargo-stats-v1:${mode}:${config.firebaseConfig.projectId}`));
      if (saved?.version === 1 && Array.isArray(saved.entries)) {
        for (const entry of saved.entries) {
          if (!Array.isArray(entry) || entry.length !== 2) continue;
          const [scope, value] = entry;
          if (!(scope === '_site' || /^[a-z0-9][a-z0-9-]{0,79}$/.test(scope)) || !value) continue;
          if (![value.views, value.likes].every((number) => Number.isSafeInteger(number) && number >= 0)) continue;
          if (!Number.isSafeInteger(value.savedAt) || value.savedAt > Date.now()
            || Date.now() - value.savedAt >= 24 * 60 * 60 * 1000) continue;
          if (value.savedAt >= (savedTimes.get(scope) || 0)) cached.set(scope, value);
        }
      }
    } catch {}
  }
  function hydrate(counter) {
    const lang = language();
    const scope = counter.dataset.engagementScope;
    const field = counter.dataset.engagementField;
    const label = counter.querySelector('[data-engagement-label]');
    if (label) label.textContent = copy[lang][label.dataset.engagementLabel];
    const value = counter.querySelector('.engagement-value');
    if (!value || value.dataset.state === 'fresh') return;
    if (cached.has(scope)) {
      value.textContent = new Intl.NumberFormat(lang).format(cached.get(scope)[field]);
      value.dataset.state = 'cached';
      value.title = copy[lang].cached;
    } else {
      value.textContent = '−';
      value.dataset.state = 'loading';
      value.title = copy[lang].unknown;
    }
  }
  function createCounter(scope, field, label) {
    const counter = document.createElement('span');
    counter.className = 'engagement-counter';
    counter.dataset.engagementScope = scope;
    counter.dataset.engagementField = field;
    const title = document.createElement('span');
    title.dataset.engagementLabel = label;
    const value = document.createElement('span');
    value.className = 'engagement-value';
    counter.append(title, document.createTextNode(' '), value);
    hydrate(counter);
    return counter;
  }
  function createCardSummary(scope, href) {
    if (!enabled) return null;
    const row = document.createElement('div');
    row.className = 'engagement-summary';
    row.dataset.realtimeScope = scope;
    const discussion = document.createElement('a');
    discussion.dataset.engagementCopy = 'comments';
    discussion.textContent = copy[language()].comments;
    discussion.href = new URL(href, location.href).pathname + '#comments';
    row.append(createCounter(scope, 'views', 'views'), createCounter(scope, 'likes', 'likes'), discussion);
    return row;
  }
  function localize() {
    document.querySelectorAll('[data-engagement-scope]').forEach(hydrate);
    document.querySelectorAll('[data-engagement-copy]').forEach((node) => {
      node.textContent = copy[language()][node.dataset.engagementCopy];
    });
  }
  document.querySelectorAll('[data-engagement-shell]').forEach((node) => { node.hidden = !enabled; });
  localize();
  new MutationObserver(localize).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.LOTARGO_ENGAGEMENT_SHELL = Object.freeze({ createCardSummary });
})();
