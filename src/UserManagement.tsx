import { useEffect, useMemo, useState } from 'react';
import { api } from './adminApi';
import { AlertTriangle, BadgeCheck, Ban, Check, CheckCircle, ChevronDown, ChevronLeft, ChevronRight, Coins, Crown, Database, Download, Mail, Minus, Phone, Plus, Radio, Search, Shield, Sparkles, Trash2, Upload, UserCheck, Users, X } from 'lucide-react';
import { MoreHorizontal, Pencil, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react';

type DemoUser = {
  id: string;
  name: string;
  username: string;
  uid: string;
  avatar: string;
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
};

const initialUsers: DemoUser[] = [
  { id: 'u1', name: 'Ayesha Khan', username: 'ayesha_khan', uid: '87455321', avatar: 'AK', verified: true, level: 56, vip: 4, earned: 185420000, spent: 162300000, current: 23120000, party: true, live: true, status: 'Active', email: 'ayesha@example.com', phone: '+92 300 1234567' },
  { id: 'u2', name: 'Ali Rajput', username: 'ali_rajput', uid: '76231490', avatar: 'AR', verified: true, level: 42, vip: 3, earned: 96850000, spent: 71400000, current: 25450000, party: true, live: true, status: 'Active', email: 'ali@example.com', phone: '+92 301 5550190' },
  { id: 'u3', name: 'Zoya Malik', username: 'zoya_malik', uid: '90876123', avatar: 'ZM', verified: true, level: 28, vip: 2, earned: 42300000, spent: 29700000, current: 12600000, party: true, live: false, status: 'Active', email: 'zoya@example.com', phone: '+92 302 1117623' },
  { id: 'u4', name: 'Bilal Ahmed', username: 'bilal_ahmed', uid: '66543210', avatar: 'BA', verified: true, level: 15, vip: 1, earned: 8500000, spent: 6200000, current: 2300000, party: false, live: true, status: 'Active', email: 'bilal@example.com', phone: '+92 303 7654321' },
  { id: 'u5', name: 'Sana Noor', username: 'sana_noor', uid: '55432178', avatar: 'SN', verified: true, level: 68, vip: 5, earned: 320000000, spent: 287450000, current: 32550000, party: true, live: true, status: 'Active', email: 'sana@example.com', phone: '+92 304 4432178' },
  { id: 'u6', name: 'Hamza Khan', username: 'hamza_khan', uid: '44321098', avatar: 'HK', verified: false, level: 7, vip: 0, earned: 1200000, spent: 900000, current: 300000, party: false, live: false, status: 'Suspended', email: 'hamza@example.com', phone: '+92 305 3321098' },
  { id: 'u7', name: 'Usman Tariq', username: 'usman_tariq', uid: '33120987', avatar: 'UT', verified: true, level: 34, vip: 2, earned: 58700000, spent: 42100000, current: 16600000, party: true, live: false, status: 'Active', email: 'usman@example.com', phone: '+92 306 2200987' },
  { id: 'u8', name: 'Maira Shah', username: 'maira_shah', uid: '22987654', avatar: 'MS', verified: true, level: 21, vip: 1, earned: 19600000, spent: 14200000, current: 5400000, party: false, live: true, status: 'Active', email: 'maira@example.com', phone: '+92 307 1987654' }
];

const demoNames = ['Ayesha Khan','Ali Rajput','Zoya Malik','Bilal Ahmed','Sana Noor','Hamza Khan','Usman Tariq','Maira Shah','Hira Ahmed','Danish Ali'];
const demoUsers: DemoUser[] = Array.from({length:42},(_,i)=>{ const base=initialUsers[i%initialUsers.length]; const n=i+9; return {...base,id:'demo-'+n,name:demoNames[i%demoNames.length],username:demoNames[i%demoNames.length].toLowerCase().replace(/ /g,'_')+'_'+n,uid:String(87455321+n*137),avatar:demoNames[i%demoNames.length].split(' ').map(s=>s[0]).join(''),level:(i*7+11)%101,vip:i%7,earned:1250000*(i+2),spent:875000*(i+1),current:375000*(i+1),party:i%3!==0,live:i%4!==0,status:i%11===0?'Suspended':'Active',email:'user'+n+'@alphamate.demo',phone:'+92 300 '+String(1000000+n)}; });
const allDemoUsers=[...initialUsers,...demoUsers];
const formatCoins = (value: number) => value.toLocaleString('en-US');
const vipLabel = (vip: number) => vip > 0 ? 'VIP ' + vip : 'No VIP';

export default function UserManagement() {
  const [users, setUsers] = useState<DemoUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const [selectedId, setSelectedId] = useState('u1');
  const [tab, setTab] = useState('All Users');
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState('All Levels');
  const [vipFilter, setVipFilter] = useState('All VIP');
  const [statusFilter, setStatusFilter] = useState('All Status');
  const [selectedRows, setSelectedRows] = useState<string[]>([]);
  const [editTab, setEditTab] = useState('Profile');
  const [draft, setDraft] = useState<DemoUser>(initialUsers[0]);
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

  useEffect(() => {
    let active = true;
    const loadUsers = async () => {
      setUsersLoading(true);
      setUsersError('');
      try {
        const response = await api.get('/api/admin/users?limit=25');
        const payload = response.data as { users?: Array<Record<string, unknown>>; totalCount?: number; message?: string };
        if (active && Number.isFinite(payload.totalCount)) setTotalCount(Number(payload.totalCount));
        const rows = (payload.users || []).map((record) => {
          const value = (...keys: string[]) => keys.map((key) => record[key]).find((item) => item !== undefined && item !== null);
          const name = String(value('displayName', 'name', 'fullName') || 'Unnamed User');
          const username = String(value('username', 'userName', 'handle') || '');
          const uid = String(value('uniqueId', 'uid', 'userId') || record.id || '');
          const numeric = (...keys: string[]) => Number(value(...keys) || 0);
          const boolean = (...keys: string[]) => Boolean(value(...keys));
          const statusValue = String(value('status') || (value('isBlocked') === true ? 'Blocked' : value('isSuspended') === true ? 'Suspended' : value('isActive') === false ? 'Suspended' : 'Active'));
          return {
            id: String(record.id || uid), name, username, uid,
            avatar: name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
            verified: boolean('isVerified', 'verified', 'blueTick'),
            level: numeric('level', 'currentLevel'), vip: numeric('vip', 'vipLevel'),
            earned: numeric('totalEarned', 'earnedCoins'), spent: numeric('totalSpent', 'spentCoins'),
            current: numeric('coins', 'coinBalance'), party: boolean('isPartyEnabled', 'partyEnabled'),
            live: boolean('isLive', 'liveEnabled'),
            status: /block|ban/i.test(statusValue) || value('isBlocked') === true ? 'Blocked' as const : /suspend/i.test(statusValue) || value('isSuspended') === true ? 'Suspended' as const : /deleted/i.test(statusValue) || value('isDeleted') === true ? 'Deleted' as const : 'Active' as const,
            email: String(value('email','emailAddress') || ''), phone: String(value('phoneNumber','phone','mobile') || ''),
          };
        });
        if (active) {
          setUsers(rows);
          if (rows[0]) { setSelectedId(rows[0].id); setDraft(rows[0]); }
        }
      } catch (error) {
        if (active) setUsersError(error instanceof Error ? error.message : 'Unable to load users from Firestore.');
      } finally {
        if (active) setUsersLoading(false);
      }
    };
    loadUsers();
    return () => { active = false; };
  }, []);

  const selectedUser = users.find(user => user.id === selectedId) || users[0];
  const filtered = users.filter(user => {
    const matchesSearch = [user.name, user.username, user.uid, user.email, user.phone].join(' ').toLowerCase().includes(search.toLowerCase());
    const matchesTab = tab === 'All Users' || (tab === 'Active' && user.status === 'Active') || (tab === 'Suspended' && user.status === 'Suspended') || (tab === 'VIP' && user.vip > 0);
    const matchesLevel = levelFilter === 'All Levels' || (levelFilter === 'Level 0–9' && user.level <= 9) || (levelFilter === 'Level 10–29' && user.level >= 10 && user.level <= 29) || (levelFilter === 'Level 30–59' && user.level >= 30 && user.level <= 59) || (levelFilter === 'Level 60–100' && user.level >= 60);
    const matchesVip = vipFilter === 'All VIP' || (vipFilter === 'No VIP' && user.vip === 0) || vipFilter === 'VIP ' + user.vip;
    const matchesStatus = statusFilter === 'All Status' || statusFilter === user.status;    return matchesSearch && matchesTab && matchesLevel && matchesVip && matchesStatus;
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const paginatedUsers = filtered.slice((page-1)*rowsPerPage, page*rowsPerPage);  const activeCount = users.filter(user => user.status === 'Active').length;
  const suspendedCount = users.filter(user => user.status === 'Suspended').length;
  const vipCount = users.filter(user => user.vip > 0).length;
  const liveCount = users.filter(user => user.live).length;
  const partyCount = users.filter(user => user.party).length;

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2600); };
  const openEdit = (user: DemoUser) => { setSelectedId(user.id); setDraft({...user}); setEditTab('Profile'); };
  const updateDraft = (key: keyof DemoUser, value: string | number | boolean) => setDraft(current => ({...current, [key]: value}));
  const persistPatch = async (userId: string, patch: Record<string, unknown>, successMessage: string) => {
    setSaving(true);
    try {
      const response = await api.put('/api/admin/users/' + encodeURIComponent(userId), patch);
      if (!response.data?.ok) throw new Error(response.data?.error || 'Update was not accepted.');
      setUsers(current => current.map(user => user.id === userId ? {...user, ...patch} as DemoUser : user));
      setDraft(current => current.id === userId ? {...current, ...patch} as DemoUser : current);
      notify(successMessage);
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
    const next = mode === 'add' ? user.current + value : mode === 'zero' ? 0 : Math.max(0, user.current - value);
    await persistPatch(userId, {coins:next}, 'Coin balance updated in Firestore.');
    setModal(null); setAmount('');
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
  const issueWarning = async (userId:string) => { setSaving(true); try { const response=await api.post('/api/admin/users/'+encodeURIComponent(userId)+'/warnings',{message:warningText}); if(!response.data?.ok) throw new Error(response.data?.error||'Warning was not saved.'); notify('Warning saved to Firestore moderation records.'); setModal(null); setWarningText(''); } catch(error) { notify(error instanceof Error?error.message:'Could not issue warning.'); } finally { setSaving(false); } };
  const deleteUser = async (userId:string) => { setSaving(true); try { const response=await api.delete('/api/admin/users/'+encodeURIComponent(userId)); if(!response.data?.ok) throw new Error(response.data?.error||'User could not be removed.'); setUsers(current=>current.map(u=>u.id===userId?{...u,status:'Deleted' as const}:u)); notify('User marked Deleted in Firestore (soft delete).'); setModal(null); } catch(error) { notify(error instanceof Error?error.message:'Could not delete user.'); } finally { setSaving(false); } };
  const openAction = (type: string, user: DemoUser) => { setSelectedId(user.id); setModal({type, userId:user.id, title:type}); setAmount(''); setWarningText(''); };
  const activeModalUser = users.find(user => user.id === modal?.userId) || selectedUser;
  const toggleRow = (id: string) => setSelectedRows(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  const toggleAll = () => setSelectedRows(selectedRows.length === filtered.length ? [] : filtered.map(user => user.id));

  if (!selectedUser) {
    return (
      <div className="users-page">
        <div className="users-heading"><div className="users-title"><div className="users-heading-icon"><Users size={23}/></div><div><h1>User Management</h1><p>Live Alpha Mate user records from Firestore.</p></div></div></div>
        <div className="users-demo-note"><Database size={13}/> FIRESTORE READ TEST · No demo users are displayed.</div>
        <div className="users-empty" role="status">
          {usersLoading ? 'Loading Alpha Mate users…' : usersError ? 'Unable to load users: ' + usersError : 'The users collection returned no records. Check the collection name and Firebase connection.'}
        </div>
      </div>
    );
  }

  return (
    <div className="users-page">
      <div className="users-heading">
        <div className="users-title"><div className="users-heading-icon"><Users size={23}/></div><div><h1>User Management</h1><p>Manage all app users, their levels, VIP, coins, activities and access.</p></div></div>
        <div className="users-head-actions">
          <button className="user-primary-btn" onClick={() => notify('Add User form will be connected in a later step.')}><Plus size={16}/> Add User</button>
          <button className="user-outline-btn" onClick={() => notify('Demo user export prepared. Export file integration will be added later.')}><Download size={16}/> Export</button>
          <button className="user-outline-btn" onClick={() => notify('Import is reserved for a future verified CSV workflow.')}><Upload size={16}/> Import</button>
          <button className="user-outline-btn blue-tick-rule-button" onClick={() => setBlueTickRulesOpen(!blueTickRulesOpen)}><BadgeCheck size={16}/> Blue Tick Rules</button>
        </div>
      </div>

      <div className="users-demo-note"><Sparkles size={13}/> LIVE FIRESTORE · Read-only first test. User records are loaded from the existing Alpha Mate users collection; changes are disabled during this verification stage.</div>
      {usersLoading && <div className="users-empty">Loading users from Alpha Mate Firestore…</div>}
      {usersError && <div className="users-empty">Firestore users could not be loaded: {usersError}</div>}
      {blueTickRulesOpen && <section className="blue-tick-rules-panel"><div className="blue-tick-rules-heading"><div><h3><BadgeCheck size={18}/> Blue Tick & Level Automation</h3><p>Manage manual verification and automatic eligibility rules.</p></div><button onClick={()=>setBlueTickRulesOpen(false)} aria-label="Close Blue Tick settings"><X size={17}/></button></div><div className="blue-tick-rule-controls"><label className="blue-tick-auto-switch"><span><b>Automatic Blue Tick by Level</b><small>Automatically apply Blue Tick when a user reaches the configured level.</small></span><button className={'user-toggle '+(autoBlueTick?'on':'')} onClick={()=>setAutoBlueTick(!autoBlueTick)} aria-label="Toggle automatic Blue Tick"><i/></button></label><label className="blue-tick-level-select">Minimum eligible level<select value={blueTickMinLevel} onChange={e=>setBlueTickMinLevel(Number(e.target.value))}>{Array.from({length:101},(_,i)=>(<option key={i} value={i}>Level {i}</option>))}</select></label><div className="blue-tick-rule-summary"><BadgeCheck size={16}/> {autoBlueTick ? `Users at Level ${blueTickMinLevel} and above will receive Blue Tick; users below this level will not.` : 'Automatic rule is OFF. Blue Tick must be managed manually for each user.'}</div><button className="user-primary-btn" onClick={applyBlueTickRules}><Check size={15}/> Save & Apply Rule to Demo Users</button></div></section>}

      <div className="user-stat-grid">
        {[
          {label:'Total Users', value:totalCount === null ? '—' : totalCount.toLocaleString('en-US'), icon:Users, tone:'violet'},
          {label:'Active Users', value:'—', icon:UserCheck, tone:'green'},
          {label:'Suspended', value:'—', icon:Ban, tone:'red'},
          {label:'VIP Users', value:'—', icon:Crown, tone:'gold'},
          {label:'Live Enabled', value:'—', icon:Radio, tone:'pink'},
          {label:'Party Enabled', value:'—', icon:Users, tone:'purple'}
        ].map(item => { const Icon = item.icon; return <div className="user-stat-card" key={item.label}><div className={'user-stat-icon '+item.tone}><Icon size={21}/></div><div><span>{item.label}</span><strong>{item.value}</strong></div></div>; })}
      </div>

      <div className="users-workspace">
        <section className="users-main-column">
          <div className="user-tabs-row">
            <div className="user-tabs">
              {[
                ['All Users',totalCount === null ? '…' : totalCount.toLocaleString('en-US')],['Active','—'],['Suspended','—'],['VIP','—']
              ].map(([label,count]) => <button key={label} className={tab===label?'user-tab active':'user-tab'} onClick={()=>{setTab(label);setPage(1);}}>{label} <span>({count})</span></button>)}
            </div>
            <div className="bulk-wrap">
              <button className="user-outline-btn" onClick={()=>setModal({type:'bulk',userId:selectedRows[0]||selectedId,title:'Bulk Actions'})}>Bulk Actions <ChevronDown size={15}/></button>
            </div>
          </div>

          <div className="user-filters">
            <label className="user-search"><Search size={17}/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} placeholder="Search by Name, Username, UID, Email or Phone..."/></label>
            <select value={levelFilter} onChange={e=>{setLevelFilter(e.target.value);setPage(1);}}><option>All Levels</option><option>Level 0–9</option><option>Level 10–29</option><option>Level 30–59</option><option>Level 60–100</option></select>
            <select value={vipFilter} onChange={e=>{setVipFilter(e.target.value);setPage(1);}}><option>All VIP</option><option>No VIP</option>{Array.from({length:12},(_,i)=><option key={i}>VIP {i+1}</option>)}</select>
            <select value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);setPage(1);}}><option>All Status</option><option>Active</option><option>Suspended</option></select>
            <button className="reset-user-filters" onClick={()=>{setSearch('');setLevelFilter('All Levels');setVipFilter('All VIP');setStatusFilter('All Status');setTab('All Users');}}><RotateCcw size={15}/> Reset</button>
          </div>

          <div className="users-table-wrap">
            <table className="users-table">
              <thead><tr><th><input type="checkbox" checked={filtered.length>0 && selectedRows.length===filtered.length} onChange={toggleAll}/></th><th>User (Name / Username / UID)</th><th>Level</th><th>VIP</th><th>Blue Tick</th><th>Coins (Earning / Spent / Current)</th><th>Party</th><th>Live</th><th>Status</th><th>Actions</th></tr></thead>              <tbody>
                {paginatedUsers.map(user => <tr key={user.id} className={selectedId===user.id?'selected-user-row':''}>
                  <td><input type="checkbox" checked={selectedRows.includes(user.id)} onChange={()=>toggleRow(user.id)}/></td>
                  <td><button className="user-identity" onClick={()=>openEdit(user)}><span className="user-avatar">{user.avatar}</span><span className="user-identity-text"><b>{user.name} {user.verified && <BadgeCheck size={13}/>}</b><small>@{user.username}</small><small>UID: {user.uid}</small></span></button></td>
                  <td><span className="level-chip">Lv. {user.level}</span></td>
                  <td><span className={'vip-chip '+(user.vip>=5?'vip-high':'')}>{user.vip>0?<><Crown size={13}/> VIP {user.vip}</>:'No VIP'}</span></td>
                  <td><button className={'blue-tick-toggle '+(user.verified?'enabled':'')} onClick={()=>toggleBlueTick(user.id)} title={user.verified?'Remove Blue Tick':'Grant Blue Tick'}><BadgeCheck size={15}/><span>{user.verified?'ON':'OFF'}</span></button></td>
                  <td><div className="coin-breakdown"><span className="coin-earned"><TrendingUp size={13}/> Earned: <b>{formatCoins(user.earned)}</b></span><span className="coin-spent"><TrendingDown size={13}/> Spent: <b>{formatCoins(user.spent)}</b></span><span className="coin-current"><Coins size={13}/> Current: <b>{formatCoins(user.current)}</b></span></div></td>
                  <td><button className={'user-toggle '+(user.party?'on':'')} onClick={()=>toggleUserFlag(user.id,'party')} aria-label="Toggle party permission"><i/></button></td>
                  <td><button className={'user-toggle '+(user.live?'on':'')} onClick={()=>toggleUserFlag(user.id,'live')} aria-label="Toggle live permission"><i/></button></td>
                  <td><span className={'user-status '+(user.status==='Active'?'status-active':'status-suspended')}>{user.status}</span></td>
                  <td><div className="user-row-actions"><button title="Edit details" onClick={()=>openEdit(user)}><Pencil size={15}/></button><button title="Issue warning" onClick={()=>openAction('Issue Warning',user)}><AlertTriangle size={15}/></button><button title={user.status==='Active'?'Suspend user':'Reactivate user'} onClick={()=>openAction(user.status==='Active'?'Suspend User':'Reactivate User',user)}><Ban size={15}/></button><button title="More actions" onClick={()=>openAction('More Actions',user)}><MoreHorizontal size={16}/></button></div></td>
                </tr>)}
                {filtered.length===0 && <tr><td colSpan={9} className="users-empty">No users match the selected search and filters.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="users-pagination"><span>Showing {filtered.length ? (page-1)*rowsPerPage+1 : 0} – {Math.min(page*rowsPerPage, filtered.length)} of {filtered.length.toLocaleString()} loaded records · {totalCount === null ? 'total count loading' : totalCount.toLocaleString() + ' total users'}</span><div className="page-buttons"><button onClick={()=>setPage(Math.max(1,page-1))} disabled={page===1}><ChevronLeft size={16}/></button>{Array.from({length:pageCount},(_,i)=>i+1).slice(Math.max(0,Math.min(page-3,pageCount-5)),Math.max(5,Math.min(page-3,pageCount-5))+5).map(p=><button key={p} className={page===p?'current-page':''} onClick={()=>setPage(p)}>{p}</button>)}<button onClick={()=>setPage(Math.min(pageCount,page+1))} disabled={page===pageCount}><ChevronRight size={16}/></button></div><label>Rows per page <select value={rowsPerPage} onChange={e=>{setRowsPerPage(Number(e.target.value));setPage(1);}}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label></div>
        </section>

        <aside className="user-editor">
          <div className="user-editor-header"><h2>Edit User Details</h2><button onClick={()=>openEdit(selectedUser)} aria-label="Refresh selected user"><X size={18}/></button></div>
          <div className="selected-user-summary"><div className="user-avatar large">{selectedUser.avatar}</div><div className="selected-user-meta"><strong>{selectedUser.name} {selectedUser.verified && <BadgeCheck size={14}/>}</strong><span>@{selectedUser.username}</span><small>UID: {selectedUser.uid}</small></div><span className={'user-status '+(selectedUser.status==='Active'?'status-active':'status-suspended')}>{selectedUser.status}</span></div>
          <div className="editor-tabs">{['Profile','Coins','Level & VIP','Actions'].map(item=><button key={item} className={editTab===item?'active':''} onClick={()=>{setEditTab(item);setDraft({...selectedUser});}}>{item}</button>)}</div>

          {editTab==='Profile' && <div className="editor-fields">
            <label>Full Name<input value={draft.id===selectedUser.id?draft.name:selectedUser.name} onChange={e=>updateDraft('name',e.target.value)}/></label>
            <label>Username<div className="input-prefix"><span>@</span><input value={draft.username} onChange={e=>updateDraft('username',e.target.value)}/></div></label>
            <label>Email<div className="input-prefix"><Mail size={15}/><input type="email" value={draft.email} onChange={e=>updateDraft('email',e.target.value)}/></div></label>
            <label>Phone Number<div className="input-prefix"><Phone size={15}/><input value={draft.phone} onChange={e=>updateDraft('phone',e.target.value)}/></div></label>
            <div className="blue-tick-editor-row"><div><b><BadgeCheck size={15}/> Verified Blue Tick</b><small>Manually grant or remove the blue verification badge.</small></div><button className={'user-toggle '+(draft.verified?'on':'')} onClick={()=>updateDraft('verified',!draft.verified)}><i/></button></div>
          </div>}

          {editTab==='Coins' && <div className="editor-fields coin-editor-fields">
            <div className="coin-balance-box"><span>Current coin balance</span><strong>{formatCoins(selectedUser.current)}</strong></div>
            <label>Earned Coins<input value={formatCoins(draft.earned)} readOnly/></label><label>Spent Coins<input value={formatCoins(draft.spent)} readOnly/></label>
            <label>Current Balance<input type="number" value={draft.current} onChange={e=>updateDraft('current',Number(e.target.value))}/></label>
            <p className="field-hint">Earned and spent totals are read-only in this preview. Balance adjustments are available below.</p>
          </div>}

          {editTab==='Level & VIP' && <div className="editor-fields">
            <label>Level<select value={draft.level} onChange={e=>updateDraft('level',Number(e.target.value))}>{Array.from({length:101},(_,i)=><option key={i} value={i}>Level {i}</option>)}</select></label>
            <label>VIP Status<select value={draft.vip} onChange={e=>updateDraft('vip',Number(e.target.value))}><option value={0}>No VIP</option>{Array.from({length:12},(_,i)=><option key={i} value={i+1}>VIP {i+1}</option>)}</select></label>
            <p className="field-hint">Level 0–100 and VIP 1–12 controls are demo-only until verified server permissions are connected.</p>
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
            <button onClick={()=>openAction('Add Coins',selectedUser)}><span className="quick-add"><Plus size={18}/></span>Add Coins</button>            <button onClick={()=>openAction('Minus Coins',selectedUser)}><span className="quick-minus"><Minus size={18}/></span>Minus Coins</button>
            <button onClick={()=>openAction('Set Coins to Zero',selectedUser)}><span className="quick-coin"><Coins size={18}/></span>Set to Zero</button>
            <button onClick={()=>openAction('Issue Warning',selectedUser)}><span className="quick-warn"><AlertTriangle size={18}/></span>Warning</button>
            <button onClick={()=>openAction('Suspend User',selectedUser)}><span className="quick-suspend"><Ban size={18}/></span>Suspend User</button>
            <button onClick={()=>openAction('Delete User',selectedUser)}><span className="quick-delete"><Trash2 size={18}/></span>Delete User</button>
          </div>
          <div className="editor-footer"><button className="user-outline-btn" onClick={()=>{setDraft({...selectedUser});notify('Unsaved demo edits discarded.');}}>Cancel</button><button className="user-primary-btn" onClick={saveDraft} disabled={saving}><Check size={15}/> {saving ? 'Saving…' : 'Save Changes'}</button></div>
        </aside>
      </div>

      {modal && <div className="user-modal-backdrop" onClick={()=>setModal(null)}><div className="user-action-modal" onClick={e=>e.stopPropagation()}>
        <button className="user-modal-close" onClick={()=>setModal(null)}><X size={18}/></button>
        <div className="user-modal-icon"><Shield size={22}/></div>
        <h3>{modal.title}</h3><p>Selected user: <b>{activeModalUser.name}</b> · UID {activeModalUser.uid}</p>
        {modal.type==='Add Coins' || modal.type==='Minus Coins' ? <><label>Coin amount<input type="number" min="1" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="Enter coin amount"/></label><button className="user-primary-btn full" disabled={!amount || Number(amount)<=0} onClick={()=>adjustCoins(activeModalUser.id,modal.type==='Add Coins'?'add':'minus',Number(amount))}>Confirm {modal.type}</button></> :
        modal.type==='Set Coins to Zero' ? <><p>This will set the selected demo user's current balance to zero.</p><button className="user-danger-btn full" onClick={()=>adjustCoins(activeModalUser.id,'zero',0)}>Confirm Set to Zero</button></> :
        modal.type==='Issue Warning' ? <><label>Warning message<textarea value={warningText} onChange={e=>setWarningText(e.target.value)} placeholder="Enter the reason for this warning..."/></label><button className="user-primary-btn full" disabled={!warningText.trim()} onClick={()=>void issueWarning(activeModalUser.id)}>Issue Warning</button></> :
        modal.type==='Suspend User' || modal.type==='Reactivate User' ? <><label>Reason (optional)<textarea value={warningText} onChange={e=>setWarningText(e.target.value)}/></label><p>This action will be saved to the selected user's Firestore record.</p><button className="user-danger-btn full" onClick={()=>toggleSuspend(activeModalUser.id)}>Confirm {modal.type}</button></> :
        modal.type==='Delete User' ? <><p>This marks the account Deleted and inactive in Firestore. The record is retained for audit.</p><button className="user-danger-btn full" onClick={()=>void deleteUser(activeModalUser.id)}>Confirm Delete (Soft)</button></> :
        <><div className="bulk-action-list"><button onClick={()=>{setModal({type:'Issue Warning',userId:activeModalUser.id,title:'Issue Warning'});}}>Issue warning</button><button onClick={()=>{setModal({type:activeModalUser.status==='Active'?'Suspend User':'Reactivate User',userId:activeModalUser.id,title:activeModalUser.status==='Active'?'Suspend User':'Reactivate User'});}}> {activeModalUser.status==='Active'?'Suspend account':'Reactivate account'}</button><button onClick={()=>{setModal({type:'Add Coins',userId:activeModalUser.id,title:'Add Coins'});}}>Adjust coins</button><button onClick={()=>{setModal(null);setEditTab('Profile');}}>Edit profile in side panel</button></div><button className="user-outline-btn full" onClick={()=>setModal(null)}>Close</button></>}
      </div></div>}
      {toast && <div className="user-toast"><CheckCircle size={16}/>{toast}</div>}
    </div>
  );
}

