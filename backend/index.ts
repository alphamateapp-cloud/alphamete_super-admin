import { router, json, requireAuth, requireAdminEmailAllowlist, secrets } from '@appdeploy/sdk';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { randomUUID } from 'node:crypto';

const ADMIN_EMAILS = ['alphamateapp@gmail.com', 'faiziromeo102@gmail.com'];
const SUBADMIN_EMAILS = ['faiziromeo102@gmail.com'];
const DATABASE_ID = 'ai-studio-alphamatelivepar-88a3637b-56a3-47f2-a3ab-b67bf1702cff';

const MENU_LABELS = [
  'Dashboard',
  'Device, IP & Location Security',
  'User Management',
  'Live & Party Management',
  'Reels / Moments',
  'Agency Management',
  'Store Management',
  'Moderator Management',
  'Gift Management',
  'Coins & Wallet',
  'VIP & Level Management',
  'Transactions & Payments',
  'Support & Complaints',
  'Admin & Staff Management',
  'Roles & Permissions',
  'Audit Logs',
  'App Settings',
];

const LIVE_COLLECTION_RE = /(live|party|room|pk|match|stream)/i;
const REEL_COLLECTION_RE = /(reel|moment|short.?video|video.?post)/i;
const REEL_AUX_RE = /(like|comment|view|report|share|bookmark|favorite)/i;

function safeErrorDetails(error: unknown) {
  const v = error as { name?: unknown; code?: unknown; message?: unknown };
  return {
    diagnostic: typeof v?.name === 'string' ? v.name : 'UnknownError',
    diagnosticCode:
      typeof v?.code === 'string' || typeof v?.code === 'number' ? String(v.code) : null,
    diagnosticMessage: (typeof v?.message === 'string'
      ? v.message
      : 'No error message available.'
    )
      .replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '[REDACTED KEY]')
      .slice(0, 240),
  };
}

function first(d: Record<string, unknown>, keys: string[], fallback: unknown = ''): unknown {
  for (const k of keys) {
    if (d[k] !== undefined && d[k] !== null) return d[k];
  }
  return fallback;
}

function pickStr(d: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = d[key];
    if ((typeof value === 'string' || typeof value === 'number') && String(value).trim()) {
      return String(value).trim();
    }
  }
  return fallback;
}

function asIso(value: unknown): string {
  if (!value) return '';
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return String(value);
}

function stampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis?: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function sanitizeIdempotencyKey(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return /^[a-zA-Z0-9_-]{8,96}$/.test(s) ? s : '';
}

async function writeAuditLog(
  firestore: FirebaseFirestore.Firestore,
  user: any,
  entry: {
    action: string;
    category: string;
    target: string;
    targetId?: string;
    description: string;
    before?: string;
    after?: string;
    result?: 'Success' | 'Failed' | 'Blocked';
  },
) {
  try {
    const email = String(user?.email || ADMIN_EMAILS[0]).trim().toLowerCase();
    const uid = String(user?.uid || user?.sub || '');
    await firestore.collection('admin_audit_logs').add({
      actor: email,
      actorId: uid,
      adminEmail: email,
      adminUid: uid,
      role: email === ADMIN_EMAILS[0] ? 'Super Admin' : 'Admin / Staff',
      action: entry.action,
      category: entry.category,
      target: entry.target,
      targetId: entry.targetId || '',
      description: entry.description,
      before: entry.before || '',
      after: entry.after || '',
      result: entry.result || 'Success',
      createdAt: FieldValue.serverTimestamp(),
      createdBy: email,
    });
  } catch (err) {
    console.error('Audit log write failed:', err instanceof Error ? err.message : 'unknown');
  }
}

async function getAdminFirestore() {
  const raw = await secrets.readSecret('FIREBASE_SERVICE_ACCOUNT_JSON');
  const sa = JSON.parse(raw) as {
    project_id?: string;
    client_email?: string;
    private_key?: string;
    storage_bucket?: string;
  };
  if (!sa.project_id || !sa.client_email || !sa.private_key) {
    throw new Error('Firebase service-account credential is incomplete.');
  }
  const app = getApps().length
    ? getApp()
    : initializeApp({
        credential: cert(sa as Parameters<typeof cert>[0]),
        ...(sa.storage_bucket ? { storageBucket: sa.storage_bucket } : {}),
      });
  return {
    firestore: getFirestore(app, DATABASE_ID),
    projectId: sa.project_id,
    app,
    storageBucket: String(sa.storage_bucket || app.options.storageBucket || ''),
  };
}

async function resolveReelVideoUrl(
  app: any,
  bucketName: string,
  d: Record<string, unknown>,
  fallback: string,
) {
  const nested = (
    d.video && typeof d.video === 'object'
      ? d.video
      : d.media && typeof d.media === 'object'
        ? d.media
        : {}
  ) as Record<string, unknown>;
  const direct = first(
    d,
    [
      'videoUrl',
      'videoURL',
      'mediaUrl',
      'mediaURL',
      'playbackUrl',
      'downloadURL',
      'fileUrl',
      'storageUrl',
      'downloadUrl',
      'video',
      'media',
    ],
    first(nested, ['url', 'downloadURL', 'downloadUrl', 'videoUrl', 'mediaUrl'], ''),
  );
  if (typeof direct === 'string' && direct.toLowerCase().startsWith('http')) return direct;
  const pathValue = first(
    d,
    [
      'videoPath',
      'storagePath',
      'filePath',
      'objectPath',
      'mediaPath',
      'videoStoragePath',
      'storage_key',
      'fileName',
      'videoFilePath',
      'storageRef',
    ],
    first(nested, ['path', 'fullPath', 'storagePath', 'filePath', 'objectPath', 'name'], ''),
  );
  let path = String(pathValue || (typeof direct === 'string' ? direct : ''));
  let bucket = bucketName;
  if (path.startsWith('gs://')) {
    const m = path.match(/^gs:\/\/([^/]+)\/(.+)$/);
    if (m) {
      bucket = m[1];
      path = m[2];
    }
  }
  if (!path || path.toLowerCase().startsWith('http')) return fallback;
  path = decodeURIComponent(path.replace(/^\/+/, '').split('?')[0]);
  const project = String(app.options?.projectId || '');
  const candidates = Array.from(
    new Set(
      [
        bucket,
        bucketName,
        app.options?.storageBucket,
        project ? project + '.firebasestorage.app' : '',
        project ? project + '.appspot.com' : '',
      ].filter(Boolean),
    ),
  );
  for (const name of candidates) {
    try {
      const file = getStorage(app).bucket(name).file(path);
      const [exists] = await file.exists();
      if (!exists) continue;
      const [url] = await file.getSignedUrl({
        action: 'read',
        expires: Date.now() + 6 * 60 * 60 * 1000,
      });
      return url;
    } catch {
      continue;
    }
  }
  return fallback;
}

function safeUserRecord(id: string, data: Record<string, unknown>) {
  const fields = [
    'displayName',
    'name',
    'fullName',
    'username',
    'userName',
    'handle',
    'uniqueId',
    'uid',
    'userId',
    'avatar',
    'avatarUrl',
    'photoURL',
    'photoUrl',
    'profileImage',
    'profileImageUrl',
    'level',
    'currentLevel',
    'vip',
    'vipLevel',
    'isVerified',
    'verified',
    'blueTick',
    'coins',
    'coinBalance',
    'diamonds',
    'totalEarned',
    'earnedCoins',
    'totalSpent',
    'spentCoins',
    'isLive',
    'liveEnabled',
    'isPartyEnabled',
    'partyEnabled',
    'status',
    'isActive',
    'isBlocked',
    'isSuspended',
    'isDeleted',
    'isDeviceLocked',
    'isDeviceBanned',
    'moderationReason',
    'warningCount',
    'warnings',
    'lastAdminWarning',
    'agencyId',
    'hostAgencyId',
    'country',
    'email',
    'phone',
    'phoneNumber',
    'createdAt',
    'createdAtMs',
    'lastSeenAt',
    'lastSeenAtMs',
    'lastLoginAt',
  ];
  const safe: Record<string, unknown> = {};
  for (const f of fields) {
    const v = data[f];
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
      if (v !== undefined) safe[f] = v;
    } else if (
      v &&
      typeof v === 'object' &&
      'toDate' in v &&
      typeof (v as { toDate?: unknown }).toDate === 'function'
    ) {
      safe[f] = (v as { toDate: () => Date }).toDate().toISOString();
    }
  }
  return { id, ...safe, _fieldNames: Object.keys(data).sort() };
}

function emailKey(email: string) {
  return email
    .trim()
    .toLowerCase()
    .split('')
    .map((ch) => ('.#$[]/'.includes(ch) ? '_' : ch))
    .join('');
}

async function getSubAdminAccess(email: string) {
  const normalized = email.trim().toLowerCase();
  if (normalized === ADMIN_EMAILS[0]) {
    return {
      ok: true,
      email: normalized,
      isOwner: true,
      role: 'Super Admin',
      visibleMenus: MENU_LABELS,
      permissions: ['*'],
    };
  }
  const { firestore } = await getAdminFirestore();
  // Support both emailKey(email) (backend writer) and raw lowercase email (StaffAccessManagement writer)
  let snap = await firestore.collection('admin_access').doc(normalized).get();
  if (!snap.exists) {
    snap = await firestore.collection('admin_access').doc(emailKey(normalized)).get();
  }
  if (!snap.exists) {
    if (!SUBADMIN_EMAILS.includes(normalized)) return null;
    const initial = {
      email: normalized,
      name: 'Sub Admin',
      role: 'Admin',
      active: true,
      status: 'Active',
      visibleMenus: MENU_LABELS,
      modulePermissions: MENU_LABELS,
      permissions: ['*'],
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      provisionedBy: 'approved_admin2_allowlist',
    };
    await firestore.collection('admin_access').doc(emailKey(normalized)).set(initial, { merge: true });
    return {
      ok: true,
      email: normalized,
      isOwner: false,
      role: 'Admin',
      visibleMenus: MENU_LABELS,
      permissions: ['*'],
    };
  }
  const data = (snap.data() || {}) as Record<string, unknown>;
  if (data.active === false || data.status === 'Disabled') return null;

  const savedMenus = Array.isArray(data.visibleMenus)
    ? data.visibleMenus.filter((v): v is string => typeof v === 'string')
    : Array.isArray(data.modulePermissions)
      ? data.modulePermissions.filter((v): v is string => typeof v === 'string')
      : [];
  const savedPermissions = Array.isArray(data.permissions)
    ? data.permissions.filter((v): v is string => typeof v === 'string')
    : [];

  const isUnconfiguredApprovedAccount =
    SUBADMIN_EMAILS.includes(normalized) && savedMenus.length === 0 && savedPermissions.length === 0;
  if (isUnconfiguredApprovedAccount) {
    return {
      ok: true,
      email: normalized,
      isOwner: false,
      role: String(data.role || 'Admin'),
      visibleMenus: MENU_LABELS,
      permissions: ['*'],
    };
  }

  // Ensure owner-only menus cannot be accessed by non-owners
  const restrictedForNonOwner = new Set(['Admin & Staff Management', 'Roles & Permissions']);
  const filteredMenus = savedMenus.filter((m) => !restrictedForNonOwner.has(m));
  // If permissions array was empty (created from StaffAccessManagement), grant module-level permissions for visibleMenus
  const effectivePermissions = savedPermissions.length
    ? savedPermissions
    : filteredMenus.map((m) => `${m}:Manage`);

  return {
    ok: true,
    email: normalized,
    isOwner: false,
    role: String(data.job || data.role || 'Staff'),
    visibleMenus: filteredMenus,
    permissions: effectivePermissions,
  };
}

function permissionGuard(menu: string, action: 'View' | 'Manage' | 'Edit' | 'Delete' = 'View') {
  return async ({ user }: any) => {
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) return json({ ok: false, error: 'verified_email_required' }, 403);
    try {
      const access = await getSubAdminAccess(email);
      if (!access) return json({ ok: false, error: 'not_authorized' }, 403);
      if (access.isOwner) return;
      const p = access.permissions || [];
      const allowed =
        access.visibleMenus.includes(menu) &&
        (p.includes('*') ||
          p.includes(menu) ||
          p.includes(menu + ':Manage') ||
          p.includes(menu + ':' + action) ||
          (action === 'Manage' && (p.includes(menu + ':Edit') || p.includes(menu + ':Delete'))) ||
          (action === 'View' && (p.includes(menu + ':Edit') || p.includes(menu + ':Delete'))));
      if (!allowed) return json({ ok: false, error: 'permission_denied', menu, required: action }, 403);
    } catch (e) {
      console.error('Sub Admin permission check failed:', e instanceof Error ? e.message : 'unknown');
      return json({ ok: false, error: 'permission_check_failed' }, 503);
    }
  };
}

function normalizeReel(collection: string, id: string, d: Record<string, unknown>) {
  const nested = (d.author || d.user || d.owner || {}) as Record<string, unknown>;
  const user = String(
    first(
      d,
      ['displayName', 'userName', 'username', 'user_name', 'name', 'fullName', 'authorName'],
      first(nested, ['displayName', 'name', 'username', 'userName'], 'Unknown User'),
    ),
  );
  const uid = String(
    first(
      d,
      ['userId', 'uid', 'ownerUid', 'authorId', 'createdBy', 'user_id'],
      first(nested, ['uid', 'userId', 'id'], ''),
    ),
  );
  const media = first(
    d,
    [
      'videoUrl',
      'videoURL',
      'mediaUrl',
      'mediaURL',
      'playbackUrl',
      'downloadURL',
      'fileUrl',
      'video',
      'url',
      'storageUrl',
      'media',
      'imageUrl',
      'photoUrl',
    ],
    first(nested, ['videoUrl', 'mediaUrl', 'imageUrl'], ''),
  );
  const mediaUrl =
    typeof media === 'string' ? media : String((media as Record<string, unknown>)?.url || '');
  const thumbnailUrl = String(
    first(d, ['thumbnailUrl', 'thumbUrl', 'posterUrl', 'coverUrl', 'previewUrl'], ''),
  );
  const statusRaw = String(
    first(d, ['adminModerationStatus', 'moderationStatus', 'status', 'visibility'], 'Published'),
  );
  const removed =
    d.isDeleted === true || d.isRemoved === true || /removed|deleted|rejected/i.test(statusRaw);
  const reported =
    d.isReported === true ||
    Number(first(d, ['reportCount', 'reportsCount'], 0)) > 0 ||
    /reported/i.test(statusRaw);
  const review = /review|pending|processing/i.test(statusRaw);
  const status = removed ? 'Removed' : reported ? 'Reported' : review ? 'Under Review' : 'Published';
  const uploaded = first(d, ['createdAt', 'uploadedAt', 'created_at', 'timestamp', 'publishedAt'], '');
  const uploadedAt = asIso(uploaded);
  const mediaKind =
    d.mediaKind === 'image' || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(mediaUrl)
      ? 'image'
      : 'video';
  return {
    id,
    collection,
    user,
    username: String(
      first(d, ['username', 'userName', 'handle'], first(nested, ['username', 'userName', 'handle'], user)),
    ),
    uid,
    uniqueId: String(
      first(d, ['uniqueId', 'userUniqueId'], first(nested, ['uniqueId', 'userUniqueId'], '')),
    ),
    avatarUrl: String(
      first(
        d,
        ['authorPhotoURL', 'authorAvatar', 'userAvatar', 'avatarUrl', 'profileImage', 'dpUrl'],
        first(nested, ['photoURL', 'avatar', 'profileImage'], ''),
      ),
    ),
    level: Number(first(d, ['level', 'currentLevel'], 0)) || 0,
    vip: Number(first(d, ['vip', 'vipLevel'], 0)) || 0,
    caption: String(first(d, ['caption', 'description', 'text', 'title'], '')),
    hashtags: Array.isArray(d.hashtags) ? d.hashtags.join(' ') : String(d.hashtags || ''),
    views: Number(first(d, ['views', 'viewCount', 'totalViews'], 0)) || 0,
    likes: Number(first(d, ['likes', 'likeCount', 'totalLikes'], 0)) || 0,
    comments: Number(first(d, ['comments', 'commentCount', 'totalComments'], 0)) || 0,
    shares: Number(first(d, ['shares', 'shareCount', 'totalShares'], 0)) || 0,
    status,
    duration: String(first(d, ['duration', 'durationText', 'videoDuration'], '')),
    uploaded: uploadedAt,
    category: /moment/i.test(collection) || /moment/i.test(String(d.type || '')) ? 'Moment' : 'Video',
    avatar: user
      .split(/\s+/)
      .map((x) => x[0] || '')
      .join('')
      .slice(0, 2)
      .toUpperCase(),
    flagged: reported,
    pinned: d.isPinned === true || d.pinned === true,
    blocked: d.isBlocked === true || d.uploadBlocked === true,
    mediaUrl,
    thumbnailUrl,
    mediaKind,
    rawFields: Object.keys(d),
  };
}

function countOccupiedSeats(seats: unknown): number {
  if (Array.isArray(seats)) {
    return seats.filter((s) => {
      if (!s || typeof s !== 'object') return false;
      const obj = s as Record<string, unknown>;
      return Boolean(obj.userId || obj.uid || obj.hostId || obj.occupied === true || obj.isOccupied === true);
    }).length;
  }
  if (seats && typeof seats === 'object') {
    return Object.values(seats as Record<string, unknown>).filter((s) => {
      if (!s || typeof s !== 'object') return false;
      const obj = s as Record<string, unknown>;
      return Boolean(obj.userId || obj.uid || obj.hostId || obj.occupied === true || obj.isOccupied === true);
    }).length;
  }
  return 0;
}

function extractLiveViewerCount(d: Record<string, unknown>): number {
  const numCandidate = first(
    d,
    ['viewerCount', 'currentUsers', 'participantCount', 'onlineCount', 'memberCount', 'activeUsersCount', 'audienceCount'],
    undefined,
  );
  if (typeof numCandidate === 'number' && Number.isFinite(numCandidate) && numCandidate > 0) {
    return Math.floor(numCandidate);
  }
  if (typeof d.viewers === 'number' && Number.isFinite(d.viewers) && d.viewers > 0) return Math.floor(d.viewers);
  if (typeof d.users === 'number' && Number.isFinite(d.users) && d.users > 0) return Math.floor(d.users);

  for (const arrKey of ['viewers', 'members', 'participants', 'onlineUsers', 'activeUsers', 'audience', 'users']) {
    const val = d[arrKey];
    if (Array.isArray(val) && val.length > 0) return val.length;
    if (val && typeof val === 'object' && !('toDate' in val)) {
      const len = Object.keys(val as Record<string, unknown>).length;
      if (len > 0) return len;
    }
  }
  const seatCount = countOccupiedSeats(d.seats ?? d.micSeats ?? d.seatMap);
  return seatCount > 0 ? seatCount : 0;
}

function extractParticipants(d: Record<string, unknown>): Array<{ uid: string; name: string; role: string }> {
  const out: Array<{ uid: string; name: string; role: string }> = [];
  const seen = new Set<string>();
  const push = (uid: string, name: string, role: string) => {
    const key = uid || name;
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push({ uid: uid || '—', name: name || uid || 'User', role });
  };
  const seats = d.seats ?? d.micSeats ?? d.seatMap;
  const seatList = Array.isArray(seats)
    ? seats
    : seats && typeof seats === 'object'
      ? Object.values(seats as Record<string, unknown>)
      : [];
  for (const s of seatList) {
    if (!s || typeof s !== 'object') continue;
    const obj = s as Record<string, unknown>;
    const uid = pickStr(obj, ['userId', 'uid', 'hostId']);
    const name = pickStr(obj, ['displayName', 'name', 'userName', 'username'], uid);
    if (uid || name) push(uid, name, 'Seat');
  }
  for (const key of ['participants', 'members', 'viewers', 'onlineUsers', 'activeUsers']) {
    const val = d[key];
    if (Array.isArray(val)) {
      for (const item of val.slice(0, 40)) {
        if (typeof item === 'string') push(item, item, 'Viewer');
        else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          push(
            pickStr(obj, ['userId', 'uid', 'id']),
            pickStr(obj, ['displayName', 'name', 'userName', 'username']),
            pickStr(obj, ['role'], 'Viewer'),
          );
        }
      }
    }
  }
  return out.slice(0, 50);
}

