import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { TenantIdColumn } from './tenant-id.column';

@Entity('audit_logs')
export class AuditLog {
  @PrimaryGeneratedColumn('identity', { generatedIdentity: 'ALWAYS' }) id: string;
  @TenantIdColumn() tenantId: string;
  @Column({ name: 'occurred_at', type: 'timestamptz', default: () => 'now()', insert: false }) occurredAt: Date;
  @Column({ name: 'actor_type' }) actorType: string;
  @Column({ name: 'actor_id', type: 'uuid', nullable: true }) actorId: string | null;
  @Column() action: string;
  @Column({ name: 'entity_table', type: 'text', nullable: true }) entityTable: string | null;
  @Column({ name: 'entity_id', type: 'uuid', nullable: true }) entityId: string | null;
  @Column({ name: 'old_data', type: 'jsonb', nullable: true }) oldData: Record<string, unknown> | null;
  @Column({ name: 'new_data', type: 'jsonb', nullable: true }) newData: Record<string, unknown> | null;
  @Column({ name: 'changed_fields', type: 'text', array: true, nullable: true }) changedFields: string[] | null;
  @Column({ name: 'request_id', type: 'text', nullable: true }) requestId: string | null;
  @Column({ type: 'text', nullable: true }) ip: string | null;
}
