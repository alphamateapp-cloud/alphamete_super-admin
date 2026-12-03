import { useEffect, useMemo, useState } from 'react';
import { api } from './adminApi';
import { Gift, Plus, Search, Edit3, Copy, Trash2, Check, Pause, Play, RefreshCw, Image, Film, Upload, X, ChevronLeft, ChevronRight, Grid2X2 } from 'lucide-react';

type GiftRecord = {
  id: string; name: string; category: string; coins: number; reward: number; level: number;
  special: string; status: string; order: number; show: boolean; format: string; duration: number;
  description: string; assetName: string; assetUrl: string; assetPath?: string; animationMode?: string; icon?: string; animationType: string; sourceCollection?: string; thumbnailUrl?: string; animationUrl?: string; iconUrl?: string; imageUrl?: string; iconPath?: string;
};
type CategoryRecord = { id?: string; name: string; order?: number };
const defaultCategories = ['Popular', 'Love', 'Luxury', 'Festival', 'Special', 'Event', 'Lucky', 'PK Battle', 'Others'];
const normalizeCategories = (raw: unknown): CategoryRecord[] => {
  if (!Array.isArray(raw) || !raw.length) return defaultCategories.map((name, order) => ({ name, order }));
  return raw
    .map((item, idx) => typeof item === 'string' ? { name: item, order: idx } : { id: (item as CategoryRecord).id, name: String((item as CategoryRecord).name || ''), order: Number((item as CategoryRecord).order ?? idx) })
    .filter(c => Boolean(c.name));
};
const createGiftId = () => 'GFT-' + (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
  ? crypto.randomUUID()
  : String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10));
const blankGift = (order: number): GiftRecord => ({
  id: createGiftId(), name: '', category: 'Popular', coins: 10, reward: 0,
  level: 0, special: 'Normal', status: 'Active', order, show: true, format: 'PNG',
  duration: 3, description: '', assetName: '', assetUrl: '', iconUrl: '', animationUrl: '',
  icon: '🎁', animationMode: 'Overlay', animationType: 'sparkle', sourceCollection: 'gifts',
});
const icons: Record<string, string> = {
  Popular: '🔥', Love: '💗', Luxury: '💎', Festival: '🎆', Special: '⭐',
  Event: '🗓️', Lucky: '🍀', 'PK Battle': '⚔️', Others: '🎁'
};
const errorText = (error: unknown) => {
  const errObj = error as { response?: { data?: { message?: string; error?: string } }; message?: string };
  if (errObj?.response?.data?.message) return String(errObj.response.data.message);
  if (errObj?.response?.data?.error) return String(errObj.response.data.error);
  return error instanceof Error ? error.message : 'Request failed. Please try again.';
};
const cleanRemoteUrl = (v?: string) => {
  const s = String(v || '').trim();
  return s.startsWith('blob:') ? '' : s;
};

