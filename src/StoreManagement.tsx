import { useEffect, useMemo, useState } from 'react';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  Gift, Plus, Search, Edit3, Copy, Trash2, Check, X, CheckCircle2, RefreshCw, AlertTriangle,
} from 'lucide-react';
import { auth, db, storage, formatFirestoreError } from './adminFirebase';
import { logAudit } from './auditTrail';

const kinds = ['Gifts', 'Frames', 'Entry Effects', 'Tags', 'Event Store', 'Packages & Bundles'] as const;
type StoreKind = (typeof kinds)[number];

const DEFAULT_CATS: Record<StoreKind, string[]> = {
  Gifts: ['Popular', 'Love', 'Luxury', 'Festival', 'Special', 'Event', 'Lucky', 'PK Battle', 'Others'],
  Frames: ['Royal', 'VIP', 'Love', 'Seasonal'],
  'Entry Effects': ['Royal', 'Power', 'Love', 'Festival'],
  Tags: ['Official', 'Interest', 'VIP', 'Achievement'],
  'Event Store': ['Seasonal', 'Limited Time', 'Campaign'],
  'Packages & Bundles': ['Bundle', 'Starter', 'Creator', 'VIP'],
};

type StoreItem = {
  id: string;
  kind: StoreKind;
  name: string;
  category: string;
  coins: number;
  level: number;
  media: string;
  imageUrl: string;
  animationUrl: string;
  animation: string;
  status: 'Active' | 'Inactive';
  reward: number;
  description: string;
  special: string;
  order: number;
  duration: number;
  show: boolean;
};

function mapSectionToKind(section: string): StoreKind {
  if ((kinds as readonly string[]).includes(section)) return section as StoreKind;
  if (section === 'Frame Management') return 'Frames';
  if (section === 'Tag Management') return 'Tags';
  if (section === 'Entry Effects') return 'Entry Effects';
  if (section === 'Event Store') return 'Event Store';
  if (section === 'Packages & Bundles' || section === 'Coin Packages' || section === 'VIP Plans' || section === 'Promotions') {
    return 'Packages & Bundles';
  }
  return 'Gifts';
}

