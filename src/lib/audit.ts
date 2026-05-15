import { auth } from './firebase';
import { db, UserRole } from '../db';

interface AuditEntryInput {
  businessId: number;
  module: string;
  action: string;
  entityType: string;
  entityId?: number | string;
  summary: string;
  metadata?: unknown;
  role?: UserRole;
}

export const logAudit = async ({
  businessId,
  module,
  action,
  entityType,
  entityId,
  summary,
  metadata,
  role,
}: AuditEntryInput) => {
  const currentUser = auth?.currentUser;
  const now = Date.now();

  await db.auditLogs.add({
    businessId,
    userId: currentUser?.uid,
    userEmail: currentUser?.email || '',
    userName: currentUser?.displayName || currentUser?.email || 'Unknown user',
    role,
    module,
    action,
    entityType,
    entityId,
    summary,
    metadata: metadata ? JSON.stringify(metadata) : undefined,
    createdAt: now,
    updatedAt: now,
  });
};
