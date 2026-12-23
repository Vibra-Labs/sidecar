import { initializeApp } from 'firebase/app';
import type { FirebaseApp, FirebaseOptions } from 'firebase/app';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import type { Functions } from 'firebase/functions';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import type { FirebaseStorage } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import type { AppCheck } from 'firebase/app-check';
import {
  initializeAuth,
  getAuth,
  GoogleAuthProvider,
  EmailAuthProvider,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';
import type { Auth, Persistence } from 'firebase/auth';

declare global {
  interface Window {
    FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string;
  }
}

const firebaseConfig: FirebaseOptions = {
  // Firebase config with fallbacks for development
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY || 'demo-api-key',
  // Use the same domain as hosting to avoid cross-origin storage issues
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN || 'your-project-id.web.app',
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID || 'your-project-id',
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET || 'your-project-id.appspot.com',
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID || 'demo-sender-id',
  appId: process.env.REACT_APP_FIREBASE_APP_ID || 'demo-app-id'
};

// Initialize Firebase
const app: FirebaseApp = initializeApp(firebaseConfig);

// Initialize services
export const db: Firestore = getFirestore(app);
export const functions: Functions = getFunctions(app);
export const storage: FirebaseStorage = getStorage(app);

// Prefer multi-persistence for better mobile reliability (iOS/Safari)
let authInstance: Auth;
try {
  // Prefer storage that survives iOS Safari redirect quirks
  const ua: string = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
  const isIOSWebKit: boolean = /iP(hone|ad|od)/i.test(ua) && /WebKit/i.test(ua) && !/CriOS/i.test(ua);
  const persistenceOrder: Persistence[] = isIOSWebKit
    ? [browserLocalPersistence, browserSessionPersistence, indexedDBLocalPersistence]
    : [browserLocalPersistence, indexedDBLocalPersistence, browserSessionPersistence];

  authInstance = initializeAuth(app, {
    persistence: persistenceOrder,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
} catch (error) {
  // Fallback if auth already initialized or environment doesn’t support initializeAuth
  console.warn('initializeAuth failed, falling back to getAuth:', error);
  authInstance = getAuth(app);
}
export const auth: Auth = authInstance;

// Initialize Google Auth Provider
export const googleProvider: GoogleAuthProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Export EmailAuthProvider for account linking
export { EmailAuthProvider };

// Always use device language for auth prompts
try {
  auth.useDeviceLanguage && auth.useDeviceLanguage();
} catch (error) {
  console.warn('Failed to set auth device language:', error);
}

// Connect to emulators when explicitly requested
const USE_EMULATORS: boolean = String(process.env.REACT_APP_USE_EMULATORS).toLowerCase() === 'true';
const USE_FIRESTORE_EMULATOR: boolean = String(process.env.REACT_APP_USE_FIRESTORE_EMULATOR).toLowerCase() === 'true';

// Each emulator connects on its own, so one failing (e.g. already connected after a hot reload)
// doesn't skip the rest. This module runs once per page load.
const connectEmulator = (name: string, connect: () => void): void => {
  try {
    connect();
  } catch (error) {
    console.warn(`Firebase ${name} emulator not connected:`, error);
  }
};

if (USE_EMULATORS) {
  // Firestore and Storage use the emulators together, so local upload URLs are never
  // saved into the production database
  if (USE_FIRESTORE_EMULATOR) {
    connectEmulator('Firestore', () => connectFirestoreEmulator(db, 'localhost', 8081));
    connectEmulator('Storage', () => connectStorageEmulator(storage, 'localhost', 9199));
  }
  connectEmulator('Functions', () => connectFunctionsEmulator(functions, 'localhost', 5001));
  // Auth stays on production: the auth emulator triggers an unauthorized-domain error here
}

// Firebase App Check: only when a reCAPTCHA Enterprise site key is configured.
// The backend starts in monitor mode, so a missing token never blocks requests.
let appCheckInstance: AppCheck | null = null;
const RECAPTCHA_ENTERPRISE_SITE_KEY: string | undefined = process.env.REACT_APP_RECAPTCHA_ENTERPRISE_SITE_KEY;
if (RECAPTCHA_ENTERPRISE_SITE_KEY && typeof window !== 'undefined') {
  try {
    if (USE_EMULATORS) {
      // Prints a debug token to the console; register it in Firebase Console → App Check
      window.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_ENTERPRISE_SITE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (error) {
    console.error('Failed to initialize Firebase App Check:', error);
  }
}
export const appCheck: AppCheck | null = appCheckInstance;

export default app;
