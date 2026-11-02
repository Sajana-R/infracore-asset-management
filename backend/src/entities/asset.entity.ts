import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TenantIdColumn } from './tenant-id.column';

export const ASSET_STATUSES = ['available', 'in_use', 'under_maintenance', 'retired'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

@Entity('assets')
export class Asset {
  @PrimaryGeneratedColumn('uuid') id: string;
  @TenantIdColumn() tenantId: string;
  @Column({ name: 'asset_tag' }) assetTag: string;
  @Column() name: string;
  @Column({ name: 'asset_type_id', type: 'uuid' }) assetTypeId: string;
  @Column({ name: 'location_id', type: 'uuid', nullable: true }) locationId: string | null;
  @Column({ type: 'text', default: 'available' }) status: AssetStatus;
  @Column({ name: 'serial_number', type: 'text', nullable: true }) serialNumber: string | null;
  @Column({ type: 'text', nullable: true }) description: string | null;
  @Column({ name: 'custom_fields', type: 'jsonb', default: () => `'{}'` }) customFields: Record<string, unknown>;
  @Column({ name: 'created_by', type: 'uuid', nullable: true }) createdBy: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
