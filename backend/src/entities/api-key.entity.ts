import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TenantIdColumn } from './tenant-id.column';

@Entity('api_keys')
export class ApiKey {
  @PrimaryGeneratedColumn('uuid') id: string;
  @TenantIdColumn() tenantId: string;
  @Column() name: string;
  @Column({ name: 'key_prefix' }) keyPrefix: string;
  @Column({ name: 'key_hash', select: false }) keyHash: string;
  @Column({ type: 'text', array: true, default: () => `'{}'` }) scopes: string[];
  @Column({ name: 'rate_limit_per_minute', type: 'int', default: 600 }) rateLimitPerMinute: number;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true }) expiresAt: Date | null;
  @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true }) lastUsedAt: Date | null;
  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true }) revokedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
