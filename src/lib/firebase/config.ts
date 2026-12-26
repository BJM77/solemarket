
import { initializeApp, getApps, getApp, FirebaseOptions, FirebaseApp } from "firebase/app";
import { getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, Auth } from "firebase/auth";
import {
  getFirestore,
  Firestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "firebase/firestore";
import { getStorage, FirebaseStorage, connectStorageEmulator } from "firebase/storage";
import type { FirebasePerformance } from "firebase/performance";
import type { Messaging } from "firebase/messaging";
import { connectAuthEmulator } from "firebase/auth";
import { connectFirestoreEmulator } from "firebase/firestore";

const firebaseConfig: FirebaseOptions = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

// Initialize Firebase
let app: FirebaseApp;
let db: Firestore;

if (!getApps().length) {
  if (!firebaseConfig.apiKey) {
    if (typeof window === 'undefined') {
      // Build time or Server side without keys - safe to ignore or partial init?
      // But if we throw, build fails.
      // Let's log warning and proceed? But initializeApp will fail with empty config?
      console.warn("⚠️ Missing Firebase API Key during server/build. functionality may be limited.");
    } else {
      throw new Error("Missing Firebase API Key. Please set NEXT_PUBLIC_FIREBASE_API_KEY");
    }
  }
  app = initializeApp(firebaseConfig);

  if (typeof window !== 'undefined') {
    // Enable offline persistence on the client
    try {
      db = initializeFirestore(app, {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager()
        })
      });
    } catch (error) {
      console.error("Firestore persistence initialization error:", error);
      db = getFirestore(app);
    }
  } else {
    db = getFirestore(app);
  }
} else {
  app = getApp();
  db = getFirestore(app);
}

/**
 * The client SDK only auto-connects emulators in the browser. Server Components
 * (getProducts, listing-nav seed, etc.) use this same `db`, so e2e production
 * builds must connect here or RSC hangs talking to the fake "demo-benched" project.
 * NEXT_PUBLIC_E2E_EMULATORS is never set in apphosting.yaml.
 */
function connectServerE2eFirestore(firestore: Firestore) {
  if (typeof window !== 'undefined') return;
  const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true';
  const e2eEmulators = useEmulators && process.env.NEXT_PUBLIC_E2E_EMULATORS === 'true';
  if (!e2eEmulators) return;
  try {
    connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
  } catch {
    // Already connected in this process (hot reload / repeated import).
  }
}
connectServerE2eFirestore(db);

// Auth and Storage rely on browser APIs, so we initialize them conditionally
// to prevent errors during server-side rendering or build steps.
let auth: Auth;
let storage: FirebaseStorage;
let messaging: Messaging | undefined;
let perf: FirebasePerformance | undefined;

if (typeof window !== 'undefined') {
  try {
    // initializeAuth without a popup/redirect resolver: getAuth() eagerly loads
    // the ~95 KB firebaseapp.com auth iframe on every page. The resolver is
    // passed to signInWithPopup instead, so it only loads when signing in.
    try {
      auth = initializeAuth(app, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      });
    } catch {
      auth = getAuth(app);
    }
    storage = getStorage(app);

    // FCM and Performance Monitoring aren't needed for first paint: load their
    // SDKs in separate chunks once the browser is idle, instead of shipping them
    // in the JavaScript every page downloads up front.
    const loadDeferred = () => {
      import("firebase/messaging")
        .then(({ isSupported, getMessaging }) => isSupported().then((ok) => { if (ok) messaging = getMessaging(app); }))
        .catch(() => {});
      if (process.env.NODE_ENV === 'production') {
        import("firebase/performance").then(({ getPerformance }) => { perf = getPerformance(app); }).catch(() => {});
      }
      const recaptchaSiteKey = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
      if (recaptchaSiteKey) {
        import("firebase/app-check")
          .then(({ initializeAppCheck, ReCaptchaV3Provider }) => {
            initializeAppCheck(app, {
              provider: new ReCaptchaV3Provider(recaptchaSiteKey),
              isTokenAutoRefreshEnabled: true,
            });
          })
          .catch(() => {});
      }
    };
    if ('requestIdleCallback' in window) window.requestIdleCallback(loadDeferred, { timeout: 5000 });
    else setTimeout(loadDeferred, 3000);

    // CRITICAL: Ensure we're NEVER in emulator mode in production
    const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === 'true';
    const isProduction = process.env.NODE_ENV === 'production';

    // E2E only: a production build made for CI flow tests (never set in apphosting.yaml).
    const e2eEmulators = useEmulators && process.env.NEXT_PUBLIC_E2E_EMULATORS === 'true';

    if (e2eEmulators) {
      connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
      connectFirestoreEmulator(db, "127.0.0.1", 8080);
      connectStorageEmulator(storage, "127.0.0.1", 9199);
    } else if (isProduction && useEmulators) {
      console.error('❌ CRITICAL: Emulator mode is enabled in production! This should never happen.');
    } else if (isProduction) {
      console.log('✅ Firebase running in PRODUCTION mode (emulators disabled)');
    } else if (useEmulators) {
      console.log('🔧 Firebase running in DEVELOPMENT mode with emulators');
      connectAuthEmulator(auth, "http://localhost:9099");
      connectFirestoreEmulator(db, "localhost", 8080);
      connectStorageEmulator(storage, "localhost", 9199);
    } else {
      console.log('🔧 Firebase running in DEVELOPMENT mode (no emulators)');
    }
  } catch (e) {
    console.error("Firebase Auth/Storage could not be initialized on the client.", e);
  }
}

// @ts-ignore - auth and storage may be uninitialized on the server
export { app, auth, db, storage, messaging, perf };
