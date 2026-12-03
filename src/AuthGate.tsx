import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  LogIn,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { auth, firebaseConfig, googleProvider, testFirestoreConnection } from './adminFirebase';
import { api, isUsingDirectFirestore } from './adminApi';

const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const OWNER_EMAIL = 'alphamateapp@gmail.com';
const ALLOWED_ADMIN_EMAILS = ['alphamateapp@gmail.com', 'faiziromeo102@gmail.com'];
const isAllowedAdmin = (value?: string | null) =>
  ALLOWED_ADMIN_EMAILS.includes(String(value || '').trim().toLowerCase());

type FirebaseStatus = {
  success?: boolean;
  connected?: boolean;
  mode?: 'railway' | 'client';
  projectId?: string;
  databaseId?: string;
  firebase?: { connected?: boolean; projectId?: string; databaseId?: string };
};

type BannerMessage = {
  tone: 'error' | 'info';
  text: string;
};

function mapAuthError(err: any, fallback: string): string {
  const code = String(err?.code || '');
  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in popup was closed before finishing. Please try again.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return `Domain "${window.location.hostname}" is not authorized in Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in Firebase Authentication yet. Enable it in Firebase Console → Authentication → Sign-in method.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email or password is incorrect. If you have not set a password yet, use "Continue with Google" or "Forgot password?".';
    case 'auth/email-already-in-use':
      return 'An account for this admin email already exists. Sign in with Google or click "Forgot password?" to set a password.';
    case 'auth/weak-password':
      return 'Please choose a stronger password (at least 6 characters).';
    case 'auth/too-many-requests':
      return 'Too many login attempts. Please wait a minute and try again.';
    case 'auth/network-request-failed':
      return 'Network error while reaching Firebase Authentication. Check your connection and try again.';
    default:
      return err?.message || fallback;
  }
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [pendingVerificationUser, setPendingVerificationUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<BannerMessage | null>(null);
  const [firebaseStatus, setFirebaseStatus] = useState<FirebaseStatus | null>(null);
  const [loginMode, setLoginMode] = useState<'google' | 'password'>('google');
  const [passwordFlow, setPasswordFlow] = useState<'signin' | 'setup'>('signin');
  const [email, setEmail] = useState(OWNER_EMAIL);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const verificationRunRef = useRef(0);

  const verifyAuthorizedUser = async (current: User, runId: number) => {
    const isCurrentRun = () => verificationRunRef.current === runId;

    if (!current.email || !isAllowedAdmin(current.email)) {
      await signOut(auth);
      if (isCurrentRun()) {
        setUser(null);
        setPendingVerificationUser(null);
        setFirebaseStatus(null);
        setBanner({
          tone: 'error',
          text: 'Access denied. Only the approved Alpha Mate Admin accounts can sign in.',
        });
        setLoading(false);
      }
      return;
    }

    if (!current.emailVerified) {
      if (isCurrentRun()) {
        setUser(null);
        setPendingVerificationUser(current);
        setFirebaseStatus(null);
        setBanner({
          tone: 'info',
          text: `Email verification is required for ${current.email}. Verify your email or sign in with Google.`,
        });
        setLoading(false);
      }
      return;
    }

    try {
      await current.getIdToken();
      const result = await api.get('/api/admin/firebase-status');
      const status = result.data as FirebaseStatus;
      const firebaseConnected = status.connected === true || status.firebase?.connected === true;
      if (!firebaseConnected) {
        throw Object.assign(new Error('Railway API could not confirm the Firebase connection.'), {
          code: 'API_UNAVAILABLE',
        });
      }
      if (isCurrentRun()) {
        setPendingVerificationUser(null);
        setFirebaseStatus({
          ...status,
          connected: true,
          mode: isUsingDirectFirestore() ? 'client' : 'railway',
          projectId: status.projectId || status.firebase?.projectId || firebaseConfig.projectId,
          databaseId: status.databaseId || status.firebase?.databaseId || firebaseConfig.firestoreDatabaseId,
        });
        setUser(current);
        setBanner(null);
      }
    } catch (err: any) {
      const httpStatus = err?.response?.status;
      if (httpStatus === 403) {
        await signOut(auth);
        if (isCurrentRun()) {
          setUser(null);
          setPendingVerificationUser(null);
          setFirebaseStatus(null);
          setBanner({
            tone: 'error',
            text:
              err?.response?.data?.message ||
              'Access denied. This email is not approved or is disabled in the Admin allowlist.',
          });
        }
      } else {
        // When Railway API is not mounted (e.g. local/preview dev server), validate Firebase client connection
        // directly instead of forcing a logout loop on an already-verified, allowlisted admin account.
        const clientOk = await testFirestoreConnection();
        if (isCurrentRun()) {
          setPendingVerificationUser(null);
          setFirebaseStatus({
            connected: clientOk,
            mode: 'client',
            projectId: firebaseConfig.projectId,
            databaseId: firebaseConfig.firestoreDatabaseId,
          });
          setUser(current);
          setBanner(null);
        }
      }
    } finally {
      if (isCurrentRun()) setLoading(false);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async current => {
      const runId = ++verificationRunRef.current;

      if (!current) {
        setUser(null);
        setPendingVerificationUser(null);
        setFirebaseStatus(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      await verifyAuthorizedUser(current, runId);
    });

    return () => {
      verificationRunRef.current++;
      unsubscribe();
    };
  }, []);

  // Automatically end an unattended admin session after 30 minutes without activity.
  useEffect(() => {
    if (!user) return;
    let timeoutId: ReturnType<typeof setTimeout>;
    const expire = async () => {
      setBanner({
        tone: 'info',
        text: 'Your Admin session expired after 30 minutes of inactivity. Please sign in again.',
      });
      await signOut(auth);
    };
    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        void expire();
      }, IDLE_TIMEOUT_MS);
    };
    const activityEvents: (keyof WindowEventMap)[] = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'click'];
    activityEvents.forEach(eventName => window.addEventListener(eventName, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      clearTimeout(timeoutId);
      activityEvents.forEach(eventName => window.removeEventListener(eventName, resetTimer));
    };
  }, [user]);

  const applyPersistence = async () => {
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
    } catch {
      // Fallback to Firebase default persistence when storage is restricted in embedded iframes
    }
  };

  const signInGoogle = async () => {
    setBusy(true);
    setBanner(null);
    try {
      await applyPersistence();
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setBanner({ tone: 'error', text: mapAuthError(err, 'Google sign-in could not complete.') });
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    setBanner(null);

    if (!isAllowedAdmin(normalizedEmail)) {
      setBanner({
        tone: 'error',
        text: 'Only the approved Alpha Mate Admin email accounts can sign in.',
      });
      return;
    }

    setBusy(true);
    try {
      await applyPersistence();
      if (passwordFlow === 'setup') {
        const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
        if (!cred.user.emailVerified) {
          await sendEmailVerification(cred.user);
        }
      } else {
        await signInWithEmailAndPassword(auth, normalizedEmail, password);
      }
    } catch (err: any) {
      setBanner({
        tone: 'error',
        text: mapAuthError(
          err,
          passwordFlow === 'setup' ? 'Could not create the password account.' : 'Email/password sign-in failed.',
        ),
      });
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      setBanner({ tone: 'error', text: 'Enter your approved admin email first.' });
      return;
    }
    if (!isAllowedAdmin(normalizedEmail)) {
      setBanner({
        tone: 'error',
        text: 'Password reset is available only for approved Alpha Mate Admin accounts.',
      });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await sendPasswordResetEmail(auth, normalizedEmail);
      setBanner({
        tone: 'info',
        text: `Password reset link sent to ${normalizedEmail}. Check your inbox and spam folder.`,
      });
    } catch (err: any) {
      setBanner({ tone: 'error', text: mapAuthError(err, 'Could not send the password reset email.') });
    } finally {
      setBusy(false);
    }
  };

  const resendVerificationEmail = async () => {
    if (!pendingVerificationUser) return;
    setBusy(true);
    setBanner(null);
    try {
      await sendEmailVerification(pendingVerificationUser);
      setBanner({
        tone: 'info',
        text: `Verification email sent to ${pendingVerificationUser.email}. Open the link in your inbox, then click "I've verified my email".`,
      });
    } catch (err: any) {
      setBanner({ tone: 'error', text: mapAuthError(err, 'Could not send the verification email.') });
    } finally {
      setBusy(false);
    }
  };

  const checkVerificationNow = async () => {
    if (!pendingVerificationUser) return;
    setBusy(true);
    setBanner(null);
    try {
      await pendingVerificationUser.reload();
      const refreshed = auth.currentUser;
      if (refreshed?.emailVerified) {
        const runId = ++verificationRunRef.current;
        setLoading(true);
        await verifyAuthorizedUser(refreshed, runId);
      } else {
        setBanner({
          tone: 'error',
          text: 'Your email is not verified yet. Open the verification link in your inbox or use "Continue with Google".',
        });
      }
    } catch (err: any) {
      setBanner({ tone: 'error', text: mapAuthError(err, 'Could not refresh verification status.') });
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-mark">
            <img src="/assets/aistudio/ic_launcher_b2a348bc.png" alt="Alpha Mate" />
          </div>
          <h1>Verifying secure access</h1>
          <p>Checking your Firebase session and Alpha Mate admin authorization…</p>
        </div>
      </div>
    );
  }

  if (pendingVerificationUser && !user) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-mark">
            <img src="/assets/aistudio/ic_launcher_b2a348bc.png" alt="Alpha Mate" />
          </div>
          <span className="auth-eyebrow">EMAIL VERIFICATION</span>
          <h1>Verify your email</h1>
          <p className="auth-copy">
            Signed in as <b>{pendingVerificationUser.email}</b>. Verify your inbox link to unlock the admin workspace.
          </p>
          {banner && (
            <div className={banner.tone === 'info' ? 'auth-info-box' : 'auth-message'}>
              {banner.tone === 'info' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
              <span>{banner.text}</span>
            </div>
          )}
          <div className="auth-verify-actions">
            <button className="auth-submit" disabled={busy} onClick={checkVerificationNow}>
              <RefreshCw size={16} />
              {busy ? 'Checking…' : "I've verified my email"}
            </button>
            <button className="auth-secondary-btn" disabled={busy} onClick={resendVerificationEmail}>
              <Mail size={15} /> Resend verification email
            </button>
            <button className="auth-secondary-btn" disabled={busy} onClick={signInGoogle}>
              <LogIn size={15} /> Continue with Google instead
            </button>
            <button
              className="auth-reset"
              type="button"
              disabled={busy}
              onClick={() => {
                setBanner(null);
                void signOut(auth);
              }}
            >
              Back to login
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="auth-mark">
            <img src="/assets/aistudio/ic_launcher_b2a348bc.png" alt="Alpha Mate" />
          </div>
          <span className="auth-eyebrow">OFFICIAL ADMINISTRATION</span>
          <h1>Alpha Mate Admin</h1>
          <p className="auth-copy">Secure access to the Alpha Mate management workspace.</p>
          <div className="auth-account">
            <LockKeyhole size={17} />
            <span>
              <small>Authorized administration</small>
              <b>Approved Owner &amp; Sub Admin accounts</b>
            </span>
          </div>

          <div className="auth-mode-switch">
            <button
              type="button"
              className={loginMode === 'google' ? 'active' : ''}
              onClick={() => {
                setLoginMode('google');
                setBanner(null);
              }}
            >
              Google
            </button>
            <button
              type="button"
              className={loginMode === 'password' ? 'active' : ''}
              onClick={() => {
                setLoginMode('password');
                setBanner(null);
              }}
            >
              Email &amp; Password
            </button>
          </div>

          {banner && (
            <div className={banner.tone === 'info' ? 'auth-info-box' : 'auth-message'}>
              {banner.tone === 'info' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
              <span>{banner.text}</span>
            </div>
          )}

          {loginMode === 'google' ? (
            <div className="auth-google-panel">
              <label className="auth-remember-check">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={e => setRememberMe(e.target.checked)}
                />
                <span>Keep me signed in on this browser</span>
              </label>
              <button className="auth-submit" type="button" disabled={busy} onClick={signInGoogle}>
                <LogIn size={17} />
                {busy ? 'Opening Google sign-in…' : 'Continue with Google'}
              </button>
            </div>
          ) : (
            <form className="auth-password-form" onSubmit={handlePasswordSubmit}>
              <label>
                <span>
                  <Mail size={14} /> Admin email
                </span>
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="Enter approved admin email"
                  required
                />
              </label>
              <label>
                <span>
                  <KeyRound size={14} /> Password
                </span>
                <div className="auth-input-wrap">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={passwordFlow === 'setup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder={passwordFlow === 'setup' ? 'Create a password (min 6 chars)' : 'Enter your password'}
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    className="auth-eye-btn"
                    onClick={() => setShowPassword(prev => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </label>

              <div className="auth-remember-row">
                <label className="auth-remember-check">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={e => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>
                <button className="auth-reset" type="button" disabled={busy} onClick={resetPassword}>
                  Forgot password?
                </button>
              </div>

              <button className="auth-submit" type="submit" disabled={busy}>
                <LogIn size={17} />
                {busy
                  ? passwordFlow === 'setup'
                    ? 'Creating account…'
                    : 'Signing in…'
                  : passwordFlow === 'setup'
                    ? 'Create password account'
                    : 'Sign in securely'}
              </button>

              <button
                className="auth-subtoggle"
                type="button"
                disabled={busy}
                onClick={() => {
                  setPasswordFlow(prev => (prev === 'signin' ? 'setup' : 'signin'));
                  setBanner(null);
                }}
              >
                {passwordFlow === 'signin'
                  ? 'First time using email/password? Set up password account'
                  : 'Already have a password? Sign in'}
              </button>
            </form>
          )}

          <p className="auth-foot">
            Only approved Alpha Mate Admin email accounts can access this panel. Other accounts are rejected.
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="firebase-status-bar">
        <Database size={15} />
        {firebaseStatus?.mode === 'railway'
          ? `Railway API connected · Firebase ${firebaseStatus.projectId || ''}`
          : `Firebase connected · ${firebaseStatus?.projectId || firebaseConfig.projectId}`}{' '}
        · 30-min idle logout
      </div>
      {children}
    </>
  );
}
