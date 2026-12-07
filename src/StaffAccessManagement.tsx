import { useEffect, useState } from 'react';
import {
  collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc,
} from 'firebase/firestore';
import {
  ShieldCheck, LockKeyhole, Plus, Trash2, Save, Users, Crown, Check, AlertTriangle, RefreshCw,
} from 'lucide-react';
import { auth, db, formatFirestoreError } from './adminFirebase';
import { logAudit } from './auditTrail';

const modules = [
  'Dashboard',
  'User Management',
  'Live & Party Management',
  'Reels / Moments',
  'Agency Management',
  'Store Management',
  'Moderator Management',
  'Gift Management',
  'Coins & Wallet',
  'VIP & Level Management',
  'Transactions & Payments',
  'Support & Complaints',
  'Device, IP & Location Security',
  'Admin & Staff Management',
  'Roles & Permissions',
  'Audit Logs',
  'App Settings',
];

const roles = [
  'Finance Manager',
  'Operations Manager',
  'User Manager',
  'Live Manager',
  'Party Manager',
  'Reels Manager',
  'Agency Manager',
  'Store Manager',
  'Moderator Manager',
  'Support Manager',
  'Custom Staff',
];

type Member = {
  id: string;
  name: string;
  email: string;
  role: 'Admin' | 'Staff';
  job: string;
  status: 'Active' | 'Disabled';
  permissions: string[];
};

const OWNER_EMAIL = 'alphamateapp@gmail.com';

