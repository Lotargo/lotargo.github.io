import { before, beforeEach, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createEngagementStore, normalizeComment } from '../../../assets/js/engagement/store.js';
import { getFirebaseMode } from '../../../assets/js/engagement/client.js';
import { REACTIONS, reactionCounts } from '../../../assets/js/engagement/reactions.js';

sdk.setLogLevel('silent');

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-lotargo-blog',
    firestore: { host: '127.0.0.1', port: 8080,
      rules: await readFile(new URL('../../../firebase/firestore.rules', import.meta.url), 'utf8') }
  });
});
beforeEach(() => env.clearFirestore());
after(() => env?.cleanup());

const dbFor = (uid) => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();
const storeFor = (uid) => createEngagementStore({ db: dbFor(uid), sdk, uid });
const stats = (db, slug = 'example-post') => sdk.doc(db, 'siteStats', slug);
const comment = (db, id) => sdk.doc(db, 'articleComments', 'example-post', 'entries', id);

function observe(subscribe) {
  const values = [];
  const waiting = new Set();
  const stop = subscribe((value) => {
    values.push(value);
    for (const waiter of waiting) {
      if (values.length > waiter.after && waiter.predicate(value)) {
        clearTimeout(waiter.timeout);
        waiting.delete(waiter);
        waiter.resolve(value);
      }
    }
  }, (error) => {
    for (const waiter of waiting) { clearTimeout(waiter.timeout); waiter.reject(error); }
    waiting.clear();
  });
  return { values, stop, next(predicate, after = 0) {
    const found = values.slice(after).find(predicate);
    if (found !== undefined) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const waiter = { predicate, after, resolve, reject };
      waiter.timeout = setTimeout(() => { waiting.delete(waiter); reject(new Error('live-update-timeout')); }, 5000);
      waiting.add(waiter);
    });
  } };
}

test('another visitor updates the live view and like totals without a refresh', async () => {
  const reader = storeFor('live-reader');
  const writer = storeFor('live-writer');
  const stream = observe((next, error) => reader.watchStats('example-post', next, error));
  try {
    await stream.next((value) => value.views === 0);
    await writer.recordView('example-post');
    await stream.next((value) => value.views === 1 && value.likes === 0);
    await writer.toggleLike('example-post');
    await stream.next((value) => value.likes === 1);
    const beforeUnlike = stream.values.length;
    await writer.toggleLike('example-post');
    await stream.next((value) => value.likes === 0, beforeUnlike);
  } finally { stream.stop(); }
});

test('a shared guest session receives its own like changes from another tab', async () => {
  const reader = storeFor('same-guest');
  const writer = storeFor('same-guest');
  const stream = observe((next, error) => reader.watchLike('example-post', next, error));
  try {
    await stream.next((value) => value === false);
    await writer.toggleLike('example-post');
    await stream.next((value) => value === true);
    const beforeUnlike = stream.values.length;
    await writer.toggleLike('example-post');
    await stream.next((value) => value === false, beforeUnlike);
  } finally { stream.stop(); }
});

test('live comments publish after approval and disappear after rejection', async () => {
  const stream = observe((next, error) => storeFor('public-reader').watchComments('example-post', next, error));
  try {
    await stream.next((value) => value.comments.length === 0);
    const id = await storeFor('comment-writer').postComment('example-post', 'Reader', 'Live moderation test');
    assert.equal(stream.values.some((value) => value.comments.some((item) => item.id === id)), false);
    await env.withSecurityRulesDisabled(async (context) => {
      await sdk.updateDoc(comment(context.firestore(), id), { status: 'approved' });
    });
    await stream.next((value) => value.comments.some((item) => item.id === id));
    const beforeRejection = stream.values.length;
    await env.withSecurityRulesDisabled(async (context) => {
      await sdk.updateDoc(comment(context.firestore(), id), { status: 'rejected' });
    });
    await stream.next((value) => value.comments.length === 0, beforeRejection);
  } finally { stream.stop(); }
});

