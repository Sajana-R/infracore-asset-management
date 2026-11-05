import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Asset, AssetStatus, AssetType } from '../entities';
import { likePattern } from '../common/dto/pagination';
import { Principal } from '../common/permissions';
import { TenantDb } from '../common/tenant-db.service';
import { AuditQuery, AuditService } from '../audit/audit.service';
import { LocationsService } from '../locations/locations.service';
import { CreateAssetDto, ListAssetsQuery, UpdateAssetDto } from './assets.dto';
import { JsonSchemaService } from './json-schema.service';

const SORT_COLUMNS: Record<string, string> = {
  name: 'a.name', assetTag: 'a.asset_tag', status: 'a.status', createdAt: 'a.created_at', updatedAt: 'a.updated_at',
};
const TAG_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alike characters

export interface AssetView extends Asset {
  assetTypeName: string;
  locationName: string | null;
  locationPath: string[];
}

@Injectable()
export class AssetsService {
  constructor(
    private readonly db: TenantDb,
    private readonly schemas: JsonSchemaService,
    private readonly locations: LocationsService,
    private readonly audit: AuditService,
  ) {}

  private get repo() {
    return this.db.manager.getRepository(Asset);
  }

  // ------------------------------------------------------------------ queries
  async list(q: ListAssetsQuery) {
    const where: string[] = [];
    const params: unknown[] = [];
    /** Registers a bound parameter and returns its $n placeholder. */
    const p = (value: unknown): string => { params.push(value); return `$${params.length}`; };

    if (q.q) {
      const ph = p(likePattern(q.q));
      where.push(`(a.name ILIKE ${ph} OR a.asset_tag ILIKE ${ph} OR a.serial_number ILIKE ${ph})`);
    }
    if (q.assetTypeId) where.push(`a.asset_type_id = ${p(q.assetTypeId)}`);
    if (q.status) where.push(`a.status = ${p(q.status)}`);
    if (q.locationId) {
      const ids = q.includeDescendants === false ? [q.locationId] : await this.locations.subtreeIds(q.locationId);
      where.push(`a.location_id = ANY(${p(ids)}::uuid[])`);
    }
    if (q.customFields) {
      let parsed: unknown;
      try { parsed = JSON.parse(q.customFields); } catch { throw new BadRequestException('customFields must be valid JSON'); }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new BadRequestException('customFields must be a JSON object');
      }
      where.push(`a.custom_fields @> ${p(JSON.stringify(parsed))}::jsonb`);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const sortCol = SORT_COLUMNS[q.sortBy ?? 'name'];
    const dir = q.order === 'desc' ? 'DESC' : 'ASC';
    const limit = q.limit, offset = (q.page - 1) * q.limit;

    const [{ total }] = await this.db.manager.query(`SELECT count(*)::int AS total FROM assets a ${whereSql}`, params);
    const rows = await this.db.manager.query(
      `SELECT ${this.selectList()} ${this.fromJoins()} ${whereSql}
        ORDER BY ${sortCol} ${dir}, a.id ASC LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    return {
      data: rows.map(mapRow),
      meta: { total, page: q.page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  /** Lookup by UUID or by asset tag (what a scanned QR code contains). */
  async getByIdOrTag(idOrTag: string): Promise<AssetView> {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrTag);
    const rows = await this.db.manager.query(
      `SELECT ${this.selectList()} ${this.fromJoins()} WHERE ${isUuid ? 'a.id = $1' : 'a.asset_tag = $1'}`,
      [idOrTag],
    );
    if (!rows.length) throw new NotFoundException('Asset not found');
    const view = mapRow(rows[0]);
    view.locationPath = view.locationId ? (await this.locations.path(view.locationId)).map((l) => l.name) : [];
    return view;
  }

  private selectList(): string {
    return `a.id, a.tenant_id, a.asset_tag, a.name, a.asset_type_id, a.location_id, a.status, a.serial_number,
            a.description, a.custom_fields, a.created_by, a.created_at, a.updated_at,
            t.name AS asset_type_name, l.name AS location_name`;
  }
  private fromJoins(): string {
    return `FROM assets a JOIN asset_types t ON t.id = a.asset_type_id LEFT JOIN locations l ON l.id = a.location_id`;
  }

  // ------------------------------------------------------------------ commands
  async create(dto: CreateAssetDto, caller: Principal): Promise<AssetView> {
    const type = await this.requireType(dto.assetTypeId);
    if (dto.locationId) await this.requireLocation(dto.locationId);
    const customFields = dto.customFields ?? {};
    this.schemas.assertValid(type.fieldSchema, customFields);

    const assetTag = dto.assetTag ?? (await this.generateTag());
    const saved = await this.repo.save(
      this.repo.create({
        assetTag, name: dto.name, assetTypeId: dto.assetTypeId, locationId: dto.locationId ?? null,
        status: (dto.status as AssetStatus) ?? 'available', serialNumber: dto.serialNumber ?? null,
        description: dto.description ?? null, customFields, createdBy: caller.kind === 'user' ? caller.id : null,
      }),
    );
    return this.getByIdOrTag(saved.id);
  }

  async update(id: string, dto: UpdateAssetDto): Promise<AssetView> {
    const asset = await this.repo.findOne({ where: { id } });
    if (!asset) throw new NotFoundException('Asset not found');

    const typeChanged = dto.assetTypeId !== undefined && dto.assetTypeId !== asset.assetTypeId;
    if (typeChanged || dto.customFields !== undefined) {
      const type = await this.requireType(dto.assetTypeId ?? asset.assetTypeId);
      this.schemas.assertValid(type.fieldSchema, dto.customFields ?? asset.customFields);
    }
    if (dto.locationId) await this.requireLocation(dto.locationId);

    if (dto.name !== undefined) asset.name = dto.name;
    if (dto.assetTypeId !== undefined) asset.assetTypeId = dto.assetTypeId;
    if (dto.assetTag !== undefined) asset.assetTag = dto.assetTag;
    if (dto.locationId !== undefined) asset.locationId = dto.locationId;
    if (dto.status !== undefined) asset.status = dto.status as AssetStatus;
    if (dto.serialNumber !== undefined) asset.serialNumber = dto.serialNumber;
    if (dto.description !== undefined) asset.description = dto.description;
    if (dto.customFields !== undefined) asset.customFields = dto.customFields;
    await this.repo.save(asset);
    return this.getByIdOrTag(id);
  }

  /** Public API for other modules (e.g. maintenance sets under_maintenance / available). */
  setStatus(id: string, status: AssetStatus): Promise<AssetView> {
    return this.update(id, { status });
  }

  move(id: string, locationId: string | null): Promise<AssetView> {
    return this.update(id, { locationId });
  }

  async remove(id: string): Promise<void> {
    const res = await this.repo.delete({ id });
    if (!res.affected) throw new NotFoundException('Asset not found');
  }

  /** Change history of one asset (moves, status changes, edits) from the audit trail. */
  history(id: string, page: number, limit: number) {
    return this.audit.list(Object.assign(new AuditQuery(), { entityTable: 'assets', entityId: id, page, limit }));
  }

  // ------------------------------------------------------------------ helpers
  private async requireType(id: string): Promise<AssetType> {
    const t = await this.db.manager.getRepository(AssetType).findOne({ where: { id } });
    if (!t) throw new BadRequestException('assetTypeId does not reference an existing asset type');
    return t;
  }

  private async requireLocation(id: string): Promise<void> {
    const [row] = await this.db.manager.query(`SELECT 1 FROM locations WHERE id = $1`, [id]);
    if (!row) throw new BadRequestException('locationId does not reference an existing location');
  }

  private async generateTag(): Promise<string> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const bytes = randomBytes(6);
      const tag = 'AST-' + Array.from(bytes, (b) => TAG_ALPHABET[b % TAG_ALPHABET.length]).join('');
      const [exists] = await this.db.manager.query(`SELECT 1 FROM assets WHERE asset_tag = $1`, [tag]);
      if (!exists) return tag;
    }
    throw new ConflictException('Could not generate a unique asset tag; please retry');
  }
}

function mapRow(r: Record<string, any>): AssetView {
  return {
    id: r.id, tenantId: r.tenant_id, assetTag: r.asset_tag, name: r.name, assetTypeId: r.asset_type_id,
    assetTypeName: r.asset_type_name, locationId: r.location_id, locationName: r.location_name,
    locationPath: [], status: r.status, serialNumber: r.serial_number, description: r.description,
    customFields: r.custom_fields, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