export default function StaffAccessManagement({
  section = 'Admin & Staff Management',
  onAccessChange,
}: {
  section?: string;
  onAccessChange: (role: string, permissions: string[]) => void;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [roleView, setRoleView] = useState('Super Admin');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Member | null>(null);
  const [toast, setToast] = useState('');
  const [tab, setTab] = useState(section === 'Roles & Permissions' ? 'Role Preview' : 'Team Members');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('Finance Manager');
  const [newType, setNewType] = useState<'Admin' | 'Staff'>('Staff');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');

  useEffect(() => {
    setTab(section === 'Roles & Permissions' ? 'Role Preview' : 'Team Members');
  }, [section]);

  const notify = (s: string) => {
    setToast(s);
    window.setTimeout(() => setToast(''), 2600);
  };

  const loadMembers = async () => {
    setLoading(true);
    setError('');
    try {
      const snap = await getDocs(query(collection(db, 'admin_access'), limit(200)));
      const rows: Member[] = snap.docs
        .map(docSnap => {
          const d = docSnap.data() as Record<string, unknown>;
          const email = String(d.email || docSnap.id).trim().toLowerCase();
          if (email === OWNER_EMAIL) return null;
          const visibleMenus = Array.isArray(d.visibleMenus) ? d.visibleMenus.map(String) : [];
          const perms = Array.isArray(d.modulePermissions)
            ? d.modulePermissions.map(String)
            : visibleMenus.length
              ? visibleMenus
              : Array.isArray(d.permissions)
                ? d.permissions.map(String).filter(p => modules.includes(p))
                : ['Dashboard'];
          const isActive = d.status === 'Disabled' ? false : d.active !== false;
          const role: 'Admin' | 'Staff' = d.role === 'Admin' ? 'Admin' : 'Staff';
          return {
            id: docSnap.id,
            name: String(d.name || email.split('@')[0] || 'Team Member'),
            email,
            role,
            job: String(d.job || (role === 'Admin' ? 'Admin' : 'Sub Admin')),
            status: isActive ? 'Active' : 'Disabled',
            permissions: perms,
          };
        })
        .filter((x): x is Member => Boolean(x));

      setMembers(rows);
      if (rows.length && (!selected || !rows.some(m => m.id === selected))) {
        setSelected(rows[0].id);
        setDraft({ ...rows[0] });
      } else if (!rows.length) {
        setSelected('');
        setDraft(null);
      }
    } catch (err) {
      setError(formatFirestoreError(err, 'admin_access'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMembers();
  }, []);

  const effective = roleView === 'Super Admin'
    ? modules
    : members.find(x => x.id === roleView)?.permissions || [];

  useEffect(() => {
    onAccessChange(roleView, effective);
  }, [roleView, members]);

  const add = async () => {
    const email = newEmail.trim().toLowerCase();
    const name = newName.trim();
    if (!name || !email || !email.includes('@')) {
      notify('Valid name and email are required.');
      return;
    }
    if (email === OWNER_EMAIL) {
      notify('Super Admin owner account cannot be modified here.');
      return;
    }
    setSaving(true);
    try {
      const item: Member = {
        id: email,
        name,
        email,
        role: newType,
        job: newType === 'Admin' ? 'Admin' : newRole,
        status: 'Active',
        permissions: ['Dashboard'],
      };
      await setDoc(doc(db, 'admin_access', email), {
        name: item.name,
        email: item.email,
        role: item.role,
        job: item.job,
        active: true,
        status: 'Active',
        visibleMenus: item.permissions,
        modulePermissions: item.permissions,
        permissions: item.permissions.map(m => `${m}:Manage`),
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });

      logAudit({
        action: 'Create ' + newType + ' Account',
        category: 'Staff & Permissions',
        target: item.name,
        targetId: item.email,
        description: `Created ${newType} access record for ${item.email} in Firestore.`,
        after: JSON.stringify({ job: item.job, status: item.status, permissions: item.permissions }),
      });
      setMembers(old => [item, ...old.filter(x => x.id !== item.id)]);
      setSelected(item.id);
      setDraft(item);
      setNewName('');
      setNewEmail('');
      setTab('Team Members');
      notify(`${newType} access record saved to Firestore. Assign module permissions below.`);
    } catch (err) {
      notify(formatFirestoreError(err, `admin_access/${email}`));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!draft) return;
    if (draft.role === 'Admin' && draft.permissions.includes('Admin & Staff Management')) {
      logAudit({
        action: 'Permission Change Blocked',
        category: 'Staff & Permissions',
        target: draft.name,
        targetId: draft.email,
        description: 'Admin permission assignment blocked by owner-only policy.',
        result: 'Blocked',
      });
      notify('Admin cannot grant or manage Super Admin ownership.');
      return;
    }
    setSaving(true);
    const previous = members.find(x => x.id === draft.id);
    try {
      await setDoc(doc(db, 'admin_access', draft.id), {
        name: draft.name,
        email: draft.email,
        role: draft.role,
        job: draft.job,
        active: draft.status === 'Active',
        status: draft.status,
        visibleMenus: draft.permissions,
        modulePermissions: draft.permissions,
        permissions: draft.permissions.map(m => `${m}:Manage`),
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });

      logAudit({
        action: 'Update Staff Permissions',
        category: 'Staff & Permissions',
        target: draft.name,
        targetId: draft.email,
        description: 'Updated account status and module permissions in Firestore.',
        before: JSON.stringify({ status: previous?.status, permissions: previous?.permissions }),
        after: JSON.stringify({ status: draft.status, permissions: draft.permissions }),
      });
      setMembers(old => old.map(x => (x.id === draft.id ? draft : x)));
      notify('Permissions saved to Firestore for ' + draft.name);
    } catch (err) {
      notify(formatFirestoreError(err, `admin_access/${draft.id}`));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async () => {
    if (!draft) return;
    const nextStatus: 'Active' | 'Disabled' = draft.status === 'Active' ? 'Disabled' : 'Active';
    setSaving(true);
    try {
      await setDoc(doc(db, 'admin_access', draft.id), {
        active: nextStatus === 'Active',
        status: nextStatus,
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });
      logAudit({
        action: nextStatus === 'Disabled' ? 'Disable Account' : 'Enable Account',
        category: 'Staff & Permissions',
        target: draft.name,
        targetId: draft.email,
        description: 'Changed staff account status in Firestore.',
        before: draft.status,
        after: nextStatus,
      });
      const updated = { ...draft, status: nextStatus };
      setMembers(old => old.map(x => (x.id === draft.id ? updated : x)));
      setDraft(updated);
      notify(`Account ${nextStatus === 'Active' ? 'enabled' : 'disabled'} in Firestore.`);
    } catch (err) {
      notify(formatFirestoreError(err, `admin_access/${draft.id}`));
    } finally {
      setSaving(false);
    }
  };

  const removeMember = async (member: Member) => {
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'admin_access', member.id));
      logAudit({
        action: 'Delete Staff Access',
        category: 'Staff & Permissions',
        target: member.name,
        targetId: member.email,
        description: `Removed access record for ${member.email} from Firestore.`,
      });
      const remaining = members.filter(x => x.id !== member.id);
      setMembers(remaining);
      setSelected(remaining[0]?.id || '');
      setDraft(remaining[0] ? { ...remaining[0] } : null);
      setConfirmDeleteId('');
      notify(`Removed ${member.email} from Firestore.`);
    } catch (err) {
      notify(formatFirestoreError(err, `admin_access/${member.id}`));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (m: string) =>
    setDraft(d => (d ? { ...d, permissions: d.permissions.includes(m) ? d.permissions.filter(x => x !== m) : [...d.permissions, m] } : d));

  const visible = members.filter(x => (x.name + ' ' + x.email + ' ' + x.job + ' ' + x.id).toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="access-page">
      <style>{`
        .access-page{padding:22px;color:#f7f0ff}.access-head{display:flex;gap:14px;align-items:center;margin-bottom:16px}.access-icon{padding:13px;border-radius:13px;background:linear-gradient(135deg,#a13cff,#4c168c)}.access-head h1{font-size:22px;margin:0 0 4px}.access-head p{font-size:11px;color:#b9a8cb;margin:0}.access-head button{margin-left:auto}.access-banner{padding:12px 14px;border:1px solid #68438e;background:#211431;border-radius:10px;color:#ddc8f3;font-size:10px;margin-bottom:14px;display:flex;gap:9px;align-items:flex-start}.access-error{padding:11px 13px;margin-bottom:14px;border:1px solid #8a334a;background:#35131f;border-radius:9px;color:#ffc4d0;font-size:11px;display:flex;align-items:center;gap:8px}.access-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin-bottom:14px}.access-stat,.access-panel{background:linear-gradient(145deg,#1d1230,#100a1d);border:1px solid #402b59;border-radius:11px;padding:13px}.access-stat small,.access-stat b{display:block}.access-stat small{color:#ad9cbe;font-size:10px}.access-stat b{font-size:21px;margin-top:5px}.access-tabs{display:flex;gap:7px;margin-bottom:13px;flex-wrap:wrap}.access-tabs button,.access-btn,.access-secondary{border:1px solid #60417d;border-radius:8px;background:#211532;color:#eee1fa;padding:9px 12px;font-size:10px;display:inline-flex;align-items:center;gap:6px;cursor:pointer}.access-tabs button.active,.access-btn{background:linear-gradient(100deg,#8d2ee9,#5d1db0);color:white}.access-btn:disabled,.access-secondary:disabled{opacity:.55;cursor:not-allowed}.access-layout{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(300px,.85fr);gap:12px}.access-panel h2{font-size:14px;margin:0 0 12px;display:flex;align-items:center;gap:7px}.access-toolbar{display:flex;gap:8px;margin-bottom:10px}.access-toolbar input,.access-form input,.access-form select{background:#0d0817;border:1px solid #4b3466;color:white;border-radius:7px;padding:10px;min-width:0;box-sizing:border-box}.access-toolbar input{flex:1}.access-table-wrap{overflow:auto}.access-table{width:100%;border-collapse:collapse;min-width:530px}.access-table th,.access-table td{text-align:left;padding:10px 8px;border-bottom:1px solid #342447;font-size:10px}.access-table th{color:#cbb8e2;background:#211532}.access-table tr.chosen{background:#321b4c}.access-table tbody tr{cursor:pointer}.access-table small{display:block;color:#a99aba;margin-top:4px}.access-pill{padding:4px 7px;border-radius:20px;background:#39205a;color:#e9d7ff;font-size:9px}.access-ok{color:#6ce5a9}.access-form label{display:block;font-size:10px;color:#cbbadd;margin:10px 0}.access-form input,.access-form select{display:block;width:100%;margin-top:5px}.access-checks{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:12px 0}.access-check{display:flex;gap:7px;align-items:center;background:#180f29;border:1px solid #39284d;border-radius:7px;padding:8px;font-size:9px}.access-check input{accent-color:#a04bff}.access-actions{display:flex;gap:7px;flex-wrap:wrap}.access-role-preview{display:flex;align-items:center;gap:8px;margin-bottom:12px}.access-role-preview select{background:#0d0817;border:1px solid #65418b;color:white;padding:9px;border-radius:7px}.access-danger{color:#ff9fae}.access-toast{position:fixed;right:20px;bottom:20px;background:#211735;border:1px solid #8152b3;padding:12px 16px;border-radius:9px;font-size:11px;z-index:150}.access-subtitle{font-size:10px;color:#a997bb;line-height:1.6}.access-create{display:grid;grid-template-columns:1fr 1fr;gap:8px}.access-create label{font-size:9px;color:#bba9cc}.access-create input,.access-create select{display:block;width:100%;margin-top:5px;background:#0d0817;border:1px solid #4b3466;color:white;border-radius:7px;padding:9px;box-sizing:border-box}.access-create .wide{grid-column:1/-1}@media(max-width:900px){.access-layout{grid-template-columns:1fr}.access-stats{grid-template-columns:repeat(2,1fr)}}@media(max-width:600px){.access-page{padding:12px 9px}.access-head{align-items:flex-start;flex-wrap:wrap}.access-checks{grid-template-columns:1fr}.access-create{grid-template-columns:1fr}.access-create .wide{grid-column:auto}}
      `}</style>

      <div className="access-head">
        <div className="access-icon"><ShieldCheck size={24} /></div>
        <div>
          <h1>Admin & Staff Access Control</h1>
          <p>Live Firestore access control (admin_access) · Super Admin owner, Admins and Staff</p>
        </div>
        <button className="access-secondary" onClick={() => void loadMembers()} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="access-banner">
        <Crown size={18} />
        <span>
          <b>Super Admin ownership is reserved for one account ({OWNER_EMAIL}).</b> Only the Super Admin can create Admins, assign staff permissions and manage the complete access structure.
        </span>
      </div>

      {error && <div className="access-error"><AlertTriangle size={15} /> {error}</div>}

      <div className="access-stats">
        {[
          ['Super Admin', 1],
          ['Admins', members.filter(x => x.role === 'Admin').length],
          ['Staff Members', members.filter(x => x.role === 'Staff').length],
          ['Active Accounts', members.filter(x => x.status === 'Active').length],
        ].map(([a, b]) => (
          <div className="access-stat" key={String(a)}><small>{a}</small><b>{b}</b></div>
        ))}
      </div>

      <div className="access-tabs">
        {['Team Members', 'Create Account', 'Role Preview', 'Access Policy'].map(t => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === 'Team Members' && (
        <div className="access-layout">
          <section className="access-panel">
            <h2><Users size={16} /> Team Directory</h2>
            <div className="access-toolbar">
              <input placeholder="Search name, email, role or ID" value={search} onChange={e => setSearch(e.target.value)} />
              <button className="access-btn" onClick={() => setTab('Create Account')}><Plus size={14} /> Add Member</button>
            </div>
            <div className="access-table-wrap">
              <table className="access-table">
                <thead>
                  <tr>
                    <th>Name / Email</th>
                    <th>Account</th>
                    <th>Job Role</th>
                    <th>Modules</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(m => (
                    <tr key={m.id} className={selected === m.id ? 'chosen' : ''} onClick={() => { setSelected(m.id); setDraft({ ...m }); setConfirmDeleteId(''); }}>
                      <td><b>{m.name}</b><small>{m.email}</small></td>
                      <td><span className="access-pill">{m.role}</span></td>
                      <td>{m.job}</td>
                      <td>{m.permissions.length}</td>
                      <td className={m.status === 'Active' ? 'access-ok' : 'access-danger'}>{m.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loading && <p className="access-subtitle" style={{ padding: 16 }}>Loading team access records from Firestore…</p>}
              {!loading && !visible.length && (
                <p className="access-subtitle" style={{ padding: 16 }}>
                  No staff or sub-admin records found in Firestore. Click "Add Member" to grant access.
                </p>
              )}
            </div>
          </section>

          <aside className="access-panel">
            <h2><LockKeyhole size={16} /> {draft ? 'Edit member permissions' : 'Select a member'}</h2>
            {draft ? (
              <>
                <p className="access-subtitle">
                  {draft.name} ({draft.email}) · {draft.job}. Checked modules are granted in Firestore `admin_access`.
                </p>
                <div className="access-form">
                  <label>
                    Account Status
                    <select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as 'Active' | 'Disabled' })}>
                      <option>Active</option>
                      <option>Disabled</option>
                    </select>
                  </label>
                </div>
                <div className="access-checks">
                  {modules
                    .filter(x => x !== 'Admin & Staff Management' && x !== 'Roles & Permissions' && x !== 'App Settings')
                    .map(m => (
                      <label className="access-check" key={m}>
                        <input type="checkbox" checked={draft.permissions.includes(m)} onChange={() => toggle(m)} />
                        {m}
                      </label>
                    ))}
                </div>
                <div className="access-actions">
                  <button className="access-btn" onClick={() => void save()} disabled={saving}>
                    <Save size={14} /> {saving ? 'Saving…' : 'Save Permissions'}
                  </button>
                  <button className="access-secondary" onClick={() => { setRoleView(draft.id); onAccessChange(draft.id, draft.permissions); }}>
                    Preview as this user
                  </button>
                  <button className="access-secondary access-danger" onClick={() => void toggleStatus()} disabled={saving}>
                    {draft.status === 'Active' ? 'Disable' : 'Enable'}
                  </button>
                  {confirmDeleteId === draft.id ? (
                    <button className="access-secondary access-danger" onClick={() => void removeMember(draft)} disabled={saving}>
                      <Trash2 size={14} /> Confirm Remove
                    </button>
                  ) : (
                    <button className="access-secondary access-danger" onClick={() => setConfirmDeleteId(draft.id)}>
                      <Trash2 size={14} /> Remove
                    </button>
                  )}
                </div>
              </>
            ) : (
              <p className="access-subtitle">Choose a team member from the directory to edit their access.</p>
            )}
          </aside>
        </div>
      )}

      {tab === 'Create Account' && (
        <section className="access-panel">
          <h2><Plus size={16} /> Create Admin or Staff Access</h2>
          <p className="access-subtitle">
            Adds the staff member's email to Firestore `admin_access` so they can sign in with Firebase Auth and access only their assigned modules.
          </p>
          <div className="access-create">
            <label>
              Account Type
              <select value={newType} onChange={e => setNewType(e.target.value as 'Admin' | 'Staff')}>
                <option>Staff</option>
                <option>Admin</option>
              </select>
            </label>
            <label>
              Job Role
              <select value={newRole} onChange={e => setNewRole(e.target.value)}>
                {roles.map(r => <option key={r}>{r}</option>)}
              </select>
            </label>
            <label>
              Full Name
              <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Enter staff or admin name" />
            </label>
            <label>
              Google / Firebase Email
              <input type="email" value={newEmail} onChange={e => setNewEmail(e.target.value)} placeholder="staff@gmail.com" />
            </label>
            <div className="wide">
              <button className="access-btn" onClick={() => void add()} disabled={saving}>
                <Plus size={14} /> {saving ? 'Saving…' : `Create ${newType} Access`}
              </button>
            </div>
          </div>
        </section>
      )}

      {tab === 'Role Preview' && (
        <section className="access-panel">
          <h2>Preview Navigation as a Team Member</h2>
          <p className="access-subtitle">Select a user to preview which modules they are allowed to access. Super Admin always sees every module.</p>
          <div className="access-role-preview">
            <label>Preview account</label>
            <select value={roleView} onChange={e => setRoleView(e.target.value)}>
              <option value="Super Admin">Super Admin — Full Access</option>
              {members.map(m => <option key={m.id} value={m.id}>{m.name} ({m.email}) — {m.job}</option>)}
            </select>
          </div>
          <div className="access-checks">
            {modules.map(m => (
              <div className="access-check" key={m}>
                {effective.includes(m) ? <Check size={14} className="access-ok" /> : <LockKeyhole size={14} className="access-danger" />}
                {m}
                <b style={{ marginLeft: 'auto' }}>{effective.includes(m) ? 'Allowed' : 'Locked'}</b>
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'Access Policy' && (
        <section className="access-panel">
          <h2>Security & Permission Rules</h2>
          {[
            `Exactly one Super Admin owner account (${OWNER_EMAIL}); no second Super Admin can be created.`,
            'Super Admin can create, disable and configure Admin and Staff accounts in Firestore.',
            'Admin accounts are limited to modules granted by the Super Admin.',
            'Staff accounts receive only explicitly assigned modules.',
            'Finance Manager can be restricted to Coins & Wallet and Transactions & Payments.',
            'Live, Party, Reels, Agency, Store, User and Moderator duties remain separate permission groups.',
            'Disabled accounts have no module access.',
          ].map(t => (
            <div className="access-check" key={t}><ShieldCheck size={14} /> {t}</div>
          ))}
        </section>
      )}

      {toast && <div className="access-toast">{toast}</div>}
    </div>
  );
}
