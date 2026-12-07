import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './adminApi';
import {
  AlertTriangle, Ban, CheckCircle2, Clock3, Database, Eye, Flag, Heart,
  MessageCircle, Pin, Play, PlaySquare, RefreshCw, Search, Share2, Trash2, UserRound, X,
} from 'lucide-react';

type Reel = {
  id: string;
  collection: string;
  user: string;
  username: string;
  uid: string;
  uniqueId: string;
  level: number;
  vip: number;
  caption: string;
  hashtags: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  status: 'Published' | 'Under Review' | 'Reported' | 'Removed';
  duration: string;
  uploaded: string;
  category: 'Video' | 'Moment';
  avatar: string;
  avatarUrl: string;
  flagged: boolean;
  pinned: boolean;
  blocked: boolean;
  mediaUrl: string;
  thumbnailUrl?: string;
  mediaKind?: 'image' | 'video';
};

const compact = (n: number) =>
  n >= 1000000 ? (n / 1000000).toFixed(1) + 'M' : n >= 1000 ? (n / 1000).toFixed(1) + 'K' : String(n);

const tabs = ['All Reels', 'Published', 'Under Review', 'Reported', 'Removed', 'Blocked Users'];

const mapReelSection = (section?: string) =>
  section === 'Reported Reels'
    ? 'Reported'
    : section === 'Upload Restrictions'
      ? 'Blocked Users'
      : 'All Reels';