test('an offline query cannot turn unknown totals into confirmed zeros', async () => {
  const db = dbFor('offline-reader');
  await sdk.disableNetwork(db);
  try {
    const store = createEngagementStore({ db, sdk, uid: 'offline-reader' });
    await assert.rejects(store.getStats(['example-post']), /stats-offline/);
  } finally {
    await sdk.enableNetwork(db);
  }
});

test('a visit persists, reloads are deduplicated, and independent visitors add up', async () => {
  const first = storeFor('reader-a');
  const second = storeFor('reader-b');
  assert.equal((await first.recordView('example-post')).views, 1);
  assert.equal((await first.recordView('example-post')).views, 1);
  await second.recordView('example-post');
  const publicData = await storeFor('reader-c').getStats(['example-post']);
  assert.deepEqual(publicData.get('example-post'), { views: 2, likes: 0 });
});

test('concurrent visitors do not lose increments', async () => {
  const results = await Promise.allSettled(['a', 'b', 'c'].map((uid) => storeFor(uid).recordView('example-post')));
  results.forEach((result) => assert.equal(result.status, 'fulfilled', result.reason?.message));
  assert.equal((await sdk.getDoc(stats(dbFor(null)))).data().views, 3);
});

test('a later visit is counted after the server-side thirty-minute window', async () => {
  const store = storeFor('reader-a');
  await store.recordView('example-post');
  await env.withSecurityRulesDisabled(async (context) => {
    await sdk.updateDoc(sdk.doc(stats(context.firestore()), 'visits', 'reader-a'), {
      at: sdk.Timestamp.fromMillis(Date.now() - 31 * 60 * 1000)
    });
  });
  assert.equal((await store.recordView('example-post')).views, 2);
});

test('simultaneous page openings with the same guest identity count one visit', async () => {
  const results = await Promise.allSettled([
    storeFor('reader-a').recordView('_site'), storeFor('reader-a').recordView('_site')
  ]);
  results.forEach((result) => assert.equal(result.status, 'fulfilled', result.reason?.message));
  assert.equal((await sdk.getDoc(stats(dbFor(null), '_site'))).data().views, 1);
});

test('likes can be set and removed without changing view totals', async () => {
  const store = storeFor('reader-a');
  await store.recordView('example-post');
  assert.equal(await store.getLike('example-post'), false);
  assert.deepEqual(await store.toggleLike('example-post'), { views: 1, likes: 1, liked: true });
  assert.equal(await store.getLike('example-post'), true);
  assert.deepEqual(await store.toggleLike('example-post'), { views: 1, likes: 0, liked: false });
});

test('a like can create an article counter before its first view', async () => {
  assert.deepEqual(await storeFor('reader-a').toggleLike('example-post'), { views: 0, likes: 1, liked: true });
});

test('concurrent likes from independent visitors add up without lost writes', async () => {
  const results = await Promise.allSettled(['a', 'b', 'c'].map((uid) => storeFor(uid).toggleLike('example-post')));
  results.forEach((result) => assert.equal(result.status, 'fulfilled', result.reason?.message));
  assert.equal((await sdk.getDoc(stats(dbFor(null)))).data().likes, 3);
});

test('legacy hearts are preserved when a reader changes to another emoji', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const parent = stats(context.firestore());
    await sdk.setDoc(parent, { views: 7, likes: 3, updatedAt: sdk.Timestamp.now() });
    await sdk.setDoc(sdk.doc(parent, 'likes', 'legacy-reader'), { at: sdk.Timestamp.now() });
  });
  const store = storeFor('legacy-reader');
  assert.equal(await store.getReaction('example-post'), 'heart');
  const changed = await store.setReaction('example-post', 'fire');
  assert.deepEqual(changed, { views: 7, likes: 3, reactions: { fire: 1 }, reaction: 'fire' });
  assert.equal(reactionCounts(changed).heart, 2);
  assert.deepEqual(await store.setReaction('example-post', null), { views: 7, likes: 2, reaction: null });
  assert.equal(reactionCounts((await store.getStats(['example-post'])).get('example-post')).heart, 2);
});

