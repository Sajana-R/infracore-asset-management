import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { TenantIdColumn } from './tenant-id.column';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid') id: string;
  @TenantIdColumn() tenantId: string;
  @Column() email: string;
  @Column({ name: 'full_name' }) fullName: string;
  @Column({ name: 'password_hash', select: false }) passwordHash: string;
  @Column({ name: 'is_active', default: true }) isActive: boolean;
  @Column({ name: 'last_login_at', type: 'timestamptz', nullable: true }) lastLoginAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
