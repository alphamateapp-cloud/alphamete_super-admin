import { useEffect, useMemo, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc,
} from 'firebase/firestore';
import {
  Settings, Save, RotateCcw, ShieldCheck, Globe2, Coins, Radio,
  Bell, FileText, CreditCard, Users, LockKeyhole, AlertTriangle, CheckCircle2, RefreshCw,
  Megaphone, Image as ImageIcon, Trash2, Plus, Send,
} from 'lucide-react';
import { api } from './adminApi';
import { auth, db, formatFirestoreError } from './adminFirebase';
import { logAudit } from './auditTrail';

type Field = {
  key: string;
  label: string;
  type: 'toggle' | 'text' | 'number' | 'select' | 'textarea';
  help: string;
  options?: string[];
  min?: number;
  step?: number;
};

type Section = { id: string; title: string; description: string; icon: React.ElementType; fields: Field[] };

type AnnouncementRow = {
  id: string;
  title: string;
  message: string;
  audience: string;
  targetUid: string;
  priority: string;
  active: boolean;
  createdBy: string;
  createdAt: string;
};

type BannerRow = {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  linkUrl: string;
  placement: string;
  order: number;
  active: boolean;
  createdAt: string;
};

const sections: Section[] = [
  {
    id: 'general', title: 'General & Branding', description: 'Core app identity, availability and public-facing information.', icon: Globe2, fields: [
      { key: 'appName', label: 'Application Name', type: 'text', help: 'Public name shown across the app.' },
      { key: 'tagline', label: 'App Tagline', type: 'text', help: 'Short brand line shown on approved app surfaces.' },
      { key: 'supportEmail', label: 'Support Email', type: 'text', help: 'Customer support contact address.' },
      { key: 'defaultLanguage', label: 'Default Language', type: 'select', options: ['English', 'Urdu', 'Arabic', 'Turkish', 'Indonesian'], help: 'Default language for new users.' },
      { key: 'maintenanceMode', label: 'Maintenance Mode', type: 'toggle', help: 'When enabled, the mobile app shows a maintenance screen.' },
      { key: 'maintenanceMessage', label: 'Maintenance Message', type: 'textarea', help: 'Message displayed while maintenance mode is active.' },
      { key: 'minimumAppVersion', label: 'Minimum Supported Version', type: 'text', help: 'Older versions are prompted to update.' },
      { key: 'forceUpdate', label: 'Force App Update', type: 'toggle', help: 'Require users on unsupported versions to update.' },
    ],
  },
  {
    id: 'accounts', title: 'Registration & Accounts', description: 'Control account creation, sign-in methods and profile requirements.', icon: Users, fields: [
      { key: 'registrationEnabled', label: 'New Registration', type: 'toggle', help: 'Allow new users to create accounts.' },
      { key: 'googleLogin', label: 'Google Sign-in', type: 'toggle', help: 'Enable Google authentication provider.' },
      { key: 'appleLogin', label: 'Apple Sign-in', type: 'toggle', help: 'Enable Apple authentication provider.' },
      { key: 'phoneLogin', label: 'Phone / OTP Login', type: 'toggle', help: 'Enable phone verification where supported.' },
      { key: 'whatsappLogin', label: 'WhatsApp Login', type: 'toggle', help: 'Enable WhatsApp login integration.' },
      { key: 'emailVerification', label: 'Require Email Verification', type: 'toggle', help: 'Require verified email before selected account actions.' },
      { key: 'phoneVerification', label: 'Require Phone Verification', type: 'toggle', help: 'Require verified phone before selected account actions.' },
      { key: 'uniqueDeviceLimit', label: 'Maximum Active Devices', type: 'number', min: 1, step: 1, help: 'Maximum simultaneous devices per account.' },
      { key: 'usernameChangeDays', label: 'Username Change Cooldown (days)', type: 'number', min: 0, step: 1, help: 'Minimum wait between username changes.' },
    ],
  },
  {
    id: 'security', title: 'Security & Privacy', description: 'Account protection, abuse controls and privacy defaults.', icon: LockKeyhole, fields: [
      { key: 'twoFactorAdmins', label: 'Admin Two-Factor Authentication', type: 'toggle', help: 'Require MFA for privileged accounts.' },
      { key: 'loginAlerts', label: 'New Login Alerts', type: 'toggle', help: 'Notify users about new or unusual logins.' },
      { key: 'loginAttemptLimit', label: 'Failed Login Attempt Limit', type: 'number', min: 1, step: 1, help: 'Attempts before temporary protection is triggered.' },
      { key: 'sessionTimeout', label: 'Admin Session Timeout (minutes)', type: 'number', min: 5, step: 5, help: 'Idle timeout for admin sessions.' },
      { key: 'screenshotProtection', label: 'Sensitive Screen Protection', type: 'toggle', help: 'Request screen capture protection on supported mobile screens.' },
      { key: 'profileVisibility', label: 'Default Profile Visibility', type: 'select', options: ['Public', 'Friends Only', 'Private'], help: 'Default visibility for newly created profiles.' },
      { key: 'showOnlineStatus', label: 'Show Online Status by Default', type: 'toggle', help: 'Default online visibility for new users.' },
    ],
  },
  {
    id: 'coins', title: 'Coins, Wallet & Economy', description: 'Coin conversion, wallet limits and platform coin policy.', icon: Coins, fields: [
      { key: 'coinRate', label: 'PKR per 100,000 Coins', type: 'number', min: 0.01, step: 0.01, help: 'Reference selling rate in PKR.' },
      { key: 'minimumTopup', label: 'Minimum Top-up (PKR)', type: 'number', min: 0, step: 1, help: 'Minimum permitted purchase amount.' },
      { key: 'maximumTopup', label: 'Maximum Top-up (PKR)', type: 'number', min: 0, step: 1, help: 'Maximum permitted purchase amount per transaction.' },
      { key: 'minimumGift', label: 'Minimum Gift Value (coins)', type: 'number', min: 1, step: 1, help: 'Lowest permitted gift value.' },
      { key: 'dailyTransferLimit', label: 'Daily Coin Transfer Limit', type: 'number', min: 0, step: 1, help: 'Maximum user-to-user coin transfer per day; 0 means disabled.' },
      { key: 'walletFreeze', label: 'Emergency Wallet Freeze', type: 'toggle', help: 'Block coin purchases, transfers and redemptions.' },
      { key: 'coinTerms', label: 'Coin Ownership & Misuse Policy', type: 'textarea', help: 'Published coin policy text.' },
    ],
  },
  {
    id: 'payments', title: 'Payments & Payouts', description: 'Payment channels, verification and payout controls.', icon: CreditCard, fields: [
      { key: 'jazzcash', label: 'JazzCash Payments', type: 'toggle', help: 'Enable JazzCash payment channel.' },
      { key: 'easypaisa', label: 'Easypaisa Payments', type: 'toggle', help: 'Enable Easypaisa payment channel.' },
      { key: 'bankTransfer', label: 'Bank Transfer', type: 'toggle', help: 'Allow bank transfer as an accepted payment method.' },
      { key: 'manualPaymentReview', label: 'Manual Payment Review Required', type: 'toggle', help: 'Require Finance verification before crediting purchased coins.' },
      { key: 'payoutsEnabled', label: 'Host / Agency Payouts', type: 'toggle', help: 'Allow payouts when eligibility and balance checks pass.' },
      { key: 'minimumPayout', label: 'Minimum Payout (PKR)', type: 'number', min: 0, step: 1, help: 'Minimum payout request amount.' },
      { key: 'payoutApprovalCount', label: 'Approvals Required for Payout', type: 'number', min: 1, step: 1, help: 'Number of authorized approvals required.' },
    ],
  },
  {
    id: 'live', title: 'Live Streaming & Party', description: 'Live room behavior, seats, moderation and stream limits.', icon: Radio, fields: [
      { key: 'soloLiveEnabled', label: 'Solo Live', type: 'toggle', help: 'Allow eligible users to start solo live sessions.' },
      { key: 'partyRoomsEnabled', label: 'Party Rooms', type: 'toggle', help: 'Allow party room creation and joining.' },
      { key: 'maxPartySeats', label: 'Maximum Party Seats', type: 'number', min: 1, step: 1, help: 'Maximum seats including host, subject to room tier rules.' },
      { key: 'pkMatchesEnabled', label: 'PK / Team Matches', type: 'toggle', help: 'Enable competitive live match modes.' },
      { key: 'guestCameraDefault', label: 'Guest Camera Default', type: 'select', options: ['Off', 'On'], help: 'Default guest camera state on joining a room.' },
      { key: 'recordingEnabled', label: 'Live Recording', type: 'toggle', help: 'Allow live session recording.' },
      { key: 'liveReportThreshold', label: 'Reports to Auto-Flag Live', type: 'number', min: 1, step: 1, help: 'Report count that triggers moderation review.' },
    ],
  },
  {
    id: 'content', title: 'Content & Moderation', description: 'Reels, comments, user reports and safety controls.', icon: ShieldCheck, fields: [
      { key: 'reelsEnabled', label: 'Reels / Moments', type: 'toggle', help: 'Allow users to publish short videos and moments.' },
      { key: 'commentsEnabled', label: 'Comments', type: 'toggle', help: 'Allow comments on eligible content.' },
      { key: 'autoModeration', label: 'Automated Content Review', type: 'toggle', help: 'Enable automated content review escalation.' },
      { key: 'newUserPosting', label: 'New User Posting', type: 'toggle', help: 'Allow newly registered users to publish content.' },
      { key: 'maxVideoDuration', label: 'Maximum Video Duration (seconds)', type: 'number', min: 1, step: 1, help: 'Maximum duration for uploaded short videos.' },
      { key: 'maxUploadSize', label: 'Maximum Upload Size (MB)', type: 'number', min: 1, step: 1, help: 'Maximum accepted video upload size.' },
      { key: 'reportReviewHours', label: 'Target Report Review Time (hours)', type: 'number', min: 1, step: 1, help: 'Operational target for moderation review.' },
    ],
  },
  {
    id: 'notifications', title: 'Notifications', description: 'Push, email and in-app notification preferences.', icon: Bell, fields: [
      { key: 'pushNotifications', label: 'Push Notifications', type: 'toggle', help: 'Send app push notifications.' },
      { key: 'emailNotifications', label: 'Email Notifications', type: 'toggle', help: 'Send transactional email notifications.' },
      { key: 'inAppNotifications', label: 'In-App Notifications', type: 'toggle', help: 'Show notifications in the app inbox.' },
      { key: 'marketingNotifications', label: 'Marketing Notifications', type: 'toggle', help: 'Send marketing notifications to opted-in users.' },
      { key: 'quietHours', label: 'Quiet Hours', type: 'text', help: 'Example: 22:00–08:00.' },
    ],
  },
  {
    id: 'legal', title: 'Legal & Compliance', description: 'Published policies, age gate and user consent requirements.', icon: FileText, fields: [
      { key: 'termsUrl', label: 'Terms & Conditions URL', type: 'text', help: 'Public URL to the current terms.' },
      { key: 'privacyUrl', label: 'Privacy Policy URL', type: 'text', help: 'Public URL to the current privacy policy.' },
      { key: 'communityUrl', label: 'Community Guidelines URL', type: 'text', help: 'Public URL to content and conduct rules.' },
      { key: 'minimumAge', label: 'Minimum User Age', type: 'number', min: 13, step: 1, help: 'Minimum permitted user age.' },
      { key: 'consentVersion', label: 'Current Consent Version', type: 'text', help: 'Version identifier users accept during onboarding.' },
      { key: 'dataDeletionRequests', label: 'Allow Account Deletion Requests', type: 'toggle', help: 'Provide an accessible account and data deletion request flow.' },
    ],
  },
];