function classifyLiveSessionStatus(d: Record<string, unknown>): {
  status: 'Active' | 'Suspended' | 'Ended';
  endedAt: string;
  updatedAt: string;
} {
  const endedAtRaw = first(d, ['endedAt', 'closedAt', 'finishedAt', 'stoppedAt', 'endTime', 'ended_at', 'closed_at'], '');
  const endedAt = asIso(endedAtRaw);
  const updatedAt = asIso(
    first(d, ['updatedAt', 'lastHeartbeatAt', 'heartbeatAt', 'lastPingAt', 'pingAt', 'lastActiveAt', 'adminActionAt'], ''),
  );
  const rawState = String(
    first(d, ['status', 'state', 'liveStatus', 'live_status', 'roomStatus', 'room_status', 'sessionStatus'], ''),
  ).trim();

  if (d.adminRemovedFromLiveList === true) {
    return { status: 'Ended', endedAt: endedAt || asIso(d.adminActionAt) || updatedAt, updatedAt };
  }

  if (/suspend|ban|block|muted|paused/i.test(rawState) || d.isSuspended === true) {
    return { status: 'Suspended', endedAt, updatedAt };
  }

  const explicitlyEndedBool =
    d.isEnded === true ||
    d.ended === true ||
    d.isClosed === true ||
    d.closed === true ||
    d.isFinished === true ||
    d.finished === true ||
    d.isDeleted === true ||
    d.deleted === true ||
    d.isLive === false ||
    d.live === false ||
    d.isActive === false ||
    d.active === false ||
    d.isOnline === false ||
    d.online === false ||
    d.isRunning === false ||
    d.running === false ||
    d.isOpen === false ||
    d.open === false ||
    d.isOn === false ||
    d.hostOnline === false ||
    d.isHostOnline === false ||
    d.roomActive === false ||
    d.isRoomActive === false;

  const explicitlyEndedState =
    Boolean(rawState) &&
    /end|closed|close|finish|offline|inactive|stop|expir|cancel|archiv|complet|dead|idle|terminat|delet|disconnect|^off$/i.test(
      rawState,
    );

  if (explicitlyEndedBool || explicitlyEndedState || Boolean(endedAt)) {
    return { status: 'Ended', endedAt: endedAt || updatedAt, updatedAt };
  }

  const expiresMs = stampMs(d.expiresAt);
  if (expiresMs > 0 && expiresMs < Date.now()) {
    return { status: 'Ended', endedAt: asIso(d.expiresAt), updatedAt };
  }

  const heartbeatMs = stampMs(d.lastHeartbeatAt ?? d.heartbeatAt ?? d.lastPingAt ?? d.pingAt);
  if (heartbeatMs > 0 && Date.now() - heartbeatMs > 10 * 60 * 1000) {
    return {
      status: 'Ended',
      endedAt: asIso(d.lastHeartbeatAt ?? d.heartbeatAt ?? d.lastPingAt ?? d.pingAt),
      updatedAt,
    };
  }

  const hasPositiveFlag =
    d.isLive === true ||
    d.live === true ||
    d.isActive === true ||
    d.active === true ||
    d.isOnline === true ||
    d.online === true ||
    d.isRunning === true ||
    d.running === true ||
    d.isOpen === true ||
    d.isOn === true ||
    d.hostOnline === true ||
    d.isHostOnline === true ||
    d.roomActive === true ||
    d.isRoomActive === true ||
    (Boolean(rawState) && /^(active|live|online|running|open|on|ongoing|streaming|playing|started|in_progress)$/i.test(rawState));

  const occupiedSeats = countOccupiedSeats(d.seats ?? d.micSeats ?? d.seatMap);
  const viewerCount = extractLiveViewerCount(d);
  const updatedMs = stampMs(d.updatedAt ?? d.lastActiveAt ?? d.startedAt ?? d.createdAt);
  const isStaleOlderThan6Hours = updatedMs > 0 && Date.now() - updatedMs > 6 * 60 * 60 * 1000;

  if (!hasPositiveFlag) {
    if (occupiedSeats > 0 || (viewerCount > 0 && !isStaleOlderThan6Hours)) {
      return { status: 'Active', endedAt: '', updatedAt };
    }
    return { status: 'Ended', endedAt: updatedAt, updatedAt };
  }

  if (isStaleOlderThan6Hours && occupiedSeats === 0 && viewerCount === 0 && heartbeatMs === 0) {
    return { status: 'Ended', endedAt: updatedAt, updatedAt };
  }

  return { status: 'Active', endedAt: '', updatedAt };
}

function normalizeLive(collection: string, id: string, d: Record<string, unknown>) {
  const nested = (
    d.host && typeof d.host === 'object'
      ? d.host
      : d.owner && typeof d.owner === 'object'
        ? d.owner
        : d.user && typeof d.user === 'object'
          ? d.user
          : d.creator && typeof d.creator === 'object'
            ? d.creator
            : {}
  ) as Record<string, unknown>;
  const uid = String(
    first(
      d,
      [
        'hostId',
        'hostUid',
        'hostUserId',
        'hostUserID',
        'userId',
        'userID',
        'uid',
        'ownerId',
        'ownerUid',
        'creatorId',
        'createdBy',
        'host_id',
        'user_id',
      ],
      first(nested, ['uid', 'userId', 'userID', 'id', '_id'], ''),
    ),
  );
  const host = String(
    first(
      d,
      ['hostName', 'hostname', 'hostDisplayName', 'displayName', 'fullName', 'name', 'username', 'userName', 'host_name'],
      first(nested, ['displayName', 'name', 'fullName', 'username', 'userName'], 'Unknown Host'),
    ),
  );
  const typeRaw = String(
    first(d, ['type', 'roomType', 'room_type', 'liveType', 'sessionType', 'broadcastType'], collection),
  );
  const type =
    /party|audio/i.test(typeRaw) || /party|audio/i.test(collection)
      ? 'Party'
      : /pk/i.test(typeRaw) || /pk/i.test(collection)
        ? 'PK Match'
        : /team/i.test(typeRaw) || /team/i.test(collection)
          ? 'Team'
          : 'Solo Live';
  const classified = classifyLiveSessionStatus(d);
  const startedValue = first(
    d,
    ['startedAt', 'startAt', 'liveStartedAt', 'createdAt', 'created_at', 'startTime', 'timestamp'],
    '',
  );
  const started = asIso(startedValue);
  const users = extractLiveViewerCount(d);
  const participants = extractParticipants(d);
  return {
    collection,
    id,
    host,
    username: String(
      first(d, ['username', 'userName', 'handle', 'hostUsername'], first(nested, ['username', 'userName', 'handle'], host)),
    ),
    uid,
    uniqueId: String(
      first(d, ['hostUniqueId', 'uniqueId', 'userUniqueId', 'publicId', 'host_unique_id'], first(nested, ['uniqueId', 'userUniqueId', 'publicId'], '')),
    ),
    avatarUrl: String(
      first(
        d,
        ['hostAvatar', 'hostPhotoURL', 'hostPhotoUrl', 'avatarUrl', 'photoURL', 'photoUrl', 'profileImage', 'profileImageUrl', 'dp', 'image', 'hostDp'],
        first(nested, ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage', 'image', 'dp'], ''),
      ),
    ),
    roomName: String(first(d, ['roomName', 'partyName', 'title', 'name', 'topic'], '')),
    type,
    users,
    participants,
    capacity: Number(first(d, ['capacity', 'maxUsers', 'seatCount', 'maxParticipants'], 0)) || 0,
    scoreA: Number(first(d, ['scoreA', 'teamAScore', 'leftScore', 'hostScore'], 0)) || 0,
    scoreB: Number(first(d, ['scoreB', 'teamBScore', 'rightScore', 'opponentScore'], 0)) || 0,
    country: String(first(d, ['country', 'countryName'], '')),
    status: classified.status,
    isActiveNow: classified.status === 'Active',
    started,
    endedAt: classified.endedAt,
    updatedAt: classified.updatedAt,
    reason: String(first(d, ['adminReason', 'suspensionReason', 'moderationReason'], '')),
    rawFields: Object.keys(d),
  };
}

function formatLocation(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    const loc = value as Record<string, unknown>;
    const lat = loc.latitude ?? loc.lat;
    const lng = loc.longitude ?? loc.lng ?? loc.long;
    const cityParts = [loc.city, loc.region || loc.state, loc.country].filter(Boolean).join(', ');
    if (lat !== undefined && lng !== undefined) {
      const accuracy = loc.accuracy ? ` (±${String(loc.accuracy)}m)` : '';
      return cityParts ? `${cityParts} (${lat}, ${lng}${accuracy})` : `${lat}, ${lng}${accuracy}`;
    }
    return cityParts;
  }
  return '';
}

async function resolveUserDoc(firestore: FirebaseFirestore.Firestore, identifier: string) {
  const clean = identifier.trim();
  const users = firestore.collection('users');
  let snap: FirebaseFirestore.DocumentSnapshot = await users.doc(clean).get();
  if (snap.exists) return snap;
  for (const field of ['uid', 'userId', 'uniqueId', 'email', 'emailAddress', 'username', 'userName']) {
    try {
      const q = await users.where(field, '==', clean).limit(1).get();
      if (!q.empty) return q.docs[0];
    } catch {
      continue;
    }
  }
  return null;
}

function streamGiftMediaHandler() {
  return async ({ req, params }: any) => {
    try {
      const mediaId = String(params.mediaId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!mediaId) return json({ ok: false, error: 'invalid_media_id' }, 400);
      const cacheStore = ((globalThis as any).__giftMediaCache ||= new Map());
      let cached = cacheStore.get(mediaId) as
        | { buffer: Buffer; contentType: string; filename: string }
        | undefined;
      if (!cached) {
        const { firestore } = await getAdminFirestore();
        const metaRef = firestore.collection('gift_media_assets').doc(mediaId);
        const metaSnap = await metaRef.get();
        if (!metaSnap.exists) return json({ ok: false, error: 'gift_media_not_found' }, 404);
        const meta = metaSnap.data() as Record<string, unknown>;
        const chunksSnap = await metaRef.collection('chunks').get();
        const ordered = chunksSnap.docs
          .map((d) => ({ index: Number(d.data()?.index ?? d.id), data: String(d.data()?.data || '') }))
          .sort((a, b) => a.index - b.index);
        const buffer = Buffer.concat(ordered.map((c) => Buffer.from(c.data, 'base64')));
        cached = {
          buffer,
          contentType: String(meta.contentType || 'application/octet-stream'),
          filename: String(meta.filename || 'media.bin'),
        };
        if (cacheStore.size >= 24) {
          const firstKey = cacheStore.keys().next().value;
          if (firstKey) cacheStore.delete(firstKey);
        }
        cacheStore.set(mediaId, cached);
      }
      const total = cached.buffer.length;
      const baseHeaders: Record<string, string> = {
        'Content-Type': cached.contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      };
      const rangeHeader = String(req?.headers?.range || '');
      if (rangeHeader.startsWith('bytes=')) {
        const [rawStart, rawEnd] = rangeHeader.replace(/^bytes=/, '').split('-');
        let start = rawStart ? parseInt(rawStart, 10) : 0;
        let end = rawEnd ? parseInt(rawEnd, 10) : total - 1;
        if (!Number.isFinite(start) || start < 0) start = 0;
        if (!Number.isFinite(end) || end >= total) end = total - 1;
        if (start > end || start >= total) {
          return {
            __rawResponse: true,
            status: 416,
            headers: { ...baseHeaders, 'Content-Range': `bytes */${total}` },
            body: Buffer.alloc(0),
          };
        }
        const slice = cached.buffer.subarray(start, end + 1);
        return {
          __rawResponse: true,
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Content-Length': String(slice.length),
          },
          body: slice,
        };
      }
      return {
        __rawResponse: true,
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': String(total) },
        body: cached.buffer,
      };
    } catch (error) {
      const d = safeErrorDetails(error);
      return json({ ok: false, error: 'gift_media_stream_failed', ...d }, 503);
    }
  };
}

