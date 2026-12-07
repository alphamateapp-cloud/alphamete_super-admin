import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import { auth, db, firebaseConfig, formatFirestoreError, isPermissionError, storage } from './adminFirebase';

const OWNER_EMAIL = 'alphamateapp@gmail.com';
const SUBADMIN_EMAILS = ['faiziromeo102@gmail.com'];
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

const LIVE_COLLECTIONS = [
  'partyRooms',
  'liveStreams',
  'live_sessions',
  'party_rooms',
  'pkMatches',
  'pk_matches',
  'teamMatches',
  'team_matches',
  'liveRooms',
  'live_rooms',
  'audioRooms',
  'audio_rooms',
  'rooms',
];
const REEL_COLLECTIONS = [
  'reels',
  'moments',
  'shortVideos',
  'short_videos',
  'videoPosts',
  'video_posts',
  'posts',
  'videos',
  'userReels',
  'user_reels',
  'userMoments',
  'user_moments',
  'reelVideos',
  'reel_videos',
  'momentPosts',
  'moment_posts',
  'feed',
  'feeds',
  'clips',
];

function actorEmail(): string {
  return String(auth.currentUser?.email || OWNER_EMAIL).trim().toLowerCase();
}

function actorUid(): string {
  return String(auth.currentUser?.uid || '');
}

function makeIdempotentTxRef(requestId: unknown) {
  const clean = String(requestId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80);
  if (clean) return { ref: doc(db, 'coin_transactions', `tx_${clean}`), isIdempotent: true, requestId: clean };
  return { ref: doc(collection(db, 'coin_transactions')), isIdempotent: false, requestId: '' };
}

function emailKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .split('')
    .map(ch => ('.#$[]/'.includes(ch) ? '_' : ch))
    .join('');
}

function first(d: Record<string, unknown>, keys: string[], fallback: unknown = ''): unknown {
  for (const k of keys) {
    if (d[k] !== undefined && d[k] !== null) return d[k];
  }
  return fallback;
}

function asIso(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'number') return new Date(value).toISOString();
  return String(value);
}

function stampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value === 'object' && value !== null && 'toMillis' in value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function safeUserRecord(id: string, data: Record<string, unknown>) {
  const fields = [
    'displayName', 'name', 'fullName', 'username', 'userName', 'handle',
    'uniqueId', 'uid', 'userId', 'avatar', 'avatarUrl', 'photoURL', 'photoUrl', 'profileImage', 'profileImageUrl',
    'level', 'currentLevel', 'vip', 'vipLevel', 'isVerified', 'verified', 'blueTick',
    'coins', 'coinBalance', 'diamonds', 'totalEarned', 'earnedCoins', 'totalSpent', 'spentCoins',
    'isLive', 'liveEnabled', 'isPartyEnabled', 'partyEnabled', 'isHost',
    'agencyId', 'hostAgencyId', 'agency_id', 'warningCount', 'lastAdminWarning',
    'isDeviceLocked', 'deviceLocked', 'isDeviceBanned', 'isIpBanned',
    'status', 'isActive', 'isBlocked', 'isSuspended', 'isDeleted', 'moderationReason',
    'country', 'email', 'emailAddress', 'phone', 'phoneNumber', 'createdAt', 'createdAtMs', 'lastSeenAt', 'lastSeenAtMs',
  ];
  const safe: Record<string, unknown> = {};
  for (const f of fields) {
    const v = data[f];
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
      if (v !== undefined) safe[f] = v;
    } else if (v && typeof v === 'object' && 'toDate' in v && typeof (v as { toDate?: unknown }).toDate === 'function') {
      safe[f] = (v as { toDate: () => Date }).toDate().toISOString();
    }
  }
  return { id, ...safe, _fieldNames: Object.keys(data).sort() };
}

