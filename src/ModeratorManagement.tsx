import { useEffect, useState } from 'react';
import {
  addDoc, collection, doc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import {
  ShieldCheck, Plus, AlertTriangle, Users, LockKeyhole, Check, History, MessageSquareWarning, Eye, RefreshCw,
} from 'lucide-react';
import { auth, db, formatFirestoreError } from './adminFirebase';
import { fetchAuditLogsFromFirestore, logAudit, type AuditRecord } from './auditTrail';

type P =
  | 'View user details'
  | 'Issue warnings'
  | 'Suspend accounts'
  | 'Block devices'
  | 'Manage party rooms'
  | 'Unlock 25-seat parties'
  | 'View reports'
  | 'Control live sessions';

type ModRecord = {
  id: string;
  name: string;
  username: string;
  uid: string;
  status: 'Active' | 'Disabled';
  tag: boolean;
  login: boolean;
  permissions: P[];
};

type UserRow = {
  id: string;
  uid: string;
  name: string;
  username: string;
  warnings: number;
  status: string;
  device: boolean;
  party: boolean;
  live: boolean;
  seats: number;
};

type ReportRow = {
  id: string;
  sourceCollection: 'reports' | 'user_reports';
  reportedUser: string;
  reporter: string;
  reason: string;
  status: string;
};

const perms: P[] = [
  'View user details',
  'Issue warnings',
  'Suspend accounts',
  'Block devices',
  'Manage party rooms',
  'Unlock 25-seat parties',
  'View reports',
  'Control live sessions',
];

export default function ModeratorManagement() {
  const [mods, setMods] = useState<ModRecord[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [logs, setLogs] = useState<AuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState('');
  const [tab, setTab] = useState('Moderators');
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<ModRecord | null>(null);
  const [uidInput, setUidInput] = useState('');
  const [action, setAction] = useState('Issue Warning');
  const [reason, setReason] = useState('');
  const [toast, setToast] = useState('');

  const notify = (s: string) => {
    setToast(s);
    window.setTimeout(() => setToast(''), 2800);
  };

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const safeRead = async <T,>(p: Promise<T>, col: string, fallback: T): Promise<T> => {
        try {
          return await p;
        } catch (err) {
          setError(formatFirestoreError(err, col));
          return fallback;
        }
      };
      const [modsSnap, usersSnap, auditList] = await Promise.all([
        safeRead(getDocs(query(collection(db, 'moderators'), limit(200))), 'moderators', null),
        safeRead(getDocs(query(collection(db, 'users'), limit(300))), 'users', null),
        safeRead(fetchAuditLogsFromFirestore(), 'admin_audit_logs', [] as AuditRecord[]),
      ]);

      const modRows: ModRecord[] = (modsSnap?.docs || []).map(docSnap => {
        const d = docSnap.data() as Record<string, unknown>;
        return {
          id: docSnap.id,
          name: String(d.name || d.displayName || 'Moderator'),
          username: String(d.username || ''),
          uid: String(d.uid || docSnap.id),
          status: d.status === 'Disabled' || d.active === false ? 'Disabled' : 'Active',
          tag: d.tag !== false,
          login: d.login !== false,
          permissions: Array.isArray(d.permissions)
            ? (d.permissions.map(String).filter(x => (perms as string[]).includes(x)) as P[])
            : ['View user details', 'Issue warnings'],
        };
      });

      const userRows: UserRow[] = (usersSnap?.docs || []).map(docSnap => {
        const d = docSnap.data() as Record<string, unknown>;
        const rawStatus = String(
          d.status ||
          (d.isBlocked === true ? 'Blocked' : d.isSuspended === true ? 'Suspended' : 'Active'),
        );
        return {
          id: docSnap.id,
          uid: String(d.uniqueId || d.uid || d.userId || docSnap.id),
          name: String(d.displayName || d.name || d.fullName || 'Unnamed User'),
          username: String(d.username || d.userName || ''),
          warnings: Number(d.warningCount ?? d.warnings ?? 0),
          status: rawStatus,
          device: Boolean(d.deviceBlocked || d.isDeviceBlocked),
          party: d.isPartyEnabled !== false && d.partyEnabled !== false,
          live: Boolean(d.isLive || d.liveEnabled),
          seats: Number(d.maxPartySeats ?? d.partySeats ?? 4),
        };
      });

      const reportRows: ReportRow[] = [];
      for (const colName of ['reports', 'user_reports'] as const) {
        try {
          const repSnap = await getDocs(query(collection(db, colName), limit(150)));
          repSnap.docs.forEach(docSnap => {
            const d = docSnap.data() as Record<string, unknown>;
            reportRows.push({
              id: docSnap.id,
              sourceCollection: colName,
              reportedUser: String(d.reportedUsername || d.reportedUid || d.targetUid || d.targetUser || '—'),
              reporter: String(d.reporterUsername || d.reporterUid || d.reportedBy || '—'),
              reason: String(d.reason || d.category || d.message || 'User report'),
              status: String(d.status || 'Pending'),
            });
          });
        } catch {
          // Optional report collection may be empty or absent
        }
      }

      setMods(modRows);
      setUsers(userRows);
      setReports(reportRows);
      setLogs(auditList);
      setSelected(prev => (prev && modRows.some(m => m.id === prev) ? prev : modRows[0]?.id || ''));
    } catch (err) {
      setError(formatFirestoreError(err, 'moderators'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const current = mods.find(m => m.id === selected) || mods[0] || null;
  const cleanNeedle = uidInput.trim().toLowerCase().replace(/^@/, '');
  const target = cleanNeedle
    ? users.find(u =>
      u.id.toLowerCase() === cleanNeedle ||
      u.uid.toLowerCase() === cleanNeedle ||
      u.username.toLowerCase().replace(/^@/, '') === cleanNeedle,
    )
    : undefined;

  const saveMod = async () => {
    if (!edit?.name.trim() || !edit.uid.trim()) {
      notify('Name and UID are required.');
      return;
    }
    setSaving(true);
    try {
      const docId = edit.id.startsWith('new-') ? edit.uid.trim() : edit.id;
      const saved: ModRecord = { ...edit, id: docId, name: edit.name.trim(), uid: edit.uid.trim(), username: edit.username.trim() };
      await setDoc(doc(db, 'moderators', docId), {
        ...saved,
        active: saved.status === 'Active',
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });

      // Sync moderator flags onto matching user document if present
      const matchedUser = users.find(u => u.id === saved.uid || u.uid === saved.uid);
      if (matchedUser) {
        await updateDoc(doc(db, 'users', matchedUser.id), {
          isModerator: saved.status === 'Active',
          moderatorTag: saved.status === 'Active' && saved.tag,
          moderatorPermissions: saved.permissions,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      logAudit({
        action: 'Save Moderator Access',
        category: 'Content & Moderation',
        target: saved.name,
        targetId: saved.uid,
        description: `Saved moderator profile (${saved.status}) with ${saved.permissions.length} permission(s) in Firestore.`,
      });

      setMods(old => (old.some(m => m.id === saved.id) ? old.map(m => (m.id === saved.id ? saved : m)) : [saved, ...old]));
      setSelected(saved.id);
      setEdit(null);
      notify('Moderator access saved to Firestore.');
    } catch (err) {
      notify(formatFirestoreError(err, 'moderators'));
    } finally {
      setSaving(false);
    }
  };

  const toggleModStatus = async () => {
    if (!current) return;
    const nextStatus: 'Active' | 'Disabled' = current.status === 'Active' ? 'Disabled' : 'Active';
    setSaving(true);
    try {
      await updateDoc(doc(db, 'moderators', current.id), {
        status: nextStatus,
        active: nextStatus === 'Active',
        login: nextStatus === 'Active',
        updatedAt: serverTimestamp(),
      });
      setMods(old => old.map(m => (m.id === current.id ? { ...m, status: nextStatus, login: nextStatus === 'Active' } : m)));
      logAudit({
        action: nextStatus === 'Active' ? 'Enable Moderator' : 'Disable Moderator',
        category: 'Content & Moderation',
        target: current.name,
        targetId: current.uid,
        description: `Changed moderator status to ${nextStatus}.`,
      });
      notify(`Moderator ${nextStatus === 'Active' ? 'enabled' : 'disabled'} in Firestore.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update moderator status.');
    } finally {
      setSaving(false);
    }
  };

  const runAction = async () => {
    if (!target || !reason.trim()) {
      notify('Select an existing user and enter a reason.');
      return;
    }
    setSaving(true);
    try {
      const actor = auth.currentUser?.email || current?.name || 'Admin';
      let label = action;
      const userPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      let nextUser = { ...target };

      if (action === 'Issue Warning') {
        const w = target.warnings + 1;
        userPatch.warningCount = w;
        userPatch.warnings = w;
        nextUser.warnings = w;
        if (w >= 5) {
          label = 'Fifth warning — auto-suspended';
          userPatch.status = 'Suspended';
          userPatch.isSuspended = true;
          nextUser.status = 'Suspended';
        }
        await addDoc(collection(db, 'user_warnings'), {
          userId: target.id,
          uid: target.uid,
          username: target.username,
          message: reason.trim(),
          warningNumber: w,
          issuedBy: actor,
          createdAt: serverTimestamp(),
        });
      } else if (action === 'Suspend Account') {
        userPatch.status = 'Suspended';
        userPatch.isSuspended = true;
        userPatch.suspensionReason = reason.trim();
        nextUser.status = 'Suspended';
      } else if (action === 'Restore Account') {
        userPatch.status = 'Active';
        userPatch.isSuspended = false;
        userPatch.isBlocked = false;
        nextUser.status = 'Active';
      } else if (action === 'Block Device') {
        userPatch.deviceBlocked = true;
        userPatch.isDeviceBlocked = true;
        nextUser.device = true;
        await addDoc(collection(db, 'device_bans'), {
          uid: target.id,
          username: target.username,
          reason: reason.trim(),
          status: 'Active',
          createdBy: actor,
          createdAt: serverTimestamp(),
        });
      } else if (action === 'Unblock Device') {
        userPatch.deviceBlocked = false;
        userPatch.isDeviceBlocked = false;
        nextUser.device = false;
      } else if (action === 'Disable Party') {
        userPatch.isPartyEnabled = false;
        userPatch.partyEnabled = false;
        nextUser.party = false;
      } else if (action === 'Enable Party') {
        userPatch.isPartyEnabled = true;
        userPatch.partyEnabled = true;
        nextUser.party = true;
      } else if (action === 'Unlock 25 Seats') {
        userPatch.maxPartySeats = 25;
        userPatch.partySeats = 25;
        nextUser.seats = 25;
      } else if (action === 'End Live') {
        userPatch.isLive = false;
        nextUser.live = false;
        const liveSnap = await getDocs(query(collection(db, 'live_sessions'), where('hostId', '==', target.id), limit(10)));
        for (const ls of liveSnap.docs) {
          await updateDoc(ls.ref, { status: 'ended', isLive: false, endedBy: actor, endedAt: serverTimestamp() });
        }
      }

      await updateDoc(doc(db, 'users', target.id), userPatch);
      logAudit({
        action: label,
        category: 'Content & Moderation',
        target: `${target.name} (${target.username || target.uid})`,
        targetId: target.id,
        description: reason.trim(),
      });

      setUsers(old => old.map(u => (u.id === target.id ? nextUser : u)));
      setUidInput('');
      setReason('');
      notify(label === 'Fifth warning — auto-suspended' ? 'Fifth warning reached: account auto-suspended in Firestore.' : 'Moderation action applied in Firestore.');
      const freshLogs = await fetchAuditLogsFromFirestore();
      setLogs(freshLogs);
    } catch (err) {
      notify(formatFirestoreError(err, `users/${target.id}`));
    } finally {
      setSaving(false);
    }
  };

  const resolveReport = async (rep: ReportRow) => {
    setSaving(true);
    try {
      await updateDoc(doc(db, rep.sourceCollection, rep.id), {
        status: 'Resolved',
        resolvedBy: auth.currentUser?.email || 'Admin',
        resolvedAt: serverTimestamp(),
      });
      setReports(old => old.map(r => (r.id === rep.id ? { ...r, status: 'Resolved' } : r)));
      logAudit({
        action: 'Resolve User Report',
        category: 'Content & Moderation',
        target: rep.reportedUser,
        targetId: rep.id,
        description: `Resolved report (${rep.reason}).`,
      });
      notify('Report marked Resolved in Firestore.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update report.');
    } finally {
      setSaving(false);
    }
  };

  const add = () =>
    setEdit({
      id: 'new-' + Date.now(),
      name: '',
      username: '',
      uid: '',
      status: 'Active',
      tag: true,
      login: true,
      permissions: ['View user details', 'Issue warnings'],
    });

  return (
    <div className="mod-page">
      <style>{`
        .mod-page{padding:22px;color:#f6efff}.mod-head{display:flex;align-items:center;gap:13px;margin-bottom:14px}.mod-head h1{margin:0 0 4px;font-size:23px}.mod-head p{margin:0;color:#aa9abc;font-size:12px}.mod-head>div:nth-child(2){flex:1}.mod-head-icon{background:linear-gradient(140deg,#963cff,#5015a0);padding:13px;border-radius:13px}.mod-btn{background:linear-gradient(100deg,#8b2cf0,#5413a6);color:white;border:1px solid #a65cff;padding:10px 13px;border-radius:8px;display:inline-flex;gap:7px;align-items:center;font-size:11px;cursor:pointer}.mod-btn:disabled,.mod-secondary:disabled{opacity:.55;cursor:not-allowed}.mod-error{padding:10px 13px;background:#35131f;border:1px solid #8a334a;border-radius:8px;color:#ffc4d0;font-size:11px;margin-bottom:14px;display:flex;align-items:center;gap:8px}.mod-stats{display:grid;grid-template-columns:repeat(5,1fr);gap:9px;margin-bottom:14px}.mod-stat,.mod-card,.mod-side{background:linear-gradient(145deg,#1d1230,#100a1d);border:1px solid #3b2755;border-radius:11px;padding:13px}.mod-stat small,.mod-stat b{display:block}.mod-stat small{color:#ad9cbe;font-size:10px}.mod-stat b{font-size:20px;margin-top:5px}.mod-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:13px}.mod-tabs button{background:#180f29;color:#c9b8df;border:1px solid #45305e;padding:10px 12px;border-radius:8px;font-size:10px;cursor:pointer}.mod-tabs button.active{background:#7424d7;color:white}.mod-layout{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(280px,.8fr);gap:12px}.mod-card h2,.mod-side h2{font-size:14px;margin:0 0 12px;display:flex;align-items:center;gap:7px}.mod-toolbar{display:flex;gap:8px;margin-bottom:12px}.mod-toolbar input,.mod-side input,.mod-side select,.mod-card input,.mod-card select{background:#0d0817;border:1px solid #4b3466;color:white;padding:10px;border-radius:7px;min-width:0;box-sizing:border-box}.mod-toolbar input{flex:1}.mod-table{width:100%;border-collapse:collapse;min-width:650px}.mod-table th,.mod-table td{text-align:left;padding:10px 8px;border-bottom:1px solid #332345;font-size:10px}.mod-table th{color:#cbb8e2;background:#211532}.mod-table td small,.mod-table td b{display:block}.mod-table td small{color:#a99aba;margin-top:4px}.mod-table tr.chosen{background:#321b4c}.mod-table tbody tr{cursor:pointer}.mod-tag{display:inline-block;padding:4px 7px;border-radius:20px;background:#39205a;border:1px solid #9b61dc;color:#eddbff;font-size:8px;font-weight:800}.mod-ok{color:#6ce5a9}.mod-disabled{color:#ff9eaa}.mod-side label{display:block;font-size:10px;color:#cbbadd;margin:10px 0}.mod-side label input,.mod-side label select{display:block;width:100%;margin-top:5px}.mod-check{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #332345;font-size:10px}.mod-check input,.mod-perms input{accent-color:#a04bff}.mod-perms{display:grid;gap:8px;margin:12px 0}.mod-perms label{display:flex;align-items:center;gap:8px;margin:0}.mod-full{width:100%;justify-content:center;margin-top:10px}.mod-card p{font-size:11px;color:#a99aba;line-height:1.6}.mod-card>label{display:block;margin:12px 0;font-size:10px}.mod-card>label input,.mod-card>label select{display:block;width:100%;margin-top:5px}.mod-target{padding:10px;background:#211532;border:1px solid #62408b;border-radius:8px;font-size:10px;display:grid;gap:5px}.mod-target small{color:#ad9aba}.mod-warning-scale{display:flex;gap:8px;margin:18px 0}.mod-warning-scale i{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#2a1a3d;border:1px solid #765095;font-style:normal}.mod-warning-scale i.hit{background:#7c351c;border-color:#ff9d4c}.mod-toast{position:fixed;bottom:24px;right:22px;background:#211735;border:1px solid #8152b3;padding:12px 16px;border-radius:9px;font-size:11px;z-index:100}.mod-secondary{background:#211532;border:1px solid #65418b;color:white;padding:9px;border-radius:7px;font-size:10px;display:inline-flex;align-items:center;gap:5px;cursor:pointer}.mod-scroll{overflow:auto}@media(max-width:950px){.mod-layout{grid-template-columns:1fr}.mod-stats{grid-template-columns:repeat(3,1fr)}}@media(max-width:600px){.mod-page{padding:12px 9px}.mod-head{flex-wrap:wrap}.mod-stats{grid-template-columns:1fr 1fr}.mod-toolbar{flex-wrap:wrap}.mod-toolbar input{width:100%;flex:auto}}
      `}</style>

      <div className="mod-head">
        <div className="mod-head-icon"><ShieldCheck /></div>
        <div>
          <h1>Moderator Management</h1>
          <p>Live Firestore moderation · assign moderator tags, manage user safety and audit every action.</p>
        </div>
        <button className="mod-secondary" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
        <button className="mod-btn" onClick={add}><Plus size={15} /> Assign Moderator</button>
      </div>

      {error && <div className="mod-error"><AlertTriangle size={15} /> {error}</div>}

      <div className="mod-stats">
        {[
          ['Moderators', mods.length],
          ['Active', mods.filter(m => m.status === 'Active').length],
          ['Open Reports', reports.filter(r => r.status !== 'Resolved').length],
          ['Suspended Users', users.filter(u => /suspend|block/i.test(u.status)).length],
          ['Action Logs', logs.length],
        ].map(([k, v]) => (
          <div className="mod-stat" key={String(k)}><small>{k}</small><b>{v}</b></div>
        ))}
      </div>

      <div className="mod-tabs">
        {['Moderators', 'User Moderation', 'Reports & Reviews', 'Action Logs', 'Permission Settings'].map(t => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      {tab === 'Moderators' && (
        <div className="mod-layout">
          <section className="mod-card">
            <div className="mod-toolbar">
              <input placeholder="Search moderator name, username or UID" value={search} onChange={e => setSearch(e.target.value)} />
              <button className="mod-secondary" onClick={add}><Plus size={14} /> Assign</button>
            </div>
            <div className="mod-scroll">
              <table className="mod-table">
                <thead>
                  <tr>
                    <th>Moderator</th>
                    <th>UID</th>
                    <th>Tag</th>
                    <th>Login</th>
                    <th>Permissions</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {mods
                    .filter(m => (m.name + m.username + m.uid).toLowerCase().includes(search.toLowerCase()))
                    .map(m => (
                      <tr key={m.id} className={selected === m.id ? 'chosen' : ''} onClick={() => setSelected(m.id)}>
                        <td><b>{m.name}</b><small>{m.username || '—'}</small></td>
                        <td>{m.uid}</td>
                        <td>{m.tag ? <span className="mod-tag">MODERATOR</span> : 'Off'}</td>
                        <td>{m.login ? 'Enabled' : 'Disabled'}</td>
                        <td>{m.permissions.length} powers</td>
                        <td className={m.status === 'Active' ? 'mod-ok' : 'mod-disabled'}>{m.status}</td>
                        <td><button className="mod-secondary" onClick={e => { e.stopPropagation(); setEdit({ ...m }); }}>Edit</button></td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {loading && <p style={{ padding: 14 }}>Loading moderators from Firestore…</p>}
              {!loading && mods.length === 0 && <p style={{ padding: 14 }}>No moderators assigned in Firestore yet. Click "Assign Moderator" to add one.</p>}
            </div>
          </section>

          <aside className="mod-side">
            {edit ? (
              <>
                <h2>{edit.id.startsWith('new-') ? 'Assign Moderator' : 'Moderator Access Setup'}</h2>
                <label>Existing User UID<input value={edit.uid} onChange={e => setEdit({ ...edit, uid: e.target.value })} placeholder="Enter app user UID" /></label>
                <label>Display Name<input value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></label>
                <label>Username<input value={edit.username} onChange={e => setEdit({ ...edit, username: e.target.value })} placeholder="@username" /></label>
                <div className="mod-check"><span>Show Moderator profile tag</span><input type="checkbox" checked={edit.tag} onChange={e => setEdit({ ...edit, tag: e.target.checked })} /></div>
                <div className="mod-check"><span>Moderator login access</span><input type="checkbox" checked={edit.login} onChange={e => setEdit({ ...edit, login: e.target.checked })} /></div>
                <div className="mod-check">
                  <span>Account status</span>
                  <select value={edit.status} onChange={e => setEdit({ ...edit, status: e.target.value as 'Active' | 'Disabled' })}>
                    <option>Active</option><option>Disabled</option>
                  </select>
                </div>
                <h2>Grant Permissions</h2>
                <div className="mod-perms">
                  {perms.map(p => (
                    <label key={p}>
                      <input
                        type="checkbox"
                        checked={edit.permissions.includes(p)}
                        onChange={e => setEdit({ ...edit, permissions: e.target.checked ? [...edit.permissions, p] : edit.permissions.filter(x => x !== p) })}
                      />
                      {p}
                    </label>
                  ))}
                </div>
                <button className="mod-btn mod-full" onClick={() => void saveMod()} disabled={saving}>
                  <Check size={14} /> {saving ? 'Saving…' : 'Save Moderator'}
                </button>
                <button className="mod-secondary mod-full" onClick={() => setEdit(null)}>Cancel</button>
              </>
            ) : current ? (
              <>
                <h2>Moderator Profile</h2>
                <h3>{current.name}</h3>
                <p>{current.username || '—'} · UID {current.uid}</p>
                <span className="mod-tag">MODERATOR</span>
                <div className="mod-check"><span>Login Access</span><b>{current.login ? 'Enabled' : 'Disabled'}</b></div>
                <div className="mod-check"><span>Moderator Status</span><b>{current.status}</b></div>
                <h2>Granted Powers</h2>
                {current.permissions.map(p => (
                  <div className="mod-check" key={p}><span>{p}</span><b className="mod-ok">✓</b></div>
                ))}
                <button className="mod-btn mod-full" onClick={() => setEdit({ ...current })}>Edit Access</button>
                <button className="mod-secondary mod-full" onClick={() => void toggleModStatus()} disabled={saving}>
                  {current.status === 'Active' ? 'Disable Moderator' : 'Enable Moderator'}
                </button>
              </>
            ) : (
              <p>Select a moderator from the table or assign a new moderator.</p>
            )}
          </aside>
        </div>
      )}

      {tab === 'User Moderation' && (
        <div className="mod-layout">
          <section className="mod-card">
            <h2><Users size={17} /> User Moderation Controls</h2>
            <p>Lookup any live Alpha Mate user by UID, document ID, or username to apply real Firestore moderation actions.</p>
            <label>
              Target UID / Username
              <input value={uidInput} onChange={e => setUidInput(e.target.value)} placeholder="Enter user UID or @username" />
            </label>
            {target ? (
              <div className="mod-target">
                <b>{target.name} · {target.username ? `@${target.username.replace(/^@/, '')}` : target.uid}</b>
                <small>UID {target.uid} · Warnings {target.warnings}/5 · {target.status}</small>
                <small>Party: {target.party ? 'ON' : 'OFF'} · Live: {target.live ? 'ON' : 'OFF'} · Device: {target.device ? 'Blocked' : 'Clear'} · Seats: {target.seats}</small>
              </div>
            ) : uidInput.trim() ? (
              <p>No matching user found in loaded Firestore users ({users.length} users loaded).</p>
            ) : null}
            <label>
              Action
              <select value={action} onChange={e => setAction(e.target.value)}>
                {['Issue Warning', 'Suspend Account', 'Restore Account', 'Block Device', 'Unblock Device', 'Disable Party', 'Enable Party', 'Unlock 25 Seats', 'End Live'].map(x => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Reason / Evidence
              <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Required for Firestore audit trail" />
            </label>
            <button className="mod-btn mod-full" disabled={!target || !reason.trim() || saving} onClick={() => void runAction()}>
              {saving ? 'Applying…' : 'Apply Action & Record in Firestore'}
            </button>
          </section>

          <section className="mod-card">
            <h2><AlertTriangle size={17} /> Warning Threshold Policy</h2>
            <div className="mod-warning-scale">
              {[1, 2, 3, 4, 5].map(n => (
                <i key={n} className={n <= (target?.warnings || 0) ? 'hit' : ''}>{n}</i>
              ))}
            </div>
            <p><b>Warnings 1–4:</b> warning count is incremented on the user document and logged in `user_warnings`.</p>
            <p><b>Warning 5:</b> account is automatically suspended (`isSuspended: true`, `status: 'Suspended'`). </p>
            <p>Super Admin can restore accounts at any time after review.</p>
          </section>
        </div>
      )}

      {tab === 'Reports & Reviews' && (
        <div className="mod-card">
          <h2><MessageSquareWarning size={17} /> Report Review Queue</h2>
          <div className="mod-scroll">
            <table className="mod-table">
              <thead>
                <tr>
                  <th>Report ID</th>
                  <th>Reported User</th>
                  <th>Reporter</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {reports.map(r => (
                  <tr key={r.sourceCollection + ':' + r.id}>
                    <td>{r.id}</td>
                    <td>{r.reportedUser}</td>
                    <td>{r.reporter}</td>
                    <td>{r.reason}</td>
                    <td>{r.status}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button className="mod-secondary" onClick={() => { setUidInput(r.reportedUser); setTab('User Moderation'); }}>
                        <Eye size={13} /> Review
                      </button>
                      {r.status !== 'Resolved' && (
                        <button className="mod-secondary" onClick={() => void resolveReport(r)} disabled={saving}>
                          <Check size={13} /> Resolve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && reports.length === 0 && (
              <p style={{ padding: 14 }}>No open user reports in Firestore (`reports` / `user_reports`).</p>
            )}
          </div>
        </div>
      )}

      {tab === 'Action Logs' && (
        <div className="mod-card">
          <h2><History size={17} /> Moderator Action Audit Trail</h2>
          <div className="mod-scroll">
            <table className="mod-table">
              <thead>
                <tr>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Timestamp</th>
                  <th>Reason / Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map(l => (
                  <tr key={l.id + l.timestamp}>
                    <td>{l.actor}</td>
                    <td>{l.action}</td>
                    <td>{l.target} {l.targetId ? `· ${l.targetId}` : ''}</td>
                    <td>{new Date(l.timestamp).toLocaleString()}</td>
                    <td>{l.description || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && logs.length === 0 && (
              <p style={{ padding: 14 }}>No moderation audit events recorded in Firestore yet.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'Permission Settings' && (
        <div className="mod-card">
          <h2><LockKeyhole size={17} /> Permission Matrix</h2>
          {perms.map(p => (
            <div className="mod-check" key={p}>
              <span>{p}</span>
              <b>{mods.filter(m => m.permissions.includes(p)).length} moderators</b>
            </div>
          ))}
          <p>Four-seat party capacity stays available by default. Unlocking the 25-seat party option is a separate elevated permission synced to Firestore.</p>
        </div>
      )}

      {toast && <div className="mod-toast">{toast}</div>}
    </div>
  );
}
