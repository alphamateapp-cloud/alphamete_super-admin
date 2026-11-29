import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const ALLOWED_ADMIN_EMAILS = ['alphamateapp@gmail.com', 'faiziromeo102@gmail.com'];
export function isAllowedAdminEmail(email?: string | null) {
  return ALLOWED_ADMIN_EMAILS.includes(String(email || '').trim().toLowerCase());
}
