import { validSlug } from './store.js?v=20261114-2';
import { connectFirebase, getFirebaseMode } from './client.js?v=20261114-2';
import { createStatsCache } from './cache.js?v=20261114-2';

const config = window.LOTARGO_FIREBASE;
const mode = config?.enabled ? getFirebaseMode(config, window.location) : null;
if (mode) start();

function start() {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../../css/engagement.css?v=20261114-2', import.meta.url).href;
  const stylesReady = new Promise((resolve) => {
    css.addEventListener('load', resolve, { once: true });
    css.addEventListener('error', resolve, { once: true });
  });
  document.head.appendChild(css);

  const copy = {
    en: {
      views: 'Views', visits: 'Visits', likes: 'Likes', like: 'Like', unlike: 'Unlike',
      comments: 'Comments', name: 'Name', text: 'Comment', send: 'Send comment',
      hint: 'No account needed. Comments appear after moderation. Up to 2,000 characters.',
      loading: 'Loading…', empty: 'No comments yet. You can be the first.',
      more: 'Load more', retry: 'Try again', sent: 'Your comment was sent for moderation.',
      error: 'Comments are unavailable right now. Please try again later.',
      countError: 'Statistics are temporarily unavailable.',
      cached: 'Last saved value. Updating in the background.',
      cachedError: 'Last saved value. The update is temporarily unavailable.',
      invalidName: 'Enter a name, up to 60 characters.',
      invalidText: 'Enter a comment, up to 2,000 characters.',
      cooldown: 'Please wait a minute before sending another comment.',
      visitHint: 'Repeat visits from this browser count at most once every 30 minutes.',
      viewHint: 'Repeat openings in this browser count at most once every 30 minutes.'
    },
    ru: {
      views: 'Просмотры', visits: 'Визиты', likes: 'Лайки', like: 'Нравится', unlike: 'Убрать лайк',
      comments: 'Комментарии', name: 'Имя', text: 'Комментарий', send: 'Отправить комментарий',
      hint: 'Без регистрации. Комментарии появляются после проверки. До 2000 символов.',
      loading: 'Загрузка…', empty: 'Комментариев пока нет. Можно стать первым.',
      more: 'Загрузить ещё', retry: 'Повторить', sent: 'Комментарий отправлен на проверку.',
      error: 'Комментарии сейчас недоступны. Попробуй отправить позже.',
      countError: 'Статистика временно недоступна.',
      cached: 'Последнее сохранённое значение. Обновляется в фоне.',
      cachedError: 'Последнее сохранённое значение. Обновление временно недоступно.',
      invalidName: 'Укажи имя, до 60 символов.',
      invalidText: 'Напиши комментарий, до 2000 символов.',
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
  const cache = createStatsCache({ storage, projectId: config.firebaseConfig.projectId, mode });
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
    const node = element('span', 'engagement-counter');
    const title = translated('span', label);
    const value = element('span', 'engagement-value');
    node.append(title, document.createTextNode(' '), value);
    if (hint) translate(node, hint, 'title');
    const item = { scope, field, value };
    counters.push(item);
    paintCounter(item);
    return node;
  }

  function paintCounter({ scope, field, value }) {
    if (counts.has(scope)) {
      const fresh = freshScopes.has(scope);
      value.textContent = numberFormatter.format(counts.get(scope)[field]);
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
      value.replaceChildren(document.createTextNode('\u00a0'),
        element('span', 'engagement-loading-label', copy[language].loading));
    }
  }

  function paintCounts() {
    counters.forEach(paintCounter);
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
    if (!validSlug(id)) return;
    scopes.push(id);
    const row = element('div', 'engagement-summary');
    row.append(counter(id, 'views', 'views'), counter(id, 'likes', 'likes'));
    const discussion = translated('a', 'comments');
    discussion.href = new URL(link.href).pathname + '#comments';
    row.appendChild(discussion);
    card.querySelector('.post-link')?.before(row);
  });

  let likeButton;
  let liked = false;
  let feedback;
  if (articleSlug) {
    scopes.push(articleSlug);
    const row = element('div', 'engagement-summary engagement-summary--article');
    row.id = 'feedback';
    row.appendChild(counter(articleSlug, 'views', 'views', 'viewHint'));
    likeButton = element('button', 'engagement-like');
    likeButton.type = 'button';
    likeButton.disabled = true;
    likeButton.setAttribute('aria-pressed', 'false');
    translate(likeButton, 'like', 'aria-label');
    const heart = element('span', 'engagement-heart', '♡');
    heart.setAttribute('aria-hidden', 'true');
    likeButton.append(heart, counter(articleSlug, 'likes', 'likes'));
    row.appendChild(likeButton);
    const discussion = translated('a', 'comments');
    discussion.href = '#comments';
    row.appendChild(discussion);
    article.querySelector('.post-toolbar')?.after(row);
    feedback = element('p', 'engagement-status engagement-status--inline');
    feedback.setAttribute('role', 'status');
    row.after(feedback);
    controls.push(likeButton);
    likeButton.addEventListener('click', async () => {
      likeButton.disabled = true;
      try {
        const result = await store.toggleLike(articleSlug);
        liked = result.liked;
        updateStats(articleSlug, result);
        paintLike();
        feedback.textContent = '';
      } catch {
        feedback.textContent = copy[language].countError;
      } finally {
        likeButton.disabled = false;
      }
    });
  }

  function paintLike() {
    if (!likeButton) return;
    likeButton.setAttribute('aria-pressed', String(liked));
    likeButton.setAttribute('aria-label', copy[language][liked ? 'unlike' : 'like']);
    likeButton.querySelector('.engagement-heart').textContent = liked ? '♥' : '♡';
  }

  const commentsUi = articleSlug ? buildComments() : null;
  new MutationObserver(() => {
    language = document.documentElement.lang === 'ru' ? 'ru' : 'en';
    numberFormatter = new Intl.NumberFormat(language);
    localized.forEach(({ node, key, attribute }) => {
      if (attribute) node.setAttribute(attribute, copy[language][key]);
      else node.textContent = copy[language][key];
    });
    paintCounts();
    paintLike();
    commentsUi?.localize();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  async function ensureReady() {
    if (!readyPromise) readyPromise = (async () => {
      store = await connectFirebase(config, mode);
      const snapshots = await store.getStats(scopes);
      scopes.forEach((scope) => updateStats(scope, snapshots.get(scope) || { views: 0, likes: 0 }));
      updateStats('_site', await store.recordView('_site'));
      if (articleSlug) {
        updateStats(articleSlug, await store.recordView(articleSlug));
        liked = await store.getLike(articleSlug);
        paintLike();
      }
      controls.forEach((control) => { control.disabled = false; });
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
    const hint = translated('p', 'hint', 'engagement-hint');
    hint.id = 'comment-hint';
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
    text.maxLength = 2000;
    text.required = true;
    const status = element('p', 'engagement-status');
    status.id = 'comment-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    name.setAttribute('aria-describedby', 'comment-status');
    text.setAttribute('aria-describedby', 'comment-hint comment-status');
    const send = translated('button', 'send', 'engagement-button');
    send.type = 'submit';
    send.disabled = true;
    send.setAttribute('aria-describedby', 'comment-hint comment-status');
    controls.push(send);
    form.append(nameLabel, name, textLabel, text, send, status);
    const list = element('ol', 'engagement-comment-list');
    const listStatus = element('p', 'engagement-status');
    listStatus.setAttribute('role', 'status');
    const more = translated('button', 'more', 'engagement-button');
    more.type = 'button';
    more.hidden = true;
    section.append(heading, hint, form, list, listStatus, more);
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

    try {
      name.value = localStorage.getItem('lotargo-comment-name') || '';
      text.value = sessionStorage.getItem('lotargo-comment-draft-' + articleSlug) || '';
    } catch {}
    text.addEventListener('input', () => {
      text.removeAttribute('aria-invalid');
      if (['invalidText', 'sent'].includes(formMessage)) {
        formMessage = '';
        status.textContent = '';
      }
      try { sessionStorage.setItem('lotargo-comment-draft-' + articleSlug, text.value); } catch {}
    });
    name.addEventListener('input', () => {
      name.removeAttribute('aria-invalid');
      if (formMessage === 'invalidName') {
        formMessage = '';
        status.textContent = '';
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      name.removeAttribute('aria-invalid');
      text.removeAttribute('aria-invalid');
      if (!name.value.trim() || name.value.trim().length > 60) {
        formMessage = 'invalidName';
        status.textContent = copy[language][formMessage];
        name.setAttribute('aria-invalid', 'true');
        name.focus();
        return;
      }
      if (!text.value.trim() || text.value.trim().length > 2000) {
        formMessage = 'invalidText';
        status.textContent = copy[language][formMessage];
        text.setAttribute('aria-invalid', 'true');
        text.focus();
        return;
      }
      send.disabled = true;
      name.disabled = true;
      text.disabled = true;
      form.setAttribute('aria-busy', 'true');
      formMessage = 'loading';
      status.textContent = copy[language][formMessage];
      try {
        await (await ensureReady()).postComment(articleSlug, name.value, text.value);
        formMessage = 'sent';
        text.value = '';
        try {
          localStorage.setItem('lotargo-comment-name', name.value.trim());
          sessionStorage.removeItem('lotargo-comment-draft-' + articleSlug);
        } catch {}
      } catch (error) {
        formMessage = error.message === 'comment-cooldown' ? 'cooldown' : 'error';
      } finally {
        status.textContent = copy[language][formMessage];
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
      try {
        const result = await (await ensureReady()).getComments(articleSlug, cursor);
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

    more.addEventListener('click', load);
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((items) => {
        if (items.some((item) => item.isIntersecting)) {
          observer.disconnect();
          if (!loaded) load();
        }
      }, { rootMargin: '250px' });
      observer.observe(section);
    } else load();

    return {
      localize() {
        status.textContent = formMessage ? copy[language][formMessage] : '';
        listStatus.textContent = listMessage ? copy[language][listMessage] : '';
        list.replaceChildren(...entries.map(renderEntry));
        more.textContent = copy[language][listMessage === 'error' ? 'retry' : 'more'];
      },
      failed() {
        formMessage = 'error';
        status.textContent = copy[language][formMessage];
        more.hidden = false;
        more.textContent = copy[language].retry;
      }
    };
  }
}
