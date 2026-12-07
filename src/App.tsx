import { useEffect, useMemo, useState } from 'react';
import { api } from './adminApi';
import { auth } from './adminFirebase';
import { signOut } from 'firebase/auth';
import AuthGate from './AuthGate';
import {
  AlertTriangle, BadgeCheck, Ban, CheckCircle, Download, Mail, Minus,
  Pencil, Phone, RotateCcw, Trash2, TrendingDown, UserCheck,
  ChevronLeft,
  Activity,
  ArrowUpRight,
  Bell,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  Crown,
  Gift,
  Headphones,
  Home,
  LayoutDashboard,
  LockKeyhole,
  Menu,
  MoreHorizontal,
  PlaySquare,
  Radio,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Users,
  Video,
  X,
  Zap,
  UserPlus,
  Plus,
  TrendingUp,
  CreditCard,
  FileText,
  LogOut,
} from 'lucide-react';
import ReelsMomentsManagement from './ReelsMomentsManagement';
import StoreManagement from './StoreManagement';
import AgencyManagement from './AgencyManagement';
import ModeratorManagement from './ModeratorManagement';
import GiftManagement from './GiftManagement';
import CoinWalletManagement from './CoinWalletManagement';
import VipLevelManagement from './VipLevelManagement';
import TransactionManagement from './TransactionManagement';
import SupportManagement from './SupportManagement';
import StaffAccessManagement from './StaffAccessManagement';
import AuditLogs from './AuditLogs';
import AppSettings from './AppSettings';
import LiveManagement from './LiveManagement';
import DeviceSecurity from './DeviceSecurity';

type NavItem = { label: string; icon: React.ElementType; children?: string[] };

const navItems: NavItem[] = [
  { label: 'Dashboard', icon: Home },
  {
    label: 'User Management',
    icon: Users,
    children: ['All Users', 'User Warnings', 'Suspended Users'],
  },
  {
    label: 'Live & Party Management',
    icon: Radio,
    children: ['Active Live Sessions', 'Party Rooms', 'PK & Team Matches', 'Room & Live History'],
  },
  {
    label: 'Reels / Moments',
    icon: PlaySquare,
    children: ['All Reels', 'Reported Reels', 'Upload Restrictions'],
  },
  {
    label: 'Agency Management',
    icon: Building2,
    children: [
      'Coin Seller Agencies',
      'Host Agencies',
      'Agency Requests',
      'Host Leave Requests',
    ],
  },
  {
    label: 'Store Management',
    icon: ShoppingBag,
    children: [
      'Store Items',
      'Gift Store',
      'Frame Management',
      'Entry Effects',
      'Tag Management',
      'Event Store',
      'Packages & Bundles',
      'Coin Packages',
      'VIP Plans',
      'Promotions',
      'Transactions',
    ],
  },
  { label: 'Moderator Management', icon: ShieldCheck },
  {
    label: 'Gift Management',
    icon: Gift,
    children: ['Gift Categories', 'All Gifts', 'Add New Gift'],
  },
  { label: 'Coins & Wallet', icon: Coins },
  {
    label: 'VIP & Level Management',
    icon: Crown,
    children: ['VIP 1–12', 'Level 0–100', 'Badge Configuration'],
  },
  { label: 'Transactions & Payments', icon: CreditCard, children: ['Transactions'] },
  { label: 'Support & Complaints', icon: Headphones, children: ['Support Inbox', 'Contact Settings'] },
  { label: 'Admin & Staff Management', icon: UserPlus },
  { label: 'Roles & Permissions', icon: LockKeyhole },
  { label: 'Device, IP & Location Security', icon: ShieldCheck },
  { label: 'Audit Logs', icon: FileText },
  { label: 'App Settings', icon: Settings },
];

const BRAND_ICON = '/assets/aistudio/ic_launcher_b2a348bc.png';

const quickActions = [
  { label: 'Manage Users', nav: 'User Management', icon: UserPlus },
  { label: 'Create Agency', nav: 'Agency Management', icon: Building2 },
  { label: 'Moderators', nav: 'Moderator Management', icon: Shield },
  { label: 'Gift Catalog', nav: 'Gift Management', icon: Gift },
  { label: 'Coins & Wallet', nav: 'Coins & Wallet', icon: Coins },
  { label: 'App Settings', nav: 'App Settings', icon: Settings },
];

type PlatformUser = {
  id: string;
  name: string;
  username: string;
  uid: string;
  avatar: string;
  photoUrl: string;
  verified: boolean;
  level: number;
  vip: number;
  earned: number;
  spent: number;
  current: number;
  party: boolean;
  live: boolean;
  status: 'Active' | 'Suspended' | 'Blocked' | 'Deleted';
  email: string;
  phone: string;
  createdAt: string;
  lastSeenAt: string;
  warningCount: number;
};

type UserHistoryData = {
  transactions: Array<{ id: string; type: string; direction: string; amount: number; balanceBefore: number; balanceAfter: number; reason: string; createdBy: string; createdAt: string }>;
  warnings: Array<{ id: string; message: string; source: string; createdBy: string; createdAt: string }>;
  deviceSessions: Array<{ id: string; deviceId: string; deviceModel: string; ipAddress: string; location: string; isLocked: boolean; lastSeenAt: string }>;
  audit: Array<{ id: string; action: string; description: string; createdBy: string; createdAt: string }>;
};

type DashboardData = {
  totalUsers: number;
  liveUsers: number;
  partyRooms: number;
  liveSessions: number;
  reels: number;
  reportedReels: number;
  totalCoins: number;
  vipUsers: number;
  hostUsers: number;
  agencyUsers: number;
  regularUsers: number;
  giftsSent: number;
  coinsPurchased: number;
  agenciesCount: number;
  pendingAgencyRequests: number;
  topAgencies: Array<{ id: string; name: string; owner: string; hosts: number; coins: number; type: string }>;
  recentEvents: Array<{ id: string; kind: string; title: string; detail: string; timestamp: string }>;
  growthSeries: Array<{ date: string; count: number }>;
};

const emptyUser: PlatformUser = {
  id: '',
  name: '',
  username: '',
  uid: '',
  avatar: 'U',
  photoUrl: '',
  verified: false,
  level: 0,
  vip: 0,
  earned: 0,
  spent: 0,
  current: 0,
  party: false,
  live: false,
  status: 'Active',
  email: '',
  phone: '',
  createdAt: '',
  lastSeenAt: '',
  warningCount: 0,
};

