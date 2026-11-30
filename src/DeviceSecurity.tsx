import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './adminApi';
import {
  Shield,
  Smartphone,
  Globe2,
  Search,
  Ban,
  ShieldCheck,
  AlertTriangle,
  Clock3,
  RotateCcw,
  Filter,
  X,
  MapPin,
  UserRound,
  Unlock,
  Lock,
  Plus,
} from 'lucide-react';

type DeviceRecord = {
  id: string;
  userId: string;
  name: string;
  username: string;
  email: string;
  uid: string;
  device: string;
  deviceBrand?: string;
  deviceModel?: string;
  deviceId: string;
  os: string;
  appVersion: string;
  ip: string;
  location: string;
  registeredAt?: string;
  lastSeen: unknown;
  source?: string;
  status: string;
  hasDeviceId: boolean;
  isDeviceLocked?: boolean;
  isIpBanned?: boolean;
  deviceBanId?: string;
  ipBanId?: string;
  lockReason?: string;
  accountsOnDevice?: number;
  accountsOnIp?: number;
};

type BanRecord = {
  id: string;
  type: string;
  lockType?: string;
  target: string;
  userId?: string;
  userName?: string;
  reason: string;
  duration: string;
  active: boolean;
  createdAt: unknown;
  expiresAt: unknown;
  createdBy: string;
};

type SecurityEvent = {
  id: string;
  type: string;
  target: string;
  reason: string;
  createdBy: string;
  createdAt: unknown;
};

type Overview = {
  devices: DeviceRecord[];
  deviceBans: BanRecord[];
  ipBans: BanRecord[];
  events?: SecurityEvent[];
  counts: {
    users: number;
    devices: number;
    lockedDevices?: number;
    ipsTracked?: number;
    deviceBans: number;
    ipBans: number;
    activityEvents?: number;
    deviceSessionDocs?: number;
  };
  notice?: string;
};

const tabs = [
  'Device Management',
  'IP Tracking & Blocking',
  'Location & Login Activity',
  'Permanent Ban List',
  'Security History',
];

const stamp = (v: unknown) => {
  if (!v) return 'Not recorded';
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString();
  }
  if (typeof v === 'object' && v && 'seconds' in v) {
    return new Date(Number((v as { seconds: number }).seconds) * 1000).toLocaleString();
  }
  return 'Recorded';
};

const dash = (v: unknown) => (v === undefined || v === null || v === '' ? 'Not recorded' : String(v));

