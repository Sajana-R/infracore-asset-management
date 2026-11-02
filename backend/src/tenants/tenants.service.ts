import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Tenant } from '../entities';
import { TenantDb } from '../common/tenant-db.service';
import { UpdateTenantDto } from './tenants.dto';

@Injectable()
export class TenantsService {
  constructor(
    private readonly db: TenantDb,
    private readonly dataSource: DataSource,
  ) {}

  /** Pre-authentication lookup (login). Goes through the narrow SECURITY DEFINER function. */
  async resolveBySlug(slug: string): Promise<{ id: string; name: string; slug: string; isActive: boolean } | null> {
    const rows = await this.dataSource.query(`SELECT id, name, slug, is_active FROM resolve_tenant($1)`, [slug.toLowerCase()]);
    return rows[0] ? { id: rows[0].id, name: rows[0].name, slug: rows[0].slug, isActive: rows[0].is_active } : null;
  }

  async getCurrent(): Promise<Tenant> {
    const tenant = await this.db.manager.getRepository(Tenant).findOne({ where: {} });
    if (!tenant) throw new NotFoundException('Organization not found');
    return tenant;
  }

  async updateCurrent(dto: UpdateTenantDto): Promise<Tenant> {
    const tenant = await this.getCurrent();
    if (dto.name !== undefined) tenant.name = dto.name;
    if (dto.settings !== undefined) tenant.settings = { ...tenant.settings, ...dto.settings };
    return this.db.manager.getRepository(Tenant).save(tenant);
  }
}
