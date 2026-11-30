import { addDoc, collection, getDocs, limit, query, serverTimestamp } from 'firebase/firestore';
import { auth, db, formatFirestoreError, isPermissionError } from './adminFirebase';

export type AuditRecord = {
  id: string;
  timestamp: string;
  actor: string;
  actorId: string;
  role: string;
  action: string;
  category: string;
  target: string;
  targetId: string;
  description: string;
  before: string;
  after: string;
  result: 'Success' | 'Failed' | 'Blocked';
  ip: string;
  userAgent: string;
  sourceCollection?: string;
};

function toIso(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate?: unknown }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'number') return new Date(value).toISOString();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
}

export async function fetchAuditLogsFromFirestore(): Promise<AuditRecord[]> {
  const collections = ['admin_audit_logs', 'adminActions', 'security_events'];
  const merged: AuditRecord[] = [];
  let permissionBlockedCount = 0;
  let lastPermError: unknown = null;

  for (const colName of collections) {
    try {
      const snap = await getDocs(query(collection(db, colName), limit(250)));
      for (const docSnap of snap.docs) {
        const d = docSnap.data() as Record<string, unknown>;
        merged.push({
          id: docSnap.id,
          timestamp: toIso(d.createdAt ?? d.timestamp),
          actor: String(d.actor || d.createdBy || d.adminEmail || 'Admin'),
          actorId: String(d.actorId || d.adminUid || ''),
          role: String(d.role || 'Admin'),
          action: String(d.action || d.type || 'Admin Event'),
          category: String(d.category || (colName === 'security_events' ? 'Security' : 'Administration')),
          target: String(d.target || d.targetName || '—'),
          targetId: String(d.targetId || d.uid || d.banId || ''),
          description: String(d.description || d.reason || d.message || ''),
          before: typeof d.before === 'string' ? d.before : d.before ? JSON.stringify(d.before) : '',
          after: typeof d.after === 'string' ? d.after : d.after ? JSON.stringify(d.after) : '',
          result: d.result === 'Failed' || d.result === 'Blocked' ? d.result : 'Success',
          ip: String(d.ip || d.ipAddress || ''),
          userAgent: String(d.userAgent || ''),
          sourceCollection: colName,
        });
      }
    } catch (err) {
      if (isPermissionError(err)) {
        permissionBlockedCount += 1;
        lastPermError = err;
      }
    }
  }

  if (merged.length === 0 && permissionBlockedCount === collections.length && lastPermError) {
    throw new Error(formatFirestoreError(lastPermError, 'admin_audit_logs'));
  }

  merged.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return merged;
}

export function readAuditLogs(): AuditRecord[] {
  return [];
}

export function logAudit(input: Partial<AuditRecord> & Pick<AuditRecord, 'action' | 'category' | 'description'>) {
  const currentUser = auth.currentUser;
  const record: AuditRecord = {
    id: 'AUD-' + Date.now().toString(36).toUpperCase(),
    timestamp: new Date().toISOString(),
    actor: input.actor || currentUser?.email || 'Admin',
    actorId: input.actorId || currentUser?.uid || '',
    role: input.role || (currentUser?.email === 'alphamateapp@gmail.com' ? 'Super Admin' : 'Sub Admin'),
    action: input.action,
    category: input.category,
    target: input.target || 'Admin Workspace',
    targetId: input.targetId || '',
    description: input.description,
    before: input.before || '',
    after: input.after || '',
    result: input.result || 'Success',
    ip: '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  };

  void addDoc(collection(db, 'admin_audit_logs'), {
    ...record,
    createdBy: record.actor,
    createdAt: serverTimestamp(),
  }).catch(err => {
    console.warn('Audit log write skipped:', isPermissionError(err) ? 'admin_audit_logs permission denied' : err);
  });

  return record;
}
