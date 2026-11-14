export const REACTIONS = Object.freeze([
  { id: 'heart', emoji: '❤️', en: 'Love', ru: 'Сердце' },
  { id: 'thumbsup', emoji: '👍', en: 'Like', ru: 'Нравится' },
  { id: 'fire', emoji: '🔥', en: 'Fire', ru: 'Огонь' },
  { id: 'clap', emoji: '👏', en: 'Applause', ru: 'Аплодисменты' },
  { id: 'laugh', emoji: '😂', en: 'Funny', ru: 'Смешно' },
  { id: 'think', emoji: '🤔', en: 'Thought-provoking', ru: 'Заставляет задуматься' }
]);

export const EXTRA_REACTIONS = REACTIONS.slice(1).map(({ id }) => id);
export const validReaction = (id) => REACTIONS.some((reaction) => reaction.id === id);
export const ownReaction = (snapshot) => snapshot.exists() ? snapshot.data().reaction || 'heart' : null;

// `likes` remains the total. Legacy likes are hearts; only other emoji need extra fields.
// Selecting fields explicitly keeps identity and private metadata out of public caches.
export function publicStats(value = {}) {
  const views = value.views ?? 0;
  const likes = value.likes ?? 0;
  const reactions = {};
  if (value.reactions !== undefined && (!value.reactions || typeof value.reactions !== 'object'
    || Array.isArray(value.reactions) || Object.keys(value.reactions).some((key) => !EXTRA_REACTIONS.includes(key)))) {
    throw new Error('invalid-public-stats');
  }
  if (![views, likes].every((number) => Number.isSafeInteger(number) && number >= 0)) {
    throw new Error('invalid-public-stats');
  }
  let other = 0;
  for (const id of EXTRA_REACTIONS) {
    const count = value.reactions?.[id] ?? 0;
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('invalid-public-stats');
    if (count) reactions[id] = count;
    other += count;
  }
  if (!Number.isSafeInteger(other) || other > likes) throw new Error('invalid-public-stats');
  return { views, likes, ...(other ? { reactions } : {}) };
}

export function reactionCounts(value) {
  const stats = publicStats(value);
  const counts = Object.fromEntries(REACTIONS.map(({ id }) => [id, stats.reactions?.[id] || 0]));
  counts.heart = stats.likes - EXTRA_REACTIONS.reduce((sum, id) => sum + counts[id], 0);
  return counts;
}
