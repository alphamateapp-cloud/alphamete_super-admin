import { useEffect, useMemo, useState } from 'react';
import {
  addDoc, collection, doc, getDocs, limit, query, serverTimestamp, updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2, Coins, Download, Plus, Search, RefreshCw, AlertTriangle,
} from 'lucide-react';
import { auth, db, formatFirestoreError, isPermissionError } from './adminFirebase';
import { logAudit } from './auditTrail';

type Entry = {
  id: string;
  docId: string;
  source: 'finance_ledger' | 'coin_transactions' | 'giftTransactions' | 'agencyTransactions';
  date: string;
  createdMs: number;
  kind: string;
  accountType: string;
  accountName: string;
  accountId: string;
  username: string;
  direction: string;
  coins: number;
  rate: number;
  payable: number;
  received: number;
  method: string;
  reference: string;
  enteredBy: string;
  confirmedBy: string;
  note: string;
};

const fmt = (n: number) => n.toLocaleString('en-PK', { maximumFractionDigits: 2 });
const money = (n: number) => 'PKR ' + fmt(n);

function toMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  if (typeof value === 'number') return value;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function TransactionManagement() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('All Transactions');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('Bank Transfer');
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentConfirmer, setPaymentConfirmer] = useState('');
  const [form, setForm] = useState({
    kind: 'App Coin Transfer',
    accountType: 'Coin Seller Agency',
    accountName: '',
    accountId: '',
    username: '',
    direction: 'Coins sent out',
    coins: '',
    rate: '2800',
    method: 'Bank Transfer',
    reference: '',
    enteredBy: auth.currentUser?.email || 'Finance Manager',
    note: '',
  });
  const [notice, setNotice] = useState('');

  const notify = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const loadEntries = async () => {
    setLoading(true);
    setError('');
    try {
      const merged: Entry[] = [];
      const sources: Array<Entry['source']> = [
        'finance_ledger',
        'coin_transactions',
        'agencyTransactions',
        'giftTransactions',
      ];

      for (const colName of sources) {
        try {
          const snap = await getDocs(query(collection(db, colName), limit(150)));
          for (const docSnap of snap.docs) {
            const d = docSnap.data() as Record<string, unknown>;
            const ms = toMs(d.createdAt ?? d.timestamp ?? d.updatedAt);
            const dateStr = ms ? new Date(ms).toLocaleString() : String(d.date || '—');

            if (colName === 'finance_ledger') {
              const coins = Number(d.coins || 0);
              const rate = Number(d.rate || 2800);
              const payable = Number(d.payable ?? (coins / 100000) * rate);
              const received = Number(d.received || 0);
              merged.push({
                id: String(d.txCode || docSnap.id),
                docId: docSnap.id,
                source: colName,
                date: dateStr,
                createdMs: ms,
                kind: String(d.kind || 'Finance Ledger'),
                accountType: String(d.accountType || 'Account'),
                accountName: String(d.accountName || '—'),
                accountId: String(d.accountId || '—'),
                username: String(d.username || ''),
                direction: String(d.direction || 'Coins sent out'),
                coins,
                rate,
                payable,
                received,
                method: String(d.method || 'Bank Transfer'),
                reference: String(d.reference || ''),
                enteredBy: String(d.enteredBy || d.createdBy || 'Admin'),
                confirmedBy: String(d.confirmedBy || ''),
                note: String(d.note || ''),
              });
            } else {
              const coins = Math.abs(Number(d.amount ?? d.coins ?? d.coinCost ?? d.totalCoins ?? 0));
              const rate = Number(d.rate || 2800);
              const payable = Number(d.payable ?? d.pkrAmount ?? (coins / 100000) * rate);
              const received = d.status === 'pending' ? 0 : Number(d.received ?? payable);
              const kindLabel =
                colName === 'giftTransactions'
                  ? 'App Gift Transaction'
                  : colName === 'agencyTransactions'
                    ? 'Agency Coin Transfer'
                    : String(d.type || d.kind || 'Coin Transaction');
              merged.push({
                id: docSnap.id,
                docId: docSnap.id,
                source: colName,
                date: dateStr,
                createdMs: ms,
                kind: kindLabel,
                accountType: colName === 'agencyTransactions' ? 'Agency' : 'App User',
                accountName: String(d.targetName || d.agencyName || d.receiverName || d.senderName || d.userName || 'App Account'),
                accountId: String(d.targetId || d.agencyId || d.uid || d.userId || d.receiverId || docSnap.id),
                username: String(d.username || d.senderUsername || ''),
                direction: Number(d.amount || 0) < 0 ? 'Coins deducted' : 'Coins sent out',
                coins,
                rate,
                payable,
                received,
                method: String(d.method || 'In-App Wallet'),
                reference: String(d.reference || d.giftName || colName),
                enteredBy: String(d.createdBy || d.adminEmail || 'System'),
                confirmedBy: String(d.confirmedBy || (received >= payable ? 'Auto-settled' : '')),
                note: String(d.reason || d.note || ''),
              });
            }
          }
        } catch (err) {
          if (isPermissionError(err)) {
            setError(formatFirestoreError(err, colName));
          }
        }
      }

      merged.sort((a, b) => b.createdMs - a.createdMs);
      setEntries(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load transactions from Firestore.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadEntries();
  }, []);

  const status = (x: Entry) =>
    x.payable <= 0 || x.received >= x.payable ? 'Paid' : x.received > 0 ? 'Partially Paid' : 'Pending';

  const filtered = useMemo(() => entries.filter(x => {
    const matches = [x.id, x.accountName, x.accountId, x.username, x.reference, x.kind, x.source]
      .join(' ')
      .toLowerCase()
      .includes(search.toLowerCase());
    const st = status(x);
    return matches && (
      tab === 'All Transactions' ||
      (tab === 'Pending / Due' && st !== 'Paid') ||
      (tab === 'Paid' && st === 'Paid') ||
      (tab === 'Coin Transfers' && x.direction === 'Coins sent out') ||
      (tab === 'Finance Ledger' && x.source === 'finance_ledger')
    );
  }), [entries, search, tab]);

  const totalCoins = entries.reduce((s, x) => s + x.coins, 0);
  const totalDue = entries.reduce((s, x) => s + x.payable, 0);
  const totalReceived = entries.reduce((s, x) => s + x.received, 0);
  const totalOutstanding = Math.max(0, totalDue - totalReceived);

  const addEntry = async () => {
    const coins = Number(form.coins);
    const rate = Number(form.rate);
    if (!form.accountName.trim() || !form.accountId.trim() || !Number.isSafeInteger(coins) || coins <= 0 || !Number.isFinite(rate) || rate <= 0) {
      notify('Account name, account ID, valid whole coins and a valid rate are required.');
      return;
    }
    setSaving(true);
    try {
      const payable = (coins / 100000) * rate;
      const txCode = 'AM-TX-' + Date.now().toString().slice(-8);
      const actor = auth.currentUser?.email || form.enteredBy || 'Finance Manager';
      const docRef = await addDoc(collection(db, 'finance_ledger'), {
        txCode,
        kind: form.kind,
        accountType: form.accountType,
        accountName: form.accountName.trim(),
        accountId: form.accountId.trim(),
        username: form.username.trim(),
        direction: form.direction,
        coins,
        rate,
        payable,
        received: 0,
        method: form.method,
        reference: form.reference.trim(),
        enteredBy: form.enteredBy.trim() || actor,
        confirmedBy: '',
        note: form.note.trim(),
        createdBy: actor,
        createdAt: serverTimestamp(),
      });

      logAudit({
        action: 'Create Coin Transaction',
        category: 'Finance & Coins',
        target: form.accountName.trim(),
        targetId: docRef.id,
        description: `Recorded ${form.kind} (${txCode}) for ${coins.toLocaleString()} coins. Payment pending.`,
        after: JSON.stringify({ transactionId: txCode, coins, payable, method: form.method, reference: form.reference.trim() }),
      });

      setShowForm(false);
      setForm(f => ({ ...f, accountName: '', accountId: '', username: '', coins: '', reference: '', note: '' }));
      notify('Transaction saved to Firestore finance_ledger.');
      await loadEntries();
    } catch (err) {
      notify(formatFirestoreError(err, 'finance_ledger'));
    } finally {
      setSaving(false);
    }
  };

  const confirmPayment = async () => {
    const amount = Number(paymentAmount);
    if (!selected) return;
    if (selected.source !== 'finance_ledger') {
      notify('Only Finance Ledger entries can be manually settled here.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > selected.payable - selected.received + 0.01 || !paymentConfirmer.trim()) {
      notify('Enter a valid received amount and the name of the person confirming it.');
      return;
    }
    setSaving(true);
    try {
      const nextReceived = selected.received + amount;
      const nextRef = paymentRef.trim() || selected.reference;
      const confirmer = paymentConfirmer.trim();
      await updateDoc(doc(db, 'finance_ledger', selected.docId), {
        received: nextReceived,
        method: paymentMethod,
        reference: nextRef,
        confirmedBy: confirmer,
        confirmedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const updated: Entry = {
        ...selected,
        received: nextReceived,
        method: paymentMethod,
        reference: nextRef,
        confirmedBy: confirmer,
      };

      logAudit({
        action: 'Confirm Payment Receipt',
        category: 'Finance & Coins',
        target: selected.accountName,
        targetId: selected.docId,
        description: `Confirmed PKR ${amount.toLocaleString()} received against ${selected.id}.`,
        before: JSON.stringify({ received: selected.received, status: status(selected) }),
        after: JSON.stringify({ received: updated.received, status: status(updated), reference: updated.reference, confirmedBy: confirmer }),
      });

      setEntries(prev => prev.map(x => (x.docId === selected.docId && x.source === selected.source ? updated : x)));
      setSelected(updated);
      setPaymentAmount('');
      setPaymentRef('');
      notify('Payment receipt saved to Firestore for ' + selected.id);
    } catch (err) {
      notify(formatFirestoreError(err, `finance_ledger/${selected.docId}`));
    } finally {
      setSaving(false);
    }
  };

  const exportCsv = () => {
    const cols: (keyof Entry)[] = [
      'id', 'source', 'date', 'kind', 'accountType', 'accountName', 'accountId', 'username',
      'direction', 'coins', 'rate', 'payable', 'received', 'method', 'reference', 'enteredBy', 'confirmedBy', 'note',
    ];
    const csv = [cols.join(','), ...filtered.map(x => cols.map(k => JSON.stringify(String(x[k] ?? ''))).join(','))].join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'alpha-mate-transactions.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="tm">
      <style>{`
        .tm{padding:22px;color:#f7f0ff}.tm-head{display:flex;align-items:center;gap:13px;margin-bottom:16px}.tm-icon{width:48px;height:48px;display:grid;place-items:center;border-radius:14px;background:linear-gradient(140deg,#9b39f2,#4b168e)}.tm-head h1{margin:0;font-size:23px}.tm-head p{margin:5px 0 0;color:#ad9cbe;font-size:11px}.tm-head-actions{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}.tm-error{display:flex;align-items:center;gap:8px;padding:11px 13px;margin-bottom:14px;border:1px solid #8a334a;background:#35131f;border-radius:9px;color:#ffc4d0;font-size:11px}.tm-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}.tm-stat,.tm-panel{border:1px solid #3c2852;background:linear-gradient(145deg,#1c122b,#100a1c);border-radius:12px;padding:14px}.tm-stat small,.tm-stat b{display:block}.tm-stat small{color:#b5a3c8;font-size:9px}.tm-stat b{font-size:19px;margin-top:7px;overflow-wrap:anywhere}.tm-stat span{font-size:9px;color:#9f8eaf}.tm-tabs{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0}.tm button{cursor:pointer}.tm button:disabled{opacity:.55;cursor:not-allowed}.tm-tabs button,.tm-secondary{display:inline-flex;align-items:center;gap:6px;padding:9px 12px;border:1px solid #4b3264;border-radius:8px;background:#1a1028;color:#d7c5e9;font-size:10px}.tm-tabs button.active,.tm-primary{background:linear-gradient(100deg,#8d27e8,#5815a8);border-color:#a75df0;color:white}.tm-primary{display:inline-flex;align-items:center;gap:6px;padding:10px 14px;border:1px solid #a75df0;border-radius:8px;font-size:10px;font-weight:700}.tm-toolbar{display:flex;justify-content:space-between;gap:10px;align-items:center;margin:12px 0}.tm-search{display:flex;align-items:center;gap:8px;padding:0 10px;border:1px solid #4b3264;background:#0d0817;border-radius:8px;max-width:370px;flex:1}.tm-search input{width:100%;padding:10px 0;background:transparent;border:0;outline:0;color:white;font-size:10px}.tm-table-wrap{overflow:auto}.tm-table{width:100%;min-width:950px;border-collapse:collapse}.tm-table th{text-align:left;background:#241632;color:#cbb9df;padding:10px 8px;font-size:9px}.tm-table td{padding:10px 8px;border-bottom:1px solid #30203f;font-size:10px;vertical-align:top}.tm-table td small{display:block;color:#a995bd;margin-top:4px}.tm-pill{display:inline-block;padding:4px 8px;border-radius:20px;background:#332343;color:#d9c2f3;font-size:9px}.tm-pill.paid{background:#123b2c;color:#80e5b1}.tm-pill.pending{background:#4a3015;color:#f4d28c}.tm-pill.partial{background:#1e3450;color:#a7d5ff}.tm-empty{text-align:center;color:#b5a3c8;padding:28px;font-size:11px}.tm-modal-bg{position:fixed;inset:0;z-index:200;background:#05020bdc;display:grid;place-items:center;padding:14px}.tm-modal{width:min(720px,100%);max-height:90vh;overflow:auto;padding:19px;background:#1a1029;border:1px solid #76509b;border-radius:13px}.tm-modal h2{margin:0 0 6px;font-size:17px}.tm-modal p{color:#ad9cbe;font-size:10px}.tm-form{display:grid;grid-template-columns:1fr 1fr;gap:11px}.tm-field{display:grid;gap:6px;color:#d6c7e5;font-size:10px}.tm-field input,.tm-field select,.tm-field textarea{width:100%;padding:10px;border:1px solid #4b3264;border-radius:7px;background:#0d0817;color:white;font-size:11px;box-sizing:border-box}.tm-field.full{grid-column:1/-1}.tm-modal-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:15px}.tm-detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:14px 0}.tm-detail-grid div{padding:10px;border:1px solid #432e59;border-radius:8px;background:#130c20}.tm-detail-grid small,.tm-detail-grid b{display:block}.tm-detail-grid small{font-size:9px;color:#ad9cbe}.tm-detail-grid b{font-size:12px;margin-top:5px;overflow-wrap:anywhere}.tm-toast{position:fixed;right:18px;bottom:18px;z-index:250;padding:11px 15px;border:1px solid #8a5eb3;border-radius:9px;background:#211532;color:#fff;font-size:10px;max-width:90vw}@media(max-width:900px){.tm-stats{grid-template-columns:repeat(2,1fr)}}@media(max-width:600px){.tm{padding:13px 9px}.tm-head{align-items:flex-start;flex-wrap:wrap}.tm-head h1{font-size:19px}.tm-stats{grid-template-columns:1fr 1fr}.tm-toolbar{flex-wrap:wrap}.tm-form,.tm-detail-grid{grid-template-columns:1fr}.tm-field.full{grid-column:auto}}
      `}</style>

      <div className="tm-head">
        <div className="tm-icon"><Coins size={25} /></div>
        <div>
          <h1>Transaction Management</h1>
          <p>Live Firestore ledger · finance_ledger, coin_transactions, agency & gift settlements</p>
        </div>
        <div className="tm-head-actions">
          <button className="tm-secondary" onClick={() => void loadEntries()} disabled={loading}>
            <RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button className="tm-primary" onClick={() => setShowForm(true)}>
            <Plus size={14} /> Record Transaction
          </button>
        </div>
      </div>

      {error && <div className="tm-error"><AlertTriangle size={15} /> {error}</div>}

      <div className="tm-stats">
        <div className="tm-stat"><small>Coin Volume Recorded</small><b>{fmt(totalCoins)}</b><span>Coins · live Firestore records</span></div>
        <div className="tm-stat"><small>Total Value / Due</small><b>{money(totalDue)}</b><span>Across all loaded transactions</span></div>
        <div className="tm-stat"><small>Confirmed Received</small><b>{money(totalReceived)}</b><span>Verified receipts & settled flows</span></div>
        <div className="tm-stat"><small>Outstanding Balance</small><b>{money(totalOutstanding)}</b><span>Pending + partially paid</span></div>
      </div>

      <div className="tm-tabs">
        {['All Transactions', 'Finance Ledger', 'Coin Transfers', 'Pending / Due', 'Paid'].map(t => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </div>

      <div className="tm-toolbar">
        <label className="tm-search">
          <Search size={15} />
          <input placeholder="Search transaction, account, UID, agency..." value={search} onChange={e => setSearch(e.target.value)} />
        </label>
        <button className="tm-secondary" onClick={exportCsv} disabled={filtered.length === 0}>
          <Download size={14} /> Export CSV
        </button>
      </div>

      <section className="tm-panel">
        <div className="tm-table-wrap">
          <table className="tm-table">
            <thead>
              <tr>
                <th>Transaction / Date</th>
                <th>Account / Receiver</th>
                <th>Type / Source</th>
                <th>Coins</th>
                <th>Payment Due</th>
                <th>Received</th>
                <th>Balance Due</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(x => (
                <tr key={x.source + ':' + x.docId}>
                  <td><b>{x.id}</b><small>{x.date}</small></td>
                  <td>
                    <b>{x.accountName}</b>
                    <small>{x.accountType} · {x.accountId}</small>
                    {x.username && <small>{x.username}</small>}
                  </td>
                  <td>{x.kind}<small>{x.source} · {x.direction}</small></td>
                  <td>{fmt(x.coins)}</td>
                  <td>{money(x.payable)}</td>
                  <td>{money(x.received)}</td>
                  <td>{money(Math.max(0, x.payable - x.received))}</td>
                  <td>
                    <span className={'tm-pill ' + (status(x) === 'Paid' ? 'paid' : status(x) === 'Pending' ? 'pending' : 'partial')}>
                      {status(x)}
                    </span>
                  </td>
                  <td>
                    <button className="tm-secondary" onClick={() => { setSelected(x); setPaymentAmount(''); setPaymentConfirmer(auth.currentUser?.email || ''); }}>
                      Details / Verify
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading && <div className="tm-empty">Loading transactions from Alpha Mate Firestore…</div>}
          {!loading && !filtered.length && (
            <div className="tm-empty">No transaction records found in Firestore for this filter.</div>
          )}
        </div>
      </section>

      {showForm && (
        <div className="tm-modal-bg" onClick={() => setShowForm(false)}>
          <div className="tm-modal" onClick={e => e.stopPropagation()}>
            <h2>Record Coin Transaction</h2>
            <p>Saved directly to Firestore `finance_ledger`. New entries start as Pending until payment is verified.</p>
            <div className="tm-form">
              <label className="tm-field">Transaction Type
                <select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value })}>
                  <option>App Coin Transfer</option>
                  <option>Agency Coin Allocation</option>
                  <option>Direct Admin Transfer</option>
                  <option>Manual Coin Transaction</option>
                </select>
              </label>
              <label className="tm-field">Account Type
                <select value={form.accountType} onChange={e => setForm({ ...form, accountType: e.target.value })}>
                  <option>Coin Seller Agency</option>
                  <option>Host Agency</option>
                  <option>App Owner</option>
                  <option>Admin Account</option>
                  <option>Other Account</option>
                </select>
              </label>
              <label className="tm-field">Receiver / Account Name *
                <input value={form.accountName} onChange={e => setForm({ ...form, accountName: e.target.value })} placeholder="Agency or account holder name" />
              </label>
              <label className="tm-field">Account ID / UID *
                <input value={form.accountId} onChange={e => setForm({ ...form, accountId: e.target.value })} placeholder="UID, agency ID or account reference" />
              </label>
              <label className="tm-field">Username (optional)
                <input value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} placeholder="@username" />
              </label>
              <label className="tm-field">Coin Direction
                <select value={form.direction} onChange={e => setForm({ ...form, direction: e.target.value })}>
                  <option>Coins sent out</option>
                  <option>Coins received</option>
                  <option>Internal account transfer</option>
                </select>
              </label>
              <label className="tm-field">Coin Amount *
                <input type="number" min="1" step="1" value={form.coins} onChange={e => setForm({ ...form, coins: e.target.value })} placeholder="Whole coin amount" />
              </label>
              <label className="tm-field">PKR per 100,000 Coins *
                <input type="number" min="0.01" step="0.01" value={form.rate} onChange={e => setForm({ ...form, rate: e.target.value })} />
              </label>
              <label className="tm-field">Transfer / Payment Method
                <select value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}>
                  <option>Bank Transfer</option>
                  <option>JazzCash</option>
                  <option>Easypaisa</option>
                  <option>Cash</option>
                  <option>Internal Wallet</option>
                  <option>Other</option>
                </select>
              </label>
              <label className="tm-field">Bank / Wallet Reference
                <input value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} placeholder="Transaction ID / receipt number" />
              </label>
              <label className="tm-field">Recorded By
                <input value={form.enteredBy} onChange={e => setForm({ ...form, enteredBy: e.target.value })} />
              </label>
              <label className="tm-field full">Notes / Transfer Details
                <textarea rows={2} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="Which account received coins, purpose, proof details..." />
              </label>
            </div>
            <div className="tm-modal-actions">
              <button className="tm-secondary" onClick={() => setShowForm(false)}>Cancel</button>
              <button className="tm-primary" onClick={() => void addEntry()} disabled={saving}>
                {saving ? 'Saving…' : 'Save Transaction'}
              </button>
            </div>
          </div>
        </div>
      )}

      {selected && (
        <div className="tm-modal-bg" onClick={() => setSelected(null)}>
          <div className="tm-modal" onClick={e => e.stopPropagation()}>
            <h2>Transaction Details</h2>
            <p>{selected.id} · {selected.date} · Source: {selected.source}</p>
            <div className="tm-detail-grid">
              {[
                ['Account', selected.accountName],
                ['Account ID', selected.accountId],
                ['Account Type', selected.accountType],
                ['Username', selected.username || '—'],
                ['Coins', fmt(selected.coins)],
                ['Payment Due', money(selected.payable)],
                ['Received', money(selected.received)],
                ['Outstanding', money(Math.max(0, selected.payable - selected.received))],
                ['Transfer Method', selected.method],
                ['Reference', selected.reference || '—'],
                ['Recorded By', selected.enteredBy],
                ['Payment Confirmed By', selected.confirmedBy || 'Not confirmed'],
              ].map(([k, v]) => (
                <div key={k}><small>{k}</small><b>{v}</b></div>
              ))}
            </div>
            {selected.source === 'finance_ledger' && (
              <>
                <h3 style={{ fontSize: 13 }}>Confirm Received Payment</h3>
                <p>Enter only the amount actually received in the bank / wallet. Partial receipts are supported.</p>
                <div className="tm-form">
                  <label className="tm-field">Amount Received (PKR)
                    <input type="number" min="0.01" max={selected.payable - selected.received} step="0.01" value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)} placeholder={'Remaining: ' + fmt(Math.max(0, selected.payable - selected.received))} />
                  </label>
                  <label className="tm-field">Received Through
                    <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}>
                      <option>Bank Transfer</option>
                      <option>JazzCash</option>
                      <option>Easypaisa</option>
                      <option>Cash</option>
                      <option>Other</option>
                    </select>
                  </label>
                  <label className="tm-field">Receipt / Bank Reference
                    <input value={paymentRef} onChange={e => setPaymentRef(e.target.value)} placeholder="Actual receipt / transaction ID" />
                  </label>
                  <label className="tm-field">Confirmed By *
                    <input value={paymentConfirmer} onChange={e => setPaymentConfirmer(e.target.value)} placeholder="Finance manager / admin name" />
                  </label>
                </div>
              </>
            )}
            <div className="tm-modal-actions">
              <button className="tm-secondary" onClick={() => setSelected(null)}>Close</button>
              {selected.source === 'finance_ledger' && (
                <button className="tm-primary" disabled={selected.received >= selected.payable || saving} onClick={() => void confirmPayment()}>
                  <CheckCircle2 size={14} /> {saving ? 'Saving…' : 'Confirm Receipt'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {notice && <div className="tm-toast" onClick={() => setNotice('')}>{notice}</div>}
    </div>
  );
}
