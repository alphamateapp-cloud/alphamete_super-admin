import { useEffect, useMemo, useState } from 'react';
import {
  addDoc, collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import {
  MessageCircle, Search, Plus, Send, Settings, User, ExternalLink, RefreshCw, AlertTriangle,
} from 'lucide-react';
import { auth, db, formatFirestoreError } from './adminFirebase';
import { logAudit } from './auditTrail';

type Message = { id: string; from: 'user' | 'staff'; text: string; time: string; author: string };
type Ticket = {
  id: string;
  ticketCode: string;
  channel: 'Email' | 'WhatsApp' | 'In-App';
  subject: string;
  user: string;
  uid: string;
  email: string;
  phone: string;
  category: string;
  priority: string;
  status: 'Open' | 'In Progress' | 'Waiting for User' | 'Resolved';
  assigned: string;
  created: string;
  createdMs: number;
  messages: Message[];
};

type ContactConfig = { email: string; whatsapp: string; greeting: string };

function toMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  if (typeof value === 'number') return value;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export default function SupportManagement({ section = 'Support & Complaints' }: { section?: string }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [config, setConfig] = useState<ContactConfig>({ email: '', whatsapp: '', greeting: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState('');
  const [tab, setTab] = useState('All');
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const [showSettings, setShowSettings] = useState(section === 'Contact Settings');
  const [showNew, setShowNew] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setShowSettings(section === 'Contact Settings');
  }, [section]);
  const [newForm, setNewForm] = useState({
    channel: 'In-App' as 'Email' | 'WhatsApp' | 'In-App',
    subject: '',
    user: '',
    uid: '',
    email: '',
    phone: '',
    category: 'General Support',
    priority: 'Normal',
    message: '',
  });

  const notify = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 2800);
  };

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [ticketSnap, contactSnap] = await Promise.all([
        getDocs(query(collection(db, 'support_tickets'), limit(200))),
        getDoc(doc(db, 'app_settings', 'support_contact')),
      ]);

      const rows: Ticket[] = ticketSnap.docs.map(docSnap => {
        const d = docSnap.data() as Record<string, unknown>;
        const ms = toMs(d.createdAt ?? d.updatedAt);
        const rawChannel = String(d.channel || 'In-App');
        const channel: Ticket['channel'] = rawChannel === 'Email' || rawChannel === 'WhatsApp' ? rawChannel : 'In-App';
        const rawStatus = String(d.status || 'Open');
        const status: Ticket['status'] =
          rawStatus === 'In Progress' || rawStatus === 'Waiting for User' || rawStatus === 'Resolved'
            ? rawStatus
            : 'Open';
        const rawMessages = Array.isArray(d.messages) ? (d.messages as Record<string, unknown>[]) : [];
        const messages: Message[] = rawMessages.length
          ? rawMessages.map((m, idx) => ({
            id: String(m.id || `m-${idx}`),
            from: m.from === 'staff' ? 'staff' : 'user',
            text: String(m.text || m.message || ''),
            time: String(m.time || ''),
            author: String(m.author || (m.from === 'staff' ? 'Support Team' : String(d.user || d.userName || 'User'))),
          }))
          : d.message
            ? [{
              id: 'm-0',
              from: 'user',
              text: String(d.message),
              time: ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '',
              author: String(d.user || d.userName || 'Customer'),
            }]
            : [];

        return {
          id: docSnap.id,
          ticketCode: String(d.ticketCode || docSnap.id),
          channel,
          subject: String(d.subject || d.title || 'Support Ticket'),
          user: String(d.user || d.userName || d.displayName || 'User'),
          uid: String(d.uid || d.userId || d.uniqueId || '—'),
          email: String(d.email || ''),
          phone: String(d.phone || d.whatsapp || ''),
          category: String(d.category || 'General Support'),
          priority: String(d.priority || 'Normal'),
          status,
          assigned: String(d.assigned || 'Unassigned'),
          created: ms ? new Date(ms).toLocaleString() : String(d.created || '—'),
          createdMs: ms,
          messages,
        };
      });

      rows.sort((a, b) => b.createdMs - a.createdMs);
      setTickets(rows);
      setActive(prev => (prev && rows.some(t => t.id === prev) ? prev : rows[0]?.id || ''));

      if (contactSnap.exists()) {
        const c = contactSnap.data() as Record<string, unknown>;
        setConfig({
          email: String(c.email || ''),
          whatsapp: String(c.whatsapp || ''),
          greeting: String(c.greeting || ''),
        });
      }
    } catch (err) {
      setError(formatFirestoreError(err, 'support_tickets'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const selected = tickets.find(t => t.id === active) || tickets[0] || null;

  const counts = {
    open: tickets.filter(t => t.status === 'Open').length,
    progress: tickets.filter(t => t.status === 'In Progress').length,
    waiting: tickets.filter(t => t.status === 'Waiting for User').length,
    resolved: tickets.filter(t => t.status === 'Resolved').length,
  };

  const visible = useMemo(() => tickets.filter(t =>
    (tab === 'All' ||
      (tab === 'Open' && t.status === 'Open') ||
      (tab === 'In Progress' && t.status === 'In Progress') ||
      (tab === 'Waiting' && t.status === 'Waiting for User') ||
      (tab === 'Resolved' && t.status === 'Resolved') ||
      tab === t.channel) &&
    [t.id, t.ticketCode, t.subject, t.user, t.uid, t.email, t.phone].join(' ').toLowerCase().includes(search.toLowerCase()),
  ), [tickets, tab, search]);

  const updateTicket = async (patch: Partial<Ticket>) => {
    if (!selected) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'support_tickets', selected.id), {
        ...patch,
        updatedAt: serverTimestamp(),
        updatedBy: auth.currentUser?.email || 'Admin',
      });
      setTickets(prev => prev.map(t => (t.id === selected.id ? { ...t, ...patch } : t)));
      logAudit({
        action: 'Update Support Ticket',
        category: 'Support',
        target: selected.subject,
        targetId: selected.id,
        description: `Updated ticket ${selected.ticketCode}.`,
        after: JSON.stringify(patch),
      });
      notify('Ticket updated in Firestore.');
    } catch (err) {
      notify(formatFirestoreError(err, `support_tickets/${selected.id}`));
    } finally {
      setSaving(false);
    }
  };

  const sendReply = async () => {
    if (!reply.trim() || !selected) return;
    setSaving(true);
    const author = auth.currentUser?.email || selected.assigned || 'Support Team';
    const msg: Message = {
      id: 'm-' + Date.now(),
      from: 'staff',
      text: reply.trim(),
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      author,
    };
    const nextMessages = [...selected.messages, msg];
    try {
      await updateDoc(doc(db, 'support_tickets', selected.id), {
        messages: nextMessages,
        status: 'Waiting for User',
        lastReplyBy: author,
        updatedAt: serverTimestamp(),
      });
      setTickets(prev => prev.map(t => (t.id === selected.id ? { ...t, messages: nextMessages, status: 'Waiting for User' } : t)));
      setReply('');
      logAudit({
        action: 'Reply to Support Ticket',
        category: 'Support',
        target: selected.user,
        targetId: selected.id,
        description: `Replied to ticket ${selected.ticketCode}.`,
      });
      notify('Reply saved to Firestore.');
    } catch (err) {
      notify(formatFirestoreError(err, `support_tickets/${selected.id}`));
    } finally {
      setSaving(false);
    }
  };

  const addTicket = async () => {
    if (!newForm.subject.trim() || !newForm.user.trim()) {
      notify('Subject and customer name are required.');
      return;
    }
    setSaving(true);
    try {
      const code = 'AM-SUP-' + String(Date.now()).slice(-6);
      const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const initialMessages: Message[] = newForm.message.trim()
        ? [{ id: 'm-' + Date.now(), from: 'user', text: newForm.message.trim(), time: nowTime, author: newForm.user.trim() }]
        : [];
      const docRef = await addDoc(collection(db, 'support_tickets'), {
        ticketCode: code,
        channel: newForm.channel,
        subject: newForm.subject.trim(),
        user: newForm.user.trim(),
        uid: newForm.uid.trim() || '—',
        email: newForm.email.trim(),
        phone: newForm.phone.trim(),
        category: newForm.category,
        priority: newForm.priority,
        status: 'Open',
        assigned: 'Unassigned',
        messages: initialMessages,
        createdBy: auth.currentUser?.email || 'Admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      logAudit({
        action: 'Create Support Ticket',
        category: 'Support',
        target: newForm.user.trim(),
        targetId: docRef.id,
        description: `Logged ${newForm.channel} support ticket (${code}): ${newForm.subject.trim()}`,
      });
      setShowNew(false);
      setNewForm({ channel: 'In-App', subject: '', user: '', uid: '', email: '', phone: '', category: 'General Support', priority: 'Normal', message: '' });
      notify('Support ticket created in Firestore.');
      await loadAll();
      setActive(docRef.id);
    } catch (err) {
      notify(formatFirestoreError(err, 'support_tickets'));
    } finally {
      setSaving(false);
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      await setDoc(doc(db, 'app_settings', 'support_contact'), {
        ...config,
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });
      logAudit({
        action: 'Update Support Contact Settings',
        category: 'Support',
        target: 'Support Contact',
        targetId: 'app_settings/support_contact',
        description: 'Updated support email, WhatsApp number and greeting in Firestore.',
      });
      notify('Support contact settings saved to Firestore.');
      setShowSettings(false);
    } catch (err) {
      notify(formatFirestoreError(err, 'app_settings/support_contact'));
    } finally {
      setSaving(false);
    }
  };

  const waLink = selected?.phone
    ? 'https://wa.me/' + selected.phone.replace(/[^0-9]/g, '') + '?text=' + encodeURIComponent(`Hello ${selected.user}, regarding your Alpha Mate support request ${selected.ticketCode}: `)
    : '';

  return (
    <div className="sp">
      <style>{`
        .sp{padding:20px 22px 30px;color:#f7f0ff}.sp-head{display:flex;align-items:center;gap:12px;margin-bottom:15px}.sp-mark{width:48px;height:48px;border-radius:13px;background:linear-gradient(145deg,#a020ff,#5410b0);display:grid;place-items:center}.sp-head h1{margin:0;font-size:22px}.sp-head p{margin:4px 0 0;color:#b4a2c8;font-size:11px}.sp-head>div:nth-child(2){flex:1}.sp-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 12px;border:1px solid #8650bd;border-radius:8px;background:linear-gradient(100deg,#8124d9,#5412a3);color:#fff;font-size:10px;cursor:pointer}.sp-btn:disabled{opacity:.55;cursor:not-allowed}.sp-ghost{display:inline-flex;align-items:center;gap:6px;padding:9px 12px;border:1px solid #51396a;border-radius:8px;background:#1a1028;color:#e4d6f2;font-size:10px;cursor:pointer;text-decoration:none}.sp-error{display:flex;align-items:center;gap:8px;padding:10px 12px;margin-bottom:13px;border:1px solid #8a334a;background:#35131f;border-radius:9px;color:#ffc4d0;font-size:11px}.sp-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:13px}.sp-stat{border:1px solid #3c2852;background:linear-gradient(145deg,#1c122b,#100a1c);border-radius:11px;padding:13px}.sp-stat small,.sp-stat b{display:block}.sp-stat small{color:#b5a3c8;font-size:9px}.sp-stat b{font-size:21px;margin-top:5px}.sp-work{display:grid;grid-template-columns:minmax(270px,340px) minmax(0,1fr);gap:12px;min-height:620px}.sp-list,.sp-chat{border:1px solid #3c2852;background:linear-gradient(145deg,#191127,#100a1c);border-radius:12px;overflow:hidden;min-width:0}.sp-list-top{padding:13px;border-bottom:1px solid #352343}.sp-list-top h2,.sp-chat-head h2{font-size:14px;margin:0 0 10px}.sp-search{display:flex;align-items:center;gap:7px;border:1px solid #4b3264;background:#0d0817;padding:0 9px;border-radius:7px}.sp-search input{width:100%;padding:9px 0;border:0;outline:0;background:transparent;color:white;font-size:10px}.sp-tabs{display:flex;gap:5px;overflow:auto;padding:10px 12px;border-bottom:1px solid #352343}.sp-tabs button{white-space:nowrap;padding:7px 9px;border:1px solid #4b3264;border-radius:7px;background:#160e22;color:#cbb9df;font-size:9px;cursor:pointer}.sp-tabs button.active{background:#6d28ae;color:white}.sp-ticket{display:flex;gap:9px;width:100%;padding:12px;border:0;border-bottom:1px solid #30203f;background:transparent;color:#f7f0ff;text-align:left;cursor:pointer}.sp-ticket.active{background:#32194c;box-shadow:inset 3px 0 #c17cff}.sp-avatar{width:34px;height:34px;flex:0 0 34px;display:grid;place-items:center;border-radius:50%;background:#49266a;color:#ead7ff;font-size:11px;font-weight:700}.sp-ticket-main{min-width:0;flex:1}.sp-ticket-line{display:flex;justify-content:space-between;gap:5px}.sp-ticket b{font-size:10px}.sp-ticket small{display:block;color:#ad9bbc;font-size:9px;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sp-ticket time{font-size:8px;color:#9e8bab;white-space:nowrap}.sp-chip{display:inline-flex;padding:3px 6px;border-radius:12px;background:#382448;color:#d7b9f6;font-size:8px;margin:5px 4px 0 0}.sp-chip.open{background:#493116;color:#f5d08b}.sp-chip.resolved{background:#123c2d;color:#8be4b7}.sp-empty{padding:32px 16px;text-align:center;color:#ad9bbc;font-size:11px}.sp-chat{display:flex;flex-direction:column}.sp-chat-head{padding:14px;border-bottom:1px solid #352343;display:flex;align-items:flex-start;gap:10px}.sp-chat-head>div:nth-child(2){flex:1;min-width:0}.sp-chat-head p{margin:4px 0;color:#ad9bbc;font-size:9px}.sp-messages{flex:1;min-height:250px;max-height:430px;overflow:auto;padding:17px;display:flex;flex-direction:column;gap:12px;background:radial-gradient(ellipse at 50% 0%,#261535,#100a1c 65%)}.sp-msg{max-width:78%;padding:10px 12px;border:1px solid #4a345e;border-radius:11px;background:#21172e;align-self:flex-start}.sp-msg.staff{align-self:flex-end;background:#48216b;border-color:#7542a1;border-bottom-right-radius:3px}.sp-msg.user{border-bottom-left-radius:3px}.sp-msg small{display:block;color:#c4afd5;font-size:8px;margin-bottom:5px}.sp-msg p{margin:0;font-size:10px;line-height:1.6;white-space:pre-wrap}.sp-msg time{display:block;text-align:right;margin-top:6px;color:#b59dc8;font-size:8px}.sp-reply{padding:12px;border-top:1px solid #38264b}.sp-reply textarea{width:100%;min-height:78px;resize:vertical;padding:10px;border:1px solid #4b3264;border-radius:8px;background:#0d0817;color:white;font:inherit;font-size:10px;box-sizing:border-box}.sp-reply-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px}.sp-reply-foot small{color:#9f8caf;font-size:8px}.sp-controls{display:flex;flex-wrap:wrap;gap:7px;padding:10px 14px;border-bottom:1px solid #30203f}.sp-controls select,.sp-field input,.sp-field select,.sp-field textarea{padding:8px;border:1px solid #4b3264;border-radius:7px;background:#0d0817;color:white;font-size:9px;box-sizing:border-box}.sp-detail{display:grid;grid-template-columns:repeat(3,1fr);gap:7px;padding:10px 14px;border-bottom:1px solid #30203f}.sp-detail small,.sp-detail b{display:block}.sp-detail small{font-size:8px;color:#a995ba}.sp-detail b{font-size:9px;margin-top:4px;overflow-wrap:anywhere}.sp-modal-bg{position:fixed;inset:0;z-index:200;background:#05020bdc;display:grid;place-items:center;padding:14px}.sp-modal{width:min(560px,100%);max-height:90vh;overflow:auto;padding:19px;background:#1a1029;border:1px solid #76509b;border-radius:13px}.sp-modal h2{font-size:16px;margin:0 0 8px}.sp-modal p{font-size:10px;color:#ad9cbe}.sp-form{display:grid;grid-template-columns:1fr 1fr;gap:10px}.sp-field{display:grid;gap:5px;color:#d6c7e5;font-size:9px}.sp-field input,.sp-field select,.sp-field textarea{width:100%;padding:10px}.sp-field.full{grid-column:1/-1}.sp-modal-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}.sp-toast{position:fixed;right:18px;bottom:18px;z-index:250;background:#211532;border:1px solid #8650b5;padding:11px 14px;border-radius:9px;color:white;font-size:10px;max-width:90vw}@media(max-width:950px){.sp-work{grid-template-columns:1fr}.sp-list{max-height:380px}.sp-stats{grid-template-columns:repeat(2,1fr)}}@media(max-width:600px){.sp{padding:12px 9px}.sp-head{align-items:flex-start;flex-wrap:wrap}.sp-head>div:nth-child(2){min-width:60%}.sp-stats{grid-template-columns:1fr 1fr}.sp-form,.sp-detail{grid-template-columns:1fr}.sp-msg{max-width:92%}}
      `}</style>

      <div className="sp-head">
        <div className="sp-mark"><MessageCircle size={24} /></div>
        <div>
          <h1>Support & Complaints</h1>
          <p>Live Firestore customer inbox · Email, WhatsApp and in-app support</p>
        </div>
        <button className="sp-ghost" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
        <button className="sp-ghost" onClick={() => setShowSettings(true)}>
          <Settings size={14} /> Contact Settings
        </button>
        <button className="sp-btn" onClick={() => setShowNew(true)}>
          <Plus size={14} /> Add Ticket
        </button>
      </div>

      {error && <div className="sp-error"><AlertTriangle size={15} /> {error}</div>}

      <div className="sp-stats">
        <div className="sp-stat"><small>Open Tickets</small><b>{counts.open}</b></div>
        <div className="sp-stat"><small>In Progress</small><b>{counts.progress}</b></div>
        <div className="sp-stat"><small>Waiting for User</small><b>{counts.waiting}</b></div>
        <div className="sp-stat"><small>Resolved</small><b>{counts.resolved}</b></div>
      </div>

      <div className="sp-work">
        <section className="sp-list">
          <div className="sp-list-top">
            <h2>Customer Inbox</h2>
            <label className="sp-search">
              <Search size={14} />
              <input placeholder="Search name, UID, ticket..." value={search} onChange={e => setSearch(e.target.value)} />
            </label>
          </div>
          <div className="sp-tabs">
            {['All', 'Open', 'In Progress', 'Waiting', 'Resolved', 'Email', 'WhatsApp', 'In-App'].map(t => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>
          <div>
            {loading && <div className="sp-empty">Loading support tickets from Firestore…</div>}
            {!loading && visible.map(t => (
              <button
                key={t.id}
                className={'sp-ticket ' + (selected?.id === t.id ? 'active' : '')}
                onClick={() => { setActive(t.id); setReply(''); }}
              >
                <span className="sp-avatar">{t.user.split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase() || 'U'}</span>
                <span className="sp-ticket-main">
                  <span className="sp-ticket-line"><b>{t.user}</b><time>{t.created}</time></span>
                  <small>{t.subject}</small>
                  <small>{t.messages[t.messages.length - 1]?.text || 'No messages yet'}</small>
                  <span className="sp-chip">{t.channel}</span>
                  <span className={'sp-chip ' + (t.status === 'Open' ? 'open' : t.status === 'Resolved' ? 'resolved' : '')}>{t.status}</span>
                </span>
              </button>
            ))}
            {!loading && !visible.length && (
              <div className="sp-empty">No support tickets in Firestore for this filter.</div>
            )}
          </div>
        </section>

        <section className="sp-chat">
          {selected ? (
            <>
              <div className="sp-chat-head">
                <span className="sp-avatar"><User size={17} /></span>
                <div>
                  <h2>{selected.subject}</h2>
                  <p>{selected.user} · UID: {selected.uid} · {selected.ticketCode}</p>
                </div>
                <span className="sp-chip">{selected.channel}</span>
              </div>
              <div className="sp-detail">
                <div><small>Customer Email</small><b>{selected.email || 'Not provided'}</b></div>
                <div><small>WhatsApp Number</small><b>{selected.phone || 'Not provided'}</b></div>
                <div><small>Created</small><b>{selected.created}</b></div>
              </div>
              <div className="sp-controls">
                <label className="sp-field">
                  Status
                  <select value={selected.status} disabled={saving} onChange={e => void updateTicket({ status: e.target.value as Ticket['status'] })}>
                    <option>Open</option>
                    <option>In Progress</option>
                    <option>Waiting for User</option>
                    <option>Resolved</option>
                  </select>
                </label>
                <label className="sp-field">
                  Assign To
                  <select value={selected.assigned} disabled={saving} onChange={e => void updateTicket({ assigned: e.target.value })}>
                    <option>Unassigned</option>
                    <option>Support Team</option>
                    <option>Finance Manager</option>
                    <option>Moderator Desk</option>
                    <option>Admin</option>
                  </select>
                </label>
                <label className="sp-field">
                  Priority
                  <select value={selected.priority} disabled={saving} onChange={e => void updateTicket({ priority: e.target.value })}>
                    <option>Low</option>
                    <option>Normal</option>
                    <option>High</option>
                    <option>Urgent</option>
                  </select>
                </label>
                <span className="sp-chip">{selected.category}</span>
              </div>
              <div className="sp-messages">
                {selected.messages.length ? selected.messages.map(m => (
                  <div key={m.id} className={'sp-msg ' + m.from}>
                    <small>{m.author} · {m.from === 'staff' ? 'Support' : 'Customer'}</small>
                    <p>{m.text}</p>
                    <time>{m.time}</time>
                  </div>
                )) : (
                  <div className="sp-empty">No messages in this conversation yet.</div>
                )}
              </div>
              <div className="sp-reply">
                <textarea
                  value={reply}
                  onChange={e => setReply(e.target.value)}
                  placeholder="Write your reply to the customer..."
                />
                <div className="sp-reply-foot">
                  <small>Replies are saved directly to Firestore support_tickets.</small>
                  <button className="sp-btn" onClick={() => void sendReply()} disabled={!reply.trim() || saving}>
                    <Send size={13} /> {saving ? 'Sending…' : 'Send Reply'}
                  </button>
                </div>
                {selected.phone && waLink && (
                  <div style={{ marginTop: 9 }}>
                    <a className="sp-ghost" href={waLink} target="_blank" rel="noreferrer">
                      <ExternalLink size={12} /> Open WhatsApp chat
                    </a>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="sp-empty">
              {loading ? 'Loading tickets…' : 'No support tickets available. Click "Add Ticket" to log a support request or wait for in-app customer submissions.'}
            </div>
          )}
        </section>
      </div>

      {showSettings && (
        <div className="sp-modal-bg" onClick={() => setShowSettings(false)}>
          <div className="sp-modal" onClick={e => e.stopPropagation()}>
            <h2>Support Contact Settings</h2>
            <p>Saved to Firestore (app_settings/support_contact) and shown to customers in the app.</p>
            <div className="sp-form">
              <label className="sp-field full">
                Support Email Address
                <input type="email" placeholder="support@alphamate.app" value={config.email} onChange={e => setConfig({ ...config, email: e.target.value })} />
              </label>
              <label className="sp-field full">
                WhatsApp Business Number (international format)
                <input placeholder="923001234567" value={config.whatsapp} onChange={e => setConfig({ ...config, whatsapp: e.target.value })} />
              </label>
              <label className="sp-field full">
                Auto Greeting / First Response
                <input placeholder="Thank you for contacting Alpha Mate Support..." value={config.greeting} onChange={e => setConfig({ ...config, greeting: e.target.value })} />
              </label>
            </div>
            <div className="sp-modal-foot">
              <button className="sp-ghost" onClick={() => setShowSettings(false)}>Cancel</button>
              <button className="sp-btn" onClick={() => void saveSettings()} disabled={saving}>
                {saving ? 'Saving…' : 'Save Contact Settings'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showNew && (
        <div className="sp-modal-bg" onClick={() => setShowNew(false)}>
          <div className="sp-modal" onClick={e => e.stopPropagation()}>
            <h2>Create Support Ticket</h2>
            <p>Log a customer request directly into Firestore support_tickets.</p>
            <div className="sp-form">
              <label className="sp-field">
                Channel
                <select value={newForm.channel} onChange={e => setNewForm({ ...newForm, channel: e.target.value as Ticket['channel'] })}>
                  <option>In-App</option>
                  <option>Email</option>
                  <option>WhatsApp</option>
                </select>
              </label>
              <label className="sp-field">
                Category
                <select value={newForm.category} onChange={e => setNewForm({ ...newForm, category: e.target.value })}>
                  <option>General Support</option>
                  <option>Coins & Wallet</option>
                  <option>Live & Party</option>
                  <option>Safety & Reports</option>
                  <option>Agency & Host</option>
                </select>
              </label>
              <label className="sp-field full">
                Subject *
                <input value={newForm.subject} onChange={e => setNewForm({ ...newForm, subject: e.target.value })} placeholder="Brief description of the issue" />
              </label>
              <label className="sp-field">
                Customer Name *
                <input value={newForm.user} onChange={e => setNewForm({ ...newForm, user: e.target.value })} placeholder="Customer display name" />
              </label>
              <label className="sp-field">
                User UID
                <input value={newForm.uid} onChange={e => setNewForm({ ...newForm, uid: e.target.value })} placeholder="Alpha Mate UID" />
              </label>
              <label className="sp-field">
                Email
                <input type="email" value={newForm.email} onChange={e => setNewForm({ ...newForm, email: e.target.value })} placeholder="user@example.com" />
              </label>
              <label className="sp-field">
                WhatsApp / Phone
                <input value={newForm.phone} onChange={e => setNewForm({ ...newForm, phone: e.target.value })} placeholder="+923001234567" />
              </label>
              <label className="sp-field full">
                Customer Message
                <textarea rows={3} value={newForm.message} onChange={e => setNewForm({ ...newForm, message: e.target.value })} placeholder="Enter the user's message..." />
              </label>
            </div>
            <div className="sp-modal-foot">
              <button className="sp-ghost" onClick={() => setShowNew(false)}>Cancel</button>
              <button className="sp-btn" onClick={() => void addTicket()} disabled={saving}>
                {saving ? 'Creating…' : 'Create Ticket'}
              </button>
            </div>
          </div>
        </div>
      )}

      {notice && <div className="sp-toast" onClick={() => setNotice('')}>{notice}</div>}
    </div>
  );
}
