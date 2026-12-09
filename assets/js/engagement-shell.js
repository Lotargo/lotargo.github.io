// Paint permanent controls from public snapshots/cache before loading Firebase.
(function () {
  const config = window.LOTARGO_FIREBASE;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const requestedMode = new URLSearchParams(location.search).get('firebase');
  const mode = local ? (['emulator', 'live'].includes(requestedMode) ? requestedMode : null)
    : (config?.allowedHosts?.includes(location.hostname) ? 'live' : null);
  const enabled = Boolean(config?.enabled && mode);
  const cached = new Map();
  const savedTimes = new Map();
  const reactions = [
    ['heart', 'Love', 'Сердце'], ['thumbsup', 'Like', 'Нравится'],
    ['fire', 'Fire', 'Огонь'], ['clap', 'Applause', 'Аплодисменты'],
    ['laugh', 'Funny', 'Смешно'], ['think', 'Thought-provoking', 'Заставляет задуматься']
  ];
  const iconPaths = {
    views: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z', 'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z'],
    likes: ['M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z'],
    thumbsup: ['M7 10v11H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3l4-8a3 3 0 0 1 3 3v4h5a2 2 0 0 1 2 2.4l-1.5 8A2 2 0 0 1 17.5 21H7'],
    fire: ['M12 22a7 7 0 0 0 7-7c0-4-3-7-6-11 0 3-1.1 4.8-3 6-1.1-.7-1.7-1.7-2-3-2 2.6-3 5.4-3 8a7 7 0 0 0 7 7Z', 'M9 19a3 3 0 0 1 3-3c.4-1.1 1-2 2-2.8 1.2 1.7 2 3.2 2 4.8a4 4 0 0 1-1 2.6'],
    clap: ['M9 13V6a1.4 1.4 0 0 1 2.8 0v5-7a1.4 1.4 0 0 1 2.8 0v7-5a1.4 1.4 0 0 1 2.8 0v5-2a1.4 1.4 0 0 1 2.8 0v6a6 6 0 0 1-6 6h-1.7a5.8 5.8 0 0 1-4.8-2.5L4 13a1.5 1.5 0 0 1 2.3-1.9L9 14', 'm3 5 .8 2m.7-4 1 1.5'],
    laugh: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z', 'M7 13h10a5 5 0 0 1-10 0Z', 'M8 9h.01M16 9h.01'],
    think: ['M5.5 19a9 9 0 1 1 14.8-3.4', 'M7 9h3m4 0h3m-7 4h3', 'M8 20c0-1 .9-1.8 1.9-1.8H17l-2-2a1.4 1.4 0 0 1 2-2l3.5 3.5V22H8Z'],
    choose: ['M19 11a8 8 0 1 0-8 8', 'M7.5 12.5c1.3 2.3 4.3 2.7 6.3 1', 'M8 8h.01M14 8h.01', 'M18 14v8M14 18h8']
  };
  const copy = {
    en: { views: 'Views', visits: 'Visits', reactions: 'Reactions', comments: 'Comments', choose: 'Choose a reaction',
      cached: 'Last saved value. Updating in the background.', unknown: 'Waiting for the first update.' },
    ru: { views: 'Просмотры', visits: 'Визиты', reactions: 'Реакции', comments: 'Комментарии', choose: 'Выбрать реакцию',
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
  function reactionCounts(value) {
    const counts = {};
    let other = 0;
    for (const [id] of reactions.slice(1)) {
      const number = value.reactions?.[id] ?? 0;
      if (!Number.isSafeInteger(number) || number < 0) return null;
      counts[id] = number;
      other += number;
    }
    if (!Number.isSafeInteger(other) || other > value.likes) return null;
    counts.heart = value.likes - other;
    return counts;
  }
  function validStats(value) {
    return value && [value.views, value.likes].every((number) => Number.isSafeInteger(number) && number >= 0)
      && reactionCounts(value);
  }
  const snapshot = window.LOTARGO_ENGAGEMENT_SNAPSHOT;
  if (config?.enabled && (mode === 'live' || (local && !mode))
    && snapshot?.version === 1 && snapshot.projectId === config.firebaseConfig.projectId
    && Number.isFinite(Date.parse(snapshot.capturedAt)) && snapshot.counts && typeof snapshot.counts === 'object') {
    for (const [scope, value] of Object.entries(snapshot.counts)) {
      if (!(scope === '_site' || /^[a-z0-9][a-z0-9-]{0,79}$/.test(scope)) || !validStats(value)) continue;
      cached.set(scope, value);
      savedTimes.set(scope, Date.parse(snapshot.capturedAt));
    }
  }
  if (enabled) {
    try {
      const current = localStorage.getItem('lotargo-stats-v2:' + mode + ':' + config.firebaseConfig.projectId);
      const saved = JSON.parse(current || localStorage.getItem('lotargo-stats-v1:' + mode + ':' + config.firebaseConfig.projectId));
      if (saved?.version === (current ? 2 : 1) && Array.isArray(saved.entries)) {
        for (const entry of saved.entries) {
          if (!Array.isArray(entry) || entry.length !== 2) continue;
          const [scope, value] = entry;
          if (!(scope === '_site' || /^[a-z0-9][a-z0-9-]{0,79}$/.test(scope)) || !validStats(value)) continue;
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
      const stats = cached.get(scope);
      const number = field.startsWith('reaction-') ? reactionCounts(stats)[field.slice(9)] : stats[field];
      value.textContent = new Intl.NumberFormat(lang).format(number);
      value.dataset.state = 'cached';
      value.title = copy[lang].cached;
    } else {
      value.textContent = '−';
      value.dataset.state = 'loading';
      value.title = copy[lang].unknown;
    }
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20'); svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.6'); svg.setAttribute('aria-hidden', 'true');
    for (const d of iconPaths[name]) {
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', d); svg.appendChild(path);
    }
    return svg;
  }
  function reactionIcon(id) {
    return icon(id === 'heart' ? 'likes' : id);
  }
  function createCounter(scope, field, label) {
    const counter = document.createElement('span');
    counter.className = 'engagement-counter';
    counter.dataset.engagementScope = scope;
    counter.dataset.engagementField = field;
    if (field === 'views' || field === 'likes') counter.appendChild(icon(field));
    if (label) {
      const title = document.createElement('span');
      title.className = 'engagement-sr-only';
      title.dataset.engagementLabel = label;
      counter.appendChild(title);
    }
    const value = document.createElement('span');
    value.className = 'engagement-value';
    counter.appendChild(value);
    hydrate(counter);
    return counter;
  }
  function paintReactions(row, stats, selected = null) {
    const counts = reactionCounts(stats);
    if (!counts) return;
    row.querySelectorAll('[data-reaction-id]').forEach((button) => {
      const id = button.dataset.reactionId;
      button.hidden = counts[id] === 0 && selected !== id && !(id === 'heart' && stats.likes === 0);
    });
  }
  function discussionLink(href) {
    const link = document.createElement('a');
    link.dataset.engagementCopy = 'comments';
    link.textContent = copy[language()].comments;
    link.href = href;
    return link;
  }
  function createCardSummary(scope, href) {
    if (!enabled && !cached.has(scope)) return null;
    const row = document.createElement('div');
    row.className = 'engagement-summary engagement-summary--card';
    row.dataset.realtimeScope = scope;
    const total = document.createElement('a');
    total.href = new URL(href, location.href).pathname + '#feedback';
    total.appendChild(createCounter(scope, 'likes', 'reactions'));
    row.append(total, createCounter(scope, 'views', 'views'), discussionLink(new URL(href, location.href).pathname + '#comments'));
    return row;
  }
  function createArticleSummary(scope) {
    const row = document.createElement('div');
    row.id = 'feedback';
    row.className = 'engagement-summary engagement-summary--article';
    row.dataset.engagementShell = '';
    row.dataset.realtimeScope = scope;
    const group = document.createElement('div');
    group.className = 'engagement-reactions';
    group.setAttribute('role', 'group'); group.dataset.engagementAria = 'reactions';
    const chips = document.createElement('div'); chips.className = 'engagement-reaction-chips';
    for (const [id, en, ru] of reactions) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'engagement-reaction';
      button.dataset.reactionId = id; button.disabled = true; button.hidden = id !== 'heart';
      button.setAttribute('aria-pressed', 'false'); button.setAttribute('aria-label', language() === 'ru' ? ru : en);
      button.append(reactionIcon(id), createCounter(scope, 'reaction-' + id)); chips.appendChild(button);
    }
    const picker = document.createElement('div'); picker.className = 'engagement-picker';
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'engagement-picker-toggle'; toggle.disabled = true;
    toggle.dataset.engagementAria = 'choose';
    toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', 'reaction-picker');
    toggle.appendChild(icon('choose'));
    const panel = document.createElement('div');
    panel.id = 'reaction-picker'; panel.className = 'engagement-picker-panel'; panel.hidden = true;
    panel.setAttribute('role', 'group'); panel.dataset.engagementAria = 'choose';
    picker.append(toggle, panel); group.append(chips, picker);
    row.append(group, createCounter(scope, 'views', 'views'), discussionLink('#comments'));
    paintReactions(row, cached.get(scope) || { views: 0, likes: 0 });
    return row;
  }
  function localize() {
    document.querySelectorAll('[data-engagement-scope]').forEach(hydrate);
    document.querySelectorAll('[data-engagement-copy]').forEach((node) => {
      node.textContent = copy[language()][node.dataset.engagementCopy];
    });
    document.querySelectorAll('[data-engagement-aria]').forEach((node) => {
      node.setAttribute('aria-label', copy[language()][node.dataset.engagementAria]);
    });
    document.querySelectorAll('[data-reaction-id]').forEach((node) => {
      if (node.closest('[data-reaction-interactive]')) return;
      const reaction = reactions.find(([id]) => id === node.dataset.reactionId);
      if (reaction) node.setAttribute('aria-label', reaction[language() === 'ru' ? 2 : 1]);
    });
  }
  document.querySelectorAll('[data-engagement-shell]').forEach((node) => { node.hidden = !enabled; });
  document.querySelectorAll('[data-reaction-id] > .engagement-emoji').forEach((emoji) => {
    emoji.replaceWith(reactionIcon(emoji.parentElement.dataset.reactionId));
  });
  document.querySelectorAll('.engagement-summary[data-realtime-scope]').forEach((row) => {
    const stats = cached.get(row.dataset.realtimeScope); if (stats) paintReactions(row, stats);
  });
  localize();
  new MutationObserver(localize).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.LOTARGO_ENGAGEMENT_SHELL = Object.freeze({ createCardSummary, createArticleSummary, paintReactions, reactionIcon });
})();
