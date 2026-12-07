import { useEffect, useMemo, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import {
  Crown, Coins, Users, Sparkles, Save, Pencil, ShieldCheck, Upload, Trash2, Film, RefreshCw, AlertTriangle,
} from 'lucide-react';
import { api } from './adminApi';
import { auth, db, formatFirestoreError } from './adminFirebase';
import { logAudit } from './auditTrail';

type VIP = {
  tier: number;
  name: string;
  level: number;
  coins: number;
  mode: string;
  days: number;
  target: number;
  downgrade: boolean;
  active: boolean;
};

type Level = {
  level: number;
  name: string;
  category: string;
  description: string;
  coins: number;
  badge: string;
  active: boolean;
};

type Frame = {
  id: string;
  name: string;
  vip: number;
  format: string;
  url: string;
  active: boolean;
};

const fmt = (n: number) => n.toLocaleString('en-US');

const vipNames = [
  'Bronze Knight', 'Silver Guardian', 'Royal Gold Champion', 'Platinum Luminary',
  'Sapphire Diamond', 'Amethyst Dragon', 'Crown Nebula', 'Imperial Phoenix',
  'Solar Monarch', 'Sovereign Galaxy', 'Celestial Overlord', 'Alpha Emperor Crown',
];

const defaultVips: VIP[] = vipNames.map((name, i) => ({
  tier: i + 1,
  name,
  level: (i + 1) * 8,
  coins: [380000, 1400000, 6000000, 24700000, 101900000, 420900000, 693000000, 841000000, 1019000000, 1236000000, 1498000000, 1816000000][i],
  mode: i < 2 ? 'Permanent' : 'Temporary',
  days: i < 2 ? 0 : 30,
  target: [0, 0, 500000, 1500000, 5000000, 15000000, 25000000, 35000000, 50000000, 70000000, 90000000, 120000000][i],
  downgrade: i >= 2,
  active: true,
}));

const levelCats = ['Starter', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Elite', 'Legend', 'Mythic', 'Celestial'];

const defaultLevels: Level[] = Array.from({ length: 200 }, (_, i) => {
  const level = i + 1;
  const category = levelCats[Math.min(10, Math.floor((level - 1) / 20))];
  return {
    level,
    name: `${category} ${level}`,
    category,
    description: `Reach Level ${level} by earning the required cumulative coins and participating in the Alpha Mate community.`,
    coins: Math.round(50000 * Math.pow(1.085, level - 1)),
    badge: '',
    active: true,
  };
});

const mapVipSection = (section?: string) =>
  section === 'Level 0–100'
    ? 'Level Management'
    : section === 'Badge Configuration'
      ? 'VIP Animation Frames'
      : 'VIP Management';

export default function VipLevelManagement({ section = 'VIP & Level Management' }: { section?: string }) {
  const [tab, setTab] = useState(() => mapVipSection(section));
  const [vips, setVips] = useState<VIP[]>(defaultVips);
  const [vip, setVip] = useState<VIP>(defaultVips[0]);
  const [levels, setLevels] = useState<Level[]>(defaultLevels);
  const [selected, setSelected] = useState<Level>(defaultLevels[0]);
  const [search, setSearch] = useState('');

  useEffect(() => {
    setTab(mapVipSection(section));
  }, [section]);
  const [category, setCategory] = useState('All Categories');
  const [frameName, setFrameName] = useState('');
  const [frameVip, setFrameVip] = useState('1');
  const [frameFormat, setFrameFormat] = useState('GIF');
  const [frameUrl, setFrameUrl] = useState('');
  const [frames, setFrames] = useState<Frame[]>([]);
  const [liveVipUserCount, setLiveVipUserCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [confirmDeleteFrameId, setConfirmDeleteFrameId] = useState('');

  const notify = (s: string) => {
    setToast(s);
    window.setTimeout(() => setToast(''), 2800);
  };

  const loadAll = async () => {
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
      const [vipSnap, levelSnap, frameSnap, usersSnap] = await Promise.all([
        safeRead(getDocs(query(collection(db, 'vip_tiers'), limit(50))), 'vip_tiers'),
        safeRead(getDocs(query(collection(db, 'level_configs'), limit(250))), 'level_configs'),
        safeRead(getDocs(query(collection(db, 'vip_frames'), limit(200))), 'vip_frames'),
        safeRead(getDocs(query(collection(db, 'users'), limit(500))), 'users'),
      ]);

      const vipMap = new Map<number, VIP>(defaultVips.map(v => [v.tier, { ...v }]));
      (vipSnap?.docs || []).forEach((docSnap: any) => {
        const d = docSnap.data() as Record<string, unknown>;
        const tier = Number(d.tier || docSnap.id.replace(/\D+/g, ''));
        if (tier >= 1 && tier <= 12) {
          const base = vipMap.get(tier)!;
          vipMap.set(tier, {
            tier,
            name: String(d.name || base.name),
            level: Number(d.level ?? base.level),
            coins: Number(d.coins ?? base.coins),
            mode: String(d.mode || base.mode),
            days: Number(d.days ?? base.days),
            target: Number(d.target ?? base.target),
            downgrade: d.downgrade !== undefined ? Boolean(d.downgrade) : base.downgrade,
            active: d.active !== false,
          });
        }
      });
      const mergedVips = Array.from(vipMap.values()).sort((a, b) => a.tier - b.tier);
      setVips(mergedVips);
      setVip(prev => mergedVips.find(x => x.tier === prev.tier) || mergedVips[0]);

      const levelMap = new Map<number, Level>(defaultLevels.map(l => [l.level, { ...l }]));
      (levelSnap?.docs || []).forEach((docSnap: any) => {
        const d = docSnap.data() as Record<string, unknown>;
        const lvl = Number(d.level || docSnap.id.replace(/\D+/g, ''));
        if (lvl >= 1 && lvl <= 200) {
          const base = levelMap.get(lvl)!;
          levelMap.set(lvl, {
            level: lvl,
            name: String(d.name || base.name),
            category: String(d.category || base.category),
            description: String(d.description || base.description),
            coins: Number(d.coins ?? base.coins),
            badge: String(d.badge || d.badgeUrl || ''),
            active: d.active !== false,
          });
        }
      });
      const mergedLevels = Array.from(levelMap.values()).sort((a, b) => a.level - b.level);
      setLevels(mergedLevels);
      setSelected(prev => mergedLevels.find(x => x.level === prev.level) || mergedLevels[0]);

      const frameRows: Frame[] = (frameSnap?.docs || []).map((docSnap: any) => {
        const d = docSnap.data() as Record<string, unknown>;
        return {
          id: docSnap.id,
          name: String(d.name || 'VIP Frame'),
          vip: Number(d.vip || 1),
          format: String(d.format || 'GIF'),
          url: String(d.url || ''),
          active: d.active !== false,
        };
      });
      setFrames(frameRows);

      let vipCount = 0;
      (usersSnap?.docs || []).forEach((docSnap: any) => {
        const d = docSnap.data() as Record<string, unknown>;
        if (Number(d.vip ?? d.vipLevel ?? 0) > 0) vipCount += 1;
      });
      setLiveVipUserCount(vipCount);
    } catch (err) {
      setError(formatFirestoreError(err, 'vip_tiers'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const filtered = useMemo(
    () =>
      levels.filter(
        x =>
          (category === 'All Categories' || x.category === category) &&
          (!search || String(x.level).includes(search) || x.name.toLowerCase().includes(search.toLowerCase())),
      ),
    [levels, category, search],
  );

  const saveVip = async () => {
    if (!vip.name.trim() || vip.coins < 0 || vip.target < 0 || (vip.mode === 'Temporary' && vip.days < 1)) {
      notify('Please check VIP name, duration and coin values.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'vip_tiers', `vip_${vip.tier}`), {
        ...vip,
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setVips(a => a.map(x => (x.tier === vip.tier ? vip : x)));
      logAudit({
        action: 'Update VIP Tier',
        category: 'VIP & Levels',
        target: `VIP ${vip.tier} (${vip.name})`,
        targetId: `vip_${vip.tier}`,
        description: `Updated VIP ${vip.tier} requirement (${fmt(vip.coins)} coins) in Firestore.`,
      });
      notify(`VIP ${vip.tier} saved to Firestore.`);
    } catch (err) {
      notify(formatFirestoreError(err, `vip_tiers/vip_${vip.tier}`));
    } finally {
      setSaving(false);
    }
  };

  const saveLevel = async () => {
    if (!selected.name.trim() || !selected.category.trim() || !selected.description.trim() || selected.coins < 0) {
      notify('Name, category and description are required; coins cannot be negative.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, 'level_configs', `level_${selected.level}`), {
        ...selected,
        badgeUrl: selected.badge,
        updatedBy: auth.currentUser?.email || 'Admin',
        updatedAt: serverTimestamp(),
      }, { merge: true });
      setLevels(a => a.map(x => (x.level === selected.level ? selected : x)));
      logAudit({
        action: 'Update Level Config',
        category: 'VIP & Levels',
        target: `Level ${selected.level} (${selected.name})`,
        targetId: `level_${selected.level}`,
        description: `Updated Level ${selected.level} in Firestore.`,
      });
      notify(`Level ${selected.level} saved to Firestore.`);
    } catch (err) {
      notify(formatFirestoreError(err, `level_configs/level_${selected.level}`));
    } finally {
      setSaving(false);
    }
  };

  const uploadToStorage = async (file: File, folder: string, cb: (url: string) => void) => {
    if (file.size > 25 * 1024 * 1024) {
      notify('Choose a file smaller than 25 MB.');
      return;
    }
    setUploading(true);
    try {
      const isAnim = /\.(mp4|webm|svga|gif|apng)$/i.test(file.name);
      const qs = new URLSearchParams({
        giftId: folder.replace(/[^a-zA-Z0-9_-]/g, '_'),
        kind: isAnim ? 'animation' : 'icon',
        filename: file.name,
      }).toString();
      const res = await api.post(`/api/admin/gifts/media?${qs}`, file);
      const url = String(res.data?.url || '').trim();
      if (!res.data?.ok || !url) throw new Error(res.data?.error || 'Upload did not return a media URL.');
      cb(url);
      notify('Media uploaded & hosted successfully.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const addFrame = async () => {
    if (!frameName.trim() || !frameUrl) {
      notify('Enter a frame name and upload its animation file.');
      return;
    }
    setSaving(true);
    try {
      const docRef = await addDoc(collection(db, 'vip_frames'), {
        name: frameName.trim(),
        vip: Number(frameVip),
        format: frameFormat,
        url: frameUrl,
        active: true,
        createdBy: auth.currentUser?.email || 'Admin',
        createdAt: serverTimestamp(),
      });
      const created: Frame = {
        id: docRef.id,
        name: frameName.trim(),
        vip: Number(frameVip),
        format: frameFormat,
        url: frameUrl,
        active: true,
      };
      setFrames(a => [created, ...a]);
      setFrameName('');
      setFrameUrl('');
      logAudit({
        action: 'Add VIP Animation Frame',
        category: 'VIP & Levels',
        target: created.name,
        targetId: docRef.id,
        description: `Added ${created.format} frame for VIP ${created.vip}.`,
      });
      notify(`Animation frame saved to Firestore for VIP ${created.vip}.`);
    } catch (err) {
      notify(formatFirestoreError(err, 'vip_frames'));
    } finally {
      setSaving(false);
    }
  };

  const toggleFrame = async (f: Frame) => {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'vip_frames', f.id), { active: !f.active, updatedAt: serverTimestamp() });
      setFrames(a => a.map(x => (x.id === f.id ? { ...x, active: !x.active } : x)));
      notify(`Frame ${f.active ? 'deactivated' : 'activated'} in Firestore.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update frame.');
    } finally {
      setSaving(false);
    }
  };

  const removeFrame = async (f: Frame) => {
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'vip_frames', f.id));
      setFrames(a => a.filter(x => x.id !== f.id));
      setConfirmDeleteFrameId('');
      logAudit({
        action: 'Delete VIP Animation Frame',
        category: 'VIP & Levels',
        target: f.name,
        targetId: f.id,
        description: `Deleted VIP ${f.vip} animation frame from Firestore.`,
      });
      notify('Frame removed from Firestore.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to remove frame.');
    } finally {
      setSaving(false);
    }
  };

  const isVideo = ['MP4', 'WEBM'].includes(frameFormat);

  return (
    <main className="vlm">
      <style>{`
        .vlm{padding:20px 22px;color:#f7f0ff}.vlm h1{font-size:22px;margin:0}.vlm h2{font-size:14px;margin:0 0 7px;display:flex;align-items:center;gap:6px}.vlm p,.vlm small{color:#b7a6ca;font-size:10px;line-height:1.5}.vlm-head,.vlm-row{display:flex;align-items:center;justify-content:space-between;gap:10px}.vlm-error{display:flex;align-items:center;gap:8px;padding:10px;background:#35131f;border:1px solid #8a334a;color:#ffc4d0;border-radius:9px;font-size:11px;margin:12px 0}.vlm-stats,.vlm-grid,.vlm-cards{display:grid;gap:9px}.vlm-stats{grid-template-columns:repeat(4,1fr);margin-top:12px}.vlm-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.vlm-cards{grid-template-columns:repeat(3,minmax(0,1fr))}.vlm-card,.vlm-panel{background:linear-gradient(145deg,#201331,#100a1c);border:1px solid #493064;border-radius:10px;padding:13px}.vlm-card b,.vlm-card strong{display:block;margin:5px 0}.vlm-tabs{display:flex;gap:7px;flex-wrap:wrap;margin:13px 0}.vlm button{cursor:pointer;color:#eee}.vlm button:disabled{opacity:.55;cursor:not-allowed}.vlm-tabs button,.vlm-ghost{display:inline-flex;align-items:center;gap:6px;background:#1b1129;border:1px solid #594070;border-radius:8px;padding:9px 12px;font-size:10px}.vlm-tabs .on,.vlm-primary{background:linear-gradient(100deg,#8b20ee,#5d10bb);border:1px solid #9b4ce8}.vlm-primary{display:inline-flex;align-items:center;gap:6px;padding:9px 13px;border-radius:8px;font-size:10px}.vlm-field{display:grid;gap:5px;color:#d3c4e3;font-size:10px}.vlm-field input,.vlm-field select,.vlm-field textarea{width:100%;min-width:0;padding:10px;border:1px solid #4a3263;border-radius:7px;background:#0d0817;color:#fff;font-size:11px;box-sizing:border-box}.vlm-field textarea{min-height:75px;resize:vertical}.vlm-field.full{grid-column:1/-1}.vlm-tablebox{overflow:auto;max-height:460px;margin-top:10px}.vlm table{border-collapse:collapse;width:100%;min-width:850px}.vlm th{position:sticky;top:0;background:#211532;color:#d8c5eb;text-align:left}.vlm th,.vlm td{padding:9px 8px;border-bottom:1px solid #30203f;font-size:10px;white-space:nowrap}.vlm-tag{padding:4px 8px;border-radius:20px;background:#321950;color:#d8b5ff;font-size:9px}.vlm-layout{display:grid;grid-template-columns:1.3fr 1fr;gap:10px;margin-top:10px}.vlm-preview{background:#100a1b;border:1px solid #4a3263;border-radius:9px;padding:12px;margin:9px 0}.vlm-media{height:170px;display:grid;place-items:center;border-radius:10px;background:radial-gradient(circle,#54227b,#160b25 68%);border:1px solid #8051a8;margin:10px 0;overflow:hidden}.vlm-media img,.vlm-media video{max-width:100%;max-height:165px;object-fit:contain}.vlm-badge{width:42px;height:42px;object-fit:contain}.vlm-toast{position:fixed;bottom:20px;right:20px;background:#211532;border:1px solid #8650b5;padding:12px;border-radius:9px;z-index:50}.vlm-selected{border-color:#bd78ff!important;box-shadow:0 0 0 1px #8e3bd1}@media(max-width:900px){.vlm-stats{grid-template-columns:repeat(2,1fr)}.vlm-layout{grid-template-columns:1fr}}@media(max-width:600px){.vlm{padding:12px 8px}.vlm-grid{grid-template-columns:1fr}.vlm-field.full{grid-column:auto}.vlm-cards{grid-template-columns:repeat(2,1fr)}}
      `}</style>

      <div className="vlm-head">
        <div>
          <h1>VIP & Level Management</h1>
          <p>Live Firestore VIP 1–12 · Level 1–200 · Firebase Storage animated VIP frames & badges</p>
        </div>
        <button className="vlm-ghost" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw size={14} /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error && <div className="vlm-error"><AlertTriangle size={15} /> {error}</div>}

      <div className="vlm-stats">
        <div className="vlm-card"><Crown /><small>VIP Tiers</small><b>{vips.length}</b></div>
        <div className="vlm-card"><Users /><small>Live VIP Users</small><b>{fmt(liveVipUserCount)}</b></div>
        <div className="vlm-card"><Coins /><small>Level Configs</small><b>{levels.length}</b></div>
        <div className="vlm-card"><Sparkles /><small>VIP Animations</small><b>{frames.length}</b></div>
      </div>

      <div className="vlm-tabs">
        {['VIP Management', 'Level Management', 'VIP Animation Frames', 'Assignment Rules'].map(x => (
          <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>{x}</button>
        ))}
      </div>

      {tab === 'VIP Management' && (
        <>
          <section className="vlm-panel">
            <h2>VIP Tier Configuration · 1–12</h2>
            <p>Select a tier to edit its requirements and renewal policy in Firestore (`vip_tiers`).</p>
            <div className="vlm-cards">
              {vips.map(v => (
                <button
                  key={v.tier}
                  className={'vlm-card ' + (vip.tier === v.tier ? 'vlm-selected' : '')}
                  style={{ textAlign: 'left' }}
                  onClick={() => setVip({ ...v })}
                >
                  <span className="vlm-tag">VIP {v.tier}</span>
                  <strong>{v.name}</strong>
                  <small>Unlock Lv. {v.level} · {fmt(v.coins)} coins</small>
                  <small>{v.mode} · {v.active ? 'Active' : 'Inactive'}</small>
                </button>
              ))}
            </div>
          </section>

          <div className="vlm-layout">
            <section className="vlm-panel">
              <h2>Edit VIP {vip.tier}</h2>
              <div className="vlm-grid">
                <label className="vlm-field">VIP Name<input value={vip.name} onChange={e => setVip({ ...vip, name: e.target.value })} /></label>
                <label className="vlm-field">Unlock Level<input type="number" min="1" max="200" value={vip.level} onChange={e => setVip({ ...vip, level: Number(e.target.value) })} /></label>
                <label className="vlm-field">VIP Coin Requirement<input type="number" min="0" value={vip.coins} onChange={e => setVip({ ...vip, coins: Number(e.target.value) })} /></label>
                <label className="vlm-field">Membership Type
                  <select value={vip.mode} onChange={e => setVip({ ...vip, mode: e.target.value })}>
                    <option>Permanent</option><option>Temporary</option>
                  </select>
                </label>
                {vip.mode === 'Temporary' && (
                  <label className="vlm-field">Duration (days)<input type="number" min="1" value={vip.days} onChange={e => setVip({ ...vip, days: Number(e.target.value) })} /></label>
                )}
                <label className="vlm-field">Renewal Coin-Spending Target<input type="number" min="0" value={vip.target} onChange={e => setVip({ ...vip, target: Number(e.target.value) })} /></label>
                <label className="vlm-field">Missed Target Action
                  <select value={vip.downgrade ? 'Downgrade one tier' : 'Keep current VIP'} onChange={e => setVip({ ...vip, downgrade: e.target.value.startsWith('Downgrade') })}>
                    <option>Downgrade one tier</option><option>Keep current VIP</option>
                  </select>
                </label>
              </div>
              <div className="vlm-row" style={{ marginTop: 12 }}>
                <small>Saved directly to Firestore `vip_tiers/vip_{vip.tier}`.</small>
                <button className="vlm-primary" onClick={() => void saveVip()} disabled={saving}>
                  <Save size={13} /> {saving ? 'Saving…' : 'Save VIP'}
                </button>
              </div>
            </section>

            <aside className="vlm-panel">
              <h2>Membership Summary</h2>
              <div className="vlm-preview">
                <b>{vip.name}</b>
                <p>VIP {vip.tier} · Level {vip.level} · {fmt(vip.coins)} coins</p>
                <p>{vip.mode}{vip.mode === 'Temporary' ? ` · ${vip.days} days` : ''}</p>
                <p>Renewal target: {fmt(vip.target)} coins</p>
                <p>Missed target: {vip.downgrade ? 'Downgrade one tier' : 'Keep current VIP'}</p>
              </div>
            </aside>
          </div>
        </>
      )}

      {tab === 'Level Management' && (
        <>
          <section className="vlm-panel">
            <div className="vlm-row">
              <div>
                <h2>All Levels · 1–200</h2>
                <p>Level names, coin requirements and PNG badges stored in Firestore (`level_configs`).</p>
              </div>
              <span className="vlm-tag">200 levels</span>
            </div>
            <div className="vlm-grid">
              <label className="vlm-field">Search level or name<input value={search} onChange={e => setSearch(e.target.value)} placeholder="e.g. 120 or Mythic" /></label>
              <label className="vlm-field">Category filter
                <select value={category} onChange={e => setCategory(e.target.value)}>
                  <option>All Categories</option>
                  {Array.from(new Set(levels.map(x => x.category))).map(x => <option key={x}>{x}</option>)}
                </select>
              </label>
            </div>
            <div className="vlm-tablebox">
              <table>
                <thead>
                  <tr>
                    <th>Level</th>
                    <th>Badge</th>
                    <th>Level Name</th>
                    <th>Category</th>
                    <th>Description</th>
                    <th>Required Coins</th>
                    <th>Status</th>
                    <th>Edit</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(x => (
                    <tr key={x.level}>
                      <td><b>Lv. {x.level}</b></td>
                      <td>{x.badge ? <img className="vlm-badge" src={x.badge} alt={`Level ${x.level} badge`} /> : <span className="vlm-tag">{x.level}</span>}</td>
                      <td>{x.name}</td>
                      <td>{x.category}</td>
                      <td title={x.description}>{x.description.slice(0, 65)}…</td>
                      <td>{fmt(x.coins)}</td>
                      <td>{x.active ? 'Active' : 'Inactive'}</td>
                      <td><button className="vlm-ghost" onClick={() => setSelected({ ...x })}><Pencil size={12} /> Edit details & badge</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="vlm-panel" style={{ marginTop: 10 }}>
            <div className="vlm-row">
              <h2>Edit Level {selected.level}</h2>
              <span className="vlm-tag">Selected level</span>
            </div>
            <div className="vlm-grid">
              <label className="vlm-field">Level Number<input type="number" value={selected.level} disabled /></label>
              <label className="vlm-field">Level Name<input value={selected.name} onChange={e => setSelected({ ...selected, name: e.target.value })} /></label>
              <label className="vlm-field">Level Category<input value={selected.category} onChange={e => setSelected({ ...selected, category: e.target.value })} /></label>
              <label className="vlm-field">Required Cumulative Coins<input type="number" min="0" value={selected.coins} onChange={e => setSelected({ ...selected, coins: Number(e.target.value) })} /></label>
              <label className="vlm-field full">Level Description<textarea value={selected.description} onChange={e => setSelected({ ...selected, description: e.target.value })} /></label>
              <label className="vlm-field full">
                Upload / Replace Level Badge (PNG to Firebase Storage)
                <input
                  type="file"
                  accept="image/png,image/webp,.png"
                  disabled={uploading}
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) void uploadToStorage(f, `level_badges/level_${selected.level}`, url => setSelected(s => ({ ...s, badge: url })));
                  }}
                />
              </label>
            </div>
            {selected.badge && (
              <div className="vlm-preview">
                <b>Badge Preview — Level {selected.level}</b>
                <p><img className="vlm-badge" src={selected.badge} alt="Selected level badge" /></p>
                <button className="vlm-ghost" onClick={() => setSelected({ ...selected, badge: '' })}>Remove badge</button>
              </div>
            )}
            <div className="vlm-row" style={{ marginTop: 10 }}>
              <small>{uploading ? 'Uploading badge to Firebase Storage…' : 'Badge URL and level config save directly to Firestore.'}</small>
              <button className="vlm-primary" onClick={() => void saveLevel()} disabled={saving || uploading}>
                <Save size={13} /> {saving ? 'Saving…' : 'Save Level Details'}
              </button>
            </div>
          </section>
        </>
      )}

      {tab === 'VIP Animation Frames' && (
        <div className="vlm-layout">
          <section className="vlm-panel">
            <h2><Film size={16} /> Add Animated VIP Frame</h2>
            <p>Upload an animation asset to Firebase Storage and assign it to a VIP tier in Firestore (`vip_frames`).</p>
            <div className="vlm-grid">
              <label className="vlm-field">Frame Name<input value={frameName} onChange={e => setFrameName(e.target.value)} placeholder="e.g. Royal Halo" /></label>
              <label className="vlm-field">Assign VIP Tier
                <select value={frameVip} onChange={e => setFrameVip(e.target.value)}>
                  {vipNames.map((n, i) => <option key={i} value={i + 1}>VIP {i + 1} · {n}</option>)}
                </select>
              </label>
              <label className="vlm-field">Animation Format
                <select value={frameFormat} onChange={e => setFrameFormat(e.target.value)}>
                  {['GIF', 'MP4', 'WEBM', 'APNG', 'SVGA'].map(x => <option key={x}>{x}</option>)}
                </select>
              </label>
              <label className="vlm-field">
                Upload Animation File
                <input
                  type="file"
                  accept=".gif,.mp4,.webm,.apng,.svga,image/gif,video/mp4,video/webm"
                  disabled={uploading}
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) void uploadToStorage(f, `vip_frames/vip_${frameVip}`, url => setFrameUrl(url));
                  }}
                />
              </label>
            </div>
            <div className="vlm-media">
              {frameUrl ? (
                isVideo ? (
                  <video src={frameUrl} autoPlay loop muted playsInline controls />
                ) : frameFormat === 'GIF' || frameFormat === 'APNG' ? (
                  <img src={frameUrl} alt="Animated VIP frame preview" />
                ) : (
                  <div><Film size={42} /><p>SVGA asset uploaded to Firebase Storage.</p></div>
                )
              ) : (
                <div><Crown size={42} /><p>{uploading ? 'Uploading to Firebase Storage…' : 'Upload a GIF, MP4, WEBM, APNG or SVGA animation'}</p></div>
              )}
            </div>
            <div className="vlm-row">
              <small>Uploaded directly to Firebase Storage and linked in Firestore.</small>
              <button className="vlm-primary" onClick={() => void addFrame()} disabled={saving || uploading || !frameUrl}>
                <Upload size={13} /> {saving ? 'Saving…' : 'Add & Assign Frame'}
              </button>
            </div>
          </section>

          <section className="vlm-panel">
            <h2>Assigned VIP Animation Frames</h2>
            {frames.length === 0 ? (
              <p>No custom VIP animation frames in Firestore yet. Upload one on the left.</p>
            ) : (
              frames.map(f => (
                <div className="vlm-preview" key={f.id}>
                  <div className="vlm-row">
                    <div>
                      <b>{f.name}</b>
                      <p>VIP {f.vip} · {f.format} · {f.active ? 'Active' : 'Inactive'}</p>
                    </div>
                    <button className="vlm-ghost" onClick={() => void toggleFrame(f)} disabled={saving}>
                      {f.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </div>
                  <div className="vlm-media">
                    {f.format === 'MP4' || f.format === 'WEBM' ? (
                      <video src={f.url} autoPlay loop muted playsInline />
                    ) : f.format === 'GIF' || f.format === 'APNG' ? (
                      <img src={f.url} alt={f.name} />
                    ) : (
                      <p>SVGA asset saved in Storage · <a href={f.url} target="_blank" rel="noreferrer" style={{ color: '#c89bff' }}>View file</a></p>
                    )}
                  </div>
                  {confirmDeleteFrameId === f.id ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="vlm-ghost" style={{ background: '#7f1d1d', borderColor: '#dc2626' }} onClick={() => void removeFrame(f)} disabled={saving}>
                        <Trash2 size={12} /> Confirm Delete
                      </button>
                      <button className="vlm-ghost" onClick={() => setConfirmDeleteFrameId('')} disabled={saving}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button className="vlm-ghost" onClick={() => setConfirmDeleteFrameId(f.id)} disabled={saving}>
                      <Trash2 size={12} /> Remove
                    </button>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      )}

      {tab === 'Assignment Rules' && (
        <section className="vlm-panel">
          <h2><ShieldCheck size={15} /> VIP Assignment & Renewal Rules</h2>
          <div className="vlm-grid">
            <div className="vlm-preview"><b>Permanent VIP</b><p>No date expiry unless changed by an authorized admin.</p></div>
            <div className="vlm-preview"><b>Temporary VIP</b><p>Expires after configured duration. Renewal may extend or downgrade.</p></div>
            <div className="vlm-preview"><b>Missed Target</b><p>Downgrade one tier after review period when enabled.</p></div>
            <div className="vlm-preview"><b>Audit Trail</b><p>Every VIP and level change is recorded in Firestore `admin_audit_logs`.</p></div>
          </div>
        </section>
      )}

      {toast && <div className="vlm-toast">{toast}</div>}
    </main>
  );
}
