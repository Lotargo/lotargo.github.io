import { ownReaction, publicStats, validReaction } from './reactions.js?v=20261114-5';

export const VISIT_WINDOW_MS = 30 * 60 * 1000;
export const COMMENT_WINDOW_MS = 60 * 1000;
export const COMMENT_PAGE_SIZE = 10;
export const COMMENT_MAX_LENGTH = 2000;

export function validSlug(slug) {
  return typeof slug === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(slug);
}

export function normalizeComment(name, text) {
  const value = { name: String(name).trim(), text: String(text).trim() };
  if (!value.name || value.name.length > 60) throw new Error('invalid-name');
  if (!value.text || value.text.length > COMMENT_MAX_LENGTH) throw new Error('invalid-comment');
  return value;
}

function plainStats(snapshot) {
  return publicStats(snapshot.exists() ? snapshot.data() : {});
}

// SDK injection keeps the same transactions usable in the browser and rule tests.
export function createEngagementStore({ db, sdk, uid, now = Date.now }) {
  const { doc, collection, query, where, orderBy, limit, startAfter,
    documentId, getDoc, getDocs, runTransaction, serverTimestamp, increment, onSnapshot } = sdk;
  const statsRef = (scope) => {
    if (scope !== '_site' && !validSlug(scope)) throw new Error('invalid-scope');
    return doc(db, 'siteStats', scope);
  };

  return {
    watchStats(scope, onValue, onError) {
      return onSnapshot(statsRef(scope), { includeMetadataChanges: true }, (snapshot) => {
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) onValue(plainStats(snapshot));
      }, onError);
    },

    watchReaction(slug, onValue, onError) {
      if (!validSlug(slug)) throw new Error('invalid-scope');
      return onSnapshot(doc(statsRef(slug), 'likes', uid), { includeMetadataChanges: true }, (snapshot) => {
        if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) onValue(ownReaction(snapshot));
      }, onError);
    },

    watchComments(slug, onValue, onError) {
      if (!validSlug(slug)) throw new Error('invalid-scope');
      return onSnapshot(query(collection(db, 'articleComments', slug, 'entries'),
        where('status', '==', 'approved'), orderBy('createdAt', 'desc'), limit(COMMENT_PAGE_SIZE)),
      { includeMetadataChanges: true }, (snapshot) => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        onValue({ comments: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })),
          cursor: snapshot.docs.at(-1) || null, hasMore: snapshot.size === COMMENT_PAGE_SIZE });
      }, onError);
    },

    async getStats(scopes) {
      const result = new Map();
      const ids = [...new Set(scopes)];
      ids.forEach((id) => statsRef(id));
      for (let offset = 0; offset < ids.length; offset += 30) {
        const chunk = ids.slice(offset, offset + 30);
        const snapshots = await getDocs(query(collection(db, 'siteStats'),
          where(documentId(), 'in', chunk), limit(30)));
        // An offline empty query must not replace saved public totals with zeros.
        if (snapshots.metadata.fromCache) throw new Error('stats-offline');
        snapshots.forEach((snapshot) => result.set(snapshot.id, plainStats(snapshot)));
      }
      return result;
    },

    async recordView(scope) {
      const parent = statsRef(scope);
      const visit = doc(parent, 'visits', uid);
      try {
        await runTransaction(db, async (transaction) => {
          const previous = await transaction.get(visit);
          if (previous.exists() && now() - previous.data().at.toMillis() < VISIT_WINDOW_MS) return;
          // Transform the current server value without a shared-document read lock.
          transaction.set(parent, { views: increment(1), likes: increment(0), updatedAt: serverTimestamp() }, { merge: true });
          transaction.set(visit, { at: serverTimestamp() });
        });
      } catch (error) {
        // Two tabs sharing a guest session can record the same first visit.
        if (!['permission-denied', 'aborted'].includes(error.code)) throw error;
        const previous = await getDoc(visit);
        if (!previous.exists() || now() - previous.data().at.toMillis() >= VISIT_WINDOW_MS) throw error;
      }
      return plainStats(await getDoc(parent));
    },

    async getLike(slug) {
      return (await getDoc(doc(statsRef(slug), 'likes', uid))).exists();
    },

    watchLike(slug, onValue, onError) {
      return this.watchReaction(slug, (reaction) => onValue(reaction !== null), onError);
    },

    async getReaction(slug) {
      if (slug === '_site') throw new Error('invalid-scope');
      return ownReaction(await getDoc(doc(statsRef(slug), 'likes', uid)));
    },

    async setReaction(slug, reaction) {
      if (slug === '_site') throw new Error('invalid-scope');
      if (reaction !== null && !validReaction(reaction)) throw new Error('invalid-reaction');
      const parent = statsRef(slug);
      const ownLike = doc(parent, 'likes', uid);
      try {
        await runTransaction(db, async (transaction) => {
          const previous = await transaction.get(ownLike);
          const before = ownReaction(previous);
          if (before === reaction) return;
          const reactions = {};
          if (before && before !== 'heart') reactions[before] = increment(-1);
          if (reaction && reaction !== 'heart') reactions[reaction] = increment(1);
          transaction.set(parent, { views: increment(0),
            likes: increment(Number(reaction !== null) - Number(before !== null)),
            ...(Object.keys(reactions).length ? { reactions } : {}), updatedAt: serverTimestamp() }, { merge: true });
          if (reaction) transaction.set(ownLike, { at: serverTimestamp(), reaction });
          else transaction.delete(ownLike);
        });
      } catch (error) {
        if (!['permission-denied', 'aborted'].includes(error.code)) throw error;
        const current = ownReaction(await getDoc(ownLike));
        if (current !== reaction) throw error;
      }
      return { ...plainStats(await getDoc(parent)), reaction };
    },

    async toggleLike(slug) {
      const result = await this.setReaction(slug, await this.getReaction(slug) === 'heart' ? null : 'heart');
      const { reaction, ...stats } = result;
      return { ...stats, liked: reaction !== null };
    },

    async getComments(slug, cursor = null) {
      if (!validSlug(slug)) throw new Error('invalid-scope');
      const constraints = [where('status', '==', 'approved'), orderBy('createdAt', 'desc')];
      if (cursor) constraints.push(startAfter(cursor));
      constraints.push(limit(COMMENT_PAGE_SIZE));
      const snapshots = await getDocs(query(collection(db, 'articleComments', slug, 'entries'), ...constraints));
      return {
        comments: snapshots.docs.map((snapshot) => ({ id: snapshot.id, ...snapshot.data() })),
        cursor: snapshots.docs.at(-1) || null,
        hasMore: snapshots.size === COMMENT_PAGE_SIZE
      };
    },

    async postComment(slug, name, text) {
      if (!validSlug(slug)) throw new Error('invalid-scope');
      const value = normalizeComment(name, text);
      const entry = doc(collection(db, 'articleComments', slug, 'entries'));
      const throttle = doc(db, 'commentLimits', uid);
      await runTransaction(db, async (transaction) => {
        const previous = await transaction.get(throttle);
        if (previous.exists() && now() - previous.data().at.toMillis() < COMMENT_WINDOW_MS) {
          throw new Error('comment-cooldown');
        }
        transaction.set(entry, { ...value, uid, status: 'pending', createdAt: serverTimestamp() });
        transaction.set(throttle, { at: serverTimestamp(), slug, commentId: entry.id });
      });
      return entry.id;
    }
  };
}