const defaults: Record<string, string | number | boolean> = {
  appName: 'Alpha Mate', tagline: 'LIVE • PARTY • SOCIAL', supportEmail: '', defaultLanguage: 'English',
  maintenanceMode: false, maintenanceMessage: 'We are improving Alpha Mate. Please try again shortly.',
  minimumAppVersion: '1.0.0', forceUpdate: false,
  registrationEnabled: true, googleLogin: true, appleLogin: true, phoneLogin: true, whatsappLogin: false,
  emailVerification: false, phoneVerification: true, uniqueDeviceLimit: 3, usernameChangeDays: 30,
  twoFactorAdmins: true, loginAlerts: true, loginAttemptLimit: 5, sessionTimeout: 30,
  screenshotProtection: false, profileVisibility: 'Public', showOnlineStatus: true,
  coinRate: 2800, minimumTopup: 100, maximumTopup: 500000, minimumGift: 1, dailyTransferLimit: 0,
  walletFreeze: false,
  coinTerms: 'All coins are the property of Alpha Mate. Coins are virtual platform credits and are not cash or user-owned property. Fraud, abuse, chargebacks or policy violations may result in account restrictions and coin adjustments in accordance with published terms and applicable law.',
  jazzcash: false, easypaisa: false, bankTransfer: true, manualPaymentReview: true,
  payoutsEnabled: false, minimumPayout: 5000, payoutApprovalCount: 2,
  soloLiveEnabled: true, partyRoomsEnabled: true, maxPartySeats: 16, pkMatchesEnabled: true,
  guestCameraDefault: 'Off', recordingEnabled: false, liveReportThreshold: 3,
  reelsEnabled: true, commentsEnabled: true, autoModeration: false, newUserPosting: true,
  maxVideoDuration: 60, maxUploadSize: 100, reportReviewHours: 24,
  pushNotifications: true, emailNotifications: false, inAppNotifications: true,
  marketingNotifications: false, quietHours: '22:00–08:00',
  termsUrl: '', privacyUrl: '', communityUrl: '', minimumAge: 18, consentVersion: '1.0',
  dataDeletionRequests: true,
};

