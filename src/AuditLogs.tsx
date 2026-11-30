import { useEffect, useMemo, useState } from 'react';
import { Activity, Search, Download, ShieldCheck, Eye, X, FileText, AlertTriangle } from 'lucide-react';
import { fetchAuditLogsFromFirestore, type AuditRecord } from './auditTrail';

const fmt = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString();
};

const BASE_CATEGORIES = [
  'Authentication',
  'Staff & Permissions',
  'Finance & Coins',
  'User Management',
  'Live & Party',
  'Content & Moderation',
  'Support',
  'System Settings',
  'Security',
  'Administration',
  'Store & Gifts',
  'VIP & Levels',
  'Other',
];

export default function AuditLogs() {
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All Categories');
  const [result, setResult] = useState('All Results');
  const [range, setRange] = useState('All Time');
  const [selected, setSelected] = useState<AuditRecord | null>(null);

  const loadLogs = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAuditLogsFromFirestore();
      setRecords(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit logs from Firestore.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>(BASE_CATEGORIES);
    for (const r of records) {
      if (r.category) set.add(r.category);
    }
    return Array.from(set);
  }, [records]);

  const filtered = useMemo(() => records.filter(r => {
    const q = [r.id, r.actor, r.actorId, r.action, r.category, r.target, r.targetId, r.description, r.ip]
      .join(' ')
      .toLowerCase();
    const age = Date.now() - new Date(r.timestamp).getTime();
    return (!query || q.includes(query.toLowerCase())) &&
      (category === 'All Categories' || r.category === category) &&
      (result === 'All Results' || r.result === result) &&
      (range === 'All Time' ||
        (range === '24 Hours' && age <= 86400000) ||
        (range === '7 Days' && age <= 604800000) ||
        (range === '30 Days' && age <= 2592000000));
  }), [records, query, category, result, range]);

  const exportCsv = () => {
    const cols: (keyof AuditRecord)[] = [
      'id', 'timestamp', 'actor', 'actorId', 'role', 'action', 'category',
      'target', 'targetId', 'description', 'before', 'after', 'result', 'ip', 'userAgent',
    ];
    const csv = [cols.join(','), ...filtered.map(r => cols.map(k => JSON.stringify(String(r[k] ?? ''))).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'alpha-mate-audit-logs.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="audit-page">
      <style>{`
        .audit-page{padding:22px;color:#f7f0ff}.al-head{display:flex;align-items:center;gap:13px;margin-bottom:15px}.al-icon{width:48px;height:48px;border-radius:14px;background:linear-gradient(140deg,#9b39f2,#4b168e);display:grid;place-items:center}.al-head h1{margin:0;font-size:23px}.al-head p{margin:5px 0 0;color:#ad9cbe;font-size:11px}.al-head button{margin-left:auto;display:inline-flex;align-items:center;gap:7px;cursor:pointer}.al-error{display:flex;align-items:center;gap:8px;padding:11px 13px;margin-bottom:14px;border:1px solid #8a334a;background:#35131f;border-radius:9px;color:#ffc4d0;font-size:11px}.al-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px}.al-stat,.al-panel{border:1px solid #3c2852;background:linear-gradient(145deg,#1c122b,#100a1c);border-radius:12px;padding:14px}.al-stat small,.al-stat b{display:block}.al-stat small{color:#b5a3c8;font-size:9px}.al-stat b{font-size:20px;margin-top:7px}.al-toolbar{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.al-search{display:flex;align-items:center;gap:8px;padding:0 10px;border:1px solid #4b3264;background:#0d0817;border-radius:8px;min-width:220px;flex:1}.al-search input{width:100%;padding:10px 0;background:transparent;border:0;outline:0;color:white;font-size:10px}.al-toolbar select,.al-btn{padding:9px 11px;border:1px solid #4b3264;border-radius:8px;background:#1a1028;color:#e4d6f2;font-size:10px;display:inline-flex;align-items:center;gap:6px;cursor:pointer}.al-btn.primary{background:linear-gradient(100deg,#8d27e8,#5815a8);border-color:#a75df0;color:#fff}.al-table-wrap{overflow:auto}.al-table{width:100%;min-width:980px;border-collapse:collapse}.al-table th{text-align:left;background:#241632;color:#cbb9df;padding:10px 8px;font-size:9px}.al-table td{padding:10px 8px;border-bottom:1px solid #30203f;font-size:10px;vertical-align:top}.al-table td small{display:block;color:#a995bd;margin-top:4px}.al-pill{display:inline-block;padding:4px 8px;border-radius:20px;background:#332343;color:#d9c2f3;font-size:9px}.al-pill.success{background:#123b2c;color:#80e5b1}.al-pill.failed{background:#4a1826;color:#ffabb8}.al-empty{text-align:center;color:#b5a3c8;padding:35px;font-size:11px;display:grid;place-items:center;gap:8px}.al-modal-bg{position:fixed;inset:0;z-index:220;background:#05020bdc;display:grid;place-items:center;padding:14px}.al-modal{width:min(720px,100%);max-height:90vh;overflow:auto;padding:19px;background:#1a1029;border:1px solid #76509b;border-radius:13px}.al-modal h2{margin:0 0 6px;font-size:17px}.al-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:14px 0}.al-grid div{padding:10px;border:1px solid #432e59;border-radius:8px;background:#130c20;min-width:0}.al-grid small,.al-grid b{display:block}.al-grid small{font-size:9px;color:#ad9cbe}.al-grid b{font-size:11px;margin-top:5px;overflow-wrap:anywhere;white-space:pre-wrap}.al-modal-head{display:flex;justify-content:space-between;gap:10px}.al-close{border:0;background:transparent;color:#fff;cursor:pointer}.al-foot{font-size:9px;color:#a995bd;line-height:1.6}@media(max-width:800px){.al-stats{grid-template-columns:repeat(2,1fr)}}@media(max-width:600px){.audit-page{padding:13px 9px}.al-head h1{font-size:19px}.al-stats{grid-template-columns:1fr 1fr}.al-grid{grid-template-columns:1fr}.al-toolbar select{flex:1}}
      `}</style>
      <div className="al-head">
        <div className="al-icon"><ShieldCheck size={25} /></div>
        <div>
          <h1>Audit Logs</h1>
          <p>Live Firestore administrative activity ledger · accountability · security review</p>
        </div>
        <button className="al-btn" onClick={() => void loadLogs()} disabled={loading}>
          <Activity size={14} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div className="al-error">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      <div className="al-stats">
        <div className="al-stat"><small>Total Events</small><b>{records.length}</b></div>
        <div className="al-stat"><small>Successful Actions</small><b>{records.filter(x => x.result === 'Success').length}</b></div>
        <div className="al-stat"><small>Failed / Blocked</small><b>{records.filter(x => x.result !== 'Success').length}</b></div>
        <div className="al-stat"><small>Last 24 Hours</small><b>{records.filter(x => Date.now() - new Date(x.timestamp).getTime() <= 86400000).length}</b></div>
      </div>

      <div className="al-toolbar">
        <label className="al-search">
          <Search size={15} />
          <input placeholder="Search actor, action, UID, record ID..." value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <select value={category} onChange={e => setCategory(e.target.value)}>
          <option>All Categories</option>
          {categories.map(x => <option key={x}>{x}</option>)}
        </select>
        <select value={result} onChange={e => setResult(e.target.value)}>
          <option>All Results</option>
          <option>Success</option>
          <option>Failed</option>
          <option>Blocked</option>
        </select>
        <select value={range} onChange={e => setRange(e.target.value)}>
          <option>All Time</option>
          <option>24 Hours</option>
          <option>7 Days</option>
          <option>30 Days</option>
        </select>
        <button className="al-btn primary" onClick={exportCsv} disabled={filtered.length === 0}>
          <Download size={14} /> Export CSV
        </button>
      </div>

      <section className="al-panel">
        <div className="al-table-wrap">
          <table className="al-table">
            <thead>
              <tr>
                <th>Timestamp / Event ID</th>
                <th>Actor</th>
                <th>Action / Category</th>
                <th>Target Record</th>
                <th>Result</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(r => (
                <tr key={r.id + r.timestamp}>
                  <td><b>{fmt(r.timestamp)}</b><small>{r.id}</small></td>
                  <td><b>{r.actor}</b><small>{r.role} · {r.actorId || 'ID unavailable'}</small></td>
                  <td><b>{r.action}</b><small>{r.category}</small></td>
                  <td><b>{r.target}</b><small>{r.targetId || '—'}</small></td>
                  <td><span className={'al-pill ' + (r.result === 'Success' ? 'success' : 'failed')}>{r.result}</span></td>
                  <td><button className="al-btn" onClick={() => setSelected(r)}><Eye size={13} /> View</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading && <div className="al-empty">Loading audit logs from Alpha Mate Firestore…</div>}
          {!loading && !filtered.length && (
            <div className="al-empty">
              <FileText size={25} />
              <p>No audit events match these filters.</p>
              <span>Administrative actions recorded in Firestore will appear here automatically.</span>
            </div>
          )}
        </div>
      </section>

      {selected && (
        <div className="al-modal-bg" onClick={() => setSelected(null)}>
          <div className="al-modal" onClick={e => e.stopPropagation()}>
            <div className="al-modal-head">
              <div>
                <h2>Audit Event Details</h2>
                <p className="al-foot">{selected.id} · {fmt(selected.timestamp)}</p>
              </div>
              <button className="al-close" onClick={() => setSelected(null)}><X size={20} /></button>
            </div>
            <div className="al-grid">
              {[
                ['Actor', selected.actor],
                ['Actor ID', selected.actorId || 'Not available'],
                ['Role', selected.role],
                ['Action', selected.action],
                ['Category', selected.category],
                ['Target', selected.target],
                ['Target ID', selected.targetId || 'Not available'],
                ['Result', selected.result],
                ['Description', selected.description || '—'],
                ['Previous Value', selected.before || 'Not recorded'],
                ['New Value', selected.after || 'Not recorded'],
                ['Source Collection', selected.sourceCollection || 'admin_audit_logs'],
                ['IP Address', selected.ip || 'Not captured'],
                ['Device / Browser', selected.userAgent || 'Not captured'],
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{v}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
