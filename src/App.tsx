import { useEffect, useMemo, useState } from 'react';
import { api } from './adminApi';
import { auth, googleProvider, isAllowedAdminEmail } from './adminFirebase';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithPopup, signOut, setPersistence, browserLocalPersistence, browserSessionPersistence } from 'firebase/auth';
import DeviceSecurity from './DeviceSecurity';
import UserManagement from './UserManagement';
import LiveManagement from './LiveManagement';
import ReelsMomentsManagement from './ReelsMomentsManagement';
import AgencyManagement from './AgencyManagement';
import StoreManagement from './StoreManagement';
import ModeratorManagement from './ModeratorManagement';
import GiftManagement from './GiftManagement';
import CoinWalletManagement from './CoinWalletManagement';
import VipLevelManagement from './VipLevelManagement';
import TransactionManagement from './TransactionManagement';
import SupportManagement from './SupportManagement';
import StaffAccessManagement from './StaffAccessManagement';
import AuditLogs from './AuditLogs';
import AppSettings from './AppSettings';
import LiveDataModule from './LiveDataModule';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarDays,
  ChevronDown,
  Coins,
  CreditCard,
  Crown,
  FileText,
  Gift,
  Headphones,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  PlaySquare,
  Radio,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Users,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import './index.css';

const OWNER = 'alphamateapp@gmail.com';
const nav = [
  { label: 'Dashboard', icon: Home },
  { label: 'User Management', icon: Users },
  { label: 'Live & Party Management', icon: Radio },
  { label: 'Reels / Moments', icon: PlaySquare },
  { label: 'Agency Management', icon: Building2 },
  { label: 'Store Management', icon: ShoppingBag },
  { label: 'Moderator Management', icon: ShieldCheck },
  { label: 'Gift Management', icon: Gift },
  { label: 'Coins & Wallet', icon: Coins },
  { label: 'VIP & Level Management', icon: Crown },
  { label: 'Transactions & Payments', icon: CreditCard },
  { label: 'Support & Complaints', icon: Headphones },
  { label: 'Admin & Staff Management', icon: UserPlus },
  { label: 'Roles & Permissions', icon: ShieldCheck },
  { label: 'Device, IP & Location Security', icon: ShieldCheck },
  { label: 'Audit Logs', icon: FileText },
  { label: 'App Settings', icon: Settings },
];
type Access = {
  ok: boolean;
  email: string;
  isOwner: boolean;
  visibleMenus: string[];
  permissions: string[];
  displayName?: string;
};
type Dashboard = {
  totalUsers: number;
  liveUsers: number | null;
  partyRooms: number | null;
  reels: number | null;
  totalCoins: number | null;
  vipUsers: number | null;
  projectId: string;
};
function fmt(value: number | null) {
  return value === null ? '—' : value.toLocaleString('en-US');
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [access, setAccess] = useState<Access | null>(null);
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [active, setActive] = useState('Dashboard');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [range, setRange] = useState('Today');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [mode, setMode] = useState<'login'|'signup'|'reset'>('login');

  useEffect(() => {
    let live = true;
    const unsubscribe = onAuthStateChanged(auth, async current => {
      if (!live) return;
      if (!current) { setUser(null); setAccess(null); setDashboard(null); setLoading(false); return; }
      if (!isAllowedAdminEmail(current.email)) {
        await signOut(auth);
        if (live) { setError('This email is not authorized for Admin 2.'); setLoading(false); }
        return;
      }
      try {
        const [a, d] = await Promise.all([api.get('/api/admin/access'), api.get('/api/admin/dashboard')]);
        if (!live) return;
        setUser({ ...current, email: current.email, name: current.displayName || current.email });
        setAccess(a.data as Access); setDashboard(d.data as Dashboard);
      } catch (e) { if (live) setError(e instanceof Error ? e.message : 'Access verification failed.'); }
      finally { if (live) setLoading(false); }
    });
    return () => { live = false; unsubscribe(); };
  }, []);

  const allowedNav = useMemo(
    () =>
      nav.filter(
        item =>
          item.label === 'Dashboard' ||
          access?.isOwner ||
          access?.visibleMenus?.includes(item.label)
      ),
    [access]
  );
  const choose = (label: string) => {
    setActive(label);
    setMobileOpen(false);
  };
  const submitAuth = async () => {
    setBusy(true); setError('');
    const normalized = email.trim().toLowerCase();
    try {
      if (!isAllowedAdminEmail(normalized)) throw new Error('Only the two approved Admin 2 email addresses can sign in.');
      if (mode === 'reset') {
        await sendPasswordResetEmail(auth, normalized, { url: window.location.origin, handleCodeInApp: false });
        setError('Password reset link sent. Check your email inbox.');
      } else {
        await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
        if (mode === 'signup') await createUserWithEmailAndPassword(auth, normalized, password);
        else await signInWithEmailAndPassword(auth, normalized, password);
      }
    } catch (e:any) {
      setError(e?.code === 'auth/email-already-in-use' ? 'This account already exists. Please sign in.' : e?.code === 'auth/weak-password' ? 'Password must be at least 6 characters.' : e?.code === 'auth/invalid-credential' ? 'Incorrect email or password.' : e instanceof Error ? e.message : 'Authentication failed.');
    } finally { setBusy(false); }
  };
  const googleSignIn = async () => {
    setBusy(true); setError('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!isAllowedAdminEmail(result.user.email)) { await signOut(auth); throw new Error('This Google account is not authorized for Admin 2.'); }
    } catch (e:any) { setError(e instanceof Error ? e.message : 'Google sign-in failed.'); }
    finally { setBusy(false); }
  };

  if (loading)
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="brand-mark">AM</div>
          <h1>Verifying secure access</h1>
          <p>Restoring your Alpha Mate administrator session…</p>
        </div>
      </div>
    );
  if (!user || !access)
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <div className="brand-mark">AM</div>
          <span className="eyebrow">OFFICIAL ADMINISTRATION</span>
          <h1>Alpha Mate Admin 2</h1>
          <p>{mode === 'signup' ? 'Create your approved administrator password.' : mode === 'reset' ? 'Get a secure password reset link by email.' : 'Sign in to your authorized administrator account.'}</p>
          {error && <div className="error">{error}</div>}
          <input className="auth-input" type="email" placeholder="Administrator email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username" />
          {mode !== 'reset' && <input className="auth-input" type="password" placeholder="Password (minimum 6 characters)" value={password} onChange={e=>setPassword(e.target.value)} autoComplete={mode==='signup'?'new-password':'current-password'} />}
          {mode !== 'reset' && <label className="remember-row"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} /> Remember me</label>}
          <button className="primary" disabled={busy} onClick={submitAuth}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create Account' : mode === 'reset' ? 'Send Reset Link' : 'Sign In'}</button>
          {mode === 'login' && <button className="primary secondary-auth" disabled={busy} onClick={googleSignIn}>Continue with Google</button>}
          <div className="auth-links">
            {mode !== 'login' && <button onClick={()=>{setMode('login');setError('');}}>Back to Sign In</button>}
            {mode === 'login' && <><button onClick={()=>{setMode('signup');setError('');}}>Create Password / Sign Up</button><button onClick={()=>{setMode('reset');setError('');}}>Forgot Password?</button></>}
          </div>
          <small>Only alphamateapp@gmail.com and faiziromeo102@gmail.com are authorized. All other accounts are blocked.</small>
        </div>
      </div>
    );

  const cards = [
    ['Total Users', fmt(dashboard?.totalUsers ?? 0), Users, 'violet'],
    ['Live Users', fmt(dashboard?.liveUsers ?? null), Radio, 'pink'],
    ['Party Rooms', fmt(dashboard?.partyRooms ?? null), Users, 'purple'],
    ['Reels / Moments', fmt(dashboard?.reels ?? null), PlaySquare, 'blue'],
    [
      'Total Coins Circulated',
      fmt(dashboard?.totalCoins ?? null),
      Coins,
      'gold',
    ],
    ['VIP Users', fmt(dashboard?.vipUsers ?? null), Crown, 'gold'],
  ] as const;

  return (
    <div className="app-shell">
      <aside className={mobileOpen ? 'sidebar open' : 'sidebar'}>
        <div className="brand">
          <div className="brand-mark">AM</div>
          <div>
            <b>Alpha Mate Admin</b>
            <small>OFFICIAL ADMINISTRATION</small>
          </div>
          <button className="mobile-close" onClick={() => setMobileOpen(false)}>
            <X size={18} />
          </button>
        </div>
        <div className="nav-caption">MAIN MENU</div>
        <nav>
          {allowedNav.map(item => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                className={
                  active === item.label ? 'nav-item active' : 'nav-item'
                }
                onClick={() => choose(item.label)}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <span className="online-dot" /> Secure admin session
        </div>
      </aside>
      {mobileOpen && (
        <button
          className="scrim"
          onClick={() => setMobileOpen(false)}
          aria-label="Close menu"
        />
      )}
      <main className="main">
        <header className="topbar">
          <button className="hamburger" onClick={() => setMobileOpen(true)}>
            <Menu />
          </button>
          <div className="crumb">
            Alpha Mate <span>/</span> {active}
          </div>
          <div className="account">
            <div className="avatar">
              {(user.name || user.email || 'A').slice(0, 1).toUpperCase()}
            </div>
            <div>
              <b>{user.name || 'Administrator'}</b>
              <small>{user.email}</small>
            </div>
            <button
              className="logout"
              onClick={async () => {
                await signOut(auth);
                window.location.reload();
              }}
              title="Sign out"
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>
        {active === 'Dashboard' ? (
          <section className="content">
            <div className="page-heading">
              <div>
                <h1>Dashboard</h1>
                <p>Overview of your Alpha Mate platform</p>
              </div>
              <label className="range">
                <CalendarDays size={16} />
                <select value={range} onChange={e => setRange(e.target.value)}>
                  <option>Today</option>
                  <option>Last 7 Days</option>
                  <option>Last 30 Days</option>
                  <option>This Month</option>
                </select>
                <ChevronDown size={14} />
              </label>
            </div>
            <div className="connection">
              <span className="online-dot" /> Connected to shared Alpha Mate
              Firebase · {dashboard?.projectId || 'Project verified'}
            </div>
            <div className="stats-grid">
              {cards.map(([label, value, Icon, tone]) => (
                <article className="stat-card" key={label}>
                  <div className={'stat-icon ' + tone}>
                    <Icon size={22} />
                  </div>
                  <div>
                    <span>{label}</span>
                    <strong>{value}</strong>
                    <small>
                      {value === '—' ? 'No verified source value' : 'Shared Firestore data'}
                    </small>
                  </div>
                </article>
              ))}
            </div>
            <div className="dashboard-grid">
              <article className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <Activity size={18} /> Platform Overview
                    </h2>
                    <p>Verified metrics from the shared Alpha Mate database</p>
                  </div>
                </div>
                <div className="overview">
                  <div>
                    <span>Total registered users</span>
                    <b>{fmt(dashboard?.totalUsers ?? 0)}</b>
                  </div>
                  <div>
                    <span>Current access profile</span>
                    <b>{access.isOwner ? 'Owner' : 'Sub Admin'}</b>
                  </div>
                  <div>
                    <span>Enabled menus</span>
                    <b>{access.visibleMenus.length}</b>
                  </div>
                  <div>
                    <span>Granted functions</span>
                    <b>{access.permissions.length}</b>
                  </div>
                </div>
              </article>
              <article className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <BarChart3 size={18} /> Workspace Access
                    </h2>
                    <p>Your current assigned modules</p>
                  </div>
                </div>
                <div className="access-list">
                  {allowedNav.map(item => (
                    <div key={item.label}>
                      <span>{item.label}</span>
                      <b>Available</b>
                    </div>
                  ))}
                </div>
              </article>
            </div>
            <footer>© 2026 Alpha Mate · App Administration</footer>
          </section>
        ) : active === 'Device, IP & Location Security' ? (
          <DeviceSecurity permissions={access.permissions} isOwner={access.isOwner} />
        ) : active === 'User Management' ? (
          <UserManagement />
        ) : active === 'Live & Party Management' ? (
          <LiveManagement />
        ) : active === 'Reels / Moments' ? (
          <ReelsMomentsManagement />
        ) : active === 'Agency Management' ? (
          <AgencyManagement section={active} />
        ) : active === 'Store Management' ? (
          <LiveDataModule title="Store Management" moduleKey="store" />
        ) : active === 'Moderator Management' ? (
          <LiveDataModule title="Moderator Management" moduleKey="moderation" />
        ) : active === 'Gift Management' ? (
          <GiftManagement />
        ) : active === 'Coins & Wallet' ? (
          <CoinWalletManagement />
        ) : active === 'VIP & Level Management' ? (
          <LiveDataModule title="VIP & Level Management" moduleKey="vip" />
        ) : active === 'Transactions & Payments' ? (
          <LiveDataModule title="Transactions & Payments" moduleKey="transactions" />
        ) : active === 'Support & Complaints' ? (
          <LiveDataModule title="Support & Complaints" moduleKey="support" />
        ) : active === 'Admin & Staff Management' || active === 'Roles & Permissions' ? (
          <LiveDataModule title="Admin & Staff Management" moduleKey="staff" />
        ) : active === 'Audit Logs' ? (
          <LiveDataModule title="Audit Logs" moduleKey="audit" />
        ) : active === 'App Settings' ? (
          <LiveDataModule title="App Settings" moduleKey="settings" />
        ) : (
          <section className="content">
            <div className="module-panel">
              <div className="module-icon">
                <Settings size={28} />
              </div>
              <span className="eyebrow">ADMIN MODULE</span>
              <h1>{active}</h1>
              <p>
                This module is enabled for your account. Its management workflow
                will open here as the corresponding module is connected to the
                shared Alpha Mate services.
              </p>
              <button className="secondary" onClick={() => choose('Dashboard')}>
                <Home size={16} /> Back to Dashboard
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
