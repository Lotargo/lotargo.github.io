// Public web-app configuration. Access is controlled by Firestore rules.
// Firebase Hosting and paid Firebase services are not used.
window.LOTARGO_FIREBASE = Object.freeze({
  enabled: true,
  firebaseConfig: {
    apiKey: 'AIzaSyCPQu0505r2YR9YVCBDFl2ps59mac82eQM',
    authDomain: 'lotargo-blog.firebaseapp.com',
    projectId: 'lotargo-blog',
    storageBucket: 'lotargo-blog.firebasestorage.app',
    messagingSenderId: '836385969318',
    appId: '1:836385969318:web:6d5674b7ecc7d7e6f4d067'
  },
  appCheckSiteKey: '6LdhdR8uAAAAALHaEDBckstOzUUMIr_XfAfO03HF',
  appCheckProvider: 'recaptcha-enterprise',
  allowedHosts: ['lotargo.github.io']
});