export const handler = router({
  'GET /api/admin/module-data/:module': [
    requireAuth(),
    async ({ user, params }) => {
      const email = String(user?.email || '').trim().toLowerCase();
      if (!email) return json({ ok: false, error: 'verified_email_required' }, 403);
      try {
        const access = await getSubAdminAccess(email);
        if (!access) return json({ ok: false, error: 'not_authorized' }, 403);
        const moduleName = String(params.module || '');
        const { firestore } = await getAdminFirestore();
        const take = async (name: string, maxRows = 500) => {
          const snap = await firestore.collection(name).limit(maxRows).get();
          return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
        };
        let collections: string[] = [];
        let records: Record<string, unknown>[] = [];
        if (moduleName === 'store') {
          collections = ['gifts', 'advancedGifts', 'store_items'];
        } else if (moduleName === 'moderation') {
          collections = ['moderators', 'reports', 'user_reports', 'adminActions', 'security_events'];
        } else if (moduleName === 'vip') {
          const users = await take('users', 2000);
          records = users.filter(
            (u: any) => Number(u.vipLevel ?? u.vip ?? 0) > 0 || Number(u.level ?? u.currentLevel ?? 0) > 0,
          );
          return json({ ok: true, module: moduleName, collections: ['users'], records, count: records.length });
        } else if (moduleName === 'transactions') {
          collections = ['finance_ledger', 'coin_transactions', 'giftTransactions', 'agencyTransactions'];
        } else if (moduleName === 'staff') {
          collections = ['admin_access'];
        } else if (moduleName === 'audit') {
          collections = ['admin_audit_logs', 'adminActions', 'security_events'];
        } else if (moduleName === 'support') {
          collections = ['support_tickets', 'reports', 'user_reports'];
        } else if (moduleName === 'settings') {
          collections = ['app_settings', 'app_controls', 'banners', 'announcements'];
        } else {
          return json({ ok: false, error: 'unknown_module' }, 404);
        }
        for (const collectionName of collections) {
          try {
            const rows = await take(collectionName, 500);
            records.push(...rows.map((row) => ({ ...row, _sourceCollection: collectionName })));
          } catch (error) {
            console.error('Module collection read failed:', collectionName, error instanceof Error ? error.message : 'unknown');
          }
        }
        records.sort((a: any, b: any) => {
          const stamp = (x: any) => stampMs(x.createdAt ?? x.updatedAt ?? x.timestamp ?? x.created_at);
          return stamp(b) - stamp(a);
        });
        return json({ ok: true, module: moduleName, collections, records, count: records.length });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Admin module data read failed:', params.module, d);
        return json({ ok: false, error: 'module_data_read_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/access': [
    requireAuth(),
    async ({ user }) => {
      const email = String(user?.email || '').trim().toLowerCase();
      if (!email) return json({ ok: false, error: 'verified_email_required' }, 403);
      try {
        const access = await getSubAdminAccess(email);
        return access ? json(access) : json({ ok: false, error: 'not_authorized' }, 403);
      } catch (e) {
        console.error('Access lookup failed:', e instanceof Error ? e.message : 'unknown');
        return json({ ok: false, error: 'access_lookup_failed' }, 503);
      }
    },
  ],

  'GET /api/admin/dashboard': [
    requireAuth(),
    async ({ user, query }) => {
      const email = String(user?.email || '').trim().toLowerCase();
      if (!email) return json({ ok: false, error: 'verified_email_required' }, 403);
      try {
        const access = await getSubAdminAccess(email);
        if (!access) return json({ ok: false, error: 'not_authorized' }, 403);
        const { firestore, projectId } = await getAdminFirestore();
        const range = String(query?.range || 'Last 7 Days');
        const days = range === 'Today' ? 1 : range === 'Last 30 Days' ? 30 : range === 'This Month' ? new Date().getDate() : 7;
        const now = Date.now();
        const cutoffMs = now - days * 86400000;

        const [usersSnap, agenciesSnap, reqSnap, giftTxSnap, coinTxSnap, auditSnap, reelsSnap, allCols] =
          await Promise.all([
            firestore.collection('users').limit(3000).get(),
            firestore.collection('agencies').limit(300).get().catch(() => null),
            firestore.collection('agency_requests').limit(200).get().catch(() => null),
            firestore.collection('giftTransactions').limit(500).get().catch(() => null),
            firestore.collection('coin_transactions').limit(500).get().catch(() => null),
            firestore.collection('admin_audit_logs').limit(100).get().catch(() => null),
            firestore.collection('reels').limit(500).get().catch(() => null),
            firestore.listCollections(),
          ]);

        const totalUsers = usersSnap.size;
        let totalCoins = 0;
        let vipUsers = 0;
        let hostUsers = 0;
        let agencyUsers = 0;

        const bucketCount = Math.min(Math.max(days, 1), 14);
        const growthBuckets: Array<{ label: string; count: number; start: number; end: number }> = [];
        const spanMs = Math.max(86400000, days * 86400000);
        const stepMs = spanMs / bucketCount;
        for (let i = 0; i < bucketCount; i++) {
          const start = now - spanMs + i * stepMs;
          const end = start + stepMs;
          const dObj = new Date(end);
          growthBuckets.push({
            label: `${dObj.getMonth() + 1}/${dObj.getDate()}`,
            count: 0,
            start,
            end,
          });
        }

        for (const docSnap of usersSnap.docs) {
          const d = docSnap.data() as Record<string, unknown>;
          totalCoins += Math.max(0, Number(d.coins ?? d.coinBalance ?? d.diamonds ?? 0) || 0);
          if (Number(d.vipLevel ?? d.vip ?? 0) > 0) vipUsers++;
          if (d.agencyId || d.hostAgencyId || d.isHost === true || String(d.role || '').toLowerCase() === 'host') {
            hostUsers++;
          }
          if (d.isAgencyOwner === true || String(d.role || '').toLowerCase().includes('agency')) {
            agencyUsers++;
          }
          const created = stampMs(d.createdAt ?? d.createdAtMs ?? d.joinedAt);
          if (created > 0) {
            for (const b of growthBuckets) {
              if (created >= b.start && created <= b.end) {
                b.count += 1;
                break;
              }
            }
          }
        }

        const regularUsers = Math.max(0, totalUsers - vipUsers - hostUsers - agencyUsers);

        // Scan live/party collections with accurate active status
        const liveCandidates = allCols.filter((c) => LIVE_COLLECTION_RE.test(c.id));
        let liveUsers = 0;
        let partyRooms = 0;
        let liveSessions = 0;
        for (const col of liveCandidates) {
          try {
            const snap = await col.limit(500).get();
            for (const docSnap of snap.docs) {
              const d = docSnap.data() as Record<string, unknown>;
              const norm = normalizeLive(col.id, docSnap.id, d);
              if (norm.status !== 'Active') continue;
              if (norm.type === 'Party') partyRooms++;
              else liveSessions++;
              liveUsers += norm.users;
            }
          } catch {
            continue;
          }
        }

        const reels = reelsSnap?.size ?? 0;
        let reportedReels = 0;
        if (reelsSnap) {
          for (const docSnap of reelsSnap.docs) {
            const d = docSnap.data() as Record<string, unknown>;
            if (d.isReported === true || Number(d.reportCount ?? d.reportsCount ?? 0) > 0 || String(d.status || '').toLowerCase() === 'reported') {
              reportedReels++;
            }
          }
        }

        const agenciesList = (agenciesSnap?.docs || []).map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          return {
            id: docSnap.id,
            name: String(d.name || 'Agency'),
            type: String(d.type || 'Agency'),
            status: String(d.status || 'Active'),
            coinBalance: Math.max(0, Number(d.agencyBalance ?? d.coinBalance ?? d.coins ?? 0) || 0),
          };
        });
        const topAgencies = [...agenciesList]
          .sort((a, b) => b.coinBalance - a.coinBalance)
          .slice(0, 6);

        const pendingAgencyRequests = (reqSnap?.docs || []).filter(
          (docSnap) => String(docSnap.data()?.status || 'Pending') === 'Pending',
        ).length;

        let giftsSent = 0;
        if (giftTxSnap) {
          for (const docSnap of giftTxSnap.docs) {
            const d = docSnap.data() as Record<string, unknown>;
            const ms = stampMs(d.createdAt ?? d.timestamp);
            if (!ms || ms >= cutoffMs) giftsSent++;
          }
        }

        let coinsPurchased = 0;
        if (coinTxSnap) {
          for (const docSnap of coinTxSnap.docs) {
            const d = docSnap.data() as Record<string, unknown>;
            const ms = stampMs(d.createdAt ?? d.timestamp);
            if (!ms || ms >= cutoffMs) {
              coinsPurchased += Math.abs(Number(d.amount ?? d.coins ?? 0) || 0);
            }
          }
        }

        const recentEvents = (auditSnap?.docs || [])
          .map((docSnap) => {
            const d = docSnap.data() as Record<string, unknown>;
            const ms = stampMs(d.createdAt ?? d.timestamp);
            return {
              id: docSnap.id,
              title: String(d.action || d.type || 'Admin Action'),
              detail: String(d.description || d.target || 'Recorded in Firestore'),
              actor: String(d.actor || d.createdBy || d.adminEmail || 'Admin'),
              time: ms ? new Date(ms).toLocaleString() : 'Recent',
              _ms: ms,
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .slice(0, 8)
          .map(({ _ms, ...rest }) => rest);

        return json({
          ok: true,
          totalUsers,
          liveUsers,
          partyRooms,
          liveSessions,
          reels,
          reportedReels,
          totalCoins,
          vipUsers,
          hostUsers,
          agencyUsers,
          regularUsers,
          giftsSent,
          coinsPurchased,
          agenciesCount: agenciesList.length,
          pendingAgencyRequests,
          topAgencies,
          recentEvents,
          growthSeries: growthBuckets.map((b) => ({ label: b.label, count: b.count })),
          projectId,
        });
      } catch (e) {
        console.error('Dashboard read failed:', e instanceof Error ? e.message : 'unknown');
        return json(
          {
            ok: false,
            error: 'dashboard_read_failed',
            message: e instanceof Error ? e.message : 'Unknown dashboard error',
          },
          503,
        );
      }
    },
  ],

  'GET /api/admin/advanced-gifts': [
    requireAuth(),
    permissionGuard('Gift Management', 'View'),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const snap = await firestore.collection('advancedGifts').limit(1000).get();
        const gifts = snap.docs
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            const status = String(x.status || x.publishStatus || 'draft').toLowerCase();
            const media = String(
              x.optimizedFileUrl || x.animationUrl || x.assetUrl || x.downloadUrl || x.originalFileUrl || '',
            );
            const active =
              ['published', 'active', 'enabled', 'show', 'visible', 'approved'].includes(status) && !!media;
            return {
              id: d.id,
              ...x,
              sourceCollection: 'advancedGifts',
              coins: Number(x.coins || x.costInCoins || 0),
              order: Number(x.priority || x.order || 50),
              status: active ? 'Active' : 'Inactive',
              show: active,
              assetUrl: media,
              animationUrl: media,
              iconUrl: String(x.thumbnailUrl || x.previewImageUrl || x.iconUrl || ''),
              format: String(x.format || 'WEBM').toUpperCase(),
              duration: Math.max(1, Math.round(Number(x.durationMs || x.duration || 3000) / 1000)),
              special: x.isTestGift ? 'Special' : 'Normal',
            };
          })
          .sort((a: any, b: any) => a.order - b.order);
        return json({ ok: true, gifts, count: gifts.length });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'advanced_gift_catalog_read_failed', ...d }, 503);
      }
    },
  ],

  'PUT /api/admin/advanced-gifts/:id': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('advancedGifts').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'advanced_gift_not_found' }, 404);
        const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
        if (data.name !== undefined) patch.name = String(data.name);
        if (data.coins !== undefined) {
          const n = Number(data.coins);
          if (!Number.isSafeInteger(n) || n < 1) return json({ ok: false, error: 'invalid_coin_value' }, 400);
          patch.coins = n;
        }
        if (data.category !== undefined) patch.category = String(data.category);
        if (data.icon !== undefined) patch.icon = String(data.icon);
        if (data.order !== undefined) patch.priority = Math.max(1, Math.min(100, Number(data.order) || 50));
        if (data.status !== undefined) patch.status = String(data.status) === 'Active' ? 'published' : 'disabled';
        if (data.show === false) patch.status = 'disabled';
        if (data.show === true && data.status === undefined) patch.status = 'published';
        if (data.description !== undefined) patch.description = String(data.description);
        await ref.set(patch, { merge: true });
        await writeAuditLog(firestore, user, {
          action: 'Update Advanced Gift',
          category: 'Store & Gifts',
          target: String(patch.name || params.id),
          targetId: params.id,
          description: 'Updated advanced gift record in Firestore.',
        });
        const saved = await ref.get();
        return json({ ok: true, gift: { id: saved.id, ...saved.data() } });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'advanced_gift_update_failed', ...d }, 503);
      }
    },
  ],

  'DELETE /api/admin/advanced-gifts/:id': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ params, user }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('advancedGifts').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'advanced_gift_not_found' }, 404);
        await ref.delete();
        await writeAuditLog(firestore, user, {
          action: 'Delete Advanced Gift',
          category: 'Store & Gifts',
          target: String(snap.data()?.name || params.id),
          targetId: params.id,
          description: 'Deleted advanced gift from Firestore.',
        });
        return json({ ok: true, deleted: true });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'advanced_gift_delete_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/gifts': [
    requireAuth(),
    permissionGuard('Gift Management', 'View'),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const pack = [
          {
            id: 'gift_5651',
            name: 'Golden Dove Heart',
            coins: 10,
            order: 10,
            iconUrl: 'https://alphamate.app/assets/gifts/gift_5651.png',
            thumbnailUrl: 'https://alphamate.app/assets/gifts/gift_5651.png',
            imageUrl: 'https://alphamate.app/assets/gifts/gift_5651.png',
            animationUrl: 'https://alphamate.app/assets/gifts/gift_5651.webm',
            durationMs: 8388,
            description: 'Golden Dove Heart animated gift',
          },
          {
            id: 'gift_6331',
            name: 'Butterfly Heart',
            coins: 10,
            order: 11,
            iconUrl: 'https://alphamate.app/assets/gifts/gift_6331.png',
            thumbnailUrl: 'https://alphamate.app/assets/gifts/gift_6331.png',
            imageUrl: 'https://alphamate.app/assets/gifts/gift_6331.png',
            animationUrl: 'https://alphamate.app/assets/gifts/gift_6331.webm',
            durationMs: 5100,
            description: 'Butterfly Heart animated gift',
          },
          {
            id: 'gift_6370',
            name: 'Snow Leopard',
            coins: 10,
            order: 12,
            iconUrl: 'https://alphamate.app/assets/gifts/gift_6370.png',
            thumbnailUrl: 'https://alphamate.app/assets/gifts/gift_6370.png',
            imageUrl: 'https://alphamate.app/assets/gifts/gift_6370.png',
            animationUrl: 'https://alphamate.app/assets/gifts/gift_6370.webm',
            durationMs: 6043,
            description: 'Snow Leopard animated gift',
          },
        ];
        const packRefs = pack.map((g) => firestore.collection('gifts').doc(g.id));
        const packSnaps = await Promise.all(packRefs.map((ref) => ref.get()));
        const packBatch = firestore.batch();
        let packAdded = 0;
        pack.forEach((g, i) => {
          if (!packSnaps[i].exists) {
            packBatch.create(packRefs[i], {
              ...g,
              costInCoins: g.coins,
              reward: 0,
              level: 0,
              special: 'Special',
              category: 'Special',
              icon: '🎬',
              format: 'webm',
              animationFormat: 'webm',
              giftKind: 'animated',
              status: 'Active',
              isActive: true,
              show: true,
              priority: g.order,
              assetUrl: g.animationUrl,
              originalFileUrl: g.animationUrl,
              optimizedFileUrl: g.animationUrl,
              displayMode: 'semi_transparent',
              animationMode: 'semi_transparent',
              transparencyStatus: 'opaque_no_alpha',
              opacity: 100,
              position: 'fullscreen',
              scale: 1,
              playbackSpeed: 1,
              loop: false,
              enableSound: true,
              enableParticles: true,
              edgeFeather: true,
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
              createdBy: 'admin_gift_media_pack',
            });
            packAdded++;
          }
        });
        if (packAdded) await packBatch.commit();
        const snap = await firestore.collection('gifts').limit(1000).get();
        const gifts = snap.docs
          .map((d) => ({ id: d.id, sourceCollection: 'gifts', ...d.data() }))
          .sort((a: any, b: any) => Number(a.order || a.priority || 0) - Number(b.order || b.priority || 0));
        const meta = await firestore.collection('gift_catalog_meta').doc('categories').get();
        const categories = Array.isArray(meta.data()?.categories) ? meta.data()?.categories : [];
        return json({ ok: true, gifts, categories, count: gifts.length });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'gift_catalog_read_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/public/gift-media/:mediaId/:filename': [streamGiftMediaHandler()],
  'GET /api/public/gift-media/:mediaId': [streamGiftMediaHandler()],

  'POST /api/admin/gifts/media': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ req, body, rawBody, query, user }: any) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const base64 = String(data.base64 || '');
        const hasRaw = Buffer.isBuffer(rawBody) && rawBody.length > 0 && !base64;
        const buffer = hasRaw ? rawBody : base64 ? Buffer.from(base64, 'base64') : Buffer.alloc(0);
        const kind = String(query?.kind || data.kind || '');
        const filename = String(query?.filename || data.filename || 'media.bin')
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(-120);
        const contentType = String(
          query?.contentType || data.contentType || req?.headers?.['content-type'] || 'application/octet-stream',
        )
          .split(';')[0]
          .trim();
        if (!buffer.length || !['icon', 'animation'].includes(kind)) {
          return json(
            { ok: false, error: 'media_file_and_kind_required', message: 'Media file and kind (icon or animation) are required.' },
            400,
          );
        }
        if (buffer.length > 16 * 1024 * 1024) {
          return json({ ok: false, error: 'media_file_too_large', message: 'Media file must be 16 MB or smaller.' }, 413);
        }
        const { firestore, app, storageBucket, projectId } = await getAdminFirestore();
        const giftId = String(query?.giftId || data.giftId || 'new-gift').replace(/[^a-zA-Z0-9_-]/g, '_');
        const path = 'gift-gallery/' + giftId + '/' + kind + '-' + Date.now() + '-' + filename;
        const token = randomUUID();
        const bucketCandidates = Array.from(
          new Set(
            [
              String(app.options?.storageBucket || ''),
              String(storageBucket || ''),
              projectId ? `${projectId}.firebasestorage.app` : '',
              projectId ? `${projectId}.appspot.com` : '',
            ].filter(Boolean),
          ),
        );
        for (const bucketName of bucketCandidates) {
          try {
            const file = getStorage(app).bucket(bucketName).file(path);
            await file.save(buffer, {
              resumable: false,
              metadata: { contentType, metadata: { firebaseStorageDownloadTokens: token } },
            });
            const url =
              'https://firebasestorage.googleapis.com/v0/b/' +
              encodeURIComponent(bucketName) +
              '/o/' +
              encodeURIComponent(path) +
              '?alt=media&token=' +
              token;
            return json({ ok: true, media: { path, url, bucket: bucketName, contentType, kind, storage: 'firebase' } });
          } catch {
            continue;
          }
        }
        const mediaId = 'gm_' + Date.now() + '_' + randomUUID().replace(/-/g, '').slice(0, 12);
        const chunkSize = 480 * 1024;
        const chunkCount = Math.max(1, Math.ceil(buffer.length / chunkSize));
        const metaRef = firestore.collection('gift_media_assets').doc(mediaId);
        await metaRef.set({
          mediaId,
          giftId,
          kind,
          filename,
          contentType,
          byteLength: buffer.length,
          chunkCount,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: String(user?.email || ADMIN_EMAILS[0]),
        });
        for (let i = 0; i < chunkCount; i++) {
          const slice = buffer.subarray(i * chunkSize, (i + 1) * chunkSize);
          await metaRef.collection('chunks').doc(String(i)).set({ index: i, data: slice.toString('base64') });
        }
        const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'admin2.alphamate.app')
          .split(',')[0]
          .trim();
        const proto = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host) ? 'http' : 'https';
        const url = `${proto}://${host}/api/public/gift-media/${encodeURIComponent(mediaId)}/${encodeURIComponent(filename)}`;
        const cacheStore = ((globalThis as any).__giftMediaCache ||= new Map());
        if (cacheStore.size >= 24) {
          const firstKey = cacheStore.keys().next().value;
          if (firstKey) cacheStore.delete(firstKey);
        }
        cacheStore.set(mediaId, { buffer, contentType, filename });
        return json({
          ok: true,
          media: { path: `gift_media_assets/${mediaId}`, mediaId, url, contentType, kind, storage: 'firestore-cdn' },
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json(
          { ok: false, error: 'gift_media_upload_failed', message: d.diagnosticMessage || 'Gift media upload failed.', ...d },
          503,
        );
      }
    },
  ],

  'POST /api/admin/gifts': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ body, user }) => {
      try {
        const d = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const name = String(d.name || '').trim();
        const coins = Math.max(0, Math.floor(Number(d.coins)));
        if (!name || !Number.isFinite(Number(d.coins)) || coins < 0) {
          return json({ ok: false, error: 'gift_name_and_valid_coin_price_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const requestedId = String(d.id || '').trim();
        const validCustomId = /^[a-zA-Z0-9_.\-]{2,120}$/.test(requestedId) ? requestedId : '';
        let ref = validCustomId ? firestore.collection('gifts').doc(validCustomId) : firestore.collection('gifts').doc();
        if (validCustomId && (await ref.get()).exists) ref = firestore.collection('gifts').doc();
        const now = FieldValue.serverTimestamp();
        const iconUrl = String(d.iconUrl || d.imageUrl || d.thumbnailUrl || '');
        const animationUrl = String(d.animationUrl || '');
        const formatLower = String(d.format || (animationUrl ? 'webm' : 'png')).toLowerCase();
        const duration = Math.max(1, Math.min(60, Math.round(Number(d.duration || 3))));
        const opacity = Math.max(10, Math.min(100, Math.round(Number(d.opacity ?? 100) || 100)));
        const enableSound = d.enableSound !== false;
        const soundVolume = Math.max(0, Math.min(100, Math.round(Number(d.soundVolume ?? d.volume ?? 85))));
        const animMode = String(d.animationMode || d.displayMode || 'overlay').toLowerCase().replace(/[\s-]+/g, '_');
        const blendMode = String(d.blendMode || (animMode === 'transparent' ? 'screen' : 'normal'));
        const order = Math.max(1, Math.floor(Number(d.order || 1)));
        const level = Math.max(0, Math.floor(Number(d.level || 0)));
        const reward = Math.max(0, Math.floor(Number(d.reward || 0)));
        const special = String(d.special || 'Normal');
        const isActive = String(d.status || 'Active') === 'Active';
        const show = d.show !== false;
        const record = {
          giftId: ref.id,
          name,
          title: name,
          category: String(d.category || 'Popular'),
          coins,
          coinCost: coins,
          costInCoins: coins,
          price: coins,
          reward,
          rewardPoints: reward,
          level,
          minLevel: level,
          special,
          isSpecial: special === 'Special',
          isEvent: special === 'Event',
          status: isActive ? 'Active' : 'Inactive',
          isActive,
          active: isActive,
          show,
          visible: show,
          order,
          sortOrder: order,
          priority: order,
          format: formatLower,
          animationFormat: formatLower,
          giftKind: animationUrl || ['mp4', 'webm', 'svga', 'gif'].includes(formatLower) ? 'animated' : 'static',
          animationType: String(d.animationType || 'sparkle'),
          animation: String(d.animationType || 'sparkle'),
          duration,
          durationMs: Math.max(1500, duration * 1000),
          description: String(d.description || ''),
          icon: String(d.icon || '🎁'),
          emoji: String(d.icon || '🎁'),
          iconUrl,
          iconPath: String(d.iconPath || ''),
          thumbnailUrl: iconUrl,
          imageUrl: iconUrl,
          animationUrl,
          assetUrl: animationUrl || iconUrl,
          originalFileUrl: animationUrl,
          optimizedFileUrl: animationUrl,
          svgaUrl: formatLower === 'svga' || animationUrl.toLowerCase().includes('.svga') ? animationUrl : '',
          animationPath: String(d.animationPath || ''),
          assetPath: String(d.assetPath || d.animationPath || d.iconPath || ''),
          assetName: String(d.assetName || ''),
          animationMode: animMode,
          displayMode: animMode,
          blendMode,
          opacity,
          position: String(d.position || 'fullscreen'),
          scale: Math.max(0.5, Math.min(1.5, Number(d.scale ?? 1) || 1)),
          playbackSpeed: Number(d.playbackSpeed ?? 1),
          enableSound,
          soundEnabled: enableSound,
          soundVolume,
          volume: soundVolume,
          audioVolume: soundVolume,
          enableParticles: true,
          edgeFeather: true,
          loop: d.loop === true,
          createdAt: now,
          updatedAt: now,
          createdBy: String(user?.email || ADMIN_EMAILS[0]),
          updatedBy: String(user?.email || ADMIN_EMAILS[0]),
        };
        await ref.set(record);
        await writeAuditLog(firestore, user, {
          action: 'Create Gift',
          category: 'Store & Gifts',
          target: name,
          targetId: ref.id,
          description: `Created gift "${name}" (${coins} coins, ${formatLower}).`,
        });
        return json({ ok: true, gift: { id: ref.id, ...record } });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'gift_create_failed', ...d }, 503);
      }
    },
  ],

  'PUT /api/admin/gifts/:id': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const d = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('gifts').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'gift_not_found' }, 404);
        const allowed = [
          'name',
          'category',
          'coins',
          'reward',
          'level',
          'special',
          'status',
          'show',
          'order',
          'format',
          'duration',
          'description',
          'icon',
          'iconUrl',
          'iconPath',
          'animationUrl',
          'animationPath',
          'assetPath',
          'assetName',
          'animationMode',
          'animationType',
          'blendMode',
          'opacity',
          'position',
          'scale',
          'playbackSpeed',
          'enableSound',
          'soundVolume',
          'loop',
        ];
        const patch: Record<string, unknown> = {
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: String(user?.email || ADMIN_EMAILS[0]),
        };
        for (const key of allowed) if (d[key] !== undefined) patch[key] = d[key];
        if (patch.name !== undefined) patch.title = String(patch.name);
        if (patch.status !== undefined) {
          const act = String(patch.status) === 'Active';
          patch.isActive = act;
          patch.active = act;
          if (patch.show === undefined) {
            patch.show = act;
            patch.visible = act;
          }
        }
        if (patch.show !== undefined) patch.visible = patch.show !== false;
        if (patch.coins !== undefined) {
          const c = Math.max(0, Math.floor(Number(patch.coins)));
          patch.coins = c;
          patch.coinCost = c;
          patch.costInCoins = c;
          patch.price = c;
        }
        if (patch.reward !== undefined) patch.rewardPoints = Number(patch.reward);
        if (patch.level !== undefined) patch.minLevel = Number(patch.level);
        if (patch.special !== undefined) {
          patch.isSpecial = patch.special === 'Special';
          patch.isEvent = patch.special === 'Event';
        }
        if (patch.order !== undefined) {
          const o = Number(patch.order);
          patch.sortOrder = o;
          patch.priority = o;
        }
        if (patch.format !== undefined) {
          const f = String(patch.format).toLowerCase();
          patch.format = f;
          patch.animationFormat = f;
        }
        if (patch.duration !== undefined) patch.durationMs = Math.max(1500, Number(patch.duration) * 1000);
        if (patch.icon !== undefined) patch.emoji = patch.icon;
        if (patch.iconUrl !== undefined) {
          patch.thumbnailUrl = patch.iconUrl;
          patch.imageUrl = patch.iconUrl;
        }
        if (patch.animationUrl !== undefined) {
          const au = String(patch.animationUrl);
          patch.assetUrl = au || String(patch.iconUrl || '');
          patch.originalFileUrl = au;
          patch.optimizedFileUrl = au;
          patch.giftKind = au ? 'animated' : 'static';
        }
        if (patch.animationType !== undefined) patch.animation = patch.animationType;
        if (patch.animationMode !== undefined) {
          const m = String(patch.animationMode).toLowerCase().replace(/[\s-]+/g, '_');
          patch.animationMode = m;
          patch.displayMode = m;
        }
        if (patch.enableSound !== undefined) patch.soundEnabled = patch.enableSound !== false;
        if (patch.soundVolume !== undefined) {
          const v = Math.max(0, Math.min(100, Math.round(Number(patch.soundVolume))));
          patch.soundVolume = v;
          patch.volume = v;
          patch.audioVolume = v;
        }
        await ref.set(patch, { merge: true });
        await writeAuditLog(firestore, user, {
          action: 'Update Gift',
          category: 'Store & Gifts',
          target: String(patch.name || snap.data()?.name || params.id),
          targetId: params.id,
          description: `Updated gift ${params.id} in Firestore.`,
        });
        const saved = await ref.get();
        return json({ ok: true, gift: { id: ref.id, ...saved.data() } });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'gift_update_failed', ...d }, 503);
      }
    },
  ],

  'DELETE /api/admin/gifts/:id': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ params, user }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('gifts').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'gift_not_found' }, 404);
        await ref.delete();
        await writeAuditLog(firestore, user, {
          action: 'Delete Gift',
          category: 'Store & Gifts',
          target: String(snap.data()?.name || params.id),
          targetId: params.id,
          description: `Deleted gift ${params.id} from Firestore.`,
        });
        return json({ ok: true, deleted: true });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'gift_delete_failed', ...d }, 503);
      }
    },
  ],

  'PUT /api/admin/gift-categories': [
    requireAuth(),
    permissionGuard('Gift Management', 'Manage'),
    async ({ body, user }) => {
      try {
        const d = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const categories = Array.isArray(d.categories)
          ? Array.from(new Set(d.categories.map((v) => String(v).trim()).filter(Boolean))).slice(0, 80)
          : [];
        if (!categories.length) return json({ ok: false, error: 'categories_required' }, 400);
        const { firestore } = await getAdminFirestore();
        await firestore.collection('gift_catalog_meta').doc('categories').set(
          {
            categories,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: String(user?.email || ADMIN_EMAILS[0]),
          },
          { merge: true },
        );
        return json({ ok: true, categories });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'gift_categories_save_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/firebase-status': [
    requireAuth(),
    permissionGuard('Dashboard', 'View'),
    async () => {
      try {
        const { firestore, projectId } = await getAdminFirestore();
        const collections = await firestore.listCollections();
        return json({
          ok: true,
          firebase: {
            connected: true,
            projectId,
            databaseId: DATABASE_ID,
            collectionCount: collections.length,
          },
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Firebase status check failed:', d);
        return json({ ok: false, firebase: { connected: false }, error: 'firebase_connection_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/users': [
    requireAuth(),
    permissionGuard('User Management', 'View'),
    async ({ query }) => {
      try {
        const { firestore, projectId } = await getAdminFirestore();
        const n = Number(query.limit || 200);
        const limitNum = Number.isFinite(n) ? Math.min(500, Math.max(1, Math.floor(n))) : 200;
        const col = firestore.collection('users');
        const [snap, count] = await Promise.all([col.limit(limitNum).get(), col.count().get()]);
        const users = snap.docs.map((doc) => safeUserRecord(doc.id, doc.data() as Record<string, unknown>));
        return json({
          ok: true,
          collection: 'users',
          projectId,
          count: users.length,
          totalCount: count.data().count,
          users,
          nextCursor: snap.docs.length === limitNum ? snap.docs[snap.docs.length - 1].id : null,
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Firestore users read failed:', d);
        return json({ ok: false, error: 'users_read_failed', ...d, message: 'Could not read the Alpha Mate users collection.' }, 503);
      }
    },
  ],

  'GET /api/admin/user-warnings': [
    requireAuth(),
    permissionGuard('User Management', 'View'),
    async ({ query }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const userIdFilter = String(query?.userId || '').trim();
        const snap = userIdFilter
          ? await firestore.collection('user_warnings').where('userId', '==', userIdFilter).limit(200).get()
          : await firestore.collection('user_warnings').limit(300).get();
        const warnings = snap.docs
          .map((doc) => {
            const d = doc.data() as Record<string, unknown>;
            return {
              id: doc.id,
              userId: String(d.userId || d.uid || ''),
              message: String(d.message || d.reason || ''),
              status: String(d.status || 'Issued'),
              createdBy: String(d.createdBy || d.issuedBy || 'Admin'),
              createdAt: asIso(d.createdAt),
              _ms: stampMs(d.createdAt),
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .map(({ _ms, ...rest }) => rest);
        return json({ ok: true, warnings });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'warnings_read_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/users/:id/history': [
    requireAuth(),
    permissionGuard('User Management', 'View'),
    async ({ params }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const userId = String(params.id || '').trim();
        const userRef = firestore.collection('users').doc(userId);
        const [txSnap, warnSnap, sessionSnap, auditSnap] = await Promise.all([
          firestore.collection('coin_transactions').where('userId', '==', userId).limit(50).get().catch(() => null),
          firestore.collection('user_warnings').where('userId', '==', userId).limit(50).get().catch(() => null),
          userRef.collection('deviceSessions').limit(25).get().catch(() => null),
          firestore.collection('admin_audit_logs').where('targetId', '==', userId).limit(50).get().catch(() => null),
        ]);
        const transactions = (txSnap?.docs || [])
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              type: String(x.type || 'Transaction'),
              direction: String(x.direction || ''),
              amount: Number(x.amount || 0),
              balanceBefore: x.balanceBefore ?? null,
              balanceAfter: x.balanceAfter ?? null,
              reason: String(x.reason || ''),
              createdBy: String(x.createdBy || x.adminEmail || 'System'),
              createdAt: asIso(x.createdAt),
              _ms: stampMs(x.createdAt),
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .map(({ _ms, ...rest }) => rest);
        const warnings = (warnSnap?.docs || [])
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              message: String(x.message || x.reason || ''),
              status: String(x.status || 'Issued'),
              createdBy: String(x.createdBy || x.issuedBy || 'Admin'),
              createdAt: asIso(x.createdAt),
              _ms: stampMs(x.createdAt),
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .map(({ _ms, ...rest }) => rest);
        const sessions = (sessionSnap?.docs || []).map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            device: pickStr(x, ['deviceModel', 'model', 'deviceName'], 'Mobile Device'),
            ip: pickStr(x, ['ipAddress', 'lastIp', 'ip'], 'Not recorded'),
            location: formatLocation(x.location || x.deviceLocation) || 'Not recorded',
            lastSeen: asIso(x.lastSeenAt || x.updatedAt || x.createdAt),
          };
        });
        const audit = (auditSnap?.docs || [])
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              action: String(x.action || 'Admin Action'),
              description: String(x.description || ''),
              actor: String(x.actor || x.createdBy || 'Admin'),
              createdAt: asIso(x.createdAt),
              _ms: stampMs(x.createdAt),
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .map(({ _ms, ...rest }) => rest);
        return json({ ok: true, userId, transactions, warnings, sessions, audit });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'user_history_failed', ...d }, 503);
      }
    },
  ],

  'PUT /api/admin/users/:id': [
    requireAuth(),
    permissionGuard('User Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const patch = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const allowed = ['name', 'username', 'email', 'phone', 'level', 'vip', 'verified', 'coins', 'party', 'live', 'status', 'reason'];
        const keys = Object.keys(patch).filter((k) => allowed.includes(k));
        if (!keys.length) return json({ ok: false, error: 'no_valid_fields' }, 400);
        for (const k of ['level', 'vip', 'coins']) {
          if (k in patch && (!Number.isFinite(Number(patch[k])) || Number(patch[k]) < 0)) {
            return json({ ok: false, error: 'invalid_numeric_value', field: k }, 400);
          }
        }
        for (const k of ['verified', 'party', 'live']) {
          if (k in patch && typeof patch[k] !== 'boolean') {
            return json({ ok: false, error: 'invalid_boolean_value', field: k }, 400);
          }
        }
        const ref = firestore.collection('users').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'user_not_found' }, 404);
        const existing = snap.data() as Record<string, unknown>;
        const aliases: Record<string, string[]> = {
          name: ['displayName', 'name', 'fullName'],
          username: ['username', 'userName', 'handle'],
          email: ['email', 'emailAddress'],
          phone: ['phoneNumber', 'phone', 'mobile'],
          level: ['level', 'currentLevel'],
          vip: ['vip', 'vipLevel'],
          verified: ['isVerified', 'verified', 'blueTick'],
          coins: ['coins', 'coinBalance', 'diamonds'],
          party: ['isPartyEnabled', 'partyEnabled'],
          live: ['isLive', 'liveEnabled'],
        };
        const update: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
          if (key === 'reason') continue;
          if (key === 'status') {
            const status = String(value);
            update.status = status;
            update.isActive = status === 'Active';
            update.isBlocked = status === 'Blocked';
            update.isSuspended = status === 'Suspended';
            update.isDeleted = status === 'Deleted';
            update.moderationReason = status === 'Active' ? FieldValue.delete() : String(patch.reason || 'Admin action');
            update.moderatedAt = status === 'Active' ? FieldValue.delete() : FieldValue.serverTimestamp();
            continue;
          }
          const choices = aliases[key] || [key];
          const target = choices.find((f) => Object.prototype.hasOwnProperty.call(existing, f)) || choices[0];
          update[target] = value;
        }
        update.adminUpdatedAt = FieldValue.serverTimestamp();
        update.adminUpdatedBy = String(user?.email || ADMIN_EMAILS[0]);
        await ref.set(update, { merge: true });
        await writeAuditLog(firestore, user, {
          action: patch.status ? `User Status: ${String(patch.status)}` : 'Update User Profile',
          category: 'User Management',
          target: pickStr(existing, ['displayName', 'name', 'username'], params.id),
          targetId: params.id,
          description: `Updated fields: ${Object.keys(patch).join(', ')}${patch.reason ? ` (${String(patch.reason)})` : ''}`,
        });
        const updated = await ref.get();
        return json({
          ok: true,
          user: safeUserRecord(updated.id, updated.data() as Record<string, unknown>),
          updatedFields: Object.keys(update),
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('User update failed:', d);
        return json({ ok: false, error: 'user_update_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/users/:id/warnings': [
    requireAuth(),
    permissionGuard('User Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const message = typeof data.message === 'string' ? data.message.trim() : '';
        if (!message) return json({ ok: false, error: 'warning_message_required' }, 400);
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('users').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'user_not_found' }, 404);
        await firestore.collection('user_warnings').add({
          userId: params.id,
          message,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: String(user?.email || ADMIN_EMAILS[0]),
          status: 'Issued',
        });
        await ref.set(
          {
            lastAdminWarning: message,
            lastWarningAt: FieldValue.serverTimestamp(),
            warningCount: FieldValue.increment(1),
          },
          { merge: true },
        );
        await writeAuditLog(firestore, user, {
          action: 'Issue User Warning',
          category: 'User Management',
          target: pickStr((snap.data() || {}) as Record<string, unknown>, ['displayName', 'name', 'username'], params.id),
          targetId: params.id,
          description: message,
        });
        return json({ ok: true, warning: { message, status: 'Issued' } });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'warning_create_failed', ...d }, 503);
      }
    },
  ],

  'DELETE /api/admin/users/:id': [
    requireAuth(),
    permissionGuard('User Management', 'Delete'),
    async ({ params, user }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('users').doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'user_not_found' }, 404);
        await ref.set(
          {
            isDeleted: true,
            status: 'Deleted',
            isActive: false,
            deletedAt: FieldValue.serverTimestamp(),
            deletedBy: String(user?.email || ADMIN_EMAILS[0]),
          },
          { merge: true },
        );
        await writeAuditLog(firestore, user, {
          action: 'Delete User Account',
          category: 'User Management',
          target: pickStr((snap.data() || {}) as Record<string, unknown>, ['displayName', 'name', 'username'], params.id),
          targetId: params.id,
          description: 'Soft-deleted user account in Firestore.',
        });
        return json({ ok: true, deleted: true, mode: 'soft_delete' });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'user_delete_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/reels': [
    requireAuth(),
    permissionGuard('Reels / Moments', 'View'),
    async ({ query }) => {
      try {
        const { firestore, app, storageBucket } = await getAdminFirestore();
        const customCol = String(query?.collection || '').trim();
        const listed = await firestore.listCollections();
        const cols = customCol
          ? [firestore.collection(customCol)]
          : listed.filter((c) => REEL_COLLECTION_RE.test(c.id) && !REEL_AUX_RE.test(c.id));
        const reels: any[] = [];
        const sources: string[] = [];
        const profileCache = new Map<string, Record<string, unknown>>();
        for (const col of cols) {
          const snap = await col.limit(500).get();
          if (!snap.empty) {
            sources.push(col.id);
            for (const docSnap of snap.docs) {
              const d = docSnap.data() as Record<string, unknown>;
              if (d.adminHidden === true) continue;
              const r = normalizeReel(col.id, docSnap.id, d);
              const nested = (d.author || d.user || d.owner || {}) as Record<string, unknown>;
              const uid = r.uid || String(first(nested, ['uid', 'userId', 'id'], ''));
              let profile: Record<string, unknown> = {};
              if (uid) {
                if (profileCache.has(uid)) profile = profileCache.get(uid)!;
                else {
                  let us = await firestore.collection('users').doc(uid).get().catch(() => null);
                  if (!us?.exists) {
                    const unique = String(first(d, ['uniqueId', 'userUniqueId'], ''));
                    if (unique) {
                      const q = await firestore.collection('users').where('uniqueId', '==', unique).limit(1).get().catch(() => null);
                      if (q && !q.empty) us = q.docs[0] as any;
                    }
                  }
                  profile = us?.exists ? (us.data() as Record<string, unknown>) : {};
                  profileCache.set(uid, profile);
                }
              }
              const name = String(
                first(
                  profile,
                  ['displayName', 'name', 'fullName', 'username', 'userName'],
                  first(nested, ['displayName', 'name', 'username', 'userName'], r.user),
                ),
              );
              const playableUrl = await resolveReelVideoUrl(app, storageBucket, d, r.mediaUrl);
              const avatar = String(
                first(
                  profile,
                  ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage', 'profileImageUrl', 'dp', 'image'],
                  first(
                    nested,
                    ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage', 'image'],
                    first(d, ['authorPhotoURL', 'authorAvatar', 'userAvatar', 'avatarUrl', 'profileImage', 'dpUrl'], ''),
                  ),
                ),
              );
              const uniqueId = String(
                first(
                  profile,
                  ['uniqueId', 'userUniqueId', 'publicId'],
                  first(nested, ['uniqueId', 'userUniqueId'], first(d, ['uniqueId', 'userUniqueId'], '')),
                ),
              );
              reels.push({
                ...r,
                user: name,
                username: String(
                  first(profile, ['username', 'userName', 'handle'], first(nested, ['username', 'userName', 'handle'], r.username)),
                ),
                uid: uid || r.uid,
                uniqueId,
                avatarUrl: avatar,
                level: Number(first(profile, ['level', 'currentLevel'], r.level)) || r.level,
                vip: Number(first(profile, ['vip', 'vipLevel'], r.vip)) || r.vip,
                blocked: profile.isBlocked === true || profile.reelsUploadBlocked === true || r.blocked,
                mediaUrl: playableUrl,
                videoUrlResolved: !!playableUrl,
              });
            }
          }
        }
        reels.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
        const counts = {
          all: reels.length,
          published: reels.filter((x) => x.status === 'Published').length,
          review: reels.filter((x) => x.status === 'Under Review').length,
          removed: reels.filter((x) => x.status === 'Removed').length,
          reported: reels.filter((x) => x.status === 'Reported').length,
          blocked: new Set(reels.filter((x) => x.blocked).map((x) => x.uid).filter(Boolean)).size,
        };
        return json({
          ok: true,
          reels,
          counts,
          sourceCollections: sources,
          scannedCollections: cols.map((c) => c.id),
          limitPerCollection: 500,
          updatedAt: new Date().toISOString(),
          notice: reels.length
            ? 'Reels and uploader profiles loaded from Firestore.'
            : 'No reel/video/moment records found in matching Firestore collections.',
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Reels read failed:', d);
        return json({ ok: false, error: 'reels_read_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/reels/:collection/:id/comments': [
    requireAuth(),
    permissionGuard('Reels / Moments', 'View'),
    async ({ params }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection(params.collection).doc(params.id);
        const snap = await ref.collection('comments').limit(100).get();
        const comments = snap.docs
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              userId: pickStr(x, ['userId', 'uid', 'authorId']),
              author: pickStr(x, ['displayName', 'userName', 'username', 'authorName', 'name'], 'User'),
              text: pickStr(x, ['text', 'comment', 'body', 'message', 'content']),
              createdAt: asIso(x.createdAt ?? x.timestamp),
              _ms: stampMs(x.createdAt ?? x.timestamp),
            };
          })
          .sort((a, b) => b._ms - a._ms)
          .map(({ _ms, ...rest }) => rest);
        return json({ ok: true, comments });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'reel_comments_read_failed', ...d }, 503);
      }
    },
  ],

  'DELETE /api/admin/reels/:collection/:id/comments/:commentId': [
    requireAuth(),
    permissionGuard('Reels / Moments', 'Manage'),
    async ({ params, user }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const reelRef = firestore.collection(params.collection).doc(params.id);
        const commentRef = reelRef.collection('comments').doc(params.commentId);
        const snap = await commentRef.get();
        if (!snap.exists) return json({ ok: false, error: 'comment_not_found' }, 404);
        await commentRef.delete();
        const reelSnap = await reelRef.get();
        if (reelSnap.exists) {
          const d = reelSnap.data() as Record<string, unknown>;
          const commentField = ['comments', 'commentCount', 'totalComments'].find((k) =>
            Object.prototype.hasOwnProperty.call(d, k),
          );
          if (commentField && Number(d[commentField] || 0) > 0) {
            await reelRef.set({ [commentField]: FieldValue.increment(-1) }, { merge: true });
          }
        }
        await writeAuditLog(firestore, user, {
          action: 'Delete Reel Comment',
          category: 'Content & Moderation',
          target: `${params.collection}/${params.id}`,
          targetId: params.commentId,
          description: 'Removed comment from reel in Firestore.',
        });
        return json({ ok: true, deleted: true });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'reel_comment_delete_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/reels/:collection/:id/stats': [
    requireAuth(),
    permissionGuard('Reels / Moments', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const likesDelta = Number(data.likesDelta || 0);
        const viewsDelta = Number(data.viewsDelta || 0);
        const commentsDelta = Number(data.commentsDelta || 0);
        const reason = String(data.reason || 'Admin metric correction').trim().slice(0, 500);
        if (
          !Number.isSafeInteger(likesDelta) ||
          !Number.isSafeInteger(viewsDelta) ||
          !Number.isSafeInteger(commentsDelta) ||
          (likesDelta === 0 && viewsDelta === 0 && commentsDelta === 0) ||
          Math.abs(likesDelta) > 1000000 ||
          Math.abs(viewsDelta) > 1000000 ||
          Math.abs(commentsDelta) > 1000000
        ) {
          return json({ ok: false, error: 'valid_nonzero_integer_adjustments_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection(params.collection).doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'reel_not_found' }, 404);
        const d = snap.data() as Record<string, unknown>;
        const likeField = ['likes', 'likeCount', 'totalLikes'].find((k) => Object.prototype.hasOwnProperty.call(d, k)) || 'likes';
        const viewField = ['views', 'viewCount', 'totalViews'].find((k) => Object.prototype.hasOwnProperty.call(d, k)) || 'views';
        const commentField =
          ['comments', 'commentCount', 'totalComments'].find((k) => Object.prototype.hasOwnProperty.call(d, k)) || 'comments';
        const beforeLikes = Number(d[likeField] || 0);
        const beforeViews = Number(d[viewField] || 0);
        const beforeComments = Number(d[commentField] || 0);
        if (beforeLikes + likesDelta < 0 || beforeViews + viewsDelta < 0 || beforeComments + commentsDelta < 0) {
          return json({ ok: false, error: 'adjustment_cannot_make_metrics_negative' }, 400);
        }
        const patch: Record<string, unknown> = {
          adminMetricsAdjustedAt: FieldValue.serverTimestamp(),
          adminMetricsAdjustedBy: String(user?.email || ADMIN_EMAILS[0]),
        };
        if (likesDelta) patch[likeField] = FieldValue.increment(likesDelta);
        if (viewsDelta) patch[viewField] = FieldValue.increment(viewsDelta);
        if (commentsDelta) patch[commentField] = FieldValue.increment(commentsDelta);
        await ref.set(patch, { merge: true });
        await writeAuditLog(firestore, user, {
          action: 'Reel metrics adjusted',
          category: 'Content & Moderation',
          target: params.id,
          targetId: params.id,
          description: `${reason} (likes ${likesDelta >= 0 ? '+' : ''}${likesDelta}, views ${viewsDelta >= 0 ? '+' : ''}${viewsDelta}, comments ${commentsDelta >= 0 ? '+' : ''}${commentsDelta})`,
        });
        return json({
          ok: true,
          likes: beforeLikes + likesDelta,
          views: beforeViews + viewsDelta,
          comments: beforeComments + commentsDelta,
          likesDelta,
          viewsDelta,
          commentsDelta,
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'reel_metrics_adjustment_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/reels/:collection/:id/action': [
    requireAuth(),
    permissionGuard('Reels / Moments', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const action = String(data.action || '');
        if (!['approve', 'review', 'remove', 'pin', 'unpin', 'block', 'unblock', 'warn', 'suspend_uploads', 'resume_uploads'].includes(action)) {
          return json({ ok: false, error: 'invalid_reel_action' }, 400);
        }
        const reason = String(data.reason || 'Admin moderation').trim().slice(0, 500);
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection(params.collection).doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'reel_not_found' }, 404);
        const d = snap.data() as Record<string, unknown>;
        const statusField =
          ['adminModerationStatus', 'moderationStatus', 'status'].find((k) => Object.prototype.hasOwnProperty.call(d, k)) ||
          'adminModerationStatus';
        const update: Record<string, unknown> = {
          adminAction: action,
          adminActionAt: FieldValue.serverTimestamp(),
          adminActionBy: String(user?.email || ADMIN_EMAILS[0]),
          adminModerationReason: reason,
        };
        if (action === 'approve') {
          update[statusField] = 'Published';
          update.isDeleted = false;
          update.isRemoved = false;
          update.isReported = false;
        }
        if (action === 'review') update[statusField] = 'Under Review';
        if (action === 'remove') {
          update[statusField] = 'Removed';
          update.isRemoved = true;
          update.isDeleted = true;
        }
        if (action === 'pin' || action === 'unpin') {
          const pinField = Object.prototype.hasOwnProperty.call(d, 'isPinned') ? 'isPinned' : 'pinned';
          update[pinField] = action === 'pin';
        }
        if (action === 'block' || action === 'unblock' || action === 'suspend_uploads' || action === 'resume_uploads') {
          const uid = String(first(d, ['userId', 'uid', 'ownerUid', 'authorId', 'createdBy'], ''));
          if (uid) {
            const suspended = action === 'block' || action === 'suspend_uploads';
            await firestore.collection('users').doc(uid).set(
              {
                reelsUploadBlocked: suspended,
                isReelsSuspended: suspended,
                reelsModerationReason: suspended ? reason : FieldValue.delete(),
                reelsBlockedAt: suspended ? FieldValue.serverTimestamp() : FieldValue.delete(),
                reelsSuspendedBy: String(user?.email || ADMIN_EMAILS[0]),
              },
              { merge: true },
            );
            update.reelsUploadBlocked = suspended;
            update.isReelsSuspended = suspended;
          }
        }
        if (action === 'warn') {
          const uid = String(first(d, ['userId', 'uid', 'ownerUid', 'authorId', 'createdBy'], ''));
          if (uid) {
            await firestore.collection('user_warnings').add({
              userId: uid,
              message: reason,
              source: 'reels_moderation',
              reelId: params.id,
              createdAt: FieldValue.serverTimestamp(),
              createdBy: String(user?.email || ADMIN_EMAILS[0]),
              status: 'Issued',
            });
          }
        }
        await ref.set(update, { merge: true });
        await writeAuditLog(firestore, user, {
          action: 'Reel ' + action,
          category: 'Content & Moderation',
          target: params.id,
          targetId: params.id,
          description: reason,
        });
        const saved = await ref.get();
        return json({ ok: true, reel: normalizeReel(params.collection, params.id, saved.data() as Record<string, unknown>), action });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Reel moderation action failed:', d);
        return json({ ok: false, error: 'reel_action_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/live-sessions': [
    requireAuth(),
    permissionGuard('Live & Party Management', 'View'),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const cols = await firestore.listCollections();
        const candidates = cols.filter((c) => LIVE_COLLECTION_RE.test(c.id));
        const sessions: any[] = [];
        const sources: string[] = [];
        const profileCache = new Map<string, { id: string; data: Record<string, unknown> }>();
        for (const col of candidates) {
          const snap = await col.limit(500).get();
          if (!snap.empty) {
            sources.push(col.id);
            for (const docSnap of snap.docs) {
              const data = docSnap.data() as Record<string, unknown>;
              const base = normalizeLive(col.id, docSnap.id, data);
              const nested = (
                data.host && typeof data.host === 'object'
                  ? data.host
                  : data.owner && typeof data.owner === 'object'
                    ? data.owner
                    : data.user && typeof data.user === 'object'
                      ? data.user
                      : data.creator && typeof data.creator === 'object'
                        ? data.creator
                        : {}
              ) as Record<string, unknown>;
              const uid = String(base.uid || first(nested, ['uid', 'userId', 'userID', 'id', '_id'], ''));
              let profile: { id: string; data: Record<string, unknown> } | null = null;
              if (uid) {
                if (profileCache.has(uid)) profile = profileCache.get(uid)!;
                else {
                  let userSnap = await firestore.collection('users').doc(uid).get().catch(() => null);
                  if (!userSnap?.exists) {
                    const uidFields = ['uid', 'userId', 'userID', 'authUid', 'firebaseUid'];
                    for (const field of uidFields) {
                      const q = await firestore.collection('users').where(field, '==', uid).limit(1).get().catch(() => null);
                      if (q && !q.empty) {
                        userSnap = q.docs[0] as any;
                        break;
                      }
                    }
                  }
                  if (!userSnap?.exists) {
                    const unique = String(base.uniqueId || first(nested, ['uniqueId', 'userUniqueId', 'publicId'], ''));
                    if (unique) {
                      for (const field of ['uniqueId', 'userUniqueId', 'publicId']) {
                        const q = await firestore.collection('users').where(field, '==', unique).limit(1).get().catch(() => null);
                        if (q && !q.empty) {
                          userSnap = q.docs[0] as any;
                          break;
                        }
                      }
                    }
                  }
                  if (userSnap?.exists) profile = { id: userSnap.id, data: userSnap.data() as Record<string, unknown> };
                  if (profile) profileCache.set(uid, profile);
                }
              }
              const p = profile?.data || {};
              sessions.push({
                ...base,
                host: String(
                  first(
                    p,
                    ['displayName', 'name', 'fullName', 'username', 'userName'],
                    first(nested, ['displayName', 'name', 'fullName', 'username', 'userName'], base.host),
                  ),
                ),
                username: String(
                  first(p, ['username', 'userName', 'handle'], first(nested, ['username', 'userName', 'handle'], base.username)),
                ),
                uid: profile?.id || uid,
                uniqueId: String(first(p, ['uniqueId', 'userUniqueId', 'publicId'], base.uniqueId)),
                avatarUrl: String(
                  first(
                    p,
                    ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage', 'profileImageUrl', 'dp', 'image', 'profilePic'],
                    first(nested, ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage', 'image', 'dp'], base.avatarUrl),
                  ),
                ),
                profileFound: !!profile,
                roomName: String(first(data, ['roomName', 'partyName', 'title', 'topic'], base.roomName)),
              });
            }
          }
        }
        sessions.sort((a, b) => {
          if (a.status === 'Active' && b.status !== 'Active') return -1;
          if (a.status !== 'Active' && b.status === 'Active') return 1;
          return String(b.endedAt || b.updatedAt || b.started).localeCompare(String(a.endedAt || a.updatedAt || a.started));
        });
        return json({
          ok: true,
          sessions,
          sourceCollections: sources,
          scannedCollections: candidates.map((c) => c.id),
          count: sessions.length,
          activeCount: sessions.filter((s) => s.status === 'Active').length,
          historyCount: sessions.filter((s) => s.status !== 'Active').length,
          limitPerCollection: 500,
          updatedAt: new Date().toISOString(),
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Live session read failed:', d);
        return json({ ok: false, error: 'live_sessions_read_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/live-sessions/:collection/:id/action': [
    requireAuth(),
    permissionGuard('Live & Party Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const action = String(data.action || '');
        if (!['suspend', 'allow', 'end', 'notice', 'remove_stuck'].includes(action)) {
          return json({ ok: false, error: 'invalid_action' }, 400);
        }
        const reason = String(data.reason || 'Admin moderation').trim().slice(0, 500);
        const duration = String(data.duration || 'Until manually unblocked');
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection(params.collection).doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'live_session_not_found' }, 404);
        const now = FieldValue.serverTimestamp();
        const update: Record<string, unknown> = {
          adminAction: action,
          adminActionAt: now,
          adminActionBy: String(user?.email || ADMIN_EMAILS[0]),
          adminReason: reason,
        };
        if (action === 'remove_stuck') {
          update.status = 'Ended';
          update.isLive = false;
          update.isActive = false;
          update.isEnded = true;
          update.isSuspended = false;
          update.adminRemovedFromLiveList = true;
          update.endedAt = now;
          update.adminRemovedReason = reason;
          for (const key of ['viewerCount', 'viewers', 'currentUsers', 'participantCount', 'users']) {
            if (Object.prototype.hasOwnProperty.call(snap.data() || {}, key)) update[key] = 0;
          }
        }
        if (action === 'suspend') {
          update.status = 'Suspended';
          update.isSuspended = true;
          update.isLive = false;
          update.isActive = false;
          update.suspensionDuration = duration;
        }
        if (action === 'allow') {
          update.status = 'Active';
          update.isSuspended = false;
          update.isLive = true;
          update.isActive = true;
          update.isEnded = false;
          update.adminRemovedFromLiveList = false;
          update.endedAt = FieldValue.delete();
          update.adminReason = FieldValue.delete();
          update.suspensionDuration = FieldValue.delete();
        }
        if (action === 'end') {
          update.status = 'Ended';
          update.isLive = false;
          update.isActive = false;
          update.isEnded = true;
          update.endedAt = now;
        }
        if (action === 'notice') update.adminNotice = String(data.message || reason).slice(0, 1000);
        if (data.sendNotice !== false && action !== 'notice') {
          update.adminNotice =
            action === 'suspend'
              ? 'Your live session has been suspended by Alpha Mate Admin. Reason: ' + reason
              : action === 'allow'
                ? 'Your live session access has been restored by Alpha Mate Admin.'
                : 'Your live session has been ended by Alpha Mate Admin. Reason: ' + reason;
          update.adminNoticeAt = now;
          update.adminNoticeRead = false;
        }
        await ref.set(update, { merge: true });
        const saved = await ref.get();
        const docData = saved.data() as Record<string, unknown>;
        const hostId = String(first(docData, ['hostId', 'hostUid', 'userId', 'uid', 'ownerId'], ''));
        if (hostId && data.sendNotice !== false && action !== 'remove_stuck') {
          await firestore
            .collection('users')
            .doc(hostId)
            .set(
              {
                adminLiveNotice: {
                  action,
                  message: String(update.adminNotice || data.message || reason),
                  reason,
                  createdAt: new Date().toISOString(),
                  read: false,
                },
              },
              { merge: true },
            )
            .catch(() => {});
        }
        await firestore.collection('admin_live_actions').add({
          collection: params.collection,
          sessionId: params.id,
          action,
          reason,
          duration,
          adminEmail: String(user?.email || ADMIN_EMAILS[0]),
          createdAt: now,
          hostId,
        });
        await writeAuditLog(firestore, user, {
          action: `Live Session ${action}`,
          category: 'Live & Party',
          target: `${params.collection}/${params.id}`,
          targetId: params.id,
          description: reason,
        });
        return json({
          ok: true,
          action,
          session: normalizeLive(params.collection, params.id, docData),
          noticeSent: data.sendNotice !== false,
          removedFromLiveList: action === 'remove_stuck',
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Live moderation action failed:', d);
        return json({ ok: false, error: 'live_action_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/live-global-control': [
    requireAuth(),
    permissionGuard('Live & Party Management', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const kind = String(data.kind || '');
        const disabled = data.disabled === true;
        if (!['party', 'live'].includes(kind)) return json({ ok: false, error: 'invalid_control_kind' }, 400);
        const { firestore } = await getAdminFirestore();
        const cols = await firestore.listCollections();
        const targets = cols.filter(
          (c) => LIVE_COLLECTION_RE.test(c.id) && ((kind === 'party' && /party/i.test(c.id)) || (kind === 'live' && !/party/i.test(c.id))),
        );
        let updated = 0;
        for (const col of targets) {
          const snap = await col.limit(200).get();
          for (const docSnap of snap.docs) {
            const d = docSnap.data() as Record<string, unknown>;
            const state = String(first(d, ['status', 'state', 'liveStatus'], 'Active'));
            if (/end|closed|finished/i.test(state)) continue;
            await docSnap.ref.set(
              {
                adminGlobalDisabled: disabled,
                adminGlobalControl: kind,
                adminGlobalUpdatedAt: FieldValue.serverTimestamp(),
                adminGlobalUpdatedBy: String(user?.email || ADMIN_EMAILS[0]),
              },
              { merge: true },
            );
            updated++;
          }
        }
        await firestore.collection('app_controls').doc('live_party').set(
          {
            [kind === 'party' ? 'partyDisabled' : 'liveDisabled']: disabled,
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: String(user?.email || ADMIN_EMAILS[0]),
          },
          { merge: true },
        );
        await writeAuditLog(firestore, user, {
          action: `Global ${kind} control: ${disabled ? 'Disabled' : 'Enabled'}`,
          category: 'Live & Party',
          target: 'app_controls/live_party',
          targetId: 'live_party',
          description: `Set ${kind}Disabled=${disabled} across ${updated} active room(s).`,
        });
        return json({ ok: true, kind, disabled, updatedDocuments: updated, collections: targets.map((c) => c.id) });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'global_live_control_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/agencies': [
    requireAuth(),
    permissionGuard('Agency Management', 'View'),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const reqCols = ['agency_requests', 'agency_applications', 'agencyApplications'];
        const leaveCols = ['host_leave_requests', 'hostLeaveRequests'];
        const [agencySnap, reqSnaps, leaveSnaps] = await Promise.all([
          firestore.collection('agencies').orderBy('createdAt', 'desc').limit(300).get().catch(() => firestore.collection('agencies').limit(300).get()),
          Promise.all(reqCols.map((n) => firestore.collection(n).limit(300).get().catch(() => null))),
          Promise.all(leaveCols.map((n) => firestore.collection(n).limit(300).get().catch(() => null))),
        ]);
        const agencies = agencySnap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          const coinBalance = Math.max(0, Math.floor(Number(data.agencyBalance ?? data.coinBalance ?? data.coins ?? data.coinStock ?? data.stock ?? 0) || 0));
          return {
            id: d.id,
            ...data,
            coinBalance,
            agencyBalance: coinBalance,
            coins: coinBalance,
            coinStock: coinBalance,
            stock: coinBalance,
            isVerified: data.isVerified === true || data.verified === true,
            officialCoinSeller: data.type === 'Coin Seller Agency',
          };
        });
        const requests = reqSnaps.flatMap((s, i) =>
          s ? s.docs.map((d) => ({ id: d.id, requestCollection: reqCols[i], ...d.data() })) : [],
        );
        const leaveRequests = leaveSnaps.flatMap((s, i) =>
          s
            ? s.docs.map((d) => {
                const x = d.data() as Record<string, unknown>;
                return {
                  id: d.id,
                  requestCollection: leaveCols[i],
                  hostUid: pickStr(x, ['hostUid', 'userId', 'uid']),
                  hostName: pickStr(x, ['hostName', 'displayName', 'userName', 'username'], 'Host'),
                  agencyId: pickStr(x, ['agencyId', 'hostAgencyId']),
                  agencyName: pickStr(x, ['agencyName']),
                  reason: pickStr(x, ['reason', 'note', 'message']),
                  status: pickStr(x, ['status'], 'Pending'),
                  createdAt: asIso(x.createdAt),
                };
              })
            : [],
        );
        return json({ ok: true, agencies, requests, leaveRequests });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Agency list failed:', d);
        return json({ ok: false, error: 'agencies_read_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/agencies/:id/hosts': [
    requireAuth(),
    permissionGuard('Agency Management', 'View'),
    async ({ params }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const ag = await firestore.collection('agencies').doc(params.id).get();
        if (!ag.exists) return json({ ok: false, error: 'agency_not_found' }, 404);
        const agency = ag.data() || {};
        const snap = await firestore.collection('users').limit(2000).get();
        const hosts = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((u: any) => String(first(u, ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId'], '')) === params.id)
          .map((u: any) => ({
            id: u.id,
            name: String(first(u, ['displayName', 'name', 'fullName', 'username'], u.id)),
            username: String(first(u, ['username', 'userName'], '')),
            uniqueId: String(first(u, ['uniqueId', 'uid', 'userId'], '')),
            status: String(first(u, ['status', 'hostStatus'], 'Active')),
            earnings: Number(first(u, ['totalEarnings', 'earnings', 'hostEarnings', 'totalIncome', 'totalIncomeCoins', 'earnedCoins'], 0)) || 0,
            coinsSold: Number(first(u, ['totalCoinsSold', 'coinsSold', 'soldCoins', 'totalRechargeCoins', 'rechargeCoins'], 0)) || 0,
            hours: Number(first(u, ['totalLiveHours', 'liveHours', 'hoursWorked', 'totalHours'], 0)) || 0,
            minutes: Number(first(u, ['totalLiveMinutes', 'liveMinutes'], 0)) || 0,
          }));
        return json({
          ok: true,
          hosts,
          totalHosts: hosts.length,
          totalEarnings: hosts.reduce((n: number, h: any) => n + h.earnings, 0),
          totalHours: hosts.reduce((n: number, h: any) => n + h.hours + h.minutes / 60, 0),
          totalCoinsSold: hosts.reduce((n: number, h: any) => n + h.coinsSold, 0),
          targets: {
            hostDiscountPercent: Number(agency.hostDiscountPercent ?? agency.discount ?? 0),
            hostTargetHosts: Number(agency.hostTargetHosts || 0),
            hostTargetHours: Number(agency.hostTargetHours || 0),
            hostTargetCoins: Number(agency.hostTargetCoins || 0),
            hostTargetPeriodDays: Number(agency.hostTargetPeriodDays || 30),
            hostTargetStartAt: agency.hostTargetStartAt || null,
            hostTargetEndAt: agency.hostTargetEndAt || null,
          },
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'agency_hosts_read_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/agencies/:id/hosts/assign': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const hostIdentifier = String(data.hostIdentifier || data.hostUid || data.userId || '').trim();
        if (!hostIdentifier) return json({ ok: false, error: 'host_identifier_required' }, 400);
        const { firestore } = await getAdminFirestore();
        const agencyRef = firestore.collection('agencies').doc(params.id);
        const agencySnap = await agencyRef.get();
        if (!agencySnap.exists) return json({ ok: false, error: 'agency_not_found' }, 404);
        const hostSnap = await resolveUserDoc(firestore, hostIdentifier);
        if (!hostSnap || !hostSnap.exists) {
          return json(
            {
              ok: false,
              error: 'host_user_not_found',
              diagnosticMessage: 'No Alpha Mate user matched that UID, Unique ID, email, or username.',
            },
            404,
          );
        }
        const hostData = (hostSnap.data() || {}) as Record<string, unknown>;
        const agencyData = (agencySnap.data() || {}) as Record<string, unknown>;
        await hostSnap.ref.set(
          {
            agencyId: params.id,
            hostAgencyId: params.id,
            agencyName: String(agencyData.name || ''),
            isHost: true,
            agencyAssignedAt: FieldValue.serverTimestamp(),
            agencyAssignedBy: String(user?.email || ADMIN_EMAILS[0]),
          },
          { merge: true },
        );
        await agencyRef.set({ hostCount: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        await writeAuditLog(firestore, user, {
          action: 'Assign Host to Agency',
          category: 'Agency Management',
          target: pickStr(hostData, ['displayName', 'name', 'username'], hostSnap.id),
          targetId: hostSnap.id,
          description: `Assigned host to agency ${String(agencyData.name || params.id)}.`,
        });
        return json({
          ok: true,
          hostId: hostSnap.id,
          hostName: pickStr(hostData, ['displayName', 'name', 'username'], hostSnap.id),
          message: 'Host assigned to agency successfully.',
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'agency_host_assign_failed', ...d }, 400);
      }
    },
  ],

  'POST /api/admin/agencies/:id/hosts/:hostId/release': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ params, user }) => {
      try {
        const { firestore } = await getAdminFirestore();
        const agency = await firestore.collection('agencies').doc(params.id).get();
        const ref = firestore.collection('users').doc(params.hostId);
        const host = await ref.get();
        if (!agency.exists || !host.exists) return json({ ok: false, error: 'agency_or_host_not_found' }, 404);
        const d = host.data() || {};
        const assigned = String(first(d, ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId'], ''));
        if (assigned !== params.id) return json({ ok: false, error: 'host_not_assigned_to_this_agency' }, 409);
        const patch: Record<string, unknown> = {
          previousAgencyId: params.id,
          agencyReleasedAt: FieldValue.serverTimestamp(),
          agencyReleasedBy: String(user?.email || ADMIN_EMAILS[0]),
        };
        for (const key of ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId', 'agencyName']) {
          if (Object.prototype.hasOwnProperty.call(d, key)) patch[key] = FieldValue.delete();
        }
        await ref.set(patch, { merge: true });
        await writeAuditLog(firestore, user, {
          action: 'Release Host from Agency',
          category: 'Agency Management',
          target: String(first(d, ['displayName', 'name', 'username'], params.hostId)),
          targetId: params.hostId,
          description: 'Released host from agency ' + String((agency.data() || {}).name || params.id),
        });
        return json({ ok: true, message: 'Host released successfully. Account and earnings history preserved.' });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'agency_host_release_failed', ...d }, 400);
      }
    },
  ],

  'POST /api/admin/agencies': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const name = String(data.name || '').trim();
        const ownerUid = String(data.ownerUid || '').trim();
        const type = String(data.type || 'Coin Seller Agency');
        if (!name || !ownerUid || !['Coin Seller Agency', 'Host Agency'].includes(type)) {
          return json({ ok: false, error: 'agency_name_owner_and_valid_type_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const owner = await resolveUserDoc(firestore, ownerUid);
        if (!owner || !owner.exists) {
          return json(
            {
              ok: false,
              error: 'agency_owner_not_found',
              diagnosticMessage: 'No Alpha Mate user matched this value. Enter the user Firestore document ID, Firebase UID, Unique ID, email, or username.',
            },
            404,
          );
        }
        const ownerData = owner.data() as Record<string, unknown>;
        const resolvedOwnerUid = owner.id;
        const ref = firestore.collection('agencies').doc();
        const now = FieldValue.serverTimestamp();
        const record = {
          name,
          code: String(data.code || ref.id.slice(-8).toUpperCase()),
          type,
          isVerified: data.isVerified === true,
          verified: data.isVerified === true,
          officialCoinSeller: type === 'Coin Seller Agency',
          ownerUid: resolvedOwnerUid,
          ownerAuthUid: String(first(ownerData, ['uid', 'userId'], '') || ''),
          ownerUniqueId: String(first(ownerData, ['uniqueId'], '') || ''),
          ownerName: String(first(ownerData, ['displayName', 'name', 'username'], '')),
          ownerUsername: String(first(ownerData, ['username', 'userName'], '')),
          whatsapp: String(data.whatsapp || ''),
          discount: Math.max(0, Math.min(100, Number(data.discount) || 0)),
          status: 'Active',
          coinBalance: 0,
          totalCoinsIssued: 0,
          totalCoinsSpent: 0,
          hostCount: 0,
          createdAt: now,
          createdBy: String(user?.email || ADMIN_EMAILS[0]),
          updatedAt: now,
        };
        await ref.set(record);
        await writeAuditLog(firestore, user, {
          action: 'Create Agency',
          category: 'Agency Management',
          target: name,
          targetId: ref.id,
          description: 'Created ' + type + ' for owner UID ' + resolvedOwnerUid,
        });
        return json({ ok: true, agency: { id: ref.id, ...record } });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Agency create failed:', d);
        return json({ ok: false, error: 'agency_create_failed', ...d }, 503);
      }
    },
  ],

  'PUT /api/admin/agencies/:id': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const allowed = [
          'name',
          'code',
          'whatsapp',
          'discount',
          'status',
          'monthlyTarget',
          'isVerified',
          'hostDiscountPercent',
          'hostTargetHosts',
          'hostTargetHours',
          'hostTargetCoins',
          'hostTargetPeriodDays',
          'hostTargetStartAt',
          'hostTargetEndAt',
        ];
        const patch: Record<string, unknown> = {
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: String(user?.email || ADMIN_EMAILS[0]),
        };
        for (const key of allowed) if (data[key] !== undefined) patch[key] = data[key];
        if (data.isVerified !== undefined) {
          if (typeof data.isVerified !== 'boolean') return json({ ok: false, error: 'invalid_verification_value' }, 400);
          patch.verified = data.isVerified;
        }
        if ('status' in patch && !['Active', 'On Hold', 'Suspended'].includes(String(patch.status))) {
          return json({ ok: false, error: 'invalid_agency_status' }, 400);
        }
        if ('discount' in patch && (!Number.isFinite(Number(patch.discount)) || Number(patch.discount) < 0 || Number(patch.discount) > 100)) {
          return json({ ok: false, error: 'invalid_discount' }, 400);
        }
        if (!Object.keys(patch).some((k) => k !== 'updatedAt' && k !== 'updatedBy')) {
          return json({ ok: false, error: 'no_valid_fields' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection('agencies').doc(params.id);
        if (!(await ref.get()).exists) return json({ ok: false, error: 'agency_not_found' }, 404);
        await ref.set(patch, { merge: true });
        const saved = await ref.get();
        await writeAuditLog(firestore, user, {
          action: 'Update Agency',
          category: 'Agency Management',
          target: String(saved.data()?.name || params.id),
          targetId: params.id,
          description: 'Updated agency fields: ' + Object.keys(patch).join(', '),
        });
        return json({ ok: true, agency: { id: params.id, ...saved.data() } });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Agency update failed:', d);
        return json({ ok: false, error: 'agency_update_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/agencies/requests/:id/resolve': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const approve = data.approve === true;
        const allowedCols = ['agency_requests', 'agency_applications', 'agencyApplications'];
        const reqCol = allowedCols.includes(String(data.requestCollection || ''))
          ? String(data.requestCollection)
          : 'agency_requests';
        const { firestore } = await getAdminFirestore();
        const reqRef = firestore.collection(reqCol).doc(params.id);
        const reqSnap = await reqRef.get();
        if (!reqSnap.exists) return json({ ok: false, error: 'agency_request_not_found' }, 404);
        const r = reqSnap.data() as Record<string, unknown>;
        if (String(r.status || 'Pending') !== 'Pending') return json({ ok: false, error: 'agency_request_already_resolved' }, 409);
        let agencyId = '';
        if (approve) {
          const ownerUid = String(r.ownerUid || r.userId || r.uid || '');
          const owner = ownerUid ? await resolveUserDoc(firestore, ownerUid) : null;
          if (!owner || !owner.exists) return json({ ok: false, error: 'agency_owner_not_found' }, 404);
          const ref = firestore.collection('agencies').doc();
          agencyId = ref.id;
          await ref.set({
            name: String(r.name || r.agencyName || 'New Agency'),
            code: ref.id.slice(-8).toUpperCase(),
            type: String(r.type || 'Coin Seller Agency'),
            ownerUid: owner.id,
            status: 'Active',
            discount: 0,
            coinBalance: 0,
            totalCoinsIssued: 0,
            totalCoinsSpent: 0,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: String(user?.email || ADMIN_EMAILS[0]),
          });
        }
        await reqRef.set(
          {
            status: approve ? 'Approved' : 'Rejected',
            reviewedAt: FieldValue.serverTimestamp(),
            reviewedBy: String(user?.email || ADMIN_EMAILS[0]),
            agencyId: agencyId || null,
          },
          { merge: true },
        );
        await writeAuditLog(firestore, user, {
          action: approve ? 'Approve Agency Request' : 'Reject Agency Request',
          category: 'Agency Management',
          target: String(r.name || r.agencyName || params.id),
          targetId: params.id,
          description: `Agency request ${approve ? 'approved' : 'rejected'}.`,
        });
        return json({ ok: true, status: approve ? 'Approved' : 'Rejected', agencyId });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'agency_request_resolve_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/agencies/leave-requests/:id/resolve': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const approve = data.approve === true;
        const allowedCols = ['host_leave_requests', 'hostLeaveRequests'];
        const colName = allowedCols.includes(String(data.requestCollection || ''))
          ? String(data.requestCollection)
          : 'host_leave_requests';
        const { firestore } = await getAdminFirestore();
        const ref = firestore.collection(colName).doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'leave_request_not_found' }, 404);
        const r = snap.data() as Record<string, unknown>;
        if (String(r.status || 'Pending') !== 'Pending') {
          return json({ ok: false, error: 'leave_request_already_resolved' }, 409);
        }
        const hostUid = pickStr(r, ['hostUid', 'userId', 'uid']);
        if (approve && hostUid) {
          const userSnap = await resolveUserDoc(firestore, hostUid);
          if (userSnap?.exists) {
            await userSnap.ref.set(
              {
                previousAgencyId: pickStr(r, ['agencyId', 'hostAgencyId']),
                agencyId: FieldValue.delete(),
                agencyUid: FieldValue.delete(),
                agency_id: FieldValue.delete(),
                hostAgencyId: FieldValue.delete(),
                agencyName: FieldValue.delete(),
                agencyReleasedAt: FieldValue.serverTimestamp(),
                agencyReleasedBy: String(user?.email || ADMIN_EMAILS[0]),
              },
              { merge: true },
            );
          }
        }
        await ref.set(
          {
            status: approve ? 'Approved' : 'Rejected',
            reviewedAt: FieldValue.serverTimestamp(),
            reviewedBy: String(user?.email || ADMIN_EMAILS[0]),
          },
          { merge: true },
        );
        await writeAuditLog(firestore, user, {
          action: approve ? 'Approve Host Leave Request' : 'Reject Host Leave Request',
          category: 'Agency Management',
          target: pickStr(r, ['hostName', 'hostUid'], params.id),
          targetId: params.id,
          description: `Host leave request ${approve ? 'approved and host released' : 'rejected'}.`,
        });
        return json({ ok: true, status: approve ? 'Approved' : 'Rejected' });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'leave_request_resolve_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/coin-wallet': [
    requireAuth(),
    permissionGuard('Coins & Wallet', 'View'),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const [bankSnap, txSnap, agencySnap] = await Promise.all([
          firestore.collection('admin_finance').doc('coin_bank').get(),
          firestore
            .collection('coin_transactions')
            .orderBy('createdAt', 'desc')
            .limit(150)
            .get()
            .catch(() => firestore.collection('coin_transactions').limit(150).get()),
          firestore
            .collection('agencies')
            .where('type', '==', 'Coin Seller Agency')
            .limit(300)
            .get()
            .catch(() => firestore.collection('agencies').limit(300).get()),
        ]);
        const b = bankSnap.data() || {};
        return json({
          ok: true,
          bank: {
            available: Number(b.available || 0),
            totalLoaded: Number(b.totalLoaded || 0),
            totalAllocated: Number(b.totalAllocated || 0),
          },
          transactions: txSnap.docs.map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              id: d.id,
              ...x,
              createdAt: asIso(x.createdAt),
            };
          }),
          agencies: agencySnap.docs.map((d) => {
            const a = d.data() as Record<string, unknown>;
            const balance = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? a.coinStock ?? a.stock ?? 0) || 0));
            return { id: d.id, ...a, coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance };
          }),
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Coin wallet read failed:', d);
        return json({ ok: false, error: 'coin_wallet_read_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/coin-bank/load': [
    requireAuth(),
    permissionGuard('Coins & Wallet', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const amount = Number(data.amount);
        const reason = String(data.reason || 'Owner top-up').trim() || 'Owner top-up';
        const requestId = sanitizeIdempotencyKey(data.requestId);
        if (!Number.isSafeInteger(amount) || amount <= 0) {
          return json({ ok: false, error: 'positive_whole_amount_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const bankRef = firestore.collection('admin_finance').doc('coin_bank');
        const txRef = requestId
          ? firestore.collection('coin_transactions').doc(`tx_${requestId}`)
          : firestore.collection('coin_transactions').doc();
        let duplicate = false;
        let resultingAvailable = 0;
        await firestore.runTransaction(async (t) => {
          if (requestId) {
            const existingTx = await t.get(txRef);
            if (existingTx.exists) {
              duplicate = true;
              const s = await t.get(bankRef);
              resultingAvailable = Number(s.data()?.available || 0);
              return;
            }
          }
          const s = await t.get(bankRef);
          const b = s.data() || {};
          resultingAvailable = Number(b.available || 0) + amount;
          t.set(
            bankRef,
            {
              available: resultingAvailable,
              totalLoaded: Number(b.totalLoaded || 0) + amount,
              updatedAt: FieldValue.serverTimestamp(),
              updatedBy: String(user?.email || ADMIN_EMAILS[0]),
            },
            { merge: true },
          );
          t.set(txRef, {
            type: 'Owner Bank Refill',
            direction: 'Credit',
            amount,
            reason,
            requestId: requestId || txRef.id,
            adminUid: String(user?.uid || ''),
            adminEmail: String(user?.email || ADMIN_EMAILS[0]),
            createdAt: FieldValue.serverTimestamp(),
            createdBy: String(user?.email || ADMIN_EMAILS[0]),
            status: 'Completed',
          });
        });
        if (!duplicate) {
          await writeAuditLog(firestore, user, {
            action: 'Coin Bank Refill',
            category: 'Finance & Coins',
            target: 'Admin Coin Bank',
            targetId: txRef.id,
            description: `Credited ${amount.toLocaleString()} coins (${reason}).`,
          });
        }
        return json({ ok: true, transactionId: txRef.id, balance: resultingAvailable, duplicate });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'coin_bank_load_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/coins/user-adjust': [
    requireAuth(),
    permissionGuard('Coins & Wallet', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const identifier = String(data.userId || data.uid || '').trim();
        const action = String(data.action || '');
        const amount = Number(data.amount);
        const reason = String(data.reason || 'Admin Recharge').trim() || 'Admin Recharge';
        const requestId = sanitizeIdempotencyKey(data.requestId);
        if (
          !identifier ||
          !['add', 'deduct', 'zero'].includes(action) ||
          (action !== 'zero' && (!Number.isSafeInteger(amount) || amount <= 0))
        ) {
          return json({ ok: false, error: 'valid_user_action_and_amount_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const userSnap = await resolveUserDoc(firestore, identifier);
        if (!userSnap || !userSnap.exists) return json({ ok: false, error: 'user_not_found' }, 404);
        const userRef = userSnap.ref;
        const txRef = requestId
          ? firestore.collection('coin_transactions').doc(`tx_${requestId}`)
          : firestore.collection('coin_transactions').doc();
        let resulting = 0;
        let duplicate = false;
        await firestore.runTransaction(async (t) => {
          if (requestId) {
            const existingTx = await t.get(txRef);
            if (existingTx.exists) {
              duplicate = true;
              resulting = Number(existingTx.data()?.balanceAfter ?? 0);
              return;
            }
          }
          const s = await t.get(userRef);
          if (!s.exists) throw new Error('user_not_found');
          const d = s.data() as Record<string, unknown>;
          const field = ['coins', 'coinBalance', 'diamonds'].find((k) => Object.prototype.hasOwnProperty.call(d, k)) || 'coins';
          const before = Number(d[field] || 0);
          if (!Number.isFinite(before) || before < 0) throw new Error('invalid_existing_balance');
          if (action === 'deduct' && amount > before) throw new Error('insufficient_user_balance');
          resulting = action === 'zero' ? 0 : action === 'add' ? before + amount : before - amount;
          if (!Number.isSafeInteger(resulting)) throw new Error('balance_out_of_range');
          t.update(userRef, { [field]: resulting, adminCoinUpdatedAt: FieldValue.serverTimestamp() });
          t.set(txRef, {
            type: action === 'add' ? 'Admin User Recharge' : action === 'deduct' ? 'Admin User Deduction' : 'Admin Wallet Zero',
            direction: action === 'add' ? 'Credit' : action === 'deduct' ? 'Debit' : 'Adjustment',
            userId: userRef.id,
            uid: identifier,
            amount: action === 'zero' ? before : amount,
            balanceBefore: before,
            balanceAfter: resulting,
            reason,
            requestId: requestId || txRef.id,
            adminUid: String(user?.uid || ''),
            adminEmail: String(user?.email || ADMIN_EMAILS[0]),
            createdAt: FieldValue.serverTimestamp(),
            createdBy: String(user?.email || ADMIN_EMAILS[0]),
            status: 'Completed',
          });
          const noticeRef = userRef.collection('notifications').doc(txRef.id);
          t.set(noticeRef, {
            type: 'coin_recharge',
            title: action === 'add' ? 'Coins Recharged by Admin' : 'Wallet Updated by Admin',
            body:
              action === 'add'
                ? amount.toLocaleString('en-US') + ' coins have been added to your wallet by Alpha Mate Admin.'
                : 'Your wallet was updated by Alpha Mate Admin.',
            coins: action === 'add' ? amount : resulting,
            amount: action === 'zero' ? before : amount,
            balanceAfter: resulting,
            transactionId: txRef.id,
            read: false,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: 'Alpha Mate Admin',
          });
          t.set(
            userRef,
            {
              adminCoinNotice: {
                type: 'coin_recharge',
                title: action === 'add' ? 'Coins Recharged by Admin' : 'Wallet Updated by Admin',
                message:
                  action === 'add'
                    ? amount.toLocaleString('en-US') + ' coins have been added to your wallet by Alpha Mate Admin.'
                    : 'Your wallet was updated by Alpha Mate Admin.',
                amount: action === 'zero' ? before : amount,
                balanceAfter: resulting,
                transactionId: txRef.id,
                createdAt: FieldValue.serverTimestamp(),
                read: false,
              },
            },
            { merge: true },
          );
        });
        if (!duplicate) {
          await writeAuditLog(firestore, user, {
            action: `User Wallet ${action}`,
            category: 'Finance & Coins',
            target: userRef.id,
            targetId: userRef.id,
            description: `${action} ${action === 'zero' ? 'all' : amount.toLocaleString()} coins. New balance: ${resulting.toLocaleString()}. Reason: ${reason}`,
          });
        }
        return json({ ok: true, userId: userRef.id, balance: resulting, transactionId: txRef.id, duplicate });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'coin_user_adjust_failed', ...d }, 400);
      }
    },
  ],

  'POST /api/admin/coins/agency-transfer': [
    requireAuth(),
    permissionGuard('Coins & Wallet', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const agencyId = String(data.agencyId || '');
        const amount = Number(data.amount);
        const reason = String(data.reason || '').trim();
        const requestId = sanitizeIdempotencyKey(data.requestId);
        if (!agencyId || !Number.isSafeInteger(amount) || amount <= 0 || !reason) {
          return json({ ok: false, error: 'agency_amount_and_reason_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const bankRef = firestore.collection('admin_finance').doc('coin_bank');
        const agencyRef = firestore.collection('agencies').doc(agencyId);
        const txRef = requestId
          ? firestore.collection('coin_transactions').doc(`tx_${requestId}`)
          : firestore.collection('coin_transactions').doc();
        let duplicate = false;
        let nextBalance = 0;
        await firestore.runTransaction(async (t) => {
          if (requestId) {
            const existingTx = await t.get(txRef);
            if (existingTx.exists) {
              duplicate = true;
              nextBalance = Number(existingTx.data()?.balanceAfter ?? 0);
              return;
            }
          }
          const [bankSnap, agencySnap] = await Promise.all([t.get(bankRef), t.get(agencyRef)]);
          if (!agencySnap.exists) throw new Error('agency_not_found');
          const a = agencySnap.data() as Record<string, unknown>;
          if (a.status !== 'Active') throw new Error('agency_not_active');
          const b = bankSnap.data() || {};
          const available = Number(b.available || 0);
          if (available < amount) throw new Error('insufficient_coin_bank_balance');
          t.set(
            bankRef,
            {
              available: available - amount,
              totalAllocated: Number(b.totalAllocated || 0) + amount,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          const oldBalance = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? a.coinStock ?? a.stock ?? 0) || 0));
          nextBalance = oldBalance + amount;
          t.set(
            agencyRef,
            {
              coinBalance: nextBalance,
              agencyBalance: nextBalance,
              coins: nextBalance,
              coinStock: nextBalance,
              stock: nextBalance,
              totalCoinsIssued: Number(a.totalCoinsIssued || 0) + amount,
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          t.set(txRef, {
            type: 'Agency Allocation',
            direction: 'Debit from bank / credit agency',
            agencyId,
            agencyName: String(a.name || ''),
            amount,
            balanceBefore: oldBalance,
            balanceAfter: nextBalance,
            reason,
            requestId: requestId || txRef.id,
            adminUid: String(user?.uid || ''),
            adminEmail: String(user?.email || ADMIN_EMAILS[0]),
            createdAt: FieldValue.serverTimestamp(),
            createdBy: String(user?.email || ADMIN_EMAILS[0]),
            status: 'Completed',
          });
        });
        if (!duplicate) {
          await writeAuditLog(firestore, user, {
            action: 'Agency Coin Allocation',
            category: 'Finance & Coins',
            target: agencyId,
            targetId: txRef.id,
            description: `Allocated ${amount.toLocaleString()} coins to agency ${agencyId}. Reason: ${reason}`,
          });
        }
        return json({ ok: true, transactionId: txRef.id, balance: nextBalance, duplicate });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'coin_agency_transfer_failed', ...d }, 400);
      }
    },
  ],

  'POST /api/admin/agencies/:id/coins': [
    requireAuth(),
    permissionGuard('Agency Management', 'Manage'),
    async ({ params, body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const action = String(data.action || 'add');
        const amount = Number(data.amount);
        const reason = String(data.reason || 'Admin agency wallet action').trim() || 'Admin agency wallet action';
        const rupeeValue = Number(data.rupeeValue || 0);
        const discountPercent = Number(data.discountPercent || 0);
        const paymentReceived = Number(data.paymentReceived || 0);
        const approvedByAdmin = data.approvedByAdmin === true;
        const requestId = sanitizeIdempotencyKey(data.requestId);
        if (!['add', 'hold', 'release', 'deduct'].includes(action) || !Number.isSafeInteger(amount) || amount <= 0) {
          return json({ ok: false, error: 'valid_agency_wallet_action_and_whole_coin_amount_required' }, 400);
        }
        if (
          action === 'add' &&
          (!approvedByAdmin ||
            !Number.isFinite(rupeeValue) ||
            rupeeValue <= 0 ||
            !Number.isFinite(paymentReceived) ||
            paymentReceived <= 0 ||
            !Number.isFinite(discountPercent) ||
            discountPercent < 0 ||
            discountPercent > 100)
        ) {
          return json({ ok: false, error: 'admin_approval_rupee_value_payment_and_valid_discount_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const agencyRef = firestore.collection('agencies').doc(params.id);
        const bankRef = firestore.collection('admin_finance').doc('coin_bank');
        const txRef = requestId
          ? firestore.collection('coin_transactions').doc(`tx_${requestId}`)
          : firestore.collection('coin_transactions').doc();
        let balance = 0;
        let held = 0;
        let duplicate = false;
        await firestore.runTransaction(async (t) => {
          if (requestId) {
            const existingTx = await t.get(txRef);
            if (existingTx.exists) {
              duplicate = true;
              balance = Number(existingTx.data()?.balanceAfter ?? 0);
              held = Number(existingTx.data()?.heldAfter ?? 0);
              return;
            }
          }
          const agencySnap = await t.get(agencyRef);
          if (!agencySnap.exists) throw new Error('agency_not_found');
          const a = agencySnap.data() as Record<string, unknown>;
          const availableCoins = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? a.coinStock ?? a.stock ?? 0) || 0));
          const heldCoins = Number(a.heldCoins || 0);
          if (action === 'add') {
            if (a.status !== 'Active') throw new Error('agency_not_active');
            const bankSnap = await t.get(bankRef);
            const bank = bankSnap.data() || {};
            const bankAvailable = Number(bank.available || 0);
            if (bankAvailable < amount) throw new Error('insufficient_coin_bank_balance');
            balance = availableCoins + amount;
            held = heldCoins;
            t.set(
              bankRef,
              {
                available: bankAvailable - amount,
                totalAllocated: Number(bank.totalAllocated || 0) + amount,
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: String(user?.email || ADMIN_EMAILS[0]),
              },
              { merge: true },
            );
            t.set(
              agencyRef,
              {
                coinBalance: balance,
                agencyBalance: balance,
                coins: balance,
                coinStock: balance,
                stock: balance,
                totalCoinsIssued: Number(a.totalCoinsIssued || 0) + amount,
                lastCoinIssueAt: FieldValue.serverTimestamp(),
                lastCoinIssueBy: String(user?.email || ADMIN_EMAILS[0]),
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
          } else if (action === 'hold') {
            if (amount > availableCoins) throw new Error('insufficient_agency_available_coins');
            balance = availableCoins - amount;
            held = heldCoins + amount;
            t.set(
              agencyRef,
              { coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance, heldCoins: held, updatedAt: FieldValue.serverTimestamp() },
              { merge: true },
            );
          } else if (action === 'release') {
            if (amount > heldCoins) throw new Error('insufficient_agency_held_coins');
            balance = availableCoins + amount;
            held = heldCoins - amount;
            t.set(
              agencyRef,
              { coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance, heldCoins: held, updatedAt: FieldValue.serverTimestamp() },
              { merge: true },
            );
          } else {
            if (amount > availableCoins) throw new Error('insufficient_agency_available_coins');
            balance = availableCoins - amount;
            held = heldCoins;
            t.set(
              agencyRef,
              {
                coinBalance: balance,
                agencyBalance: balance,
                coins: balance,
                coinStock: balance,
                stock: balance,
                totalCoinsDeducted: Number(a.totalCoinsDeducted || 0) + amount,
                updatedAt: FieldValue.serverTimestamp(),
              },
              { merge: true },
            );
          }
          t.set(txRef, {
            type:
              action === 'add'
                ? 'Admin Agency Coin Issue'
                : action === 'hold'
                  ? 'Agency Coins Held'
                  : action === 'release'
                    ? 'Agency Coins Released'
                    : 'Agency Coins Deducted',
            direction:
              action === 'add'
                ? 'Debit admin bank / credit agency'
                : action === 'hold'
                  ? 'Move available to held'
                  : action === 'release'
                    ? 'Move held to available'
                    : 'Debit agency',
            agencyId: params.id,
            agencyName: String(a.name || ''),
            amount,
            rupeeValue: action === 'add' ? rupeeValue : null,
            discountPercent: action === 'add' ? discountPercent : null,
            discountAmount: action === 'add' ? (rupeeValue * discountPercent) / 100 : null,
            paymentReceived: action === 'add' ? paymentReceived : null,
            approvedByAdmin: action === 'add' ? true : null,
            approvedBy: String(user?.email || ADMIN_EMAILS[0]),
            balanceBefore: availableCoins,
            balanceAfter: balance,
            heldBefore: heldCoins,
            heldAfter: held,
            reason,
            requestId: requestId || txRef.id,
            adminUid: String(user?.uid || ''),
            adminEmail: String(user?.email || ADMIN_EMAILS[0]),
            createdAt: FieldValue.serverTimestamp(),
            createdBy: String(user?.email || ADMIN_EMAILS[0]),
            status: 'Completed',
          });
        });
        if (!duplicate) {
          await writeAuditLog(firestore, user, {
            action: `Agency Coins ${action}`,
            category: 'Agency Management',
            target: params.id,
            targetId: txRef.id,
            description: `${action} ${amount.toLocaleString()} coins on agency ${params.id}. Reason: ${reason}`,
          });
        }
        return json({
          ok: true,
          action,
          balance,
          heldCoins: held,
          transactionId: txRef.id,
          duplicate,
          message:
            action === 'add'
              ? 'Agency coins added successfully!'
              : action === 'hold'
                ? 'Agency coins placed on hold.'
                : action === 'release'
                  ? 'Held agency coins released.'
                  : 'Agency coins deducted successfully.',
        });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Agency wallet action failed:', d);
        return json({ ok: false, error: 'agency_wallet_action_failed', diagnosticMessage: d.diagnosticMessage || d.diagnostic || String(error) }, 400);
      }
    },
  ],

  'GET /api/admin/coin-recipient-search': [
    requireAuth(),
    permissionGuard('Coins & Wallet', 'View'),
    async ({ query }) => {
      try {
        const q = String(query.q || '').trim().toLowerCase();
        const kind = String(query.kind || 'user');
        if (q.length < 2) return json({ ok: true, results: [] });
        const { firestore } = await getAdminFirestore();
        if (kind === 'agency') {
          const snap = await firestore.collection('agencies').limit(500).get();
          const results = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((a: any) =>
              [a.id, a.name, a.code, a.type, a.ownerUid, a.ownerName, a.ownerUsername].join(' ').toLowerCase().includes(q),
            )
            .slice(0, 20)
            .map((a: any) => ({
              id: a.id,
              name: String(a.name || 'Unnamed agency'),
              type: String(a.type || ''),
              status: String(a.status || 'Active'),
              coinBalance: Number(a.coinBalance || 0),
              ownerUid: String(a.ownerUid || ''),
              ownerName: String(a.ownerName || a.ownerUsername || ''),
              code: String(a.code || ''),
            }));
          return json({ ok: true, results });
        }
        const col = firestore.collection('users');
        const direct = await col.doc(q).get().catch(() => null);
        const snap = await col.limit(1000).get();
        const map = new Map<string, Record<string, unknown>>();
        if (direct?.exists) map.set(direct.id, { id: direct.id, ...direct.data() });
        for (const d of snap.docs) {
          const u = d.data() as Record<string, unknown>;
          const hay = [
            d.id,
            ...['displayName', 'name', 'fullName', 'username', 'userName', 'handle', 'email', 'emailAddress', 'uniqueId', 'uid', 'userId'].map(
              (k) => String(u[k] ?? ''),
            ),
          ]
            .join(' ')
            .toLowerCase();
          if (hay.includes(q)) map.set(d.id, { id: d.id, ...u });
        }
        const results = Array.from(map.values())
          .slice(0, 20)
          .map((u) => ({
            id: String(u.id),
            name: String(first(u, ['displayName', 'name', 'fullName', 'username', 'userName'], 'Unnamed user')),
            username: String(first(u, ['username', 'userName', 'handle'], '')),
            email: String(first(u, ['email', 'emailAddress'], '')),
            uniqueId: String(first(u, ['uniqueId', 'uid', 'userId'], '')),
            coins: Number(first(u, ['coins', 'coinBalance', 'diamonds'], 0)) || 0,
          }));
        return json({ ok: true, results, scannedUsers: snap.size });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'coin_recipient_search_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/subadmins': [
    requireAuth(),
    requireAdminEmailAllowlist([ADMIN_EMAILS[0]]),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const snap = await firestore.collection('admin_access').get();
        const subAdmins = snap.docs
          .map((doc) => {
            const d = doc.data();
            return {
              email: String(d.email || ''),
              active: d.active !== false,
              visibleMenus: Array.isArray(d.visibleMenus) ? d.visibleMenus : [],
              permissions: Array.isArray(d.permissions) ? d.permissions : [],
              updatedAt: d.updatedAt || null,
            };
          })
          .filter((x) => x.email);
        return json({ ok: true, subAdmins });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Sub-admin list failed:', d);
        return json({ ok: false, error: 'subadmins_read_failed', ...d }, 503);
      }
    },
  ],

  'PUT /api/admin/subadmins': [
    requireAuth(),
    requireAdminEmailAllowlist([ADMIN_EMAILS[0]]),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
        if (!email.includes('@') || !email.includes('.')) return json({ ok: false, error: 'valid_email_required' }, 400);
        if (email === ADMIN_EMAILS[0]) return json({ ok: false, error: 'owner_cannot_be_subadmin' }, 400);
        const visibleMenus = Array.isArray(data.visibleMenus)
          ? data.visibleMenus.filter((v): v is string => typeof v === 'string' && MENU_LABELS.includes(v) && v !== 'Admin & Staff Management' && v !== 'Roles & Permissions')
          : [];
        const permissions = Array.isArray(data.permissions)
          ? data.permissions.filter((v): v is string => typeof v === 'string' && v.length <= 180)
          : [];
        const active = data.active !== false;
        const { firestore } = await getAdminFirestore();
        await firestore
          .collection('admin_access')
          .doc(emailKey(email))
          .set(
            {
              email,
              active,
              status: active ? 'Active' : 'Disabled',
              visibleMenus,
              modulePermissions: visibleMenus,
              permissions,
              updatedAt: new Date().toISOString(),
              updatedBy: String(user?.email || ADMIN_EMAILS[0]),
            },
            { merge: true },
          );
        await writeAuditLog(firestore, user, {
          action: 'Update Sub-Admin Permissions',
          category: 'Staff & Permissions',
          target: email,
          targetId: email,
          description: `Saved ${visibleMenus.length} menu permission(s), active=${active}.`,
        });
        return json({ ok: true, subAdmin: { email, active, visibleMenus, permissions } });
      } catch (error) {
        const d = safeErrorDetails(error);
        console.error('Sub-admin save failed:', d);
        return json({ ok: false, error: 'subadmin_save_failed', ...d }, 503);
      }
    },
  ],

  'GET /api/admin/security/overview': [
    requireAuth(),
    permissionGuard('Device, IP & Location Security', 'View'),
    async () => {
      try {
        const { firestore } = await getAdminFirestore();
        const [usersSnap, eventsSnap, deviceBanSnap, ipBanSnap, extraSnaps] = await Promise.all([
          firestore.collection('users').limit(500).get(),
          firestore.collection('security_events').limit(1000).get().catch(() => null),
          firestore.collection('device_bans').limit(300).get().catch(() => null),
          firestore.collection('ip_bans').limit(300).get().catch(() => null),
          Promise.all(
            ['devices', 'user_devices', 'userDevices', 'deviceSessions', 'device_sessions', 'login_history', 'loginHistory', 'ip_logs', 'ipLogs'].map(
              (col) =>
                firestore
                  .collection(col)
                  .limit(300)
                  .get()
                  .then((s) => ({ col, docs: s.docs }))
                  .catch(() => ({ col, docs: [] as FirebaseFirestore.QueryDocumentSnapshot[] })),
            ),
          ),
        ]);

        const eventsByUid = new Map<string, Array<Record<string, unknown> & { _source: string }>>();
        const pushExtra = (uid: string, rec: Record<string, unknown>, source: string) => {
          if (!uid) return;
          const list = eventsByUid.get(uid) || [];
          list.push({ ...rec, _source: source });
          eventsByUid.set(uid, list);
        };

        const securityHistory: Array<{
          id: string;
          type: string;
          target: string;
          reason: string;
          createdBy: string;
          createdAt: string;
          _ms: number;
        }> = [];

        for (const docSnap of eventsSnap?.docs || []) {
          const ev = docSnap.data() as Record<string, unknown>;
          const evType = pickStr(ev, ['type', 'eventType'], 'security_event');
          const uid = pickStr(ev, ['uid', 'userId']);
          if (uid && (evType === 'device_activity' || evType === 'device_registered' || ev.deviceId || ev.ipAddress || ev.ip)) {
            pushExtra(uid, { ...ev, _docId: docSnap.id }, 'security_events');
          }
          securityHistory.push({
            id: docSnap.id,
            type: evType,
            target: pickStr(ev, ['target', 'deviceId', 'ipAddress', 'ip', 'userId', 'uid']),
            reason: pickStr(ev, ['reason', 'deviceModel', 'message']),
            createdBy: pickStr(ev, ['createdBy', 'adminEmail'], 'System'),
            createdAt: asIso(ev.createdAt ?? ev.timestamp),
            _ms: stampMs(ev.createdAt ?? ev.timestamp),
          });
        }

        for (const { col, docs } of extraSnaps) {
          for (const d of docs) {
            const rec = d.data() as Record<string, unknown>;
            const uid = pickStr(rec, ['userId', 'uid', 'ownerUid']);
            if (uid) pushExtra(uid, { ...rec, _docId: d.id }, col);
          }
        }

        const activeFilter = (snap: FirebaseFirestore.QuerySnapshot | null) =>
          (snap?.docs || [])
            .map((docSnap) => {
              const d = docSnap.data() as Record<string, unknown>;
              return {
                id: docSnap.id,
                type: String(d.type || 'device'),
                lockType: String(d.lockType || ''),
                target: String(d.target || ''),
                userId: String(d.userId || d.uid || ''),
                userName: String(d.userName || ''),
                reason: String(d.reason || ''),
                duration: String(d.duration || 'Permanent'),
                active: d.active !== false,
                createdAt: asIso(d.createdAt),
                expiresAt: asIso(d.expiresAt),
                createdBy: String(d.createdBy || 'Admin'),
                _expMs: stampMs(d.expiresAt),
              };
            })
            .filter((b) => b.active !== false && (!b._expMs || b._expMs > Date.now()))
            .map(({ _expMs, ...rest }) => rest);

        const deviceBans = activeFilter(deviceBanSnap);
        const ipBans = activeFilter(ipBanSnap);
        const deviceBanByTarget = new Map(deviceBans.map((b) => [b.target, b]));
        const deviceBanByUser = new Map(deviceBans.filter((b) => b.userId).map((b) => [b.userId, b]));
        const ipBanByTarget = new Map(ipBans.map((b) => [b.target, b]));

        let deviceSessionDocs = 0;
        const deviceGroups = await Promise.all(
          usersSnap.docs.map(async (userDoc) => {
            const user = userDoc.data() as Record<string, unknown>;
            const nested = (user.device && typeof user.device === 'object' ? user.device : {}) as Record<string, unknown>;
            const sessionSnap = await userDoc.ref.collection('deviceSessions').limit(30).get().catch(() => null);
            deviceSessionDocs += sessionSnap?.size || 0;
            const sessions = new Map<string, Record<string, unknown>>();
            for (const docSnap of sessionSnap?.docs || []) {
              sessions.set(docSnap.id, { ...docSnap.data(), _docId: docSnap.id, _source: 'deviceSessions' });
            }
            for (const ev of eventsByUid.get(userDoc.id) || []) {
              const id = pickStr(ev, ['installationId', 'deviceFingerprint', 'deviceId', 'installId', '_docId']);
              if (!id) continue;
              sessions.set(id, { ...(sessions.get(id) || {}), ...ev, _docId: id });
            }

            const base = {
              userId: userDoc.id,
              name: pickStr(user, ['displayName', 'name', 'fullName', 'username'], 'Unknown user'),
              username: pickStr(user, ['username', 'userName', 'handle']),
              email: pickStr(user, ['email', 'emailAddress']),
              uid: pickStr(user, ['uid', 'userId'], userDoc.id),
              registeredAt: asIso(user.createdAt ?? user.createdAtMs),
            };

            const buildRecord = (key: string, session: Record<string, unknown>, source: string) => {
              const deviceId = pickStr(
                session,
                ['installationId', 'deviceFingerprint', 'deviceId', 'installId', 'androidId'],
                pickStr(user, ['deviceFingerprint', 'deviceId', 'installId', 'installationId', 'androidId'], pickStr(nested, ['fingerprint', 'deviceId', 'installId'])),
              );
              const brand = pickStr(session, ['deviceBrand', 'manufacturer', 'brand'], pickStr(user, ['deviceBrand', 'manufacturer', 'brand'], pickStr(nested, ['brand', 'manufacturer'])));
              const model = pickStr(session, ['deviceModel', 'model', 'deviceName'], pickStr(user, ['deviceModel', 'deviceName', 'model'], pickStr(nested, ['model', 'name'], 'Not registered')));
              const android = pickStr(session, ['androidVersion', 'osVersion', 'operatingSystem', 'os'], pickStr(user, ['androidVersion', 'osVersion', 'operatingSystem', 'os']));
              const platform = pickStr(session, ['platform'], pickStr(user, ['platform']));
              const ip = pickStr(session, ['ipAddress', 'lastIp', 'ip', 'clientIp'], pickStr(user, ['lastIp', 'ipAddress', 'lastLoginIp', 'registrationIp', 'ip']));
              const loc = formatLocation(session.location || session.deviceLocation || session.lastKnownLocation || user.deviceLocation || user.lastKnownLocation || user.location);
              const seen = asIso(session.lastSeenAt || session.lastLoginAt || session.updatedAt || session.createdAt || user.lastSeenAt || user.lastLoginAt || user.updatedAt || user.createdAt);
              const deviceLabel =
                brand && model !== 'Not registered' && !model.toLowerCase().includes(brand.toLowerCase())
                  ? `${brand} ${model}`
                  : model;
              const dBan = (deviceId && deviceBanByTarget.get(deviceId)) || deviceBanByUser.get(userDoc.id);
              const iBan = ip ? ipBanByTarget.get(ip) : undefined;
              const isDeviceLocked =
                user.isDeviceLocked === true || user.isDeviceBanned === true || session.isLocked === true || Boolean(dBan);
              const isIpBanned = Boolean(iBan);
              const status = isDeviceLocked || isIpBanned ? 'Banned' : 'Trusted';
              return {
                id: key,
                ...base,
                deviceId,
                deviceBrand: brand,
                deviceModel: model === 'Not registered' ? '' : model,
                device: deviceLabel,
                os: [android && !android.toLowerCase().includes('android') && !android.toLowerCase().includes('ios') ? `Android ${android}` : android, platform]
                  .filter(Boolean)
                  .join(' · ') || 'Not registered',
                appVersion: pickStr(session, ['appVersion', 'version'], pickStr(user, ['appVersion', 'version'])),
                ip,
                location: loc,
                lastSeen: seen,
                source,
                status,
                hasDeviceId: Boolean(deviceId || model !== 'Not registered'),
                isDeviceLocked,
                isIpBanned,
                deviceBanId: dBan?.id || String(user.deviceBanId || ''),
                ipBanId: iBan?.id || '',
                lockReason: String(dBan?.reason || user.deviceBanReason || user.deviceLockReason || ''),
              };
            };

            if (sessions.size > 0) {
              return Array.from(sessions.entries()).map(([sKey, sData]) =>
                buildRecord(`${userDoc.id}:${sKey}`, sData, String(sData._source || 'deviceSessions')),
              );
            }
            return [buildRecord(userDoc.id, {}, 'users')];
          }),
        );

        const devices = deviceGroups.flat();
        const usersPerDevice = new Map<string, Set<string>>();
        const usersPerIp = new Map<string, Set<string>>();
        for (const rec of devices) {
          if (rec.deviceId) {
            const set = usersPerDevice.get(rec.deviceId) || new Set<string>();
            set.add(rec.userId);
            usersPerDevice.set(rec.deviceId, set);
          }
          if (rec.ip) {
            const set = usersPerIp.get(rec.ip) || new Set<string>();
            set.add(rec.userId);
            usersPerIp.set(rec.ip, set);
          }
        }
        for (const rec of devices as any[]) {
          rec.accountsOnDevice = rec.deviceId ? usersPerDevice.get(rec.deviceId)?.size || 1 : 0;
          rec.accountsOnIp = rec.ip ? usersPerIp.get(rec.ip)?.size || 1 : 0;
          if (rec.status === 'Trusted' && (rec.accountsOnDevice > 2 || rec.accountsOnIp > 3)) {
            rec.status = 'Flagged';
          }
        }

        const uniqueIps = new Set(devices.map((d) => d.ip).filter(Boolean));
        const lockedUsers = new Set(devices.filter((d) => d.isDeviceLocked).map((d) => d.userId));
        securityHistory.sort((a, b) => b._ms - a._ms);

        return json({
          ok: true,
          devices,
          deviceBans,
          ipBans,
          events: securityHistory.slice(0, 200).map(({ _ms, ...rest }) => rest),
          counts: {
            users: usersSnap.size,
            devices: devices.filter((r) => r.hasDeviceId).length,
            lockedDevices: lockedUsers.size,
            ipsTracked: uniqueIps.size,
            deviceBans: deviceBans.length,
            ipBans: ipBans.length,
            activityEvents: securityHistory.length,
            deviceSessionDocs,
          },
        });
      } catch (error) {
        const details = safeErrorDetails(error);
        console.error('Device security overview failed:', details);
        return json({ ok: false, error: 'security_overview_failed', ...details }, 503);
      }
    },
  ],

  'POST /api/admin/security/device-lock': [
    requireAuth(),
    permissionGuard('Device, IP & Location Security', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const userId = String(data.userId || '').trim();
        const locked = data.locked !== false;
        const deviceId = String(data.deviceId || '').trim() || `user-device-lock:${userId}`;
        const reason = String(data.reason || (locked ? 'Locked by administrator' : 'Unlocked by administrator')).trim();
        const duration = String(data.duration || 'Permanent');
        if (!userId) return json({ ok: false, error: 'user_id_required' }, 400);
        const { firestore } = await getAdminFirestore();
        const userRef = firestore.collection('users').doc(userId);
        const userSnap = await userRef.get();
        if (!userSnap.exists) return json({ ok: false, error: 'user_not_found' }, 404);
        const userData = userSnap.data() as Record<string, unknown>;
        const userName = pickStr(userData, ['displayName', 'name', 'username'], userId);
        const actor = String(user?.email || ADMIN_EMAILS[0]);
        const durationMs: Record<string, number> = {
          '24 Hours': 86400000,
          '7 Days': 604800000,
          '30 Days': 2592000000,
        };
        const expiresAt = duration === 'Permanent' ? null : new Date(Date.now() + (durationMs[duration] || 86400000));

        if (locked) {
          const banRef = firestore.collection('device_bans').doc();
          await banRef.set({
            type: 'device',
            lockType: 'device_lock',
            target: deviceId,
            userId,
            userName,
            reason,
            duration,
            active: true,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: actor,
            expiresAt,
          });
          await userRef.set(
            {
              isDeviceLocked: true,
              isDeviceBanned: true,
              deviceBanId: banRef.id,
              deviceBanReason: reason,
              deviceLockReason: reason,
              deviceLockedAt: FieldValue.serverTimestamp(),
              deviceBannedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          const sessions = await userRef.collection('deviceSessions').limit(25).get();
          const batch = firestore.batch();
          for (const s of sessions.docs) {
            batch.set(s.ref, { isLocked: true, lockReason: reason, lockedAt: FieldValue.serverTimestamp() }, { merge: true });
          }
          if (!sessions.empty) await batch.commit();
          await firestore.collection('security_events').add({
            type: 'device_locked',
            target: deviceId,
            userId,
            reason,
            banId: banRef.id,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: actor,
          });
          await writeAuditLog(firestore, user, {
            action: 'Lock User Device',
            category: 'Security',
            target: `${userName} (${deviceId})`,
            targetId: userId,
            description: `${reason} (${duration})`,
          });
          return json({ ok: true, locked: true, banId: banRef.id });
        } else {
          await userRef.set(
            {
              isDeviceLocked: false,
              isDeviceBanned: false,
              deviceBanId: FieldValue.delete(),
              deviceBanReason: FieldValue.delete(),
              deviceLockReason: FieldValue.delete(),
              deviceLockedAt: FieldValue.delete(),
              deviceBannedAt: FieldValue.delete(),
            },
            { merge: true },
          );
          const sessions = await userRef.collection('deviceSessions').limit(25).get();
          const batch = firestore.batch();
          for (const s of sessions.docs) {
            batch.set(s.ref, { isLocked: false, lockReason: FieldValue.delete() }, { merge: true });
          }
          if (!sessions.empty) await batch.commit();
          const activeBans = await firestore
            .collection('device_bans')
            .where('active', '==', true)
            .limit(200)
            .get();
          for (const b of activeBans.docs) {
            const bd = b.data() as Record<string, unknown>;
            if (bd.userId === userId || bd.target === deviceId || bd.target === `user-device-lock:${userId}`) {
              await b.ref.set({ active: false, revokedAt: FieldValue.serverTimestamp(), revokedBy: actor }, { merge: true });
            }
          }
          await firestore.collection('security_events').add({
            type: 'device_unlocked',
            target: deviceId,
            userId,
            reason,
            createdAt: FieldValue.serverTimestamp(),
            createdBy: actor,
          });
          await writeAuditLog(firestore, user, {
            action: 'Unlock User Device',
            category: 'Security',
            target: `${userName} (${deviceId})`,
            targetId: userId,
            description: reason,
          });
          return json({ ok: true, locked: false });
        }
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'device_lock_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/security/register-device': [
    requireAuth(),
    permissionGuard('Device, IP & Location Security', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const userId = String(data.userId || '').trim();
        if (!userId) return json({ ok: false, error: 'user_id_required' }, 400);
        const { firestore } = await getAdminFirestore();
        const userRef = firestore.collection('users').doc(userId);
        const userSnap = await userRef.get();
        if (!userSnap.exists) return json({ ok: false, error: 'user_not_found' }, 404);
        const deviceBrand = String(data.deviceBrand || '').trim();
        const deviceModel = String(data.deviceModel || '').trim();
        const deviceId = String(data.deviceId || '').trim() || `dev_${Date.now()}_${randomUUID().slice(0, 8)}`;
        const os = String(data.os || '').trim();
        const appVersion = String(data.appVersion || '').trim();
        const ip = String(data.ip || '').trim();
        const location = String(data.location || '').trim();
        const actor = String(user?.email || ADMIN_EMAILS[0]);

        const patch: Record<string, unknown> = {
          deviceId,
          deviceFingerprint: deviceId,
          lastSeenAt: FieldValue.serverTimestamp(),
        };
        if (deviceBrand) patch.deviceBrand = deviceBrand;
        if (deviceModel) patch.deviceModel = deviceModel;
        if (os) patch.osVersion = os;
        if (appVersion) patch.appVersion = appVersion;
        if (ip) {
          patch.lastIp = ip;
          patch.ipAddress = ip;
        }
        if (location) {
          patch.deviceLocation = location;
          patch.lastKnownLocation = location;
        }
        await userRef.set(patch, { merge: true });
        await userRef
          .collection('deviceSessions')
          .doc(deviceId.replace(/[^a-zA-Z0-9_.-]/g, '_'))
          .set(
            {
              deviceId,
              installationId: deviceId,
              deviceBrand,
              deviceModel,
              osVersion: os,
              appVersion,
              ipAddress: ip,
              location,
              lastSeenAt: FieldValue.serverTimestamp(),
              updatedBy: actor,
            },
            { merge: true },
          );
        await firestore.collection('security_events').add({
          type: 'device_registered',
          eventType: 'device_activity',
          uid: userId,
          userId,
          target: deviceId,
          deviceId,
          deviceBrand,
          deviceModel,
          ipAddress: ip,
          location,
          reason: `Device telemetry registered (${[deviceBrand, deviceModel].filter(Boolean).join(' ') || deviceId})`,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: actor,
        });
        await writeAuditLog(firestore, user, {
          action: 'Register Device & IP',
          category: 'Security',
          target: `${userId} · ${deviceModel || deviceId}`,
          targetId: userId,
          description: `Saved device ${deviceId}${ip ? `, IP ${ip}` : ''}${location ? `, ${location}` : ''}.`,
        });
        return json({ ok: true, deviceId });
      } catch (error) {
        const d = safeErrorDetails(error);
        return json({ ok: false, error: 'register_device_failed', ...d }, 503);
      }
    },
  ],

  'POST /api/admin/security/bans': [
    requireAuth(),
    permissionGuard('Device, IP & Location Security', 'Manage'),
    async ({ body, user }) => {
      try {
        const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
        const type = String(data.type || '');
        const target = String(data.target || '').trim();
        const reason = String(data.reason || '').trim();
        const duration = String(data.duration || 'Permanent');
        const userId = String(data.userId || '').trim();
        const userName = String(data.userName || '').trim();
        if (!['device', 'ip'].includes(type) || !target || !reason) {
          return json({ ok: false, error: 'ban_type_target_and_reason_required' }, 400);
        }
        const { firestore } = await getAdminFirestore();
        const collectionName = type === 'device' ? 'device_bans' : 'ip_bans';
        const duplicate = await firestore
          .collection(collectionName)
          .where('target', '==', target)
          .where('active', '==', true)
          .limit(1)
          .get();
        if (!duplicate.empty) return json({ ok: false, error: 'active_ban_already_exists' }, 409);
        const durationMs: Record<string, number> = {
          '24 Hours': 86400000,
          '7 Days': 604800000,
          '30 Days': 2592000000,
        };
        const expiresAt = duration === 'Permanent' ? null : new Date(Date.now() + (durationMs[duration] || 86400000));
        const banRef = firestore.collection(collectionName).doc();
        const actor = String(user?.email || ADMIN_EMAILS[0]);
        await banRef.set({
          type,
          target,
          userId,
          userName,
          reason,
          duration,
          active: true,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: actor,
          expiresAt,
        });
        await firestore.collection('security_events').add({
          type: type + '_ban_created',
          target,
          reason,
          banId: banRef.id,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: actor,
        });
        let linkedUsers = 0;
        if (type === 'device') {
          const usersSnap = await firestore.collection('users').limit(1000).get();
          for (const userDoc of usersSnap.docs) {
            const userData = userDoc.data() as Record<string, unknown>;
            const nested = (userData.device && typeof userData.device === 'object' ? userData.device : {}) as Record<string, unknown>;
            const rootIds = [
              userData.deviceFingerprint,
              userData.deviceId,
              userData.installId,
              userData.installationId,
              userData.appInstanceId,
              nested.fingerprint,
              nested.deviceId,
              nested.installId,
            ];
            const sessions = await userDoc.ref.collection('deviceSessions').limit(25).get();
            const sessionMatches = sessions.docs.some((sessionDoc) => {
              const session = sessionDoc.data() as Record<string, unknown>;
              return [sessionDoc.id, session.installationId, session.deviceFingerprint, session.deviceId, session.installId].some(
                (value) => typeof value === 'string' && value === target,
              );
            });
            if (userDoc.id === userId || rootIds.some((value) => typeof value === 'string' && value === target) || sessionMatches) {
              await userDoc.ref.set(
                {
                  isDeviceLocked: true,
                  isDeviceBanned: true,
                  deviceBanId: banRef.id,
                  deviceBanReason: reason,
                  deviceBannedAt: FieldValue.serverTimestamp(),
                },
                { merge: true },
              );
              linkedUsers++;
            }
          }
        }
        await writeAuditLog(firestore, user, {
          action: type === 'device' ? 'Ban Device' : 'Block IP Address',
          category: 'Security',
          target,
          targetId: banRef.id,
          description: `${reason} (${duration}, ${linkedUsers} linked account(s))`,
        });
        return json({
          ok: true,
          ban: { id: banRef.id, type, target, reason, duration, active: true, expiresAt: expiresAt?.toISOString() || null },
          linkedUsers,
        });
      } catch (error) {
        const details = safeErrorDetails(error);
        console.error('Device security ban save failed:', details);
        return json({ ok: false, error: 'security_ban_create_failed', ...details }, 503);
      }
    },
  ],

  'DELETE /api/admin/security/bans/:type/:id': [
    requireAuth(),
    permissionGuard('Device, IP & Location Security', 'Delete'),
    async ({ params, user }) => {
      try {
        const type = params.type;
        if (!['device', 'ip'].includes(type)) return json({ ok: false, error: 'invalid_ban_type' }, 400);
        const { firestore } = await getAdminFirestore();
        const col = type === 'device' ? 'device_bans' : 'ip_bans';
        const ref = firestore.collection(col).doc(params.id);
        const snap = await ref.get();
        if (!snap.exists) return json({ ok: false, error: 'ban_not_found' }, 404);
        const ban = snap.data() as Record<string, unknown>;
        const actor = String(user?.email || ADMIN_EMAILS[0]);
        await ref.set({ active: false, revokedAt: FieldValue.serverTimestamp(), revokedBy: actor }, { merge: true });
        if (type === 'device') {
          const linked = await firestore.collection('users').where('deviceBanId', '==', params.id).limit(500).get();
          const batch = firestore.batch();
          for (const docSnap of linked.docs) {
            batch.set(
              docSnap.ref,
              {
                isDeviceLocked: false,
                isDeviceBanned: FieldValue.delete(),
                deviceBanId: FieldValue.delete(),
                deviceBanReason: FieldValue.delete(),
                deviceLockReason: FieldValue.delete(),
                deviceBannedAt: FieldValue.delete(),
              },
              { merge: true },
            );
          }
          if (!linked.empty) await batch.commit();
        }
        await firestore.collection('security_events').add({
          type: type + '_ban_revoked',
          target: String(ban.target || ''),
          banId: params.id,
          createdAt: FieldValue.serverTimestamp(),
          createdBy: actor,
        });
        await writeAuditLog(firestore, user, {
          action: type === 'device' ? 'Revoke Device Ban' : 'Unblock IP Address',
          category: 'Security',
          target: String(ban.target || params.id),
          targetId: params.id,
          description: `Revoked ${type} restriction.`,
        });
        return json({ ok: true, revoked: true });
      } catch (error) {
        const x = safeErrorDetails(error);
        return json({ ok: false, error: 'security_ban_revoke_failed', ...x }, 503);
      }
    },
  ],
});