const SETTINGS_DOC = ['app_settings', 'config'] as const;

const toIso = (v: unknown): string => {
  if (!v) return '';
  if (typeof v === 'object' && v !== null && 'toDate' in v && typeof (v as { toDate?: unknown }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().toISOString();
  }
  return String(v);
};

export default function AppSettings() {
  const [savedValues, setSavedValues] = useState<Record<string, string | number | boolean>>(defaults);
  const [values, setValues] = useState<Record<string, string | number | boolean>>(defaults);
  const [active, setActive] = useState('general');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Broadcasts & Announcements state
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annAudience, setAnnAudience] = useState('All Users');
  const [annTargetUid, setAnnTargetUid] = useState('');
  const [annPriority, setAnnPriority] = useState('Normal');
  const [confirmDelAnnId, setConfirmDelAnnId] = useState('');

  // Banners & Promotions state
  const [banners, setBanners] = useState<BannerRow[]>([]);
  const [banTitle, setBanTitle] = useState('');
  const [banSubtitle, setBanSubtitle] = useState('');
  const [banImageUrl, setBanImageUrl] = useState('');
  const [banLinkUrl, setBanLinkUrl] = useState('');
  const [banPlacement, setBanPlacement] = useState('Home');
  const [banOrder, setBanOrder] = useState('1');
  const [banUploading, setBanUploading] = useState(false);
  const [confirmDelBannerId, setConfirmDelBannerId] = useState('');

  const loadSettings = async () => {
    setLoading(true);
    setError('');
    try {
      const [snap, annSnap, banSnap] = await Promise.all([
        getDoc(doc(db, SETTINGS_DOC[0], SETTINGS_DOC[1])),
        getDocs(query(collection(db, 'announcements'), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'banners'), limit(100))).catch(() => null),
      ]);
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        const merged: Record<string, string | number | boolean> = { ...defaults };
        for (const key of Object.keys(defaults)) {
          const val = data[key];
          if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
            merged[key] = val;
          }
        }
        setSavedValues(merged);
        setValues(merged);
      } else {
        setSavedValues({ ...defaults });
        setValues({ ...defaults });
      }

      if (annSnap) {
        const rows: AnnouncementRow[] = annSnap.docs
          .map(d => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: String(r.title || 'Announcement'),
              message: String(r.message || r.body || ''),
              audience: String(r.audience || 'All Users'),
              targetUid: String(r.targetUid || ''),
              priority: String(r.priority || 'Normal'),
              active: r.active !== false,
              createdBy: String(r.createdBy || 'Admin'),
              createdAt: toIso(r.createdAt),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setAnnouncements(rows);
      }

      if (banSnap) {
        const rows: BannerRow[] = banSnap.docs
          .map(d => {
            const r = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              title: String(r.title || 'Promo Banner'),
              subtitle: String(r.subtitle || ''),
              imageUrl: String(r.imageUrl || ''),
              linkUrl: String(r.linkUrl || ''),
              placement: String(r.placement || 'Home'),
              order: Number(r.order || 1),
              active: r.active !== false,
              createdAt: toIso(r.createdAt),
            };
          })
          .sort((a, b) => a.order - b.order);
        setBanners(rows);
      }
    } catch (err) {
      setError(formatFirestoreError(err, 'app_settings/config'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, []);

  const current = sections.find(s => s.id === active) || sections[0];
  const isCustomTab = active === 'broadcasts' || active === 'banners';
  const changed = useMemo(
    () => Object.keys(defaults).filter(k => values[k] !== savedValues[k]),
    [values, savedValues],
  );
  const dirty = changed.length > 0;

  const set = (key: string, value: string | number | boolean) => {
    setValues(v => ({ ...v, [key]: value }));
  };

  const notify = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const actor = auth.currentUser?.email || 'Admin';
      await setDoc(doc(db, SETTINGS_DOC[0], SETTINGS_DOC[1]), {
        ...values,
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      logAudit({
        action: 'Update App Settings',
        category: 'System Settings',
        target: 'App Configuration',
        targetId: 'app_settings/config',
        description: `Saved ${changed.length} setting value(s). Changed keys: ${changed.join(', ')}`,
        before: JSON.stringify(Object.fromEntries(changed.map(k => [k, savedValues[k]]))),
        after: JSON.stringify(Object.fromEntries(changed.map(k => [k, values[k]]))),
      });
      setSavedValues({ ...values });
      notify('Settings saved to Alpha Mate Firestore and recorded in Audit Logs.');
    } catch (err) {
      setError(formatFirestoreError(err, 'app_settings/config'));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    setSaving(true);
    setError('');
    setConfirmReset(false);
    try {
      const actor = auth.currentUser?.email || 'Admin';
      await setDoc(doc(db, SETTINGS_DOC[0], SETTINGS_DOC[1]), {
        ...defaults,
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      logAudit({
        action: 'Reset App Settings',
        category: 'System Settings',
        target: 'App Configuration',
        targetId: 'app_settings/config',
        description: 'Reset all configuration values to platform defaults in Firestore.',
        before: JSON.stringify(savedValues),
        after: JSON.stringify(defaults),
      });
      setSavedValues({ ...defaults });
      setValues({ ...defaults });
      notify('App Settings reset to defaults in Firestore.');
    } catch (err) {
      setError(formatFirestoreError(err, 'app_settings/config'));
    } finally {
      setSaving(false);
    }
  };

  const publishAnnouncement = async () => {
    if (!annTitle.trim() || !annMessage.trim()) {
      notify('Announcement title and message are required.');
      return;
    }
    if (annAudience === 'Specific User UID' && !annTargetUid.trim()) {
      notify('Enter a target User UID.');
      return;
    }
    setSaving(true);
    try {
      const actor = auth.currentUser?.email || 'Admin';
      const payload = {
        title: annTitle.trim(),
        message: annMessage.trim(),
        body: annMessage.trim(),
        audience: annAudience,
        targetUid: annAudience === 'Specific User UID' ? annTargetUid.trim() : '',
        priority: annPriority,
        active: true,
        createdBy: actor,
        createdAt: serverTimestamp(),
      };
      const refDoc = await addDoc(collection(db, 'announcements'), payload);
      await addDoc(collection(db, 'notifications'), {
        ...payload,
        announcementId: refDoc.id,
        type: 'admin_broadcast',
        read: false,
      }).catch(() => {});
      if (annAudience === 'Specific User UID' && annTargetUid.trim()) {
        await addDoc(collection(db, 'users', annTargetUid.trim(), 'notifications'), {
          title: payload.title,
          body: payload.message,
          type: 'admin_notice',
          read: false,
          createdBy: actor,
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      logAudit({
        action: 'Publish Announcement / Broadcast',
        category: 'Notifications & Banners',
        target: payload.title,
        targetId: refDoc.id,
        description: `Sent to ${payload.audience}${payload.targetUid ? ` (${payload.targetUid})` : ''}`,
      });
      setAnnTitle('');
      setAnnMessage('');
      setAnnTargetUid('');
      notify('Broadcast published to Firestore (`announcements` & `notifications`).');
      await loadSettings();
    } catch (err) {
      setError(formatFirestoreError(err, 'announcements'));
    } finally {
      setSaving(false);
    }
  };

  const removeAnnouncement = async (row: AnnouncementRow) => {
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'announcements', row.id));
      setAnnouncements(old => old.filter(x => x.id !== row.id));
      setConfirmDelAnnId('');
      logAudit({
        action: 'Delete Announcement',
        category: 'Notifications & Banners',
        target: row.title,
        targetId: row.id,
        description: 'Removed announcement from Firestore.',
      });
      notify('Announcement deleted from Firestore.');
    } catch (err) {
      setError(formatFirestoreError(err, `announcements/${row.id}`));
    } finally {
      setSaving(false);
    }
  };

  const uploadBannerImage = async (file: File) => {
    if (file.size > 15 * 1024 * 1024) {
      notify('Banner image must be under 15 MB.');
      return;
    }
    setBanUploading(true);
    try {
      const qs = new URLSearchParams({
        giftId: `banner_${Date.now()}`,
        kind: 'icon',
        filename: file.name,
      }).toString();
      const res = await api.post(`/api/admin/gifts/media?${qs}`, file);
      if (!res.data?.ok || !res.data?.url) throw new Error(res.data?.error || 'Banner image upload failed.');
      setBanImageUrl(String(res.data.url));
      notify('Banner image uploaded & ready.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Banner image upload failed.');
    } finally {
      setBanUploading(false);
    }
  };

  const createBanner = async () => {
    if (!banTitle.trim() || !banImageUrl.trim()) {
      notify('Banner title and image URL/upload are required.');
      return;
    }
    setSaving(true);
    try {
      const actor = auth.currentUser?.email || 'Admin';
      const refDoc = await addDoc(collection(db, 'banners'), {
        title: banTitle.trim(),
        subtitle: banSubtitle.trim(),
        imageUrl: banImageUrl.trim(),
        linkUrl: banLinkUrl.trim(),
        placement: banPlacement,
        order: Math.max(1, Number(banOrder) || 1),
        active: true,
        createdBy: actor,
        createdAt: serverTimestamp(),
      });
      logAudit({
        action: 'Create App Banner',
        category: 'Notifications & Banners',
        target: banTitle.trim(),
        targetId: refDoc.id,
        description: `Created banner in placement "${banPlacement}".`,
      });
      setBanTitle('');
      setBanSubtitle('');
      setBanImageUrl('');
      setBanLinkUrl('');
      setBanOrder('1');
      notify('Banner published to Firestore (`banners`).');
      await loadSettings();
    } catch (err) {
      setError(formatFirestoreError(err, 'banners'));
    } finally {
      setSaving(false);
    }
  };

  const toggleBanner = async (b: BannerRow) => {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'banners', b.id), { active: !b.active, updatedAt: serverTimestamp() });
      setBanners(old => old.map(x => (x.id === b.id ? { ...x, active: !x.active } : x)));
      notify(`Banner "${b.title}" ${b.active ? 'paused' : 'activated'}.`);
    } catch (err) {
      setError(formatFirestoreError(err, `banners/${b.id}`));
    } finally {
      setSaving(false);
    }
  };

  const deleteBanner = async (b: BannerRow) => {
    setSaving(true);
    try {
      await deleteDoc(doc(db, 'banners', b.id));
      setBanners(old => old.filter(x => x.id !== b.id));
      setConfirmDelBannerId('');
      logAudit({
        action: 'Delete App Banner',
        category: 'Notifications & Banners',
        target: b.title,
        targetId: b.id,
        description: 'Removed banner from Firestore.',
      });
      notify('Banner removed from Firestore.');
    } catch (err) {
      setError(formatFirestoreError(err, `banners/${b.id}`));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="as-page">
      <style>{`
        .as-page{padding:22px;color:#f7f0ff}.as-head{display:flex;align-items:center;gap:13px;margin-bottom:15px}.as-icon{width:48px;height:48px;border-radius:14px;background:linear-gradient(140deg,#9b39f2,#4b168e);display:grid;place-items:center}.as-head h1{margin:0;font-size:23px}.as-head p{margin:5px 0 0;color:#ad9cbe;font-size:11px}.as-actions{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}.as-btn{display:inline-flex;align-items:center;gap:7px;padding:9px 12px;border:1px solid #4b3264;border-radius:8px;background:#1a1028;color:#e4d6f2;font-size:10px;cursor:pointer}.as-btn:disabled{opacity:.55;cursor:not-allowed}.as-btn.primary{background:linear-gradient(100deg,#8d27e8,#5815a8);border-color:#a75df0;color:#fff}.as-btn.danger{background:#4d192a;border-color:#9e3c5a;color:#ffd0da}.as-error{display:flex;align-items:center;gap:8px;padding:11px 13px;margin-bottom:14px;border:1px solid #8a334a;background:#35131f;border-radius:9px;color:#ffc4d0;font-size:11px}.as-confirm{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 13px;margin-bottom:14px;border:1px solid #75552a;background:#2b2011;border-radius:9px;color:#f5dba7;font-size:10px;flex-wrap:wrap}.as-layout{display:grid;grid-template-columns:230px minmax(0,1fr);gap:14px}.as-nav,.as-content{border:1px solid #3c2852;background:linear-gradient(145deg,#1c122b,#100a1c);border-radius:12px;padding:12px}.as-nav button{display:flex;align-items:center;gap:9px;width:100%;padding:11px 9px;margin:2px 0;border:0;border-radius:8px;background:transparent;color:#c9b6dc;text-align:left;font-size:10px;cursor:pointer}.as-nav button.active{background:#38204e;color:#fff}.as-content h2{font-size:16px;margin:3px 0 5px}.as-desc{color:#ad9cbe;font-size:10px;margin:0 0 15px}.as-fields{display:grid;grid-template-columns:1fr 1fr;gap:11px}.as-field{padding:12px;border:1px solid #39264b;border-radius:9px;background:#140d20;min-width:0}.as-field label{display:block;font-size:10px;font-weight:700;color:#eadcf6;margin-bottom:6px}.as-field p{font-size:9px;line-height:1.5;color:#a995bd;margin:6px 0 0}.as-field input,.as-field select,.as-field textarea{width:100%;padding:9px;border:1px solid #4b3264;border-radius:7px;background:#0d0817;color:#fff;font-size:11px;box-sizing:border-box}.as-field textarea{min-height:85px;resize:vertical}.as-field.toggle{display:flex;align-items:center;justify-content:space-between;gap:10px}.as-field.toggle label{margin:0}.as-switch{width:39px;height:22px;border:0;border-radius:20px;background:#554761;padding:3px;cursor:pointer;flex:none}.as-switch i{display:block;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s}.as-switch.on{background:#8534d1}.as-switch.on i{transform:translateX(17px)}.as-bottom{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px}.as-hint{color:#a995bd;font-size:9px}.as-list{display:grid;gap:9px;margin-top:14px}.as-card{padding:12px;border:1px solid #39264b;border-radius:9px;background:#140d20;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap}.as-notice{position:fixed;right:18px;bottom:18px;z-index:300;padding:12px 15px;border:1px solid #8a5eb3;border-radius:9px;background:#211532;color:#fff;font-size:10px;max-width:90vw;display:inline-flex;align-items:center;gap:8px}@media(max-width:850px){.as-layout{grid-template-columns:1fr}.as-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.as-nav button{font-size:9px}}@media(max-width:600px){.as-page{padding:13px 9px}.as-head h1{font-size:19px}.as-actions{flex-direction:column}.as-fields{grid-template-columns:1fr}.as-bottom{align-items:flex-start;flex-direction:column}}
      `}</style>

      <div className="as-head">
        <div className="as-icon"><Settings size={25} /></div>
        <div>
          <h1>App Settings, Broadcasts & Banners</h1>
          <p>Live Firestore platform configuration · announcements · promotional banners</p>
        </div>
        <div className="as-actions">
          <button className="as-btn" onClick={() => void loadSettings()} disabled={loading}>
            <RefreshCw size={14} /> {loading ? 'Loading…' : 'Reload'}
          </button>
          {!isCustomTab && (
            <>
              <button className="as-btn" onClick={() => setConfirmReset(true)} disabled={saving}>
                <RotateCcw size={14} /> Reset Defaults
              </button>
              <button className="as-btn primary" onClick={() => void save()} disabled={!dirty || saving}>
                <Save size={14} /> {saving ? 'Saving…' : 'Save Changes'}
              </button>
            </>
          )}
        </div>
      </div>

      {error && <div className="as-error"><AlertTriangle size={15} /> {error}</div>}

      {confirmReset && (
        <div className="as-confirm">
          <span>Reset all App Settings in Firestore back to platform defaults?</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="as-btn" onClick={() => setConfirmReset(false)}>Cancel</button>
            <button className="as-btn danger" onClick={() => void reset()} disabled={saving}>Confirm Reset</button>
          </div>
        </div>
      )}

      <div className="as-layout">
        <nav className="as-nav" aria-label="Settings categories">
          {sections.map(s => {
            const Icon = s.icon;
            return (
              <button key={s.id} className={active === s.id ? 'active' : ''} onClick={() => setActive(s.id)}>
                <Icon size={15} /> {s.title}
              </button>
            );
          })}
          <button className={active === 'broadcasts' ? 'active' : ''} onClick={() => setActive('broadcasts')}>
            <Megaphone size={15} /> Broadcasts &amp; Announcements ({announcements.length})
          </button>
          <button className={active === 'banners' ? 'active' : ''} onClick={() => setActive('banners')}>
            <ImageIcon size={15} /> Banners &amp; Promotions ({banners.length})
          </button>
        </nav>

        <section className="as-content">
          {active === 'broadcasts' ? (
            <>
              <h2>Broadcast Notifications &amp; Announcements</h2>
              <p className="as-desc">Send real-time platform announcements saved to Firestore (`announcements` &amp; `notifications`).</p>
              <div className="as-fields">
                <div className="as-field">
                  <label>Title *</label>
                  <input value={annTitle} onChange={e => setAnnTitle(e.target.value)} placeholder="e.g. Weekend PK Festival Live Now!" />
                </div>
                <div className="as-field">
                  <label>Target Audience</label>
                  <select value={annAudience} onChange={e => setAnnAudience(e.target.value)}>
                    <option>All Users</option>
                    <option>Hosts Only</option>
                    <option>VIP Users</option>
                    <option>Agency Owners</option>
                    <option>Specific User UID</option>
                  </select>
                </div>
                {annAudience === 'Specific User UID' && (
                  <div className="as-field">
                    <label>Target User UID *</label>
                    <input value={annTargetUid} onChange={e => setAnnTargetUid(e.target.value)} placeholder="Firebase User Document ID" />
                  </div>
                )}
                <div className="as-field">
                  <label>Priority</label>
                  <select value={annPriority} onChange={e => setAnnPriority(e.target.value)}>
                    <option>Normal</option>
                    <option>High</option>
                    <option>Urgent</option>
                  </select>
                </div>
                <div className="as-field" style={{ gridColumn: '1 / -1' }}>
                  <label>Announcement Message *</label>
                  <textarea value={annMessage} onChange={e => setAnnMessage(e.target.value)} placeholder="Write the notification message shown to Alpha Mate users..." />
                </div>
              </div>
              <div className="as-bottom">
                <span className="as-hint">Writes immediately to Firestore &amp; Audit Logs.</span>
                <button className="as-btn primary" onClick={() => void publishAnnouncement()} disabled={saving}>
                  <Send size={13} /> {saving ? 'Publishing…' : 'Publish Broadcast'}
                </button>
              </div>
              <div className="as-list">
                {announcements.map(row => (
                  <div className="as-card" key={row.id}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <b style={{ fontSize: 12 }}>{row.title}</b>
                      <p style={{ margin: '4px 0', fontSize: 11, color: '#d5c7e6' }}>{row.message}</p>
                      <small style={{ color: '#9c8ab5', fontSize: 10 }}>
                        Audience: {row.audience}{row.targetUid ? ` (${row.targetUid})` : ''} · Priority: {row.priority} · {row.createdAt ? new Date(row.createdAt).toLocaleString() : 'Just now'}
                      </small>
                    </div>
                    {confirmDelAnnId === row.id ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="as-btn danger" disabled={saving} onClick={() => void removeAnnouncement(row)}>Confirm Delete</button>
                        <button className="as-btn" onClick={() => setConfirmDelAnnId('')}>Cancel</button>
                      </div>
                    ) : (
                      <button className="as-btn danger" onClick={() => setConfirmDelAnnId(row.id)}>
                        <Trash2 size={13} /> Remove
                      </button>
                    )}
                  </div>
                ))}
                {!loading && announcements.length === 0 && (
                  <p className="as-desc">No announcements published in Firestore yet.</p>
                )}
              </div>
            </>
          ) : active === 'banners' ? (
            <>
              <h2>Banners &amp; Promotional Slides</h2>
              <p className="as-desc">Manage live promotional banners displayed inside Alpha Mate (`banners` collection).</p>
              <div className="as-fields">
                <div className="as-field">
                  <label>Banner Title *</label>
                  <input value={banTitle} onChange={e => setBanTitle(e.target.value)} placeholder="e.g. Eid Bonus Coin Sale" />
                </div>
                <div className="as-field">
                  <label>Subtitle</label>
                  <input value={banSubtitle} onChange={e => setBanSubtitle(e.target.value)} placeholder="Optional promotional caption" />
                </div>
                <div className="as-field">
                  <label>Placement</label>
                  <select value={banPlacement} onChange={e => setBanPlacement(e.target.value)}>
                    <option>Home</option>
                    <option>Live Lobby</option>
                    <option>Party Rooms</option>
                    <option>Store</option>
                    <option>Wallet</option>
                  </select>
                </div>
                <div className="as-field">
                  <label>Display Order</label>
                  <input type="number" min={1} value={banOrder} onChange={e => setBanOrder(e.target.value)} />
                </div>
                <div className="as-field">
                  <label>Upload Banner Image (PNG / JPG / WEBP)</label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={banUploading}
                    onChange={e => { const f = e.target.files?.[0]; if (f) void uploadBannerImage(f); }}
                  />
                  <p>{banUploading ? 'Uploading banner image…' : 'Uploaded automatically to Alpha Mate media host.'}</p>
                </div>
                <div className="as-field">
                  <label>Image URL *</label>
                  <input value={banImageUrl} onChange={e => setBanImageUrl(e.target.value)} placeholder="https://... (auto-filled on upload)" />
                </div>
                <div className="as-field" style={{ gridColumn: '1 / -1' }}>
                  <label>Target Link / Deep Route (Optional)</label>
                  <input value={banLinkUrl} onChange={e => setBanLinkUrl(e.target.value)} placeholder="e.g. alphamate://store or https://..." />
                </div>
              </div>
              <div className="as-bottom">
                <span className="as-hint">Banners sync immediately with Firestore `banners`.</span>
                <button className="as-btn primary" onClick={() => void createBanner()} disabled={saving || banUploading}>
                  <Plus size={13} /> {saving ? 'Saving…' : 'Create Banner'}
                </button>
              </div>
              <div className="as-list">
                {banners.map(b => (
                  <div className="as-card" key={b.id}>
                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flex: 1, minWidth: 220 }}>
                      {b.imageUrl && (
                        <img
                          src={b.imageUrl}
                          alt={b.title}
                          style={{ width: 96, height: 48, objectFit: 'cover', borderRadius: 8, border: '1px solid #4b3264' }}
                        />
                      )}
                      <div>
                        <b style={{ fontSize: 12 }}>{b.title}</b>
                        {b.subtitle && <div style={{ fontSize: 11, color: '#cfc0e2' }}>{b.subtitle}</div>}
                        <small style={{ color: '#9c8ab5', fontSize: 10 }}>
                          Placement: {b.placement} · Order #{b.order} · Status: {b.active ? 'Active' : 'Paused'}
                        </small>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="as-btn" disabled={saving} onClick={() => void toggleBanner(b)}>
                        {b.active ? 'Pause' : 'Activate'}
                      </button>
                      {confirmDelBannerId === b.id ? (
                        <>
                          <button className="as-btn danger" disabled={saving} onClick={() => void deleteBanner(b)}>Confirm</button>
                          <button className="as-btn" onClick={() => setConfirmDelBannerId('')}>Cancel</button>
                        </>
                      ) : (
                        <button className="as-btn danger" onClick={() => setConfirmDelBannerId(b.id)}>
                          <Trash2 size={13} /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {!loading && banners.length === 0 && (
                  <p className="as-desc">No banners created in Firestore yet.</p>
                )}
              </div>
            </>
          ) : (
            <>
              <h2>{current.title}</h2>
              <p className="as-desc">{current.description}</p>
              {loading ? (
                <p className="as-desc">Loading live configuration from Alpha Mate Firestore…</p>
              ) : (
                <div className="as-fields">
                  {current.fields.map(f => (
                    <div className={'as-field ' + (f.type === 'toggle' ? 'toggle' : '')} key={f.key}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <label htmlFor={'setting-' + f.key}>{f.label}</label>
                        {f.type === 'toggle' ? <p>{f.help}</p> : null}
                      </div>
                      {f.type === 'toggle' ? (
                        <button
                          id={'setting-' + f.key}
                          role="switch"
                          aria-checked={Boolean(values[f.key])}
                          className={'as-switch ' + (values[f.key] ? 'on' : '')}
                          onClick={() => set(f.key, !values[f.key])}
                        >
                          <i />
                        </button>
                      ) : f.type === 'select' ? (
                        <select id={'setting-' + f.key} value={String(values[f.key])} onChange={e => set(f.key, e.target.value)}>
                          {f.options?.map(o => <option key={o}>{o}</option>)}
                        </select>
                      ) : f.type === 'textarea' ? (
                        <textarea id={'setting-' + f.key} value={String(values[f.key] ?? '')} onChange={e => set(f.key, e.target.value)} />
                      ) : (
                        <input
                          id={'setting-' + f.key}
                          type={f.type === 'number' ? 'number' : 'text'}
                          min={f.min}
                          step={f.step}
                          value={String(values[f.key] ?? '')}
                          onChange={e => set(f.key, f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)}
                        />
                      )}
                      <p>{f.type === 'toggle' ? '' : f.help}</p>
                    </div>
                  ))}
                </div>
              )}
              <div className="as-bottom">
                <span className="as-hint">{changed.length} unsaved setting change(s) · Saved directly to Firestore</span>
                <button className="as-btn primary" onClick={() => void save()} disabled={!dirty || saving}>
                  <Save size={14} /> {saving ? 'Saving…' : `Save ${current.title}`}
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {notice && <div className="as-notice" onClick={() => setNotice('')}><CheckCircle2 size={14} /> {notice}</div>}
    </div>
  );
}
