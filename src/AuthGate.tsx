import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from 'firebase/auth';
import { AlertTriangle, Database, LogIn, ShieldCheck, LockKeyhole, Mail, KeyRound } from 'lucide-react';
import { auth, googleProvider } from './adminFirebase';
import { api } from './adminApi';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const OWNER_EMAIL = 'alphamateapp@gmail.com';
const ALLOWED_ADMIN_EMAILS = ['alphamateapp@gmail.com', 'faiziromeo102@gmail.com'];
const isAllowedAdmin = (value?: string | null) => ALLOWED_ADMIN_EMAILS.includes(String(value || '').trim().toLowerCase());
type FirebaseStatus = { success?: boolean; connected?: boolean; projectId?: string; databaseId?: string; firebase?: { connected?: boolean; projectId?: string; databaseId?: string } };

export default function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<typeof auth.currentUser>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseStatus | null>(null);
  const [loginMode, setLoginMode] = useState<'google' | 'password'>('google');
  const [email, setEmail] = useState(OWNER_EMAIL);
  const [password, setPassword] = useState('');

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async current => {
      if (!active) return;
      setUser(null);
      setFirebaseStatus(null);
      if (!current) {
        setLoading(false);
        return;
      }
      if (!current.email || !isAllowedAdmin(current.email)) {
        await signOut(auth);
        if (active) {
          setMessage('Access denied. Use one of the two approved Admin 2 email accounts.');
          setLoading(false);
        }
        return;
      }
      // Google sign-in establishes a verified owner identity. For password login,
      // the same owner account must already have been created through Google once
      // and then have a password set using the owner-only password reset flow.
      if (!current.emailVerified) {
        await signOut(auth);
        if (active) {
          setMessage('This account is not verified. Please verify the approved Google account, then use Forgot password if needed.');
          setLoading(false);
        }
        return;
      }
      try {
        await current.getIdToken(true);
        const result = await api.get('/api/admin/firebase-status');
        const status = result.data as FirebaseStatus;
        const firebaseConnected = status.connected === true || status.firebase?.connected === true;
        if (!firebaseConnected) throw new Error('Railway API could not confirm the Firebase connection.');
        if (active) {
          setFirebaseStatus({ ...status, connected: firebaseConnected, projectId: status.projectId || status.firebase?.projectId, databaseId: status.databaseId || status.firebase?.databaseId });
          setUser(current);
          setMessage('');
        }
      } catch (err: any) {
        if (err?.response?.status === 403) {
          await signOut(auth);
          if (active) setMessage('Access denied. This email is not approved in the existing API ADMIN_EMAILS allowlist.');
        } else if (active) {
          setMessage(err instanceof Error ? err.message : 'Could not verify the Railway API connection.');
          await signOut(auth);
        }
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  // Automatically end an unattended admin session after 30 minutes without activity.
  useEffect(() => {
    if (!user) return;
    let timeoutId: ReturnType<typeof setTimeout>;
    const expire = async () => {
      setMessage('Your Admin session expired after 30 minutes of inactivity. Please sign in again.');
      await signOut(auth);
    };
    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => { void expire(); }, IDLE_TIMEOUT_MS);
    };
    const activityEvents: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach(eventName => window.addEventListener(eventName, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      clearTimeout(timeoutId);
      activityEvents.forEach(eventName => window.removeEventListener(eventName, resetTimer));
    };
  }, [user]);

  const signInGoogle = async () => {
    setBusy(true);
    setMessage('');
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      const signedInEmail = credential.user.email?.trim().toLowerCase();
      if (!isAllowedAdmin(signedInEmail)) {
        await signOut(auth);
        setMessage('This Google account is not one of the two approved Admin 2 accounts.');
      }
    } catch (err: any) {
      setMessage(err?.message || 'Google sign-in could not start.');
    } finally { setBusy(false); }
  };

  const signInPassword = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    if (!isAllowedAdmin(email)) {
      setMessage('Only the two approved Admin 2 email accounts can sign in.');
      setBusy(false);
      return;
    }
    try { await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password); }
    catch (err: any) {
      const code = err?.code;
      setMessage(code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found'
        ? 'Email or password is incorrect. Make sure this account has been created and approved by the owner.'
        : err?.message || 'Email/password sign-in failed.');
    } finally { setBusy(false); }
  };

  const resetPassword = async () => {
    if (email.trim() && !isAllowedAdmin(email)) {
      setMessage('Password reset is available only for the two approved Admin 2 accounts.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
      setMessage('Password reset link sent to ' + email.trim().toLowerCase() + '.');
    } catch (err: any) { setMessage(err?.message || 'Could not send the password reset email.'); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="auth-screen"><div className="auth-card"><div className="auth-mark"><ShieldCheck size={30}/></div><h1>Verifying secure access</h1><p>Checking your Firebase account and Alpha Mate Railway API…</p></div></div>;
  if (!user) return <div className="auth-screen"><div className="auth-card"><div className="auth-mark" aria-label="Alpha Mate"><span className="auth-logo-fallback">AM</span></div><span className="auth-eyebrow">OFFICIAL ADMINISTRATION</span><h1>Alpha Mate Admin</h1><p className="auth-copy">Secure access to the Alpha Mate management workspace.</p><div className="auth-account"><LockKeyhole size={17}/><span><small>Single authorized owner account</small><b>Two approved Admin 2 accounts</b></span></div>
    <div className="auth-mode-switch"><button className={loginMode === 'google' ? 'active' : ''} onClick={() => { setLoginMode('google'); setMessage(''); }}>Google</button><button className={loginMode === 'password' ? 'active' : ''} onClick={() => { setLoginMode('password'); setMessage(''); }}>Email &amp; Password</button></div>
    {message && <div className="auth-message"><AlertTriangle size={16}/>{message}</div>}
    {loginMode === 'google' ? <button className="auth-submit" disabled={busy} onClick={signInGoogle}><LogIn size={17}/>{busy ? 'Opening Google sign-in…' : 'Continue with Google'}</button> : <form className="auth-password-form" onSubmit={signInPassword}><label><span><Mail size={14}/> Admin email</span><input type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter approved admin email" required/></label><label><span><KeyRound size={14}/> Password</span><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter your password" required/></label><button className="auth-submit" type="submit" disabled={busy}><LogIn size={17}/>{busy ? 'Signing in…' : 'Sign in securely'}</button><button className="auth-reset" type="button" disabled={busy} onClick={resetPassword}>Forgot password?</button></form>}
    <p className="auth-foot">Only the two approved Admin 2 email accounts can access this panel. Other email accounts are rejected.</p></div></div>;
  return <><div className="firebase-status-bar"><Database size={15}/>{firebaseStatus?.connected ? 'Railway API connected · Firebase ' + (firebaseStatus.projectId || '') : 'Railway API connection not verified'} · 30-min idle logout</div>{children}</>;
}
