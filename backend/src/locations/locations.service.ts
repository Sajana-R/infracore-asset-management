import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Location } from '../entities';
import { likePattern, paginate } from '../common/dto/pagination';
import { TenantDb } from '../common/tenant-db.service';
import { CreateLocationDto, ListLocationsQuery, UpdateLocationDto } from './locations.dto';

export interface LocationNode extends Location {
  children: LocationNode[];
}

@Injectable()
export class LocationsService {
  constructor(private readonly db: TenantDb) {}

  private get repo() {
    return this.db.manager.getRepository(Location);
  }

  list(q: ListLocationsQuery) {
    const qb = this.repo.createQueryBuilder('l');
    if (q.q) qb.andWhere('(l.name ILIKE :q OR l.code ILIKE :q)', { q: likePattern(q.q) });
    if (q.parentId) qb.andWhere('l.parent_id = :p', { p: q.parentId });
    if (q.rootOnly) qb.andWhere('l.parent_id IS NULL');
    if (q.kind) qb.andWhere('lower(l.kind) = lower(:k)', { k: q.kind });
    if (q.isReservable !== undefined) qb.andWhere('l.is_reservable = :r', { r: q.isReservable });
    qb.orderBy('l.name', 'ASC').addOrderBy('l.id', 'ASC');
    return paginate(qb, q.page, q.limit);
  }

  /** Whole hierarchy as a nested tree (capped at 5000 nodes). */
  async tree(): Promise<LocationNode[]> {
    const all = await this.repo.find({ order: { name: 'ASC' }, take: 5000 });
    const byId = new Map<string, LocationNode>(all.map((l) => [l.id, { ...l, children: [] }]));
    const roots: LocationNode[] = [];
    for (const node of byId.values()) {
      const parent = node.parentId ? byId.get(node.parentId) : undefined;
      (parent ? parent.children : roots).push(node);
    }
    return roots;
  }

  async get(id: string): Promise<Location> {
    const loc = await this.repo.findOne({ where: { id } });
    if (!loc) throw new NotFoundException('Location not found');
    return loc;
  }

  /** Ancestors from the root down to (and including) the location - for breadcrumbs. */
  async path(id: string): Promise<Pick<Location, 'id' | 'name' | 'kind'>[]> {
    const rows = await this.db.manager.query(
      `WITH RECURSIVE up AS (
         SELECT id, parent_id, name, kind, 1 AS depth FROM locations WHERE id = $1
         UNION ALL
         SELECT l.id, l.parent_id, l.name, l.kind, up.depth + 1 FROM locations l JOIN up ON l.id = up.parent_id
       ) SELECT id, name, kind FROM up ORDER BY depth DESC`,
      [id],
    );
    if (!rows.length) throw new NotFoundException('Location not found');
    return rows;
  }

  /** The location's id plus all descendant ids (used for "assets in this building" queries). */
  async subtreeIds(id: string): Promise<string[]> {
    const rows = await this.db.manager.query(
      `WITH RECURSIVE down AS (
         SELECT id FROM locations WHERE id = $1
         UNION ALL
         SELECT l.id FROM locations l JOIN down ON l.parent_id = down.id
       ) SELECT id FROM down`,
      [id],
    );
    return rows.map((r: { id: string }) => r.id);
  }

  async create(dto: CreateLocationDto): Promise<Location> {
    if (dto.parentId) await this.get(dto.parentId).catch(() => {
      throw new BadRequestException('parentId does not reference an existing location');
    });
    return this.repo.save(
      this.repo.create({
        name: dto.name, parentId: dto.parentId ?? null, kind: dto.kind ?? null, code: dto.code ?? null,
        description: dto.description ?? null, attributes: dto.attributes ?? {}, isReservable: dto.isReservable ?? false,
      }),
    );
  }

  async update(id: string, dto: UpdateLocationDto): Promise<Location> {
    const loc = await this.get(id);

    if (dto.parentId !== undefined && dto.parentId !== loc.parentId) {
      // Serialize moves within a tenant so two concurrent moves cannot create a cycle.
      await this.db.manager.query(`SELECT pg_advisory_xact_lock(hashtext('loc-move:' || current_tenant_id()::text))`);
      if (dto.parentId !== null) {
        if (dto.parentId === id) throw new BadRequestException('A location cannot be its own parent');
        const subtree = await this.subtreeIds(id);
        if (subtree.includes(dto.parentId)) {
          throw new BadRequestException('A location cannot be moved under itself or one of its descendants');
        }
        await this.get(dto.parentId).catch(() => {
          throw new BadRequestException('parentId does not reference an existing location');
        });
      }
      loc.parentId = dto.parentId;
    }
    if (dto.name !== undefined) loc.name = dto.name;
    if (dto.kind !== undefined) loc.kind = dto.kind;
    if (dto.code !== undefined) loc.code = dto.code;
    if (dto.description !== undefined) loc.description = dto.description;
    if (dto.attributes !== undefined) loc.attributes = dto.attributes;
    if (dto.isReservable !== undefined) loc.isReservable = dto.isReservable;
    return this.repo.save(loc);
  }

  async remove(id: string): Promise<void> {
    await this.get(id);
    const [{ children, assets }] = await this.db.manager.query(
      `SELECT (SELECT count(*)::int FROM locations WHERE parent_id = $1) AS children,
              (SELECT count(*)::int FROM assets WHERE location_id = $1) AS assets`,
      [id],
    );
    if (children > 0) throw new ConflictException(`Location has ${children} child location(s); move or delete them first`);
    if (assets > 0) throw new ConflictException(`Location contains ${assets} asset(s); move them first`);
    await this.repo.delete({ id });
  }
}
