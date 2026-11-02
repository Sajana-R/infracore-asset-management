import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TenantIdColumn } from './tenant-id.column';

@Entity('asset_types')
export class AssetType {
  @PrimaryGeneratedColumn('uuid') id: string;
  @TenantIdColumn() tenantId: string;
  @Column() name: string;
  @Column({ type: 'text', nullable: true }) category: string | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  /** JSON Schema (draft-07) that every asset of this type's customFields must satisfy */
  @Column({ name: 'field_schema', type: 'jsonb' }) fieldSchema: Record<string, unknown>;
  @Column({ name: 'is_reservable', default: true }) isReservable: boolean;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