test('all six emoji can be added, switched and removed without double counting', async () => {
  for (const { id } of REACTIONS) await storeFor(id).setReaction('example-post', id);
  const store = storeFor('heart');
  const before = (await store.getStats(['example-post'])).get('example-post');
  assert.equal(before.likes, 6);
  assert.deepEqual(Object.values(reactionCounts(before)), [1, 1, 1, 1, 1, 1]);
  const changed = await store.setReaction('example-post', 'think');
  assert.equal(changed.likes, 6);
  assert.equal(reactionCounts(changed).heart, 0);
  assert.equal(reactionCounts(changed).think, 2);
  assert.equal((await store.setReaction('example-post', 'think')).likes, 6, 'same choice is idempotent');
  for (const { id } of REACTIONS) await storeFor(id).setReaction('example-post', null);
  assert.deepEqual((await store.getStats(['example-post'])).get('example-post'), { views: 0, likes: 0 });
});

test('parallel emoji from independent readers do not lose reaction increments', async () => {
  const results = await Promise.allSettled(REACTIONS.map(({ id }) => storeFor(id).setReaction('example-post', id)));
  results.forEach((result) => assert.equal(result.status, 'fulfilled', result.reason?.message));
  const value = (await storeFor('reader').getStats(['example-post'])).get('example-post');
  assert.equal(value.likes, 6);
  assert.deepEqual(Object.values(reactionCounts(value)), [1, 1, 1, 1, 1, 1]);
});

test('a shared guest session sees emoji switches from another tab in realtime', async () => {
  const reader = storeFor('same-emoji-reader');
  const writer = storeFor('same-emoji-reader');
  const stream = observe((next, error) => reader.watchReaction('example-post', next, error));
  try {
    await stream.next((value) => value === null);
    await writer.setReaction('example-post', 'fire');
    await stream.next((value) => value === 'fire');
    await writer.setReaction('example-post', 'clap');
    await stream.next((value) => value === 'clap');
    const beforeRemove = stream.values.length;
    await writer.setReaction('example-post', null);
    await stream.next((value) => value === null, beforeRemove);
  } finally { stream.stop(); }
});

test('fake reactions, unrelated counts, and edits to another reader are rejected', async () => {
  const db = dbFor('attacker');
  const parent = stats(db);
  const own = sdk.doc(parent, 'likes', 'attacker');
  for (const [reaction, reactions, likes] of [
    ['unknown', {}, 1], ['fire', { fire: 2 }, 1], ['fire', { clap: 1 }, 1],
    ['heart', { fire: 1 }, 1], ['fire', { fire: 1, private: 9 }, 1], ['fire', { fire: -1 }, 1]
  ]) {
    const batch = sdk.writeBatch(db);
    batch.set(parent, { views: 0, likes, reactions, updatedAt: sdk.serverTimestamp() });
    batch.set(own, { reaction, at: sdk.serverTimestamp() });
    await assertFails(batch.commit());
  }
  await storeFor('victim').setReaction('example-post', 'fire');
  await assertFails(sdk.getDoc(sdk.doc(parent, 'likes', 'victim')));
  await assertFails(sdk.updateDoc(sdk.doc(parent, 'likes', 'victim'), { reaction: 'clap', at: sdk.serverTimestamp() }));
  await assertFails(sdk.deleteDoc(sdk.doc(parent, 'likes', 'victim')));
  await assert.rejects(storeFor('attacker').setReaction('example-post', 'unknown'), /invalid-reaction/);
});