export default function DeviceSecurity() {
  const [tab, setTab] = useState(tabs[0]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All Status');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'device' | 'ip' | 'activity'>('all');
  const [data, setData] = useState<Overview | null>(null);
  const [selected, setSelected] = useState<DeviceRecord | null>(null);

  // Action modals
  const [modal, setModal] = useState<'lock' | 'device' | 'ip' | 'register' | null>(null);
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('Permanent');
  const [deviceTarget, setDeviceTarget] = useState('');
  const [ipTarget, setIpTarget] = useState('');

  // Register/Update device form state
  const [regBrand, setRegBrand] = useState('');
  const [regModel, setRegModel] = useState('');
  const [regDeviceId, setRegDeviceId] = useState('');
  const [regOs, setRegOs] = useState('');
  const [regAppVersion, setRegAppVersion] = useState('');
  const [regIp, setRegIp] = useState('');
  const [regLocation, setRegLocation] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [confirmRevokeId, setConfirmRevokeId] = useState('');

  const notify = (m: string) => {
    setToast(m);
    window.setTimeout(() => setToast(prev => (prev === m ? '' : prev)), 4000);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await api.get('/api/admin/security/overview');
      if (!r.data?.ok) {
        throw new Error(r.data?.diagnosticMessage || r.data?.error || 'Could not load Firestore security data');
      }
      const next = r.data as Overview;
      setData(next);
      setSelected(old =>
        old ? next.devices.find(x => x.id === old.id) || next.devices[0] || null : next.devices[0] || null,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Security data could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const records = data?.devices || [];

  const filtered = useMemo(
    () =>
      records.filter(r => {
        const matchesStatus =
          status === 'All Status' ||
          (status === 'Locked' ? Boolean(r.isDeviceLocked) : r.status === status);
        if (!matchesStatus) return false;
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return [r.name, r.username, r.email, r.uid, r.device, r.deviceId, r.os, r.ip, r.location, r.source]
          .join(' ')
          .toLowerCase()
          .includes(q);
      }),
    [records, status, search],
  );

  const openLockModal = (rec: DeviceRecord) => {
    setSelected(rec);
    setDeviceTarget(rec.deviceId || `user-device-lock:${rec.userId}`);
    setReason('');
    setDuration('Permanent');
    setModal('lock');
  };

  const openDeviceBanModal = (rec: DeviceRecord) => {
    setSelected(rec);
    setDeviceTarget(rec.deviceId || '');
    setReason('');
    setDuration('Permanent');
    setModal('device');
  };

  const openIpModal = (initialIp = '', rec?: DeviceRecord) => {
    if (rec) setSelected(rec);
    setIpTarget(initialIp);
    setReason('');
    setDuration('Permanent');
    setModal('ip');
  };

  const openRegisterModal = (rec: DeviceRecord) => {
    setSelected(rec);
    setRegBrand(rec.deviceBrand || '');
    setRegModel(rec.deviceModel || (rec.device !== 'Not registered' ? rec.device : ''));
    setRegDeviceId(rec.deviceId || '');
    setRegOs(rec.os !== 'Not registered' ? rec.os : '');
    setRegAppVersion(rec.appVersion || '');
    setRegIp(rec.ip || '');
    setRegLocation(rec.location || '');
    setModal('register');
  };

  const submitBan = async () => {
    if (modal === 'lock' && selected) {
      if (!reason.trim()) {
        notify('Please enter a reason to lock this device.');
        return;
      }
      setSaving(true);
      try {
        const r = await api.post('/api/admin/security/device-lock', {
          userId: selected.userId,
          locked: true,
          deviceId: deviceTarget.trim(),
          reason: reason.trim(),
          duration,
        });
        if (!r.data?.ok) throw new Error(r.data?.error || 'Could not lock device');
        setModal(null);
        setReason('');
        notify(`Device locked for ${selected.name}. Firestore updated.`);
        await load();
      } catch (e) {
        notify(e instanceof Error ? e.message : 'Unable to lock device.');
      } finally {
        setSaving(false);
      }
      return;
    }

    const target = modal === 'device' ? deviceTarget.trim() : ipTarget.trim();
    if (!target) {
      notify(modal === 'device' ? 'Enter a Device ID / Fingerprint to ban.' : 'Enter an IP address to block.');
      return;
    }
    if (!reason.trim()) {
      notify('A reason is required.');
      return;
    }
    setSaving(true);
    try {
      const r = await api.post('/api/admin/security/bans', {
        type: modal,
        target,
        userId: selected?.userId || '',
        userName: selected?.name || '',
        reason: reason.trim(),
        duration,
      });
      if (!r.data?.ok) throw new Error(r.data?.error || 'Ban could not be saved');
      setModal(null);
      setReason('');
      setIpTarget('');
      setDeviceTarget('');
      notify(
        `${modal === 'device' ? 'Device ban' : 'IP block'} saved to Firebase (${r.data.linkedUsers ?? 0} linked user(s) locked).`,
      );
      await load();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to save restriction.');
    } finally {
      setSaving(false);
    }
  };

  const unlockDevice = async (rec: DeviceRecord) => {
    setSaving(true);
    try {
      const r = await api.post('/api/admin/security/device-lock', {
        userId: rec.userId,
        locked: false,
        deviceId: rec.deviceId,
        reason: 'Unlocked by administrator',
      });
      if (!r.data?.ok) throw new Error(r.data?.error || 'Could not unlock device');
      notify(`Device unlocked for ${rec.name}.`);
      await load();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to unlock device.');
    } finally {
      setSaving(false);
    }
  };

  const submitRegisterDevice = async () => {
    if (!selected) return;
    if (!regModel.trim() && !regDeviceId.trim() && !regIp.trim()) {
      notify('Enter at least a Mobile Device Model, Device ID, or IP Address.');
      return;
    }
    setSaving(true);
    try {
      const r = await api.post('/api/admin/security/register-device', {
        userId: selected.userId,
        deviceBrand: regBrand.trim(),
        deviceModel: regModel.trim(),
        deviceId: regDeviceId.trim(),
        os: regOs.trim(),
        appVersion: regAppVersion.trim(),
        ip: regIp.trim(),
        location: regLocation.trim(),
      });
      if (!r.data?.ok) throw new Error(r.data?.error || 'Could not register device info');
      setModal(null);
      notify(`Device & IP telemetry saved for ${selected.name} in Firestore.`);
      await load();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Failed to save device registration.');
    } finally {
      setSaving(false);
    }
  };

  const revoke = async (type: string, id: string) => {
    setSaving(true);
    try {
      const normalizedType = type === 'ip' ? 'ip' : 'device';
      const r = await api.delete('/api/admin/security/bans/' + normalizedType + '/' + encodeURIComponent(id));
      if (!r.data?.ok) throw new Error(r.data?.error || 'Unblock failed');
      setConfirmRevokeId('');
      notify('Restriction revoked and linked accounts restored.');
      await load();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Unable to revoke restriction.');
    } finally {
      setSaving(false);
    }
  };

  const allBans = [...(data?.deviceBans || []), ...(data?.ipBans || [])];
  const visibleBans = allBans.filter(b =>
    [b.target, b.reason, b.type, b.userName, b.userId, b.createdBy]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase()),
  );

  const events = data?.events || [];
  const visibleEvents = useMemo(
    () =>
      events.filter(ev => {
        if (historyFilter === 'device' && !ev.type.includes('device')) return false;
        if (historyFilter === 'ip' && !ev.type.includes('ip')) return false;
        if (historyFilter === 'activity' && !['device_activity', 'device_registered'].includes(ev.type)) return false;
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return [ev.type, ev.target, ev.reason, ev.createdBy].join(' ').toLowerCase().includes(q);
      }),
    [events, historyFilter, search],
  );

  const ipRecords = useMemo(() => records.filter(x => Boolean(x.ip)), [records]);
  const locationRecords = useMemo(() => records.filter(x => Boolean(x.location || x.lastSeen || x.ip)), [records]);

  return (
    <div className="security-page">
      <header className="security-heading">
        <div className="security-title-icon">
          <Shield size={23} />
        </div>
        <div>
          <h1>Device, IP &amp; Location Security</h1>
          <p>
            Live Alpha Mate device registration, mobile model detection, IP tracking, device lock &amp; ban controls
          </p>
        </div>
        <button className="security-refresh" onClick={() => void load()} disabled={loading}>
          <RotateCcw size={15} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </header>

      <div className="security-preview-note">
        <ShieldCheck size={15} />
        LIVE FIRESTORE TELEMETRY · {data?.counts.users ?? 0} users scanned · {data?.counts.deviceSessionDocs ?? 0}{' '}
        deviceSessions · {data?.counts.ipsTracked ?? 0} unique IP(s) · {data?.counts.lockedDevices ?? 0} locked device(s)
      </div>

      {error && (
        <div className="security-preview-note" style={{ borderColor: '#8d364f', background: '#381520', color: '#ffb8c7' }}>
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      <section className="security-stats">
        {[
          { label: 'Registered Users', value: data?.counts.users ?? 0, sub: 'Live Firestore users', icon: UserRound },
          {
            label: 'Mobile Devices Identified',
            value: data?.counts.devices ?? 0,
            sub: `${data?.counts.deviceSessionDocs ?? 0} deviceSessions`,
            icon: Smartphone,
          },
          {
            label: 'Locked / Banned Devices',
            value: Math.max(data?.counts.lockedDevices ?? 0, data?.counts.deviceBans ?? 0),
            sub: `${data?.counts.deviceBans ?? 0} active ban record(s)`,
            icon: Lock,
          },
          {
            label: 'Tracked / Blocked IPs',
            value: `${data?.counts.ipsTracked ?? 0} / ${data?.counts.ipBans ?? 0}`,
            sub: 'Unique IPs tracked / blocked',
            icon: Globe2,
          },
        ].map(x => {
          const Icon = x.icon;
          return (
            <article key={x.label}>
              <span>
                <Icon size={19} />
              </span>
              <div>
                <small>{x.label}</small>
                <b>{x.value}</b>
                <em>{x.sub}</em>
              </div>
            </article>
          );
        })}
      </section>

      <nav className="security-tabs">
        {tabs.map(t => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </nav>

      {tab === 'Device Management' && (
        <div className="security-layout">
          <section className="security-list">
            <div className="security-filters">
              <label>
                <Search size={15} />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search user, UID, mobile model, device ID, email or IP"
                />
              </label>
              <select value={status} onChange={e => setStatus(e.target.value)}>
                <option>All Status</option>
                <option>Trusted</option>
                <option>Flagged</option>
                <option>Banned</option>
                <option>Locked</option>
              </select>
              <button
                onClick={() => {
                  setSearch('');
                  setStatus('All Status');
                }}
              >
                <Filter size={14} /> Reset
              </button>
            </div>

            <div className="security-table-scroll">
              <table className="security-table">
                <thead>
                  <tr>
                    <th>User / Account</th>
                    <th>Mobile Device &amp; Registration</th>
                    <th>IP Address / Location</th>
                    <th>Last Seen</th>
                    <th>Device Lock</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(r => (
                    <tr
                      key={r.id}
                      className={selected?.id === r.id ? 'selected' : ''}
                      onClick={() => setSelected(r)}
                    >
                      <td>
                        <b>{r.name}</b>
                        <small>
                          @{dash(r.username)} · {r.uid}
                        </small>
                        <small>{dash(r.email)}</small>
                      </td>
                      <td>
                        <b>{r.device}</b>
                        <small>
                          {dash(r.os)}
                          {r.appVersion ? ` · v${r.appVersion}` : ''}
                        </small>
                        <small>
                          ID: {dash(r.deviceId)}
                          {(r.accountsOnDevice ?? 0) > 1 ? ` · ⚠ ${r.accountsOnDevice} accounts` : ''}
                        </small>
                      </td>
                      <td>
                        <b>{dash(r.ip)}</b>
                        <small>{dash(r.location)}</small>
                        {(r.accountsOnIp ?? 0) > 1 && <small>⚠ Shared by {r.accountsOnIp} accounts</small>}
                      </td>
                      <td>
                        <b>{stamp(r.lastSeen)}</b>
                        <small>Source: {r.source || 'users'}</small>
                      </td>
                      <td>
                        <span className={'security-status ' + (r.isDeviceLocked ? 'banned' : 'trusted')}>
                          {r.isDeviceLocked ? 'Locked' : 'Unlocked'}
                        </span>
                      </td>
                      <td>
                        <span className={'security-status ' + r.status.toLowerCase()}>{r.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {loading ? (
                <div className="security-empty">Loading Firestore users, deviceSessions &amp; IP telemetry…</div>
              ) : (
                !filtered.length && (
                  <div className="security-empty">No matching user or device records found (0 records).</div>
                )
              )}
            </div>

            <footer className="security-table-footer">
              <span>
                Showing {filtered.length} device record(s) across {data?.counts.users ?? 0} users
              </span>
              <span>
                Merged from users/{'{uid}'}/deviceSessions, security_events (device_activity), and user profiles.
              </span>
            </footer>
          </section>

          {selected && (
            <aside className="security-detail">
              <div className="security-detail-top">
                <h2>Account &amp; Device Profile</h2>
                <span className={'security-status ' + (selected.isDeviceLocked ? 'banned' : selected.status.toLowerCase())}>
                  {selected.isDeviceLocked ? 'Device Locked' : selected.status}
                </span>
              </div>

              <div className="security-user">
                <div className="security-avatar">
                  <Smartphone size={22} />
                </div>
                <div>
                  <b>{selected.name}</b>
                  <small>
                    @{dash(selected.username)} · {selected.uid}
                  </small>
                </div>
              </div>

              <h3>Mobile Device &amp; IP Registration</h3>
              <dl>
                {[
                  ['Email', selected.email],
                  ['Firebase User ID', selected.userId],
                  ['Mobile Brand & Model', selected.device],
                  ['Device ID / Fingerprint', selected.deviceId],
                  ['Operating System', selected.os],
                  ['App Version', selected.appVersion],
                  [
                    'IP Address',
                    selected.ip
                      ? `${selected.ip}${(selected.accountsOnIp ?? 0) > 1 ? ` (${selected.accountsOnIp} accounts)` : ''}`
                      : '',
                  ],
                  ['Location', selected.location],
                  ['Registered At', stamp(selected.registeredAt)],
                  ['Last Activity', stamp(selected.lastSeen)],
                  ['Telemetry Source', selected.source || 'users profile'],
                  ['Device Lock State', selected.isDeviceLocked ? 'LOCKED / BANNED' : 'Unlocked'],
                  ['Restriction Reason', selected.lockReason || '—'],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{dash(v)}</dd>
                  </div>
                ))}
              </dl>

              <div className="security-caution">
                <AlertTriangle size={14} />
                Locking a device immediately sets <b>isDeviceLocked</b> &amp; <b>isDeviceBanned</b> on the user profile,
                deviceSessions, and central <b>device_bans</b> registry.
              </div>

              <div className="security-actions">
                {selected.isDeviceLocked ? (
                  <button
                    disabled={saving}
                    style={{ borderColor: '#2d7a58', background: '#164632', color: '#9cf5c9' }}
                    onClick={() => void unlockDevice(selected)}
                  >
                    <Unlock size={14} /> {saving ? 'Unlocking…' : 'Unlock Device'}
                  </button>
                ) : (
                  <button
                    className="security-danger"
                    disabled={saving}
                    onClick={() => openLockModal(selected)}
                  >
                    <Lock size={14} /> Lock Device
                  </button>
                )}

                <button
                  className="security-danger"
                  disabled={saving}
                  onClick={() => openDeviceBanModal(selected)}
                >
                  <Ban size={14} /> Ban Device ID
                </button>

                <button disabled={saving} onClick={() => openIpModal(selected.ip || '', selected)}>
                  <Globe2 size={14} /> Block IP Address
                </button>

                <button disabled={saving} onClick={() => openRegisterModal(selected)}>
                  <Plus size={14} /> Register / Edit Device
                </button>
              </div>
            </aside>
          )}
        </div>
      )}

      {tab === 'IP Tracking & Blocking' && (
        <section className="security-panel">
          <div className="security-panel-head">
            <div className="security-panel-title">
              <Globe2 size={22} />
              <div>
                <h2>IP Tracking &amp; Blocking ({ipRecords.length} tracked record(s))</h2>
                <p>
                  Live IP addresses merged from deviceSessions, security_events (device_activity), ip_logs, and user profiles.
                </p>
              </div>
            </div>
            <button className="security-refresh" onClick={() => openIpModal('')}>
              <Ban size={14} /> Block IP Address
            </button>
          </div>
          <div className="security-table-scroll">
            <table className="security-table">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Mobile Device</th>
                  <th>IP Address</th>
                  <th>Shared Accounts</th>
                  <th>Location</th>
                  <th>Last Seen</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {ipRecords.map(x => (
                  <tr key={x.id}>
                    <td>
                      <b>{x.name}</b>
                      <small>{dash(x.email)} · {x.uid}</small>
                    </td>
                    <td>
                      <b>{x.device}</b>
                      <small>{dash(x.os)}</small>
                    </td>
                    <td>
                      <b>{x.ip}</b>
                    </td>
                    <td>{x.accountsOnIp || 1} account(s)</td>
                    <td>{dash(x.location)}</td>
                    <td>{stamp(x.lastSeen)}</td>
                    <td>
                      <span className={'security-status ' + (x.isIpBanned ? 'banned' : x.status.toLowerCase())}>
                        {x.isIpBanned ? 'IP Blocked' : x.status}
                      </span>
                    </td>
                    <td>
                      {x.isIpBanned && x.ipBanId ? (
                        <button
                          className="security-unblock-btn"
                          disabled={saving}
                          onClick={() => void revoke('ip', x.ipBanId!)}
                        >
                          <Unlock size={13} /> Unblock IP
                        </button>
                      ) : (
                        <button className="security-unblock-btn" onClick={() => openIpModal(x.ip, x)}>
                          <Ban size={13} /> Block IP
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && !ipRecords.length && (
              <div className="security-empty">
                No IP addresses have been sent by mobile devices to Firestore yet (0 records). You can still block any IP manually using &quot;Block IP Address&quot; or attach device/IP info from Device Management.
              </div>
            )}
          </div>
        </section>
      )}

      {tab === 'Location & Login Activity' && (
        <section className="security-panel">
          <div className="security-panel-head">
            <div className="security-panel-title">
              <MapPin size={22} />
              <div>
                <h2>Location &amp; Login Activity ({locationRecords.length} record(s))</h2>
                <p>Live GPS/city location, mobile device model, IP address, and last-seen timestamps from Firestore.</p>
              </div>
            </div>
          </div>
          <div className="security-table-scroll">
            <table className="security-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Mobile Device</th>
                  <th>Location</th>
                  <th>IP Address</th>
                  <th>Registered</th>
                  <th>Last Seen</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {locationRecords.map(x => (
                  <tr key={x.id}>
                    <td>
                      <b>{x.name}</b>
                      <small>{dash(x.email)}</small>
                    </td>
                    <td>
                      <b>{x.device}</b>
                      <small>{dash(x.os)}</small>
                    </td>
                    <td>{dash(x.location)}</td>
                    <td>{dash(x.ip)}</td>
                    <td>{stamp(x.registeredAt)}</td>
                    <td>{stamp(x.lastSeen)}</td>
                    <td>
                      <span className={'security-status ' + x.status.toLowerCase()}>{x.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && !locationRecords.length && (
              <div className="security-empty">No location or login activity records found in Firestore yet (0 records).</div>
            )}
          </div>
        </section>
      )}

      {tab === 'Permanent Ban List' && (
        <section className="security-panel">
          <div className="security-panel-head">
            <div className="security-panel-title">
              <Ban size={22} />
              <div>
                <h2>Active Device Lock &amp; Ban Registry ({visibleBans.length} record(s))</h2>
                <p>Active device locks, device bans, and IP blocks in Firestore. Click Unblock twice to confirm.</p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="security-refresh"
                onClick={() => {
                  setDeviceTarget('');
                  setReason('');
                  setDuration('Permanent');
                  setModal('device');
                }}
              >
                <Ban size={14} /> Add Device Ban
              </button>
              <button className="security-refresh" onClick={() => openIpModal('')}>
                <Globe2 size={14} /> Add IP Ban
              </button>
            </div>
          </div>
          <div className="security-table-scroll">
            <table className="security-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Target (Device ID / IP)</th>
                  <th>Linked Account</th>
                  <th>Reason</th>
                  <th>Duration / Expiry</th>
                  <th>Created By</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleBans.map(b => (
                  <tr key={b.id}>
                    <td>
                      <span className="security-status banned">
                        {b.lockType === 'device_lock' ? 'Device Lock' : b.type === 'ip' ? 'IP Ban' : 'Device Ban'}
                      </span>
                    </td>
                    <td>
                      <b>{b.target}</b>
                    </td>
                    <td>
                      <b>{dash(b.userName || b.userId)}</b>
                    </td>
                    <td>{b.reason}</td>
                    <td>
                      <b>{b.duration}</b>
                      <small>{b.expiresAt ? 'Expires: ' + stamp(b.expiresAt) : 'No expiry'}</small>
                    </td>
                    <td>{dash(b.createdBy)}</td>
                    <td>
                      {confirmRevokeId === b.id ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="security-unblock-btn confirm"
                            disabled={saving}
                            onClick={() => void revoke(b.type, b.id)}
                          >
                            <Unlock size={13} /> Confirm
                          </button>
                          <button className="security-unblock-btn" onClick={() => setConfirmRevokeId('')}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          className="security-unblock-btn"
                          disabled={saving}
                          onClick={() => setConfirmRevokeId(b.id)}
                        >
                          <Unlock size={13} /> Unblock
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && !visibleBans.length && (
              <div className="security-empty">No active device locks, device bans, or IP bans in Firestore (0 records).</div>
            )}
          </div>
        </section>
      )}

      {tab === 'Security History' && (
        <section className="security-panel">
          <div className="security-panel-head">
            <div className="security-panel-title">
              <Clock3 size={22} />
              <div>
                <h2>Security History ({visibleEvents.length} event(s))</h2>
                <p>Live audit trail of device locks, unlocks, device bans, IP blocks, and mobile login telemetry.</p>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(
                [
                  ['all', 'All Events'],
                  ['device', 'Device Locks / Bans'],
                  ['ip', 'IP Blocks'],
                  ['activity', 'Device Logins'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  className="security-unblock-btn"
                  style={
                    historyFilter === k
                      ? { background: '#7a31cc', borderColor: '#a865f0', color: '#fff' }
                      : undefined
                  }
                  onClick={() => setHistoryFilter(k)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="security-table-scroll">
            <table className="security-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Event Type</th>
                  <th>Target</th>
                  <th>Reason / Device Info</th>
                  <th>Performed By</th>
                </tr>
              </thead>
              <tbody>
                {visibleEvents.map(ev => (
                  <tr key={ev.id}>
                    <td>{stamp(ev.createdAt)}</td>
                    <td>
                      <span
                        className={
                          'security-status ' +
                          (ev.type.includes('revoked') || ev.type.includes('unlocked') || ev.type.includes('activity') || ev.type.includes('registered')
                            ? 'trusted'
                            : 'banned')
                        }
                      >
                        {ev.type}
                      </span>
                    </td>
                    <td>
                      <b>{dash(ev.target)}</b>
                    </td>
                    <td>{dash(ev.reason)}</td>
                    <td>{dash(ev.createdBy)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!loading && !visibleEvents.length && (
              <div className="security-empty">No matching security events recorded in Firestore yet (0 records).</div>
            )}
          </div>
        </section>
      )}

      {(modal === 'lock' || modal === 'device' || modal === 'ip') && (
        <div className="security-modal-bg" onClick={() => setModal(null)}>
          <div className="security-modal" onClick={e => e.stopPropagation()}>
            <button className="security-modal-close" onClick={() => setModal(null)}>
              <X size={17} />
            </button>
            <h2>
              {modal === 'lock'
                ? `Lock Device for ${selected?.name || 'User'}`
                : modal === 'device'
                  ? 'Ban Mobile Device ID'
                  : 'Block IP Address'}
            </h2>
            <p>
              {modal === 'lock'
                ? 'This locks the account and device immediately in Firestore (users, deviceSessions & device_bans).'
                : modal === 'device'
                  ? 'Saves a device ban in Firestore and locks all accounts linked to this Device ID / Fingerprint.'
                  : 'Blocks this IP address in Firestore ip_bans and marks linked user profiles.'}
            </p>
            <label>
              {modal === 'ip' ? 'IP Address' : 'Device ID / Lock Identifier'}
              <input
                value={modal === 'ip' ? ipTarget : deviceTarget}
                onChange={e => (modal === 'ip' ? setIpTarget(e.target.value) : setDeviceTarget(e.target.value))}
                placeholder={modal === 'ip' ? 'e.g. 103.255.4.18' : 'Enter device fingerprint / Android ID'}
              />
            </label>
            <label>
              Restriction Duration
              <select value={duration} onChange={e => setDuration(e.target.value)}>
                <option>Permanent</option>
                <option>24 Hours</option>
                <option>7 Days</option>
                <option>30 Days</option>
              </select>
            </label>
            <label>
              Reason
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Describe the policy violation or security reason"
              />
            </label>
            <div className="security-modal-warning">
              <AlertTriangle size={14} />
              This writes live to Firestore (`device_bans` / `ip_bans`, `users`, and `security_events`). Ensure the Alpha Mate mobile app checks `users/{'{uid}'}.isDeviceLocked` / `isDeviceBanned` and `device_bans` on startup.
            </div>
            <div className="security-modal-actions">
              <button onClick={() => setModal(null)}>Cancel</button>
              <button className="security-danger" disabled={saving} onClick={() => void submitBan()}>
                {saving ? 'Saving…' : modal === 'lock' ? 'Confirm Device Lock' : 'Confirm Restriction'}
              </button>
            </div>
          </div>
        </div>
      )}

      {modal === 'register' && selected && (
        <div className="security-modal-bg" onClick={() => setModal(null)}>
          <div className="security-modal" onClick={e => e.stopPropagation()}>
            <button className="security-modal-close" onClick={() => setModal(null)}>
              <X size={17} />
            </button>
            <h2>Register / Update Device &amp; IP</h2>
            <p>
              Save mobile device details, device fingerprint, IP address, and location for <b>{selected.name}</b> into
              Firestore (`users` + `deviceSessions`).
            </p>
            <label>
              Mobile Brand (e.g. Samsung, Xiaomi, Vivo, Apple)
              <input value={regBrand} onChange={e => setRegBrand(e.target.value)} placeholder="Samsung" />
            </label>
            <label>
              Mobile Device Model (e.g. Galaxy S23, Redmi Note 12)
              <input value={regModel} onChange={e => setRegModel(e.target.value)} placeholder="SM-S911B / Galaxy S23" />
            </label>
            <label>
              Device ID / Installation Fingerprint (auto-generated if blank)
              <input value={regDeviceId} onChange={e => setRegDeviceId(e.target.value)} placeholder="android-id or installation fingerprint" />
            </label>
            <label>
              Operating System &amp; App Version
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input value={regOs} onChange={e => setRegOs(e.target.value)} placeholder="Android 14" />
                <input value={regAppVersion} onChange={e => setRegAppVersion(e.target.value)} placeholder="1.0.5" />
              </div>
            </label>
            <label>
              IP Address &amp; Location
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input value={regIp} onChange={e => setRegIp(e.target.value)} placeholder="e.g. 103.255.4.18" />
                <input value={regLocation} onChange={e => setRegLocation(e.target.value)} placeholder="Lahore, Pakistan" />
              </div>
            </label>
            <div className="security-modal-actions">
              <button onClick={() => setModal(null)}>Cancel</button>
              <button
                disabled={saving}
                style={{ background: '#7a31cc', borderColor: '#a865f0', color: '#fff' }}
                onClick={() => void submitRegisterDevice()}
              >
                {saving ? 'Saving…' : 'Save Device & IP'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="security-toast" onClick={() => setToast('')}>
          {toast}
        </div>
      )}
    </div>
  );
}
