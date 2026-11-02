import { Injectable } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsDate, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { AuditLog } from '../entities';
import { PaginationQuery, paginate } from '../common/dto/pagination';
import { TenantDb } from '../common/tenant-db.service';

export class AuditQuery extends PaginationQuery {
  /** Table the change happened on, e.g. "assets", "users", "tenants" */
  @IsOptional() @IsString() @MaxLength(64) entityTable?: string;
  @IsOptional() @IsUUID() entityId?: string;
  @IsOptional() @IsUUID() actorId?: string;
  /** INSERT | UPDATE | DELETE | LOGIN | LOGIN_FAILED | ... */
  @IsOptional() @IsString() @MaxLength(40) action?: string;
  @IsOptional() @IsIn(['user', 'api_key', 'system']) actorType?: string;
  /** ISO timestamp, inclusive */
  @IsOptional() @Type(() => Date) @IsDate() from?: Date;
  /** ISO timestamp, exclusive */
  @IsOptional() @Type(() => Date) @IsDate() to?: Date;
}

export interface AuditEntry {
  action: string;
  entityTable?: string;
  entityId?: string | null;
  actorType?: 'user' | 'api_key' | 'system';
  actorId?: string | null;
  data?: Record<string, unknown>;
}

/**
 * Row-level data changes (who changed what, when, before/after) are written AUTOMATICALLY by
 * the audit_row_change() database trigger, so no code path can forget them. This service adds
 * explicit business events (LOGIN, LOGIN_FAILED, API_KEY_CREATED...) and serves the read API.
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: TenantDb) {}

  /** Record an explicit event inside the current tenant transaction. */
  async log(entry: AuditEntry): Promise<void> {
    const store = this.db.store;
    const actorType = entry.actorType ?? store.principal?.kind ?? 'system';
    const actorId = entry.actorId !== undefined ? entry.actorId : (store.principal?.id ?? null);
    await this.db.manager.query(
      `INSERT INTO audit_logs (actor_type, actor_id, action, entity_table, entity_id, new_data, request_id, ip)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
      [
        actorType, actorId, entry.action, entry.entityTable ?? null, entry.entityId ?? null,
        entry.data ? JSON.stringify(entry.data) : null, store.requestId ?? null, store.ip ?? null,
      ],
    );
  }

  list(q: AuditQuery) {
    const qb = this.db.manager.getRepository(AuditLog).createQueryBuilder('a');
    if (q.entityTable) qb.andWhere('a.entity_table = :t', { t: q.entityTable });
    if (q.entityId) qb.andWhere('a.entity_id = :eid', { eid: q.entityId });
    if (q.actorId) qb.andWhere('a.actor_id = :aid', { aid: q.actorId });
    if (q.actorType) qb.andWhere('a.actor_type = :at', { at: q.actorType });
    if (q.action) qb.andWhere('a.action = :act', { act: q.action.toUpperCase() });
    if (q.from) qb.andWhere('a.occurred_at >= :from', { from: q.from });
    if (q.to) qb.andWhere('a.occurred_at < :to', { to: q.to });
    qb.orderBy('a.occurred_at', 'DESC').addOrderBy('a.id', 'DESC');
    return paginate(qb, q.page, q.limit);
  }
}
