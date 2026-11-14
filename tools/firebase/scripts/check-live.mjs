// A guest sign-in and read-only Firestore check. Does not increment real counters.
// Run before App Check enforcement, which intentionally rejects non-attested SDKs.
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import * as sdk from 'firebase/firestore';
import { createEngagementStore } from '../../../assets/js/engagement/store.js';

const context = { window: {} };
runInNewContext(await readFile(new URL('../../../assets/js/firebase-config.js', import.meta.url), 'utf8'), context);
const app = initializeApp(context.window.LOTARGO_FIREBASE.firebaseConfig, 'live-connectivity-check');
try {
  const { user } = await signInAnonymously(getAuth(app));
  const store = createEngagementStore({ db: sdk.getFirestore(app), sdk, uid: user.uid });
  const statistics = await store.getStats(['_site', 'blog-launch']);
  const comments = await store.getComments('blog-launch');
  console.log(JSON.stringify({ anonymousSignIn: user.isAnonymous, statsReadable: true,
    existingCounters: statistics.size, approvedComments: comments.comments.length,
    counterWrites: 0, commentWrites: 0 }));
} finally {
  await deleteApp(app);
}