test('an emoji switch cannot increase totals or leave the previous emoji behind', async () => {
  const store = storeFor('reader-a');
  await store.setReaction('example-post', 'fire');
  const db = dbFor('reader-a');
  for (const [likes, reactions] of [[2, { fire: 0, clap: 1 }], [1, { fire: 1, clap: 0 }]]) {
    const batch = sdk.writeBatch(db);
    batch.set(stats(db), { views: 0, likes, reactions, updatedAt: sdk.serverTimestamp() });
    batch.set(sdk.doc(stats(db), 'likes', 'reader-a'), { reaction: 'clap', at: sdk.serverTimestamp() });
    await assertFails(batch.commit());
  }
  await store.recordView('example-post');
  const value = (await store.getStats(['example-post'])).get('example-post');
  assert.deepEqual(value, { views: 1, likes: 1, reactions: { fire: 1 } });
});

test('unauthenticated writes, arbitrary totals and counter deletion are rejected', async () => {
  const data = { views: 900, likes: 900, updatedAt: sdk.serverTimestamp() };
  await assertFails(sdk.setDoc(stats(dbFor(null)), data));
  await assertFails(sdk.setDoc(stats(dbFor('attacker')), data));
  await storeFor('reader-a').recordView('example-post');
  await assertFails(sdk.updateDoc(stats(dbFor('reader-a')), { views: 900, updatedAt: sdk.serverTimestamp() }));
  await assertFails(sdk.deleteDoc(stats(dbFor('reader-a'))));
});

test('bare visit/like records and another visitor identity cannot be forged', async () => {
  const db = dbFor('attacker');
  await assertFails(sdk.setDoc(sdk.doc(stats(db), 'visits', 'attacker'), { at: sdk.serverTimestamp() }));
  await assertFails(sdk.setDoc(sdk.doc(stats(db), 'likes', 'attacker'), { at: sdk.serverTimestamp() }));
  const batch = sdk.writeBatch(db);
  batch.set(stats(db), { views: 1, likes: 0, updatedAt: sdk.serverTimestamp() });
  batch.set(sdk.doc(stats(db), 'visits', 'victim'), { at: sdk.serverTimestamp() });
  await assertFails(batch.commit());
});

test('a forged second increment inside the visit window is rejected by rules', async () => {
  const db = dbFor('reader-a');
  await storeFor('reader-a').recordView('example-post');
  const batch = sdk.writeBatch(db);
  batch.set(stats(db), { views: 2, likes: 0, updatedAt: sdk.serverTimestamp() });
  batch.set(sdk.doc(stats(db), 'visits', 'reader-a'), { at: sdk.serverTimestamp() });
  await assertFails(batch.commit());
});

test('visitor identifiers are private and public list requests are bounded', async () => {
  await storeFor('reader-a').recordView('example-post');
  await assertFails(sdk.getDoc(sdk.doc(stats(dbFor('reader-b')), 'visits', 'reader-a')));
  await assertFails(sdk.getDocs(sdk.collection(stats(dbFor('reader-a')), 'visits')));
  await assertFails(sdk.getDocs(sdk.collection(dbFor(null), 'siteStats')));
  await assertSucceeds(sdk.getDocs(sdk.query(sdk.collection(dbFor(null), 'siteStats'), sdk.limit(30))));
});

test('site visits use a separate counter and cannot receive likes', async () => {
  await storeFor('reader-a').recordView('_site');
  assert.equal((await sdk.getDoc(stats(dbFor(null), '_site'))).data().views, 1);
  await assert.rejects(storeFor('reader-a').toggleLike('_site'), /invalid-scope/);
  const db = dbFor('reader-a');
  const batch = sdk.writeBatch(db);
  batch.set(stats(db, '_site'), { views: 1, likes: 1, updatedAt: sdk.serverTimestamp() });
  batch.set(sdk.doc(stats(db, '_site'), 'likes', 'reader-a'), { at: sdk.serverTimestamp() });
  await assertFails(batch.commit());
});

