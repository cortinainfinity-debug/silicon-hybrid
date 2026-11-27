import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

const env = import.meta.env;
export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

// Firebase AI Logic requires App Check. Debug tokens are accepted for hackathon submissions.
// Dev only: a fixed debug token registered in Firebase console → App Check → Manage debug tokens (never ship it).
if (env.VITE_APPCHECK_DEBUG === 'true') self.FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN || true;
// With a debug token set, the provider key is never used (debug provider overrides it), so dev works
// even before a real attestation provider is registered. Nov 13 2026: Firebase console disabled new
// reCAPTCHA v3 (Classic) registrations — production must use Fraud Defense (ReCaptchaEnterpriseProvider).
const siteKey = env.VITE_RECAPTCHA_V3_SITE_KEY || (env.VITE_APPCHECK_DEBUG === 'true' ? 'debug-only-placeholder' : '');
export const appCheck = siteKey
  ? initializeAppCheck(app, { provider: new ReCaptchaV3Provider(siteKey), isTokenAutoRefreshEnabled: true })
  : (console.warn('App Check NOT initialised: set VITE_RECAPTCHA_V3_SITE_KEY (required before enforcement / submission)'), null);
