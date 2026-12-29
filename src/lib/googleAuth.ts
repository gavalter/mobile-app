import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
provider.addScope(SHEETS_SCOPE);
provider.setCustomParameters({ prompt: 'consent select_account' });

// Strict in-memory token cache — never stored in localStorage or sessionStorage.
let cachedAccessToken: string | null = null;
let cachedUserEmail: string | null = null;

export interface GoogleAuthSnapshot {
  connected: boolean;
  email: string | null;
  hasToken: boolean;
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function getGoogleAuthSnapshot(): GoogleAuthSnapshot {
  return {
    connected: Boolean(cachedUserEmail && cachedAccessToken),
    email: cachedUserEmail,
    hasToken: Boolean(cachedAccessToken),
  };
}

export function subscribeGoogleAuth(onChange: (snapshot: GoogleAuthSnapshot) => void): () => void {
  return onAuthStateChanged(auth, (fbUser: User | null) => {
    if (!fbUser) {
      cachedAccessToken = null;
      cachedUserEmail = null;
      onChange({ connected: false, email: null, hasToken: false });
      return;
    }
    cachedUserEmail = fbUser.email || null;
    onChange({
      connected: Boolean(cachedUserEmail && cachedAccessToken),
      email: cachedUserEmail,
      hasToken: Boolean(cachedAccessToken),
    });
  });
}

export async function googleSignInForSheets(): Promise<GoogleAuthSnapshot> {
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;
  if (!token) {
    throw new Error('Google sign-in completed, but no Google Sheets access token was granted. Please allow spreadsheet access.');
  }
  cachedAccessToken = token;
  cachedUserEmail = result.user.email || null;
  return {
    connected: true,
    email: cachedUserEmail,
    hasToken: true,
  };
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  cachedUserEmail = null;
  await firebaseSignOut(auth);
}