export default function GiftManagement({ section = 'Gift Management' }: { section?: string }) {
  const [items, setItems] = useState<GiftRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>(defaultCategories.map((name, order) => ({ name, order })));
  const [confirmDeleteGift, setConfirmDeleteGift] = useState<GiftRecord | null>(null);
  const [cat, setCat] = useState('All');
  const [tab, setTab] = useState('All Gifts');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<GiftRecord | null>(null);
  const [pane, setPane] = useState('Gift Details');
  const [toast, setToast] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workingId, setWorkingId] = useState('');
  const [pendingIconFile, setPendingIconFile] = useState<File | null>(null);
  const [pendingAnimFile, setPendingAnimFile] = useState<File | null>(null);
  const [localIconPreview, setLocalIconPreview] = useState('');
  const [localAnimPreview, setLocalAnimPreview] = useState('');

  const clearPendingMedia = () => {
    setPendingIconFile(null);
    setPendingAnimFile(null);
    setLocalIconPreview('');
    setLocalAnimPreview('');
  };

  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 4200); };
  const categoryNames = categories.map(item => item.name);
  const load = async () => {
    setLoading(true);
    try {
      const response = await api.get('/api/admin/gifts');
      if (!response.data?.ok) throw new Error(response.data?.message || response.data?.error || 'Could not load gift catalog.');
      setItems((response.data.gifts || []) as GiftRecord[]);
      if (Array.isArray(response.data.categories) && response.data.categories.length) {
        setCategories(normalizeCategories(response.data.categories));
      }
    } catch (error) {
      notify('Gift catalog load failed: ' + errorText(error));
    } finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    if (section === 'Add New Gift') {
      setDraft(blankGift(items.length + 1));
      clearPendingMedia();
      setPane('Gift Details');
      setCategoryOpen(false);
    } else if (section === 'Gift Categories') {
      setCat('All');
      setTab('All Gifts');
      setCategoryOpen(true);
    } else if (section === 'All Gifts') {
      setCat('All');
      setTab('All Gifts');
      setCategoryOpen(false);
    }
  }, [section]);

  const filtered = useMemo(() => items.filter(g =>
    (g.name + ' ' + g.id + ' ' + g.category).toLowerCase().includes(query.toLowerCase()) &&
    (cat === 'All' || g.category === cat) &&
    (tab === 'All Gifts' || (tab === 'Active' && g.status === 'Active') ||
      (tab === 'Inactive' && g.status !== 'Active') || (tab === 'Special' && g.special === 'Special') ||
      (tab === 'Level Locked' && g.level > 0) || (tab === 'Event' && g.special === 'Event'))
  ).sort((a, b) => Number(a.order || 0) - Number(b.order || 0)), [items, query, cat, tab]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const counts = {
    all: items.length, active: items.filter(x => x.status === 'Active').length,
    inactive: items.filter(x => x.status !== 'Active').length,
    special: items.filter(x => x.special === 'Special').length,
    locked: items.filter(x => x.level > 0).length,
    event: items.filter(x => x.special === 'Event').length
  };
  const startAdd = () => { setDraft(blankGift(items.length + 1)); clearPendingMedia(); setPane('Gift Details'); };
  const startEdit = (gift: GiftRecord) => { setDraft({ ...gift }); clearPendingMedia(); setPane('Gift Details'); };
  const updateDraft = (patch: Partial<GiftRecord>) => setDraft(current => current ? { ...current, ...patch } : current);

  const uploadFile = (file?: File, explicitKind?: 'icon' | 'animation') => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const isSvga = lower.endsWith('.svga');
    const isImg = file.type.startsWith('image/') || /\.(png|webp|jpg|jpeg|gif)$/i.test(lower);
    const isVid = file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(lower);
    if (!isImg && !isVid && !isSvga) {
      notify('Only PNG, WebP, JPG, GIF, MP4, WEBM or SVGA files are supported.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      notify('Media file must be 12 MB or smaller.');
      return;
    }
    const kind: 'icon' | 'animation' = explicitKind || (isImg && !lower.endsWith('.gif') ? 'icon' : 'animation');
    const blobUrl = URL.createObjectURL(file);
    if (kind === 'icon') {
      setPendingIconFile(file);
      setLocalIconPreview(blobUrl);
      updateDraft({ assetName: file.name, format: lower.endsWith('.gif') ? 'GIF' : 'PNG' });
    } else {
      setPendingAnimFile(file);
      setLocalAnimPreview(blobUrl);
      const format = isSvga ? 'SVGA' : lower.endsWith('.gif') ? 'GIF' : lower.endsWith('.webm') ? 'WEBM' : 'MP4';
      updateDraft({ assetName: file.name, format });
    }
  };

  const readBase64 = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Could not read selected media file.'));
    reader.readAsDataURL(file);
  });

  const saveGift = async () => {
    if (!draft || !draft.name.trim() || !Number.isFinite(Number(draft.coins)) || Number(draft.coins) < 0) {
      notify('Gift name and a valid coin value (0 or more) are required.');
      return;
    }
    setSaving(true);
    try {
      const exists = items.some(item => item.id === draft.id);
      const endpointBase = draft.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/';

      let iconUrl = cleanRemoteUrl(draft.iconUrl || draft.imageUrl || draft.thumbnailUrl);
      let iconPath = String(draft.iconPath || '');
      let animationUrl = cleanRemoteUrl(draft.animationUrl);
      let animationPath = String(draft.assetPath || '');
      let assetName = String(draft.assetName || '');
      let mediaWarning = '';

      if (pendingIconFile) {
        const dataBase64 = await readBase64(pendingIconFile);
        const contentType = pendingIconFile.type || 'image/png';
        const mediaResponse = await api.post('/api/admin/gifts/media', {
          giftId: draft.id,
          filename: pendingIconFile.name,
          contentType,
          kind: 'icon',
          base64: dataBase64,
        });
        if (!mediaResponse.data?.ok || !mediaResponse.data?.media?.url) {
          throw new Error(mediaResponse.data?.message || mediaResponse.data?.error || 'Gift icon upload failed.');
        }
        iconUrl = String(mediaResponse.data.media.url);
        iconPath = String(mediaResponse.data.media.path || '');
        assetName = pendingIconFile.name;
      }

      if (pendingAnimFile) {
        try {
          const dataBase64 = await readBase64(pendingAnimFile);
          const contentType = pendingAnimFile.type || 'application/octet-stream';
          const mediaResponse = await api.post('/api/admin/gifts/media', {
            giftId: draft.id,
            filename: pendingAnimFile.name,
            contentType,
            kind: 'animation',
            base64: dataBase64,
          });
          if (!mediaResponse.data?.ok || !mediaResponse.data?.media?.url) {
            throw new Error(mediaResponse.data?.message || mediaResponse.data?.error || 'Gift animation upload failed.');
          }
          animationUrl = String(mediaResponse.data.media.url);
          animationPath = String(mediaResponse.data.media.path || '');
          assetName = pendingAnimFile.name;
        } catch (animErr) {
          mediaWarning = errorText(animErr);
        }
      }

      const cleanCoins = Math.max(0, Math.floor(Number(draft.coins) || 0));
      const payload = {
        id: draft.id,
        name: draft.name.trim(),
        category: draft.category || 'Popular',
        coins: cleanCoins,
        reward: Math.max(0, Math.floor(Number(draft.reward) || 0)),
        level: Math.max(0, Math.floor(Number(draft.level) || 0)),
        special: draft.special || 'Normal',
        status: draft.status === 'Inactive' ? 'Inactive' : 'Active',
        order: Math.max(1, Math.floor(Number(draft.order) || 1)),
        show: draft.show !== false,
        format: draft.format || (animationUrl ? 'WEBM' : 'PNG'),
        duration: Math.max(1, Math.min(60, Math.round(Number(draft.duration) || 3))),
        description: String(draft.description || ''),
        icon: draft.icon || icons[draft.category] || '🎁',
        iconUrl,
        thumbnailUrl: iconUrl,
        imageUrl: iconUrl,
        iconPath,
        animationUrl,
        assetUrl: animationUrl || cleanRemoteUrl(draft.assetUrl) || iconUrl,
        animationPath,
        assetPath: animationPath || iconPath,
        assetName,
        animationMode: draft.animationMode || 'Overlay',
        animationType: draft.animationType || 'sparkle',
      };

      let response;
      if (exists) {
        response = await api.put(endpointBase + encodeURIComponent(draft.id), payload);
      } else {
        try {
          response = await api.post('/api/admin/gifts', payload);
        } catch (createError) {
          const detail = createError as { response?: { status?: number; data?: { error?: string } }; status?: number };
          const status = detail.response?.status ?? detail.status;
          const code = detail.response?.data?.error;
          if (status !== 409 || code !== 'gift_id_already_exists') throw createError;
          const retryId = createGiftId();
          payload.id = retryId;
          updateDraft({ id: retryId });
          response = await api.post('/api/admin/gifts', payload);
        }
      }

      if (!response.data?.ok) {
        throw new Error(response.data?.message || response.data?.error || 'Gift could not be saved.');
      }

      notify(
        mediaWarning
          ? `Gift details saved to Firebase, but animation upload needs a hosted URL: ${mediaWarning}`
          : exists
            ? 'Gift updated and synced to Alpha Mate app.'
            : 'New gift created and synced to Alpha Mate app.',
      );
      setDraft(null);
      clearPendingMedia();
      await load();
    } catch (error) {
      notify('Save failed: ' + errorText(error));
    } finally {
      setSaving(false);
    }
  };
  const toggleStatus = async (gift: GiftRecord) => {
    setWorkingId(gift.id);
    try {
      const response = await api.put((gift.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/') + encodeURIComponent(gift.id), { status: gift.status === 'Active' ? 'Inactive' : 'Active' });
      if (!response.data?.ok) throw new Error(response.data?.error || 'Status update failed.');
      await load(); notify(gift.status === 'Active' ? 'Gift paused.' : 'Gift activated.');
    } catch (error) { notify(errorText(error)); }
    finally { setWorkingId(''); }
  };
  const deleteGift = async (gift: GiftRecord) => {
    setWorkingId(gift.id);
    try {
      const response = await api.delete((gift.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/') + encodeURIComponent(gift.id));
      if (!response.data?.ok) throw new Error(response.data?.error || 'Delete failed.');
      setItems(old => old.filter(item => item.id !== gift.id)); setSelected(old => old.filter(id => id !== gift.id));
      setConfirmDeleteGift(null);
      notify('Gift deleted from Firebase.'); if (draft?.id === gift.id) setDraft(null);
    } catch (error) { notify(errorText(error)); }
    finally { setWorkingId(''); }
  };
  const duplicateGift = async (gift: GiftRecord) => {
    const copy = { ...gift, id: createGiftId(), name: gift.name + ' Copy', order: items.length + 1 };
    try {
      const response = await api.post('/api/admin/gifts', copy);
      if (!response.data?.ok) throw new Error(response.data?.error || 'Duplicate failed.');
      await load(); notify('Gift duplicated.');
    } catch (error) { notify(errorText(error)); }
  };
  const addCategory = async () => {
    const name = newCategory.trim(); if (!name) { notify('Enter a category name.'); return; }
    try {
      const response = await api.put('/api/admin/gift-categories', { name, order: categories.length });
      if (!response.data?.ok) throw new Error(response.data?.error || 'Category could not be created.');
      if (Array.isArray(response.data.categories) && response.data.categories.length) {
        setCategories(normalizeCategories(response.data.categories));
      } else if (response.data.category) {
        setCategories(old => [...old, response.data.category as CategoryRecord]);
      } else {
        setCategories(old => old.some(c => c.name === name) ? old : [...old, { name, order: old.length }]);
      }
      setCat(name); setNewCategory(''); setCategoryOpen(false); notify('Gift category saved.');
    } catch (error) { notify(errorText(error)); }
  };
  const bulkToggle = async () => {
    if (!selected.length) return;
    setSaving(true);
    try {
      await Promise.all(selected.map(id => {
        const gift = items.find(item => item.id === id);
        return gift ? api.put((gift.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/') + encodeURIComponent(id), { status: gift.status === 'Active' ? 'Inactive' : 'Active' }) : Promise.resolve(null);
      }));
      setSelected([]); await load(); notify('Selected gift statuses updated.');
    } catch (error) { notify('Bulk update failed: ' + errorText(error)); }
    finally { setSaving(false); }
  };
  const preview = (gift: GiftRecord, isDraftPreview = false) => {
    const imageUrl = (isDraftPreview && localIconPreview) || gift.iconUrl || gift.thumbnailUrl || gift.imageUrl || (gift.format === 'PNG' ? gift.assetUrl : '');
    const animUrl = (isDraftPreview && localAnimPreview) || gift.animationUrl || gift.assetUrl;
    if (imageUrl) return <img src={imageUrl} alt={gift.name || 'Gift'} />;
    if (animUrl && ['MP4', 'WEBM'].includes(gift.format)) return <video src={animUrl} controls muted playsInline />;
    return <span style={{ fontSize: isDraftPreview ? 38 : 20 }}>{gift.icon || icons[gift.category] || '🎁'}</span>;
  };

  return <div className="gift-admin">
    <style>{`
      .gift-admin{padding:20px 22px;color:#f7f0ff}.ga-head{display:flex;align-items:center;gap:12px;margin-bottom:13px}.ga-icon{width:48px;height:48px;display:grid;place-items:center;border-radius:13px;background:linear-gradient(145deg,#a020ff,#5410b0)}.ga-head h1{margin:0 0 4px;font-size:22px}.ga-head p{margin:0;color:#b1a1c5;font-size:11px}.ga-head>div:nth-child(2){flex:1}.ga-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 13px;border:1px solid #9b4ce8;border-radius:8px;background:linear-gradient(100deg,#8b20ee,#5d10bb);color:white;font-size:11px;font-weight:700}.ga-note{padding:9px 12px;border:1px solid #285b48;background:#11291f;border-radius:8px;color:#b9f1d5;font-size:10px;margin-bottom:13px}.ga-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:9px;margin-bottom:13px}.ga-stat{display:flex;align-items:center;gap:9px;padding:11px;background:linear-gradient(140deg,#201331,#100a1c);border:1px solid #3d2756;border-radius:10px}.ga-stat i{width:34px;height:34px;display:grid;place-items:center;border-radius:50%;background:#4c1d78;font-style:normal}.ga-stat small,.ga-stat b{display:block}.ga-stat small{font-size:9px;color:#b5a4c9}.ga-stat b{font-size:17px;margin-top:3px}.ga-row{display:flex;justify-content:space-between;align-items:center;margin:12px 0 9px}.ga-row h2{font-size:13px;margin:0}.ga-row p{font-size:9px;color:#a998bd;margin:4px 0 0}.ga-cats,.ga-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:11px}.ga-cats button,.ga-tabs button{padding:9px 12px;border:1px solid #39264f;border-radius:8px;background:#170f26;color:#c7b5dc;font-size:10px}.ga-cats button{min-width:75px;display:grid;gap:3px;justify-items:center}.ga-cats strong{font-size:19px}.ga-cats small{font-size:9px}.ga-cats button.active,.ga-tabs button.active{background:linear-gradient(100deg,#7e1fe5,#5112a4);border-color:#9c55ec;color:white}.ga-filter{display:grid;grid-template-columns:minmax(180px,1fr) 145px 135px 105px;gap:8px;margin:12px 0}.ga-filter label{display:flex;align-items:center;gap:7px;padding:0 10px;border:1px solid #493265;border-radius:8px;background:#0e0918;color:#bfa4df}.ga-filter input,.ga-filter select{width:100%;min-width:0;background:transparent;border:0;outline:0;color:white;padding:10px 0;font-size:10px}.ga-filter select{border:1px solid #493265;border-radius:8px;padding:10px;background:#150d24}.ga-filter option,.ga-form option{background:#160d24}.ga-filter button{border:1px solid #553778;border-radius:8px;background:#211432;color:#d9c4f1;font-size:10px}.ga-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(310px,370px);gap:12px;align-items:start}.ga-box{background:linear-gradient(145deg,#171026,#0f091b);border:1px solid #38234f;border-radius:12px;padding:12px;min-width:0}.ga-scroll{overflow:auto}.ga-table{width:100%;border-collapse:collapse;min-width:660px}.ga-table th{background:#211532;color:#c9b8de;text-align:left;padding:10px 7px;font-size:9px}.ga-table td{padding:9px 7px;border-bottom:1px solid #30203f;font-size:10px;white-space:nowrap}.ga-table tr.selected{background:#2b1941}.ga-table input{accent-color:#a03fff}.ga-thumb{width:36px;height:36px;display:grid;place-items:center;border-radius:8px;background:radial-gradient(circle,#5b286e,#170d25);font-size:22px;overflow:hidden}.ga-thumb img{width:100%;height:100%;object-fit:contain}.ga-chip{padding:4px 7px;border-radius:15px;background:#35204c;color:#e5d3fa;font-size:9px}.ga-active,.ga-inactive{padding:4px 8px;border-radius:15px;font-size:9px}.ga-active{color:#71e9ae;background:#123c2e}.ga-inactive{color:#ff9eae;background:#451b2b}.ga-actions{display:flex;gap:4px}.ga-actions button{width:28px;height:28px;display:grid;place-items:center;border:1px solid #493061;border-radius:7px;background:#211532;color:#dfc9fa}.ga-actions button:last-child{color:#ff9caf}.ga-footer{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:11px;color:#b8a8c9;font-size:9px}.ga-pager{display:flex;gap:4px}.ga-pager button{background:#201432;border:1px solid #4b3265;color:#e4d6f5;border-radius:6px;padding:6px 9px;font-size:9px}.ga-pager button.active{background:#8427ed}.ga-editor-head{display:flex;align-items:center;justify-content:space-between}.ga-editor-head h2{font-size:14px;margin:0}.ga-editor-head button{background:none;border:0;color:#d9c7ed}.ga-etabs{display:flex;gap:4px;margin:12px 0}.ga-etabs button{flex:1;padding:8px 4px;background:#160e25;color:#b8a5ce;border:1px solid #39274f;border-radius:7px;font-size:9px}.ga-etabs button.active{background:#7220d3;color:white}.ga-media{display:grid;grid-template-columns:112px 1fr;gap:10px;margin-bottom:13px}.ga-preview{height:118px;border:1px solid #47305e;border-radius:9px;background:repeating-conic-gradient(#1c1427 0% 25%,#100b19 0% 50%) 50%/16px 16px;display:grid;place-items:center;overflow:hidden;font-size:40px}.ga-preview img,.ga-preview video{width:100%;height:100%;object-fit:contain}.ga-no-icon{font-size:10px;color:#c5b4d8;text-align:center;padding:8px}.ga-uploads{display:grid;gap:6px;align-content:start}.ga-uploads b{font-size:10px}.ga-uploads label{display:flex;align-items:center;gap:6px;padding:8px;border:1px solid #493364;border-radius:7px;background:#211532;color:#e4d5f6;font-size:9px;cursor:pointer}.ga-uploads input{display:none}.ga-uploads small{font-size:8px;color:#a995be;overflow-wrap:anywhere}.ga-form{display:grid;grid-template-columns:1fr 1fr;gap:10px}.ga-form label{display:grid;gap:5px;color:#cdbde0;font-size:9px}.ga-form .wide{grid-column:1/-1}.ga-form input,.ga-form select,.ga-form textarea{width:100%;min-width:0;border:1px solid #483160;border-radius:7px;background:#0d0817;color:white;padding:9px;font-size:10px}.ga-form textarea{min-height:60px}.ga-check{display:flex;align-items:center;gap:8px;color:#d8c9e9;font-size:10px;padding:9px 0}.ga-check input{accent-color:#a23fff}.ga-foot-actions{display:flex;gap:8px;margin-top:13px}.ga-foot-actions button{flex:1}.ga-outline{border:1px solid #5a4077;border-radius:8px;background:#170f25;color:#d7c6eb;padding:10px;font-size:10px}.ga-modal-bg{position:fixed;inset:0;z-index:110;background:#05020bd9;display:grid;place-items:center;padding:15px}.ga-modal{width:min(390px,100%);padding:20px;background:#1a1029;border:1px solid #8050aa;border-radius:13px}.ga-modal input{width:100%;padding:10px;background:#0d0817;color:white;border:1px solid #493364;border-radius:7px;margin:10px 0}.ga-toast{position:fixed;right:22px;bottom:22px;z-index:100;max-width:440px;background:#211532;border:1px solid #8650b5;border-radius:9px;padding:11px 15px;font-size:11px}.ga-muted{font-size:10px;color:#b7a5cb;padding:14px}@media(max-width:1250px){.ga-layout{grid-template-columns:1fr}.ga-stats{grid-template-columns:repeat(3,1fr)}}@media(max-width:700px){.gift-admin{padding:12px 9px}.ga-head{flex-wrap:wrap}.ga-head>button{width:100%}.ga-stats{grid-template-columns:1fr 1fr}.ga-filter{grid-template-columns:1fr 1fr}.ga-filter label{grid-column:1/-1}.ga-media{grid-template-columns:95px 1fr}}
    `}</style>
    <div className="ga-head"><div className="ga-icon"><Gift size={24}/></div><div><h1>Gift Management</h1><p>Manage live gifts, coin values, animation media, categories and availability.</p></div><button className="ga-btn" onClick={startAdd}><Plus size={15}/> Create Gift</button></div>
    <div className="ga-note">CONNECTED · All created and edited gifts sync live with Alpha Mate Firebase Firestore (`gifts`) and appear directly in the mobile app.</div>
    <div className="ga-stats">{[{t:'Total Gifts',v:counts.all,i:'🎁'},{t:'Active',v:counts.active,i:'✅'},{t:'Inactive',v:counts.inactive,i:'⏸️'},{t:'Special Gifts',v:counts.special,i:'⭐'},{t:'Level Locked',v:counts.locked,i:'💎'},{t:'Event Gifts',v:counts.event,i:'👑'}].map(x=><div className="ga-stat" key={x.t}><i>{x.i}</i><div><small>{x.t}</small><b>{x.v}</b></div></div>)}</div>
    <div className="ga-row"><div><h2>Gift Categories</h2><p>Categories are saved in the shared Firebase catalog.</p></div><button className="ga-btn" onClick={()=>setCategoryOpen(true)}><Plus size={14}/> Add Category</button></div>
    <div className="ga-cats"><button className={cat==='All'?'active':''} onClick={()=>setCat('All')}><strong><Grid2X2/></strong><small>All · {items.length}</small></button>{categoryNames.map(name=><button key={name} className={cat===name?'active':''} onClick={()=>setCat(name)}><strong>{icons[name]||'🎁'}</strong><small>{name} · {items.filter(x=>x.category===name).length}</small></button>)}</div>
    <div className="ga-tabs">{['All Gifts','Active','Inactive','Special','Level Locked','Event'].map(name=><button key={name} className={tab===name?'active':''} onClick={()=>{setTab(name);setPage(1)}}>{name} ({name==='All Gifts'?counts.all:name==='Active'?counts.active:name==='Inactive'?counts.inactive:name==='Special'?counts.special:name==='Event'?counts.event:counts.locked})</button>)}</div>
    <div className="ga-filter"><label><Search size={15}/><input value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder="Search gift name or ID..."/></label><select value={cat} onChange={e=>setCat(e.target.value)}><option>All</option>{categoryNames.map(name=><option key={name}>{name}</option>)}</select><select value={tab} onChange={e=>setTab(e.target.value)}>{['All Gifts','Active','Inactive','Special','Level Locked','Event'].map(name=><option key={name}>{name}</option>)}</select><button onClick={()=>{void load();setQuery('');setCat('All');setTab('All Gifts');setPage(1)}}><RefreshCw size={13}/> Refresh</button></div>
    <div className="ga-layout"><section className="ga-box"><div className="ga-scroll"><table className="ga-table"><thead><tr><th><input type="checkbox" checked={rows.length>0&&rows.every(x=>selected.includes(x.id))} onChange={e=>setSelected(e.target.checked?[...new Set([...selected,...rows.map(x=>x.id)])]:selected.filter(id=>!rows.some(x=>x.id===id)))}/></th><th>#</th><th>Preview</th><th>Gift Name</th><th>Category</th><th>Coins Value</th><th>Level Restriction</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map((gift,index)=><tr key={gift.id} className={draft?.id===gift.id?'selected':''} onClick={()=>startEdit(gift)}><td><input type="checkbox" checked={selected.includes(gift.id)} onClick={e=>e.stopPropagation()} onChange={e=>setSelected(old=>e.target.checked?[...old,gift.id]:old.filter(id=>id!==gift.id))}/></td><td>{(page-1)*pageSize+index+1}</td><td><span className="ga-thumb">{preview(gift)}</span></td><td><b>{gift.name}</b><small>ID: {gift.id}</small></td><td><span className="ga-chip">{gift.category}</span></td><td>🪙 {Number(gift.coins).toLocaleString()}</td><td>{gift.level?'Lv. '+gift.level+'+':'None'}</td><td><span className={gift.status==='Active'?'ga-active':'ga-inactive'}>{gift.status}</span></td><td><div className="ga-actions"><button title="Edit" onClick={e=>{e.stopPropagation();startEdit(gift)}}><Edit3 size={13}/></button><button title="Duplicate" onClick={e=>{e.stopPropagation();void duplicateGift(gift)}}><Copy size={13}/></button><button title="Pause / Activate" disabled={workingId===gift.id} onClick={e=>{e.stopPropagation();void toggleStatus(gift)}}>{gift.status==='Active'?<Pause size={13}/>:<Play size={13}/>}</button><button title="Delete" disabled={workingId===gift.id} onClick={e=>{e.stopPropagation();setConfirmDeleteGift(gift)}}><Trash2 size={13}/></button></div></td></tr>)}</tbody></table>{loading&&<p className="ga-muted">Loading gifts from Firebase…</p>}{!loading&&!rows.length&&<p className="ga-muted">No gifts found in Firestore for this filter (0 records).</p>}</div>
    <footer className="ga-footer"><span>Showing {filtered.length?(page-1)*pageSize+1:0}–{Math.min(page*pageSize,filtered.length)} of {filtered.length} gifts</span><div className="ga-pager"><button onClick={()=>setPage(p=>Math.max(1,p-1))} disabled={page===1}><ChevronLeft size={13}/></button>{Array.from({length:Math.min(pages,5)},(_,i)=>i+1).map(n=><button key={n} className={page===n?'active':''} onClick={()=>setPage(n)}>{n}</button>)}<button onClick={()=>setPage(p=>Math.min(pages,p+1))} disabled={page===pages}><ChevronRight size={13}/></button></div><label>Rows <select value={pageSize} onChange={e=>{setPageSize(Number(e.target.value));setPage(1)}} style={{background:'#170f25',color:'white'}}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label></footer>
    {selected.length>0&&<footer className="ga-footer"><span>{selected.length} selected</span><button className="ga-outline" disabled={saving} onClick={()=>void bulkToggle()}>Activate / Pause Selected</button><button className="ga-outline" onClick={()=>setSelected([])}>Clear</button></footer>}</section>
    <aside className="ga-box"><div className="ga-editor-head"><h2>{draft?(items.some(i=>i.id===draft.id)?'Edit Gift':'Create New Gift'):'Gift Editor'}</h2><button onClick={()=>{setDraft(null);clearPendingMedia()}}><X size={17}/></button></div>
    {draft?<><div className="ga-etabs">{['Gift Details','Media / Animation','Advanced'].map(name=><button key={name} className={pane===name?'active':''} onClick={()=>setPane(name)}>{name}</button>)}</div>
    {pane==='Gift Details'&&<><div className="ga-media"><div className="ga-preview">{preview(draft, true)}</div><div className="ga-uploads"><b>Gift Icon / Animation File</b><label><Image size={13}/> Upload Icon (PNG/WebP)<input type="file" accept="image/png,image/webp,image/jpeg" onChange={e=>uploadFile(e.target.files?.[0], 'icon')}/></label><label><Film size={13}/> MP4 / WEBM Animation<input type="file" accept="video/mp4,video/webm" onChange={e=>uploadFile(e.target.files?.[0], 'animation')}/></label><label><Upload size={13}/> SVGA Animation<input type="file" accept=".svga,application/octet-stream" onChange={e=>uploadFile(e.target.files?.[0], 'animation')}/></label><label><Film size={13}/> GIF Animation<input type="file" accept="image/gif" onChange={e=>uploadFile(e.target.files?.[0], 'animation')}/></label><small>{[pendingIconFile?.name, pendingAnimFile?.name].filter(Boolean).join(' · ') || draft.assetName || 'Upload file or paste URL in Media tab'}</small></div></div>
    <div className="ga-form"><label>Gift Name *<input value={draft.name} onChange={e=>updateDraft({name:e.target.value})} placeholder="e.g. Royal Rose"/></label><label>Gift Category<select value={draft.category} onChange={e=>updateDraft({category:e.target.value})}>{categoryNames.map(name=><option key={name}>{name}</option>)}</select></label><label>Coins Value *<input type="number" min="0" value={draft.coins} onChange={e=>updateDraft({coins:Number(e.target.value)})}/></label><label>Reward Points<input type="number" min="0" value={draft.reward} onChange={e=>updateDraft({reward:Number(e.target.value)})}/></label><label>Level Restriction<select value={draft.level} onChange={e=>updateDraft({level:Number(e.target.value)})}><option value={0}>None (All Users)</option>{Array.from({length:100},(_,i)=><option key={i+1} value={i+1}>Level {i+1}+</option>)}</select></label><label>Gift Type<select value={draft.special} onChange={e=>updateDraft({special:e.target.value})}><option>Normal</option><option>Special</option><option>Event</option></select></label><label>Animation Effect<select value={draft.animationType || 'sparkle'} onChange={e=>updateDraft({animationType:e.target.value})}>{['sparkle','heart','ring','crown','car','yacht','rocket','dragon'].map(name=><option key={name}>{name}</option>)}</select></label><label>Display Order<input type="number" min="1" value={draft.order} onChange={e=>updateDraft({order:Number(e.target.value)})}/></label><label className="wide">Description<textarea value={draft.description} onChange={e=>updateDraft({description:e.target.value})} placeholder="Short gift description shown in app"/></label></div></>}
    {pane==='Media / Animation'&&<><div className="ga-preview" style={{height:160,marginBottom:12}}>{preview(draft, true)}</div><div className="ga-form"><label className="wide">Gift Icon URL (PNG / WebP)<input value={draft.iconUrl||''} onChange={e=>updateDraft({iconUrl:e.target.value, thumbnailUrl:e.target.value, imageUrl:e.target.value})} placeholder="https://alphamate.app/assets/gifts/gift.png"/></label><label className="wide">Animation URL (SVGA / WEBM / MP4 / GIF)<input value={draft.animationUrl||''} onChange={e=>updateDraft({animationUrl:e.target.value, assetUrl:e.target.value||draft.iconUrl||''})} placeholder="https://alphamate.app/assets/gifts/gift.webm"/></label><label>Fallback Emoji<input value={draft.icon||'🎁'} onChange={e=>updateDraft({icon:e.target.value})} placeholder="🎁"/></label><label>Animation Format<select value={draft.format} onChange={e=>updateDraft({format:e.target.value})}>{['PNG','SVGA','MP4','WEBM','GIF'].map(name=><option key={name}>{name}</option>)}</select></label><label>Duration (seconds)<input type="number" min="1" max="60" value={draft.duration} onChange={e=>updateDraft({duration:Number(e.target.value)})}/></label><label>Display Mode<select value={draft.animationMode||'Overlay'} onChange={e=>updateDraft({animationMode:e.target.value})}><option>Transparent</option><option>Semi-Transparent</option><option>Overlay</option></select></label></div><p className="ga-muted">You can either upload an icon file in Gift Details or paste direct https:// media URLs here. Saved gifts sync directly with the Alpha Mate app.</p></>}
    {pane==='Advanced'&&<><div className="ga-form"><label>Gift ID<input readOnly value={draft.id}/></label><label>Status<select value={draft.status} onChange={e=>updateDraft({status:e.target.value})}><option>Active</option><option>Inactive</option></select></label><label className="wide">Gift Gallery Visibility<select value={draft.show?'Show in Gift Gallery':'Hidden from Gift Gallery'} onChange={e=>updateDraft({show:e.target.value==='Show in Gift Gallery'})}><option>Show in Gift Gallery</option><option>Hidden from Gift Gallery</option></select></label></div><label className="ga-check"><input type="checkbox" checked={draft.show} onChange={e=>updateDraft({show:e.target.checked})}/> Show in Gift Gallery / allow sending (Store is separate)</label></>}
    <div className="ga-foot-actions"><button className="ga-outline" onClick={()=>{setDraft(null);clearPendingMedia()}}>Cancel</button><button className="ga-btn" disabled={saving} onClick={()=>void saveGift()}><Check size={14}/>{saving?'Saving…':'Save Changes'}</button></div></>:<div className="ga-muted">Select a gift to edit or create a new gift. All saved changes sync with Firebase.</div>}</aside></div>
    {categoryOpen&&<div className="ga-modal-bg" onClick={()=>setCategoryOpen(false)}><div className="ga-modal" onClick={e=>e.stopPropagation()}><h2>Add Gift Category</h2><input value={newCategory} onChange={e=>setNewCategory(e.target.value)} placeholder="Category name"/><div style={{display:'flex',gap:8}}><button className="ga-outline" onClick={()=>setCategoryOpen(false)}>Cancel</button><button className="ga-btn" onClick={()=>void addCategory()}>Create Category</button></div></div></div>}
    {confirmDeleteGift&&<div className="ga-modal-bg" onClick={()=>setConfirmDeleteGift(null)}><div className="ga-modal" onClick={e=>e.stopPropagation()}><h2>Delete Gift?</h2><p className="ga-muted" style={{padding:'6px 0 14px'}}>Delete <b>{confirmDeleteGift.name}</b> ({confirmDeleteGift.id}) from Firestore? This cannot be undone.</p><div style={{display:'flex',gap:8}}><button className="ga-outline" onClick={()=>setConfirmDeleteGift(null)}>Cancel</button><button className="ga-btn" disabled={workingId===confirmDeleteGift.id} onClick={()=>void deleteGift(confirmDeleteGift)}>{workingId===confirmDeleteGift.id?'Deleting…':'Confirm Delete'}</button></div></div></div>}
    {toast&&<div className="ga-toast">{toast}</div>}
  </div>;
}
