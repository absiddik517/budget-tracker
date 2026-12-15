import { collection, doc, serverTimestamp, type Transaction, type WriteBatch } from 'firebase/firestore';
import { db } from './firebase';
import type { ActorSnapshot, AuditAction } from '../types';

export interface AuditActor {
  uid: string;
  name: string;
  designation?: string;
  officeId?: string | null;
  role?: ActorSnapshot['role'];
  kind?: ActorSnapshot['kind'];
  workHistoryId?: string | null;
}

export interface AuditEntryInput {
  officeId?: string | null;
  collection: string;
  docId: string;
  action: AuditAction;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  actor: AuditActor | ActorSnapshot;
}

function isTimestampLike(v: unknown): v is { toDate: () => Date } {
  return (
    Boolean(v) &&
    typeof v === 'object' &&
    'toDate' in (v as Record<string, unknown>) &&
    typeof (v as { toDate?: unknown }).toDate === 'function'
  );
}

function isFieldValueSentinel(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  if ('_methodName' in (v as Record<string, unknown>)) return true;
  const ctorName = (v as { constructor?: { name?: string } }).constructor?.name;
  return Boolean(ctorName && ctorName.includes('FieldValue'));
}

function sanitizeAuditValue(value: unknown, fallbackTimestampIso: string): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (isTimestampLike(value)) {
    try {
      return value.toDate().toISOString();
    } catch {
      return fallbackTimestampIso;
    }
  }
  if (isFieldValueSentinel(value)) {
    return fallbackTimestampIso;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    const cleaned: unknown[] = [];
    for (const item of value) {
      const next = sanitizeAuditValue(item, fallbackTimestampIso);
      if (next !== undefined) cleaned.push(next);
    }
    return cleaned;
  }
  if (typeof value === 'object') {
    const copy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const next = sanitizeAuditValue(v, fallbackTimestampIso);
      if (next !== undefined) {
        copy[k] = next;
      }
    }
    return copy;
  }
  return value;
}

export function sanitizeForAudit(
  obj: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!obj) return null;
  const fallbackIso = new Date().toISOString();
  return sanitizeAuditValue(obj, fallbackIso) as Record<string, unknown>;
}

function buildAuditPayload(entry: AuditEntryInput) {
  const actorSnap: ActorSnapshot | null =
    'role' in entry.actor && entry.actor.role
      ? {
          uid: entry.actor.uid,
          name: entry.actor.name,
          designation: entry.actor.designation || '',
          officeId: entry.actor.officeId ?? null,
          role: entry.actor.role,
          kind: entry.actor.kind ?? null,
          workHistoryId: entry.actor.workHistoryId ?? null,
        }
      : null;

  return {
    officeId: entry.officeId ?? actorSnap?.officeId ?? null,
    collection: entry.collection,
    docId: entry.docId,
    action: entry.action,
    before: sanitizeForAudit(entry.before),
    after: sanitizeForAudit(entry.after),
    userId: entry.actor.uid,
    userName: entry.actor.name,
    actor: actorSnap,
    timestamp: serverTimestamp(),
  };
}

export function writeAuditLogInTx(tx: Transaction, entry: AuditEntryInput): void {
  const ref = doc(collection(db, 'auditLogs'));
  tx.set(ref, buildAuditPayload(entry));
}

export function writeAuditLogInBatch(batch: WriteBatch, entry: AuditEntryInput): void {
  const ref = doc(collection(db, 'auditLogs'));
  batch.set(ref, buildAuditPayload(entry));
}
