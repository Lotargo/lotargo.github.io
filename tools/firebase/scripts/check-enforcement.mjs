// Check that public Firestore reads still require app attestation.
// Does not sign in, write documents, or create guest accounts.
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, getDocFromServer, doc, setLogLevel } from 'firebase/firestore';

setLogLevel('silent');
const context = { window: {} };
runInNewContext(await readFile(new URL('../../../assets/js/firebase-config.js', import.meta.url), 'utf8'), context);
const app = initializeApp(context.window.LOTARGO_FIREBASE.firebaseConfig, 'attestation-enforcement-check');
try {
  try {
    await getDocFromServer(doc(getFirestore(app), 'siteStats', '_site'));
    console.log(JSON.stringify({ unattestedReadBlocked: false, propagationPending: true }));
    process.exitCode = 2;
  } catch (error) {
    if (error.code !== 'permission-denied') throw error;
    console.log(JSON.stringify({ unattestedReadBlocked: true, writes: 0 }));
  }
} finally {
  await deleteApp(app);
}
