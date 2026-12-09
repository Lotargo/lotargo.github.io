import { COMMENT_MAX_LENGTH, validSlug } from './store.js?v=20261210-1';
import { connectFirebase, getFirebaseMode } from './client.js?v=20261114-5';
import { createStatsCache } from './cache.js?v=20261114-6';
import { createLiveStatsController } from './realtime.js?v=20261114-5';
import { REACTIONS, reactionCounts } from './reactions.js?v=20261114-5';

const config = window.LOTARGO_FIREBASE;
const mode = config?.enabled ? getFirebaseMode(config, window.location) : null;
if (mode) start();

function start() {
  const existingCss = document.querySelector('link[href*="/css/engagement.css"]');
  const css = existingCss || document.createElement('link');
  if (!existingCss) {
    css.rel = 'stylesheet';
    css.href = new URL('../../css/engagement.css?v=20261210-2', import.meta.url).href;
    document.head.appendChild(css);
  }
  const stylesReady = css.sheet ? Promise.resolve() : new Promise((resolve) => {
    css.addEventListener('load', resolve, { once: true });
    css.addEventListener('error', resolve, { once: true });
  });

  const copy = {
    en: {
      views: 'Views', visits: 'Visits', reactions: 'Reactions', choose: 'Choose a reaction',
      react: 'React:', removeReaction: 'Remove reaction:',
      comments: 'Comments', name: 'Name', text: 'Comment', send: 'Send comment',
      loading: 'Loading…', empty: 'No comments yet. You can be the first.',
      more: 'Load more', retry: 'Try again', sent: 'Your comment was sent for moderation.',
      error: 'Comments are unavailable right now. Please try again later.',
      countError: 'Statistics are temporarily unavailable.',
      cached: 'Last saved value. Updating in the background.',
      cachedError: 'Last saved value. The update is temporarily unavailable.',
      invalidName: 'Enter a name, up to 60 characters.',
      invalidText: 'Enter a comment.',
      commentTooLong: 'The comment exceeds 2,000 characters.',
      cooldown: 'Please wait a minute before sending another comment.',
      visitHint: 'Repeat visits from this browser count at most once every 30 minutes.',
      viewHint: 'Repeat openings in this browser count at most once every 30 minutes.'
    },
    ru: {
      views: 'Просмотры', visits: 'Визиты', reactions: 'Реакции', choose: 'Выбрать реакцию',
      react: 'Поставить реакцию:', removeReaction: 'Убрать реакцию:',
      comments: 'Комментарии', name: 'Имя', text: 'Комментарий', send: 'Отправить комментарий',
      loading: 'Загрузка…', empty: 'Комментариев пока нет. Можно стать первым.',
      more: 'Загрузить ещё', retry: 'Повторить', sent: 'Комментарий отправлен на проверку.',
      error: 'Комментарии сейчас недоступны. Попробуй отправить позже.',
      countError: 'Статистика временно недоступна.',
      cached: 'Последнее сохранённое значение. Обновляется в фоне.',
      cachedError: 'Последнее сохранённое значение. Обновление временно недоступно.',
      invalidName: 'Укажи имя, до 60 символов.',
      invalidText: 'Введите комментарий.',
      commentTooLong: 'Комментарий превышает 2000 символов.',
      cooldown: 'Подожди минуту перед следующим комментарием.',
      visitHint: 'Повторные визиты из этого браузера учитываются не чаще раза в 30 минут.',
      viewHint: 'Повторные открытия в этом браузере учитываются не чаще раза в 30 минут.'
    }
  };
  let language = document.documentElement.lang === 'ru' ? 'ru' : 'en';
  let numberFormatter = new Intl.NumberFormat(language);
  let store;
  let readyPromise;
  let refreshFailed = false;
  let cacheWriteScheduled = false;
  let storage;
  try { storage = window.localStorage; } catch {}
  const cache = createStatsCache({ storage, projectId: config.firebaseConfig.projectId, mode,
    publishedSnapshot: window.LOTARGO_ENGAGEMENT_SNAPSHOT });
  const localized = [];
  const counters = [];
  const counts = cache.snapshot();
  const freshScopes = new Set();
  const controls = [];
  const article = document.querySelector('.post-article');
  const pathSlug = window.location.pathname.split('/').pop().replace(/\.html$/, '');
  const slug = article?.dataset.articleSlug || pathSlug;
  const articleSlug = article && validSlug(slug) ? slug : null;

  function element(tag, className = '', text = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function translate(node, key, attribute) {
    localized.push({ node, key, attribute });
    if (attribute) node.setAttribute(attribute, copy[language][key]);
    else node.textContent = copy[language][key];
    return node;
  }

  function translated(tag, key, className = '') {
    return translate(element(tag, className), key);
  }

  function counter(scope, field, label, hint) {
    const existing = document.querySelector(`[data-engagement-scope="${scope}"][data-engagement-field="${field}"]`);
    const node = existing || element('span', 'engagement-counter');
    const title = label ? existing?.querySelector('[data-engagement-label]') || element('span', 'engagement-sr-only') : null;
    if (title) translate(title, label);
    const value = existing?.querySelector('.engagement-value') || element('span', 'engagement-value');
    if (!existing) {
      node.dataset.engagementScope = scope;
      node.dataset.engagementField = field;
      if (title) node.appendChild(title);
      node.appendChild(value);
    }
    if (hint) translate(node, hint, 'title');
    const item = { scope, field, value };
    counters.push(item);
    paintCounter(item);
    return node;
  }

  function paintCounter({ scope, field, value }) {
    if (counts.has(scope)) {
      const fresh = freshScopes.has(scope);
      const stats = counts.get(scope);
      const number = field.startsWith('reaction-') ? reactionCounts(stats)[field.slice(9)] : stats[field];
      value.textContent = numberFormatter.format(number);
      value.dataset.state = fresh ? 'fresh' : 'cached';
      value.title = fresh ? '' : copy[language][refreshFailed ? 'cachedError' : 'cached'];
      value.removeAttribute('aria-busy');
    } else if (refreshFailed) {
      value.textContent = '−';
      value.dataset.state = 'unavailable';
      value.title = copy[language].countError;
      value.removeAttribute('aria-busy');
    } else {
      value.dataset.state = 'loading';
      value.setAttribute('aria-busy', 'true');
      value.textContent = '−';
      value.title = copy[language].loading;
    }
  }

  function paintCounts() {
    counters.forEach(paintCounter);
    paintReactions();
  }

  function updateStats(scope, value) {
    counts.set(scope, value);
    freshScopes.add(scope);
    cache.set(scope, value);
    if (!cacheWriteScheduled) {
      cacheWriteScheduled = true;
      queueMicrotask(() => {
        cacheWriteScheduled = false;
        cache.persist();
      });
    }
    paintCounts();
  }

  const footer = document.querySelector('.site-footer');
  if (footer) footer.appendChild(counter('_site', 'views', 'visits', 'visitHint'));

  const scopes = ['_site'];
  document.querySelectorAll('.post-card').forEach((card) => {
    const link = card.querySelector('h3 a');
    const id = card.dataset.articleSlug || link?.getAttribute('href')?.split('/').pop()?.replace(/\.html(?:\?.*)?$/, '');
    if (!link || !validSlug(id)) return;
    scopes.push(id);
    const row = card.querySelector('.engagement-summary') || window.LOTARGO_ENGAGEMENT_SHELL.createCardSummary(id, link.href);
    row.dataset.realtimeScope = id;
    const footer = card.querySelector('.post-card-footer') || card;
    if (row.parentElement !== footer) footer.appendChild(row);
    counter(id, 'views', 'views');
    counter(id, 'likes', 'reactions');
    const discussion = row.querySelector('[data-engagement-copy="comments"]');
    translate(discussion, 'comments');
    discussion.href = new URL(link.href).pathname + '#comments';
  });

  let selectedReaction = null;
  let reactionBusy = false;
  let interactionsReady = false;
  let reactionRow;
  let pickerToggle;
  let pickerPanel;
  const reactionButtons = [];
  let feedback;
  if (articleSlug) {
    scopes.push(articleSlug);
    const row = article.querySelector('#feedback') || window.LOTARGO_ENGAGEMENT_SHELL.createArticleSummary(articleSlug);
    reactionRow = row;
    row.dataset.reactionInteractive = '';
    row.id = 'feedback';
    row.dataset.realtimeScope = articleSlug;
    counter(articleSlug, 'views', 'views', 'viewHint');
    translate(row.querySelector('.engagement-reactions'), 'reactions', 'aria-label');
    pickerToggle = row.querySelector('.engagement-picker-toggle');
    pickerPanel = row.querySelector('.engagement-picker-panel');
    translate(pickerToggle, 'choose', 'aria-label');
    translate(pickerToggle, 'choose', 'title');
    translate(pickerPanel, 'choose', 'aria-label');
    controls.push(pickerToggle);
    for (const reaction of REACTIONS) {
      const button = row.querySelector(`[data-reaction-id="${reaction.id}"]`);
      counter(articleSlug, 'reaction-' + reaction.id);
      const choice = element('button', 'engagement-reaction-choice');
      choice.type = 'button'; choice.disabled = true; choice.dataset.reactionChoice = reaction.id;
      choice.appendChild(window.LOTARGO_ENGAGEMENT_SHELL.reactionIcon(reaction.id));
      pickerPanel.appendChild(choice);
      for (const control of [button, choice]) {
        controls.push(control); reactionButtons.push({ control, reaction });
        control.addEventListener('click', () => chooseReaction(reaction.id, control));
      }
    }
    const discussion = row.querySelector('[data-engagement-copy="comments"]');
    translate(discussion, 'comments');
    discussion.href = '#comments';
    const pagination = article.querySelector('.post-pagination');
    if (pagination) pagination.before(row);
    else article.appendChild(row);
    feedback = element('p', 'engagement-status engagement-status--inline');
    feedback.setAttribute('role', 'status');
    row.after(feedback);
    pickerToggle.addEventListener('click', () => {
      const open = pickerPanel.hidden;
      pickerPanel.hidden = !open; pickerToggle.setAttribute('aria-expanded', String(open));
      if (open) (pickerPanel.querySelector('[aria-pressed="true"]') || pickerPanel.querySelector('button'))?.focus();
    });
    const picker = pickerToggle.parentElement;
    picker.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !pickerPanel.hidden) {
        event.preventDefault(); closePicker(true);
      }
      if (pickerPanel.hidden || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const options = [...pickerPanel.querySelectorAll('button')];
      const index = options.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
      event.preventDefault(); options[next].focus();
    });
    picker.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !picker.contains(event.relatedTarget)) closePicker();
    });
    document.addEventListener('pointerdown', (event) => {
      if (!picker.contains(event.target)) closePicker();
    });
  }

  function closePicker(restoreFocus = false) {
    if (!pickerPanel) return;
    pickerPanel.hidden = true; pickerToggle.setAttribute('aria-expanded', 'false');
    if (restoreFocus) pickerToggle.focus();
  }

  async function chooseReaction(id, control) {
    if (!interactionsReady || reactionBusy) return;
    const focused = document.activeElement === control;
    const fromPicker = pickerPanel.contains(control);
    if (fromPicker) closePicker(true);
    reactionBusy = true; paintReactions();
    try {
      const result = await store.setReaction(articleSlug, selectedReaction === id ? null : id);
      selectedReaction = result.reaction;
      updateStats(articleSlug, result);
      feedback.textContent = '';
    } catch {
      feedback.textContent = copy[language].countError;
    } finally {
      reactionBusy = false; paintReactions();
      if (focused) (fromPicker || control.hidden ? pickerToggle : control).focus();
    }
  }

  function paintReactions() {
    const stats = counts.get(articleSlug);
    if (reactionRow && stats) window.LOTARGO_ENGAGEMENT_SHELL.paintReactions(reactionRow, stats, selectedReaction);
    const values = reactionCounts(stats || { views: 0, likes: 0 });
    reactionButtons.forEach(({ control, reaction }) => {
      const selected = selectedReaction === reaction.id;
      const label = `${copy[language][selected ? 'removeReaction' : 'react']} ${reaction[language]} · ${numberFormatter.format(values[reaction.id])}`;
      control.setAttribute('aria-pressed', String(selected)); control.setAttribute('aria-label', label);
      control.title = label; control.disabled = !interactionsReady || reactionBusy;
    });
    if (pickerToggle) pickerToggle.disabled = !interactionsReady || reactionBusy;
  }

  const commentsUi = articleSlug ? buildComments() : null;
  const liveStats = createLiveStatsController({
    pinned: articleSlug ? [articleSlug] : [],
    subscribe: (...args) => store.watchStats(...args),
    onValue: updateStats,
    onError(scope) { freshScopes.delete(scope); refreshFailed = true; paintCounts(); }
  });
  const visibleScopes = new Set();
  let visibilityTimer;
  let stopOwnReaction;
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver((items) => {
      items.forEach(({ target, isIntersecting }) => {
        const scope = target.dataset.realtimeScope;
        if (isIntersecting) visibleScopes.add(scope);
        else visibleScopes.delete(scope);
      });
      clearTimeout(visibilityTimer);
      visibilityTimer = setTimeout(() => liveStats.setVisible([...visibleScopes]), 180);
    });
    document.querySelectorAll('[data-realtime-scope]').forEach((node) => observer.observe(node));
    const siteCounter = footer?.querySelector('[data-engagement-scope="_site"]');
    if (siteCounter) { siteCounter.dataset.realtimeScope = '_site'; observer.observe(siteCounter); }
  } else liveStats.setVisible(scopes.slice(0, 6));
  function syncLive() {
    const active = !document.hidden;
    liveStats.setEnabled(active);
    if (active && articleSlug && store && !stopOwnReaction) {
      stopOwnReaction = store.watchReaction(articleSlug, (value) => { selectedReaction = value; paintReactions(); }, () => { stopOwnReaction = null; });
    } else if (!active && stopOwnReaction) { stopOwnReaction(); stopOwnReaction = null; }
    commentsUi?.syncLive();
  }
  document.addEventListener('visibilitychange', syncLive);
  window.addEventListener('pagehide', () => {
    liveStats.setEnabled(false);
    if (stopOwnReaction) { stopOwnReaction(); stopOwnReaction = null; }
    commentsUi?.pauseLive();
  });
  window.addEventListener('pageshow', syncLive);
  new MutationObserver(() => {
    language = document.documentElement.lang === 'ru' ? 'ru' : 'en';
    numberFormatter = new Intl.NumberFormat(language);
    localized.forEach(({ node, key, attribute }) => {
      if (attribute) node.setAttribute(attribute, copy[language][key]);
      else node.textContent = copy[language][key];
    });
    paintCounts();
    paintReactions();
    commentsUi?.localize();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  async function ensureReady() {
    if (!readyPromise) readyPromise = (async () => {
      store = await connectFirebase(config, mode);
      syncLive();
      liveStats.setReady();
      updateStats('_site', await store.recordView('_site'));
      if (articleSlug) {
        updateStats(articleSlug, await store.recordView(articleSlug));
        selectedReaction = await store.getReaction(articleSlug);
      }
      interactionsReady = true;
      controls.forEach((control) => { control.disabled = false; });
      paintReactions();
      return store;
    })().catch((error) => {
      readyPromise = null;
      throw error;
    });
    return readyPromise;
  }

  ensureReady().catch(() => {
    refreshFailed = true;
    paintCounts();
    if (feedback) feedback.textContent = copy[language].countError;
    commentsUi?.failed();
  });

  function buildComments() {
    const section = element('section', 'engagement-comments');
    section.id = 'comments';
    section.setAttribute('aria-labelledby', 'comments-title');
    const heading = translated('h2', 'comments');
    heading.id = 'comments-title';
    const form = element('form', 'engagement-form');
    form.noValidate = true;
    const nameLabel = translated('label', 'name');
    nameLabel.htmlFor = 'comment-name';
    const name = element('input');
    name.id = 'comment-name';
    name.name = 'name';
    name.autocomplete = 'nickname';
    name.maxLength = 60;
    name.required = true;
    const textLabel = translated('label', 'text');
    textLabel.htmlFor = 'comment-text';
    const text = element('textarea');
    text.id = 'comment-text';
    text.name = 'comment';
    text.rows = 5;
    text.required = true;
    const status = element('p', 'engagement-status');
    status.id = 'comment-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    name.setAttribute('aria-describedby', 'comment-status');
    text.setAttribute('aria-describedby', 'comment-status');
    const send = translated('button', 'send', 'engagement-button');
    send.type = 'submit';
    send.disabled = true;
    send.setAttribute('aria-describedby', 'comment-status');
    controls.push(send);
    const nameField = element('div', 'engagement-field');
    const textField = element('div', 'engagement-field');
    nameField.append(nameLabel, name);
    textField.append(textLabel, text);
    form.append(nameField, textField, send, status);
    const list = element('ol', 'engagement-comment-list');
    const listStatus = element('p', 'engagement-status');
    listStatus.setAttribute('role', 'status');
    const more = translated('button', 'more', 'engagement-button');
    more.type = 'button';
    more.hidden = true;
    section.append(heading, form, list, listStatus, more);
    const pagination = article.querySelector('.post-pagination');
    if (pagination) pagination.before(section);
    else article.appendChild(section);
    // The target is inserted after the browser's initial fragment lookup.
    if (window.location.hash === '#comments') {
      const pageReady = document.readyState === 'complete' ? Promise.resolve()
        : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
      Promise.all([stylesReady, pageReady]).then(() => {
        if (window.location.hash === '#comments') {
          section.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      });
    }
    let cursor = null;
    let loaded = false;
    let busy = false;
    let listMessage = '';
    let formMessage = '';
    const entries = [];
    let commentsVisible = false;
    let stopComments;
    let startingComments = false;
    let liveSignature = '';
    let revision = 0;

    function showFormMessage(message) {
      formMessage = message;
      const notice = message ? copy[language][message] : '';
      if (status.textContent !== notice) status.textContent = notice;
      status.classList.toggle('engagement-status--error',
        ['invalidName', 'invalidText', 'commentTooLong', 'cooldown', 'error'].includes(message));
    }

    function checkCommentLength() {
      if (text.value.length <= COMMENT_MAX_LENGTH) return true;
      text.setAttribute('aria-invalid', 'true');
      showFormMessage('commentTooLong');
      return false;
    }

    function pauseLive() {
      if (stopComments) { stopComments(); stopComments = null; }
    }

    function liveFailed() {
      stopComments = null;
      listMessage = 'error';
      listStatus.textContent = copy[language].error;
      list.removeAttribute('aria-busy');
      more.hidden = false;
      more.disabled = false;
      more.textContent = copy[language].retry;
    }

    async function syncComments() {
      if (!commentsVisible || document.hidden) { pauseLive(); return; }
      if (stopComments || startingComments) return;
      startingComments = true;
      if (!loaded) {
        listMessage = 'loading';
        listStatus.textContent = copy[language].loading;
        list.setAttribute('aria-busy', 'true');
      }
      try {
        const client = await ensureReady();
        if (!commentsVisible || document.hidden) return;
        stopComments = client.watchComments(articleSlug, (result) => {
          const signature = JSON.stringify(result.comments.map(({ id, name, text, createdAt }) =>
            [id, name, text, createdAt.toMillis()]));
          if (signature !== liveSignature) {
            liveSignature = signature;
            revision++;
            entries.splice(0, entries.length, ...result.comments);
            cursor = result.cursor;
            list.replaceChildren(...entries.map(renderEntry));
            more.hidden = !result.hasMore;
          }
          loaded = true;
          listMessage = entries.length ? '' : 'empty';
          listStatus.textContent = listMessage ? copy[language][listMessage] : '';
          list.removeAttribute('aria-busy');
          more.textContent = copy[language].more;
        }, liveFailed);
      } catch { liveFailed(); }
      finally { startingComments = false; }
    }

    try {
      name.value = localStorage.getItem('lotargo-comment-name') || '';
      text.value = sessionStorage.getItem('lotargo-comment-draft-' + articleSlug) || '';
    } catch {}
    checkCommentLength();
    text.addEventListener('input', () => {
      if (checkCommentLength()) {
        text.removeAttribute('aria-invalid');
        if (['invalidText', 'commentTooLong', 'sent'].includes(formMessage)) showFormMessage('');
      }
      try { sessionStorage.setItem('lotargo-comment-draft-' + articleSlug, text.value); } catch {}
    });
    name.addEventListener('input', () => {
      name.removeAttribute('aria-invalid');
      if (formMessage === 'invalidName') showFormMessage('');
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      name.removeAttribute('aria-invalid');
      text.removeAttribute('aria-invalid');
      if (!checkCommentLength()) {
        text.focus();
        return;
      }
      if (!name.value.trim() || name.value.trim().length > 60) {
        showFormMessage('invalidName');
        name.setAttribute('aria-invalid', 'true');
        name.focus();
        return;
      }
      if (!text.value.trim()) {
        showFormMessage('invalidText');
        text.setAttribute('aria-invalid', 'true');
        text.focus();
        return;
      }
      send.disabled = true;
      name.disabled = true;
      text.disabled = true;
      form.setAttribute('aria-busy', 'true');
      showFormMessage('loading');
      try {
        await (await ensureReady()).postComment(articleSlug, name.value, text.value);
        showFormMessage('sent');
        text.value = '';
        try {
          localStorage.setItem('lotargo-comment-name', name.value.trim());
          sessionStorage.removeItem('lotargo-comment-draft-' + articleSlug);
        } catch {}
      } catch (error) {
        showFormMessage(error.message === 'comment-cooldown' ? 'cooldown' : 'error');
      } finally {
        form.removeAttribute('aria-busy');
        send.disabled = false;
        name.disabled = false;
        text.disabled = false;
      }
    });

    function renderEntry(entry) {
      const item = element('li', 'engagement-comment');
      const meta = element('div', 'engagement-comment-meta');
      const author = element('strong', '', entry.name);
      const time = element('time');
      const date = entry.createdAt.toDate();
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date);
      meta.append(author, time);
      item.append(meta, element('p', 'engagement-comment-text', entry.text));
      return item;
    }

    async function load() {
      if (busy) return;
      busy = true;
      listMessage = 'loading';
      listStatus.textContent = copy[language][listMessage];
      list.setAttribute('aria-busy', 'true');
      more.disabled = true;
      const beforeLoad = revision;
      try {
        const result = await (await ensureReady()).getComments(articleSlug, cursor);
        if (revision !== beforeLoad) return;
        entries.push(...result.comments);
        list.replaceChildren(...entries.map(renderEntry));
        cursor = result.cursor;
        loaded = true;
        listMessage = entries.length ? '' : 'empty';
        more.hidden = !result.hasMore;
        more.textContent = copy[language].more;
      } catch {
        listMessage = 'error';
        more.hidden = false;
        more.textContent = copy[language].retry;
      } finally {
        listStatus.textContent = listMessage ? copy[language][listMessage] : '';
        list.removeAttribute('aria-busy');
        more.disabled = false;
        busy = false;
      }
    }

    more.addEventListener('click', () => {
      if (listMessage === 'error' || !loaded) { pauseLive(); syncComments(); }
      else load();
    });
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((items) => {
        commentsVisible = items.some((item) => item.isIntersecting);
        syncComments();
      });
      observer.observe(section);
    } else { commentsVisible = true; syncComments(); }

    return {
      syncLive: syncComments,
      pauseLive,
      localize() {
        showFormMessage(formMessage);
        listStatus.textContent = listMessage ? copy[language][listMessage] : '';
        list.replaceChildren(...entries.map(renderEntry));
        more.textContent = copy[language][listMessage === 'error' ? 'retry' : 'more'];
      },
      failed() {
        if (!formMessage) showFormMessage('error');
        more.hidden = false;
        more.textContent = copy[language].retry;
      }
    };
  }
}
