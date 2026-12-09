import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getFirestore } from 'firebase/firestore';

const env = import.meta.env as (Partial<ImportMetaEnv> & Record<string, string | undefined>) | undefined;

export const firebaseConfig = {
  projectId: env?.VITE_FIREBASE_PROJECT_ID || "app-futsal-5693e",
  appId: env?.VITE_FIREBASE_APP_ID || "1:1044101019463:web:fcaa2ef6926bdda2837e62",
  storageBucket: env?.VITE_FIREBASE_STORAGE_BUCKET || "app-futsal-5693e.firebasestorage.app",
  apiKey: env?.VITE_FIREBASE_API_KEY || "AIzaSyCnrOCfEhTREVaY3N2ocGbubEBmKoYRDsU",
  authDomain: env?.VITE_FIREBASE_AUTH_DOMAIN || "app-futsal-5693e.firebaseapp.com",
  messagingSenderId: env?.VITE_FIREBASE_MESSAGING_SENDER_ID || "1044101019463"
};

export const app = initializeApp(firebaseConfig);
export const adminApp = initializeApp(firebaseConfig, 'admin');

const recaptchaSiteKey = (env?.VITE_RECAPTCHA_SITE_KEY || '6LepDkMuAAAAADOeuCvwurTpQr9J5NFN-qnMo9_G').trim();
if (typeof window !== 'undefined' && typeof document !== 'undefined' && recaptchaSiteKey) {
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true
  });
  initializeAppCheck(adminApp, {
    provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true
  });
}

export const db = getFirestore(app);
export const adminDb = getFirestore(adminApp);
