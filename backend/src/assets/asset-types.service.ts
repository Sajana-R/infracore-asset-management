import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AssetType } from '../entities';
import { likePattern, paginate } from '../common/dto/pagination';
import { TenantDb } from '../common/tenant-db.service';
import { CreateAssetTypeDto, ListAssetTypesQuery, UpdateAssetTypeDto } from './asset-types.dto';
import { JsonSchemaService } from './json-schema.service';

const EMPTY_SCHEMA = { type: 'object', properties: {} };

@Injectable()
export class AssetTypesService {
  constructor(
    private readonly db: TenantDb,
    private readonly schemas: JsonSchemaService,
  ) {}

  private get repo() {
    return this.db.manager.getRepository(AssetType);
  }

  list(q: ListAssetTypesQuery) {
    const qb = this.repo.createQueryBuilder('t');
    if (q.q) qb.andWhere('t.name ILIKE :q', { q: likePattern(q.q) });
    if (q.category) qb.andWhere('lower(t.category) = lower(:c)', { c: q.category });
    qb.orderBy('t.name', 'ASC').addOrderBy('t.id', 'ASC');
    return paginate(qb, q.page, q.limit);
  }

  async get(id: string): Promise<AssetType> {
    const t = await this.repo.findOne({ where: { id } });
    if (!t) throw new NotFoundException('Asset type not found');
    return t;
  }

  async create(dto: CreateAssetTypeDto): Promise<AssetType> {
    const fieldSchema = dto.fieldSchema ?? EMPTY_SCHEMA;
    this.schemas.assertValidSchemaDefinition(fieldSchema);
    return this.repo.save(
      this.repo.create({
        name: dto.name, category: dto.category ?? null, description: dto.description ?? null,
        fieldSchema, isReservable: dto.isReservable ?? true,
      }),
    );
  }

  /**
   * Changing a schema must not silently invalidate existing assets: every asset of the type is
   * re-validated and the update is rejected (409) with examples if any would fail.
   */
  async update(id: string, dto: UpdateAssetTypeDto): Promise<AssetType> {
    const t = await this.get(id);
    if (dto.fieldSchema !== undefined) {
      this.schemas.assertValidSchemaDefinition(dto.fieldSchema);
      await this.assertExistingAssetsStillValid(id, dto.fieldSchema);
      t.fieldSchema = dto.fieldSchema;
    }
    if (dto.name !== undefined) t.name = dto.name;
    if (dto.category !== undefined) t.category = dto.category;
    if (dto.description !== undefined) t.description = dto.description;
    if (dto.isReservable !== undefined) t.isReservable = dto.isReservable;
    return this.repo.save(t);
  }

  private async assertExistingAssetsStillValid(typeId: string, schema: Record<string, unknown>): Promise<void> {
    const rows: Array<{ id: string; asset_tag: string; custom_fields: unknown }> = await this.db.manager.query(
      `SELECT id, asset_tag, custom_fields FROM assets WHERE asset_type_id = $1`,
      [typeId],
    );
    const failing = rows
      .map((r) => ({ tag: r.asset_tag, errors: this.schemas.validate(schema, r.custom_fields) }))
      .filter((r) => r.errors.length > 0);
    if (failing.length) {
      throw new ConflictException({
        message: `The new schema would invalidate ${failing.length} existing asset(s). Fix or migrate them first.`,
        error: 'Schema conflict',
        examples: failing.slice(0, 10),
      });
    }
  }

  async remove(id: string): Promise<void> {
    await this.get(id);
    const [{ n }] = await this.db.manager.query(`SELECT count(*)::int AS n FROM assets WHERE asset_type_id = $1`, [id]);
    if (n > 0) throw new ConflictException(`Asset type is used by ${n} asset(s); reassign or delete them first`);
    await this.repo.delete({ id });
  }
}
