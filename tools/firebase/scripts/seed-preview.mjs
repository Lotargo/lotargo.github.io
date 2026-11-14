// Disposable fixtures for the local emulator only. Never connects to production.
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp } from 'firebase/firestore';

const env = await initializeTestEnvironment({
  projectId: 'demo-lotargo-blog', firestore: { host: '127.0.0.1', port: 8080 }
});
await env.withSecurityRulesDisabled(async (context) => {
  const db = context.firestore();
  await setDoc(doc(db, 'siteStats', '_site'), { views: 42, likes: 0, updatedAt: Timestamp.now() });
  await setDoc(doc(db, 'siteStats', 'blog-launch'), { views: 12, likes: 3, updatedAt: Timestamp.now() });
  await setDoc(doc(db, 'articleComments', 'blog-launch', 'entries', 'local-preview-approved'), {
    uid: 'local-preview-reader', name: 'Читатель', status: 'approved', createdAt: Timestamp.now(),
    text: 'Удобно, что обсуждение доступно прямо под статьёй и без отдельного аккаунта.'
  });
  await setDoc(doc(db, 'articleComments', 'blog-launch', 'entries', 'local-preview-pending'), {
    uid: 'local-preview-reader', name: 'Проверка модерации', status: 'pending', createdAt: Timestamp.now(),
    text: 'PENDING_FIXTURE_MUST_NOT_BE_PUBLIC'
  });
});
await env.cleanup();
console.log('Local demo fixtures ready. Production was not contacted.');