const formatCoins = (value: number) => value.toLocaleString('en-US');
const makeRequestId = (prefix: string) =>
  `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

type UserWarningRow = {
  id: string;
  userId: string;
  userName: string;
  username: string;
  uniqueId: string;
  message: string;
  status: string;
  source: string;
  createdBy: string;
  createdAt: string;
};

function UserManagement({ section = 'All Users' }: { section?: string }) {
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [warnings, setWarnings] = useState<UserWarningRow[]>([]);
  const [warningsLoading, setWarningsLoading] = useState(false);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [tab, setTab] = useState(() =>
    section === 'User Warnings' ? 'User Warnings' : section === 'Suspended Users' ? 'Suspended' : 'All Users',
  );
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('All Levels');
  const [vipFilter, setVipFilter] = useState('All VIP');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [editTab, setEditTab] = useState('Profile');
  const [draft, setDraft] = useState<PlatformUser>(emptyUser);
  const [modal, setModal] = useState<{type:string; userId:string; title:string} | null>(null);
  const [amount, setAmount] = useState('');
  const [warningText, setWarningText] = useState('');
  const [toast, setToast] = useState('');
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [blueTickRulesOpen, setBlueTickRulesOpen] = useState(false);
  const [autoBlueTick, setAutoBlueTick] = useState(true);
  const [blueTickMinLevel, setBlueTickMinLevel] = useState(30);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState<UserHistoryData>({
    transactions: [],
    warnings: [],
    deviceSessions: [],
    audit: [],
  });

  useEffect(() => {
    if (section === 'User Warnings') setTab('User Warnings');
    else if (section === 'Suspended Users') setTab('Suspended');
    else if (section === 'All Users' || section === 'User Management') setTab('All Users');
    setPage(1);
  }, [section]);

  const loadUserHistory = async (userId: string) => {
    if (!userId) return;
    setHistoryLoading(true);
    try {
      const res = await api.get(`/api/admin/users/${encodeURIComponent(userId)}/history`);
      const d = res.data || {};
      setHistoryData({
        transactions: Array.isArray(d.transactions) ? d.transactions : [],
        warnings: Array.isArray(d.warnings) ? d.warnings : [],
        deviceSessions: Array.isArray(d.deviceSessions) ? d.deviceSessions : [],
        audit: Array.isArray(d.audit) ? d.audit : [],
      });
    } catch {
      setHistoryData({ transactions: [], warnings: [], deviceSessions: [], audit: [] });
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (editTab === 'Activity' && selectedId) {
      void loadUserHistory(selectedId);
    }
  }, [editTab, selectedId]);

  const loadAll = async () => {
    setUsersLoading(true);
    setWarningsLoading(true);
    setUsersError('');
    try {
      const [response, warnRes] = await Promise.all([
        api.get('/api/admin/users?limit=500'),
        api.get('/api/admin/user-warnings').catch(() => ({ data: { ok: false, warnings: [] } })),
      ]);
      const payload = response.data as { users?: Array<Record<string, unknown>>; totalCount?: number; message?: string };
      if (Number.isFinite(payload.totalCount)) setTotalCount(Number(payload.totalCount));
      const rows = (payload.users || []).map((record) => {
        const value = (...keys: string[]) => keys.map((key) => record[key]).find((item) => item !== undefined && item !== null);
        const name = String(value('displayName', 'name', 'fullName') || 'Unnamed User');
        const username = String(value('username', 'userName', 'handle') || '');
        const uid = String(value('uniqueId', 'uid', 'userId') || record.id || '');
        const photoUrl = String(value('photoURL', 'photoUrl', 'avatarUrl', 'profileImage', 'profileImageUrl', 'avatar') || '');
        const numeric = (...keys: string[]) => Number(value(...keys) || 0);
        const boolean = (...keys: string[]) => Boolean(value(...keys));
        const statusValue = String(value('status') || (value('isBlocked') === true ? 'Blocked' : value('isSuspended') === true ? 'Suspended' : value('isActive') === false ? 'Suspended' : 'Active'));
        const createdRaw = value('createdAt', 'createdAtMs');
        const lastSeenRaw = value('lastSeenAt', 'lastSeenAtMs');
        const createdAt = typeof createdRaw === 'number' ? new Date(createdRaw).toISOString() : String(createdRaw || '');
        const lastSeenAt = typeof lastSeenRaw === 'number' ? new Date(lastSeenRaw).toISOString() : String(lastSeenRaw || '');
        return {
          id: String(record.id || uid), name, username, uid,
          avatar: name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'U',
          photoUrl: /^https?:\/\//i.test(photoUrl) ? photoUrl : '',
          verified: boolean('isVerified', 'verified', 'blueTick'),
          level: numeric('level', 'currentLevel'), vip: numeric('vip', 'vipLevel'),
          earned: numeric('totalEarned', 'earnedCoins'), spent: numeric('totalSpent', 'spentCoins'),
          current: numeric('coins', 'coinBalance', 'diamonds'), party: boolean('isPartyEnabled', 'partyEnabled'),
          live: boolean('isLive', 'liveEnabled'),
          status: /block|ban/i.test(statusValue) || value('isBlocked') === true ? 'Blocked' as const : /suspend/i.test(statusValue) || value('isSuspended') === true ? 'Suspended' as const : /deleted/i.test(statusValue) || value('isDeleted') === true ? 'Deleted' as const : 'Active' as const,
          email: String(value('email', 'emailAddress') || ''), phone: String(value('phoneNumber', 'phone', 'mobile') || ''),
          createdAt,
          lastSeenAt,
          warningCount: numeric('warningCount'),
        };
      });
      setUsers(rows);
      setSelectedId(prev => (prev && rows.some(r => r.id === prev) ? prev : rows[0]?.id || ''));
      if (rows[0]) setDraft(prev => (prev.id && rows.some(r => r.id === prev.id) ? prev : rows[0]));
      setWarnings(Array.isArray(warnRes.data?.warnings) ? (warnRes.data.warnings as UserWarningRow[]) : []);
    } catch (error) {
      setUsersError(error instanceof Error ? error.message : 'Unable to load users from Firestore.');
    } finally {
      setUsersLoading(false);
      setWarningsLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const selectedUser = users.find(user => user.id === selectedId) || users[0] || emptyUser;
  const filtered = users.filter(user => {
    const matchesSearch = [user.name, user.username, user.uid, user.email, user.phone].join(' ').toLowerCase().includes(search.toLowerCase());
    const matchesTab =
      tab === 'All Users' ||
      (tab === 'Active' && user.status === 'Active') ||
      (tab === 'Suspended' && (user.status === 'Suspended' || user.status === 'Blocked')) ||
      (tab === 'VIP' && user.vip > 0);
    const matchesLevel = levelFilter === 'All Levels' || (levelFilter === 'Level 0–9' && user.level <= 9) || (levelFilter === 'Level 10–29' && user.level >= 10 && user.level <= 29) || (levelFilter === 'Level 30–59' && user.level >= 30 && user.level <= 59) || (levelFilter === 'Level 60–100' && user.level >= 60);
    const matchesVip = vipFilter === 'All VIP' || (vipFilter === 'No VIP' && user.vip === 0) || vipFilter === 'VIP ' + user.vip;
    const matchesStatus = statusFilter === 'All Status' || statusFilter === user.status;
    return matchesSearch && matchesTab && matchesLevel && matchesVip && matchesStatus;
  });
  const filteredWarnings = warnings.filter(w =>
    [w.userName, w.username, w.userId, w.uniqueId, w.message, w.createdBy].join(' ').toLowerCase().includes(search.toLowerCase()),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const paginatedUsers = filtered.slice((page-1)*rowsPerPage, page*rowsPerPage);
  const activeCount = users.filter(user => user.status === 'Active').length;
  const suspendedCount = users.filter(user => user.status === 'Suspended' || user.status === 'Blocked').length;
  const vipCount = users.filter(user => user.vip > 0).length;
  const liveCount = users.filter(user => user.live).length;
  const partyCount = users.filter(user => user.party).length;

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2600); };
  const openEdit = (user: PlatformUser) => { setSelectedId(user.id); setDraft({...user}); setEditTab('Profile'); };
  const updateDraft = (key: keyof PlatformUser, value: string | number | boolean) => setDraft(current => ({...current, [key]: value}));
  const persistPatch = async (userId: string, patch: Record<string, unknown>, successMessage: string) => {
    setSaving(true);
    try {
      const response = await api.put('/api/admin/users/' + encodeURIComponent(userId), patch);
      if (!response.data?.ok) throw new Error(response.data?.error || 'Update was not accepted.');
      setUsers(current => current.map(user => user.id === userId ? {...user, ...patch} as PlatformUser : user));
      setDraft(current => current.id === userId ? {...current, ...patch} as PlatformUser : current);
      if (successMessage) notify(successMessage);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not save user changes.');
    } finally {
      setSaving(false);
    }
  };
  const saveDraft = async () => {
    await persistPatch(draft.id, {
      name:draft.name, username:draft.username, email:draft.email, phone:draft.phone,
      level:draft.level, vip:draft.vip, verified:draft.verified, coins:Math.max(0,draft.current),
      party:draft.party, live:draft.live, status:draft.status
    }, 'User changes saved to Alpha Mate Firestore.');
    setSelectedId(draft.id);
  };
  const adjustCoins = async (userId: string, mode: string, value: number) => {
    const user = users.find(item => item.id === userId);
    if (!user) return;
    setSaving(true);
    try {
      const action = mode === 'add' ? 'add' : mode === 'zero' ? 'zero' : 'deduct';
      const res = await api.post('/api/admin/coins/user-adjust', {
        userId,
        action,
        amount: action === 'zero' ? 0 : Math.floor(Math.abs(value)),
        reason: warningText.trim() || `User Management (${action})`,
        requestId: makeRequestId('usr_coin'),
      });
      if (!res.data?.ok) throw new Error(res.data?.error || 'Could not adjust coins.');
      const next = Number(res.data.balance ?? (mode === 'add' ? user.current + value : mode === 'zero' ? 0 : Math.max(0, user.current - value)));
      setUsers(current => current.map(u => (u.id === userId ? { ...u, current: next } : u)));
      setDraft(current => (current.id === userId ? { ...current, current: next } : current));
      notify('Coin balance updated atomically & logged to Firestore ledger.');
      setModal(null);
      setAmount('');
      setWarningText('');
      if (editTab === 'Activity') void loadUserHistory(userId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update coin balance.');
    } finally {
      setSaving(false);
    }
  };
  const runBulkStatus = async (nextStatus: 'Active' | 'Suspended' | 'Blocked') => {
    const targets = selectedRows.length ? selectedRows : selectedId ? [selectedId] : [];
    if (!targets.length) return;
    setSaving(true);
    try {
      for (const uid of targets) {
        await api.put('/api/admin/users/' + encodeURIComponent(uid), {
          status: nextStatus,
          reason: warningText.trim() || `Bulk ${nextStatus}`,
        });
      }
      setUsers(current => current.map(u => (targets.includes(u.id) ? { ...u, status: nextStatus } : u)));
      notify(`Updated ${targets.length} user(s) to ${nextStatus} in Firestore.`);
      setModal(null);
      setWarningText('');
      setSelectedRows([]);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Bulk action failed.');
    } finally {
      setSaving(false);
    }
  };
  const toggleBlueTick = async (userId: string) => {
    const user = users.find(item => item.id === userId);
    if (user) await persistPatch(userId, {verified:!user.verified}, 'Blue Tick updated in Firestore.');
  };
  const applyBlueTickRules = async () => {
    if (autoBlueTick) { setSaving(true); try { await Promise.all(users.map(user => persistPatch(user.id,{verified:user.level>=blueTickMinLevel},''))); notify(`Blue Tick rule saved to Firestore for ${users.length} loaded users.`); } finally { setSaving(false); } }
    else notify('Automatic Blue Tick rule disabled. Manual badges are retained.'); setBlueTickRulesOpen(false);
  };
  const toggleUserFlag = async (userId: string, key: 'party' | 'live') => {
    const user = users.find(item => item.id === userId);
    if (user) await persistPatch(userId, {[key]:!user[key]}, key + ' access updated in Firestore.');
  };
  const toggleSuspend = async (userId: string) => { const user=users.find(item=>item.id===userId); if(user) await persistPatch(userId,{status:user.status==='Suspended'?'Active':'Suspended',reason:warningText||'Admin suspension'},'Account suspension updated in Firestore.'); setModal(null); };
  const toggleBlock = async (userId:string) => { const user=users.find(item=>item.id===userId); if(user) await persistPatch(userId,{status:user.status==='Blocked'?'Active':'Blocked',reason:warningText||'Blocked by administrator'},user.status==='Blocked'?'User unblocked in Firestore.':'User blocked in Firestore.'); setModal(null); };
  const issueWarning = async (userId:string) => { setSaving(true); try { const response=await api.post('/api/admin/users/'+encodeURIComponent(userId)+'/warnings',{message:warningText}); if(!response.data?.ok) throw new Error(response.data?.error||'Warning was not saved.'); notify('Warning saved to Firestore moderation records.'); setModal(null); setWarningText(''); void loadAll(); } catch(error) { notify(error instanceof Error?error.message:'Could not issue warning.'); } finally { setSaving(false); } };
  const deleteUser = async (userId:string) => { setSaving(true); try { const response=await api.delete('/api/admin/users/'+encodeURIComponent(userId)); if(!response.data?.ok) throw new Error(response.data?.error||'User could not be removed.'); setUsers(current=>current.map(u=>u.id===userId?{...u,status:'Deleted' as const}:u)); notify('User marked Deleted in Firestore (soft delete).'); setModal(null); } catch(error) { notify(error instanceof Error?error.message:'Could not delete user.'); } finally { setSaving(false); } };
  const openAction = (type: string, user: PlatformUser) => { setSelectedId(user.id); setModal({type, userId:user.id, title:type}); setAmount(''); setWarningText(''); };
  const activeModalUser = users.find(user => user.id === modal?.userId) || selectedUser;
  const toggleRow = (id: string) => setSelectedRows(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  const toggleAll = () => setSelectedRows(selectedRows.length === filtered.length ? [] : filtered.map(user => user.id));

  const exportUsersCsv = () => {
    const headers = ['id', 'name', 'username', 'uid', 'email', 'phone', 'level', 'vip', 'coins', 'status', 'createdAt'];
    const csv = [headers.join(','), ...filtered.map(u => [u.id, u.name, u.username, u.uid, u.email, u.phone, u.level, u.vip, u.current, u.status, u.createdAt].map(v => JSON.stringify(String(v ?? ''))).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = 'alpha-mate-users.csv'; a.click(); URL.revokeObjectURL(url);
    notify(`Exported ${filtered.length} Firestore users to CSV.`);
  };

  return (
    <div className="users-page">
      <div className="users-heading">
        <div className="users-title"><div className="users-heading-icon"><Users size={23}/></div><div><h1>User Management</h1><p>Manage all live Alpha Mate app users, warnings, levels, VIP, coins, and access.</p></div></div>
        <div className="users-head-actions">
          <button className="user-outline-btn" onClick={() => void loadAll()} disabled={usersLoading}><RotateCcw size={15}/> {usersLoading ? 'Loading…' : 'Refresh'}</button>
          <button className="user-outline-btn" onClick={exportUsersCsv} disabled={!filtered.length}><Download size={16}/> Export CSV</button>
          <button className="user-outline-btn blue-tick-rule-button" onClick={() => setBlueTickRulesOpen(!blueTickRulesOpen)}><BadgeCheck size={16}/> Blue Tick Rules</button>
        </div>
      </div>

      {usersError && <div className="demo-banner"><AlertTriangle size={14}/> Firestore users could not be loaded: {usersError}</div>}
      {blueTickRulesOpen && <section className="blue-tick-rules-panel"><div className="blue-tick-rules-heading"><div><h3><BadgeCheck size={18}/> Blue Tick & Level Automation</h3><p>Manage manual verification and automatic eligibility rules.</p></div><button onClick={()=>setBlueTickRulesOpen(false)} aria-label="Close Blue Tick settings"><X size={17}/></button></div><div className="blue-tick-rule-controls"><label className="blue-tick-auto-switch"><span><b>Automatic Blue Tick by Level</b><small>Automatically apply Blue Tick when a user reaches the configured level.</small></span><button className={'user-toggle '+(autoBlueTick?'on':'')} onClick={()=>setAutoBlueTick(!autoBlueTick)} aria-label="Toggle automatic Blue Tick"><i/></button></label><label className="blue-tick-level-select">Minimum eligible level<select value={blueTickMinLevel} onChange={e=>setBlueTickMinLevel(Number(e.target.value))}>{Array.from({length:101},(_,i)=>(<option key={i} value={i}>Level {i}</option>))}</select></label><div className="blue-tick-rule-summary"><BadgeCheck size={16}/> {autoBlueTick ? `Users at Level ${blueTickMinLevel} and above will receive Blue Tick; users below this level will not.` : 'Automatic rule is OFF. Blue Tick must be managed manually for each user.'}</div><button className="user-primary-btn" disabled={saving} onClick={applyBlueTickRules}><Check size={15}/> Save & Apply Blue Tick Rule</button></div></section>}

      <div className="user-stat-grid">
        {[
          {label:'Total Users', value:(totalCount ?? users.length).toLocaleString('en-US'), icon:Users, tone:'violet'},
          {label:'Active Users', value:activeCount.toLocaleString('en-US'), icon:UserCheck, tone:'green'},
          {label:'Suspended / Blocked', value:suspendedCount.toLocaleString('en-US'), icon:Ban, tone:'red'},
          {label:'User Warnings', value:warnings.length.toLocaleString('en-US'), icon:AlertTriangle, tone:'gold'},
          {label:'VIP Users', value:vipCount.toLocaleString('en-US'), icon:Crown, tone:'pink'},
          {label:'Live / Party Enabled', value:(liveCount + partyCount).toLocaleString('en-US'), icon:Radio, tone:'purple'}
        ].map(item => { const Icon = item.icon; return <div className="user-stat-card" key={item.label}><div className={'user-stat-icon '+item.tone}><Icon size={21}/></div><div><span>{item.label}</span><strong>{item.value}</strong></div></div>; })}
      </div>

      <div className="users-workspace">
        <section className="users-main-column">
          <div className="user-tabs-row">
            <div className="user-tabs">
              {[
                ['All Users',(totalCount ?? users.length).toLocaleString('en-US')],
                ['Active',activeCount.toLocaleString('en-US')],
                ['Suspended',suspendedCount.toLocaleString('en-US')],
                ['User Warnings',warnings.length.toLocaleString('en-US')],
                ['VIP',vipCount.toLocaleString('en-US')]
              ].map(([label,count]) => <button key={label} className={tab===label?'user-tab active':'user-tab'} onClick={()=>{setTab(label);setPage(1);}}>{label} <span>({count})</span></button>)}
            </div>
            {tab !== 'User Warnings' && selectedUser.id && (
              <div className="bulk-wrap">
                <button className="user-outline-btn" onClick={()=>setModal({type:'bulk',userId:selectedRows[0]||selectedId,title:'Bulk Actions'})}>Bulk Actions <ChevronDown size={15}/></button>
              </div>
            )}
          </div>

          <div className="user-filters">
            <label className="user-search"><Search size={17}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder={tab==='User Warnings'?'Search warnings by user, UID, reason or admin...':'Search by Name, Username, UID, Email or Phone...'}/></label>
            {tab !== 'User Warnings' && (
              <>
                <select value={levelFilter} onChange={e=>{setLevelFilter(e.target.value);setPage(1);}}><option>All Levels</option><option>Level 0–9</option><option>Level 10–29</option><option>Level 30–59</option><option>Level 60–100</option></select>
                <select value={vipFilter} onChange={e=>{setVipFilter(e.target.value);setPage(1);}}><option>All VIP</option><option>No VIP</option>{Array.from({length:12},(_,i)=><option key={i}>VIP {i+1}</option>)}</select>
                <select value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPage(1);}}><option>All Status</option><option>Active</option><option>Suspended</option><option>Blocked</option></select>
              </>
            )}
            <button className="reset-user-filters" onClick={()=>{setSearch('');setLevelFilter('All Levels');setVipFilter('All VIP');setStatusFilter('All Status');setTab('All Users');}}><RotateCcw size={15}/> Reset</button>
          </div>

          {tab === 'User Warnings' ? (
            <div className="users-table-wrap">
              <table className="users-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Warning Message</th>
                    <th>Source</th>
                    <th>Issued By</th>
                    <th>Timestamp</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredWarnings.map(w => (
                    <tr key={w.id}>
                      <td>
                        <div className="user-identity-text">
                          <b>{w.userName}</b>
                          <small>{w.username ? '@' + w.username : ''} · UID: {w.uniqueId || w.userId}</small>
                        </div>
                      </td>
                      <td>{w.message || '—'}</td>
                      <td><span className="level-chip">{w.source}</span></td>
                      <td>{w.createdBy}</td>
                      <td>{w.createdAt ? new Date(w.createdAt).toLocaleString() : '—'}</td>
                      <td><span className="user-status status-suspended">{w.status}</span></td>
                    </tr>
                  ))}
                  {warningsLoading && <tr><td colSpan={6} className="users-empty">Loading user warnings from Firestore…</td></tr>}
                  {!warningsLoading && filteredWarnings.length === 0 && <tr><td colSpan={6} className="users-empty">No user warnings found in Firestore (0 records).</td></tr>}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <div className="users-table-wrap">
                <table className="users-table">
                  <thead>
                    <tr>
                      <th><input type="checkbox" checked={filtered.length>0 && selectedRows.length===filtered.length} onChange={toggleAll}/></th>
                      <th>User (Name / Username / UID)</th>
                      <th>Level</th>
                      <th>VIP</th>
                      <th>Blue Tick</th>
                      <th>Coins (Earning / Spent / Current)</th>
                      <th>Party</th>
                      <th>Live</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedUsers.map(user => <tr key={user.id} className={selectedId===user.id?'selected-user-row':''}>
                      <td><input type="checkbox" checked={selectedRows.includes(user.id)} onChange={()=>toggleRow(user.id)}/></td>
                      <td><button className="user-identity" onClick={()=>openEdit(user)}><span className="user-avatar" style={{overflow:'hidden'}}>{user.photoUrl ? <img src={user.photoUrl} alt={user.name} style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:'50%'}}/> : user.avatar}</span><span className="user-identity-text"><b>{user.name} {user.verified && <BadgeCheck size={13}/>}</b><small>{user.username ? '@'+user.username : user.email || '—'}</small><small>UID: {user.uid}{user.createdAt ? ' · Joined ' + new Date(user.createdAt).toLocaleDateString() : ''}</small></span></button></td>
                      <td><span className="level-chip">Lv. {user.level}</span></td>
                      <td><span className={'vip-chip '+(user.vip>=5?'vip-high':'')}>{user.vip>0?<><Crown size={13}/> VIP {user.vip}</>:'No VIP'}</span></td>
                      <td><button className={'blue-tick-toggle '+(user.verified?'enabled':'')} onClick={()=>toggleBlueTick(user.id)} title={user.verified?'Remove Blue Tick':'Grant Blue Tick'}><BadgeCheck size={15}/><span>{user.verified?'ON':'OFF'}</span></button></td>
                      <td><div className="coin-breakdown"><span className="coin-earned"><TrendingUp size={13}/> Earned: <b>{formatCoins(user.earned)}</b></span><span className="coin-spent"><TrendingDown size={13}/> Spent: <b>{formatCoins(user.spent)}</b></span><span className="coin-current"><Coins size={13}/> Current: <b>{formatCoins(user.current)}</b></span></div></td>
                      <td><button className={'user-toggle '+(user.party?'on':'')} onClick={()=>toggleUserFlag(user.id,'party')} aria-label="Toggle party permission"><i/></button></td>
                      <td><button className={'user-toggle '+(user.live?'on':'')} onClick={()=>toggleUserFlag(user.id,'live')} aria-label="Toggle live permission"><i/></button></td>
                      <td><span className={'user-status '+(user.status==='Active'?'status-active':user.status==='Blocked'?'status-blocked':user.status==='Deleted'?'status-deleted':'status-suspended')}>{user.status}</span></td>
                      <td><div className="user-row-actions"><button title="Edit details" onClick={()=>openEdit(user)}><Pencil size={15}/></button><button title="Issue warning" onClick={()=>openAction('Issue Warning',user)}><AlertTriangle size={15}/></button><button title={user.status==='Active'?'Suspend user':'Reactivate user'} onClick={()=>openAction(user.status==='Active'?'Suspend User':'Reactivate User',user)}><Ban size={15}/></button><button title="More actions" onClick={()=>openAction('More Actions',user)}><MoreHorizontal size={16}/></button></div></td>
                    </tr>)}
                    {usersLoading && users.length===0 && <tr><td colSpan={10} className="users-empty">Loading Alpha Mate users from Firestore…</td></tr>}
                    {!usersLoading && filtered.length===0 && <tr><td colSpan={10} className="users-empty">No users match the selected filter ({users.length} total loaded).</td></tr>}
                  </tbody>
                </table>
              </div>

              <div className="users-pagination"><span>Showing {filtered.length ? (page-1)*rowsPerPage+1 : 0} – {Math.min(page*rowsPerPage, filtered.length)} of {filtered.length.toLocaleString()} loaded records · {totalCount === null ? 'total count loading' : totalCount.toLocaleString() + ' total users'}</span><div className="page-buttons"><button onClick={()=>setPage(Math.max(1,page-1))} disabled={page===1}><ChevronLeft size={16}/></button>{Array.from({length:pageCount},(_,i)=>i+1).slice(Math.max(0,Math.min(page-3,pageCount-5)),Math.max(5,Math.min(page-3,pageCount-5))+5).map(p=><button key={p} className={page===p?'current-page':''} onClick={()=>setPage(p)}>{p}</button>)}<button onClick={()=>setPage(Math.min(pageCount,page+1))} disabled={page===pageCount}><ChevronRight size={16}/></button></div><label>Rows per page <select value={rowsPerPage} onChange={e=>{setRowsPerPage(Number(e.target.value));setPage(1);}}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label></div>
            </>
          )}
        </section>

        <aside className="user-editor">
          <div className="user-editor-header"><h2>Edit User Details</h2>{selectedUser.id && <button onClick={()=>openEdit(selectedUser)} aria-label="Refresh selected user"><RotateCcw size={15}/></button>}</div>
          {selectedUser.id ? (
            <>
              <div className="selected-user-summary"><div className="user-avatar large" style={{overflow:'hidden'}}>{selectedUser.photoUrl ? <img src={selectedUser.photoUrl} alt={selectedUser.name} style={{width:'100%',height:'100%',objectFit:'cover',borderRadius:'50%'}}/> : selectedUser.avatar}</div><div className="selected-user-meta"><strong>{selectedUser.name} {selectedUser.verified && <BadgeCheck size={14}/>}</strong><span>{selectedUser.username ? '@'+selectedUser.username : selectedUser.email || '—'}</span><small>UID: {selectedUser.uid}{selectedUser.createdAt ? ' · Joined ' + new Date(selectedUser.createdAt).toLocaleDateString() : ''}</small></div><span className={'user-status '+(selectedUser.status==='Active'?'status-active':selectedUser.status==='Blocked'?'status-blocked':'status-suspended')}>{selectedUser.status}</span></div>
              <div className="editor-tabs">{['Profile','Coins','Level & VIP','Activity','Actions'].map(item=><button key={item} className={editTab===item?'active':''} onClick={()=>{setEditTab(item);setDraft({...selectedUser});}}>{item}</button>)}</div>

              {editTab==='Profile' && <div className="editor-fields">
                <label>Full Name<input value={draft.id===selectedUser.id?draft.name:selectedUser.name} onChange={e=>updateDraft('name',e.target.value)}/></label>
                <label>Username<div className="input-prefix"><span>@</span><input value={draft.username} onChange={e=>updateDraft('username',e.target.value)}/></div></label>
                <label>Email<div className="input-prefix"><Mail size={15}/><input type="email" value={draft.email} onChange={e=>updateDraft('email',e.target.value)}/></div></label>
                <label>Phone Number<div className="input-prefix"><Phone size={15}/><input value={draft.phone} onChange={e=>updateDraft('phone',e.target.value)}/></div></label>
                <div className="field-hint">Registered: {selectedUser.createdAt ? new Date(selectedUser.createdAt).toLocaleString() : 'Not recorded'} · Last seen: {selectedUser.lastSeenAt ? new Date(selectedUser.lastSeenAt).toLocaleString() : '—'}</div>
                <div className="blue-tick-editor-row"><div><b><BadgeCheck size={15}/> Verified Blue Tick</b><small>Manually grant or remove the blue verification badge.</small></div><button className={'user-toggle '+(draft.verified?'on':'')} onClick={()=>updateDraft('verified',!draft.verified)}><i/></button></div>
              </div>}

              {editTab==='Coins' && <div className="editor-fields coin-editor-fields">
                <div className="coin-balance-box"><span>Current coin balance</span><strong>{formatCoins(selectedUser.current)}</strong></div>
                <label>Earned Coins<input value={formatCoins(draft.earned)} readOnly/></label><label>Spent Coins<input value={formatCoins(draft.spent)} readOnly/></label>
                <label>Current Balance<input type="number" value={draft.current} onChange={e=>updateDraft('current',Number(e.target.value))}/></label>
                <p className="field-hint">Earned and spent totals are read-only ledger totals. Use Quick Actions below for atomic ledger-tracked coin additions or deductions.</p>
              </div>}

              {editTab==='Level & VIP' && <div className="editor-fields">
                <label>Level<select value={draft.level} onChange={e=>updateDraft('level',Number(e.target.value))}>{Array.from({length:101},(_,i)=><option key={i} value={i}>Level {i}</option>)}</select></label>
                <label>VIP Status<select value={draft.vip} onChange={e=>updateDraft('vip',Number(e.target.value))}><option value={0}>No VIP</option>{Array.from({length:12},(_,i)=><option key={i} value={i+1}>VIP {i+1}</option>)}</select></label>
                <p className="field-hint">Changes to Level (0–100) and VIP (1–12) save directly to this user's Firestore document.</p>
              </div>}

              {editTab==='Activity' && <div className="editor-fields" style={{maxHeight:'340px',overflowY:'auto'}}>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                  <b style={{fontSize:'12px',letterSpacing:'0.04em',textTransform:'uppercase',opacity:0.75}}>Live Firestore Activity History</b>
                  <button className="user-outline-btn" style={{padding:'4px 8px',fontSize:'12px'}} onClick={()=>void loadUserHistory(selectedUser.id)} disabled={historyLoading}><RotateCcw size={13}/></button>
                </div>
                {historyLoading ? (
                  <p className="field-hint">Loading transactions, warnings & device history…</p>
                ) : (
                  <>
                    <div>
                      <small style={{fontWeight:600,opacity:0.8}}>Coin Transactions ({historyData.transactions.length})</small>
                      {historyData.transactions.length === 0 ? <p className="field-hint">No coin transactions recorded.</p> : historyData.transactions.slice(0, 8).map(t => (
                        <div key={t.id} style={{padding:'6px 8px',marginTop:'4px',borderRadius:'8px',background:'rgba(255,255,255,0.03)',fontSize:'12px'}}>
                          <b>{t.type}</b> · {formatCoins(t.amount)} coins ({formatCoins(t.balanceBefore)} → {formatCoins(t.balanceAfter)})
                          <div style={{opacity:0.65}}>{t.reason || '—'} · {t.createdAt ? new Date(t.createdAt).toLocaleString() : ''}</div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <small style={{fontWeight:600,opacity:0.8}}>Warnings ({historyData.warnings.length})</small>
                      {historyData.warnings.length === 0 ? <p className="field-hint">No warnings issued.</p> : historyData.warnings.slice(0, 5).map(w => (
                        <div key={w.id} style={{padding:'6px 8px',marginTop:'4px',borderRadius:'8px',background:'rgba(245,158,11,0.08)',fontSize:'12px'}}>
                          <b>{w.message}</b>
                          <div style={{opacity:0.65}}>By {w.createdBy || 'Admin'} · {w.createdAt ? new Date(w.createdAt).toLocaleString() : ''}</div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <small style={{fontWeight:600,opacity:0.8}}>Device Sessions ({historyData.deviceSessions.length})</small>
                      {historyData.deviceSessions.length === 0 ? <p className="field-hint">No device sessions logged yet.</p> : historyData.deviceSessions.slice(0, 5).map(d => (
                        <div key={d.id} style={{padding:'6px 8px',marginTop:'4px',borderRadius:'8px',background:'rgba(255,255,255,0.03)',fontSize:'12px'}}>
                          <b>{d.deviceModel || d.deviceId}</b> {d.isLocked ? '· 🔒 Locked' : ''}
                          <div style={{opacity:0.65}}>IP: {d.ipAddress || '—'}{d.location ? ` · ${d.location}` : ''}</div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <small style={{fontWeight:600,opacity:0.8}}>Admin Audit Trail ({historyData.audit.length})</small>
                      {historyData.audit.length === 0 ? <p className="field-hint">No admin audit entries yet.</p> : historyData.audit.slice(0, 5).map(a => (
                        <div key={a.id} style={{padding:'6px 8px',marginTop:'4px',borderRadius:'8px',background:'rgba(255,255,255,0.03)',fontSize:'12px'}}>
                          <b>{a.action}</b> · {a.description}
                          <div style={{opacity:0.65}}>{a.createdBy} · {a.createdAt ? new Date(a.createdAt).toLocaleString() : ''}</div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>}

              {editTab==='Actions' && <div className="editor-fields">
                <div className="action-setting-row"><span>Party access</span><button className={'user-toggle '+(draft.party?'on':'')} onClick={()=>updateDraft('party',!draft.party)}><i/></button></div>
                <div className="action-setting-row"><span>Live access</span><button className={'user-toggle '+(draft.live?'on':'')} onClick={()=>updateDraft('live',!draft.live)}><i/></button></div>
                <button className="user-outline-btn full" onClick={()=>openAction('Issue Warning',selectedUser)}><AlertTriangle size={15}/> Issue Warning</button>
                <button className="user-danger-btn full" onClick={()=>openAction(selectedUser.status==='Suspended'?'Reactivate User':'Suspend User',selectedUser)}><Ban size={15}/> {selectedUser.status==='Suspended'?'Reactivate Account':'Suspend Account'}</button>
                <button className="user-danger-btn full" onClick={()=>openAction(selectedUser.status==='Blocked'?'Unblock User':'Block User',selectedUser)}><Ban size={15}/> {selectedUser.status==='Blocked'?'Unblock ID':'Block ID'}</button>
              </div>}

              <div className="editor-quick-title">Quick Actions</div>
              <div className="editor-quick-grid">
                <button onClick={()=>openAction('Add Coins',selectedUser)}><span className="quick-add"><Plus size={18}/></span>Add Coins</button>
                <button onClick={()=>openAction('Minus Coins',selectedUser)}><span className="quick-minus"><Minus size={18}/></span>Minus Coins</button>
                <button onClick={()=>openAction('Set Coins to Zero',selectedUser)}><span className="quick-coin"><Coins size={18}/></span>Set to Zero</button>
                <button onClick={()=>openAction('Issue Warning',selectedUser)}><span className="quick-warn"><AlertTriangle size={18}/></span>Warning</button>
                <button onClick={()=>openAction('Suspend User',selectedUser)}><span className="quick-suspend"><Ban size={18}/></span>Suspend User</button>
                <button onClick={()=>openAction('Delete User',selectedUser)}><span className="quick-delete"><Trash2 size={18}/></span>Delete User</button>
              </div>
              <div className="editor-footer"><button className="user-outline-btn" onClick={()=>{setDraft({...selectedUser});notify('Unsaved edits discarded.');}}>Cancel</button><button className="user-primary-btn" onClick={saveDraft} disabled={saving}><Check size={15}/> {saving ? 'Saving…' : 'Save Changes'}</button></div>
            </>
          ) : (
            <div className="users-empty">{usersLoading ? 'Loading users…' : 'Select a user from the table to view or edit their live Firestore profile.'}</div>
          )}
        </aside>
      </div>

      {modal && <div className="user-modal-backdrop" onClick={()=>setModal(null)}><div className="user-action-modal" onClick={e=>e.stopPropagation()}>
        <button className="user-modal-close" onClick={()=>setModal(null)}><X size={18}/></button>
        <div className="user-modal-icon"><Shield size={22}/></div>
        <h3>{modal.title}</h3>
        {modal.type==='bulk' ? (
          <p>Selected rows: <b>{selectedRows.length || 1} user(s)</b></p>
        ) : (
          <p>Selected user: <b>{activeModalUser.name}</b> · UID {activeModalUser.uid}</p>
        )}
        {modal.type==='Add Coins' || modal.type==='Minus Coins' ? <><label>Coin amount<input type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Enter coin amount"/></label><label>Reason (audit log)<input value={warningText} onChange={e=>setWarningText(e.target.value)} placeholder="Optional reason for coin ledger"/></label><button className="user-primary-btn full" disabled={saving || !amount || Number(amount)<=0} onClick={()=>void adjustCoins(activeModalUser.id,modal.type==='Add Coins'?'add':'minus',Number(amount))}>{saving ? 'Processing…' : `Confirm ${modal.type}`}</button></> :
        modal.type==='Set Coins to Zero' ? <><p>This will reset the selected user's Firestore balance to zero and write an atomic ledger entry.</p><label>Reason (audit log)<input value={warningText} onChange={e=>setWarningText(e.target.value)} placeholder="Reason for resetting balance"/></label><button className="user-danger-btn full" disabled={saving} onClick={()=>void adjustCoins(activeModalUser.id,'zero',0)}>{saving ? 'Processing…' : 'Confirm Set to Zero'}</button></> :
        modal.type==='Issue Warning' ? <><label>Warning message<textarea value={warningText} onChange={e=>setWarningText(e.target.value)} placeholder="Enter the reason for this warning..."/></label><button className="user-primary-btn full" disabled={saving || !warningText.trim()} onClick={()=>void issueWarning(activeModalUser.id)}>{saving ? 'Saving…' : 'Issue Warning'}</button></> :
        modal.type==='Suspend User' || modal.type==='Reactivate User' ? <><label>Reason (optional)<textarea value={warningText} onChange={e=>setWarningText(e.target.value)}/></label><p>This action will be saved to the selected user's Firestore record.</p><button className="user-danger-btn full" disabled={saving} onClick={()=>void toggleSuspend(activeModalUser.id)}>{saving ? 'Saving…' : `Confirm ${modal.type}`}</button></> :
        modal.type==='Block User' || modal.type==='Unblock User' ? <><label>Reason (optional)<textarea value={warningText} onChange={e=>setWarningText(e.target.value)}/></label><p>This updates the user's blocked state directly in Firestore.</p><button className="user-danger-btn full" disabled={saving} onClick={()=>void toggleBlock(activeModalUser.id)}>{saving ? 'Saving…' : `Confirm ${modal.type}`}</button></> :
        modal.type==='Delete User' ? <><p>This marks the account Deleted and inactive in Firestore. The record is retained for audit.</p><button className="user-danger-btn full" disabled={saving} onClick={()=>void deleteUser(activeModalUser.id)}>{saving ? 'Deleting…' : 'Confirm Delete (Soft)'}</button></> :
        modal.type==='bulk' ? <><label>Reason for bulk action (optional)<input value={warningText} onChange={e=>setWarningText(e.target.value)} placeholder="Admin bulk moderation reason"/></label><div className="bulk-action-list"><button disabled={saving} onClick={()=>void runBulkStatus('Active')}>Reactivate Selected ({selectedRows.length || 1})</button><button disabled={saving} onClick={()=>void runBulkStatus('Suspended')}>Suspend Selected ({selectedRows.length || 1})</button><button disabled={saving} onClick={()=>void runBulkStatus('Blocked')}>Block Selected ({selectedRows.length || 1})</button></div><button className="user-outline-btn full" onClick={()=>setModal(null)}>Close</button></> :
        <><div className="bulk-action-list"><button onClick={()=>{setModal({type:'Issue Warning',userId:activeModalUser.id,title:'Issue Warning'});}}>Issue warning</button><button onClick={()=>{setModal({type:activeModalUser.status==='Active'?'Suspend User':'Reactivate User',userId:activeModalUser.id,title:activeModalUser.status==='Active'?'Suspend User':'Reactivate User'});}}> {activeModalUser.status==='Active'?'Suspend account':'Reactivate account'}</button><button onClick={()=>{setModal({type:activeModalUser.status==='Blocked'?'Unblock User':'Block User',userId:activeModalUser.id,title:activeModalUser.status==='Blocked'?'Unblock User':'Block User'});}}>{activeModalUser.status==='Blocked'?'Unblock user':'Block user'}</button><button onClick={()=>{setModal({type:'Add Coins',userId:activeModalUser.id,title:'Add Coins'});}}>Adjust coins</button><button onClick={()=>{setModal(null);setEditTab('Activity');}}>View activity history</button></div><button className="user-outline-btn full" onClick={()=>setModal(null)}>Close</button></>}
      </div></div>}
      {toast && <div className="user-toast"><CheckCircle size={16}/>{toast}</div>}
    </div>
  );
}

function AdminWorkspace() {
  const [activeNav, setActiveNav] = useState('Dashboard');
  const [accessRole, setAccessRole] = useState(() =>
    (auth.currentUser?.email || '').toLowerCase() === 'alphamateapp@gmail.com' ? 'Super Admin' : 'Admin',
  );
  const [allowedModules, setAllowedModules] = useState<string[]>(() =>
    (auth.currentUser?.email || '').toLowerCase() === 'alphamateapp@gmail.com'
      ? navItems.map(item => item.label)
      : navItems.filter(i => !['Admin & Staff Management', 'Roles & Permissions'].includes(i.label)).map(i => i.label),
  );
  const handleAccessChange = (role: string, permissions: string[]) => {
    setAccessRole(role);
    setAllowedModules(role === 'Super Admin' ? navItems.map(item => item.label) : permissions);
  };
  const [expanded, setExpanded] = useState<string[]>(['User Management']);
  const [query, setQuery] = useState('');
  const [range, setRange] = useState('Last 7 Days');
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [dashLoading, setDashLoading] = useState(true);
  const [dashError, setDashError] = useState('');
  const [dashboard, setDashboard] = useState<DashboardData>({
    totalUsers: 0,
    liveUsers: 0,
    partyRooms: 0,
    liveSessions: 0,
    reels: 0,
    reportedReels: 0,
    totalCoins: 0,
    vipUsers: 0,
    hostUsers: 0,
    agencyUsers: 0,
    regularUsers: 0,
    giftsSent: 0,
    coinsPurchased: 0,
    agenciesCount: 0,
    pendingAgencyRequests: 0,
    topAgencies: [],
    recentEvents: [],
    growthSeries: [],
  });

  useEffect(() => {
    let active = true;
    api
      .get('/api/admin/access')
      .then(res => {
        if (!active) return;
        const d = res.data as { isOwner?: boolean; role?: string; visibleMenus?: string[] };
        if (d.isOwner) {
          setAccessRole('Super Admin');
          setAllowedModules(navItems.map(i => i.label));
        } else {
          setAccessRole(d.role || 'Sub Admin');
          if (Array.isArray(d.visibleMenus) && d.visibleMenus.length > 0) {
            setAllowedModules(d.visibleMenus);
          }
        }
      })
      .catch(() => {
        // Keep safe defaults computed from current email
      });
    return () => {
      active = false;
    };
  }, []);

  const loadDashboard = async (silent = false) => {
    if (!silent) setDashLoading(true);
    setDashError('');
    try {
      const rangeCode = range === 'Today' ? '1d' : range === 'Last 30 Days' || range === 'This Month' ? '30d' : '7d';
      const response = await api.get<DashboardData>(`/api/admin/dashboard?range=${rangeCode}`);
      const d = response.data;
      setDashboard({
        totalUsers: Number(d.totalUsers || 0),
        liveUsers: Number(d.liveUsers || 0),
        partyRooms: Number(d.partyRooms || 0),
        liveSessions: Number(d.liveSessions || 0),
        reels: Number(d.reels || 0),
        reportedReels: Number(d.reportedReels || 0),
        totalCoins: Number(d.totalCoins || 0),
        vipUsers: Number(d.vipUsers || 0),
        hostUsers: Number(d.hostUsers || 0),
        agencyUsers: Number(d.agencyUsers || 0),
        regularUsers: Number(d.regularUsers ?? Math.max(0, Number(d.totalUsers || 0) - Number(d.vipUsers || 0))),
        giftsSent: Number(d.giftsSent || 0),
        coinsPurchased: Number(d.coinsPurchased || 0),
        agenciesCount: Number(d.agenciesCount || 0),
        pendingAgencyRequests: Number(d.pendingAgencyRequests || 0),
        topAgencies: Array.isArray(d.topAgencies) ? d.topAgencies : [],
        recentEvents: Array.isArray(d.recentEvents) ? d.recentEvents : [],
        growthSeries: Array.isArray(d.growthSeries) ? d.growthSeries : [],
      });
    } catch (err: any) {
      setDashError(err?.message || 'Unable to load dashboard metrics from Firestore.');
    } finally {
      if (!silent) setDashLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(() => {
      if (activeNav === 'Dashboard') void loadDashboard(true);
    }, 25000);
    return () => window.clearInterval(timer);
  }, [range, activeNav]);

  const liveNotifications = useMemo(() => {
    const items: string[] = [];
    if (dashboard.pendingAgencyRequests > 0) items.push(`${dashboard.pendingAgencyRequests} pending agency request(s) awaiting review`);
    if (dashboard.reportedReels > 0) items.push(`${dashboard.reportedReels} reported reel(s) flagged for review`);
    if (dashboard.partyRooms + dashboard.liveSessions > 0) items.push(`${dashboard.partyRooms + dashboard.liveSessions} active live/party room(s) running now`);
    return items;
  }, [dashboard]);

  const filteredActivities = useMemo(
    () =>
      dashboard.recentEvents.filter(item =>
        (item.title + ' ' + item.detail)
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [dashboard.recentEvents, query]
  );

  const liveStats = useMemo(
    () => [
      { label: 'Total Users', value: dashboard.totalUsers.toLocaleString('en-US'), sub: 'Live Firestore users', icon: Users, tone: 'violet' },
      { label: 'Live Users', value: dashboard.liveUsers.toLocaleString('en-US'), sub: 'Active viewers & hosts', icon: Radio, tone: 'pink' },
      { label: 'Party Rooms', value: dashboard.partyRooms.toLocaleString('en-US'), sub: 'Active rooms', icon: Users, tone: 'purple' },
      { label: 'Reels / Moments', value: dashboard.reels.toLocaleString('en-US'), sub: 'Uploaded reels', icon: PlaySquare, tone: 'blue' },
      { label: 'Total Coins Circulated', value: dashboard.totalCoins.toLocaleString('en-US'), sub: 'User wallets total', icon: Coins, tone: 'gold' },
      { label: 'VIP Users', value: dashboard.vipUsers.toLocaleString('en-US'), sub: 'Active VIP tier', icon: Crown, tone: 'gold' },
    ],
    [dashboard]
  );

  const selectNav = (label: string) => {
    setActiveNav(label);
    setMobileMenu(false);
  };

  const toggleExpand = (label: string) => {
    setExpanded(current =>
      current.includes(label)
        ? current.filter(item => item !== label)
        : [...current, label]
    );
    setActiveNav(label);
  };

  const signedInEmail = auth.currentUser?.email || 'Admin';

  return (
    <div className="admin-shell">
      <aside className={`sidebar ${mobileMenu ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <img className="brand-logo" src={BRAND_ICON} alt="Alpha Mate official logo" />
          <div>
            <div className="brand-name">Alpha Mate</div>
            <div className="brand-sub">App Administration</div>
          </div>
          <button
            className="mobile-close icon-button"
            onClick={() => setMobileMenu(false)}
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>
        <nav className="side-nav" aria-label="Administration navigation">
          {navItems.filter(item => item.label === 'Dashboard' || (accessRole === 'Super Admin' || allowedModules.includes(item.label))).map(item => {
            const Icon = item.icon;
            const isActive = activeNav === item.label;
            const hasActiveChild = Boolean(item.children?.includes(activeNav));
            const isExpanded = expanded.includes(item.label);
            return (
              <div className="nav-group" key={item.label}>
                <button
                  className={`nav-item ${isActive ? 'active' : hasActiveChild ? 'parent-active' : ''}`}
                  onClick={() =>
                    item.children
                      ? toggleExpand(item.label)
                      : selectNav(item.label)
                  }
                >
                  <Icon size={18} strokeWidth={2.1} />
                  <span>{item.label}</span>
                  {item.children ? (
                    <ChevronRight
                      className={isExpanded ? 'chevron expanded' : 'chevron'}
                      size={15}                    />
                  ) : null}
                </button>
                {item.children && isExpanded && (
                  <div className="sub-nav">
                    {item.children.map(child => (
                      <button
                        key={child}
                        className={
                          activeNav === child ? 'sub-item selected' : 'sub-item'
                        }
                        onClick={() => selectNav(child)}
                      >
                        {child}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <button className="sidebar-logout" onClick={() => { void signOut(auth); }}><LogOut size={15}/> Logout</button>
          <div className="sidebar-secure-line"><div className="secure-dot" /> Secure Admin Workspace <span>v1.0</span></div>
        </div>
      </aside>

      {mobileMenu && (
        <button
          className="mobile-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileMenu(false)}
        />
      )}
      <main className="main-area">
        <header className="topbar">
          <button
            className="mobile-menu icon-button"
            onClick={() => setMobileMenu(true)}
            aria-label="Open menu"
          >
            <Menu size={21} />
          </button>
          <div className="top-title">
            <img className="topbar-brand-logo" src={BRAND_ICON} alt="Alpha Mate official logo" />
            <span>
              Alpha Mate <b>App Administration</b>
            </span>
          </div>
          <div className="top-actions">
            <label className="global-search">
              <Search size={17} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search activity, agencies..."
              />
            </label>
            <div className="popover-wrap">
              <button
                className="icon-button notification-button"
                onClick={() => {
                  setShowNotifications(!showNotifications);
                  setShowProfile(false);
                }}
                aria-label="Notifications"
              >
                <Bell size={20} />
                {liveNotifications.length > 0 && <i />}
              </button>
              {showNotifications && (
                <div className="popover">
                  <strong>Live Alerts</strong>
                  <p>{liveNotifications.length ? `${liveNotifications.length} active platform alert(s)` : 'All clear — no pending alerts'}</p>
                  {liveNotifications.map(note => (
                    <div className="popover-line" key={note}>
                      {note}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="popover-wrap">
              <button
                className="profile-trigger"
                onClick={() => {
                  setShowProfile(!showProfile);
                  setShowNotifications(false);
                }}
              >
                <span className="avatar-admin">
                  <img src={BRAND_ICON} alt="Alpha Mate Admin" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
                </span>
                <span>{accessRole === 'Super Admin' ? 'Super Admin' : accessRole}</span>
                <ChevronDown size={15} />
              </button>
              {showProfile && (
                <div className="popover profile-popover">
                  <strong>Alpha Mate Admin</strong>
                  <p>Signed in as {signedInEmail}</p>
                  <button onClick={() => { setShowProfile(false); selectNav('App Settings'); }}>
                    App settings
                  </button>
                  <button
                    onClick={async () => {
                      await auth.signOut();
                      window.location.reload();
                    }}
                  >
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {(() => {
          const parentModule = navItems.find(item => item.label === activeNav || item.children?.includes(activeNav))?.label || activeNav;
          const isAllowed = activeNav === 'Dashboard' || accessRole === 'Super Admin' || allowedModules.includes(activeNav) || allowedModules.includes(parentModule);
          if (!isAllowed) {
            return (
              <div className="module-placeholder">
                <div className="placeholder-icon"><LockKeyhole size={28}/></div>
                <span className="eyebrow">ACCESS RESTRICTED</span>
                <h1>Permission Required</h1>
                <p>Your current account does not have permission to open {activeNav}. Contact the administrator to request access.</p>
                <div className="placeholder-note"><LockKeyhole size={17}/> This module is locked for the selected role.</div>
              </div>
            );
          }
          if (activeNav === 'App Settings') return <AppSettings />;
          if (activeNav === 'Audit Logs') return <AuditLogs />;
          if (activeNav === 'Admin & Staff Management' || activeNav === 'Roles & Permissions') {
            return <StaffAccessManagement section={activeNav} onAccessChange={handleAccessChange} />;
          }
          if (['Coin Seller Agencies','Host Agencies','Agency Requests','Host Leave Requests','Agency Management'].includes(activeNav)) {
            return <AgencyManagement section={activeNav} />;
          }
          if (['Support Inbox', 'Contact Settings', 'Support & Complaints'].includes(activeNav)) {
            return <SupportManagement section={activeNav} />;
          }
          if (['Transactions', 'Transactions & Payments'].includes(activeNav)) {
            return <TransactionManagement />;
          }
          if (['Coins & Wallet', 'Coin Packages'].includes(activeNav)) {
            return <CoinWalletManagement section={activeNav} />;
          }
          if (['VIP & Level Management', 'VIP 1–12', 'Level 0–100', 'Badge Configuration', 'VIP Plans'].includes(activeNav)) {
            return <VipLevelManagement section={activeNav} />;
          }
          if (['Gift Management', 'Gift Categories', 'All Gifts', 'Add New Gift'].includes(activeNav)) {
            return <GiftManagement section={activeNav} />;
          }
          if (['Store Management','Store Items','Gift Store','Frame Management','Entry Effects','Tag Management','Event Store','Packages & Bundles','Promotions'].includes(activeNav)) {
            return <StoreManagement section={activeNav} />;
          }
          if (['Reels / Moments', 'All Reels', 'Reported Reels', 'Upload Restrictions'].includes(activeNav)) {
            return <ReelsMomentsManagement section={activeNav} />;
          }
          if (['User Management', 'All Users', 'User Warnings', 'Suspended Users'].includes(activeNav)) {
            return <UserManagement section={activeNav} />;
          }
          if (['Live & Party Management', 'Active Live Sessions', 'Party Rooms', 'PK & Team Matches', 'Room & Live History'].includes(activeNav)) {
            return <LiveManagement section={activeNav} />;
          }
          if (activeNav === 'Device, IP & Location Security') return <DeviceSecurity />;
          if (activeNav === 'Moderator Management') return <ModeratorManagement />;
          return (
          <div className="page-content">
            <div className="page-heading">
              <div className="heading-left">
                <div className="heading-icon">
                  <LayoutDashboard size={23} />
                </div>
                <div>
                  <h1>Dashboard</h1>
                  <p>Live Alpha Mate overview connected to Firestore</p>
                </div>
              </div>
              <div className="range-select">
                <CalendarDays size={16} />
                <select
                  value={range}
                  onChange={e => setRange(e.target.value)}
                  aria-label="Date range"
                >
                  <option>Today</option>
                  <option>Last 7 Days</option>
                  <option>Last 30 Days</option>
                  <option>This Month</option>
                </select>
                <ChevronDown size={15} />
              </div>
            </div>

            {dashError && (
              <div className="demo-banner">
                <AlertTriangle size={14} /> {dashError}
              </div>
            )}

            <section className="stats-grid" aria-label="Platform statistics">
              {liveStats.map(stat => {
                const Icon = stat.icon;
                return (
                  <article className="stat-card" key={stat.label}>
                    <div className={`stat-icon ${stat.tone}`}>
                      <Icon size={23} />
                    </div>
                    <div className="stat-copy">
                      <span>{stat.label}</span>
                      <strong>{dashLoading ? '…' : stat.value}</strong>
                      <small>
                        <ArrowUpRight size={13} /> <em>{stat.sub}</em>
                      </small>
                    </div>
                  </article>
                );
              })}
            </section>

            <section className="dashboard-grid">
              <article className="panel growth-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <TrendingUp size={18} /> User Growth
                    </h2>
                    <p>Live registrations from Firestore users</p>
                  </div>
                  <button
                    className="more-button"
                    aria-label="Refresh dashboard"
                    onClick={() => void loadDashboard()}
                  >
                    <RotateCcw size={17} />
                  </button>
                </div>
                <div className="chart-legend">
                  <span>
                    <i className="legend-dot purple-dot" /> Total users: {dashboard.totalUsers.toLocaleString('en-US')}
                  </span>
                  <span>
                    <i className="legend-dot pink-dot" /> Daily signups
                  </span>
                </div>
                {(() => {
                  const series = dashboard.growthSeries;
                  const maxVal = Math.max(1, ...series.map(p => p.count));
                  const points = series.length
                    ? series.map((p, idx) => {
                        const x = series.length === 1 ? 320 : 20 + (idx * 610) / (series.length - 1);
                        const y = 190 - (p.count / maxVal) * 155;
                        return { ...p, x, y };
                      })
                    : [];
                  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
                  const areaPath = points.length
                    ? `${linePath} L${points[points.length - 1].x.toFixed(1)} 200 L${points[0].x.toFixed(1)} 200 Z`
                    : '';
                  return (
                    <div className="chart-wrap">
                      <div className="y-labels">
                        <span>{maxVal}</span>
                        <span>{Math.round(maxVal * 0.75)}</span>
                        <span>{Math.round(maxVal * 0.5)}</span>
                        <span>{Math.round(maxVal * 0.25)}</span>
                        <span>0</span>
                      </div>
                      {points.length > 0 ? (
                        <svg className="growth-chart" viewBox="0 0 660 220" role="img" aria-label="Live user registrations chart">
                          <defs>
                            <linearGradient id="areaFill" x1="0" x2="0" y1="0" y2="1">
                              <stop offset="0%" stopColor="#a855f7" stopOpacity=".38" />
                              <stop offset="100%" stopColor="#a855f7" stopOpacity=".015" />
                            </linearGradient>
                            <linearGradient id="lineFill" x1="0" x2="1">
                              <stop offset="0%" stopColor="#9b5cff" />
                              <stop offset="100%" stopColor="#e45be8" />
                            </linearGradient>
                          </defs>
                          {[20, 65, 110, 155, 200].map(y => (
                            <line key={y} x1="8" y1={y} x2="650" y2={y} className="grid-line" />
                          ))}
                          {areaPath && <path d={areaPath} fill="url(#areaFill)" />}
                          {linePath && <path d={linePath} fill="none" stroke="url(#lineFill)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />}
                          {points.map(p => (
                            <circle key={p.date} cx={p.x} cy={p.y} r="5" fill="#f0c8ff" stroke="#9b5cff" strokeWidth="3" />
                          ))}
                        </svg>
                      ) : (
                        <div className="empty-state" style={{ padding: '56px 16px' }}>
                          {dashLoading ? 'Loading registration history…' : 'No user creation timestamps recorded in Firestore yet.'}
                        </div>
                      )}
                      <div className="x-labels">
                        {points.map(p => (
                          <span key={p.date}>{p.date.slice(5)}</span>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </article>

              <article className="panel distribution-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <Users size={18} /> User Distribution
                    </h2>
                    <p>Live audience breakdown</p>
                  </div>
                </div>
                {(() => {
                  const total = Math.max(1, dashboard.totalUsers);
                  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`;
                  return (
                    <div className="distribution-content">
                      <div className="donut">
                        <div>
                          <strong>{dashboard.totalUsers.toLocaleString('en-US')}</strong>
                          <span>Total Users</span>
                        </div>
                      </div>
                      <div className="distribution-legend">
                        <div>
                          <i className="d-purple" />
                          <span>Regular Users</span>
                          <b>{pct(dashboard.regularUsers)}</b>
                        </div>
                        <div>
                          <i className="d-yellow" />
                          <span>VIP Users</span>
                          <b>{pct(dashboard.vipUsers)}</b>
                        </div>
                        <div>
                          <i className="d-blue" />
                          <span>Hosts / Broadcasters</span>
                          <b>{pct(dashboard.hostUsers)}</b>
                        </div>
                        <div>
                          <i className="d-pink" />
                          <span>Agency Users</span>
                          <b>{pct(dashboard.agencyUsers)}</b>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </article>

              <article className="panel activity-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <Zap size={18} /> Platform Activity{' '}
                      <span className="today-pill">Live</span>
                    </h2>
                    <p>Real-time Firestore snapshot</p>
                  </div>
                </div>
                <div className="activity-metrics">
                  <div>
                    <span className="mini-icon green">
                      <Radio size={16} />
                    </span>
                    <span>Live Sessions</span>
                    <b>{dashboard.liveSessions.toLocaleString('en-US')}</b>
                  </div>
                  <div>
                    <span className="mini-icon purple">
                      <Users size={16} />
                    </span>
                    <span>Active Party Rooms</span>
                    <b>{dashboard.partyRooms.toLocaleString('en-US')}</b>
                  </div>
                  <div>
                    <span className="mini-icon blue">
                      <Video size={16} />
                    </span>
                    <span>Reels Uploaded</span>
                    <b>{dashboard.reels.toLocaleString('en-US')}</b>
                  </div>
                  <div>
                    <span className="mini-icon pink">
                      <Gift size={16} />
                    </span>
                    <span>Gift Transactions</span>
                    <b>{dashboard.giftsSent.toLocaleString('en-US')}</b>
                  </div>
                  <div>
                    <span className="mini-icon gold">
                      <Coins size={16} />
                    </span>
                    <span>Coins Transacted</span>
                    <b>{dashboard.coinsPurchased.toLocaleString('en-US')}</b>
                  </div>
                </div>
              </article>
            </section>

            <section className="bottom-grid">
              <article className="panel recent-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <Activity size={18} /> Recent Activities
                    </h2>
                    <p>Latest live events from Firestore</p>
                  </div>
                  <button className="text-link" onClick={() => selectNav('Audit Logs')}>
                    View All <ChevronRight size={14} />
                  </button>
                </div>
                <div className="activity-list">
                  {filteredActivities.length ? (
                    filteredActivities.map(item => {
                      const Icon = item.kind === 'coin' ? Coins : item.kind === 'user' ? UserPlus : Activity;
                      const tone = item.kind === 'coin' ? 'gold' : item.kind === 'user' ? 'green' : 'blue';
                      return (
                        <div className="activity-row" key={item.id}>
                          <div className={`activity-symbol ${tone}`}>
                            <Icon size={18} />
                          </div>
                          <div className="activity-description">
                            <strong>{item.title}</strong>
                            <span>{item.detail || 'Firestore event'}</span>
                          </div>
                          <time>{item.timestamp ? new Date(item.timestamp).toLocaleDateString() : '—'}</time>
                        </div>
                      );
                    })
                  ) : (
                    <div className="empty-state">
                      {dashLoading ? 'Loading recent events from Firestore…' : 'No recent Firestore activities found yet.'}
                    </div>
                  )}
                </div>
              </article>

              <article className="panel agencies-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <Crown size={18} /> Top Agencies
                    </h2>
                    <p>Leading agencies from Firestore</p>
                  </div>
                  <button className="text-link" onClick={() => selectNav('Agency Management')}>
                    View All <ChevronRight size={14} />
                  </button>
                </div>
                <div className="agency-list">
                  {dashboard.topAgencies.length ? (
                    dashboard.topAgencies.map((agency, idx) => (
                      <div className="agency-row" key={agency.id}>
                        <div className={`rank-badge ${idx === 0 ? 'gold' : idx === 1 ? 'silver' : 'bronze'}`}>
                          {idx + 1}
                        </div>
                        <div className="agency-info">
                          <strong>{agency.name}</strong>
                          <span>
                            {agency.hosts.toLocaleString('en-US')} Hosts · {agency.owner}
                          </span>
                        </div>
                        <div className="agency-coins">
                          <Coins size={15} />
                          {agency.coins.toLocaleString('en-US')}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="empty-state">
                      {dashLoading ? 'Loading agencies…' : 'No agencies found in Firestore yet.'}
                    </div>
                  )}
                </div>
              </article>

              <article className="panel quick-panel">
                <div className="panel-heading">
                  <div>
                    <h2>
                      <Zap size={18} /> Quick Actions
                    </h2>
                    <p>Direct shortcuts to live admin modules</p>
                  </div>
                </div>
                <div className="quick-grid">
                  {quickActions.map(action => {
                    const Icon = action.icon;
                    return (
                      <button
                        key={action.label}
                        className="quick-action"
                        onClick={() => selectNav(action.nav)}
                      >
                        <span>
                          <Icon size={21} />
                        </span>
                        <b>{action.label}</b>
                      </button>
                    );
                  })}
                </div>
              </article>
            </section>
            <footer className="page-footer">
              <span>© 2026 Alpha Mate · App Administration</span>
              <span>
                <span className="footer-dot" /> Live Firestore workspace
              </span>
            </footer>
          </div>
          );
        })()}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <AuthGate>
      <AdminWorkspace />
    </AuthGate>
  );
}