function countOccupiedSeats(seats: unknown): number {
  if (Array.isArray(seats)) {
    return seats.filter(s => {
      if (!s || typeof s !== 'object') return false;
      const obj = s as Record<string, unknown>;
      return Boolean(obj.userId || obj.uid || obj.hostId || obj.occupied === true || obj.isOccupied === true);
    }).length;
  }
  if (seats && typeof seats === 'object') {
    return Object.values(seats as Record<string, unknown>).filter(s => {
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

function classifyLiveSessionStatus(d: Record<string, unknown>): {
  status: 'Active' | 'Suspended' | 'Ended';
  endedAt: string;
  updatedAt: string;
} {
  const endedAtRaw = first(d, ['endedAt', 'closedAt', 'finishedAt', 'stoppedAt', 'endTime', 'ended_at', 'closed_at'], '');
  const endedAt = asIso(endedAtRaw);
  const updatedAt = asIso(first(d, ['updatedAt', 'lastHeartbeatAt', 'heartbeatAt', 'lastPingAt', 'pingAt', 'lastActiveAt', 'adminActionAt'], ''));
  const rawState = String(first(d, ['status', 'state', 'liveStatus', 'live_status', 'roomStatus', 'room_status', 'sessionStatus'], '')).trim();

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
    /end|closed|close|finish|offline|inactive|stop|expir|cancel|archiv|complet|dead|idle|terminat|delet|disconnect|^off$/i.test(rawState);

  if (explicitlyEndedBool || explicitlyEndedState || Boolean(endedAt)) {
    return { status: 'Ended', endedAt: endedAt || updatedAt, updatedAt };
  }

  const expiresMs = stampMs(d.expiresAt);
  if (expiresMs > 0 && expiresMs < Date.now()) {
    return { status: 'Ended', endedAt: asIso(d.expiresAt), updatedAt };
  }

  const heartbeatMs = stampMs(d.lastHeartbeatAt ?? d.heartbeatAt ?? d.lastPingAt ?? d.pingAt);
  if (heartbeatMs > 0 && Date.now() - heartbeatMs > 10 * 60 * 1000) {
    return { status: 'Ended', endedAt: asIso(d.lastHeartbeatAt ?? d.heartbeatAt ?? d.lastPingAt ?? d.pingAt), updatedAt };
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
    /^(active|live|online|running|open|on|ongoing|streaming|started|hosting|playing|in_progress)$/i.test(rawState);

  const viewers = extractLiveViewerCount(d);
  if (hasPositiveFlag || viewers > 0) {
    return { status: 'Active', endedAt: '', updatedAt };
  }

  return { status: 'Ended', endedAt: updatedAt, updatedAt };
}

function extractParticipants(d: Record<string, unknown>): Array<{ uid: string; name: string; role: string }> {
  const out: Array<{ uid: string; name: string; role: string }> = [];
  const seen = new Set<string>();
  const pushEntry = (item: unknown, fallbackRole: string) => {
    if (typeof item === 'string' && item.trim()) {
      const uid = item.trim();
      if (!seen.has(uid)) {
        seen.add(uid);
        out.push({ uid, name: uid, role: fallbackRole });
      }
      return;
    }
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const uid = String(first(obj, ['uid', 'userId', 'id', 'hostId'], '')).trim();
    const name = String(first(obj, ['displayName', 'name', 'username', 'userName'], uid || 'Participant')).trim();
    if (!uid && !name) return;
    const key = uid || name;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ uid: uid || key, name, role: String(obj.role || fallbackRole) });
  };

  for (const seatKey of ['seats', 'micSeats', 'seatMap']) {
    const seats = d[seatKey];
    if (Array.isArray(seats)) seats.forEach(s => pushEntry(s, 'Seat'));
    else if (seats && typeof seats === 'object') Object.values(seats as Record<string, unknown>).forEach(s => pushEntry(s, 'Seat'));
  }
  for (const key of ['participants', 'members', 'onlineUsers', 'activeUsers', 'viewers', 'audience']) {
    const val = d[key];
    if (Array.isArray(val)) val.forEach(v => pushEntry(v, 'Viewer'));
    else if (val && typeof val === 'object' && !('toDate' in val)) {
      Object.entries(val as Record<string, unknown>).forEach(([k, v]) => {
        if (v && typeof v === 'object') pushEntry({ uid: k, ...(v as Record<string, unknown>) }, 'Viewer');
        else if (v) pushEntry(k, 'Viewer');
      });
    }
  }
  return out.slice(0, 60);
}

function normalizeLive(colName: string, id: string, d: Record<string, unknown>) {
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
      ['hostId', 'hostUid', 'hostUserId', 'hostUserID', 'userId', 'userID', 'uid', 'ownerId', 'ownerUid', 'creatorId', 'createdBy', 'host_id', 'user_id'],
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
  const typeRaw = String(first(d, ['type', 'roomType', 'room_type', 'liveType', 'sessionType', 'broadcastType'], colName));
  const type = /party|audio/i.test(typeRaw) || /party|audio/i.test(colName)
    ? 'Party'
    : /pk/i.test(typeRaw) || /pk/i.test(colName)
      ? 'PK Match'
      : /team/i.test(typeRaw) || /team/i.test(colName)
        ? 'Team'
        : 'Solo Live';
  const { status, endedAt, updatedAt } = classifyLiveSessionStatus(d);
  const started = asIso(first(d, ['startedAt', 'startAt', 'liveStartedAt', 'createdAt', 'created_at', 'startTime', 'timestamp'], ''));
  return {
    collection: colName,
    id,
    host,
    username: String(first(d, ['username', 'userName', 'handle', 'hostUsername'], first(nested, ['username', 'userName', 'handle'], host))),
    uid,
    uniqueId: String(first(d, ['hostUniqueId', 'uniqueId', 'userUniqueId', 'publicId', 'host_unique_id'], first(nested, ['uniqueId', 'userUniqueId', 'publicId'], ''))),
    avatarUrl: String(first(d, ['hostAvatar', 'hostPhotoURL', 'hostPhotoUrl', 'avatarUrl', 'photoURL', 'photoUrl', 'profileImage', 'profileImageUrl', 'dp', 'image', 'hostDp'], first(nested, ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage', 'image', 'dp'], ''))),
    roomName: String(first(d, ['roomName', 'partyName', 'title', 'name', 'topic'], '')),
    type,
    users: extractLiveViewerCount(d),
    capacity: Number(first(d, ['capacity', 'maxUsers', 'seatCount', 'maxParticipants'], 0)) || 0,
    scoreA: Number(first(d, ['scoreA', 'teamAScore', 'leftScore', 'hostScore'], 0)) || 0,
    scoreB: Number(first(d, ['scoreB', 'teamBScore', 'rightScore', 'opponentScore'], 0)) || 0,
    country: String(first(d, ['country', 'countryName'], '')),
    status,
    isActiveNow: status === 'Active',
    started,
    endedAt,
    updatedAt,
    participants: extractParticipants(d),
    reason: String(first(d, ['adminReason', 'suspensionReason', 'moderationReason'], '')),
    rawFields: Object.keys(d),
  };
}

async function resolveClientStorageUrl(d: Record<string, unknown>, fallback: string): Promise<string> {
  if (fallback && /^https?:\/\//i.test(fallback)) return fallback;
  const nested = (d.video && typeof d.video === 'object' ? d.video : d.media && typeof d.media === 'object' ? d.media : {}) as Record<string, unknown>;
  const pathCandidate = first(
    d,
    ['videoPath', 'storagePath', 'filePath', 'objectPath', 'mediaPath', 'videoStoragePath', 'storage_key', 'videoFilePath', 'storageRef'],
    first(nested, ['path', 'fullPath', 'storagePath', 'filePath', 'objectPath'], fallback),
  );
  let rawPath = typeof pathCandidate === 'string' ? pathCandidate.trim() : '';
  if (!rawPath) return fallback;
  if (/^https?:\/\//i.test(rawPath)) return rawPath;
  if (rawPath.startsWith('gs://')) {
    const m = rawPath.match(/^gs:\/\/[^/]+\/(.+)$/);
    if (m) rawPath = m[1];
  }
  rawPath = rawPath.replace(/^\/+/, '');
  if (!rawPath) return fallback;
  try {
    return await getDownloadURL(storageRef(storage, rawPath));
  } catch {
    return fallback;
  }
}

function normalizeReel(colName: string, id: string, d: Record<string, unknown>) {
  const nested = (d.author || d.user || d.owner || {}) as Record<string, unknown>;
  const user = String(first(d, ['displayName', 'userName', 'username', 'user_name', 'name', 'fullName', 'authorName', 'creatorName'], first(nested, ['displayName', 'name', 'username', 'userName'], 'Unknown User')));
  const uid = String(first(d, ['userId', 'uid', 'ownerUid', 'authorId', 'creatorId', 'createdBy', 'user_id'], first(nested, ['uid', 'userId', 'id'], '')));
  const videoRaw = first(d, ['videoUrl', 'videoURL', 'playbackUrl', 'mediaUrl', 'mediaURL', 'downloadURL', 'downloadUrl', 'fileUrl', 'video', 'storageUrl', 'media', 'url'], first(nested, ['videoUrl', 'mediaUrl', 'url'], ''));
  const imageRaw = first(d, ['imageUrl', 'imageURL', 'photoUrl', 'photoURL', 'thumbnailUrl', 'thumbUrl', 'coverUrl', 'image', 'photo'], Array.isArray(d.images) && d.images.length ? d.images[0] : Array.isArray(d.mediaUrls) && d.mediaUrls.length ? d.mediaUrls[0] : '');
  const extractUrl = (v: unknown): string => {
    if (typeof v === 'string') return v;
    if (v && typeof v === 'object') {
      const obj = v as Record<string, unknown>;
      return String(obj.url || obj.videoUrl || obj.mediaUrl || obj.downloadURL || obj.imageUrl || '');
    }
    return '';
  };
  const videoUrl = extractUrl(videoRaw);
  const thumbnailUrl = extractUrl(imageRaw);
  const mediaUrl = videoUrl || thumbnailUrl;
  const mediaKind: 'image' | 'video' =
    (!videoUrl && Boolean(thumbnailUrl)) ||
    /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(mediaUrl) ||
    String(d.mediaType || d.postType || '').toLowerCase() === 'image'
      ? 'image'
      : 'video';
  const statusRaw = String(first(d, ['adminModerationStatus', 'moderationStatus', 'status', 'visibility'], 'Published'));
  const removed = d.isDeleted === true || d.isRemoved === true || /removed|deleted|rejected/i.test(statusRaw);
  const reported = d.isReported === true || Number(first(d, ['reportCount', 'reportsCount'], 0)) > 0 || /reported/i.test(statusRaw);
  const review = /review|pending|processing/i.test(statusRaw);
  const status = removed ? 'Removed' : reported ? 'Reported' : review ? 'Under Review' : 'Published';
  const uploaded = asIso(first(d, ['createdAt', 'uploadedAt', 'created_at', 'timestamp', 'publishedAt', 'createdAtMs'], ''));
  return {
    id,
    collection: colName,
    user,
    username: String(first(d, ['username', 'userName', 'handle', 'authorUsername'], first(nested, ['username', 'userName', 'handle'], user))),
    uid,
    uniqueId: String(first(d, ['uniqueId', 'userUniqueId'], first(nested, ['uniqueId', 'userUniqueId'], ''))),
    avatarUrl: String(first(d, ['authorPhotoURL', 'authorAvatar', 'userAvatar', 'avatarUrl', 'profileImage', 'dpUrl', 'userPhoto'], first(nested, ['photoURL', 'avatar', 'profileImage'], ''))),
    level: Number(first(d, ['level', 'currentLevel'], 0)) || 0,
    vip: Number(first(d, ['vip', 'vipLevel'], 0)) || 0,
    caption: String(first(d, ['caption', 'description', 'text', 'content', 'title'], '')),
    hashtags: Array.isArray(d.hashtags) ? d.hashtags.join(' ') : String(d.hashtags || ''),
    views: Number(first(d, ['views', 'viewCount', 'viewsCount', 'totalViews'], 0)) || 0,
    likes: Number(first(d, ['likes', 'likeCount', 'likesCount', 'totalLikes'], 0)) || 0,
    comments: Number(first(d, ['comments', 'commentCount', 'commentsCount', 'totalComments'], 0)) || 0,
    shares: Number(first(d, ['shares', 'shareCount', 'sharesCount', 'totalShares'], 0)) || 0,
    status,
    duration: String(first(d, ['duration', 'durationText', 'videoDuration'], '')),
    uploaded,
    category: /moment|post|feed/i.test(colName) || /moment|photo|image/i.test(String(d.type || d.mediaType || '')) || mediaKind === 'image' ? 'Moment' : 'Video',
    avatar: user.split(/\s+/).map(x => x[0] || '').join('').slice(0, 2).toUpperCase() || 'U',
    flagged: reported,
    pinned: d.isPinned === true || d.pinned === true,
    blocked: d.isBlocked === true || d.uploadBlocked === true,
    mediaUrl,
    thumbnailUrl,
    mediaKind,
    rawFields: Object.keys(d),
  };
}

async function safeGetDocs(colName: string, max = 300): Promise<Array<Record<string, any>>> {
  try {
    const snap = await getDocs(query(collection(db, colName), limit(max)));
    return snap.docs.map(d => ({ id: d.id, ...(d.data() as Record<string, any>) }));
  } catch (err: any) {
    if (isPermissionError(err)) {
      console.warn(`Firestore rules blocked list on "${colName}".`);
    }
    return [];
  }
}

async function findUserDoc(identifier: string) {
  const directRef = doc(db, 'users', identifier);
  const directSnap = await getDoc(directRef);
  if (directSnap.exists()) return { ref: directRef, id: directSnap.id, data: directSnap.data() as Record<string, unknown> };

  for (const field of ['uid', 'userId', 'uniqueId', 'email', 'emailAddress', 'username', 'userName']) {
    try {
      const q = await getDocs(query(collection(db, 'users'), where(field, '==', identifier), limit(1)));
      if (!q.empty) {
        const hit = q.docs[0];
        return { ref: hit.ref, id: hit.id, data: hit.data() as Record<string, unknown> };
      }
    } catch {
      // Try next field
    }
  }
  return null;
}

function makeError(message: string, status = 400) {
  const err: any = new Error(message);
  err.response = { status, data: { ok: false, error: message, diagnosticMessage: message } };
  return err;
}

export async function dispatchFirestoreAdminRequest<T = any>(
  method: string,
  rawPath: string,
  body?: unknown,
): Promise<{ data: T; status: number; headers: Headers }> {
  const url = new URL(rawPath.startsWith('/') ? rawPath : `/${rawPath}`, 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '');
  const queryParams = Object.fromEntries(url.searchParams.entries());
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const ok = (payload: any, status = 200) => ({ data: payload as T, status, headers: new Headers({ 'content-type': 'application/json' }) });

  // 1. Firebase status
  if (method === 'GET' && (pathname === '/api/admin/firebase-status' || pathname === '/api/admin/status')) {
    return ok({
      ok: true,
      connected: true,
      firebase: {
        connected: true,
        projectId: firebaseConfig.projectId,
        databaseId: firebaseConfig.firestoreDatabaseId,
      },
    });
  }

  // 2. Access lookup
  if (method === 'GET' && pathname === '/api/admin/access') {
    const email = actorEmail();
    if (email === OWNER_EMAIL) {
      return ok({ ok: true, email, isOwner: true, role: 'Super Admin', visibleMenus: MENU_LABELS, permissions: ['*'] });
    }
    let snap = await getDoc(doc(db, 'admin_access', email)).catch(() => null);
    if (!snap || !snap.exists()) {
      snap = await getDoc(doc(db, 'admin_access', emailKey(email))).catch(() => null);
    }
    const ownerOnly = new Set(['Admin & Staff Management', 'Roles & Permissions']);
    const nonOwnerMenus = MENU_LABELS.filter(m => !ownerOnly.has(m));
    if (!snap || !snap.exists()) {
      if (!SUBADMIN_EMAILS.includes(email)) throw makeError('Not authorized', 403);
      return ok({ ok: true, email, isOwner: false, role: 'Sub Admin', visibleMenus: nonOwnerMenus, permissions: nonOwnerMenus.map(m => `${m}:Manage`) });
    }
    const d = snap.data() as Record<string, unknown>;
    if (d.active === false || String(d.status || '').toLowerCase() === 'inactive') throw makeError('Account disabled', 403);
    const savedMenus = Array.isArray(d.visibleMenus) ? d.visibleMenus.filter((v): v is string => typeof v === 'string' && !ownerOnly.has(v)) : [];
    const savedModPerms = Array.isArray(d.modulePermissions) ? d.modulePermissions.filter((v): v is string => typeof v === 'string' && !ownerOnly.has(v)) : [];
    const savedPerms = Array.isArray(d.permissions) ? d.permissions.filter((v): v is string => typeof v === 'string') : [];
    const effectiveMenus = savedMenus.length ? savedMenus : savedModPerms.length ? savedModPerms : nonOwnerMenus;
    const effectivePerms = savedPerms.length ? savedPerms : effectiveMenus.map(m => `${m}:Manage`);
    return ok({
      ok: true,
      email,
      isOwner: false,
      role: String(d.role || 'Sub Admin'),
      visibleMenus: effectiveMenus,
      permissions: effectivePerms,
    });
  }

  // 3. Dashboard aggregates
  if (method === 'GET' && pathname === '/api/admin/dashboard') {
    const [users, partyRooms, liveStreams, reels, agencies, giftTx, coinTx, auditLogs, agencyRequests] = await Promise.all([
      safeGetDocs('users', 2000),
      safeGetDocs('partyRooms', 500),
      safeGetDocs('liveStreams', 500),
      safeGetDocs('reels', 500),
      safeGetDocs('agencies', 300),
      safeGetDocs('giftTransactions', 300),
      safeGetDocs('coin_transactions', 300),
      safeGetDocs('admin_audit_logs', 100),
      safeGetDocs('agency_requests', 100),
    ]);

    let totalCoins = 0;
    let vipUsers = 0;
    let hostUsers = 0;
    let agencyUsers = 0;
    const growthBuckets = new Map<string, number>();

    for (const u of users) {
      totalCoins += Math.max(0, Number(u.coins ?? u.coinBalance ?? u.diamonds ?? 0) || 0);
      const isVip = Number(u.vipLevel ?? u.vip ?? 0) > 0;
      const isAgency = Boolean(u.agencyId || u.hostAgencyId || u.agency_id);
      const isHost = Boolean(u.isLive || u.isHost || u.liveEnabled || u.isPartyEnabled);
      if (isVip) vipUsers++;
      if (isAgency) agencyUsers++;
      if (isHost) hostUsers++;

      const ms = stampMs(u.createdAt ?? u.createdAtMs);
      if (ms > 0) {
        const dayKey = new Date(ms).toISOString().slice(0, 10);
        growthBuckets.set(dayKey, (growthBuckets.get(dayKey) || 0) + 1);
      }
    }

    const activePartyRooms = partyRooms.filter(r => classifyLiveSessionStatus(r).status === 'Active');
    const activeSoloStreams = liveStreams.filter(r => classifyLiveSessionStatus(r).status === 'Active');
    const activeRoomsList = [...activePartyRooms, ...activeSoloStreams];
    const activePartyCount = activePartyRooms.length;
    const activeSoloLiveCount = activeSoloStreams.length;

    const liveUsers = activeRoomsList.reduce(
      (sum, r) => sum + extractLiveViewerCount(r),
      0,
    );

    const reportedReels = reels.filter(r => r.isReported === true || Number(r.reportCount ?? 0) > 0).length;
    const pendingAgencyRequests = agencyRequests.filter(r => !['Approved', 'Rejected'].includes(String(r.status || 'Pending'))).length;

    const topAgencies = [...agencies]
      .map(a => {
        const coins = Math.max(0, Math.floor(Number(a.totalCoinsIssued ?? a.agencyBalance ?? a.coinBalance ?? a.coins ?? 0) || 0));
        const hostCount = Number(a.hostCount || 0) || users.filter(u => String(first(u, ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId'], '')) === a.id).length;
        return {
          id: a.id,
          name: String(a.name || 'Unnamed Agency'),
          owner: String(a.ownerUsername || a.ownerName || a.ownerUid || '—'),
          hosts: hostCount,
          coins,
          type: String(a.type || 'Agency'),
        };
      })
      .sort((a, b) => b.coins - a.coins)
      .slice(0, 5);

    const recentEvents: Array<{ id: string; kind: string; title: string; detail: string; timestamp: string; ms: number }> = [];
    for (const log of auditLogs) {
      const ms = stampMs(log.createdAt ?? log.timestamp);
      recentEvents.push({
        id: `audit-${log.id}`,
        kind: 'audit',
        title: String(log.action || 'Admin action'),
        detail: String(log.target || log.description || log.createdBy || ''),
        timestamp: asIso(log.createdAt ?? log.timestamp),
        ms,
      });
    }
    for (const tx of coinTx.slice(0, 15)) {
      const ms = stampMs(tx.createdAt ?? tx.timestamp);
      recentEvents.push({
        id: `coin-${tx.id}`,
        kind: 'coin',
        title: String(tx.type || 'Coin transaction'),
        detail: `${Number(tx.amount || 0).toLocaleString('en-US')} coins · ${String(tx.agencyName || tx.userId || tx.reason || '')}`,
        timestamp: asIso(tx.createdAt ?? tx.timestamp),
        ms,
      });
    }
    for (const u of [...users].sort((a, b) => stampMs(b.createdAt ?? b.createdAtMs) - stampMs(a.createdAt ?? a.createdAtMs)).slice(0, 8)) {
      const ms = stampMs(u.createdAt ?? u.createdAtMs);
      recentEvents.push({
        id: `user-${u.id}`,
        kind: 'user',
        title: 'User registered',
        detail: String(first(u, ['displayName', 'name', 'username', 'email'], u.id)),
        timestamp: asIso(u.createdAt ?? u.createdAtMs),
        ms,
      });
    }
    recentEvents.sort((a, b) => b.ms - a.ms);

    const rangeParam = String(queryParams.range || '7d').toLowerCase();
    const daysCount = rangeParam === '30d' ? 30 : rangeParam === '90d' ? 90 : rangeParam === '1d' ? 1 : 7;
    const growthSeries = Array.from(growthBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-daysCount)
      .map(([date, count]) => ({ date, count }));

    const regularUsers = Math.max(0, users.length - vipUsers);
    const coinsPurchased = coinTx.reduce((sum, tx) => sum + Math.max(0, Number(tx.amount || 0) || 0), 0);

    return ok({
      ok: true,
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      totalUsers: users.length,
      liveUsers,
      partyRooms: activePartyCount,
      liveSessions: activeSoloLiveCount,
      reels: reels.length,
      reportedReels,
      totalCoins,
      vipUsers,
      hostUsers,
      agencyUsers,
      regularUsers,
      giftsSent: giftTx.length,
      coinsPurchased,
      agenciesCount: agencies.length,
      pendingAgencyRequests,
      topAgencies,
      recentEvents: recentEvents.slice(0, 10),
      growthSeries,
    });
  }

  // 4. Users CRUD
  if (method === 'GET' && pathname === '/api/admin/users') {
    const n = Number(queryParams.limit || 50);
    const max = Number.isFinite(n) ? Math.min(500, Math.max(1, Math.floor(n))) : 50;
    try {
      const col = collection(db, 'users');
      const [snap, countSnap] = await Promise.all([
        getDocs(query(col, limit(max))),
        getCountFromServer(col).catch(() => null),
      ]);
      const users = snap.docs.map(d => safeUserRecord(d.id, d.data() as Record<string, unknown>));
      return ok({
        ok: true,
        collection: 'users',
        projectId: firebaseConfig.projectId,
        count: users.length,
        totalCount: countSnap ? countSnap.data().count : users.length,
        users,
        nextCursor: snap.docs.length === max ? snap.docs[snap.docs.length - 1].id : null,
      });
    } catch (err) {
      throw makeError(formatFirestoreError(err, 'users'), isPermissionError(err) ? 403 : 500);
    }
  }

  const userHistMatch = /^\/api\/admin\/users\/([^/]+)\/history$/.exec(pathname);
  if (method === 'GET' && userHistMatch) {
    const userId = decodeURIComponent(userHistMatch[1]);
    const [txRows, warnRows, auditRows, deviceSnap] = await Promise.all([
      safeGetDocs('coin_transactions', 400),
      safeGetDocs('user_warnings', 200),
      safeGetDocs('admin_audit_logs', 300),
      getDocs(query(collection(db, 'users', userId, 'deviceSessions'), limit(50))).catch(() => null),
    ]);
    const transactions = txRows
      .filter(t => String(t.userId || t.uid || '') === userId)
      .map(t => ({
        id: t.id,
        type: String(t.type || 'Transaction'),
        direction: String(t.direction || ''),
        amount: Number(t.amount || 0),
        balanceBefore: Number(t.balanceBefore ?? 0),
        balanceAfter: Number(t.balanceAfter ?? 0),
        reason: String(t.reason || ''),
        createdBy: String(t.createdBy || ''),
        createdAt: asIso(t.createdAt ?? t.timestamp),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50);
    const warnings = warnRows
      .filter(w => String(w.userId || w.uid || '') === userId)
      .map(w => ({
        id: w.id,
        message: String(w.message || w.reason || ''),
        source: String(w.source || 'admin'),
        createdBy: String(w.createdBy || ''),
        createdAt: asIso(w.createdAt ?? w.timestamp),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
    const deviceSessions = (deviceSnap?.docs || []).map(d => {
      const s = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        deviceId: String(s.deviceId || d.id),
        deviceModel: String(s.deviceModel || s.model || ''),
        ipAddress: String(s.ipAddress || s.ip || ''),
        location: typeof s.location === 'string' ? s.location : '',
        isLocked: s.isLocked === true || s.isBanned === true,
        lastSeenAt: asIso(s.lastSeenAt ?? s.updatedAt ?? s.createdAt),
      };
    });
    const audit = auditRows
      .filter(a => String(a.targetId || a.target || '') === userId)
      .map(a => ({
        id: a.id,
        action: String(a.action || ''),
        description: String(a.description || ''),
        createdBy: String(a.createdBy || ''),
        createdAt: asIso(a.createdAt ?? a.timestamp),
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 30);
    return ok({ ok: true, userId, transactions, warnings, deviceSessions, audit });
  }

  const userPutMatch = /^\/api\/admin\/users\/([^/]+)$/.exec(pathname);
  if (method === 'PUT' && userPutMatch) {
    const userId = decodeURIComponent(userPutMatch[1]);
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw makeError('User not found', 404);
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
    for (const [key, value] of Object.entries(data)) {
      if (key === 'reason') continue;
      if (key === 'status') {
        const status = String(value);
        update.status = status;
        update.isActive = status === 'Active';
        update.isBlocked = status === 'Blocked';
        update.isSuspended = status === 'Suspended';
        update.moderationReason = status === 'Active' ? deleteField() : String(data.reason || 'Admin action');
        update.moderatedAt = status === 'Active' ? deleteField() : serverTimestamp();
        continue;
      }
      const choices = aliases[key] || [key];
      const target = choices.find(f => Object.prototype.hasOwnProperty.call(existing, f)) || choices[0];
      update[target] = value;
    }
    update.adminUpdatedAt = serverTimestamp();
    update.adminUpdatedBy = actorEmail();
    await setDoc(ref, update, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: data.status ? `User Status: ${String(data.status)}` : 'Update User Profile',
      category: 'User Management',
      target: String(existing.displayName || existing.username || userId),
      targetId: userId,
      description: `Updated fields: ${Object.keys(update).filter(k => !k.startsWith('admin')).join(', ')}${data.reason ? ` · ${String(data.reason)}` : ''}`,
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    const updated = await getDoc(ref);
    return ok({ ok: true, user: safeUserRecord(updated.id, (updated.data() || {}) as Record<string, unknown>), updatedFields: Object.keys(update) });
  }

  const userWarnMatch = /^\/api\/admin\/users\/([^/]+)\/warnings$/.exec(pathname);
  if (method === 'POST' && userWarnMatch) {
    const userId = decodeURIComponent(userWarnMatch[1]);
    const message = String(data.message || '').trim();
    if (!message) throw makeError('Warning message is required', 400);
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw makeError('User not found', 404);
    await addDoc(collection(db, 'user_warnings'), {
      userId,
      message,
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
      adminUid: actorUid(),
      status: 'Issued',
    });
    await setDoc(ref, { lastAdminWarning: message, lastWarningAt: serverTimestamp(), warningCount: increment(1) }, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Send User Warning',
      category: 'User Management',
      target: userId,
      targetId: userId,
      description: message,
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, warning: { message, status: 'Issued' } });
  }

  const userDelMatch = /^\/api\/admin\/users\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && userDelMatch) {
    const userId = decodeURIComponent(userDelMatch[1]);
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw makeError('User not found', 404);
    await setDoc(ref, { isDeleted: true, status: 'Deleted', isActive: false, deletedAt: serverTimestamp(), deletedBy: actorEmail() }, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Delete User (Soft)',
      category: 'User Management',
      target: userId,
      targetId: userId,
      description: 'Marked user account as Deleted in Firestore.',
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, deleted: true, mode: 'soft_delete' });
  }

  if (method === 'GET' && pathname === '/api/admin/user-warnings') {
    const [warnRows, userRows] = await Promise.all([
      safeGetDocs('user_warnings', 300),
      safeGetDocs('users', 600),
    ]);
    const userMap = new Map<string, Record<string, unknown>>();
    for (const u of userRows) {
      const keys = [u.id, u.uid, u.userId, u.uniqueId]
        .map(v => (v !== undefined && v !== null ? String(v).trim() : ''))
        .filter(Boolean);
      for (const k of keys) {
        if (!userMap.has(k)) userMap.set(k, u);
      }
    }
    const warnings = warnRows
      .map(w => {
        const uid = String(first(w, ['userId', 'uid', 'targetId'], ''));
        const u = (uid && userMap.get(uid)) || {};
        return {
          id: w.id,
          userId: uid,
          userName: String(first(u, ['displayName', 'name', 'fullName', 'username'], w.username || uid || 'Unknown User')),
          username: String(first(u, ['username', 'userName', 'handle'], w.username || '')),
          uniqueId: String(first(u, ['uniqueId', 'uid'], uid)),
          message: String(first(w, ['message', 'reason', 'note'], '')),
          status: String(w.status || 'Issued'),
          source: String(w.source || 'admin_moderation'),
          createdBy: String(first(w, ['createdBy', 'issuedBy'], 'Admin')),
          createdAt: asIso(w.createdAt ?? w.timestamp),
          createdMs: stampMs(w.createdAt ?? w.timestamp),
        };
      })
      .sort((a, b) => b.createdMs - a.createdMs);
    return ok({ ok: true, warnings, count: warnings.length });
  }

  // 5. Live & Party sessions
  if (method === 'GET' && pathname === '/api/admin/live-sessions') {
    const [colResults, allUsers] = await Promise.all([
      Promise.all(LIVE_COLLECTIONS.map(async colName => ({ colName, rows: await safeGetDocs(colName, 250) }))),
      safeGetDocs('users', 600),
    ]);

    const userIndex = new Map<string, Record<string, unknown>>();
    for (const u of allUsers) {
      const keys = [u.id, u.uid, u.userId, u.uniqueId, u.userUniqueId, u.username, u.userName]
        .map(v => (v !== undefined && v !== null ? String(v).trim().toLowerCase() : ''))
        .filter(Boolean);
      for (const k of keys) {
        if (!userIndex.has(k)) userIndex.set(k, u);
      }
    }

    const sessions: any[] = [];
    const sources: string[] = [];

    for (const { colName, rows } of colResults) {
      if (!rows.length) continue;
      sources.push(colName);
      for (const row of rows) {
        const base = normalizeLive(colName, row.id, row);
        const lookupKey = (base.uid || base.uniqueId || base.username || '').trim().toLowerCase();
        const profile = (lookupKey && userIndex.get(lookupKey)) || {};
        sessions.push({
          ...base,
          host: String(first(profile, ['displayName', 'name', 'fullName', 'username', 'userName'], base.host)),
          username: String(first(profile, ['username', 'userName', 'handle'], base.username)),
          uniqueId: String(first(profile, ['uniqueId', 'userUniqueId', 'publicId'], base.uniqueId)),
          avatarUrl: String(first(profile, ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage'], base.avatarUrl)),
          profileFound: Object.keys(profile).length > 0,
        });
      }
    }
    sessions.sort((a, b) => {
      const timeB = String(b.endedAt || b.updatedAt || b.started || '');
      const timeA = String(a.endedAt || a.updatedAt || a.started || '');
      return timeB.localeCompare(timeA);
    });
    const activeCount = sessions.filter(s => s.status === 'Active').length;
    const historyCount = sessions.length - activeCount;
    return ok({
      ok: true,
      sessions,
      activeCount,
      historyCount,
      sourceCollections: sources,
      scannedCollections: LIVE_COLLECTIONS,
      count: sessions.length,
      updatedAt: new Date().toISOString(),
      notice: activeCount
        ? `${activeCount} live/party session(s) active right now · ${historyCount} past record(s) in Room & Live History.`
        : `0 live or party rooms running right now · ${historyCount} past record(s) in Room & Live History.`,
    });
  }

  const liveActMatch = /^\/api\/admin\/live-sessions\/([^/]+)\/([^/]+)\/action$/.exec(pathname);
  if (method === 'POST' && liveActMatch) {
    const colName = decodeURIComponent(liveActMatch[1]);
    const id = decodeURIComponent(liveActMatch[2]);
    const action = String(data.action || '');
    const reason = String(data.reason || 'Admin moderation').trim().slice(0, 500);
    const duration = String(data.duration || 'Until manually unblocked');
    const ref = doc(db, colName, id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw makeError('Live session not found', 404);
    const update: Record<string, unknown> = {
      adminAction: action,
      adminActionAt: serverTimestamp(),
      adminActionBy: actorEmail(),
      adminReason: reason,
    };
    if (action === 'remove_stuck') {
      update.status = 'Ended';
      update.isLive = false;
      update.isActive = false;
      update.isEnded = true;
      update.isSuspended = false;
      update.adminRemovedFromLiveList = true;
      update.endedAt = serverTimestamp();
      update.viewerCount = 0;
    } else if (action === 'suspend') {
      update.status = 'Suspended';
      update.isLive = false;
      update.isActive = false;
      update.isSuspended = true;
      update.suspensionDuration = duration;
    } else if (action === 'allow') {
      update.status = 'Active';
      update.isLive = true;
      update.isActive = true;
      update.isEnded = false;
      update.isSuspended = false;
      update.adminRemovedFromLiveList = false;
      update.endedAt = deleteField();
      update.adminReason = deleteField();
      update.suspensionDuration = deleteField();
    } else if (action === 'end') {
      update.status = 'Ended';
      update.isLive = false;
      update.isActive = false;
      update.isEnded = true;
      update.endedAt = serverTimestamp();
      update.viewerCount = 0;
    } else if (action === 'notice') {
      update.adminNotice = String(data.message || reason).slice(0, 1000);
    }
    await setDoc(ref, update, { merge: true });
    await addDoc(collection(db, 'admin_live_actions'), {
      collection: colName,
      sessionId: id,
      action,
      reason,
      duration,
      adminEmail: actorEmail(),
      createdAt: serverTimestamp(),
    });
    return ok({ ok: true, action });
  }

  if (method === 'POST' && pathname === '/api/admin/live-global-control') {
    const kind = String(data.kind || '');
    const disabled = data.disabled === true;
    await setDoc(
      doc(db, 'app_controls', 'live_party'),
      {
        [kind === 'party' ? 'partyDisabled' : 'liveDisabled']: disabled,
        updatedAt: serverTimestamp(),
        updatedBy: actorEmail(),
      },
      { merge: true },
    );
    return ok({ ok: true, kind, disabled, updatedDocuments: 0 });
  }

  // 6. Reels / Moments
  if (method === 'GET' && pathname === '/api/admin/reels') {
    const extraCol = String(queryParams.collection || '').trim();
    const candidateCols = extraCol
      ? Array.from(new Set([extraCol, ...REEL_COLLECTIONS]))
      : REEL_COLLECTIONS;
    const sources: string[] = [];
    const blockedCollections: string[] = [];

    const readCol = async (colName: string) => {
      try {
        const snap = await getDocs(query(collection(db, colName), limit(300)));
        return {
          colName,
          docs: snap.docs.map(d => ({ id: d.id, path: d.ref.path, data: d.data() as Record<string, unknown> })),
          blocked: false,
        };
      } catch (err) {
        return { colName, docs: [] as Array<{ id: string; path: string; data: Record<string, unknown> }>, blocked: isPermissionError(err) };
      }
    };

    const [colResults, allUsers] = await Promise.all([
      Promise.all(candidateCols.map(c => readCol(c))),
      safeGetDocs('users', 600),
    ]);

    const userIndex = new Map<string, Record<string, unknown>>();
    for (const u of allUsers) {
      const keys = [u.id, u.uid, u.userId, u.uniqueId, u.userUniqueId, u.username, u.userName]
        .map(v => (v !== undefined && v !== null ? String(v).trim().toLowerCase() : ''))
        .filter(Boolean);
      for (const k of keys) {
        if (!userIndex.has(k)) userIndex.set(k, u);
      }
    }

    const rawEntries: Array<{ colName: string; id: string; data: Record<string, unknown> }> = [];
    const seenPaths = new Set<string>();

    for (const res of colResults) {
      if (res.blocked) blockedCollections.push(res.colName);
      if (res.docs.length > 0) {
        sources.push(res.colName);
        for (const item of res.docs) {
          if (seenPaths.has(item.path)) continue;
          seenPaths.add(item.path);
          rawEntries.push({ colName: res.colName, id: item.id, data: item.data });
        }
      }
    }

    // Also scan common subcollections (e.g. users/{uid}/reels or users/{uid}/moments) if nothing found yet or extraCol is set
    if (rawEntries.length === 0) {
      const groupNames = Array.from(new Set([extraCol, 'reels', 'moments', 'posts', 'videos'].filter(Boolean)));
      const groupResults = await Promise.all(
        groupNames.map(async gName => {
          try {
            const snap = await getDocs(query(collectionGroup(db, gName), limit(200)));
            return snap.docs.map(d => ({
              colName: d.ref.parent.path,
              id: d.id,
              path: d.ref.path,
              data: d.data() as Record<string, unknown>,
            }));
          } catch {
            return [];
          }
        }),
      );
      for (const groupDocs of groupResults) {
        for (const item of groupDocs) {
          if (seenPaths.has(item.path)) continue;
          seenPaths.add(item.path);
          if (!sources.includes(item.colName)) sources.push(item.colName);
          rawEntries.push({ colName: item.colName, id: item.id, data: item.data });
        }
      }
    }

    const reels = await Promise.all(
      rawEntries
        .filter(entry => entry.data.adminHidden !== true)
        .map(async entry => {
          const r = normalizeReel(entry.colName, entry.id, entry.data);
          const lookupKey = (r.uid || r.uniqueId || r.username || '').trim().toLowerCase();
          const profile = (lookupKey && userIndex.get(lookupKey)) || {};
          const resolvedMedia = !/^https?:\/\//i.test(r.mediaUrl)
            ? await resolveClientStorageUrl(entry.data, r.mediaUrl)
            : r.mediaUrl;
          return {
            ...r,
            user: String(first(profile, ['displayName', 'name', 'fullName', 'username', 'userName'], r.user)),
            username: String(first(profile, ['username', 'userName', 'handle'], r.username)),
            uniqueId: String(first(profile, ['uniqueId', 'userUniqueId', 'publicId'], r.uniqueId)),
            avatarUrl: String(first(profile, ['photoURL', 'photoUrl', 'avatar', 'avatarUrl', 'profileImage'], r.avatarUrl)),
            level: Number(first(profile, ['level', 'currentLevel'], r.level)) || r.level,
            vip: Number(first(profile, ['vip', 'vipLevel'], r.vip)) || r.vip,
            blocked: profile.isBlocked === true || profile.reelsUploadBlocked === true || r.blocked,
            mediaUrl: resolvedMedia,
            videoUrlResolved: !!resolvedMedia,
          };
        }),
    );

    reels.sort((a, b) => String(b.uploaded).localeCompare(String(a.uploaded)));
    return ok({
      ok: true,
      reels,
      sourceCollections: sources,
      blockedCollections,
      scannedCollections: candidateCols,
      updatedAt: new Date().toISOString(),
    });
  }

  const reelActMatch = /^\/api\/admin\/reels\/(.+)\/([^/]+)\/action$/.exec(pathname);
  if (method === 'POST' && reelActMatch) {
    const colPath = decodeURIComponent(reelActMatch[1]);
    const id = decodeURIComponent(reelActMatch[2]);
    const action = String(data.action || '');
    const reason = String(data.reason || 'Admin moderation').trim();
    const targetSegs = [...colPath.split('/').filter(Boolean), id];
    const targetRef = doc(db, targetSegs[0], ...targetSegs.slice(1));
    const snap = await getDoc(targetRef);
    if (!snap.exists()) throw makeError('Reel not found', 404);
    const d = snap.data() as Record<string, unknown>;
    const update: Record<string, unknown> = {
      adminAction: action,
      adminActionAt: serverTimestamp(),
      adminActionBy: actorEmail(),
      adminModerationReason: reason,
    };
    if (action === 'approve') {
      update.adminModerationStatus = 'Published';
      update.isDeleted = false;
      update.isRemoved = false;
      update.isReported = false;
    } else if (action === 'review') {
      update.adminModerationStatus = 'Under Review';
    } else if (action === 'remove') {
      update.adminModerationStatus = 'Removed';
      update.isRemoved = true;
      update.isDeleted = true;
    } else if (action === 'pin' || action === 'unpin') {
      update.isPinned = action === 'pin';
      update.pinned = action === 'pin';
    } else if (['block', 'unblock', 'suspend_uploads', 'resume_uploads'].includes(action)) {
      const uid = String(first(d, ['userId', 'uid', 'ownerUid', 'authorId', 'createdBy'], ''));
      const suspended = action === 'block' || action === 'suspend_uploads';
      if (uid) {
        await setDoc(doc(db, 'users', uid), { reelsUploadBlocked: suspended, isReelsSuspended: suspended }, { merge: true });
      }
      update.reelsUploadBlocked = suspended;
    } else if (action === 'warn') {
      const uid = String(first(d, ['userId', 'uid', 'ownerUid', 'authorId', 'createdBy'], ''));
      if (uid) {
        await addDoc(collection(db, 'user_warnings'), { userId: uid, message: reason, source: 'reels_moderation', reelId: id, createdAt: serverTimestamp(), createdBy: actorEmail(), status: 'Issued' }).catch(() => {});
      }
    }
    await setDoc(targetRef, update, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), { action: 'Reel ' + action, category: 'Reels / Moments', target: id, targetId: id, description: reason, createdAt: serverTimestamp(), createdBy: actorEmail() }).catch(() => {});
    return ok({ ok: true, action });
  }

  const reelStatsMatch = /^\/api\/admin\/reels\/(.+)\/([^/]+)\/stats$/.exec(pathname);
  if (method === 'POST' && reelStatsMatch) {
    const colPath = decodeURIComponent(reelStatsMatch[1]);
    const id = decodeURIComponent(reelStatsMatch[2]);
    const likesDelta = Number(data.likesDelta || 0);
    const viewsDelta = Number(data.viewsDelta || 0);
    const commentsDelta = Number(data.commentsDelta || 0);
    const reason = String(data.reason || 'Admin metric correction');
    const targetSegs = [...colPath.split('/').filter(Boolean), id];
    const targetRef = doc(db, targetSegs[0], ...targetSegs.slice(1));
    const snap = await getDoc(targetRef);
    if (!snap.exists()) throw makeError('Reel not found', 404);
    const d = snap.data() as Record<string, unknown>;
    const likeField = ['likes', 'likeCount', 'totalLikes'].find(k => Object.prototype.hasOwnProperty.call(d, k)) || 'likes';
    const viewField = ['views', 'viewCount', 'totalViews'].find(k => Object.prototype.hasOwnProperty.call(d, k)) || 'views';
    const commentField = ['comments', 'commentCount', 'totalComments'].find(k => Object.prototype.hasOwnProperty.call(d, k)) || 'comments';
    const patch: Record<string, unknown> = {
      adminMetricsAdjustedAt: serverTimestamp(),
      adminMetricsAdjustedBy: actorEmail(),
    };
    if (likesDelta !== 0) patch[likeField] = increment(likesDelta);
    if (viewsDelta !== 0) patch[viewField] = increment(viewsDelta);
    if (commentsDelta !== 0) patch[commentField] = increment(commentsDelta);
    await setDoc(targetRef, patch, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Reel metrics adjusted',
      category: 'Reels / Moments',
      target: id,
      targetId: id,
      description: reason,
      likesDelta,
      viewsDelta,
      commentsDelta,
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, likesDelta, viewsDelta, commentsDelta });
  }

  const reelCommentsGetMatch = /^\/api\/admin\/reels\/(.+)\/([^/]+)\/comments$/.exec(pathname);
  if (method === 'GET' && reelCommentsGetMatch) {
    const colPath = decodeURIComponent(reelCommentsGetMatch[1]);
    const id = decodeURIComponent(reelCommentsGetMatch[2]);
    const targetSegs = [...colPath.split('/').filter(Boolean), id, 'comments'];
    const subSnap = await getDocs(query(collection(db, targetSegs[0], ...targetSegs.slice(1)), limit(100))).catch(() => null);
    const comments = (subSnap?.docs || [])
      .map(d => {
        const c = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          userId: String(first(c, ['userId', 'uid', 'authorId'], '')),
          userName: String(first(c, ['displayName', 'userName', 'username', 'authorName', 'name'], 'User')),
          text: String(first(c, ['text', 'comment', 'content', 'message'], '')),
          createdAt: asIso(c.createdAt ?? c.timestamp),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return ok({ ok: true, comments, count: comments.length });
  }

  const reelCommentDelMatch = /^\/api\/admin\/reels\/(.+)\/([^/]+)\/comments\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && reelCommentDelMatch) {
    const colPath = decodeURIComponent(reelCommentDelMatch[1]);
    const id = decodeURIComponent(reelCommentDelMatch[2]);
    const commentId = decodeURIComponent(reelCommentDelMatch[3]);
    const reelSegs = [...colPath.split('/').filter(Boolean), id];
    const commentRef = doc(db, reelSegs[0], ...reelSegs.slice(1), 'comments', commentId);
    await deleteDoc(commentRef);
    const reelRef = doc(db, reelSegs[0], ...reelSegs.slice(1));
    await setDoc(reelRef, { commentCount: increment(-1), comments: increment(-1) }, { merge: true }).catch(() => {});
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Delete Reel Comment',
      category: 'Reels / Moments',
      target: `${id}/${commentId}`,
      targetId: commentId,
      description: `Removed comment ${commentId} on reel ${id}`,
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, deleted: true });
  }

  // 7. Agencies
  if (method === 'GET' && pathname === '/api/admin/agencies') {
    const [agencyRows, req1, req2, req3, leave1, leave2] = await Promise.all([
      safeGetDocs('agencies', 300),
      safeGetDocs('agency_requests', 200),
      safeGetDocs('agency_applications', 200),
      safeGetDocs('agencyApplications', 200),
      safeGetDocs('host_leave_requests', 200),
      safeGetDocs('hostLeaveRequests', 200),
    ]);
    const agencies = agencyRows.map(a => {
      const coinBalance = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? a.coinStock ?? a.stock ?? 0) || 0));
      return {
        ...a,
        coinBalance,
        agencyBalance: coinBalance,
        coins: coinBalance,
        coinStock: coinBalance,
        stock: coinBalance,
        isVerified: a.isVerified === true || a.verified === true,
        officialCoinSeller: a.type === 'Coin Seller Agency',
      };
    });
    const allRequests: Array<Record<string, any>> = [
      ...req1.map(r => ({ ...r, requestCollection: 'agency_requests' })),
      ...req2.map(r => ({ ...r, requestCollection: 'agency_applications' })),
      ...req3.map(r => ({ ...r, requestCollection: 'agencyApplications' })),
    ];
    const requests = allRequests.filter(r => !['Approved', 'Rejected'].includes(String(r.status || 'Pending')));
    const leaveRequests: Array<Record<string, any>> = [
      ...leave1.map(r => ({ ...r, requestCollection: 'host_leave_requests', createdAt: asIso(r.createdAt ?? r.timestamp) })),
      ...leave2.map(r => ({ ...r, requestCollection: 'hostLeaveRequests', createdAt: asIso(r.createdAt ?? r.timestamp) })),
    ].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return ok({ ok: true, agencies, requests, leaveRequests });
  }

  if (method === 'POST' && pathname === '/api/admin/agencies') {
    const name = String(data.name || '').trim();
    const ownerUid = String(data.ownerUid || '').trim();
    const type = String(data.type || 'Coin Seller Agency');
    if (!name || !ownerUid) throw makeError('Agency name and owner UID are required', 400);
    const owner = await findUserDoc(ownerUid);
    if (!owner) throw makeError('No Alpha Mate user matched this owner UID/email/username.', 404);
    const newRef = doc(collection(db, 'agencies'));
    const record = {
      name,
      code: String(data.code || newRef.id.slice(-8).toUpperCase()),
      type,
      isVerified: data.isVerified === true,
      verified: data.isVerified === true,
      officialCoinSeller: type === 'Coin Seller Agency',
      ownerUid: owner.id,
      ownerAuthUid: String(first(owner.data, ['uid', 'userId'], '')),
      ownerUniqueId: String(first(owner.data, ['uniqueId'], '')),
      ownerName: String(first(owner.data, ['displayName', 'name', 'username'], '')),
      ownerUsername: String(first(owner.data, ['username', 'userName'], '')),
      whatsapp: String(data.whatsapp || ''),
      discount: Math.max(0, Math.min(100, Number(data.discount) || 0)),
      status: 'Active',
      coinBalance: 0,
      agencyBalance: 0,
      totalCoinsIssued: 0,
      totalCoinsSpent: 0,
      hostCount: 0,
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(newRef, record);
    await addDoc(collection(db, 'admin_audit_logs'), { action: 'Create Agency', category: 'Agency Management', target: name, targetId: newRef.id, description: `Created ${type}`, createdAt: serverTimestamp(), createdBy: actorEmail() });
    return ok({ ok: true, agency: { id: newRef.id, ...record } });
  }

  const agencyHostsMatch = /^\/api\/admin\/agencies\/([^/]+)\/hosts$/.exec(pathname);
  if (method === 'GET' && agencyHostsMatch) {
    const agencyId = decodeURIComponent(agencyHostsMatch[1]);
    const agSnap = await getDoc(doc(db, 'agencies', agencyId));
    if (!agSnap.exists()) throw makeError('Agency not found', 404);
    const agency = agSnap.data() as Record<string, unknown>;
    const users = await safeGetDocs('users', 1000);
    const hosts = users
      .filter(u => String(first(u, ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId'], '')) === agencyId)
      .map(u => ({
        id: u.id,
        name: String(first(u, ['displayName', 'name', 'fullName', 'username'], u.id)),
        username: String(first(u, ['username', 'userName'], '')),
        uniqueId: String(first(u, ['uniqueId', 'uid', 'userId'], '')),
        status: String(first(u, ['status', 'hostStatus'], 'Active')),
        earnings: Number(first(u, ['totalEarnings', 'earnings', 'hostEarnings', 'totalIncome', 'earnedCoins'], 0)) || 0,
        coinsSold: Number(first(u, ['totalCoinsSold', 'coinsSold', 'soldCoins'], 0)) || 0,
        hours: Number(first(u, ['totalLiveHours', 'liveHours', 'hoursWorked', 'totalHours'], 0)) || 0,
        minutes: Number(first(u, ['totalLiveMinutes', 'liveMinutes'], 0)) || 0,
      }));
    return ok({
      ok: true,
      hosts,
      totalHosts: hosts.length,
      totalEarnings: hosts.reduce((n, h) => n + h.earnings, 0),
      totalHours: hosts.reduce((n, h) => n + h.hours + h.minutes / 60, 0),
      totalCoinsSold: hosts.reduce((n, h) => n + h.coinsSold, 0),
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
  }

  const agencyAssignMatch = /^\/api\/admin\/agencies\/([^/]+)\/hosts\/assign$/.exec(pathname);
  if (method === 'POST' && agencyAssignMatch) {
    const agencyId = decodeURIComponent(agencyAssignMatch[1]);
    const identifier = String(data.userId || data.uid || data.identifier || '').trim();
    if (!identifier) throw makeError('Host UID, Unique ID, email, or username is required', 400);
    const agRef = doc(db, 'agencies', agencyId);
    const agSnap = await getDoc(agRef);
    if (!agSnap.exists()) throw makeError('Agency not found', 404);
    const agData = agSnap.data() as Record<string, unknown>;
    const userDoc = await findUserDoc(identifier);
    if (!userDoc) throw makeError('No Alpha Mate user matched this UID/Unique ID/email/username.', 404);
    await setDoc(
      userDoc.ref,
      {
        agencyId,
        hostAgencyId: agencyId,
        agencyName: String(agData.name || ''),
        isHost: true,
        hostStatus: 'Active',
        agencyAssignedAt: serverTimestamp(),
        agencyAssignedBy: actorEmail(),
      },
      { merge: true },
    );
    await setDoc(agRef, { hostCount: increment(1), updatedAt: serverTimestamp() }, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Assign Host to Agency',
      category: 'Agency Management',
      target: String(first(userDoc.data, ['displayName', 'username'], userDoc.id)),
      targetId: userDoc.id,
      description: `Assigned host ${userDoc.id} to agency ${String(agData.name || agencyId)}`,
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, hostId: userDoc.id, agencyId, message: 'Host assigned to agency.' });
  }

  const agencyReleaseMatch = /^\/api\/admin\/agencies\/([^/]+)\/hosts\/([^/]+)\/release$/.exec(pathname);
  if (method === 'POST' && agencyReleaseMatch) {
    const agencyId = decodeURIComponent(agencyReleaseMatch[1]);
    const hostId = decodeURIComponent(agencyReleaseMatch[2]);
    const ref = doc(db, 'users', hostId);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw makeError('Host not found', 404);
    const d = snap.data() as Record<string, unknown>;
    const patch: Record<string, unknown> = {
      previousAgencyId: agencyId,
      agencyReleasedAt: serverTimestamp(),
      agencyReleasedBy: actorEmail(),
    };
    for (const k of ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId']) {
      if (Object.prototype.hasOwnProperty.call(d, k)) patch[k] = deleteField();
    }
    await setDoc(ref, patch, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Release Host from Agency',
      category: 'Agency Management',
      target: hostId,
      targetId: hostId,
      description: `Released host ${hostId} from agency ${agencyId}`,
      adminUid: actorUid(),
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, message: 'Host released successfully.' });
  }

  const agencyCoinsMatch = /^\/api\/admin\/agencies\/([^/]+)\/coins$/.exec(pathname);
  if (method === 'POST' && agencyCoinsMatch) {
    const agencyId = decodeURIComponent(agencyCoinsMatch[1]);
    const action = String(data.action || 'add');
    const amount = Number(data.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw makeError('Positive whole amount required', 400);
    const reason = String(data.reason || 'Admin agency wallet action');
    const rupeeValue = Number(data.rupeeValue || 0);
    const discountPercent = Number(data.discountPercent || 0);
    const paymentReceived = Number(data.paymentReceived || 0);
    const agencyRef = doc(db, 'agencies', agencyId);
    const bankRef = doc(db, 'admin_finance', 'coin_bank');
    const { ref: txRef, isIdempotent, requestId } = makeIdempotentTxRef(data.requestId);
    let balance = 0;
    let held = 0;
    let agencyName = agencyId;
    let duplicate = false;
    await runTransaction(db, async t => {
      if (isIdempotent) {
        const prevTx = await t.get(txRef);
        if (prevTx.exists()) {
          const prev = prevTx.data() as Record<string, unknown>;
          balance = Number(prev.balanceAfter || 0);
          duplicate = true;
          return;
        }
      }
      const aSnap = await t.get(agencyRef);
      if (!aSnap.exists()) throw makeError('Agency not found', 404);
      const a = aSnap.data() as Record<string, unknown>;
      agencyName = String(a.name || agencyId);
      const avail = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? a.coinStock ?? a.stock ?? 0) || 0));
      const heldCoins = Number(a.heldCoins || 0);
      if (action === 'add') {
        const bSnap = await t.get(bankRef);
        const bank = (bSnap.data() || {}) as Record<string, unknown>;
        const bankAvail = Number(bank.available || 0);
        if (bankAvail < amount) throw makeError('Insufficient Coin Bank balance. Load coins in Coins & Wallet first.', 400);
        balance = avail + amount;
        held = heldCoins;
        t.set(bankRef, { available: bankAvail - amount, totalAllocated: Number(bank.totalAllocated || 0) + amount, updatedAt: serverTimestamp(), updatedBy: actorEmail() }, { merge: true });
        t.set(agencyRef, { coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance, totalCoinsIssued: Number(a.totalCoinsIssued || 0) + amount, updatedAt: serverTimestamp() }, { merge: true });
      } else if (action === 'hold') {
        if (amount > avail) throw makeError('Insufficient agency available coins', 400);
        balance = avail - amount;
        held = heldCoins + amount;
        t.set(agencyRef, { coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance, heldCoins: held, updatedAt: serverTimestamp() }, { merge: true });
      } else if (action === 'release') {
        if (amount > heldCoins) throw makeError('Insufficient agency held coins', 400);
        balance = avail + amount;
        held = heldCoins - amount;
        t.set(agencyRef, { coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance, heldCoins: held, updatedAt: serverTimestamp() }, { merge: true });
      } else {
        if (amount > avail) throw makeError('Insufficient agency available coins', 400);
        balance = avail - amount;
        held = heldCoins;
        t.set(agencyRef, { coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance, totalCoinsDeducted: Number(a.totalCoinsDeducted || 0) + amount, updatedAt: serverTimestamp() }, { merge: true });
      }
      t.set(txRef, {
        type: action === 'add' ? 'Admin Agency Coin Issue' : `Agency Coins ${action}`,
        agencyId,
        agencyName,
        amount,
        rupeeValue: action === 'add' ? rupeeValue : null,
        discountPercent: action === 'add' ? discountPercent : null,
        paymentReceived: action === 'add' ? paymentReceived : null,
        balanceBefore: avail,
        balanceAfter: balance,
        reason,
        requestId: requestId || null,
        adminUid: actorUid(),
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
        status: 'Completed',
      });
    });
    if (!duplicate) {
      await addDoc(collection(db, 'admin_audit_logs'), {
        action: `Agency Coins (${action})`,
        category: 'Agency Management',
        target: agencyName,
        targetId: agencyId,
        description: `${action.toUpperCase()} ${amount.toLocaleString('en-US')} coins · ${reason}`,
        adminUid: actorUid(),
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {});
    }
    return ok({ ok: true, action, balance, heldCoins: held, transactionId: txRef.id, duplicate });
  }

  const agencyReqMatch = /^\/api\/admin\/agencies\/requests\/([^/]+)\/resolve$/.exec(pathname);
  if (method === 'POST' && agencyReqMatch) {
    const reqId = decodeURIComponent(agencyReqMatch[1]);
    const approve = data.approve === true;
    const reqCol = String(data.requestCollection || 'agency_requests');
    const reqRef = doc(db, reqCol, reqId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) throw makeError('Agency request not found', 404);
    const r = reqSnap.data() as Record<string, unknown>;
    let agencyId = '';
    if (approve) {
      const ownerUid = String(r.ownerUid || r.userId || r.uid || '');
      const agRef = doc(collection(db, 'agencies'));
      agencyId = agRef.id;
      await setDoc(agRef, {
        name: String(r.name || r.agencyName || 'New Agency'),
        code: agRef.id.slice(-8).toUpperCase(),
        type: String(r.type || 'Coin Seller Agency'),
        ownerUid,
        status: 'Active',
        discount: 0,
        coinBalance: 0,
        agencyBalance: 0,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      });
    }
    await setDoc(reqRef, { status: approve ? 'Approved' : 'Rejected', reviewedAt: serverTimestamp(), reviewedBy: actorEmail(), agencyId: agencyId || null }, { merge: true });
    return ok({ ok: true, status: approve ? 'Approved' : 'Rejected', agencyId });
  }

  const leaveReqMatch = /^\/api\/admin\/agencies\/leave-requests\/([^/]+)\/resolve$/.exec(pathname);
  if (method === 'POST' && leaveReqMatch) {
    const reqId = decodeURIComponent(leaveReqMatch[1]);
    const approve = data.approve === true;
    const reqCol = String(data.requestCollection || 'host_leave_requests');
    const reqRef = doc(db, reqCol, reqId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) throw makeError('Host leave request not found', 404);
    const r = reqSnap.data() as Record<string, unknown>;
    if (approve) {
      const hostUid = String(first(r, ['hostId', 'hostUid', 'userId', 'uid'], ''));
      if (hostUid) {
        const userDoc = await findUserDoc(hostUid);
        if (userDoc) {
          const patch: Record<string, unknown> = {
            agencyReleasedAt: serverTimestamp(),
            agencyReleasedBy: actorEmail(),
          };
          for (const k of ['agencyId', 'agencyUid', 'agency_id', 'hostAgencyId']) {
            if (Object.prototype.hasOwnProperty.call(userDoc.data, k)) patch[k] = deleteField();
          }
          await setDoc(userDoc.ref, patch, { merge: true });
        }
      }
    }
    await setDoc(reqRef, { status: approve ? 'Approved' : 'Rejected', reviewedAt: serverTimestamp(), reviewedBy: actorEmail() }, { merge: true });
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: approve ? 'Approve Host Leave Request' : 'Reject Host Leave Request',
      category: 'Agency Management',
      target: String(first(r, ['hostName', 'username', 'hostUid', 'userId'], reqId)),
      targetId: reqId,
      description: `Host leave request ${approve ? 'approved' : 'rejected'} in Firestore.`,
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, status: approve ? 'Approved' : 'Rejected' });
  }

  const agencyPutMatch = /^\/api\/admin\/agencies\/([^/]+)$/.exec(pathname);
  if (method === 'PUT' && agencyPutMatch) {
    const agencyId = decodeURIComponent(agencyPutMatch[1]);
    const ref = doc(db, 'agencies', agencyId);
    const patch: Record<string, unknown> = { ...data, updatedAt: serverTimestamp(), updatedBy: actorEmail() };
    if (data.isVerified !== undefined) patch.verified = data.isVerified;
    await setDoc(ref, patch, { merge: true });
    const saved = await getDoc(ref);
    return ok({ ok: true, agency: { id: agencyId, ...(saved.data() || {}) } });
  }

  // 8. Gifts & Advanced Gifts
  const normalizeGiftAnimationMode = (raw: unknown): string => {
    const val = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (val === 'transparent') return 'Transparent';
    if (val === 'semi_transparent') return 'Semi-Transparent';
    return 'Overlay';
  };

  const toAppAnimationMode = (raw: unknown): string => {
    const val = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (val === 'transparent') return 'transparent';
    if (val === 'semi_transparent') return 'semi_transparent';
    return 'overlay';
  };

  const normalizeGiftRecord = (
    d: Record<string, unknown>,
    sourceCollection: 'gifts' | 'advancedGifts' = 'gifts',
  ) => {
    const id = String(d.id || '');
    const coins = Math.max(0, Math.floor(Number(d.coins ?? d.coinCost ?? d.costInCoins ?? d.price ?? 0) || 0));
    const reward = Math.max(0, Math.floor(Number(d.reward ?? d.rewardPoints ?? 0) || 0));
    const level = Math.max(0, Math.floor(Number(d.level ?? d.minLevel ?? 0) || 0));
    const order = Math.max(1, Math.floor(Number(d.order ?? d.sortOrder ?? d.priority ?? 1) || 1));
    const rawStatus = String(d.status ?? d.publishStatus ?? '').trim().toLowerCase();
    const isActive =
      rawStatus === 'inactive' || rawStatus === 'disabled' || rawStatus === 'draft'
        ? false
        : d.active === false || d.isActive === false
          ? false
          : true;
    const iconUrl = String(d.iconUrl || d.imageUrl || d.thumbnailUrl || d.previewImageUrl || '').trim();
    const animationUrl = String(
      d.animationUrl ||
        d.optimizedFileUrl ||
        d.svgaUrl ||
        d.videoUrl ||
        d.originalFileUrl ||
        (sourceCollection === 'advancedGifts' ? d.assetUrl : '') ||
        '',
    ).trim();
    const assetUrl = String(d.assetUrl || animationUrl || iconUrl || '').trim();
    const rawFmt = String(d.format || d.animationFormat || '').trim().toUpperCase();
    const inferredFmt = animationUrl.toLowerCase().includes('.webm')
      ? 'WEBM'
      : animationUrl.toLowerCase().includes('.mp4')
        ? 'MP4'
        : animationUrl.toLowerCase().includes('.svga')
          ? 'SVGA'
          : animationUrl.toLowerCase().includes('.gif')
            ? 'GIF'
            : iconUrl
              ? 'PNG'
              : 'SVGA';
    const format = ['PNG', 'GIF', 'SVGA', 'MP4', 'WEBM'].includes(rawFmt) ? rawFmt : inferredFmt;
    const rawDur = Number(d.duration);
    const duration =
      Number.isFinite(rawDur) && rawDur >= 1 && rawDur <= 120
        ? Math.round(rawDur)
        : Math.max(1, Math.min(60, Math.round(Number(d.durationMs || 3000) / 1000) || 3));
    const special = String(
      d.special || (d.isEvent ? 'Event' : d.isSpecial || d.isTestGift ? 'Special' : 'Normal'),
    );

    return {
      id,
      sourceCollection,
      name: String(d.name || d.title || 'Unnamed Gift'),
      category: String(d.category || 'Popular'),
      coins,
      reward,
      level,
      special,
      status: isActive ? 'Active' : 'Inactive',
      order,
      show: d.show !== false && d.visible !== false,
      format,
      duration,
      description: String(d.description || ''),
      icon: String(d.icon || d.emoji || '🎁'),
      iconUrl,
      thumbnailUrl: iconUrl,
      imageUrl: iconUrl,
      iconPath: String(d.iconPath || ''),
      animationUrl,
      assetUrl,
      animationPath: String(d.animationPath || ''),
      assetPath: String(d.assetPath || d.animationPath || d.iconPath || ''),
      assetName: String(d.assetName || ''),
      animationMode: normalizeGiftAnimationMode(d.animationMode || d.displayMode),
      animationType: String(d.animationType || d.animation || 'sparkle'),
      loop: d.loop === true,
      opacity: Math.max(10, Math.min(100, Math.round(Number(d.opacity ?? 100) || 100))),
      enableSound: d.enableSound !== false && d.soundEnabled !== false,
      soundVolume: Math.max(0, Math.min(100, Math.round(Number(d.soundVolume ?? d.volume ?? d.audioVolume ?? 85)))),
      blendMode: String(d.blendMode || (String(d.displayMode || d.animationMode || '').toLowerCase().includes('transparent') ? 'screen' : 'normal')),
      position: String(d.position || 'fullscreen'),
      scale: Math.max(0.5, Math.min(1.5, Number(d.scale ?? 1) || 1)),
    };
  };

  const buildGiftWritePayload = (
    input: Record<string, unknown>,
    existing: Record<string, unknown> | null,
    isCreate: boolean,
    colName: 'gifts' | 'advancedGifts',
    giftId: string,
  ): Record<string, unknown> => {
    const base = existing || {};
    const name = String(input.name ?? base.name ?? base.title ?? '').trim();
    const category = String(input.category ?? base.category ?? 'Popular').trim() || 'Popular';
    const coins = Math.max(
      0,
      Math.floor(Number(input.coins ?? input.coinCost ?? input.costInCoins ?? input.price ?? base.coins ?? base.coinCost ?? 0) || 0),
    );
    const reward = Math.max(0, Math.floor(Number(input.reward ?? input.rewardPoints ?? base.reward ?? base.rewardPoints ?? 0) || 0));
    const level = Math.max(0, Math.floor(Number(input.level ?? input.minLevel ?? base.level ?? base.minLevel ?? 0) || 0));
    const order = Math.max(1, Math.floor(Number(input.order ?? input.sortOrder ?? input.priority ?? base.order ?? base.sortOrder ?? base.priority ?? 1) || 1));
    const special = String(input.special ?? base.special ?? (base.isEvent ? 'Event' : base.isSpecial ? 'Special' : 'Normal'));

    const rawStatus = input.status !== undefined ? String(input.status) : String(base.status || (base.isActive === false || base.active === false ? 'Inactive' : 'Active'));
    const isActive = !['inactive', 'disabled', 'draft'].includes(rawStatus.trim().toLowerCase());
    const show = input.show !== undefined
      ? input.show !== false
      : input.visible !== undefined
        ? input.visible !== false
        : base.show !== false && base.visible !== false;

    const cleanUrl = (v: unknown) => {
      const s = String(v ?? '').trim();
      return s.startsWith('blob:') ? '' : s;
    };

    const existingIconUrl = cleanUrl(base.iconUrl || base.imageUrl || base.thumbnailUrl || base.previewImageUrl);
    const incomingIconUrl = input.iconUrl !== undefined
      ? cleanUrl(input.iconUrl)
      : input.imageUrl !== undefined
        ? cleanUrl(input.imageUrl)
        : input.thumbnailUrl !== undefined
          ? cleanUrl(input.thumbnailUrl)
          : undefined;
    const iconUrl = incomingIconUrl !== undefined ? incomingIconUrl : existingIconUrl;

    const existingAnimUrl = cleanUrl(base.animationUrl || base.optimizedFileUrl || base.svgaUrl || base.videoUrl || base.originalFileUrl);
    const incomingAnimUrl = input.animationUrl !== undefined
      ? cleanUrl(input.animationUrl)
      : input.svgaUrl !== undefined
        ? cleanUrl(input.svgaUrl)
        : undefined;
    const animationUrl = incomingAnimUrl !== undefined ? incomingAnimUrl : existingAnimUrl;

    const rawAssetUrl = input.assetUrl !== undefined ? cleanUrl(input.assetUrl) : '';
    const assetUrl = animationUrl || rawAssetUrl || iconUrl || cleanUrl(base.assetUrl);

    const formatLower = String(input.format ?? base.format ?? base.animationFormat ?? (animationUrl ? 'webm' : 'png'))
      .trim()
      .toLowerCase();
    const duration = Math.max(
      1,
      Math.min(60, Math.round(Number(input.duration ?? base.duration ?? Math.round(Number(base.durationMs || 3000) / 1000)) || 3)),
    );
    const durationMs = Math.max(1500, duration * 1000);
    const animMode = toAppAnimationMode(input.animationMode ?? input.displayMode ?? base.animationMode ?? base.displayMode ?? 'overlay');
    const animationType = String(input.animationType ?? input.animation ?? base.animationType ?? base.animation ?? 'sparkle');
    const iconEmoji = String(input.icon ?? input.emoji ?? base.icon ?? base.emoji ?? '🎁') || '🎁';
    const isAnimated = Boolean(animationUrl) || ['mp4', 'webm', 'svga', 'gif'].includes(formatLower);
    const opacity = Math.max(10, Math.min(100, Math.round(Number(input.opacity ?? base.opacity ?? 100) || 100)));
    const enableSound = input.enableSound !== undefined
      ? input.enableSound !== false
      : base.enableSound !== false;
    const soundVolume = Math.max(0, Math.min(100, Math.round(Number(input.soundVolume ?? input.volume ?? base.soundVolume ?? base.volume ?? 85))));
    const blendMode = String(input.blendMode ?? base.blendMode ?? (animMode === 'transparent' ? 'screen' : 'normal'));
    const position = String(input.position ?? base.position ?? 'fullscreen');
    const scale = Math.max(0.5, Math.min(1.5, Number(input.scale ?? base.scale ?? 1) || 1));

    const payload: Record<string, unknown> = {
      giftId,
      name,
      title: name,
      category,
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
      status: colName === 'advancedGifts' ? (isActive ? 'published' : 'disabled') : (isActive ? 'Active' : 'Inactive'),
      isActive,
      active: isActive,
      show,
      visible: show,
      order,
      sortOrder: order,
      priority: order,
      format: formatLower,
      animationFormat: formatLower,
      giftKind: isAnimated ? 'animated' : 'static',
      animationType,
      animation: animationType,
      duration,
      durationMs,
      description: String(input.description ?? base.description ?? ''),
      icon: iconEmoji,
      emoji: iconEmoji,
      iconUrl,
      thumbnailUrl: iconUrl,
      imageUrl: iconUrl,
      iconPath: String(input.iconPath ?? base.iconPath ?? ''),
      animationUrl,
      assetUrl,
      originalFileUrl: animationUrl || String(base.originalFileUrl || ''),
      optimizedFileUrl: animationUrl || String(base.optimizedFileUrl || ''),
      svgaUrl: formatLower === 'svga' || animationUrl.toLowerCase().includes('.svga') ? animationUrl : String(base.svgaUrl || ''),
      animationPath: String(input.animationPath ?? base.animationPath ?? ''),
      assetPath: String(input.assetPath ?? input.animationPath ?? input.iconPath ?? base.assetPath ?? ''),
      assetName: String(input.assetName ?? base.assetName ?? ''),
      animationMode: animMode,
      displayMode: animMode,
      blendMode,
      loop: input.loop !== undefined ? input.loop === true : base.loop === true,
      opacity,
      position,
      scale,
      playbackSpeed: Number(input.playbackSpeed ?? base.playbackSpeed ?? 1),
      enableSound,
      soundEnabled: enableSound,
      soundVolume,
      volume: soundVolume,
      audioVolume: soundVolume,
      enableParticles: base.enableParticles !== false,
      edgeFeather: base.edgeFeather !== false,
      updatedAt: serverTimestamp(),
      updatedBy: actorEmail(),
    };

    if (isCreate) {
      payload.createdAt = serverTimestamp();
      payload.createdBy = actorEmail();
    }

    return payload;
  };

  const withTimeout = async <R>(promise: Promise<R>, ms: number, message: string): Promise<R> => {
    let timer = 0;
    const timeout = new Promise<never>((_, reject) => {
      timer = window.setTimeout(() => reject(makeError(message, 504)), ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      window.clearTimeout(timer);
    }
  };

  const runGiftWriteWithAuthRetry = async <R>(op: () => Promise<R>, pathLabel: string): Promise<R> => {
    try {
      return await withTimeout(op(), 20000, `Firestore save timed out for ${pathLabel}. Please try again.`);
    } catch (err) {
      if (isPermissionError(err) && auth.currentUser) {
        try {
          await auth.currentUser.getIdToken(true);
          return await withTimeout(op(), 20000, `Firestore save timed out for ${pathLabel}. Please try again.`);
        } catch (retryErr) {
          throw makeError(formatFirestoreError(retryErr, pathLabel), 403);
        }
      }
      throw err;
    }
  };

  const compressBase64ImageToDataUrl = (base64: string, contentType: string): Promise<string> =>
    new Promise((resolve, reject) => {
      if (typeof window === 'undefined' || typeof document === 'undefined') {
        reject(new Error('Image compression unavailable in this environment.'));
        return;
      }
      const img = new window.Image();
      img.onload = () => {
        try {
          const maxDim = 192;
          const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round((img.width || maxDim) * ratio));
          const h = Math.max(1, Math.round((img.height || maxDim) * ratio));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas context unavailable.'));
            return;
          }
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          let out = canvas.toDataURL('image/webp', 0.85);
          if (!out.startsWith('data:image/webp') || out.length > 140_000) {
            out = canvas.toDataURL('image/png');
          }
          if (out.length > 180_000) {
            const smallCanvas = document.createElement('canvas');
            smallCanvas.width = Math.max(1, Math.round(w * 0.7));
            smallCanvas.height = Math.max(1, Math.round(h * 0.7));
            const sctx = smallCanvas.getContext('2d');
            if (sctx) {
              sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
              out = smallCanvas.toDataURL('image/webp', 0.78);
            }
          }
          resolve(out);
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = () => reject(new Error('Could not decode image for icon optimization.'));
      img.src = `data:${contentType};base64,${base64}`;
    });

  if (method === 'GET' && pathname === '/api/admin/gifts') {
    const [giftRows, advRows, metaSnap, storeMetaSnap] = await Promise.all([
      safeGetDocs('gifts', 500),
      safeGetDocs('advancedGifts', 300),
      getDoc(doc(db, 'gift_catalog_meta', 'categories')).catch(() => null),
      getDoc(doc(db, 'gift_catalog_meta', 'store_categories')).catch(() => null),
    ]);
    const seen = new Set<string>();
    const gifts: ReturnType<typeof normalizeGiftRecord>[] = [];
    for (const row of giftRows) {
      seen.add(row.id);
      gifts.push(normalizeGiftRecord(row, 'gifts'));
    }
    for (const row of advRows) {
      if (!seen.has(row.id)) {
        gifts.push(normalizeGiftRecord(row, 'advancedGifts'));
      }
    }
    gifts.sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
    const catA = Array.isArray(metaSnap?.data()?.categories) ? (metaSnap!.data()!.categories as unknown[]).map(String) : [];
    const catB = Array.isArray(storeMetaSnap?.data()?.Gifts) ? (storeMetaSnap!.data()!.Gifts as unknown[]).map(String) : [];
    const categories = Array.from(new Set([...catA, ...catB].filter(Boolean)));
    return ok({ ok: true, gifts, categories, count: gifts.length });
  }

  if (method === 'GET' && pathname === '/api/admin/advanced-gifts') {
    const rows = await safeGetDocs('advancedGifts', 500);
    const gifts = rows
      .map(x => normalizeGiftRecord(x, 'advancedGifts'))
      .sort((a, b) => a.order - b.order);
    return ok({ ok: true, gifts, count: gifts.length });
  }

  if (method === 'POST' && pathname === '/api/admin/gifts/media') {
    const fileObj = data.file instanceof Blob ? data.file : null;
    const base64Input = String(data.base64 || '');
    const kind = String(data.kind || 'icon');
    const filename = String(data.filename || 'media.bin').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120);
    const contentType = String(data.contentType || (fileObj && fileObj.type) || 'application/octet-stream');
    const giftId = String(data.giftId || 'new-gift').replace(/[^a-zA-Z0-9_-]/g, '_');
    const onProgress = typeof data.__onProgress === 'function' ? (data.__onProgress as (pct: number) => void) : undefined;

    if (!fileObj && !base64Input) throw makeError('Media file data is required.', 400);
    onProgress?.(10);

    let bytes: Uint8Array;
    if (fileObj) {
      const ab = await fileObj.arrayBuffer();
      bytes = new Uint8Array(ab);
    } else {
      bytes = Uint8Array.from(atob(base64Input), c => c.charCodeAt(0));
    }

    if (bytes.byteLength > 16 * 1024 * 1024) {
      throw makeError('Media file must be 16 MB or smaller.', 413);
    }

    const bytesToBase64 = (chunk: Uint8Array): string => {
      let binary = '';
      const step = 0x8000;
      for (let i = 0; i < chunk.length; i += step) {
        binary += String.fromCharCode(...chunk.subarray(i, i + step));
      }
      return btoa(binary);
    };

    const path = `gift-gallery/${giftId}/${kind}-${Date.now()}-${filename}`;

    const uploadToStorage = () =>
      new Promise<string>((resolve, reject) => {
        const ref = storageRef(storage, path);
        const task = uploadBytesResumable(ref, bytes, { contentType });
        let settled = false;

        const failTimer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          try { task.cancel(); } catch { /* ignore */ }
          reject(Object.assign(new Error('storage/timeout: Firebase Storage did not respond in time.'), { code: 'storage/timeout' }));
        }, 8000);

        task.on(
          'state_changed',
          snap => {
            if (snap.totalBytes > 0) {
              const pct = Math.min(92, Math.max(12, Math.round((snap.bytesTransferred / snap.totalBytes) * 85)));
              onProgress?.(pct);
            }
          },
          err => {
            if (settled) return;
            settled = true;
            window.clearTimeout(failTimer);
            reject(err);
          },
          async () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(failTimer);
            try {
              const downloadUrl = await getDownloadURL(task.snapshot.ref);
              onProgress?.(100);
              resolve(downloadUrl);
            } catch (urlErr) {
              reject(urlErr);
            }
          },
        );
      });

    const storageUnavailableFlag = (globalThis as { __alphaMateStorageBucketMissing?: boolean });
    if (!storageUnavailableFlag.__alphaMateStorageBucketMissing) {
      try {
        const urlStr = await uploadToStorage();
        return ok({ ok: true, media: { path, url: urlStr, contentType, kind, storage: 'firebase' } });
      } catch (storageErr) {
        const code = String((storageErr as { code?: unknown })?.code || '').toLowerCase();
        const msg = String(storageErr instanceof Error ? storageErr.message : storageErr || '').toLowerCase();
        if (
          code.includes('bucket-not-found') ||
          code.includes('object-not-found') ||
          code.includes('unknown') ||
          code.includes('unauthorized') ||
          code.includes('timeout') ||
          code.includes('retry-limit') ||
          msg.includes('404') ||
          msg.includes('not found') ||
          msg.includes('timeout') ||
          msg.includes('permission')
        ) {
          storageUnavailableFlag.__alphaMateStorageBucketMissing = true;
        }
      }
    }

    // Primary fallback when Firebase Storage bucket is not provisioned:
    // Persist chunked binary asset directly to Firestore `gift_media_assets` and serve via public HTTPS media CDN route.
    try {
      const mediaId = `gm_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      const chunkSize = 480 * 1024;
      const chunkCount = Math.max(1, Math.ceil(bytes.byteLength / chunkSize));
      const metaRef = doc(db, 'gift_media_assets', mediaId);

      await runGiftWriteWithAuthRetry(
        () =>
          setDoc(metaRef, {
            mediaId,
            giftId,
            kind,
            filename,
            contentType,
            byteLength: bytes.byteLength,
            chunkCount,
            createdAt: serverTimestamp(),
            createdBy: actorEmail(),
          }),
        `gift_media_assets/${mediaId}`,
      );
      onProgress?.(20);

      for (let i = 0; i < chunkCount; i++) {
        const slice = bytes.subarray(i * chunkSize, (i + 1) * chunkSize);
        const sliceB64 = bytesToBase64(slice);
        const chunkRef = doc(db, 'gift_media_assets', mediaId, 'chunks', String(i));
        await runGiftWriteWithAuthRetry(
          () => setDoc(chunkRef, { index: i, data: sliceB64 }),
          `gift_media_assets/${mediaId}/chunks/${i}`,
        );
        const pct = Math.min(98, Math.round(20 + ((i + 1) / chunkCount) * 76));
        onProgress?.(pct);
      }

      const rawEnvBase = String(import.meta.env.VITE_RAILWAY_API_URL || '').trim().replace(/\/$/, '');
      const validEnvBase = /^https?:\/\/[^/\s]+/i.test(rawEnvBase) ? rawEnvBase : '';
      const hostOrigin =
        typeof window !== 'undefined' && /(?:^|\.)alphamate\.app$|\.up\.railway\.app$/i.test(window.location.hostname)
          ? window.location.origin
          : '';
      const publicBase = hostOrigin || validEnvBase || 'https://admin2.alphamate.app';
      const url = `${publicBase}/api/public/gift-media/${encodeURIComponent(mediaId)}/${encodeURIComponent(filename)}`;
      onProgress?.(100);
      return ok({
        ok: true,
        media: {
          path: `gift_media_assets/${mediaId}`,
          mediaId,
          url,
          contentType,
          kind,
          storage: 'firestore-cdn',
        },
      });
    } catch (chunkErr) {
      if (kind === 'icon' || contentType.startsWith('image/')) {
        try {
          onProgress?.(75);
          const rawB64 = base64Input || bytesToBase64(bytes);
          const dataUrl = await compressBase64ImageToDataUrl(rawB64, contentType);
          onProgress?.(100);
          return ok({
            ok: true,
            media: {
              path: `inline/${giftId}/${filename}`,
              url: dataUrl,
              contentType: dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/png',
              kind: 'icon',
              storage: 'inline-fallback',
            },
          });
        } catch {
          // fall through to throw chunkErr
        }
      }
      throw makeError(
        chunkErr instanceof Error ? chunkErr.message : 'Unable to save gift media. Please check Firestore admin permissions.',
        403,
      );
    }
  }

  if (method === 'POST' && pathname === '/api/admin/gifts') {
    const name = String(data.name || '').trim();
    const coins = Number(data.coins);
    if (!name || !Number.isFinite(coins) || coins < 0) {
      throw makeError('Gift name and a valid non-negative coin value are required.', 400);
    }
    const requestedId = String(data.id || '').trim();
    const validCustomId = /^[a-zA-Z0-9_.\-]{2,120}$/.test(requestedId) ? requestedId : '';
    let ref = validCustomId ? doc(db, 'gifts', validCustomId) : doc(collection(db, 'gifts'));
    if (validCustomId) {
      const existingSnap = await getDoc(ref).catch(() => null);
      if (existingSnap?.exists()) {
        ref = doc(collection(db, 'gifts'));
      }
    }
    const record = buildGiftWritePayload(data, null, true, 'gifts', ref.id);
    await runGiftWriteWithAuthRetry(() => setDoc(ref, record), `gifts/${ref.id}`);
    await addDoc(collection(db, 'admin_audit_logs'), {
      action: 'Create Gift',
      category: 'Gift Management',
      target: name,
      targetId: ref.id,
      description: `Created gift "${name}" (${coins} coins) in Firestore gifts.`,
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    }).catch(() => {});
    return ok({ ok: true, gift: normalizeGiftRecord({ id: ref.id, ...record }, 'gifts') });
  }

  const giftMutMatch = /^\/api\/admin\/(gifts|advanced-gifts)\/([^/]+)$/.exec(pathname);
  if (giftMutMatch) {
    const colName: 'gifts' | 'advancedGifts' = giftMutMatch[1] === 'advanced-gifts' ? 'advancedGifts' : 'gifts';
    const id = decodeURIComponent(giftMutMatch[2]);
    const ref = doc(db, colName, id);
    if (method === 'DELETE') {
      await runGiftWriteWithAuthRetry(() => deleteDoc(ref), `${colName}/${id}`);
      await addDoc(collection(db, 'admin_audit_logs'), {
        action: 'Delete Gift',
        category: 'Gift Management',
        target: id,
        targetId: id,
        description: `Deleted gift ${id} from Firestore ${colName}.`,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {});
      return ok({ ok: true, deleted: true });
    }
    if (method === 'PUT') {
      const existingSnap = await getDoc(ref).catch(() => null);
      const existingData = existingSnap?.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
      const patch = buildGiftWritePayload(data, existingData, !existingData, colName, id);
      await runGiftWriteWithAuthRetry(() => setDoc(ref, patch, { merge: true }), `${colName}/${id}`);
      await addDoc(collection(db, 'admin_audit_logs'), {
        action: 'Update Gift',
        category: 'Gift Management',
        target: String(patch.name || id),
        targetId: id,
        description: `Updated gift "${String(patch.name || id)}" (${String(patch.coins ?? 0)} coins) in Firestore ${colName}.`,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {});
      const saved = await getDoc(ref).catch(() => null);
      return ok({
        ok: true,
        gift: normalizeGiftRecord({ id, ...(saved?.data() || patch) }, colName),
      });
    }
  }

  if (method === 'PUT' && pathname === '/api/admin/gift-categories') {
    const categories = Array.isArray(data.categories)
      ? Array.from(new Set(data.categories.map(v => String(v).trim()).filter(Boolean)))
      : data.name
        ? [String(data.name).trim()]
        : [];
    const metaRef = doc(db, 'gift_catalog_meta', 'categories');
    const prev = await getDoc(metaRef).catch(() => null);
    const merged = Array.isArray(data.categories)
      ? categories
      : Array.from(new Set([...(Array.isArray(prev?.data()?.categories) ? prev!.data()!.categories : []), ...categories]));
    await runGiftWriteWithAuthRetry(
      () => setDoc(metaRef, { categories: merged, updatedAt: serverTimestamp(), updatedBy: actorEmail() }, { merge: true }),
      'gift_catalog_meta/categories',
    );
    return ok({ ok: true, categories: merged });
  }

  // 9. Coins & Wallet
  if (method === 'GET' && pathname === '/api/admin/coin-wallet') {
    const [bankSnap, txRows, agencyRows] = await Promise.all([
      getDoc(doc(db, 'admin_finance', 'coin_bank')).catch(() => null),
      safeGetDocs('coin_transactions', 150),
      safeGetDocs('agencies', 300),
    ]);
    const b = (bankSnap?.data() || {}) as Record<string, unknown>;
    txRows.sort((a, bRow) => stampMs(bRow.createdAt) - stampMs(a.createdAt));
    const agencies = agencyRows
      .filter(a => !a.type || a.type === 'Coin Seller Agency')
      .map(a => {
        const balance = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? a.coinStock ?? a.stock ?? 0) || 0));
        return { ...a, coinBalance: balance, agencyBalance: balance, coins: balance, coinStock: balance, stock: balance };
      });
    return ok({
      ok: true,
      bank: {
        available: Number(b.available || 0),
        totalLoaded: Number(b.totalLoaded || 0),
        totalAllocated: Number(b.totalAllocated || 0),
      },
      transactions: txRows,
      agencies,
    });
  }

  if (method === 'POST' && pathname === '/api/admin/coin-bank/load') {
    const amount = Number(data.amount);
    const reason = String(data.reason || 'Owner top-up').trim() || 'Owner top-up';
    if (!Number.isSafeInteger(amount) || amount <= 0) throw makeError('Positive whole amount required', 400);
    const bankRef = doc(db, 'admin_finance', 'coin_bank');
    const { ref: txRef, isIdempotent, requestId } = makeIdempotentTxRef(data.requestId);
    let duplicate = false;
    await runTransaction(db, async t => {
      if (isIdempotent) {
        const prev = await t.get(txRef);
        if (prev.exists()) {
          duplicate = true;
          return;
        }
      }
      const s = await t.get(bankRef);
      const b = (s.data() || {}) as Record<string, unknown>;
      t.set(bankRef, { available: Number(b.available || 0) + amount, totalLoaded: Number(b.totalLoaded || 0) + amount, updatedAt: serverTimestamp(), updatedBy: actorEmail() }, { merge: true });
      t.set(txRef, { type: 'Owner Bank Refill', direction: 'Credit', amount, reason, requestId: requestId || null, adminUid: actorUid(), createdAt: serverTimestamp(), createdBy: actorEmail(), status: 'Completed' });
    });
    if (!duplicate) {
      await addDoc(collection(db, 'admin_audit_logs'), {
        action: 'Coin Bank Load',
        category: 'Coins & Wallet',
        target: 'coin_bank',
        targetId: txRef.id,
        description: `Loaded ${amount.toLocaleString('en-US')} coins · ${reason}`,
        adminUid: actorUid(),
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {});
    }
    return ok({ ok: true, transactionId: txRef.id, duplicate });
  }

  if (method === 'POST' && pathname === '/api/admin/coins/user-adjust') {
    const identifier = String(data.userId || data.uid || '').trim();
    const action = String(data.action || '');
    const amount = Number(data.amount);
    if (!['add', 'deduct', 'zero'].includes(action)) throw makeError('Invalid coin action', 400);
    if (action !== 'zero' && (!Number.isSafeInteger(amount) || amount <= 0)) throw makeError('Positive whole amount required', 400);
    const reason = String(data.reason || 'Admin Recharge').trim();
    const userDoc = await findUserDoc(identifier);
    if (!userDoc) throw makeError('User not found', 404);
    const { ref: txRef, isIdempotent, requestId } = makeIdempotentTxRef(data.requestId);
    let resulting = 0;
    let duplicate = false;
    await runTransaction(db, async t => {
      if (isIdempotent) {
        const prev = await t.get(txRef);
        if (prev.exists()) {
          resulting = Number((prev.data() as Record<string, unknown>).balanceAfter || 0);
          duplicate = true;
          return;
        }
      }
      const s = await t.get(userDoc.ref);
      const d = (s.data() || {}) as Record<string, unknown>;
      const field = ['coins', 'coinBalance', 'diamonds'].find(k => Object.prototype.hasOwnProperty.call(d, k)) || 'coins';
      const before = Number(d[field] || 0);
      if (action === 'deduct' && amount > before) throw makeError('Insufficient user balance', 400);
      resulting = action === 'zero' ? 0 : action === 'add' ? before + amount : before - amount;
      t.set(userDoc.ref, { [field]: resulting, adminCoinUpdatedAt: serverTimestamp(), adminCoinUpdatedBy: actorEmail() }, { merge: true });
      t.set(txRef, {
        type: action === 'add' ? 'Admin User Recharge' : `User ${action}`,
        direction: action === 'add' ? 'Credit' : action === 'deduct' ? 'Debit' : 'Adjustment',
        userId: userDoc.id,
        uid: identifier,
        amount: action === 'zero' ? before : amount,
        balanceBefore: before,
        balanceAfter: resulting,
        reason,
        requestId: requestId || null,
        adminUid: actorUid(),
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
        status: 'Completed',
      });
    });
    if (!duplicate) {
      await addDoc(collection(db, 'admin_audit_logs'), {
        action: action === 'add' ? 'Add User Coins' : action === 'deduct' ? 'Deduct User Coins' : 'Reset User Coins',
        category: 'Coins & Wallet',
        target: userDoc.id,
        targetId: userDoc.id,
        description: `${action.toUpperCase()} ${action === 'zero' ? 'all' : amount.toLocaleString('en-US')} coins (new balance ${resulting.toLocaleString('en-US')}) · ${reason}`,
        adminUid: actorUid(),
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {});
    }
    return ok({ ok: true, userId: userDoc.id, balance: resulting, transactionId: txRef.id, duplicate });
  }

  if (method === 'POST' && pathname === '/api/admin/coins/agency-transfer') {
    const agencyId = String(data.agencyId || '');
    const amount = Number(data.amount);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw makeError('Positive whole amount required', 400);
    const reason = String(data.reason || '').trim();
    const bankRef = doc(db, 'admin_finance', 'coin_bank');
    const agencyRef = doc(db, 'agencies', agencyId);
    const { ref: txRef, isIdempotent, requestId } = makeIdempotentTxRef(data.requestId);
    let agencyName = agencyId;
    let duplicate = false;
    await runTransaction(db, async t => {
      if (isIdempotent) {
        const prev = await t.get(txRef);
        if (prev.exists()) {
          duplicate = true;
          return;
        }
      }
      const [bSnap, aSnap] = await Promise.all([t.get(bankRef), t.get(agencyRef)]);
      if (!aSnap.exists()) throw makeError('Agency not found', 404);
      const a = aSnap.data() as Record<string, unknown>;
      agencyName = String(a.name || agencyId);
      const b = (bSnap.data() || {}) as Record<string, unknown>;
      const available = Number(b.available || 0);
      if (available < amount) throw makeError('Insufficient Coin Bank balance', 400);
      const oldBal = Math.max(0, Math.floor(Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? 0) || 0));
      const nextBal = oldBal + amount;
      t.set(bankRef, { available: available - amount, totalAllocated: Number(b.totalAllocated || 0) + amount, updatedAt: serverTimestamp(), updatedBy: actorEmail() }, { merge: true });
      t.set(agencyRef, { coinBalance: nextBal, agencyBalance: nextBal, coins: nextBal, coinStock: nextBal, stock: nextBal, totalCoinsIssued: Number(a.totalCoinsIssued || 0) + amount, updatedAt: serverTimestamp() }, { merge: true });
      t.set(txRef, { type: 'Agency Allocation', direction: 'Debit from bank / credit agency', agencyId, agencyName, amount, balanceBefore: oldBal, balanceAfter: nextBal, reason, requestId: requestId || null, adminUid: actorUid(), createdAt: serverTimestamp(), createdBy: actorEmail(), status: 'Completed' });
    });
    if (!duplicate) {
      await addDoc(collection(db, 'admin_audit_logs'), {
        action: 'Agency Coin Transfer',
        category: 'Coins & Wallet',
        target: agencyName,
        targetId: agencyId,
        description: `Transferred ${amount.toLocaleString('en-US')} coins from bank · ${reason}`,
        adminUid: actorUid(),
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {});
    }
    return ok({ ok: true, transactionId: txRef.id, duplicate });
  }

  if (method === 'GET' && pathname === '/api/admin/coin-recipient-search') {
    const q = String(queryParams.q || '').trim().toLowerCase();
    const kind = String(queryParams.kind || 'user');
    if (q.length < 2) return ok({ ok: true, results: [] });
    if (kind === 'agency') {
      const agencies = await safeGetDocs('agencies', 300);
      const results = agencies
        .filter(a => [a.id, a.name, a.code, a.type, a.ownerUid, a.ownerName].join(' ').toLowerCase().includes(q))
        .slice(0, 20)
        .map(a => ({
          id: a.id,
          name: String(a.name || 'Unnamed agency'),
          type: String(a.type || ''),
          status: String(a.status || 'Active'),
          coinBalance: Number(a.agencyBalance ?? a.coinBalance ?? a.coins ?? 0),
          ownerUid: String(a.ownerUid || ''),
          ownerName: String(a.ownerName || a.ownerUsername || ''),
          code: String(a.code || ''),
        }));
      return ok({ ok: true, results });
    }
    const users = await safeGetDocs('users', 500);
    const results = users
      .filter(u => [u.id, u.displayName, u.name, u.username, u.email, u.uniqueId, u.uid].join(' ').toLowerCase().includes(q))
      .slice(0, 20)
      .map(u => ({
        id: u.id,
        name: String(first(u, ['displayName', 'name', 'fullName', 'username'], 'Unnamed user')),
        username: String(first(u, ['username', 'userName', 'handle'], '')),
        email: String(first(u, ['email', 'emailAddress'], '')),
        uniqueId: String(first(u, ['uniqueId', 'uid', 'userId'], '')),
        coins: Number(first(u, ['coins', 'coinBalance', 'diamonds'], 0)) || 0,
      }));
    return ok({ ok: true, results });
  }

  // 10. Device, IP & Location Security
  if (method === 'GET' && pathname === '/api/admin/security/overview') {
    const formatLocation = (value: unknown, fallbackObj?: Record<string, unknown>): string => {
      const fromObj = (loc: Record<string, unknown>): string => {
        const city = String(loc.city || loc.town || loc.locality || '').trim();
        const region = String(loc.region || loc.state || loc.province || '').trim();
        const country = String(loc.country || loc.countryName || loc.countryCode || '').trim();
        const address = String(loc.address || loc.formattedAddress || loc.label || '').trim();
        const place = [city, region, country].filter(Boolean).join(', ') || address;
        const lat = loc.latitude ?? loc.lat;
        const lng = loc.longitude ?? loc.lng ?? loc.long;
        if (lat !== undefined && lng !== undefined && String(lat).trim() !== '' && String(lng).trim() !== '') {
          const acc = loc.accuracy ? ` (±${String(loc.accuracy)}m)` : '';
          const coords = `${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)}${acc}`;
          return place ? `${place} · ${coords}` : coords;
        }
        return place;
      };
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (value && typeof value === 'object') {
        const parsed = fromObj(value as Record<string, unknown>);
        if (parsed) return parsed;
      }
      if (fallbackObj) {
        const parsed = fromObj(fallbackObj);
        if (parsed) return parsed;
      }
      return '';
    };

    const extractNestedObj = (src: Record<string, unknown>, keys: string[]): Record<string, unknown> => {
      for (const k of keys) {
        const v = src[k];
        if (v && typeof v === 'object' && !Array.isArray(v) && !('toDate' in v)) {
          return v as Record<string, unknown>;
        }
      }
      return {};
    };

    const pickStr = (objs: Array<Record<string, unknown>>, keys: string[], fallback = ''): string => {
      for (const obj of objs) {
        for (const k of keys) {
          const v = obj[k];
          if ((typeof v === 'string' || typeof v === 'number') && String(v).trim()) {
            return String(v).trim();
          }
        }
      }
      return fallback;
    };

    const readCollectionGroupSafe = async (groupName: string, max = 1500): Promise<Array<Record<string, unknown>>> => {
      try {
        const snap = await getDocs(query(collectionGroup(db, groupName), limit(max)));
        return snap.docs.map(d => {
          const segs = d.ref.path.split('/');
          const parentUid = segs.length >= 4 && segs[0] === 'users' ? segs[1] : '';
          return {
            ...(d.data() as Record<string, unknown>),
            _docId: d.id,
            _path: d.ref.path,
            _parentUid: parentUid,
          };
        });
      } catch {
        return [];
      }
    };

    const [
      users,
      eventsRaw,
      deviceBansRaw,
      ipBansRaw,
      cgDeviceSessions,
      cgSnakeSessions,
      topDevices,
      topUserDevices,
      topUserDevicesCamel,
      topLoginHistory,
      topLoginHistoryCamel,
      topIpLogs,
      topIpLogsCamel,
    ] = await Promise.all([
      safeGetDocs('users', 500),
      safeGetDocs('security_events', 1000),
      safeGetDocs('device_bans', 300),
      safeGetDocs('ip_bans', 300),
      readCollectionGroupSafe('deviceSessions', 1500),
      readCollectionGroupSafe('device_sessions', 800),
      safeGetDocs('devices', 400),
      safeGetDocs('user_devices', 400),
      safeGetDocs('userDevices', 400),
      safeGetDocs('login_history', 400),
      safeGetDocs('loginHistory', 400),
      safeGetDocs('ip_logs', 400),
      safeGetDocs('ipLogs', 400),
    ]);

    const nowMs = Date.now();
    const isBanStillActive = (b: Record<string, unknown>) => {
      if (b.active === false) return false;
      const exp = stampMs(b.expiresAt);
      if (exp > 0 && exp <= nowMs) return false;
      return true;
    };

    const deviceBans = deviceBansRaw.filter(isBanStillActive).map(b => ({
      id: b.id,
      type: String(b.type || 'device'),
      lockType: String(b.lockType || 'device_ban'),
      target: String(b.target || ''),
      userId: String(b.userId || ''),
      userName: String(b.userName || ''),
      reason: String(b.reason || 'Security restriction'),
      duration: String(b.duration || 'Permanent'),
      active: true,
      createdAt: asIso(b.createdAt),
      expiresAt: asIso(b.expiresAt),
      createdBy: String(b.createdBy || 'Admin'),
    }));

    const ipBans = ipBansRaw.filter(isBanStillActive).map(b => ({
      id: b.id,
      type: String(b.type || 'ip'),
      lockType: 'ip_ban',
      target: String(b.target || ''),
      userId: String(b.userId || ''),
      userName: String(b.userName || ''),
      reason: String(b.reason || 'IP restriction'),
      duration: String(b.duration || 'Permanent'),
      active: true,
      createdAt: asIso(b.createdAt),
      expiresAt: asIso(b.expiresAt),
      createdBy: String(b.createdBy || 'Admin'),
    }));

    const devBanByTarget = new Map<string, (typeof deviceBans)[number]>();
    const devBanByUid = new Map<string, (typeof deviceBans)[number]>();
    for (const b of deviceBans) {
      if (b.target) devBanByTarget.set(b.target, b);
      if (b.userId) devBanByUid.set(b.userId, b);
    }
    const ipBanByTarget = new Map<string, (typeof ipBans)[number]>();
    for (const b of ipBans) {
      if (b.target) ipBanByTarget.set(b.target, b);
    }

    // Group external telemetry records by user UID
    const sessionsByUid = new Map<string, Map<string, Record<string, unknown>>>();
    const attachSession = (uidRaw: unknown, sessionKeyRaw: unknown, payload: Record<string, unknown>, sourceLabel: string) => {
      const uid = String(uidRaw || '').trim();
      if (!uid) return;
      const key = String(sessionKeyRaw || payload.installationId || payload.deviceFingerprint || payload.deviceId || payload.installId || payload.androidId || payload._docId || payload.id || 'primary').trim();
      let bucket = sessionsByUid.get(uid);
      if (!bucket) {
        bucket = new Map<string, Record<string, unknown>>();
        sessionsByUid.set(uid, bucket);
      }
      const existing = bucket.get(key) || {};
      bucket.set(key, {
        ...existing,
        ...payload,
        _docId: key,
        _source: existing._source ? String(existing._source) : sourceLabel,
      });
    };

    for (const s of cgDeviceSessions) {
      attachSession(s._parentUid || s.uid || s.userId, s._docId, s, 'deviceSessions');
    }
    for (const s of cgSnakeSessions) {
      attachSession(s._parentUid || s.uid || s.userId, s._docId, s, 'device_sessions');
    }
    for (const [colLabel, list] of [
      ['devices', topDevices],
      ['user_devices', topUserDevices],
      ['userDevices', topUserDevicesCamel],
      ['login_history', topLoginHistory],
      ['loginHistory', topLoginHistoryCamel],
      ['ip_logs', topIpLogs],
      ['ipLogs', topIpLogsCamel],
    ] as Array<[string, Array<Record<string, unknown>>]>) {
      for (const row of list) {
        attachSession(row.uid || row.userId || row.ownerId || row.user_id, row.installationId || row.deviceFingerprint || row.deviceId || row.id, row, colLabel);
      }
    }

    // Merge mobile device_activity events from security_events
    let deviceActivityEventsCount = 0;
    for (const ev of eventsRaw) {
      const isActivity =
        ev.eventType === 'device_activity' ||
        ev.type === 'device_activity' ||
        Boolean(ev.installationId || ev.deviceFingerprint || ev.deviceModel || ev.ipAddress);
      if (!isActivity) continue;
      const evUid = String(ev.uid || ev.userId || '').trim();
      if (!evUid) continue;
      deviceActivityEventsCount++;
      attachSession(evUid, ev.installationId || ev.deviceFingerprint || ev.deviceId || ev.id, ev, 'security_events');
    }

    const rawRecords: Array<{
      id: string;
      userId: string;
      name: string;
      username: string;
      email: string;
      uid: string;
      device: string;
      deviceBrand: string;
      deviceModel: string;
      deviceId: string;
      os: string;
      appVersion: string;
      ip: string;
      location: string;
      registeredAt: string;
      lastSeen: string;
      source: string;
      status: string;
      hasDeviceId: boolean;
      isDeviceLocked: boolean;
      isIpBanned: boolean;
      deviceBanId: string;
      ipBanId: string;
      lockReason: string;
      accountsOnDevice: number;
      accountsOnIp: number;
    }> = [];

    for (const u of users) {
      const userNested = extractNestedObj(u, ['device', 'deviceInfo', 'device_info', 'lastDevice', 'lastSession', 'loginInfo', 'metadata', 'security']);
      const userNetNested = extractNestedObj(u, ['network', 'ipInfo', 'geo', 'location']);
      const userUid = String(first(u, ['uid', 'userId'], u.id));
      const baseName = String(first(u, ['displayName', 'name', 'fullName', 'username'], 'Unknown user'));
      const baseUsername = String(first(u, ['username', 'userName', 'handle'], ''));
      const baseEmail = String(first(u, ['email', 'emailAddress'], ''));

      const userSessions = sessionsByUid.get(u.id) || sessionsByUid.get(userUid);
      const sessionEntries: Array<[string, Record<string, unknown>]> =
        userSessions && userSessions.size > 0
          ? Array.from(userSessions.entries())
          : [['root', {}]];

      for (const [sessionKey, session] of sessionEntries) {
        const sessionNested = extractNestedObj(session, ['device', 'deviceInfo', 'device_info', 'network', 'ipInfo']);
        const objs = [session, sessionNested, u, userNested, userNetNested];

        const deviceId = pickStr(
          objs,
          [
            'installationId',
            'deviceFingerprint',
            'deviceId',
            'device_id',
            'androidId',
            'android_id',
            'installId',
            'appInstanceId',
            'instanceId',
            'hardwareId',
            'hardware_id',
            'deviceUuid',
            'imei',
            'lockedDeviceId',
          ],
          sessionKey !== 'root' && sessionKey !== 'primary' ? sessionKey : '',
        );

        const brand = pickStr(objs, ['deviceBrand', 'device_brand', 'manufacturer', 'brand', 'vendor']);
        const model = pickStr(objs, ['deviceModel', 'device_model', 'deviceName', 'device_name', 'model', 'phoneModel', 'mobileModel', 'product']);
        const combinedDevice =
          brand && model
            ? model.toLowerCase().includes(brand.toLowerCase())
              ? model
              : `${brand} ${model}`
            : model || brand || 'Not registered';

        const osRaw = pickStr(objs, ['androidVersion', 'android_version', 'osVersion', 'os_version', 'operatingSystem', 'deviceOs', 'os', 'systemVersion']);
        const platformRaw = pickStr(objs, ['platform', 'osName', 'clientPlatform']);
        const osDisplay = (() => {
          if (osRaw && platformRaw) {
            if (osRaw.toLowerCase().includes(platformRaw.toLowerCase())) return osRaw;
            if (/^\d/.test(osRaw) && /android/i.test(platformRaw)) return `Android ${osRaw}`;
            return `${platformRaw} ${osRaw}`;
          }
          if (osRaw) return /^\d/.test(osRaw) ? `Android ${osRaw}` : osRaw;
          if (platformRaw) return platformRaw;
          return 'Not registered';
        })();

        const appVersion = pickStr(objs, ['appVersion', 'app_version', 'versionName', 'version', 'buildVersion']);
        const ip = pickStr(objs, [
          'ipAddress',
          'ip_address',
          'lastIp',
          'last_ip',
          'lastLoginIp',
          'last_login_ip',
          'registrationIp',
          'registration_ip',
          'clientIp',
          'client_ip',
          'publicIp',
          'public_ip',
          'currentIp',
          'loginIp',
          'remoteIp',
          'ip',
        ]);

        const locCandidate =
          session.location ??
          session.deviceLocation ??
          session.lastKnownLocation ??
          u.deviceLocation ??
          u.lastKnownLocation ??
          u.lastLocation ??
          u.location ??
          u.geo;
        const location = formatLocation(locCandidate, { ...u, ...session, ...userNetNested });

        const registeredAt = asIso(
          session.registeredAt ??
            session.createdAt ??
            u.deviceRegisteredAt ??
            u.createdAt ??
            u.createdAtMs,
        );
        const lastSeen = asIso(
          session.lastSeenAt ??
            session.lastLoginAt ??
            session.updatedAt ??
            session.createdAt ??
            u.lastSeenAt ??
            u.lastSeenAtMs ??
            u.lastLoginAt ??
            u.updatedAt ??
            u.createdAt,
        );

        const matchedDevBan = (deviceId && devBanByTarget.get(deviceId)) || devBanByUid.get(u.id) || devBanByUid.get(userUid);
        const matchedIpBan = ip ? ipBanByTarget.get(ip) : undefined;

        const isDeviceLocked =
          u.isDeviceBanned === true ||
          u.isDeviceLocked === true ||
          u.deviceLocked === true ||
          session.isBanned === true ||
          session.isLocked === true ||
          Boolean(matchedDevBan);
        const isIpBanned = u.isIpBanned === true || Boolean(matchedIpBan);

        rawRecords.push({
          id: sessionKey === 'root' ? u.id : `${u.id}:${sessionKey}`,
          userId: u.id,
          name: baseName,
          username: baseUsername,
          email: baseEmail,
          uid: userUid,
          device: combinedDevice,
          deviceBrand: brand,
          deviceModel: model,
          deviceId,
          os: osDisplay,
          appVersion,
          ip,
          location,
          registeredAt,
          lastSeen,
          source: sessionKey === 'root' ? 'users profile' : String(session._source || 'deviceSessions'),
          status: isDeviceLocked || isIpBanned || u.isBlocked === true ? 'Banned' : u.isSuspended === true ? 'Flagged' : 'Trusted',
          hasDeviceId: Boolean(deviceId),
          isDeviceLocked,
          isIpBanned,
          deviceBanId: String(matchedDevBan?.id || u.deviceBanId || session.banId || ''),
          ipBanId: String(matchedIpBan?.id || u.ipBanId || ''),
          lockReason: String(matchedDevBan?.reason || u.deviceBanReason || session.banReason || matchedIpBan?.reason || u.ipBanReason || ''),
          accountsOnDevice: 1,
          accountsOnIp: 1,
        });
      }
    }

    // Compute multi-account counts on same deviceId and same IP
    const usersPerDevice = new Map<string, Set<string>>();
    const usersPerIp = new Map<string, Set<string>>();
    for (const r of rawRecords) {
      if (r.deviceId) {
        const s = usersPerDevice.get(r.deviceId) || new Set<string>();
        s.add(r.userId);
        usersPerDevice.set(r.deviceId, s);
      }
      if (r.ip) {
        const s = usersPerIp.get(r.ip) || new Set<string>();
        s.add(r.userId);
        usersPerIp.set(r.ip, s);
      }
    }

    const devices = rawRecords
      .map(r => {
        const accountsOnDevice = r.deviceId ? usersPerDevice.get(r.deviceId)?.size || 1 : 0;
        const accountsOnIp = r.ip ? usersPerIp.get(r.ip)?.size || 1 : 0;
        const status =
          r.status === 'Banned'
            ? 'Banned'
            : r.status === 'Flagged' || accountsOnDevice > 1 || accountsOnIp > 2
              ? 'Flagged'
              : 'Trusted';
        return { ...r, accountsOnDevice, accountsOnIp, status };
      })
      .sort((a, b) => {
        // Put locked/banned or identified devices with recent activity first
        const scoreA = (a.isDeviceLocked ? 4 : 0) + (a.hasDeviceId ? 2 : 0) + (a.ip ? 1 : 0);
        const scoreB = (b.isDeviceLocked ? 4 : 0) + (b.hasDeviceId ? 2 : 0) + (b.ip ? 1 : 0);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return String(b.lastSeen || '').localeCompare(String(a.lastSeen || ''));
      });

    const events = eventsRaw
      .map(ev => ({
        id: ev.id,
        type: String(first(ev, ['type', 'eventType', 'action'], 'security_event')),
        target: String(first(ev, ['target', 'ipAddress', 'ip', 'deviceId', 'installationId', 'userId', 'uid'], '—')),
        reason: String(first(ev, ['reason', 'description', 'message', 'deviceModel'], '—')),
        createdBy: String(first(ev, ['createdBy', 'actor', 'adminEmail', 'uid', 'userId'], 'System')),
        createdAt: asIso(ev.createdAt ?? ev.timestamp ?? ev.lastSeenAt),
        createdMs: stampMs(ev.createdAt ?? ev.timestamp ?? ev.lastSeenAt),
      }))
      .sort((a, b) => b.createdMs - a.createdMs);

    return ok({
      ok: true,
      devices,
      deviceBans,
      ipBans,
      events,
      counts: {
        users: users.length,
        devices: devices.filter(d => d.hasDeviceId || d.device !== 'Not registered').length,
        lockedDevices: devices.filter(d => d.isDeviceLocked).length,
        ipsTracked: new Set(devices.map(d => d.ip).filter(Boolean)).size,
        deviceBans: deviceBans.length,
        ipBans: ipBans.length,
        activityEvents: deviceActivityEventsCount,
        deviceSessionDocs: cgDeviceSessions.length + cgSnakeSessions.length,
      },
      notice: `Merged ${users.length} users, ${cgDeviceSessions.length + cgSnakeSessions.length} deviceSessions, and ${eventsRaw.length} security_events directly from Firestore.`,
    });
  }

  if (method === 'POST' && pathname === '/api/admin/security/bans') {
    const type = String(data.type || '');
    const target = String(data.target || '').trim();
    const userId = String(data.userId || '').trim();
    const userName = String(data.userName || '').trim();
    const reason = String(data.reason || '').trim();
    const duration = String(data.duration || 'Permanent');
    if (!['device', 'ip'].includes(type) || !target || !reason) {
      throw makeError('Ban type, target, and reason are required.', 400);
    }
    const colName = type === 'device' ? 'device_bans' : 'ip_bans';
    const existingSnap = await getDocs(
      query(collection(db, colName), where('target', '==', target), where('active', '==', true), limit(1)),
    );
    if (!existingSnap.empty) {
      throw makeError(`An active ${type} ban already exists for "${target}".`, 409);
    }

    const durationMs: Record<string, number> = {
      '24 Hours': 86400000,
      '7 Days': 604800000,
      '30 Days': 2592000000,
    };
    const expiresAt = duration === 'Permanent' ? null : new Date(Date.now() + (durationMs[duration] || 86400000));

    const ref = doc(collection(db, colName));
    await setDoc(ref, {
      type,
      lockType: type === 'device' ? 'device_ban' : 'ip_ban',
      target,
      userId: userId || null,
      userName: userName || null,
      reason,
      duration,
      active: true,
      expiresAt,
      createdAt: serverTimestamp(),
      createdBy: actorEmail(),
    });

    // Propagate lock/ban to linked users and deviceSessions so mobile app enforces it immediately
    let linkedUsers = 0;
    const linkedUserIds = new Set<string>();
    if (userId) linkedUserIds.add(userId);

    const allUsers = await safeGetDocs('users', 500);
    for (const u of allUsers) {
      const nested = (u.device && typeof u.device === 'object' ? u.device : {}) as Record<string, unknown>;
      if (type === 'device') {
        const candidates = [
          u.deviceFingerprint,
          u.deviceId,
          u.installId,
          u.installationId,
          u.appInstanceId,
          u.androidId,
          u.lockedDeviceId,
          nested.fingerprint,
          nested.deviceId,
          nested.installId,
        ];
        if (candidates.some(v => typeof v === 'string' && v.trim() === target)) {
          linkedUserIds.add(u.id);
        }
      } else {
        const ipCandidates = [u.lastIp, u.ipAddress, u.lastLoginIp, u.registrationIp, u.ip];
        if (ipCandidates.some(v => typeof v === 'string' && v.trim() === target)) {
          linkedUserIds.add(u.id);
        }
      }
    }

    // Also match via collectionGroup deviceSessions
    try {
      const cgSnap = await getDocs(query(collectionGroup(db, 'deviceSessions'), limit(1000)));
      for (const sDoc of cgSnap.docs) {
        const s = sDoc.data() as Record<string, unknown>;
        const segs = sDoc.ref.path.split('/');
        const parentUid = segs.length >= 4 && segs[0] === 'users' ? segs[1] : String(s.uid || s.userId || '');
        const matched =
          type === 'device'
            ? [sDoc.id, s.installationId, s.deviceFingerprint, s.deviceId, s.installId, s.androidId].some(v => typeof v === 'string' && v.trim() === target)
            : [s.ipAddress, s.lastIp, s.ip].some(v => typeof v === 'string' && v.trim() === target);
        if (matched) {
          if (parentUid) linkedUserIds.add(parentUid);
          await setDoc(
            sDoc.ref,
            {
              isBanned: true,
              isLocked: type === 'device',
              banId: ref.id,
              banReason: reason,
              bannedAt: serverTimestamp(),
            },
            { merge: true },
          ).catch(() => {});
        }
      }
    } catch {
      // ignore if collectionGroup index not present
    }

    for (const uid of linkedUserIds) {
      const patch =
        type === 'device'
          ? {
              isDeviceBanned: true,
              isDeviceLocked: true,
              deviceLocked: true,
              lockedDeviceId: target,
              deviceBanId: ref.id,
              deviceBanReason: reason,
              deviceBannedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }
          : {
              isIpBanned: true,
              ipBanId: ref.id,
              ipBanReason: reason,
              ipBannedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
      await setDoc(doc(db, 'users', uid), patch, { merge: true }).catch(() => {});
      linkedUsers++;
    }

    await Promise.all([
      addDoc(collection(db, 'security_events'), {
        type: `${type}_ban_created`,
        target,
        userId: userId || null,
        reason,
        duration,
        banId: ref.id,
        linkedUsers,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }),
      addDoc(collection(db, 'admin_audit_logs'), {
        action: type === 'device' ? 'Device Ban / Lock Created' : 'IP Address Blocked',
        category: 'Device, IP & Location Security',
        target,
        targetId: ref.id,
        description: `${reason} (${duration}) · ${linkedUsers} linked user(s)`,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {}),
    ]);

    return ok({
      ok: true,
      ban: { id: ref.id, type, target, reason, duration, active: true, expiresAt: expiresAt?.toISOString() || null },
      linkedUsers,
    });
  }

  if (method === 'POST' && pathname === '/api/admin/security/device-lock') {
    const userId = String(data.userId || '').trim();
    const locked = data.locked === true;
    const rawDeviceId = String(data.deviceId || '').trim();
    const reason = String(data.reason || (locked ? 'Device locked by administrator' : 'Device unlocked by administrator')).trim();
    const duration = String(data.duration || 'Permanent');
    if (!userId) throw makeError('User ID is required for device lock.', 400);

    const userRef = doc(db, 'users', userId);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) throw makeError('User not found in Firestore.', 404);
    const userData = userSnap.data() as Record<string, unknown>;
    const userName = String(first(userData, ['displayName', 'name', 'username'], userId));
    const lockTarget =
      rawDeviceId ||
      String(first(userData, ['installationId', 'deviceFingerprint', 'deviceId', 'androidId', 'lockedDeviceId'], '')) ||
      `user-device-lock:${userId}`;

    if (locked) {
      const durationMs: Record<string, number> = {
        '24 Hours': 86400000,
        '7 Days': 604800000,
        '30 Days': 2592000000,
      };
      const expiresAt = duration === 'Permanent' ? null : new Date(Date.now() + (durationMs[duration] || 86400000));
      const banRef = doc(collection(db, 'device_bans'));
      await setDoc(banRef, {
        type: 'device',
        lockType: 'device_lock',
        target: lockTarget,
        userId,
        userName,
        reason,
        duration,
        active: true,
        expiresAt,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      });
      await setDoc(
        userRef,
        {
          isDeviceLocked: true,
          deviceLocked: true,
          isDeviceBanned: true,
          lockedDeviceId: lockTarget,
          deviceBanId: banRef.id,
          deviceBanReason: reason,
          deviceBannedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      // Lock all deviceSessions under this user
      try {
        const sSnap = await getDocs(query(collection(db, 'users', userId, 'deviceSessions'), limit(50)));
        for (const sDoc of sSnap.docs) {
          await setDoc(sDoc.ref, { isLocked: true, isBanned: true, banId: banRef.id, banReason: reason, bannedAt: serverTimestamp() }, { merge: true });
        }
      } catch {
        // ignore if empty
      }

      await Promise.all([
        addDoc(collection(db, 'security_events'), {
          type: 'device_locked',
          target: lockTarget,
          userId,
          reason,
          duration,
          banId: banRef.id,
          createdAt: serverTimestamp(),
          createdBy: actorEmail(),
        }),
        addDoc(collection(db, 'admin_audit_logs'), {
          action: 'Device Locked',
          category: 'Device, IP & Location Security',
          target: `${userName} (${lockTarget})`,
          targetId: userId,
          description: `${reason} (${duration})`,
          createdAt: serverTimestamp(),
          createdBy: actorEmail(),
        }).catch(() => {}),
      ]);

      return ok({ ok: true, locked: true, banId: banRef.id, target: lockTarget });
    } else {
      // Unlock user + revoke active device bans linked to this user/device
      const prevBanId = String(userData.deviceBanId || '');
      await setDoc(
        userRef,
        {
          isDeviceLocked: false,
          deviceLocked: false,
          isDeviceBanned: false,
          lockedDeviceId: deleteField(),
          deviceBanId: deleteField(),
          deviceBanReason: deleteField(),
          deviceBannedAt: deleteField(),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );

      const allDevBans = await safeGetDocs('device_bans', 300);
      for (const b of allDevBans) {
        if (
          b.active !== false &&
          (b.id === prevBanId || String(b.userId || '') === userId || String(b.target || '') === lockTarget)
        ) {
          await setDoc(
            doc(db, 'device_bans', b.id),
            { active: false, revokedAt: serverTimestamp(), revokedBy: actorEmail() },
            { merge: true },
          ).catch(() => {});
        }
      }

      try {
        const sSnap = await getDocs(query(collection(db, 'users', userId, 'deviceSessions'), limit(50)));
        for (const sDoc of sSnap.docs) {
          await setDoc(
            sDoc.ref,
            { isLocked: false, isBanned: false, banId: deleteField(), banReason: deleteField(), bannedAt: deleteField() },
            { merge: true },
          );
        }
      } catch {
        // ignore
      }

      await Promise.all([
        addDoc(collection(db, 'security_events'), {
          type: 'device_unlocked',
          target: lockTarget,
          userId,
          reason,
          createdAt: serverTimestamp(),
          createdBy: actorEmail(),
        }),
        addDoc(collection(db, 'admin_audit_logs'), {
          action: 'Device Unlocked',
          category: 'Device, IP & Location Security',
          target: `${userName} (${lockTarget})`,
          targetId: userId,
          description: reason,
          createdAt: serverTimestamp(),
          createdBy: actorEmail(),
        }).catch(() => {}),
      ]);

      return ok({ ok: true, locked: false, target: lockTarget });
    }
  }

  if (method === 'POST' && pathname === '/api/admin/security/register-device') {
    const userId = String(data.userId || '').trim();
    const deviceBrand = String(data.deviceBrand || '').trim().slice(0, 80);
    const deviceModel = String(data.deviceModel || '').trim().slice(0, 120);
    const deviceIdRaw = String(data.deviceId || '').trim().slice(0, 128);
    const os = String(data.os || '').trim().slice(0, 80);
    const appVersion = String(data.appVersion || '').trim().slice(0, 40);
    const ip = String(data.ip || '').trim().slice(0, 64);
    const location = String(data.location || '').trim().slice(0, 160);
    if (!userId) throw makeError('User ID is required.', 400);
    if (!deviceModel && !deviceIdRaw && !ip) {
      throw makeError('Provide at least a Device Model, Device ID, or IP Address.', 400);
    }

    const deviceId = deviceIdRaw || `reg_${userId.slice(0, 16)}_${Date.now().toString(36)}`;
    const safeSessionId = deviceId.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120);

    const userPatch: Record<string, unknown> = {
      deviceId,
      deviceFingerprint: deviceId,
      installationId: deviceId,
      deviceRegisteredAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (deviceBrand) userPatch.deviceBrand = deviceBrand;
    if (deviceModel) {
      userPatch.deviceModel = deviceModel;
      userPatch.deviceName = deviceBrand ? `${deviceBrand} ${deviceModel}` : deviceModel;
    }
    if (os) {
      userPatch.osVersion = os;
      userPatch.operatingSystem = os;
    }
    if (appVersion) userPatch.appVersion = appVersion;
    if (ip) {
      userPatch.lastIp = ip;
      userPatch.ipAddress = ip;
      userPatch.lastLoginIp = ip;
    }
    if (location) {
      userPatch.lastKnownLocation = location;
      userPatch.deviceLocation = location;
    }

    const sessionPayload: Record<string, unknown> = {
      uid: userId,
      userId,
      installationId: deviceId,
      deviceFingerprint: deviceId,
      deviceId,
      deviceBrand,
      deviceModel,
      deviceName: deviceBrand && deviceModel ? `${deviceBrand} ${deviceModel}` : deviceModel || deviceBrand,
      osVersion: os,
      operatingSystem: os,
      appVersion,
      ipAddress: ip,
      lastIp: ip,
      location,
      registeredBy: actorEmail(),
      registeredAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await Promise.all([
      setDoc(doc(db, 'users', userId), userPatch, { merge: true }),
      setDoc(doc(db, 'users', userId, 'deviceSessions', safeSessionId), sessionPayload, { merge: true }),
      addDoc(collection(db, 'security_events'), {
        eventType: 'device_activity',
        type: 'device_registered',
        uid: userId,
        userId,
        target: deviceId,
        installationId: deviceId,
        deviceId,
        deviceBrand,
        deviceModel,
        osVersion: os,
        appVersion,
        ipAddress: ip,
        location,
        reason: `Device registered: ${deviceBrand ? deviceBrand + ' ' : ''}${deviceModel || deviceId}${ip ? ' · IP ' + ip : ''}`,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }),
    ]);

    return ok({ ok: true, userId, deviceId });
  }

  const banDelMatch = /^\/api\/admin\/security\/bans\/(device|ip)\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && banDelMatch) {
    const type = banDelMatch[1];
    const colName = type === 'device' ? 'device_bans' : 'ip_bans';
    const id = decodeURIComponent(banDelMatch[2]);
    const banRef = doc(db, colName, id);
    const banSnap = await getDoc(banRef);
    const banData = (banSnap.data() || {}) as Record<string, unknown>;
    const target = String(banData.target || id);

    await setDoc(banRef, { active: false, revokedAt: serverTimestamp(), revokedBy: actorEmail() }, { merge: true });

    // Clear lock/ban flags from linked users
    const linkedUids = new Set<string>();
    if (banData.userId) linkedUids.add(String(banData.userId));
    try {
      const field = type === 'device' ? 'deviceBanId' : 'ipBanId';
      const linkedSnap = await getDocs(query(collection(db, 'users'), where(field, '==', id), limit(200)));
      for (const uDoc of linkedSnap.docs) linkedUids.add(uDoc.id);
    } catch {
      // fallback scan below
    }

    for (const uid of linkedUids) {
      const clearPatch =
        type === 'device'
          ? {
              isDeviceBanned: false,
              isDeviceLocked: false,
              deviceLocked: false,
              lockedDeviceId: deleteField(),
              deviceBanId: deleteField(),
              deviceBanReason: deleteField(),
              deviceBannedAt: deleteField(),
              updatedAt: serverTimestamp(),
            }
          : {
              isIpBanned: false,
              ipBanId: deleteField(),
              ipBanReason: deleteField(),
              ipBannedAt: deleteField(),
              updatedAt: serverTimestamp(),
            };
      await setDoc(doc(db, 'users', uid), clearPatch, { merge: true }).catch(() => {});

      if (type === 'device') {
        try {
          const sSnap = await getDocs(query(collection(db, 'users', uid, 'deviceSessions'), limit(50)));
          for (const sDoc of sSnap.docs) {
            await setDoc(
              sDoc.ref,
              { isLocked: false, isBanned: false, banId: deleteField(), banReason: deleteField(), bannedAt: deleteField() },
              { merge: true },
            );
          }
        } catch {
          // ignore
        }
      }
    }

    await Promise.all([
      addDoc(collection(db, 'security_events'), {
        type: `${type}_ban_revoked`,
        target,
        banId: id,
        reason: `Revoked by ${actorEmail()}`,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }),
      addDoc(collection(db, 'admin_audit_logs'), {
        action: type === 'device' ? 'Device Ban / Lock Revoked' : 'IP Ban Revoked',
        category: 'Device, IP & Location Security',
        target,
        targetId: id,
        description: `Unblocked (${linkedUids.size} user(s) restored)`,
        createdAt: serverTimestamp(),
        createdBy: actorEmail(),
      }).catch(() => {}),
    ]);

    return ok({ ok: true, revoked: true, restoredUsers: linkedUids.size });
  }

  // 12. Generic module-data endpoint
  const modMatch = /^\/api\/admin\/module-data\/([^/]+)$/.exec(pathname);
  if (method === 'GET' && modMatch) {
    const mod = decodeURIComponent(modMatch[1]);
    const map: Record<string, string[]> = {
      store: ['gifts', 'advancedGifts', 'store_items'],
      moderation: ['adminActions', 'security_events', 'user_warnings'],
      vip: ['users'],
      transactions: ['giftTransactions', 'agencyTransactions', 'coin_transactions', 'finance_ledger'],
      staff: ['admin_access'],
      audit: ['admin_audit_logs', 'adminActions', 'security_events'],
      support: ['support_tickets', 'reports', 'complaints'],
      settings: ['app_settings', 'app_controls', 'banners', 'announcements'],
    };
    const cols = map[mod] || [];
    const records: Record<string, unknown>[] = [];
    for (const c of cols) {
      const rows = await safeGetDocs(c, 300);
      records.push(...rows.map(r => ({ ...r, _sourceCollection: c })));
    }
    return ok({ ok: true, module: mod, collections: cols, records, count: records.length });
  }

  throw makeError(`Unsupported endpoint: ${method} ${pathname}`, 404);
}