test('guest comments remain private until the project owner approves them', async () => {
  const id = await storeFor('reader-a').postComment('example-post', ' Reader ', ' Hello world ');
  const own = await sdk.getDoc(comment(dbFor('reader-a'), id));
  assert.equal(own.data().status, 'pending');
  assert.equal(own.data().name, 'Reader');
  await assertFails(sdk.getDoc(comment(dbFor(null), id)));
  await assertFails(sdk.getDoc(comment(dbFor('reader-b'), id)));
  assert.equal((await storeFor('reader-b').getComments('example-post')).comments.length, 0);
  await env.withSecurityRulesDisabled(async (context) => {
    await sdk.updateDoc(comment(context.firestore(), id), { status: 'approved' });
  });
  assert.equal((await storeFor('reader-b').getComments('example-post')).comments[0].text, 'Hello world');
  await assertSucceeds(sdk.getDoc(comment(dbFor(null), id)));
});

test('a guest cannot self-approve, change authors, or bypass moderation', async () => {
  const db = dbFor('reader-a');
  const id = await storeFor('reader-a').postComment('example-post', 'Reader', 'Pending');
  await assertFails(sdk.updateDoc(comment(db, id), { status: 'approved' }));
  await assertFails(sdk.updateDoc(comment(db, id), { uid: 'reader-b' }));
  await assertFails(sdk.deleteDoc(comment(db, id)));
  await assertFails(sdk.setDoc(comment(db, '12345678901234567890'), {
    uid: 'reader-a', name: 'Reader', text: 'Bypass', createdAt: sdk.serverTimestamp(), status: 'approved'
  }));
});

test('comment cooldown is enforced by the database, including direct clients', async () => {
  const store = storeFor('reader-a');
  await store.postComment('example-post', 'Reader', 'First');
  await assert.rejects(store.postComment('example-post', 'Reader', 'Second'), /comment-cooldown/);
  const db = dbFor('reader-a');
  const entry = comment(db, '12345678901234567890');
  const batch = sdk.writeBatch(db);
  batch.set(entry, { uid: 'reader-a', name: 'Reader', text: 'Spam', status: 'pending', createdAt: sdk.serverTimestamp() });
  batch.set(sdk.doc(db, 'commentLimits', 'reader-a'), {
    at: sdk.serverTimestamp(), slug: 'example-post', commentId: entry.id
  });
  await assertFails(batch.commit());
  await assertFails(sdk.deleteDoc(sdk.doc(db, 'commentLimits', 'reader-a')));
});

test('comment size checks are applied in rules as well as the UI', async () => {
  const db = dbFor('reader-a');
  const entry = comment(db, '12345678901234567890');
  const batch = sdk.writeBatch(db);
  batch.set(entry, { uid: 'reader-a', name: 'Reader', text: 'x'.repeat(2001), status: 'pending', createdAt: sdk.serverTimestamp() });
  batch.set(sdk.doc(db, 'commentLimits', 'reader-a'), {
    at: sdk.serverTimestamp(), slug: 'example-post', commentId: entry.id
  });
  await assertFails(batch.commit());
  assert.throws(() => normalizeComment(' ', 'text'), /invalid-name/);
  assert.throws(() => normalizeComment('Name', ' '), /invalid-comment/);
});

test('local previews never contact the live project without an explicit option', () => {
  const config = { allowedHosts: ['lotargo.github.io'] };
  assert.equal(getFirebaseMode(config, { hostname: 'localhost', search: '' }), null);
  assert.equal(getFirebaseMode(config, { hostname: '127.0.0.1', search: '?firebase=emulator' }), 'emulator');
  assert.equal(getFirebaseMode(config, { hostname: 'localhost', search: '?firebase=live' }), 'live');
  assert.equal(getFirebaseMode(config, { hostname: 'lotargo.github.io', search: '' }), 'live');
  assert.equal(getFirebaseMode(config, { hostname: 'example.org', search: '' }), null);
});
