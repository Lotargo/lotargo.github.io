import { before, beforeEach, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import * as sdk from 'firebase/firestore';
import { createEngagementStore, normalizeComment } from '../../../assets/js/engagement/store.js';
import { getFirebaseMode } from '../../../assets/js/engagement/client.js';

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
