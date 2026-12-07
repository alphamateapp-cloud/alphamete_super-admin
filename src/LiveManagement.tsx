import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './adminApi';
import { Radio, RefreshCw, Ban, CheckCircle, Pause, Bell, History, Users } from 'lucide-react';

type Room = {
  collection: string;
  id: string;
  host: string;
  username: string;
  uid: string;
  uniqueId?: string;
  avatarUrl?: string;
  roomName?: string;
  profileFound?: boolean;
  type: string;
  users: number;
  capacity: number;
  scoreA: number;
  scoreB: number;
  country: string;
  status: 'Active' | 'Suspended' | 'Ended' | string;
  isActiveNow?: boolean;
  started: string;
  endedAt?: string;
  updatedAt?: string;
  participants?: Array<{ uid: string; name: string; role: string }>;
  reason: string;
};

type TabKey = 'All Active' | 'Solo Live' | 'Party Rooms' | 'PK & Team' | 'Room History';
type HistoryFilter = 'All History' | 'Solo Live' | 'Party' | 'PK & Team';

const mapSectionToTab = (section?: string): TabKey => {
  if (section === 'Active Live Sessions') return 'Solo Live';
  if (section === 'Party Rooms') return 'Party Rooms';
  if (section === 'PK & Team Matches') return 'PK & Team';
  if (section === 'Room & Live History') return 'Room History';
  return 'All Active';
};

const formatDateTime = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
};

