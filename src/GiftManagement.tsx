import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './adminApi';
import {
  Gift, Plus, Search, Edit3, Copy, Trash2, Check, Pause, Play, RefreshCw,
  Image, Film, Upload, X, ChevronLeft, ChevronRight, Grid2X2, Volume2, VolumeX,
  RotateCcw, CheckCircle2, AlertTriangle, Loader2, Sparkles, Eye,
} from 'lucide-react';

type GiftRecord = {
  id: string;
  name: string;
  category: string;
  coins: number;
  reward: number;
  level: number;
  special: string;
  status: string;
  order: number;
  show: boolean;
  format: string;
  duration: number;
  description: string;
  assetName: string;
  assetUrl: string;
  assetPath?: string;
  animationMode?: string;
  icon?: string;
  animationType: string;
  sourceCollection?: string;
  thumbnailUrl?: string;
  animationUrl?: string;
  iconUrl?: string;
  imageUrl?: string;
  iconPath?: string;
  animationPath?: string;
  opacity?: number;
  enableSound?: boolean;
  soundVolume?: number;
  blendMode?: string;
  position?: string;
  scale?: number;
  loop?: boolean;
};

type CategoryRecord = { id?: string; name: string; order?: number };

type UploadState = {
  status: 'idle' | 'uploading' | 'done' | 'error';
  progress: number;
  fileName: string;
  message: string;
};

const idleUpload = (): UploadState => ({ status: 'idle', progress: 0, fileName: '', message: '' });

const defaultCategories = ['Popular', 'Love', 'Luxury', 'Festival', 'Special', 'Event', 'Lucky', 'PK Battle', 'Others'];
const normalizeCategories = (raw: unknown): CategoryRecord[] => {
  if (!Array.isArray(raw) || !raw.length) return defaultCategories.map((name, order) => ({ name, order }));
  return raw
    .map((item, idx) =>
      typeof item === 'string'
        ? { name: item, order: idx }
        : { id: (item as CategoryRecord).id, name: String((item as CategoryRecord).name || ''), order: Number((item as CategoryRecord).order ?? idx) },
    )
    .filter(c => Boolean(c.name));
};

const createGiftId = () =>
  'GFT-' +
  (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : String(Date.now()) + '-' + Math.random().toString(36).slice(2, 10));

const blankGift = (order: number): GiftRecord => ({
  id: createGiftId(),
  name: '',
  category: 'Popular',
  coins: 100,
  reward: 0,
  level: 0,
  special: 'Normal',
  status: 'Active',
  order,
  show: true,
  format: 'WEBM',
  duration: 5,
  description: '',
  assetName: '',
  assetUrl: '',
  iconUrl: '',
  animationUrl: '',
  icon: '🎁',
  animationMode: 'Semi-Transparent',
  animationType: 'sparkle',
  sourceCollection: 'gifts',
  opacity: 90,
  enableSound: true,
  soundVolume: 85,
  blendMode: 'screen',
  position: 'fullscreen',
  scale: 1,
  loop: false,
});

