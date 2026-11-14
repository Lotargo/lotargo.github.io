import { createEngagementStore } from './store.js?v=20261114-4';

const SDK_ROOT = 'https://www.gstatic.com/firebasejs/13.3.0/';
let clientPromise;
let appCheckInitialized = false;

export function getFirebaseMode(config, location) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (local) {
    const mode = new URLSearchParams(location.search).get('firebase');
    return ['emulator', 'live'].includes(mode) ? mode : null;
  }
  return config.allowedHosts.includes(location.hostname) ? 'live' : null;
}

export function connectFirebase(config, mode) {
  if (!clientPromise) clientPromise = initialize(config, mode).catch((error) => {
    clientPromise = null;
    throw error;
  });
  return clientPromise;
}

async function initialize(config, mode) {
  const [appSdk, authSdk, firestoreSdk] = await Promise.all([
    import(SDK_ROOT + 'firebase-app.js'),
    import(SDK_ROOT + 'firebase-auth.js'),
    import(SDK_ROOT + 'firebase-firestore.js')
  ]);
  const existing = appSdk.getApps().find((app) => app.name === 'lotargo-engagement');
  const app = existing || appSdk.initializeApp(mode === 'emulator'
    ? { ...config.firebaseConfig, projectId: 'demo-lotargo-blog' }
    : config.firebaseConfig, 'lotargo-engagement');
  if (!appCheckInitialized && mode === 'live' && config.appCheckSiteKey) {
    const appCheckSdk = await import(SDK_ROOT + 'firebase-app-check.js');
    const Provider = config.appCheckProvider === 'recaptcha-enterprise'
      ? appCheckSdk.ReCaptchaEnterpriseProvider : appCheckSdk.ReCaptchaV3Provider;
    appCheckSdk.initializeAppCheck(app, {
      provider: new Provider(config.appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    });
    appCheckInitialized = true;
  }

  const auth = authSdk.getAuth(app);
  const db = firestoreSdk.getFirestore(app);
  if (!existing && mode === 'emulator') {
    authSdk.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    firestoreSdk.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }

  await auth.authStateReady();
  if (!auth.currentUser) await authSdk.signInAnonymously(auth);
  return createEngagementStore({ db, sdk: firestoreSdk, uid: auth.currentUser.uid });
}