export default function StoreManagement({ section = 'Gifts' }: { section?: string }) {
  const [kind, setKind] = useState<StoreKind>(() => mapSectionToKind(section));
  const [itemsByKind, setItemsByKind] = useState<Record<StoreKind, StoreItem[]>>({
    Gifts: [],
    Frames: [],
    'Entry Effects': [],
    Tags: [],
    'Event Store': [],
    'Packages & Bundles': [],
  });
  const [customCats, setCustomCats] = useState<Record<StoreKind, string[]>>(DEFAULT_CATS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('All');
  const [cat, setCat] = useState('All');
  const [draft, setDraft] = useState<StoreItem | null>(null);
  const [toast, setToast] = useState('');
  const [pane, setPane] = useState('Gift Details');
  const [newCat, setNewCat] = useState('');
  const [modal, setModal] = useState(false);
  const [fileName, setFileName] = useState('');

  useEffect(() => {
    setKind(mapSectionToKind(section));
  }, [section]);

  const notify = (s: string) => {
    setToast(s);
    window.setTimeout(() => setToast(''), 2600);
  };

  const loadStore = async () => {
    setLoading(true);
    setError('');
    try {
      const safeRead = async (p: Promise<any>, col: string) => {
        try {
          return await p;
        } catch (err) {
          setError(formatFirestoreError(err, col));
          return null;
        }
      };
      const [giftsSnap, storeSnap, catMetaSnap] = await Promise.all([
        safeRead(getDocs(query(collection(db, 'gifts'), limit(300))), 'gifts'),
        safeRead(getDocs(query(collection(db, 'store_items'), limit(300))), 'store_items'),
        safeRead(getDoc(doc(db, 'gift_catalog_meta', 'store_categories')), 'gift_catalog_meta'),
      ]);

      const nextData: Record<StoreKind, StoreItem[]> = {
        Gifts: [],
        Frames: [],
        'Entry Effects': [],
        Tags: [],
        'Event Store': [],
        'Packages & Bundles': [],
      };

      (giftsSnap?.docs || []).forEach((docSnap: any, idx: number) => {
        const d = docSnap.data() as Record<string, unknown>;
        const imageUrl = String(d.imageUrl || d.iconUrl || d.thumbnailUrl || '');
        nextData.Gifts.push({
          id: docSnap.id,
          kind: 'Gifts',
          name: String(d.name || d.title || 'Unnamed Gift'),
          category: String(d.category || 'Popular'),
          coins: Number(d.coinCost ?? d.coins ?? d.price ?? 0),
          level: Number(d.minLevel ?? d.level ?? 0),
          media: String(d.emoji || d.icon || (imageUrl ? '' : '🎁')),
          imageUrl,
          animationUrl: String(d.animationUrl || d.svgaUrl || d.videoUrl || ''),
          animation: String(d.animationType || d.animation || 'SVGA'),
          status: d.active === false || d.isActive === false || d.status === 'Inactive' ? 'Inactive' : 'Active',
          reward: Number(d.rewardPoints ?? d.reward ?? 0),
          description: String(d.description || ''),
          special: String(d.special || (d.isEvent ? 'Event' : d.isSpecial ? 'Special' : 'Normal')),
          order: Number(d.sortOrder ?? d.order ?? idx + 1),
          duration: Number(d.duration ?? 4),
          show: d.visible !== false && d.show !== false,
        });
      });

      (storeSnap?.docs || []).forEach((docSnap: any, idx: number) => {
        const d = docSnap.data() as Record<string, unknown>;
        const rawKind = String(d.kind || d.type || 'Frames');
        const resolvedKind: StoreKind = (kinds as readonly string[]).includes(rawKind) ? (rawKind as StoreKind) : 'Frames';
        const imageUrl = String(d.imageUrl || d.iconUrl || '');
        nextData[resolvedKind].push({
          id: docSnap.id,
          kind: resolvedKind,
          name: String(d.name || d.title || 'Unnamed Item'),
          category: String(d.category || DEFAULT_CATS[resolvedKind][0]),
          coins: Number(d.coins ?? d.coinCost ?? d.price ?? 0),
          level: Number(d.level ?? d.minLevel ?? 0),
          media: String(d.media || d.emoji || (imageUrl ? '' : '✨')),
          imageUrl,
          animationUrl: String(d.animationUrl || d.svgaUrl || ''),
          animation: String(d.animation || d.animationType || 'SVGA'),
          status: d.active === false || d.status === 'Inactive' ? 'Inactive' : 'Active',
          reward: Number(d.reward ?? 0),
          description: String(d.description || ''),
          special: String(d.special || 'Normal'),
          order: Number(d.order ?? d.sortOrder ?? idx + 1),
          duration: Number(d.duration ?? 4),
          show: d.show !== false && d.visible !== false,
        });
      });

      for (const k of kinds) {
        nextData[k].sort((a, b) => a.order - b.order);
      }
      setItemsByKind(nextData);

      if (catMetaSnap?.exists()) {
        const meta = catMetaSnap.data() as Record<string, unknown>;
        const mergedCats: Record<StoreKind, string[]> = { ...DEFAULT_CATS };
        for (const k of kinds) {
          if (Array.isArray(meta[k])) {
            mergedCats[k] = Array.from(new Set([...DEFAULT_CATS[k], ...(meta[k] as unknown[]).map(String)]));
          }
        }
        setCustomCats(mergedCats);
      }
    } catch (err) {
      setError(formatFirestoreError(err, 'store_items'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStore();
  }, []);

  const items = itemsByKind[kind] || [];
  const categories = useMemo(
    () => Array.from(new Set([...(customCats[kind] || []), ...items.map(x => x.category)])),
    [customCats, kind, items],
  );

  const filtered = useMemo(() => items.filter(x =>
    (x.name + ' ' + x.id + ' ' + x.category).toLowerCase().includes(search.toLowerCase()) &&
    (cat === 'All' || x.category === cat) &&
    (tab === 'All' || tab === x.status || (tab === 'Special' && x.special === 'Special') || (tab === 'Level Locked' && x.level > 0)),
  ), [items, search, cat, tab]);

  const blank = () => {
    setDraft({
      id: kind.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, 'S') + '-' + Date.now().toString().slice(-6),
      kind,
      name: '',
      category: categories[0] || 'Others',
      coins: 10,
      level: 0,
      media: kind === 'Gifts' ? '🎁' : '✨',
      imageUrl: '',
      animationUrl: '',
      animation: 'SVGA',
      status: 'Active',
      reward: 0,
      description: '',
      special: 'Normal',
      order: items.length + 1,
      duration: 4,
      show: true,
    });
    setPane('Gift Details');
    setFileName('');
  };

  const collectionForKind = (k: StoreKind) => (k === 'Gifts' ? 'gifts' : 'store_items');

  const persistItem = async (item: StoreItem, actionLabel: string) => {
    setSaving(true);
    const colName = collectionForKind(item.kind);
    try {
      const payload = item.kind === 'Gifts'
        ? {
          name: item.name.trim(),
          category: item.category,
          coinCost: item.coins,
          coins: item.coins,
          price: item.coins,
          minLevel: item.level,
          level: item.level,
          emoji: item.media,
          imageUrl: item.imageUrl,
          iconUrl: item.imageUrl,
          animationUrl: item.animationUrl,
          animationType: item.animation,
          animation: item.animation,
          active: item.status === 'Active',
          isActive: item.status === 'Active',
          status: item.status,
          rewardPoints: item.reward,
          description: item.description,
          special: item.special,
          sortOrder: item.order,
          duration: item.duration,
          visible: item.show,
          updatedBy: auth.currentUser?.email || 'Admin',
          updatedAt: serverTimestamp(),
        }
        : {
          kind: item.kind,
          name: item.name.trim(),
          category: item.category,
          coins: item.coins,
          price: item.coins,
          level: item.level,
          media: item.media,
          imageUrl: item.imageUrl,
          animationUrl: item.animationUrl,
          animation: item.animation,
          active: item.status === 'Active',
          status: item.status,
          reward: item.reward,
          description: item.description,
          special: item.special,
          order: item.order,
          duration: item.duration,
          show: item.show,
          updatedBy: auth.currentUser?.email || 'Admin',
          updatedAt: serverTimestamp(),
        };

      await setDoc(doc(db, colName, item.id), payload, { merge: true });
      logAudit({
        action: actionLabel,
        category: 'Store & Gifts',
        target: item.name,
        targetId: item.id,
        description: `${actionLabel} in Firestore ${colName} (${item.kind}).`,
      });
      setItemsByKind(prev => {
        const list = prev[item.kind] || [];
        const exists = list.some(x => x.id === item.id);
        return {
          ...prev,
          [item.kind]: exists ? list.map(x => (x.id === item.id ? item : x)) : [item, ...list],
        };
      });
      notify(`${item.name} saved to Firestore ${colName}.`);
    } catch (err) {
      notify(formatFirestoreError(err, `${colName}/${item.id}`));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (!draft?.name.trim()) {
      notify('Item name is required.');
      return;
    }
    await persistItem(draft, 'Save Store Item');
  };

  const duplicateItem = async (x: StoreItem) => {
    const copy: StoreItem = {
      ...x,
      id: `${x.id}-COPY-${Date.now().toString().slice(-4)}`,
      name: `${x.name} Copy`,
    };
    await persistItem(copy, 'Duplicate Store Item');
  };

  const toggleItemStatus = async (x: StoreItem) => {
    const next: StoreItem = { ...x, status: x.status === 'Active' ? 'Inactive' : 'Active' };
    await persistItem(next, 'Toggle Store Item Status');
  };

  const removeItem = async (x: StoreItem) => {
    setSaving(true);
    const colName = collectionForKind(x.kind);
    try {
      await deleteDoc(doc(db, colName, x.id));
      logAudit({
        action: 'Delete Store Item',
        category: 'Store & Gifts',
        target: x.name,
        targetId: x.id,
        description: `Deleted item from Firestore ${colName}.`,
      });
      setItemsByKind(prev => ({ ...prev, [x.kind]: prev[x.kind].filter(r => r.id !== x.id) }));
      if (draft?.id === x.id) setDraft(null);
      notify(`Deleted ${x.name} from Firestore.`);
    } catch (err) {
      notify(formatFirestoreError(err, `${colName}/${x.id}`));
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!draft) return;
    if (file.size > 25 * 1024 * 1024) {
      notify('File must be smaller than 25 MB.');
      return;
    }
    setUploading(true);
    setFileName(file.name);
    try {
      const safeKind = draft.kind.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const storageRef = ref(storage, `store_media/${safeKind}/${draft.id}/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      const isAnim = /\.(mp4|webm|svga)$/i.test(file.name);
      setDraft(d => d ? ({
        ...d,
        imageUrl: isAnim ? d.imageUrl : url,
        animationUrl: isAnim ? url : d.animationUrl,
        animation: /\.mp4$/i.test(file.name) ? 'MP4' : /\.webm$/i.test(file.name) ? 'WEBM' : /\.svga$/i.test(file.name) ? 'SVGA' : /\.gif$/i.test(file.name) ? 'GIF' : d.animation,
      }) : d);
      notify('Media uploaded to Firebase Storage.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to upload media to Firebase Storage.');
    } finally {
      setUploading(false);
    }
  };

  const addCategory = async () => {
    const trimmed = newCat.trim();
    if (!trimmed) return;
    const nextList = Array.from(new Set([...(customCats[kind] || []), trimmed]));
    const nextCats = { ...customCats, [kind]: nextList };
    setSaving(true);
    try {
      await setDoc(doc(db, 'gift_catalog_meta', 'store_categories'), {
        ...nextCats,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setCustomCats(nextCats);
      setCat(trimmed);
      setNewCat('');
      setModal(false);
      notify(`Category "${trimmed}" saved to Firestore.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save category.');
    } finally {
      setSaving(false);
    }
  };

  const update = (patch: Partial<StoreItem>) => setDraft(d => (d ? { ...d, ...patch } : d));

  return (
    <div className="store-page">
      <header className="store-head">
        <span className="store-icon"><Gift /></span>
        <div>
          <h1>{kind === 'Gifts' ? 'Gift Management' : `${kind} Management`}</h1>
          <p>Live Firestore store catalog · manage gifts, frames, entry effects, tags, coin values and level restrictions.</p>
        </div>
        <button className="store-add" onClick={blank}><Plus /> Add {kind === 'Gifts' ? 'Gift' : 'Item'}</button>
      </header>

      {error && (
        <div className="store-demo" style={{ borderColor: '#8a334a', background: '#35131f', color: '#ffc4d0' }}>
          <AlertTriangle size={14} style={{ display: 'inline', marginRight: 6 }} /> {error}
        </div>
      )}

      <div className="store-stats">
        {[
          ['Total ' + kind, items.length],
          ['Active', items.filter(x => x.status === 'Active').length],
          ['Inactive', items.filter(x => x.status === 'Inactive').length],
          ['Special', items.filter(x => x.special === 'Special').length],
          ['Level Locked', items.filter(x => x.level > 0).length],
          ['Event Items', items.filter(x => x.special === 'Event').length],
        ].map(([label, val]) => (
          <div key={String(label)}><small>{label}</small><b>{val}</b></div>
        ))}
      </div>

      <nav className="store-kinds">
        {kinds.map(k => (
          <button
            key={k}
            className={kind === k ? 'active' : ''}
            onClick={() => { setKind(k); setCat('All'); setTab('All'); setSearch(''); setDraft(null); }}
          >
            {k === 'Gifts' ? '🎁' : k === 'Frames' ? '🖼️' : k === 'Entry Effects' ? '✨' : k === 'Tags' ? '🏷️' : k === 'Event Store' ? '🎉' : '📦'} {k}
          </button>
        ))}
      </nav>

      <div className="store-layout">
        <main className="store-catalog">
          <div className="store-section">
            <div>
              <h2>▰ {kind} Categories</h2>
              <p>Categories synced with Firestore (`{collectionForKind(kind)}`).</p>
            </div>
            <button onClick={() => setModal(true)}><Plus /> Add Category</button>
          </div>

          <div className="store-cats">
            {['All', ...categories].map(c => (
              <button key={c} className={cat === c ? 'active' : ''} onClick={() => setCat(c)}>
                {c}<small>{c === 'All' ? items.length : items.filter(x => x.category === c).length}</small>
              </button>
            ))}
          </div>

          <div className="store-tabs">
            {['All', 'Active', 'Inactive', 'Special', 'Level Locked'].map(t => (
              <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{t}</button>
            ))}
          </div>

          <div className="store-filter">
            <label><Search /><input placeholder="Search by item name or ID..." value={search} onChange={e => setSearch(e.target.value)} /></label>
            <select value={cat} onChange={e => setCat(e.target.value)}>
              <option>All</option>
              {categories.map(c => <option key={c}>{c}</option>)}
            </select>
            <button onClick={() => void loadStore()} disabled={loading}>
              <RefreshCw size={13} style={{ display: 'inline', marginRight: 4 }} /> {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>

          <div className="store-table-wrap">
            <table className="store-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Preview</th>
                  <th>Item Name</th>
                  <th>Category</th>
                  <th>Coins Value</th>
                  <th>Level Restriction</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((x, i) => (
                  <tr key={x.id} onClick={() => setDraft({ ...x })}>
                    <td>{i + 1}</td>
                    <td>
                      {x.imageUrl ? (
                        <img src={x.imageUrl} alt={x.name} style={{ width: 32, height: 32, objectFit: 'contain', borderRadius: 6 }} />
                      ) : (
                        <span className="store-emoji">{x.media || '🎁'}</span>
                      )}
                    </td>
                    <td><b>{x.name}</b><small>ID: {x.id}</small></td>
                    <td><i>{x.category}</i></td>
                    <td>🪙 {x.coins.toLocaleString()}</td>
                    <td>{x.level ? `Lv. ${x.level}+` : 'None'}</td>
                    <td><em className={x.status.toLowerCase()}>{x.status}</em></td>
                    <td>
                      <div className="store-actions">
                        <button title="Edit" onClick={e => { e.stopPropagation(); setDraft({ ...x }); }}><Edit3 /></button>
                        <button title="Duplicate" onClick={e => { e.stopPropagation(); void duplicateItem(x); }}><Copy /></button>
                        <button title="Toggle active" onClick={e => { e.stopPropagation(); void toggleItemStatus(x); }}>Ⅱ</button>
                        <button title="Delete" onClick={e => { e.stopPropagation(); void removeItem(x); }}><Trash2 /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading && <p className="store-empty">Loading {kind} from Alpha Mate Firestore…</p>}
            {!loading && !filtered.length && <p className="store-empty">No {kind.toLowerCase()} found in Firestore. Add a new item.</p>}
          </div>
          <footer>Showing {filtered.length} of {items.length} live items <span>Firestore: {collectionForKind(kind)}</span></footer>
        </main>

        <aside className="store-editor">
          <div className="store-editor-title">
            <h2>{draft ? `Add / Edit ${kind === 'Gifts' ? 'Gift' : 'Item'}` : `Add / Edit ${kind === 'Gifts' ? 'Gift' : 'Item'}`}</h2>
            <button onClick={() => setDraft(null)}><X /></button>
          </div>
          {draft ? (
            <>
              <div className="store-editor-tabs">
                {['Gift Details', 'Media / Animation', 'Advanced'].map(t => (
                  <button key={t} className={pane === t ? 'active' : ''} onClick={() => setPane(t)}>{t}</button>
                ))}
              </div>
              {pane === 'Gift Details' ? (
                <div className="store-form-body">
                  <div className="store-media">
                    <div className="store-preview">
                      {draft.imageUrl ? (
                        <img src={draft.imageUrl} alt={draft.name} style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      ) : (
                        draft.media || '🎁'
                      )}
                    </div>
                    <div className="store-uploads">
                      <b>Upload Item Media to Firebase Storage</b>
                      <small>{uploading ? 'Uploading to Storage…' : fileName || 'PNG · GIF · MP4 · WEBM · SVGA'}</small>
                      <input
                        type="file"
                        accept="image/png,image/webp,image/gif,video/mp4,video/webm,.svga"
                        disabled={uploading}
                        onChange={e => { const f = e.target.files?.[0]; if (f) void handleFileUpload(f); }}
                      />
                    </div>
                  </div>
                  <div className="store-fields">
                    <label className="wide">Item Name *<input value={draft.name} onChange={e => update({ name: e.target.value })} /></label>
                    <label>Category *<select value={draft.category} onChange={e => update({ category: e.target.value })}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
                    <label>Coins Value *<input type="number" value={draft.coins} onChange={e => update({ coins: Number(e.target.value) })} /></label>
                    <label>Reward Points<input type="number" value={draft.reward} onChange={e => update({ reward: Number(e.target.value) })} /></label>
                    <label>Level Restriction
                      <select value={draft.level} onChange={e => update({ level: Number(e.target.value) })}>
                        <option value="0">None (All Users)</option>
                        {[5, 10, 15, 20, 25, 30, 40, 50, 60, 70, 80, 90, 100].map(n => <option key={n} value={n}>Level {n}+</option>)}
                      </select>
                    </label>
                    <label>Special Type
                      <select value={draft.special} onChange={e => update({ special: e.target.value })}>
                        <option>Normal</option><option>Special</option><option>Event</option>
                      </select>
                    </label>
                    <label>Display Order<input type="number" value={draft.order} onChange={e => update({ order: Number(e.target.value) })} /></label>
                    <label>Animation Format
                      <select value={draft.animation} onChange={e => update({ animation: e.target.value })}>
                        {['SVGA', 'MP4', 'WEBM', 'GIF', 'Static'].map(v => <option key={v}>{v}</option>)}
                      </select>
                    </label>
                    <label>Duration (seconds)<input type="number" value={draft.duration} onChange={e => update({ duration: Number(e.target.value) })} /></label>
                    <label className="wide">Description<textarea value={draft.description} onChange={e => update({ description: e.target.value })} /></label>
                  </div>
                </div>
              ) : pane === 'Media / Animation' ? (
                <div className="store-form-body">
                  <div className="store-big-preview">
                    {draft.imageUrl ? (
                      <img src={draft.imageUrl} alt={draft.name} style={{ maxHeight: 110, objectFit: 'contain' }} />
                    ) : (
                      draft.media || '🎁'
                    )}
                    <small>{draft.animation} · {draft.duration}s</small>
                  </div>
                  <div className="store-fields">
                    <label className="wide">Icon / Cover URL<input value={draft.imageUrl} onChange={e => update({ imageUrl: e.target.value })} placeholder="https://..." /></label>
                    <label className="wide">Animation URL (SVGA / MP4 / WEBM)<input value={draft.animationUrl} onChange={e => update({ animationUrl: e.target.value })} placeholder="https://..." /></label>
                    <label className="wide">Fallback Emoji / Symbol<input value={draft.media} onChange={e => update({ media: e.target.value })} placeholder="🎁" /></label>
                  </div>
                </div>
              ) : (
                <div className="store-form-body">
                  <div className="store-fields">
                    <label className="wide">Item ID<input readOnly value={draft.id} /></label>
                    <label>Status<select value={draft.status} onChange={e => update({ status: e.target.value as 'Active' | 'Inactive' })}><option>Active</option><option>Inactive</option></select></label>
                    <label>Visibility<select value={draft.show ? 'Show in Store' : 'Hidden'} onChange={e => update({ show: e.target.value === 'Show in Store' })}><option>Show in Store</option><option>Hidden</option></select></label>
                  </div>
                </div>
              )}
              <div className="store-editor-footer">
                <button className="store-outline" onClick={() => setDraft(null)}>Cancel</button>
                <button className="store-add" onClick={() => void save()} disabled={saving || uploading}>
                  <Check /> {saving ? 'Saving…' : 'Save to Firestore'}
                </button>
              </div>
            </>
          ) : (
            <div className="store-empty-editor">
              <Gift />
              <b>Select an item or add a new one</b>
              <p>Create and manage live gifts, frames, entry effects, profile tags and bundles in Firestore.</p>
              <button className="store-add" onClick={blank}><Plus /> Add New Item</button>
            </div>
          )}
        </aside>
      </div>

      {modal && (
        <div className="store-modal">
          <div>
            <button onClick={() => setModal(false)}>✕</button>
            <h2>Add Store Category</h2>
            <input value={newCat} onChange={e => setNewCat(e.target.value)} placeholder="Category name" />
            <button onClick={() => void addCategory()} disabled={saving}>
              {saving ? 'Saving…' : 'Create Category'}
            </button>
          </div>
        </div>
      )}

      {toast && <div className="store-toast"><CheckCircle2 /> {toast}</div>}
    </div>
  );
}