const icons: Record<string, string> = {
  Popular: '🔥',
  Love: '💗',
  Luxury: '💎',
  Festival: '🎆',
  Special: '⭐',
  Event: '🗓️',
  Lucky: '🍀',
  'PK Battle': '⚔️',
  Others: '🎁',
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

const isVideoFormat = (fmt?: string, url?: string) => {
  const f = String(fmt || '').toUpperCase();
  const u = String(url || '').toLowerCase();
  return ['MP4', 'WEBM'].includes(f) || u.includes('.webm') || u.includes('.mp4');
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
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [workingId, setWorkingId] = useState('');

  // Instant upload-first states
  const [iconUpload, setIconUpload] = useState<UploadState>(idleUpload);
  const [animUpload, setAnimUpload] = useState<UploadState>(idleUpload);
  const [localIconPreview, setLocalIconPreview] = useState('');
  const [localAnimPreview, setLocalAnimPreview] = useState('');

  // Live App Preview Theater states
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const resetEditorTransient = () => {
    setIconUpload(idleUpload());
    setAnimUpload(idleUpload());
    setLocalIconPreview('');
    setLocalAnimPreview('');
    setFormError('');
    setFormSuccess('');
    setPreviewPlaying(false);
  };

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 4200);
  };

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
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (section === 'Add New Gift') {
      setDraft(blankGift(items.length + 1));
      resetEditorTransient();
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

  // Keep live video audio/volume/loop synchronized with sliders
  useEffect(() => {
    const vid = previewVideoRef.current;
    if (!vid || !draft) return;
    const soundOn = draft.enableSound !== false;
    const vol = Math.max(0, Math.min(1, Number(draft.soundVolume ?? 85) / 100));
    vid.muted = !soundOn;
    vid.volume = vol;
    vid.loop = draft.loop === true;
  }, [draft?.enableSound, draft?.soundVolume, draft?.loop]);

  const filtered = useMemo(
    () =>
      items
        .filter(
          g =>
            (g.name + ' ' + g.id + ' ' + g.category).toLowerCase().includes(query.toLowerCase()) &&
            (cat === 'All' || g.category === cat) &&
            (tab === 'All Gifts' ||
              (tab === 'Active' && g.status === 'Active') ||
              (tab === 'Inactive' && g.status !== 'Active') ||
              (tab === 'Special' && g.special === 'Special') ||
              (tab === 'Level Locked' && g.level > 0) ||
              (tab === 'Event' && g.special === 'Event')),
        )
        .sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
    [items, query, cat, tab],
  );

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const counts = {
    all: items.length,
    active: items.filter(x => x.status === 'Active').length,
    inactive: items.filter(x => x.status !== 'Active').length,
    special: items.filter(x => x.special === 'Special').length,
    locked: items.filter(x => x.level > 0).length,
    event: items.filter(x => x.special === 'Event').length,
  };

  const startAdd = () => {
    setDraft(blankGift(items.length + 1));
    resetEditorTransient();
    setPane('Gift Details');
  };

  const startEdit = (gift: GiftRecord) => {
    setDraft({
      opacity: 90,
      enableSound: true,
      soundVolume: 85,
      blendMode: 'screen',
      position: 'fullscreen',
      scale: 1,
      loop: false,
      ...gift,
    });
    resetEditorTransient();
    setIconUpload(
      gift.iconUrl
        ? { status: 'done', progress: 100, fileName: 'Current Icon', message: 'Icon ready' }
        : idleUpload(),
    );
    setAnimUpload(
      gift.animationUrl
        ? { status: 'done', progress: 100, fileName: gift.assetName || 'Current Animation', message: 'Animation ready' }
        : idleUpload(),
    );
    setPane('Gift Details');
  };

  const updateDraft = (patch: Partial<GiftRecord>) => {
    setFormError('');
    setDraft(current => (current ? { ...current, ...patch } : current));
  };

  const readBase64 = (file: File) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = () => reject(new Error('Could not read selected media file.'));
      reader.readAsDataURL(file);
    });

  // Upload immediately when a file is selected so progress & completion appear BEFORE saving!
  const handleMediaSelect = async (file: File | undefined, explicitKind: 'icon' | 'animation') => {
    if (!file || !draft) return;
    setFormError('');
    setFormSuccess('');
    const lower = file.name.toLowerCase();
    const isSvga = lower.endsWith('.svga');
    const isImg = file.type.startsWith('image/') || /\.(png|webp|jpg|jpeg|gif)$/i.test(lower);
    const isVid = file.type.startsWith('video/') || /\.(mp4|webm)$/i.test(lower);

    if (explicitKind === 'icon' && !isImg) {
      setFormError('Icon must be a PNG, WebP, JPG or GIF image.');
      return;
    }
    if (explicitKind === 'animation' && !isVid && !isSvga && !lower.endsWith('.gif')) {
      setFormError('Animation must be a WEBM, MP4, SVGA or GIF file.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setFormError('Media file must be 15 MB or smaller.');
      return;
    }

    const blobUrl = URL.createObjectURL(file);
    const targetGiftId = draft.id;

    if (explicitKind === 'icon') {
      setLocalIconPreview(blobUrl);
      setIconUpload({ status: 'uploading', progress: 8, fileName: file.name, message: 'Uploading icon…' });
      try {
        const base64 = await readBase64(file);
        const contentType = file.type || 'image/png';
        const res = await api.uploadMedia(
          { giftId: targetGiftId, filename: file.name, contentType, kind: 'icon', base64 },
          pct => setIconUpload(prev => ({ ...prev, status: 'uploading', progress: pct, message: `Uploading icon… ${pct}%` })),
        );
        if (!res.data?.ok || !res.data?.media?.url) {
          throw new Error(res.data?.message || res.data?.error || 'Icon upload failed.');
        }
        const uploadedUrl = String(res.data.media.url);
        const uploadedPath = String(res.data.media.path || '');
        setDraft(curr =>
          curr && curr.id === targetGiftId
            ? {
                ...curr,
                iconUrl: uploadedUrl,
                thumbnailUrl: uploadedUrl,
                imageUrl: uploadedUrl,
                iconPath: uploadedPath,
                assetName: curr.assetName || file.name,
              }
            : curr,
        );
        setIconUpload({
          status: 'done',
          progress: 100,
          fileName: file.name,
          message: res.data.media.storage === 'inline-fallback' ? 'Icon optimized & ready' : 'Icon uploaded',
        });
        notify(`Icon "${file.name}" uploaded successfully.`);
      } catch (err) {
        const msg = errorText(err);
        setIconUpload({ status: 'error', progress: 0, fileName: file.name, message: msg });
        setFormError('Icon upload error: ' + msg);
      }
      return;
    }

    // Animation upload (WEBM / MP4 / SVGA / GIF)
    const detectedFormat = isSvga
      ? 'SVGA'
      : lower.endsWith('.gif')
        ? 'GIF'
        : lower.endsWith('.webm')
          ? 'WEBM'
          : 'MP4';

    setLocalAnimPreview(blobUrl);
    updateDraft({ format: detectedFormat, assetName: file.name });
    setAnimUpload({ status: 'uploading', progress: 8, fileName: file.name, message: `Uploading ${detectedFormat}…` });

    // Auto-detect video duration from local blob right away
    if (isVid) {
      const probe = document.createElement('video');
      probe.preload = 'metadata';
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          const secs = Math.max(1, Math.min(60, Math.round(probe.duration)));
          setDraft(curr => (curr && curr.id === targetGiftId ? { ...curr, duration: secs } : curr));
        }
      };
      probe.src = blobUrl;
    }

    try {
      const base64 = await readBase64(file);
      const contentType = file.type || (lower.endsWith('.webm') ? 'video/webm' : lower.endsWith('.mp4') ? 'video/mp4' : 'application/octet-stream');
      const res = await api.uploadMedia(
        { giftId: targetGiftId, filename: file.name, contentType, kind: 'animation', base64 },
        pct => setAnimUpload(prev => ({ ...prev, status: 'uploading', progress: pct, message: `Uploading ${detectedFormat}… ${pct}%` })),
      );
      if (!res.data?.ok || !res.data?.media?.url) {
        throw new Error(res.data?.message || res.data?.error || 'Animation upload failed.');
      }
      const uploadedUrl = String(res.data.media.url);
      const uploadedPath = String(res.data.media.path || '');
      setDraft(curr =>
        curr && curr.id === targetGiftId
          ? {
              ...curr,
              animationUrl: uploadedUrl,
              assetUrl: uploadedUrl,
              animationPath: uploadedPath,
              assetPath: uploadedPath,
              assetName: file.name,
              format: detectedFormat,
            }
          : curr,
      );
      setAnimUpload({
        status: 'done',
        progress: 100,
        fileName: file.name,
        message: `${detectedFormat} uploaded & ready`,
      });
      notify(`Animation "${file.name}" uploaded — test it in the Live Preview below!`);
    } catch (err) {
      const msg = errorText(err);
      setAnimUpload({ status: 'error', progress: 0, fileName: file.name, message: msg });
      setFormError('Animation upload failed: ' + msg);
    }
  };

  const togglePlayPreview = async () => {
    const vid = previewVideoRef.current;
    if (!vid || !draft) return;
    const soundOn = draft.enableSound !== false;
    vid.muted = !soundOn;
    vid.volume = Math.max(0, Math.min(1, Number(draft.soundVolume ?? 85) / 100));
    vid.loop = draft.loop === true;

    if (!vid.paused && !vid.ended) {
      vid.pause();
      setPreviewPlaying(false);
      return;
    }
    try {
      if (vid.ended || vid.currentTime >= (vid.duration || 0) - 0.1) {
        vid.currentTime = 0;
      }
      await vid.play();
      setPreviewPlaying(true);
    } catch {
      // Autoplay with sound blocked by browser gesture policy -> fallback muted once
      vid.muted = true;
      await vid.play().catch(() => {});
      setPreviewPlaying(true);
    }
  };

  const replayPreview = async () => {
    const vid = previewVideoRef.current;
    if (!vid || !draft) return;
    vid.currentTime = 0;
    vid.muted = draft.enableSound === false;
    vid.volume = Math.max(0, Math.min(1, Number(draft.soundVolume ?? 85) / 100));
    try {
      await vid.play();
      setPreviewPlaying(true);
    } catch {
      setPreviewPlaying(false);
    }
  };

  const isUploadingAny = iconUpload.status === 'uploading' || animUpload.status === 'uploading';

  const saveGift = async () => {
    setFormError('');
    setFormSuccess('');
    if (!draft) return;
    if (isUploadingAny) {
      setFormError('Please wait until the media upload finishes (100%) before saving.');
      return;
    }
    if (!draft.name.trim()) {
      setFormError('Please enter a Gift Name.');
      return;
    }
    const cleanCoins = Math.floor(Number(draft.coins));
    if (!Number.isFinite(cleanCoins) || cleanCoins < 0) {
      setFormError('Please enter a valid Coins Value (0 or more).');
      return;
    }

    setSaving(true);
    try {
      const exists = items.some(item => item.id === draft.id);
      const endpointBase = draft.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/';

      const iconUrl = cleanRemoteUrl(draft.iconUrl || draft.imageUrl || draft.thumbnailUrl);
      const animationUrl = cleanRemoteUrl(draft.animationUrl);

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
        iconPath: String(draft.iconPath || ''),
        animationUrl,
        assetUrl: animationUrl || cleanRemoteUrl(draft.assetUrl) || iconUrl,
        animationPath: String(draft.animationPath || draft.assetPath || ''),
        assetPath: String(draft.assetPath || draft.animationPath || draft.iconPath || ''),
        assetName: String(draft.assetName || ''),
        animationMode: draft.animationMode || 'Semi-Transparent',
        animationType: draft.animationType || 'sparkle',
        opacity: Math.max(10, Math.min(100, Math.round(Number(draft.opacity ?? 90)))),
        enableSound: draft.enableSound !== false,
        soundVolume: Math.max(0, Math.min(100, Math.round(Number(draft.soundVolume ?? 85)))),
        blendMode: draft.blendMode || 'screen',
        position: draft.position || 'fullscreen',
        scale: Math.max(0.5, Math.min(1.5, Number(draft.scale ?? 1) || 1)),
        loop: draft.loop === true,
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

      const msg = exists
        ? `"${payload.name}" updated & synced live to Alpha Mate app.`
        : `"${payload.name}" published & synced live to Alpha Mate app!`;
      setFormSuccess(msg);
      notify(msg);
      await load();
      setDraft(null);
      resetEditorTransient();
    } catch (error) {
      const msg = errorText(error);
      setFormError('Save failed: ' + msg);
      notify('Save failed: ' + msg);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (gift: GiftRecord) => {
    setWorkingId(gift.id);
    try {
      const response = await api.put(
        (gift.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/') + encodeURIComponent(gift.id),
        { status: gift.status === 'Active' ? 'Inactive' : 'Active' },
      );
      if (!response.data?.ok) throw new Error(response.data?.error || 'Status update failed.');
      await load();
      notify(gift.status === 'Active' ? 'Gift paused.' : 'Gift activated.');
    } catch (error) {
      notify(errorText(error));
    } finally {
      setWorkingId('');
    }
  };

  const deleteGift = async (gift: GiftRecord) => {
    setWorkingId(gift.id);
    try {
      const response = await api.delete(
        (gift.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/') + encodeURIComponent(gift.id),
      );
      if (!response.data?.ok) throw new Error(response.data?.error || 'Delete failed.');
      setItems(old => old.filter(item => item.id !== gift.id));
      setSelected(old => old.filter(id => id !== gift.id));
      setConfirmDeleteGift(null);
      notify('Gift deleted from Firebase.');
      if (draft?.id === gift.id) {
        setDraft(null);
        resetEditorTransient();
      }
    } catch (error) {
      notify(errorText(error));
    } finally {
      setWorkingId('');
    }
  };

  const duplicateGift = async (gift: GiftRecord) => {
    const copy = { ...gift, id: createGiftId(), name: gift.name + ' Copy', order: items.length + 1 };
    try {
      const response = await api.post('/api/admin/gifts', copy);
      if (!response.data?.ok) throw new Error(response.data?.error || 'Duplicate failed.');
      await load();
      notify('Gift duplicated.');
    } catch (error) {
      notify(errorText(error));
    }
  };

  const addCategory = async () => {
    const name = newCategory.trim();
    if (!name) {
      notify('Enter a category name.');
      return;
    }
    try {
      const response = await api.put('/api/admin/gift-categories', { name, order: categories.length });
      if (!response.data?.ok) throw new Error(response.data?.error || 'Category could not be created.');
      if (Array.isArray(response.data.categories) && response.data.categories.length) {
        setCategories(normalizeCategories(response.data.categories));
      } else if (response.data.category) {
        setCategories(old => [...old, response.data.category as CategoryRecord]);
      } else {
        setCategories(old => (old.some(c => c.name === name) ? old : [...old, { name, order: old.length }]));
      }
      setCat(name);
      setNewCategory('');
      setCategoryOpen(false);
      notify('Gift category saved.');
    } catch (error) {
      notify(errorText(error));
    }
  };

  const bulkToggle = async () => {
    if (!selected.length) return;
    setSaving(true);
    try {
      await Promise.all(
        selected.map(id => {
          const gift = items.find(item => item.id === id);
          return gift
            ? api.put(
                (gift.sourceCollection === 'advancedGifts' ? '/api/admin/advanced-gifts/' : '/api/admin/gifts/') + encodeURIComponent(id),
                { status: gift.status === 'Active' ? 'Inactive' : 'Active' },
              )
            : Promise.resolve(null);
        }),
      );
      setSelected([]);
      await load();
      notify('Selected gift statuses updated.');
    } catch (error) {
      notify('Bulk update failed: ' + errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const previewThumb = (gift: GiftRecord, isDraftPreview = false) => {
    const imageUrl =
      (isDraftPreview && localIconPreview) ||
      gift.iconUrl ||
      gift.thumbnailUrl ||
      gift.imageUrl ||
      (gift.format === 'PNG' ? gift.assetUrl : '');
    const animUrl = (isDraftPreview && localAnimPreview) || gift.animationUrl || gift.assetUrl;
    if (imageUrl) return <img src={imageUrl} alt={gift.name || 'Gift'} />;
    if (animUrl && isVideoFormat(gift.format, animUrl)) return <video src={animUrl} muted playsInline />;
    return <span style={{ fontSize: isDraftPreview ? 36 : 20 }}>{gift.icon || icons[gift.category] || '🎁'}</span>;
  };

  const activePreviewVideoUrl = draft ? localAnimPreview || cleanRemoteUrl(draft.animationUrl) || (isVideoFormat(draft.format, draft.assetUrl) ? cleanRemoteUrl(draft.assetUrl) : '') : '';
  const activePreviewImageUrl = draft ? localIconPreview || cleanRemoteUrl(draft.iconUrl || draft.imageUrl || draft.thumbnailUrl) : '';
  const draftOpacity = Math.max(10, Math.min(100, Number(draft?.opacity ?? 90)));
  const draftSoundOn = draft?.enableSound !== false;
  const draftVolume = Math.max(0, Math.min(100, Number(draft?.soundVolume ?? 85)));
  const draftBlend = draft?.blendMode || 'screen';
  const draftScale = Math.max(0.5, Math.min(1.5, Number(draft?.scale ?? 1)));

  const renderLiveAppPreviewTheater = () => {
    if (!draft) return null;
    const hasVideo = Boolean(activePreviewVideoUrl) && isVideoFormat(draft.format, activePreviewVideoUrl);
    const hasGifOrImg = !hasVideo && Boolean(localAnimPreview || activePreviewVideoUrl || activePreviewImageUrl);
    const imgSrc = localAnimPreview || activePreviewVideoUrl || activePreviewImageUrl;

    return (
      <div className="ga-theater">
        <div className="ga-theater-head">
          <div>
            <b><Eye size={13} /> Live App Overlay Preview</b>
            <small>Test how this gift looks &amp; sounds over the Alpha Mate live room UI</small>
          </div>
          <div className="ga-theater-btns">
            {hasVideo && (
              <>
                <button type="button" className="ga-mini-btn primary" onClick={() => void togglePlayPreview()}>
                  {previewPlaying ? <Pause size={12} /> : <Play size={12} />}
                  {previewPlaying ? 'Pause' : 'Play'}
                </button>
                <button type="button" className="ga-mini-btn" title="Replay from start" onClick={() => void replayPreview()}>
                  <RotateCcw size={12} />
                </button>
              </>
            )}
            <button
              type="button"
              className={`ga-mini-btn ${draftSoundOn ? 'sound-on' : ''}`}
              title="Toggle Voice / Sound"
              onClick={() => updateDraft({ enableSound: !draftSoundOn })}
            >
              {draftSoundOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
              {draftSoundOn ? `${draftVolume}%` : 'Muted'}
            </button>
          </div>
        </div>

        {/* Simulated Mobile App Live Room Stage */}
        <div className="ga-phone-stage">
          {/* App Background UI (Live Host + Chat + Seats) */}
          <div className="ga-app-bg">
            <div className="ga-app-top">
              <div className="ga-app-host">
                <span className="ga-host-dot">AM</span>
                <div>
                  <b>Alpha Live Host</b>
                  <small>ID: 882410 · 🪙 125.4K</small>
                </div>
              </div>
              <div className="ga-app-viewers">LIVE · 1,284</div>
            </div>

            <div className="ga-app-seats">
              {['Host', 'Seat 2', 'Seat 3', 'Seat 4'].map((seat, idx) => (
                <div className="ga-seat" key={seat}>
                  <span>{idx === 0 ? '👑' : '🎙️'}</span>
                  <small>{seat}</small>
                </div>
              ))}
            </div>

            <div className="ga-app-gift-banner">
              <span className="ga-banner-thumb">{previewThumb(draft, true)}</span>
              <div>
                <b>VIP Sender</b>
                <small>sent {draft.name || 'New Gift'} · 🪙 {Number(draft.coins || 0).toLocaleString()}</small>
              </div>
              <span className="ga-banner-x">×1</span>
            </div>

            <div className="ga-app-chat">
              <div><b>Sara:</b> Wow amazing effect! 🔥</div>
              <div><b>Hamza:</b> Welcome to Alpha Mate Live ✨</div>
            </div>

            <div className="ga-app-bar">
              <span>Say something…</span>
              <i>🎁</i>
              <i>💬</i>
            </div>
          </div>

          {/* Gift Animation Overlay Layer */}
          <div
            className={`ga-overlay-layer pos-${draft.position || 'fullscreen'}`}
            style={{
              opacity: draftOpacity / 100,
              mixBlendMode: (draftBlend === 'screen' || draftBlend === 'lighten' ? draftBlend : 'normal') as React.CSSProperties['mixBlendMode'],
            }}
          >
            {hasVideo ? (
              <video
                key={activePreviewVideoUrl}
                ref={previewVideoRef}
                src={activePreviewVideoUrl}
                playsInline
                muted={!draftSoundOn}
                loop={draft.loop === true}
                onPlay={() => setPreviewPlaying(true)}
                onPause={() => setPreviewPlaying(false)}
                onEnded={() => setPreviewPlaying(false)}
                style={{ transform: `scale(${draftScale})` }}
              />
            ) : hasGifOrImg ? (
              <img src={imgSrc} alt={draft.name || 'Gift Preview'} style={{ transform: `scale(${draftScale})` }} />
            ) : (
              <div className="ga-overlay-empty">
                <Sparkles size={22} />
                <span>Upload PNG icon &amp; WEBM/MP4 video above to preview live over app UI</span>
              </div>
            )}
          </div>
        </div>

        {/* Live Opacity + Sound/Voice + Blend Controls */}
        <div className="ga-controls-grid">
          <label className="ga-slider-row">
            <div>
              <span>Overlay Opacity (App UI visibility)</span>
              <b>{draftOpacity}%</b>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={1}
              value={draftOpacity}
              onChange={e => updateDraft({ opacity: Number(e.target.value) })}
            />
          </label>

          <label className="ga-slider-row">
            <div>
              <span>Voice / Sound Volume {draftSoundOn ? '' : '(Muted)'}</span>
              <b>{draftSoundOn ? `${draftVolume}%` : 'OFF'}</b>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={draftVolume}
              onChange={e => updateDraft({ soundVolume: Number(e.target.value), enableSound: Number(e.target.value) > 0 })}
            />
          </label>

          <div className="ga-control-selects">
            <label>
              Background Blend
              <select
                value={draftBlend}
                onChange={e => {
                  const nextBlend = e.target.value;
                  updateDraft({
                    blendMode: nextBlend,
                    animationMode: nextBlend === 'screen' ? 'Transparent' : nextBlend === 'lighten' ? 'Semi-Transparent' : 'Overlay',
                  });
                }}
              >
                <option value="screen">Screen (Hide Black BG)</option>
                <option value="lighten">Lighten (Soft Transparent)</option>
                <option value="normal">Normal (Direct Alpha)</option>
              </select>
            </label>
            <label>
              Overlay Position
              <select value={draft.position || 'fullscreen'} onChange={e => updateDraft({ position: e.target.value })}>
                <option value="fullscreen">Full Screen</option>
                <option value="center">Center Stage</option>
                <option value="bottom">Lower Third</option>
              </select>
            </label>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="gift-admin">
      <style>{`
        .gift-admin{padding:20px 22px;color:#f7f0ff}
        .ga-head{display:flex;align-items:center;gap:12px;margin-bottom:13px}
        .ga-icon{width:48px;height:48px;display:grid;place-items:center;border-radius:13px;background:linear-gradient(145deg,#a020ff,#5410b0)}
        .ga-head h1{margin:0 0 4px;font-size:22px}.ga-head p{margin:0;color:#b1a1c5;font-size:11px}
        .ga-head>div:nth-child(2){flex:1}
        .ga-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:10px 14px;border:1px solid #9b4ce8;border-radius:8px;background:linear-gradient(100deg,#8b20ee,#5d10bb);color:white;font-size:11px;font-weight:700;cursor:pointer}
        .ga-btn:disabled{opacity:.55;cursor:not-allowed}
        .ga-note{padding:9px 12px;border:1px solid #285b48;background:#11291f;border-radius:8px;color:#b9f1d5;font-size:10px;margin-bottom:13px}
        .ga-stats{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:9px;margin-bottom:13px}
        .ga-stat{display:flex;align-items:center;gap:9px;padding:11px;background:linear-gradient(140deg,#201331,#100a1c);border:1px solid #3d2756;border-radius:10px}
        .ga-stat i{width:34px;height:34px;display:grid;place-items:center;border-radius:50%;background:#4c1d78;font-style:normal}
        .ga-stat small,.ga-stat b{display:block}.ga-stat small{font-size:9px;color:#b5a4c9}.ga-stat b{font-size:17px;margin-top:3px}
        .ga-row{display:flex;justify-content:space-between;align-items:center;margin:12px 0 9px}
        .ga-row h2{font-size:13px;margin:0}.ga-row p{font-size:9px;color:#a998bd;margin:4px 0 0}
        .ga-cats,.ga-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:11px}
        .ga-cats button,.ga-tabs button{padding:9px 12px;border:1px solid #39264f;border-radius:8px;background:#170f26;color:#c7b5dc;font-size:10px;cursor:pointer}
        .ga-cats button{min-width:75px;display:grid;gap:3px;justify-items:center}.ga-cats strong{font-size:19px}.ga-cats small{font-size:9px}
        .ga-cats button.active,.ga-tabs button.active{background:linear-gradient(100deg,#7e1fe5,#5112a4);border-color:#9c55ec;color:white}
        .ga-filter{display:grid;grid-template-columns:minmax(180px,1fr) 145px 135px 105px;gap:8px;margin:12px 0}
        .ga-filter label{display:flex;align-items:center;gap:7px;padding:0 10px;border:1px solid #493265;border-radius:8px;background:#0e0918;color:#bfa4df}
        .ga-filter input,.ga-filter select{width:100%;min-width:0;background:transparent;border:0;outline:0;color:white;padding:10px 0;font-size:10px}
        .ga-filter select{border:1px solid #493265;border-radius:8px;padding:10px;background:#150d24}
        .ga-filter option,.ga-form option,.ga-control-selects option{background:#160d24}
        .ga-filter button{border:1px solid #553778;border-radius:8px;background:#211432;color:#d9c4f1;font-size:10px;cursor:pointer}
        .ga-layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(350px,430px);gap:14px;align-items:start}
        .ga-box{background:linear-gradient(145deg,#171026,#0f091b);border:1px solid #38234f;border-radius:12px;padding:14px;min-width:0}
        .ga-scroll{overflow:auto}
        .ga-table{width:100%;border-collapse:collapse;min-width:660px}
        .ga-table th{background:#211532;color:#c9b8de;text-align:left;padding:10px 7px;font-size:9px}
        .ga-table td{padding:9px 7px;border-bottom:1px solid #30203f;font-size:10px;white-space:nowrap}
        .ga-table tr{cursor:pointer}.ga-table tr.selected{background:#2b1941}
        .ga-table input{accent-color:#a03fff}
        .ga-thumb{width:36px;height:36px;display:grid;place-items:center;border-radius:8px;background:radial-gradient(circle,#5b286e,#170d25);font-size:22px;overflow:hidden}
        .ga-thumb img,.ga-thumb video{width:100%;height:100%;object-fit:contain}
        .ga-chip{padding:4px 7px;border-radius:15px;background:#35204c;color:#e5d3fa;font-size:9px}
        .ga-active,.ga-inactive{padding:4px 8px;border-radius:15px;font-size:9px}
        .ga-active{color:#71e9ae;background:#123c2e}.ga-inactive{color:#ff9eae;background:#451b2b}
        .ga-actions{display:flex;gap:4px}
        .ga-actions button{width:28px;height:28px;display:grid;place-items:center;border:1px solid #493061;border-radius:7px;background:#211532;color:#dfc9fa;cursor:pointer}
        .ga-actions button:last-child{color:#ff9caf}
        .ga-footer{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:11px;color:#b8a8c9;font-size:9px}
        .ga-pager{display:flex;gap:4px}
        .ga-pager button{background:#201432;border:1px solid #4b3265;color:#e4d6f5;border-radius:6px;padding:6px 9px;font-size:9px;cursor:pointer}
        .ga-pager button.active{background:#8427ed}
        .ga-editor-head{display:flex;align-items:center;justify-content:space-between}
        .ga-editor-head h2{font-size:15px;margin:0}
        .ga-editor-head button{background:none;border:0;color:#d9c7ed;cursor:pointer}
        .ga-etabs{display:flex;gap:4px;margin:12px 0}
        .ga-etabs button{flex:1;padding:8px 4px;background:#160e25;color:#b8a5ce;border:1px solid #39274f;border-radius:7px;font-size:10px;cursor:pointer}
        .ga-etabs button.active{background:#7220d3;color:white;border-color:#9b55ec}
        .ga-step-label{display:flex;align-items:center;justify-content:space-between;font-size:10px;font-weight:700;color:#d7c1f2;margin:10px 0 7px;text-transform:uppercase;letter-spacing:.04em}
        .ga-media{display:grid;grid-template-columns:100px 1fr;gap:10px;margin-bottom:10px}
        .ga-preview{height:112px;border:1px solid #47305e;border-radius:9px;background:repeating-conic-gradient(#1c1427 0% 25%,#100b19 0% 50%) 50%/16px 16px;display:grid;place-items:center;overflow:hidden;font-size:36px}
        .ga-preview img,.ga-preview video{width:100%;height:100%;object-fit:contain}
        .ga-uploads{display:grid;gap:6px;align-content:start}
        .ga-upload-card{border:1px solid #493364;border-radius:8px;background:#1b112c;padding:7px 9px;display:grid;gap:5px}
        .ga-upload-card.done{border-color:#267353;background:#102920}
        .ga-upload-card.error{border-color:#8a334a;background:#2f121d}
        .ga-upload-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
        .ga-upload-btn{display:inline-flex;align-items:center;gap:6px;color:#efe4ff;font-size:10px;font-weight:600;cursor:pointer}
        .ga-upload-btn input{display:none}
        .ga-upload-badge{font-size:9px;font-weight:700;display:inline-flex;align-items:center;gap:4px}
        .ga-upload-badge.done{color:#6ce9a8}
        .ga-upload-badge.uploading{color:#d59dff}
        .ga-upload-badge.error{color:#ff9bb0}
        .ga-pbar{height:5px;border-radius:99px;background:#2f1d47;overflow:hidden}
        .ga-pbar>span{display:block;height:100%;background:linear-gradient(90deg,#a64dff,#38d9a9);transition:width .2s ease}
        .ga-upload-meta{font-size:9px;color:#b7a5cc;overflow-wrap:anywhere}
        .ga-spin{animation:gaSpin 1s linear infinite}
        @keyframes gaSpin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
        .ga-form{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:8px}
        .ga-form label{display:grid;gap:4px;color:#cdbde0;font-size:10px}
        .ga-form .wide{grid-column:1/-1}
        .ga-form input,.ga-form select,.ga-form textarea{width:100%;min-width:0;border:1px solid #483160;border-radius:7px;background:#0d0817;color:white;padding:9px;font-size:11px}
        .ga-form textarea{min-height:54px}
        .ga-check{display:flex;align-items:center;gap:8px;color:#d8c9e9;font-size:10px;padding:9px 0}
        .ga-check input{accent-color:#a23fff}
        .ga-theater{margin-top:14px;border:1px solid #4e3170;border-radius:12px;background:#120b20;padding:11px;display:grid;gap:10px}
        .ga-theater-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
        .ga-theater-head b{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:#f3e8ff}
        .ga-theater-head small{display:block;font-size:9px;color:#a996c2;margin-top:2px}
        .ga-theater-btns{display:flex;gap:5px;align-items:center}
        .ga-mini-btn{display:inline-flex;align-items:center;gap:4px;padding:6px 9px;border:1px solid #523574;border-radius:7px;background:#211435;color:#e7d7fa;font-size:10px;font-weight:600;cursor:pointer}
        .ga-mini-btn.primary{background:linear-gradient(100deg,#8b20ee,#5d10bb);border-color:#a55bf0;color:#fff}
        .ga-mini-btn.sound-on{border-color:#2c8760;background:#113325;color:#7bf0b8}
        .ga-phone-stage{position:relative;width:100%;height:260px;border-radius:11px;overflow:hidden;border:1px solid #563a78;background:radial-gradient(circle at 50% 25%,#4b1c78,#1b0d30 58%,#0d0718)}
        .ga-app-bg{position:absolute;inset:0;padding:10px;display:flex;flex-direction:column;justify-content:space-between;z-index:1}
        .ga-app-top{display:flex;align-items:center;justify-content:space-between;gap:6px}
        .ga-app-host{display:flex;align-items:center;gap:6px;background:rgba(12,7,22,.62);border:1px solid rgba(255,255,255,.14);padding:4px 8px 4px 4px;border-radius:999px}
        .ga-host-dot{width:24px;height:24px;border-radius:50%;background:linear-gradient(135deg,#b03cff,#ff4d94);display:grid;place-items:center;font-size:9px;font-weight:800;color:#fff}
        .ga-app-host b{display:block;font-size:9px;line-height:1.1}.ga-app-host small{display:block;font-size:8px;color:#d0bfe4}
        .ga-app-viewers{background:rgba(225,38,108,.85);color:#fff;font-size:8px;font-weight:700;padding:4px 8px;border-radius:999px}
        .ga-app-seats{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:4px}
        .ga-seat{background:rgba(20,12,34,.55);border:1px solid rgba(255,255,255,.12);border-radius:8px;padding:7px 4px;text-align:center}
        .ga-seat span{display:block;font-size:14px}.ga-seat small{font-size:8px;color:#ccb9e3}
        .ga-app-gift-banner{align-self:flex-start;display:flex;align-items:center;gap:7px;background:linear-gradient(90deg,rgba(139,32,238,.82),rgba(255,77,148,.75));border:1px solid rgba(255,255,255,.22);border-radius:999px;padding:4px 10px 4px 5px}
        .ga-banner-thumb{width:24px;height:24px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:rgba(0,0,0,.35)}
        .ga-banner-thumb img{width:100%;height:100%;object-fit:contain}
        .ga-app-gift-banner b{display:block;font-size:9px;color:#fff}.ga-app-gift-banner small{display:block;font-size:8px;color:#ffeaf6}
        .ga-banner-x{font-size:12px;font-weight:900;color:#ffe169}
        .ga-app-chat{display:grid;gap:3px;font-size:9px;color:#efe5fc}
        .ga-app-chat>div{background:rgba(10,6,18,.55);padding:3px 7px;border-radius:6px;width:fit-content}
        .ga-app-bar{display:flex;align-items:center;gap:6px}
        .ga-app-bar span{flex:1;background:rgba(10,6,18,.65);border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:5px 10px;font-size:9px;color:#b8a6cf}
        .ga-app-bar i{width:24px;height:24px;border-radius:50%;background:rgba(139,32,238,.75);display:grid;place-items:center;font-style:normal;font-size:11px}
        .ga-overlay-layer{position:absolute;inset:0;z-index:2;pointer-events:none;display:flex;align-items:center;justify-content:center;overflow:hidden}
        .ga-overlay-layer.pos-bottom{align-items:flex-end;padding-bottom:18px}
        .ga-overlay-layer.pos-center video,.ga-overlay-layer.pos-center img{max-width:78%;max-height:78%}
        .ga-overlay-layer.pos-fullscreen video,.ga-overlay-layer.pos-fullscreen img{width:100%;height:100%;object-fit:contain}
        .ga-overlay-layer video,.ga-overlay-layer img{max-width:100%;max-height:100%;object-fit:contain;transition:transform .15s ease}
        .ga-overlay-empty{display:grid;place-items:center;gap:5px;text-align:center;padding:12px 18px;border-radius:10px;background:rgba(12,7,22,.72);border:1px dashed #7b4cb8;color:#d6c1f2;font-size:10px;max-width:85%}
        .ga-controls-grid{display:grid;gap:8px}
        .ga-slider-row{display:grid;gap:4px;font-size:10px;color:#d3c2e6}
        .ga-slider-row>div{display:flex;justify-content:space-between;align-items:center}
        .ga-slider-row b{color:#a8ffcf;font-size:10px}
        .ga-slider-row input[type="range"]{width:100%;accent-color:#9e3eff;cursor:pointer}
        .ga-control-selects{display:grid;grid-template-columns:1fr 1fr;gap:8px}
        .ga-control-selects label{display:grid;gap:4px;font-size:9px;color:#cbb9df}
        .ga-control-selects select{width:100%;border:1px solid #483160;border-radius:7px;background:#0d0817;color:white;padding:7px;font-size:10px}
        .ga-alert{margin-top:10px;padding:9px 11px;border-radius:8px;font-size:10px;display:flex;align-items:flex-start;gap:7px;line-height:1.4}
        .ga-alert.error{border:1px solid #9e3953;background:#35131f;color:#ffc4d0}
        .ga-alert.ok{border:1px solid #2b7b57;background:#102f22;color:#b8f5d6}
        .ga-foot-actions{display:flex;gap:8px;margin-top:13px}
        .ga-foot-actions button{flex:1}
        .ga-outline{border:1px solid #5a4077;border-radius:8px;background:#170f25;color:#d7c6eb;padding:10px;font-size:10px;cursor:pointer}
        .ga-modal-bg{position:fixed;inset:0;z-index:110;background:#05020bd9;display:grid;place-items:center;padding:15px}
        .ga-modal{width:min(390px,100%);padding:20px;background:#1a1029;border:1px solid #8050aa;border-radius:13px}
        .ga-modal input{width:100%;padding:10px;background:#0d0817;color:white;border:1px solid #493364;border-radius:7px;margin:10px 0}
        .ga-toast{position:fixed;right:22px;bottom:22px;z-index:100;max-width:440px;background:#211532;border:1px solid #8650b5;border-radius:9px;padding:11px 15px;font-size:11px;box-shadow:0 8px 28px rgba(0,0,0,.5)}
        .ga-muted{font-size:10px;color:#b7a5cb;padding:12px 2px}
        @media(max-width:1250px){.ga-layout{grid-template-columns:1fr}.ga-stats{grid-template-columns:repeat(3,1fr)}}
        @media(max-width:700px){.gift-admin{padding:12px 9px}.ga-head{flex-wrap:wrap}.ga-head>button{width:100%}.ga-stats{grid-template-columns:1fr 1fr}.ga-filter{grid-template-columns:1fr 1fr}.ga-filter label{grid-column:1/-1}.ga-media{grid-template-columns:86px 1fr}}
      `}</style>

      <div className="ga-head">
        <div className="ga-icon"><Gift size={24} /></div>
        <div>
          <h1>Gift Management</h1>
          <p>Upload gift PNG &amp; WEBM media, test live overlay opacity &amp; sound, and publish straight to Alpha Mate.</p>
        </div>
        <button className="ga-btn" onClick={startAdd}><Plus size={15} /> Create Gift</button>
      </div>

      <div className="ga-note">
        CONNECTED · Upload PNG icon &amp; WEBM/MP4 animation first, test opacity &amp; voice sound in the Live Preview, then save to publish instantly in the Alpha Mate app.
      </div>

      <div className="ga-stats">
        {[
          { t: 'Total Gifts', v: counts.all, i: '🎁' },
          { t: 'Active', v: counts.active, i: '✅' },
          { t: 'Inactive', v: counts.inactive, i: '⏸️' },
          { t: 'Special Gifts', v: counts.special, i: '⭐' },
          { t: 'Level Locked', v: counts.locked, i: '💎' },
          { t: 'Event Gifts', v: counts.event, i: '👑' },
        ].map(x => (
          <div className="ga-stat" key={x.t}>
            <i>{x.i}</i>
            <div><small>{x.t}</small><b>{x.v}</b></div>
          </div>
        ))}
      </div>

      <div className="ga-row">
        <div>
          <h2>Gift Categories</h2>
          <p>Categories are saved in the shared Firebase catalog.</p>
        </div>
        <button className="ga-btn" onClick={() => setCategoryOpen(true)}><Plus size={14} /> Add Category</button>
      </div>

      <div className="ga-cats">
        <button className={cat === 'All' ? 'active' : ''} onClick={() => setCat('All')}>
          <strong><Grid2X2 /></strong>
          <small>All · {items.length}</small>
        </button>
        {categoryNames.map(name => (
          <button key={name} className={cat === name ? 'active' : ''} onClick={() => setCat(name)}>
            <strong>{icons[name] || '🎁'}</strong>
            <small>{name} · {items.filter(x => x.category === name).length}</small>
          </button>
        ))}
      </div>

      <div className="ga-tabs">
        {['All Gifts', 'Active', 'Inactive', 'Special', 'Level Locked', 'Event'].map(name => (
          <button key={name} className={tab === name ? 'active' : ''} onClick={() => { setTab(name); setPage(1); }}>
            {name} ({name === 'All Gifts' ? counts.all : name === 'Active' ? counts.active : name === 'Inactive' ? counts.inactive : name === 'Special' ? counts.special : name === 'Event' ? counts.event : counts.locked})
          </button>
        ))}
      </div>

      <div className="ga-filter">
        <label>
          <Search size={15} />
          <input value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} placeholder="Search gift name or ID..." />
        </label>
        <select value={cat} onChange={e => setCat(e.target.value)}>
          <option>All</option>
          {categoryNames.map(name => <option key={name}>{name}</option>)}
        </select>
        <select value={tab} onChange={e => setTab(e.target.value)}>
          {['All Gifts', 'Active', 'Inactive', 'Special', 'Level Locked', 'Event'].map(name => <option key={name}>{name}</option>)}
        </select>
        <button onClick={() => { void load(); setQuery(''); setCat('All'); setTab('All Gifts'); setPage(1); }}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      <div className="ga-layout">
        <section className="ga-box">
          <div className="ga-scroll">
            <table className="ga-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      checked={rows.length > 0 && rows.every(x => selected.includes(x.id))}
                      onChange={e =>
                        setSelected(
                          e.target.checked
                            ? [...new Set([...selected, ...rows.map(x => x.id)])]
                            : selected.filter(id => !rows.some(x => x.id === id)),
                        )
                      }
                    />
                  </th>
                  <th>#</th>
                  <th>Preview</th>
                  <th>Gift Name</th>
                  <th>Category</th>
                  <th>Coins Value</th>
                  <th>Level Restriction</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((gift, index) => (
                  <tr key={gift.id} className={draft?.id === gift.id ? 'selected' : ''} onClick={() => startEdit(gift)}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selected.includes(gift.id)}
                        onClick={e => e.stopPropagation()}
                        onChange={e => setSelected(old => (e.target.checked ? [...old, gift.id] : old.filter(id => id !== gift.id)))}
                      />
                    </td>
                    <td>{(page - 1) * pageSize + index + 1}</td>
                    <td><span className="ga-thumb">{previewThumb(gift)}</span></td>
                    <td><b>{gift.name}</b><small>ID: {gift.id}</small></td>
                    <td><span className="ga-chip">{gift.category}</span></td>
                    <td>🪙 {Number(gift.coins).toLocaleString()}</td>
                    <td>{gift.level ? 'Lv. ' + gift.level + '+' : 'None'}</td>
                    <td><span className={gift.status === 'Active' ? 'ga-active' : 'ga-inactive'}>{gift.status}</span></td>
                    <td>
                      <div className="ga-actions">
                        <button title="Edit" onClick={e => { e.stopPropagation(); startEdit(gift); }}><Edit3 size={13} /></button>
                        <button title="Duplicate" onClick={e => { e.stopPropagation(); void duplicateGift(gift); }}><Copy size={13} /></button>
                        <button title="Pause / Activate" disabled={workingId === gift.id} onClick={e => { e.stopPropagation(); void toggleStatus(gift); }}>
                          {gift.status === 'Active' ? <Pause size={13} /> : <Play size={13} />}
                        </button>
                        <button title="Delete" disabled={workingId === gift.id} onClick={e => { e.stopPropagation(); setConfirmDeleteGift(gift); }}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading && <p className="ga-muted">Loading gifts from Firebase…</p>}
            {!loading && !rows.length && <p className="ga-muted">No gifts found in Firestore for this filter (0 records).</p>}
          </div>

          <footer className="ga-footer">
            <span>Showing {filtered.length ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, filtered.length)} of {filtered.length} gifts</span>
            <div className="ga-pager">
              <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft size={13} /></button>
              {Array.from({ length: Math.min(pages, 5) }, (_, i) => i + 1).map(n => (
                <button key={n} className={page === n ? 'active' : ''} onClick={() => setPage(n)}>{n}</button>
              ))}
              <button onClick={() => setPage(p => Math.min(pages, p + 1))} disabled={page === pages}><ChevronRight size={13} /></button>
            </div>
            <label>
              Rows{' '}
              <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }} style={{ background: '#170f25', color: 'white' }}>
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
          </footer>

          {selected.length > 0 && (
            <footer className="ga-footer">
              <span>{selected.length} selected</span>
              <button className="ga-outline" disabled={saving} onClick={() => void bulkToggle()}>Activate / Pause Selected</button>
              <button className="ga-outline" onClick={() => setSelected([])}>Clear</button>
            </footer>
          )}
        </section>

        <aside className="ga-box">
          <div className="ga-editor-head">
            <h2>{draft ? (items.some(i => i.id === draft.id) ? 'Edit Gift' : 'Create New Gift') : 'Gift Editor'}</h2>
            <button onClick={() => { setDraft(null); resetEditorTransient(); }}><X size={17} /></button>
          </div>

          {draft ? (
            <>
              <div className="ga-etabs">
                {['Gift Details', 'Media / Animation', 'Advanced'].map(name => (
                  <button key={name} className={pane === name ? 'active' : ''} onClick={() => setPane(name)}>{name}</button>
                ))}
              </div>

              {pane === 'Gift Details' && (
                <>
                  <div className="ga-step-label">
                    <span>1. Upload Media First (PNG Icon + WEBM/MP4)</span>
                  </div>
                  <div className="ga-media">
                    <div className="ga-preview">{previewThumb(draft, true)}</div>
                    <div className="ga-uploads">
                      {/* Icon Instant Upload */}
                      <div className={`ga-upload-card ${iconUpload.status}`}>
                        <div className="ga-upload-top">
                          <label className="ga-upload-btn">
                            <Image size={13} />
                            <span>{iconUpload.status === 'done' ? 'Change PNG Icon' : 'Upload PNG / WebP Icon'}</span>
                            <input
                              type="file"
                              accept="image/png,image/webp,image/jpeg,image/gif"
                              disabled={iconUpload.status === 'uploading'}
                              onChange={e => { void handleMediaSelect(e.target.files?.[0], 'icon'); e.target.value = ''; }}
                            />
                          </label>
                          {iconUpload.status === 'uploading' && (
                            <span className="ga-upload-badge uploading"><Loader2 size={11} className="ga-spin" /> {iconUpload.progress}%</span>
                          )}
                          {iconUpload.status === 'done' && (
                            <span className="ga-upload-badge done"><CheckCircle2 size={11} /> Ready</span>
                          )}
                          {iconUpload.status === 'error' && (
                            <span className="ga-upload-badge error"><AlertTriangle size={11} /> Failed</span>
                          )}
                        </div>
                        {iconUpload.status === 'uploading' && (
                          <div className="ga-pbar"><span style={{ width: `${iconUpload.progress}%` }} /></div>
                        )}
                        {(iconUpload.fileName || iconUpload.message) && (
                          <div className="ga-upload-meta">{iconUpload.message || iconUpload.fileName}</div>
                        )}
                      </div>

                      {/* Animation Instant Upload */}
                      <div className={`ga-upload-card ${animUpload.status}`}>
                        <div className="ga-upload-top">
                          <label className="ga-upload-btn">
                            <Film size={13} />
                            <span>{animUpload.status === 'done' ? 'Change WEBM / MP4 / SVGA' : 'Upload WEBM / MP4 / SVGA'}</span>
                            <input
                              type="file"
                              accept="video/webm,video/mp4,.svga,image/gif,application/octet-stream"
                              disabled={animUpload.status === 'uploading'}
                              onChange={e => { void handleMediaSelect(e.target.files?.[0], 'animation'); e.target.value = ''; }}
                            />
                          </label>
                          {animUpload.status === 'uploading' && (
                            <span className="ga-upload-badge uploading"><Loader2 size={11} className="ga-spin" /> {animUpload.progress}%</span>
                          )}
                          {animUpload.status === 'done' && (
                            <span className="ga-upload-badge done"><CheckCircle2 size={11} /> Ready</span>
                          )}
                          {animUpload.status === 'error' && (
                            <span className="ga-upload-badge error"><AlertTriangle size={11} /> Failed</span>
                          )}
                        </div>
                        {animUpload.status === 'uploading' && (
                          <div className="ga-pbar"><span style={{ width: `${animUpload.progress}%` }} /></div>
                        )}
                        {(animUpload.fileName || animUpload.message) && (
                          <div className="ga-upload-meta">{animUpload.message || animUpload.fileName}</div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="ga-step-label">
                    <span>2. Gift Details</span>
                  </div>
                  <div className="ga-form">
                    <label>
                      Gift Name *
                      <input value={draft.name} onChange={e => updateDraft({ name: e.target.value })} placeholder="e.g. Peacock" />
                    </label>
                    <label>
                      Gift Category
                      <select value={draft.category} onChange={e => updateDraft({ category: e.target.value })}>
                        {categoryNames.map(name => <option key={name}>{name}</option>)}
                      </select>
                    </label>
                    <label>
                      Coins Value *
                      <input
                        type="number"
                        min="0"
                        value={draft.coins === 0 ? '0' : String(draft.coins)}
                        onChange={e => {
                          const raw = e.target.value.replace(/^0+(?=\d)/, '');
                          updateDraft({ coins: raw === '' ? 0 : Math.max(0, Number(raw) || 0) });
                        }}
                      />
                    </label>
                    <label>
                      Reward Points
                      <input
                        type="number"
                        min="0"
                        value={draft.reward === 0 ? '0' : String(draft.reward)}
                        onChange={e => {
                          const raw = e.target.value.replace(/^0+(?=\d)/, '');
                          updateDraft({ reward: raw === '' ? 0 : Math.max(0, Number(raw) || 0) });
                        }}
                      />
                    </label>
                    <label>
                      Level Restriction
                      <select value={draft.level} onChange={e => updateDraft({ level: Number(e.target.value) })}>
                        <option value={0}>None (All Users)</option>
                        {Array.from({ length: 100 }, (_, i) => (
                          <option key={i + 1} value={i + 1}>Level {i + 1}+</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Gift Type
                      <select value={draft.special} onChange={e => updateDraft({ special: e.target.value })}>
                        <option>Normal</option>
                        <option>Special</option>
                        <option>Event</option>
                      </select>
                    </label>
                    <label>
                      Animation Effect
                      <select value={draft.animationType || 'sparkle'} onChange={e => updateDraft({ animationType: e.target.value })}>
                        {['sparkle', 'heart', 'ring', 'crown', 'car', 'yacht', 'rocket', 'dragon'].map(name => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Display Order
                      <input type="number" min="1" value={draft.order} onChange={e => updateDraft({ order: Math.max(1, Number(e.target.value) || 1) })} />
                    </label>
                    <label className="wide">
                      Description
                      <textarea value={draft.description} onChange={e => updateDraft({ description: e.target.value })} placeholder="Short gift description shown in app" />
                    </label>
                  </div>

                  <div className="ga-step-label">
                    <span>3. Preview Over App UI · Opacity &amp; Sound</span>
                  </div>
                  {renderLiveAppPreviewTheater()}
                </>
              )}

              {pane === 'Media / Animation' && (
                <>
                  {renderLiveAppPreviewTheater()}
                  <div className="ga-form" style={{ marginTop: 12 }}>
                    <label className="wide">
                      Gift Icon URL (PNG / WebP)
                      <input
                        value={draft.iconUrl || ''}
                        onChange={e => {
                          const v = e.target.value;
                          updateDraft({ iconUrl: v, thumbnailUrl: v, imageUrl: v });
                          if (v.trim()) setIconUpload({ status: 'done', progress: 100, fileName: 'Direct URL', message: 'Icon URL ready' });
                        }}
                        placeholder="https://alphamate.app/assets/gifts/gift.png"
                      />
                    </label>
                    <label className="wide">
                      Animation URL (WEBM / MP4 / SVGA / GIF)
                      <input
                        value={draft.animationUrl || ''}
                        onChange={e => {
                          const v = e.target.value;
                          updateDraft({ animationUrl: v, assetUrl: v || draft.iconUrl || '' });
                          if (v.trim()) setAnimUpload({ status: 'done', progress: 100, fileName: 'Direct URL', message: 'Animation URL ready' });
                        }}
                        placeholder="https://alphamate.app/assets/gifts/gift.webm"
                      />
                    </label>
                    <label>
                      Fallback Emoji
                      <input value={draft.icon || '🎁'} onChange={e => updateDraft({ icon: e.target.value })} placeholder="🎁" />
                    </label>
                    <label>
                      Animation Format
                      <select value={draft.format} onChange={e => updateDraft({ format: e.target.value })}>
                        {['WEBM', 'MP4', 'SVGA', 'GIF', 'PNG'].map(name => <option key={name}>{name}</option>)}
                      </select>
                    </label>
                    <label>
                      Duration (seconds)
                      <input type="number" min="1" max="60" value={draft.duration} onChange={e => updateDraft({ duration: Math.max(1, Math.min(60, Number(e.target.value) || 3)) })} />
                    </label>
                    <label>
                      Overlay Scale ({Math.round(draftScale * 100)}%)
                      <input
                        type="range"
                        min={50}
                        max={150}
                        step={5}
                        value={Math.round(draftScale * 100)}
                        onChange={e => updateDraft({ scale: Number(e.target.value) / 100 })}
                      />
                    </label>
                    <label className="wide">
                      Display Mode
                      <select value={draft.animationMode || 'Semi-Transparent'} onChange={e => updateDraft({ animationMode: e.target.value })}>
                        <option>Transparent</option>
                        <option>Semi-Transparent</option>
                        <option>Overlay</option>
                      </select>
                    </label>
                  </div>
                  <label className="ga-check">
                    <input type="checkbox" checked={draft.loop === true} onChange={e => updateDraft({ loop: e.target.checked })} />
                    Loop animation during playback
                  </label>
                </>
              )}

              {pane === 'Advanced' && (
                <>
                  <div className="ga-form">
                    <label>Gift ID<input readOnly value={draft.id} /></label>
                    <label>
                      Status
                      <select value={draft.status} onChange={e => updateDraft({ status: e.target.value })}>
                        <option>Active</option>
                        <option>Inactive</option>
                      </select>
                    </label>
                    <label className="wide">
                      Gift Gallery Visibility
                      <select
                        value={draft.show ? 'Show in Gift Gallery' : 'Hidden from Gift Gallery'}
                        onChange={e => updateDraft({ show: e.target.value === 'Show in Gift Gallery' })}
                      >
                        <option>Show in Gift Gallery</option>
                        <option>Hidden from Gift Gallery</option>
                      </select>
                    </label>
                  </div>
                  <label className="ga-check">
                    <input type="checkbox" checked={draft.show} onChange={e => updateDraft({ show: e.target.checked })} />
                    Show in Gift Gallery / allow sending (Store is separate)
                  </label>
                </>
              )}

              {formError && (
                <div className="ga-alert error">
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{formError}</span>
                </div>
              )}
              {formSuccess && (
                <div className="ga-alert ok">
                  <CheckCircle2 size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>{formSuccess}</span>
                </div>
              )}

              <div className="ga-foot-actions">
                <button className="ga-outline" onClick={() => { setDraft(null); resetEditorTransient(); }}>Cancel</button>
                <button className="ga-btn" disabled={saving || isUploadingAny} onClick={() => void saveGift()}>
                  {saving ? <Loader2 size={14} className="ga-spin" /> : isUploadingAny ? <Upload size={14} /> : <Check size={14} />}
                  {saving ? 'Saving to App…' : isUploadingAny ? 'Uploading Media…' : 'Save & Publish to App'}
                </button>
              </div>
            </>
          ) : (
            <div className="ga-muted">
              Select a gift to edit or click <b>Create Gift</b> to upload PNG + WEBM media, preview opacity &amp; sound over the app UI, and publish live to Alpha Mate.
            </div>
          )}
        </aside>
      </div>

      {categoryOpen && (
        <div className="ga-modal-bg" onClick={() => setCategoryOpen(false)}>
          <div className="ga-modal" onClick={e => e.stopPropagation()}>
            <h2>Add Gift Category</h2>
            <input value={newCategory} onChange={e => setNewCategory(e.target.value)} placeholder="Category name" />
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="ga-outline" onClick={() => setCategoryOpen(false)}>Cancel</button>
              <button className="ga-btn" onClick={() => void addCategory()}>Create Category</button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteGift && (
        <div className="ga-modal-bg" onClick={() => setConfirmDeleteGift(null)}>
          <div className="ga-modal" onClick={e => e.stopPropagation()}>
            <h2>Delete Gift?</h2>
            <p className="ga-muted" style={{ padding: '6px 0 14px' }}>
              Delete <b>{confirmDeleteGift.name}</b> ({confirmDeleteGift.id}) from Firestore? This cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="ga-outline" onClick={() => setConfirmDeleteGift(null)}>Cancel</button>
              <button className="ga-btn" disabled={workingId === confirmDeleteGift.id} onClick={() => void deleteGift(confirmDeleteGift)}>
                {workingId === confirmDeleteGift.id ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="ga-toast">{toast}</div>}
    </div>
  );
}
