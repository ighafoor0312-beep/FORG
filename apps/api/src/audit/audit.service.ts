import { Injectable } from '@nestjs/common';
import { auditLogs, type Tx } from '@foroz/db';
import type { TenantContext } from '../common/request.js';

export interface AuditEntry {
  action: string;
  targetType?: string;
  targetId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

/** Always call inside the same transaction as the change it records. */
@Injectable()
export class AuditService {
  async record(tx: Tx, tenant: TenantContext, entry: AuditEntry) {
    await tx.insert(auditLogs).values({
      organizationId: tenant.organizationId,
      actorUserId: tenant.userId,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      before: entry.before ?? null,
      after: entry.after ?? null,
      reason: entry.reason,
    });
  }
}