export default function LiveManagement({ section = 'Live & Party Management' }: { section?: string }) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<TabKey>(() => mapSectionToTab(section));
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('All History');
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState('24 Hours');
  const [sendNotice, setSendNotice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [globalConfirm, setGlobalConfirm] = useState<'party' | 'live' | null>(null);
  const [removeConfirm, setRemoveConfirm] = useState(false);
  const [lastSync, setLastSync] = useState('');

  useEffect(() => {
    setTab(mapSectionToTab(section));
  }, [section]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const r = await api.get('/api/admin/live-sessions');
      const d = r.data as { ok?: boolean; sessions?: Room[]; notice?: string; error?: string };
      if (!d.ok) throw new Error(d.error || 'Could not load live sessions');
      const nextSessions = d.sessions || [];
      setRooms(nextSessions);
      setLastSync(new Date().toLocaleTimeString());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Live session loading failed');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(t);
  }, [load]);

  const activeRooms = useMemo(() => rooms.filter(r => r.status === 'Active'), [rooms]);
  const historyRooms = useMemo(() => rooms.filter(r => r.status !== 'Active'), [rooms]);

  const activeCollections = useMemo(
    () => Array.from(new Set(rooms.map(r => r.collection).filter(Boolean))),
    [rooms],
  );

  const isHistoryTab = tab === 'Room History';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const pool = isHistoryTab ? historyRooms : activeRooms;

    return pool.filter(r => {
      if (isHistoryTab) {
        const matchesHistType =
          historyFilter === 'All History' ||
          (historyFilter === 'Solo Live' && r.type === 'Solo Live') ||
          (historyFilter === 'Party' && r.type === 'Party') ||
          (historyFilter === 'PK & Team' && (r.type === 'PK Match' || r.type === 'Team'));
        if (!matchesHistType) return false;
      } else {
        const matchesActiveType =
          tab === 'All Active' ||
          (tab === 'Solo Live' && r.type === 'Solo Live') ||
          (tab === 'Party Rooms' && r.type === 'Party') ||
          (tab === 'PK & Team' && (r.type === 'PK Match' || r.type === 'Team'));
        if (!matchesActiveType) return false;
      }

      if (!q) return true;
      return [r.id, r.host, r.username, r.uid, r.uniqueId, r.roomName, r.collection, r.status]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [activeRooms, historyRooms, isHistoryTab, tab, historyFilter, search]);

  const selected = useMemo(() => {
    const inFiltered = filtered.find(x => x.collection + '/' + x.id === selectedKey);
    if (inFiltered) return inFiltered;
    return filtered[0] || null;
  }, [filtered, selectedKey]);

  const stats = useMemo(() => {
    const soloNow = activeRooms.filter(r => r.type === 'Solo Live').length;
    const partyNow = activeRooms.filter(r => r.type === 'Party').length;
    const pkTeamNow = activeRooms.filter(r => r.type === 'PK Match' || r.type === 'Team').length;
    const viewersNow = activeRooms.reduce((n, r) => n + r.users, 0);
    return {
      soloNow,
      partyNow,
      pkTeamNow,
      viewersNow,
      historyTotal: historyRooms.length,
    };
  }, [activeRooms, historyRooms]);

  const runAction = async (kind: 'suspend' | 'allow' | 'end' | 'notice' | 'remove_stuck') => {
    if (!selected) return;
    setBusy(true);
    try {
      const r = await api.post(
        '/api/admin/live-sessions/' +
          encodeURIComponent(selected.collection) +
          '/' +
          encodeURIComponent(selected.id) +
          '/action',
        { action: kind, reason: reason || 'Admin moderation', duration, sendNotice },
      );
      if (!r.data?.ok) throw new Error(r.data?.error || 'Action failed');
      setNotice(
        kind === 'suspend'
          ? 'Live session suspended and moved out of active live rooms.'
          : kind === 'allow'
            ? 'Session access restored to active status.'
            : kind === 'end'
              ? 'Live session ended and archived in Room & Live History.'
              : kind === 'remove_stuck'
                ? 'Stuck live card closed and moved to Room & Live History.'
                : 'Admin notice sent to host.',
      );
      setRemoveConfirm(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  const runGlobalControl = async (kind: 'party' | 'live', disabled: boolean) => {
    setBusy(true);
    try {
      const r = await api.post('/api/admin/live-global-control', { kind, disabled });
      if (!r.data?.ok) throw new Error(r.data?.error || 'Global control failed');
      setNotice(
        (kind === 'party' ? 'Party Rooms' : 'Solo Live') +
          ' global control saved to Firestore (' +
          (disabled ? 'Disabled' : 'Enabled') +
          ').',
      );
      setGlobalConfirm(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Global control failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lm">
      <style>{`
        .lm{padding:22px;color:#f8f2ff}
        .lm-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px}
        .lm-head h1{margin:0;font-size:23px;display:flex;align-items:center;gap:10px}
        .lm-head p{margin:5px 0 0;color:#b6a4c9;font-size:12px}
        .lm button{cursor:pointer}
        .lm-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid #63447d;background:#211532;color:#fff;border-radius:8px;padding:9px 12px;font-size:11px;font-weight:600}
        .lm-btn:hover{background:#2d1c44}
        .lm-btn:disabled{opacity:.55;cursor:not-allowed}
        .lm-primary{background:#7d2acb;border-color:#a35be0}
        .lm-danger{background:#69202e;border-color:#b84c62}
        .lm-stats{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin:12px 0}
        .lm-stat,.lm-panel{border:1px solid #422d59;background:#160e23;border-radius:11px;padding:13px}
        .lm-stat small,.lm-stat b{display:block}
        .lm-stat small{color:#bba9ce;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
        .lm-stat b{font-size:22px;margin-top:6px;font-variant-numeric:tabular-nums}
        .lm-stat.live-accent{border-color:#2b6b50;background:linear-gradient(145deg,#12241c,#160e23)}
        .lm-stat.history-accent{border-color:#533b6e}
        .lm-grid{display:grid;grid-template-columns:minmax(0,1.38fr) minmax(300px,.62fr);gap:12px}
        .lm-tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
        .lm-tabs button{display:inline-flex;align-items:center;gap:6px;border:1px solid #513766;background:#211532;color:#ddcbea;border-radius:8px;padding:8px 12px;font-size:11px;font-weight:600}
        .lm-tabs button.active{background:#7d2acb;border-color:#a35be0;color:white}
        .lm-tabs button.history-tab.active{background:#473068;border-color:#9b72cf;color:#f6ebff}
        .lm-badge-count{padding:1px 6px;border-radius:999px;background:rgba(255,255,255,.14);font-size:10px}
        .lm-subfilters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
        .lm-subfilters button{border:1px solid #46315d;background:#1a1029;color:#cbb8de;border-radius:7px;padding:5px 10px;font-size:11px;font-weight:600}
        .lm-subfilters button.active{background:#34204c;border-color:#8d5fc0;color:#fff}
        .lm-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:10px}
        .lm-toolbar input{flex:1;min-width:0;background:#0c0713;border:1px solid #4a345d;border-radius:7px;color:white;padding:10px;font-size:12px}
        .lm-toolbar span{color:#b6a4c9;font-size:11px;white-space:nowrap}
        .lm-tablewrap{overflow:auto}
        .lm-table{width:100%;border-collapse:collapse;min-width:590px}
        .lm-table th,.lm-table td{text-align:left;padding:10px 8px;border-bottom:1px solid #392747;font-size:11px;vertical-align:middle}
        .lm-table th{color:#c9b6db;background:#251735}
        .lm-table tbody tr{cursor:pointer}
        .lm-table tbody tr:hover{background:#231533}
        .lm-table tr.sel{background:#38204d}
        .lm-table small{display:block;color:#aa98bb;margin-top:3px;font-size:10px}
        .lm-hostcell{display:flex;align-items:center;gap:9px;min-width:190px}
        .lm-avatar{width:38px;height:38px;border-radius:50%;object-fit:cover;border:1px solid #8054a2;background:#332143;flex:0 0 auto}
        .lm-avatar-fallback{display:grid;place-items:center;font-weight:700;color:#e8d7ff}
        .lm-hostmeta{min-width:0}
        .lm-hostmeta b{display:block}
        .lm-pill{display:inline-flex;align-items:center;gap:5px;border-radius:20px;padding:4px 9px;background:#183d2d;color:#8ee3b7;font-size:10px;font-weight:700}
        .lm-pill.suspended{background:#4b3016;color:#f2d18e}
        .lm-pill.ended{background:#2c2238;color:#c3b2d6;border:1px solid #4d3b63}
        .lm-live-dot{width:6px;height:6px;border-radius:50%;background:#4ade80;display:inline-block}
        .lm-empty{padding:28px 16px;text-align:center;color:#bba9ce;font-size:12px;line-height:1.6}
        .lm-panel h2{font-size:14px;margin:0 0 12px}
        .lm-detail{display:grid;grid-template-columns:1fr 1fr;gap:8px}
        .lm-detail div{background:#211532;border:1px solid #3c294e;border-radius:7px;padding:9px;min-width:0}
        .lm-detail small,.lm-detail b{display:block;overflow-wrap:anywhere}
        .lm-detail small{font-size:9px;color:#ad9abc}
        .lm-detail b{font-size:11px;margin-top:4px}
        .lm-field{display:block;color:#cbb9dc;font-size:11px;margin:12px 0}
        .lm-field input:not([type=checkbox]),.lm-field select{display:block;width:100%;margin-top:5px;padding:9px;border:1px solid #4b345e;background:#0d0816;color:white;border-radius:7px;box-sizing:border-box}
        .lm-field-check{display:flex;align-items:center;gap:8px;color:#cbb9dc;font-size:11px;margin:12px 0}
        .lm-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}
        .lm-status-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 12px;border-radius:8px;margin:10px 0;font-size:11px;background:#152c22;color:#9de8c0;border:1px solid #2b624a}
        .lm-alert{padding:10px;border-radius:8px;margin:10px 0;font-size:10px;background:#2b2011;color:#f2d49a;border:1px solid #74562c;line-height:1.5}
        .lm-info-box{padding:10px;border-radius:8px;margin:10px 0;font-size:11px;background:#1f1630;color:#d6c5eb;border:1px solid #4f386b;line-height:1.5}
        .lm-success{padding:10px;margin:10px 0;background:#123326;color:#9ae8bc;border:1px solid #2d6f52;border-radius:8px;font-size:11px}
        .lm-error{padding:10px;margin:10px 0;background:#3b1720;color:#ffb7c1;border:1px solid #7c3044;border-radius:8px;font-size:11px}
        .lm-global{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
        .lm-modal{position:fixed;inset:0;background:#05020bdc;z-index:300;display:grid;place-items:center;padding:16px}
        .lm-modal>div{max-width:420px;width:100%;background:#1b1128;border:1px solid #745094;border-radius:12px;padding:18px}
        .lm-modal h3{margin:0 0 8px;font-size:16px}
        .lm-modal p{font-size:11px;color:#c0afcf;line-height:1.6}
        @media(max-width:900px){.lm-grid{grid-template-columns:1fr}.lm-stats{grid-template-columns:repeat(2,1fr)}}
        @media(max-width:600px){.lm{padding:12px 9px}.lm-head h1{font-size:19px}.lm-stats{grid-template-columns:repeat(2,1fr)}}
      `}</style>

      <div className="lm-head">
        <div>
          <h1>
            {isHistoryTab ? <History size={22} /> : <Radio size={22} />}
            {section === 'Live & Party Management' ? 'Live & Party Management' : section}
          </h1>
          <p>
            Active tabs show ONLY hosts &amp; party rooms live right now · Closed &amp; past sessions are separated in Room &amp; Live History
          </p>
        </div>
        <button className="lm-btn" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh Now'}
        </button>
      </div>

      <div className="lm-status-bar">
        <CheckCircle size={14} />
        LIVE MONITOR · <b>{activeRooms.length}</b> running right now · <b>{historyRooms.length}</b> in Room &amp; Live History
        {activeCollections.length ? ' · Sources: ' + activeCollections.join(', ') : ''}
        {lastSync ? ' · Synced ' + lastSync : ''}
      </div>

      {notice && <div className="lm-success">{notice}</div>}
      {error && <div className="lm-error">{error}</div>}

      <div className="lm-stats">
        <div className="lm-stat live-accent">
          <small>Solo Live Now</small>
          <b>{stats.soloNow.toLocaleString()}</b>
        </div>
        <div className="lm-stat live-accent">
          <small>Active Party Rooms Now</small>
          <b>{stats.partyNow.toLocaleString()}</b>
        </div>
        <div className="lm-stat">
          <small>Active PK / Team</small>
          <b>{stats.pkTeamNow.toLocaleString()}</b>
        </div>
        <div className="lm-stat">
          <small>Live Viewers Now</small>
          <b>{stats.viewersNow.toLocaleString()}</b>
        </div>
        <div className="lm-stat history-accent">
          <small>Room &amp; Live History</small>
          <b>{stats.historyTotal.toLocaleString()}</b>
        </div>
      </div>

      <div className="lm-global">
        <button className="lm-btn lm-danger" onClick={() => setGlobalConfirm('party')}>
          Disable All Party Rooms
        </button>
        <button className="lm-btn lm-danger" onClick={() => setGlobalConfirm('live')}>
          Disable All Live / PK / Team
        </button>
        <button className="lm-btn" onClick={() => void runGlobalControl('party', false)} disabled={busy}>
          Enable All Party
        </button>
        <button className="lm-btn" onClick={() => void runGlobalControl('live', false)} disabled={busy}>
          Enable All Live
        </button>
      </div>

      <div className="lm-grid">
        <section className="lm-panel">
          <div className="lm-tabs">
            {(
              [
                ['All Active', activeRooms.length],
                ['Solo Live', stats.soloNow],
                ['Party Rooms', stats.partyNow],
                ['PK & Team', stats.pkTeamNow],
                ['Room History', stats.historyTotal],
              ] as Array<[TabKey, number]>
            ).map(([key, count]) => (
              <button
                key={key}
                className={`${tab === key ? 'active' : ''} ${key === 'Room History' ? 'history-tab' : ''}`}
                onClick={() => setTab(key)}
              >
                {key === 'Room History' ? <History size={13} /> : key === 'Party Rooms' ? <Users size={13} /> : <Radio size={13} />}
                {key === 'Room History' ? 'Room & Live History' : key}
                <span className="lm-badge-count">{count}</span>
              </button>
            ))}
          </div>

          {isHistoryTab && (
            <div className="lm-subfilters">
              {(['All History', 'Solo Live', 'Party', 'PK & Team'] as HistoryFilter[]).map(f => (
                <button
                  key={f}
                  className={historyFilter === f ? 'active' : ''}
                  onClick={() => setHistoryFilter(f)}
                >
                  {f === 'Party' ? 'Party Room History' : f === 'Solo Live' ? 'Solo Live History' : f}
                </button>
              ))}
            </div>
          )}

          <div className="lm-toolbar">
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={
                isHistoryTab
                  ? 'Search past rooms, hosts, UID or room ID…'
                  : 'Search currently live host, UID, room name or room ID…'
              }
            />
            <span>
              {filtered.length} {isHistoryTab ? 'history record' : 'active session'}
              {filtered.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="lm-tablewrap">
            <table className="lm-table">
              <thead>
                <tr>
                  <th>Host / Room</th>
                  <th>Type</th>
                  <th>{isHistoryTab ? 'Last Viewers' : 'Live Viewers'}</th>
                  <th>{isHistoryTab ? 'Started / Ended' : 'Score / Started'}</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr
                    key={r.collection + '/' + r.id}
                    className={selected?.id === r.id && selected.collection === r.collection ? 'sel' : ''}
                    onClick={() => setSelectedKey(r.collection + '/' + r.id)}
                  >
                    <td>
                      <div className="lm-hostcell">
                        {r.avatarUrl ? (
                          <img
                            className="lm-avatar"
                            src={r.avatarUrl}
                            alt={r.host + ' profile'}
                            onError={e => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : (
                          <div className="lm-avatar lm-avatar-fallback">
                            {(r.host || 'U').slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div className="lm-hostmeta">
                          <b>{r.host || 'Unknown Host'}</b>
                          <small>
                            @{r.username || '—'} · UID {r.uid || '—'}
                          </small>
                          <small>
                            {r.roomName || r.id} · {r.collection}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>{r.type}</td>
                    <td>{r.users.toLocaleString()}</td>
                    <td>
                      {isHistoryTab ? (
                        <div>
                          <div>Start: {formatDateTime(r.started)}</div>
                          <small>End: {formatDateTime(r.endedAt || r.updatedAt)}</small>
                        </div>
                      ) : r.type === 'PK Match' || r.type === 'Team' ? (
                        `${r.scoreA} VS ${r.scoreB}`
                      ) : (
                        formatDateTime(r.started)
                      )}
                    </td>
                    <td>
                      <span
                        className={
                          'lm-pill ' +
                          (r.status === 'Suspended' ? 'suspended' : r.status !== 'Active' ? 'ended' : '')
                        }
                      >
                        {r.status === 'Active' && <span className="lm-live-dot" />}
                        {r.status === 'Active' ? 'LIVE ON' : r.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {loading && !rooms.length ? (
              <div className="lm-empty">Loading live sessions from Firestore…</div>
            ) : !filtered.length ? (
              <div className="lm-empty">
                {tab === 'Solo Live'
                  ? `0 solo hosts live right now. Only broadcasters actively live appear here (${historyRooms.filter(r => r.type === 'Solo Live').length} past solo sessions in Room & Live History).`
                  : tab === 'Party Rooms'
                    ? `0 party rooms running right now. Only currently active room cards appear here (${historyRooms.filter(r => r.type === 'Party').length} closed party rooms in Room & Live History).`
                    : tab === 'PK & Team'
                      ? '0 active PK or Team matches running right now.'
                      : tab === 'All Active'
                        ? `0 live streams or party rooms running right now. ${historyRooms.length} past session(s) are available in Room & Live History.`
                        : 'No past room or live history records found for this filter (0 records).'}
              </div>
            ) : null}
          </div>
        </section>

        <aside className="lm-panel">
          <h2>{isHistoryTab ? 'Room / Live History Details' : 'Selected Live / Room Details'}</h2>
          {selected ? (
            <>
              <div className="lm-hostcell" style={{ marginBottom: 12 }}>
                {selected.avatarUrl ? (
                  <img
                    className="lm-avatar"
                    style={{ width: 56, height: 56 }}
                    src={selected.avatarUrl}
                    alt={selected.host + ' profile'}
                  />
                ) : (
                  <div className="lm-avatar lm-avatar-fallback" style={{ width: 56, height: 56 }}>
                    {(selected.host || 'U').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="lm-hostmeta">
                  <b>{selected.host || 'Unknown Host'}</b>
                  <small>@{selected.username || '—'}</small>
                  <small>Firebase UID: {selected.uid || '—'}</small>
                  <small>Unique ID: {selected.uniqueId || '—'}</small>
                </div>
              </div>

              <div className="lm-detail">
                {[
                  ['Host', selected.host],
                  ['Username', selected.username || '—'],
                  ['Firebase User ID', selected.uid || '—'],
                  ['Unique User ID', selected.uniqueId || '—'],
                  ['Profile Match', selected.profileFound ? 'Matched with users collection' : 'Room record only'],
                  ['Room / Party Name', selected.roomName || '—'],
                  ['Room ID', selected.id],
                  ['Collection', selected.collection],
                  ['Type', selected.type],
                  ['Status', selected.status === 'Active' ? 'LIVE ON' : selected.status],
                  ['Viewers', selected.users],
                  ['Capacity', selected.capacity || '—'],
                  ['Country', selected.country || '—'],
                  ['Started At', formatDateTime(selected.started)],
                  ['Ended / Last Updated', formatDateTime(selected.endedAt || selected.updatedAt)],
                  ['Reason', selected.reason || '—'],
                ].map(([k, v]) => (
                  <div key={String(k)}>
                    <small>{k}</small>
                    <b>{String(v)}</b>
                  </div>
                ))}
              </div>

              {Array.isArray(selected.participants) && selected.participants.length > 0 && (
                <div className="lm-info-box" style={{ marginTop: 10 }}>
                  <div style={{ fontWeight: 700, marginBottom: 6 }}>
                    Room Participants &amp; Seats ({selected.participants.length})
                  </div>
                  <div style={{ display: 'grid', gap: 4, maxHeight: 130, overflowY: 'auto' }}>
                    {selected.participants.map(p => (
                      <div key={p.uid + p.role} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                        <span>{p.name}</span>
                        <span style={{ opacity: 0.7 }}>{p.role} · {p.uid.slice(0, 10)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.status === 'Active' ? (
                <>
                  <label className="lm-field">
                    Moderation reason
                    <input
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                      placeholder="Policy violation / report reason"
                    />
                  </label>
                  <label className="lm-field">
                    Suspend duration
                    <select value={duration} onChange={e => setDuration(e.target.value)}>
                      <option>24 Hours</option>
                      <option>48 Hours</option>
                      <option>7 Days</option>
                      <option>30 Days</option>
                      <option>Until manually unblocked</option>
                    </select>
                  </label>
                  <label className="lm-field-check">
                    <input
                      type="checkbox"
                      checked={sendNotice}
                      onChange={e => setSendNotice(e.target.checked)}
                    />
                    Send notice to host
                  </label>
                  <div className="lm-actions">
                    <button className="lm-btn lm-danger" disabled={busy} onClick={() => void runAction('suspend')}>
                      <Pause size={14} /> Suspend Live
                    </button>
                    <button className="lm-btn lm-danger" disabled={busy} onClick={() => void runAction('end')}>
                      <Ban size={14} /> End Live Now
                    </button>
                    <button className="lm-btn" disabled={busy} onClick={() => void runAction('notice')}>
                      <Bell size={14} /> Send Notice
                    </button>
                    <button className="lm-btn lm-danger" disabled={busy} onClick={() => setRemoveConfirm(true)}>
                      <Ban size={14} /> Remove Stuck Card
                    </button>
                  </div>
                  <p className="lm-alert">
                    Use Remove Stuck Card if a room card stayed frozen after the broadcast stopped. It marks the room ended and moves it to Room &amp; Live History.
                  </p>
                </>
              ) : (
                <>
                  <div className="lm-info-box">
                    This session is in <b>Room &amp; Live History</b> ({selected.status}). It is not running in the live list right now.
                  </div>
                  {selected.status === 'Suspended' && (
                    <div className="lm-actions">
                      <button className="lm-btn lm-primary" disabled={busy} onClick={() => void runAction('allow')}>
                        <CheckCircle size={14} /> Allow / Restore Access
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          ) : (
            <div className="lm-empty">
              {isHistoryTab
                ? 'Select a historical room or live record to inspect its details.'
                : 'No active session selected. Only currently live hosts and running party rooms appear in active tabs.'}
            </div>
          )}
        </aside>
      </div>

      {removeConfirm && selected && (
        <div className="lm-modal">
          <div>
            <h3>Remove stuck live card?</h3>
            <p>
              This marks the room as ended, clears active viewer counters, moves it from the active list into Room &amp; Live History, and writes an admin audit log.
            </p>
            <div className="lm-actions">
              <button className="lm-btn" onClick={() => setRemoveConfirm(false)}>
                Cancel
              </button>
              <button className="lm-btn lm-danger" disabled={busy} onClick={() => void runAction('remove_stuck')}>
                Confirm Remove Card
              </button>
            </div>
          </div>
        </div>
      )}

      {globalConfirm && (
        <div className="lm-modal">
          <div>
            <h3>Confirm global shutdown</h3>
            <p>
              This updates the global app control in Firestore (`app_controls/live_party`). It affects live users immediately when enforced by the mobile app. Continue?
            </p>
            <div className="lm-actions">
              <button className="lm-btn" onClick={() => setGlobalConfirm(null)}>
                Cancel
              </button>
              <button className="lm-btn lm-danger" disabled={busy} onClick={() => void runGlobalControl(globalConfirm, true)}>
                Confirm Disable
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}