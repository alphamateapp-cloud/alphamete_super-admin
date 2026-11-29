import { useEffect, useState } from 'react';
import { api } from './adminApi';

type Row = Record<string, any>;

function display(value: any): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function') return value.toDate().toLocaleString();
    try { return JSON.stringify(value); } catch { return '[object]'; }
  }
  return String(value);
}

export default function LiveDataModule({ title, moduleKey }: { title: string; moduleKey: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [collections, setCollections] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const response = await api.get(`/api/admin/module-data/${moduleKey}`);
      setRows(response.data.records || []);
      setCollections(response.data.collections || []);
      setNote(response.data.note || '');
    } catch (e: any) {
      setError(e?.response?.data?.diagnosticMessage || e?.message || 'Unable to load Firestore records.');
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [moduleKey]);

  const keys = Array.from(new Set(rows.slice(0, 100).flatMap(row => Object.keys(row).filter(k => !k.startsWith('_'))))).slice(0, 8);

  return <section className="content">
    <div className="page-heading">
      <div><h1>{title}</h1><p>Live records from the shared Alpha Mate Firestore database</p></div>
      <button className="secondary" onClick={() => void load()} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
    </div>
    {collections.length > 0 && <div className="connection"><span className="online-dot" /> Source collections: {collections.join(', ')}</div>}
    {note && <div className="module-panel"><p>{note}</p></div>}
    {error && <div className="error">{error}</div>}
    <div className="stats-grid">
      <article className="stat-card"><div><span>Records loaded</span><strong>{rows.length.toLocaleString()}</strong><small>Live Firestore query</small></div></article>
    </div>
    {loading ? <div className="module-panel">Loading records from Firestore…</div> :
      rows.length === 0 ? <div className="module-panel"><h2>No records found</h2><p>The connected collections returned no records for this module. This is not sample/demo data.</p></div> :
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table className="data-table" style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse' }}>
          <thead><tr>{['Document ID', ...keys].map(k => <th key={k} style={{ textAlign: 'left', padding: 10 }}>{k}</th>)}</tr></thead>
          <tbody>{rows.map((row, index) => <tr key={row.id || index}>
            <td style={{ padding: 10, borderTop: '1px solid #292235' }}>{display(row.id)}</td>
            {keys.map(k => <td key={k} style={{ padding: 10, borderTop: '1px solid #292235', maxWidth: 220, overflowWrap: 'anywhere' }}>{display(row[k])}</td>)}
          </tr>)}</tbody>
        </table>
      </div>}
    <p style={{ opacity: .65, fontSize: 12, marginTop: 12 }}>Read-only data view. Existing app data is not modified by this screen.</p>
  </section>;
}