export default function ReelsMomentsManagement({ section = 'Reels / Moments' }: { section?: string }) {
  const [reels, setReels] = useState<Reel[]>([]);
  const [selectedKey, setSelectedKey] = useState('');
  const [tab, setTab] = useState(() => mapReelSection(section));
  const [query, setQuery] = useState('');
  const [customCollection, setCustomCollection] = useState('');
  const [activeCustomCol, setActiveCustomCol] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setTab(mapReelSection(section));
  }, [section]);
  const [sourceCollections, setSourceCollections] = useState<string[]>([]);
  const [blockedCollections, setBlockedCollections] = useState<string[]>([]);
  const [lastUpdated, setLastUpdated] = useState('');
  const [actionModal, setActionModal] = useState<{ action: string; label: string } | null>(null);
  const [actionReason, setActionReason] = useState('Alpha Mate admin moderation');
  const [metricsModal, setMetricsModal] = useState(false);
  const [likesDelta, setLikesDelta] = useState('0');
  const [viewsDelta, setViewsDelta] = useState('0');
  const [commentsDelta, setCommentsDelta] = useState('0');
  const [metricsReason, setMetricsReason] = useState('Correction after review');
  const [commentsList, setCommentsList] = useState<Array<{ id: string; userId: string; userName: string; text: string; createdAt: string }>>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState('');
  const inFlight = useRef(false);

  const key = (r: Reel) => r.collection + ':' + r.id;

  const load = useCallback(async (colOverride?: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const targetCol = colOverride !== undefined ? colOverride : activeCustomCol;
      const endpoint = targetCol
        ? `/api/admin/reels?collection=${encodeURIComponent(targetCol)}`
        : '/api/admin/reels';
      const r = await api.get(endpoint);
      if (!r.data?.ok) {
        throw new Error(r.data?.diagnosticMessage || r.data?.error || 'Could not load Firestore reels');
      }
      const list = (r.data.reels || []) as Reel[];
      setReels(list);
      setSourceCollections(r.data.sourceCollections || []);
      setBlockedCollections(r.data.blockedCollections || []);
      setLastUpdated(r.data.updatedAt || new Date().toISOString());
      setSelectedKey(old => (old && list.some(x => key(x) === old) ? old : list[0] ? key(list[0]) : ''));
    } catch (e: any) {
      setNotice(e?.response?.data?.diagnosticMessage || e?.message || 'Reels data could not be loaded');
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }, [activeCustomCol]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const selected = reels.find(r => key(r) === selectedKey) || reels[0];

  const loadComments = useCallback(async (reel: Reel | undefined) => {
    if (!reel) {
      setCommentsList([]);
      return;
    }
    setCommentsLoading(true);
    try {
      const r = await api.get(
        `/api/admin/reels/${encodeURIComponent(reel.collection)}/${encodeURIComponent(reel.id)}/comments`,
      );
      setCommentsList(Array.isArray(r.data?.comments) ? r.data.comments : []);
    } catch {
      setCommentsList([]);
    } finally {
      setCommentsLoading(false);
    }
  }, []);

  useEffect(() => {
    setConfirmDeleteCommentId('');
    void loadComments(selected);
  }, [selected?.collection, selected?.id, loadComments]);

  const deleteComment = async (commentId: string) => {
    if (!selected) return;
    setBusy(true);
    try {
      const r = await api.delete(
        `/api/admin/reels/${encodeURIComponent(selected.collection)}/${encodeURIComponent(selected.id)}/comments/${encodeURIComponent(commentId)}`,
      );
      if (!r.data?.ok) throw new Error(r.data?.error || 'Could not delete comment');
      setConfirmDeleteCommentId('');
      setNotice('Comment deleted from Firestore.');
      await Promise.all([loadComments(selected), load()]);
    } catch (e: any) {
      setNotice(e?.response?.data?.error || e?.message || 'Could not delete comment');
    } finally {
      setBusy(false);
    }
  };

  const counts = {
    all: reels.length,
    published: reels.filter(r => r.status === 'Published').length,
    review: reels.filter(r => r.status === 'Under Review').length,
    reported: reels.filter(r => r.status === 'Reported' || r.flagged).length,
    removed: reels.filter(r => r.status === 'Removed').length,
    blocked: new Set(reels.filter(r => r.blocked).map(r => r.uid).filter(Boolean)).size,
  };

  const filtered = useMemo(
    () =>
      reels.filter(r => {
        const q = [r.id, r.user, r.username, r.uid, r.uniqueId, r.caption, r.hashtags, r.collection]
          .join(' ')
          .toLowerCase();
        const tabOk =
          tab === 'All Reels' ||
          (tab === 'Blocked Users' && r.blocked) ||
          (tab === 'Published' && r.status === 'Published') ||
          (tab === 'Under Review' && r.status === 'Under Review') ||
          (tab === 'Reported' && (r.status === 'Reported' || r.flagged)) ||
          (tab === 'Removed' && r.status === 'Removed');
        return tabOk && q.includes(query.toLowerCase());
      }),
    [reels, tab, query],
  );

  const openActionModal = (action: string, label: string) => {
    if (!selected) return;
    setActionReason('Alpha Mate admin moderation');
    setActionModal({ action, label });
  };

  const submitAction = async () => {
    if (!selected || !actionModal) return;
    if (!actionReason.trim()) {
      setNotice('Moderation reason is required.');
      return;
    }
    setBusy(true);
    try {
      const r = await api.post(
        '/api/admin/reels/' + encodeURIComponent(selected.collection) + '/' + encodeURIComponent(selected.id) + '/action',
        { action: actionModal.action, reason: actionReason.trim() },
      );
      if (!r.data?.ok) throw new Error(r.data?.diagnosticMessage || r.data?.error || 'Action failed');
      setNotice(`Reel ${actionModal.label} saved to Firestore.`);
      setActionModal(null);
      await load();
    } catch (e: any) {
      setNotice(e?.response?.data?.diagnosticMessage || e?.message || 'Could not save moderation action');
    } finally {
      setBusy(false);
    }
  };

  const submitMetrics = async () => {
    if (!selected) return;
    const ld = Number(likesDelta || 0);
    const vd = Number(viewsDelta || 0);
    const cd = Number(commentsDelta || 0);
    if (!Number.isSafeInteger(ld) || !Number.isSafeInteger(vd) || !Number.isSafeInteger(cd) || (!ld && !vd && !cd)) {
      setNotice('Enter a non-zero whole-number adjustment.');
      return;
    }
    if (!metricsReason.trim()) {
      setNotice('Reason is required.');
      return;
    }
    setBusy(true);
    try {
      const r = await api.post(
        '/api/admin/reels/' + encodeURIComponent(selected.collection) + '/' + encodeURIComponent(selected.id) + '/stats',
        { likesDelta: ld, viewsDelta: vd, commentsDelta: cd, reason: metricsReason.trim() },
      );
      if (!r.data?.ok) throw new Error(r.data?.error || 'Metric correction failed');
      setNotice('Metric correction saved to Firestore.');
      setMetricsModal(false);
      setLikesDelta('0');
      setViewsDelta('0');
      setCommentsDelta('0');
      await load();
    } catch (e: any) {
      setNotice(e?.response?.data?.diagnosticMessage || e?.message || 'Could not adjust reel metrics');
    } finally {
      setBusy(false);
    }
  };

  const stat: Array<[string, number]> = [
    ['Total Reels', counts.all],
    ['Published', counts.published],
    ['Under Review', counts.review],
    ['Reported', counts.reported],
    ['Removed', counts.removed],
    ['Blocked Uploaders', counts.blocked],
  ];

  const isImage = (r: Reel) =>
    r.mediaKind === 'image' || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(r.mediaUrl || '');

  return (
    <div className="reels-page">
      <div className="reels-heading">
        <div className="reels-title">
          <span><PlaySquare size={23} /></span>
          <div>
            <h1>Reels & Moments Management</h1>
            <p>Full uploader profile, reel & moment preview and live Firestore moderation controls.</p>
          </div>
        </div>
        <button className="reels-primary" disabled={loading} onClick={() => void load()}>
          <RefreshCw size={15} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="reels-demo-note">
        <CheckCircle2 size={13} /> LIVE APP DATA · Auto-refresh every 15s · Active sources:{' '}
        {sourceCollections.length ? sourceCollections.join(', ') : loading ? 'Scanning Firestore collections…' : 'None found'}
      </div>

      {blockedCollections.length > 0 && reels.length === 0 && (
        <div className="reels-demo-note" style={{ borderColor: '#8a334a', background: '#35131f', color: '#ffc4d0' }}>
          <AlertTriangle size={14} /> Firestore security rules blocked read access on:{' '}
          <b>{blockedCollections.slice(0, 6).join(', ')}</b>
          {blockedCollections.length > 6 ? ` (+${blockedCollections.length - 6} more)` : ''}. Publish the admin rule in Firebase Console → Firestore Database → Rules to view reels.
        </div>
      )}

      {notice && <div className="reels-demo-note">{notice}</div>}

      <div className="reels-stats">
        {stat.map((s, i) => (
          <div className="reels-stat" key={s[0]}>
            <span className={['purple', 'green', 'gold', 'pink', 'red', 'blue'][i]}>
              <PlaySquare size={20} />
            </span>
            <div>
              <small>{s[0]}</small>
              <b>{Number(s[1]).toLocaleString()}</b>
              <em>Live Firestore</em>
            </div>
          </div>
        ))}
      </div>

      <div className="reels-tabs">
        {tabs.map((t, i) => (
          <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t} <small>({[counts.all, counts.published, counts.review, counts.reported, counts.removed, counts.blocked][i]})</small>
          </button>
        ))}
      </div>

      <div className="reels-filters">
        <label>
          <Search size={16} />
          <input
            placeholder="Search name, username, UID, unique ID or reel ID..."
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </label>
        <label style={{ maxWidth: 260 }}>
          <Database size={15} />
          <input
            placeholder="Custom Firestore collection..."
            value={customCollection}
            onChange={e => setCustomCollection(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                const nextCol = customCollection.trim();
                setActiveCustomCol(nextCol);
                void load(nextCol);
              }
            }}
          />
        </label>
        <button
          onClick={() => {
            const nextCol = customCollection.trim();
            setActiveCustomCol(nextCol);
            void load(nextCol);
          }}
        >
          Scan
        </button>
        <button onClick={() => { setQuery(''); setTab('All Reels'); }}>
          <X size={14} /> Reset
        </button>
        <span className="text-xs text-gray-400">
          Updated: {lastUpdated ? new Date(lastUpdated).toLocaleTimeString() : '—'}
        </span>
      </div>

      <div className="reels-workspace">
        <section className="reels-list-panel">
          <div className="reels-list-toolbar">
            <b>{filtered.length.toLocaleString()} live records</b>
            <button disabled={loading} onClick={() => void load()}>Refresh Now</button>
          </div>
          <div className="reels-table-wrap">
            <table className="reels-table">
              <thead>
                <tr>
                  <th>Reel / Moment</th>
                  <th>Posted By</th>
                  <th>Caption / Time</th>
                  <th>Stats</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(r => (
                  <tr
                    key={key(r)}
                    className={selectedKey === key(r) ? 'chosen' : ''}
                    onClick={() => setSelectedKey(key(r))}
                  >
                    <td>
                      <button
                        className="reel-thumb"
                        onClick={e => { e.stopPropagation(); setSelectedKey(key(r)); }}
                      >
                        {r.mediaUrl ? (
                          isImage(r) ? (
                            <img src={r.mediaUrl} alt={r.caption || r.id} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <video src={r.mediaUrl} poster={r.thumbnailUrl || undefined} muted playsInline />
                          )
                        ) : (
                          <span><Play size={15} /></span>
                        )}
                        <i><Play size={13} /></i>
                        <small>{r.duration || r.category}</small>
                      </button>
                    </td>
                    <td>
                      <div className="reel-user">
                        <span className="reel-avatar">
                          {r.avatarUrl ? <img src={r.avatarUrl} alt={r.user} /> : <UserRound size={18} />}
                        </span>
                        <div>
                          <b>{r.user}</b>
                          <small>@{r.username || '—'}</small>
                          <small>UID: {r.uid || '—'}</small>
                          <small>Unique ID: {r.uniqueId || '—'}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <b>{r.caption || '—'}</b>
                      <small>{r.hashtags}</small>
                      <small>{r.uploaded ? new Date(r.uploaded).toLocaleString() : 'Date unavailable'}</small>
                    </td>
                    <td>
                      <span><Eye size={13} /> {compact(r.views)}</span>
                      <span><Heart size={13} /> {compact(r.likes)}</span>
                      <span><MessageCircle size={13} /> {compact(r.comments)}</span>
                      <span><Share2 size={13} /> {compact(r.shares)}</span>
                    </td>
                    <td>
                      <i className={'reel-status ' + r.status.toLowerCase().replace(/\s+/g, '-')}>{r.status}</i>
                      {r.pinned && <small className="pinned-label"><Pin size={11} /> Pinned</small>}
                    </td>
                    <td>
                      <div className="reel-actions">
                        <button title="View" onClick={e => { e.stopPropagation(); setSelectedKey(key(r)); }}>
                          <Eye size={14} />
                        </button>
                        <button
                          title="Remove"
                          disabled={busy}
                          className="remove"
                          onClick={e => {
                            e.stopPropagation();
                            setSelectedKey(key(r));
                            setActionReason('Removed by admin');
                            setActionModal({ action: 'remove', label: 'Remove Reel' });
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading && !reels.length && (
              <div className="reels-empty">Loading reels and moments from Alpha Mate Firestore…</div>
            )}
            {!loading && !filtered.length && (
              <div className="reels-empty">
                {sourceCollections.length
                  ? 'No reels match the current search or tab filter.'
                  : blockedCollections.length
                    ? 'Firestore security rules are blocking reel collections. Publish the admin rule in Firebase Console → Firestore Database → Rules and click Refresh.'
                    : 'No documents found in reels, moments, posts, shortVideos, or videos collections. If your app uses a different collection name, type it in "Custom Firestore collection" above and click Scan.'}
              </div>
            )}
          </div>
        </section>

        <aside className="reel-detail">
          <div className="reel-detail-head">
            <h2>Selected Reel Preview</h2>
          </div>
          {selected ? (
            <>
              <div className="reel-player">
                {selected.mediaUrl ? (
                  isImage(selected) ? (
                    <img
                      src={selected.mediaUrl}
                      alt={selected.caption || selected.id}
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  ) : (
                    <video
                      key={selected.id + selected.mediaUrl}
                      src={selected.mediaUrl}
                      poster={selected.thumbnailUrl || undefined}
                      controls
                      playsInline
                      preload="metadata"
                      onError={() => setNotice('Video playback failed: check Firebase Storage download URL or CORS permissions.')}
                    />
                  )
                ) : (
                  <div className="reel-player-placeholder">
                    <span><Play size={25} /></span>
                    <small>Media URL not found in this record</small>
                  </div>
                )}
              </div>

              <div className="reel-owner">
                <span className="reel-avatar large">
                  {selected.avatarUrl ? <img src={selected.avatarUrl} alt={selected.user} /> : <UserRound size={20} />}
                </span>
                <div>
                  <b>{selected.user}</b>
                  <small>@{selected.username || '—'}</small>
                  <small>UID: {selected.uid || '—'} · Unique ID: {selected.uniqueId || '—'}</small>
                </div>
                <strong>Lv. {selected.level} · VIP {selected.vip}</strong>
              </div>

              <div className="reel-metrics">
                {[
                  { icon: Eye, value: compact(selected.views), label: 'Views' },
                  { icon: Heart, value: compact(selected.likes), label: 'Likes' },
                  { icon: MessageCircle, value: compact(selected.comments), label: 'Comments' },
                  { icon: Share2, value: compact(selected.shares), label: 'Shares' },
                ].map(m => {
                  const I = m.icon;
                  return (
                    <div key={m.label}>
                      <I size={17} />
                      <b>{m.value}</b>
                      <small>{m.label}</small>
                    </div>
                  );
                })}
              </div>

              <div className="reel-info">
                <h3>Full Reel Information</h3>
                <p>Reel ID: {selected.id}</p>
                <p>Posted by: {selected.user}</p>
                <p>Username: @{selected.username}</p>
                <p>User UID: {selected.uid || '—'}</p>
                <p>User Unique ID: {selected.uniqueId || '—'}</p>
                <p>Firestore Collection: {selected.collection}</p>
                <p>Status: <b>{selected.status}</b></p>
                <p>Uploaded: {selected.uploaded ? new Date(selected.uploaded).toLocaleString() : 'Unavailable'}</p>
                <p>Caption: {selected.caption || 'No caption'}</p>
                <p>Hashtags: {selected.hashtags || 'None'}</p>
                <p>Duration: {selected.duration || 'Unavailable'}</p>
              </div>

              <h3 className="reel-action-title">Admin Metric Correction</h3>
              <p className="text-xs text-gray-400">Audited corrections to stored counts in Firestore.</p>
              <button className="edit" disabled={busy} onClick={() => setMetricsModal(true)}>
                Adjust Likes / Views / Comments
              </button>

              <h3 className="reel-action-title">Comments ({commentsList.length})</h3>
              <div style={{ maxHeight: 190, overflowY: 'auto', display: 'grid', gap: 6, marginBottom: 10 }}>
                {commentsLoading ? (
                  <p className="text-xs text-gray-400">Loading comments from Firestore…</p>
                ) : commentsList.length === 0 ? (
                  <p className="text-xs text-gray-400">No comments stored on this reel.</p>
                ) : (
                  commentsList.map(c => (
                    <div
                      key={c.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid #3c294f',
                        background: '#120a1f',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        alignItems: 'flex-start',
                      }}
                    >
                      <div style={{ minWidth: 0, fontSize: 11 }}>
                        <b style={{ display: 'block', color: '#e9d5ff' }}>{c.userName}</b>
                        <span style={{ display: 'block', color: '#d5c7e6', wordBreak: 'break-word' }}>{c.text || '—'}</span>
                        <small style={{ color: '#8f7ba6' }}>
                          {c.createdAt ? new Date(c.createdAt).toLocaleString() : ''}
                        </small>
                      </div>
                      {confirmDeleteCommentId === c.id ? (
                        <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                          <button
                            disabled={busy}
                            onClick={() => void deleteComment(c.id)}
                            style={{ padding: '3px 7px', borderRadius: 6, background: '#9f1239', color: '#fff', border: 0, fontSize: 10, cursor: 'pointer' }}
                          >
                            Delete
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => setConfirmDeleteCommentId('')}
                            style={{ padding: '3px 7px', borderRadius: 6, background: '#2a1d3d', color: '#fff', border: 0, fontSize: 10, cursor: 'pointer' }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          title="Delete comment"
                          disabled={busy}
                          onClick={() => setConfirmDeleteCommentId(c.id)}
                          style={{ padding: '4px 6px', borderRadius: 6, background: '#3a1728', color: '#fda4af', border: 0, cursor: 'pointer', flexShrink: 0 }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <h3 className="reel-action-title">Moderation Actions</h3>
              <div className="reel-moderation-grid">
                <button className="approve" disabled={busy} onClick={() => openActionModal('approve', 'Approve / Publish')}>
                  <CheckCircle2 size={16} /> Approve / Publish
                </button>
                <button className="remove" disabled={busy} onClick={() => openActionModal('remove', 'Remove Reel')}>
                  <Trash2 size={16} /> Remove Reel
                </button>
                <button
                  className="block"
                  disabled={busy}
                  onClick={() => openActionModal(selected.blocked ? 'resume_uploads' : 'suspend_uploads', selected.blocked ? 'Restore Reel Uploads' : 'Suspend Reel Uploads')}
                >
                  <Ban size={16} /> {selected.blocked ? 'Restore Reel Uploads' : 'Suspend Reel Uploads'}
                </button>
                <button
                  className="pin"
                  disabled={busy}
                  onClick={() => openActionModal(selected.pinned ? 'unpin' : 'pin', selected.pinned ? 'Unpin Reel' : 'Pin Reel')}
                >
                  <Pin size={16} /> {selected.pinned ? 'Unpin Reel' : 'Pin Reel'}
                </button>
                <button className="warn" disabled={busy} onClick={() => openActionModal('warn', 'Warn Uploader')}>
                  <Flag size={16} /> Warn Uploader
                </button>
                <button className="edit" disabled={busy} onClick={() => openActionModal('review', 'Send to Review')}>
                  <Clock3 size={16} /> Send to Review
                </button>
              </div>
            </>
          ) : (
            <div className="reels-empty">Select a reel to preview.</div>
          )}
        </aside>
      </div>

      {actionModal && selected && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 220, background: '#05020bdc', display: 'grid', placeItems: 'center', padding: 14 }}
          onClick={() => setActionModal(null)}
        >
          <div
            style={{ width: 'min(440px, 100%)', padding: 18, background: '#1a1029', border: '1px solid #76509b', borderRadius: 12, color: '#f7f0ff' }}
            onClick={e => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>{actionModal.label}</h3>
            <p style={{ margin: '0 0 12px', fontSize: 11, color: '#b7a6ca' }}>
              Reel ID: {selected.id} ({selected.collection})
            </p>
            <label style={{ display: 'grid', gap: 6, fontSize: 11 }}>
              Moderation Reason *
              <input
                value={actionReason}
                onChange={e => setActionReason(e.target.value)}
                style={{ padding: 10, borderRadius: 7, border: '1px solid #4b3264', background: '#0d0817', color: '#fff' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button className="reels-primary" style={{ background: '#1e132d' }} onClick={() => setActionModal(null)}>
                Cancel
              </button>
              <button className="reels-primary" disabled={busy} onClick={() => void submitAction()}>
                {busy ? 'Saving…' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {metricsModal && selected && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 220, background: '#05020bdc', display: 'grid', placeItems: 'center', padding: 14 }}
          onClick={() => setMetricsModal(false)}
        >
          <div
            style={{ width: 'min(440px, 100%)', padding: 18, background: '#1a1029', border: '1px solid #76509b', borderRadius: 12, color: '#f7f0ff' }}
            onClick={e => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: 16 }}>Adjust Likes / Views / Comments</h3>
            <div style={{ display: 'grid', gap: 10 }}>
              <label style={{ display: 'grid', gap: 5, fontSize: 11 }}>
                Likes adjustment (+/-)
                <input
                  type="number"
                  value={likesDelta}
                  onChange={e => setLikesDelta(e.target.value)}
                  style={{ padding: 10, borderRadius: 7, border: '1px solid #4b3264', background: '#0d0817', color: '#fff' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 5, fontSize: 11 }}>
                Views adjustment (+/-)
                <input
                  type="number"
                  value={viewsDelta}
                  onChange={e => setViewsDelta(e.target.value)}
                  style={{ padding: 10, borderRadius: 7, border: '1px solid #4b3264', background: '#0d0817', color: '#fff' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 5, fontSize: 11 }}>
                Comments adjustment (+/-)
                <input
                  type="number"
                  value={commentsDelta}
                  onChange={e => setCommentsDelta(e.target.value)}
                  style={{ padding: 10, borderRadius: 7, border: '1px solid #4b3264', background: '#0d0817', color: '#fff' }}
                />
              </label>
              <label style={{ display: 'grid', gap: 5, fontSize: 11 }}>
                Reason *
                <input
                  value={metricsReason}
                  onChange={e => setMetricsReason(e.target.value)}
                  style={{ padding: 10, borderRadius: 7, border: '1px solid #4b3264', background: '#0d0817', color: '#fff' }}
                />
              </label>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button className="reels-primary" style={{ background: '#1e132d' }} onClick={() => setMetricsModal(false)}>
                Cancel
              </button>
              <button className="reels-primary" disabled={busy} onClick={() => void submitMetrics()}>
                {busy ? 'Saving…' : 'Save Adjustment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}