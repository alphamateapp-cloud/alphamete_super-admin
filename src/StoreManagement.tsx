import { useEffect, useMemo, useState } from 'react';
import {
  collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc,
} from 'firebase/firestore';
import {
  Gift, Plus, Search, Edit3, Copy, Trash2, Check, X, CheckCircle2, RefreshCw, AlertTriangle,
} from 'lucide-react';
import { api } from './adminApi';
import { auth, db, formatFirestoreError, isPermissionError } from './adminFirebase';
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
  const [confirmDeleteId, setConfirmDeleteId] = useState('');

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

  const runWithTokenRetry = async <R,>(op: () => Promise<R>): Promise<R> => {
    try {
      return await op();
    } catch (err) {
      if (isPermissionError(err) && auth.currentUser) {
        await auth.currentUser.getIdToken(true);
        return await op();
      }
      throw err;
    }
  };

  const compressImageFileToDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read image file.'));
      reader.onload = () => {
        const img = new window.Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          const maxDim = 192;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((img.width || maxDim) * ratio));
          canvas.height = Math.max(1, Math.round((img.height || maxDim) * ratio));
          const ctx = canvas.getContext('2d');
          if (!ctx) { reject(new Error('Canvas unavailable.')); return; }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let out = canvas.toDataURL('image/webp', 0.85);
          if (!out.startsWith('data:image/webp') || out.length > 140_000) {
            out = canvas.toDataURL('image/png');
          }
          resolve(out);
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });

  const persistItem = async (item: StoreItem, actionLabel: string) => {
    setSaving(true);
    const colName = collectionForKind(item.kind);
    try {
      const existingList = itemsByKind[item.kind] || [];
      const isNew = !existingList.some(x => x.id === item.id);
      const cleanCoins = Math.max(0, Math.floor(Number(item.coins) || 0));
      const cleanOrder = Math.max(1, Math.floor(Number(item.order) || 1));
      const cleanLevel = Math.max(0, Math.floor(Number(item.level) || 0));
      const cleanReward = Math.max(0, Math.floor(Number(item.reward) || 0));
      const cleanDuration = Math.max(1, Math.min(60, Math.round(Number(item.duration) || 3)));
      const formatLower = String(item.animation || (item.animationUrl ? 'webm' : 'png')).toLowerCase();
      const isAnimated = Boolean(item.animationUrl) || ['mp4', 'webm', 'svga', 'gif'].includes(formatLower);

      const payload = item.kind === 'Gifts'
        ? {
          giftId: item.id,
          name: item.name.trim(),
          title: item.name.trim(),
          category: item.category || 'Popular',
          coinCost: cleanCoins,
          costInCoins: cleanCoins,
          coins: cleanCoins,
          price: cleanCoins,
          minLevel: cleanLevel,
          level: cleanLevel,
          emoji: item.media || '🎁',
          icon: item.media || '🎁',
          imageUrl: item.imageUrl,
          iconUrl: item.imageUrl,
          thumbnailUrl: item.imageUrl,
          animationUrl: item.animationUrl,
          assetUrl: item.animationUrl || item.imageUrl,
          originalFileUrl: item.animationUrl,
          optimizedFileUrl: item.animationUrl,
          svgaUrl: formatLower === 'svga' || item.animationUrl.toLowerCase().includes('.svga') ? item.animationUrl : '',
          format: formatLower === 'static' ? 'png' : formatLower,
          animationFormat: formatLower === 'static' ? 'png' : formatLower,
          giftKind: isAnimated ? 'animated' : 'static',
          animationType: item.animation || 'sparkle',
          animation: item.animation || 'sparkle',
          animationMode: 'overlay',
          displayMode: 'overlay',
          active: item.status === 'Active',
          isActive: item.status === 'Active',
          status: item.status,
          reward: cleanReward,
          rewardPoints: cleanReward,
          description: item.description,
          special: item.special,
          isSpecial: item.special === 'Special',
          isEvent: item.special === 'Event',
          order: cleanOrder,
          sortOrder: cleanOrder,
          priority: cleanOrder,
          duration: cleanDuration,
          durationMs: Math.max(1500, cleanDuration * 1000),
          show: item.show,
          visible: item.show,
          updatedBy: auth.currentUser?.email || 'Admin',
          updatedAt: serverTimestamp(),
          ...(isNew ? { createdBy: auth.currentUser?.email || 'Admin', createdAt: serverTimestamp() } : {}),
        }
        : {
          kind: item.kind,
          name: item.name.trim(),
          category: item.category,
          coins: cleanCoins,
          price: cleanCoins,
          level: cleanLevel,
          media: item.media,
          imageUrl: item.imageUrl,
          animationUrl: item.animationUrl,
          animation: item.animation,
          active: item.status === 'Active',
          status: item.status,
          reward: cleanReward,
          description: item.description,
          special: item.special,
          order: cleanOrder,
          duration: cleanDuration,
          show: item.show,
          updatedBy: auth.currentUser?.email || 'Admin',
          updatedAt: serverTimestamp(),
          ...(isNew ? { createdBy: auth.currentUser?.email || 'Admin', createdAt: serverTimestamp() } : {}),
        };

      await runWithTokenRetry(() => setDoc(doc(db, colName, item.id), payload, { merge: true }));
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
      notify(`${item.name} saved and synced to Alpha Mate Firestore.`);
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
      await runWithTokenRetry(() => deleteDoc(doc(db, colName, x.id)));
      logAudit({
        action: 'Delete Store Item',
        category: 'Store & Gifts',
        target: x.name,
        targetId: x.id,
        description: `Deleted item from Firestore ${colName}.`,
      });
      setItemsByKind(prev => ({ ...prev, [x.kind]: prev[x.kind].filter(r => r.id !== x.id) }));
      if (draft?.id === x.id) setDraft(null);
      setConfirmDeleteId('');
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
    const isAnim = /\.(mp4|webm|svga|gif)$/i.test(file.name);
    const detectedAnim = /\.mp4$/i.test(file.name) ? 'MP4' : /\.webm$/i.test(file.name) ? 'WEBM' : /\.svga$/i.test(file.name) ? 'SVGA' : /\.gif$/i.test(file.name) ? 'GIF' : draft.animation;
    try {
      const qs = new URLSearchParams({
        giftId: draft.id,
        kind: isAnim ? 'animation' : 'icon',
        filename: file.name,
      }).toString();
      const res = await api.post(`/api/admin/gifts/media?${qs}`, file);
      const url = String(res.data?.url || '').trim();
      if (!res.data?.ok || !url) {
        throw new Error(res.data?.error || 'Upload did not return a media URL.');
      }
      setDraft(d => d ? ({
        ...d,
        imageUrl: isAnim ? d.imageUrl : url,
        animationUrl: isAnim ? url : d.animationUrl,
        animation: detectedAnim,
      }) : d);
      notify(`${isAnim ? 'Animation' : 'Image'} uploaded & hosted successfully.`);
    } catch (err) {
      if (!isAnim && file.type.startsWith('image/')) {
        try {
          const dataUrl = await compressImageFileToDataUrl(file);
          setDraft(d => d ? ({ ...d, imageUrl: dataUrl }) : d);
          notify('Icon optimized and ready to save to Firestore.');
          return;
        } catch {
          // Fall through to message below
        }
      }
      notify(err instanceof Error ? err.message : 'Failed to upload media. You can paste a direct HTTPS URL in Media / Animation.');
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
      await runWithTokenRetry(() =>
        setDoc(doc(db, 'gift_catalog_meta', 'store_categories'), {
          ...nextCats,
          updatedAt: serverTimestamp(),
        }, { merge: true }),
      );
      if (kind === 'Gifts') {
        await runWithTokenRetry(() =>
          setDoc(doc(db, 'gift_catalog_meta', 'categories'), {
            categories: nextList,
            updatedAt: serverTimestamp(),
          }, { merge: true }),
        ).catch(() => {});
      }
      setCustomCats(nextCats);
      setCat(trimmed);
      setNewCat('');
      setModal(false);
      notify(`Category "${trimmed}" saved to Firestore.`);
    } catch (err) {
      notify(formatFirestoreError(err, 'gift_catalog_meta/store_categories'));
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
                        {confirmDeleteId === x.id ? (
                          <>
                            <button
                              title="Confirm delete"
                              disabled={saving}
                              style={{ background: '#9f1239', color: '#fff', padding: '0 8px', width: 'auto', fontSize: 10 }}
                              onClick={e => { e.stopPropagation(); void removeItem(x); }}
                            >
                              Delete
                            </button>
                            <button
                              title="Cancel delete"
                              style={{ padding: '0 6px', width: 'auto', fontSize: 10 }}
                              onClick={e => { e.stopPropagation(); setConfirmDeleteId(''); }}
                            >
                              ✕
                            </button>
                          </>
                        ) : (
                          <button title="Delete" onClick={e => { e.stopPropagation(); setConfirmDeleteId(x.id); }}><Trash2 /></button>
                        )}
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
