import { BadRequestException, Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { ApiKey } from '../entities';
import { Principal, WILDCARD, isKnownPermission, principalHas } from '../common/permissions';
import { TenantDb } from '../common/tenant-db.service';
import { generateApiKey } from './api-key.util';
import { CreateApiKeyDto } from './api-keys.dto';

@Injectable()
export class ApiKeysService {
  constructor(private readonly db: TenantDb) {}

  private get repo() {
    return this.db.manager.getRepository(ApiKey);
  }

  list() {
    // key_hash is select:false on the entity, so it can never be returned.
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async create(dto: CreateApiKeyDto, caller: Principal) {
    const bad = dto.scopes.filter((s) => s === WILDCARD || !isKnownPermission(s));
    if (bad.length) throw new BadRequestException(`Invalid scope(s): ${bad.join(', ')} (wildcard is not allowed for keys)`);
    const escalated = dto.scopes.filter((s) => !principalHas(caller, s));
    if (escalated.length) throw new ForbiddenException(`You cannot grant scopes you do not hold: ${escalated.join(', ')}`);
    if (dto.expiresAt && dto.expiresAt.getTime() <= Date.now()) throw new BadRequestException('expiresAt must be in the future');

    const { key, prefix, hash } = generateApiKey(this.db.store.tenantId!);
    const saved = await this.repo.save(
      this.repo.create({
        name: dto.name,
        keyPrefix: prefix,
        keyHash: hash,
        scopes: dto.scopes,
        rateLimitPerMinute: dto.rateLimitPerMinute ?? 600,
        createdBy: caller.kind === 'user' ? caller.id : null,
        expiresAt: dto.expiresAt ?? null,
      }),
    );
    const { keyHash: _omit, ...view } = saved as ApiKey & { keyHash?: string };
    // The full key is returned ONCE and cannot be recovered later.
    return { ...view, key };
  }

  async revoke(id: string): Promise<void> {
    const key = await this.repo.findOne({ where: { id } });
    if (!key) throw new NotFoundException('API key not found');
    if (!key.revokedAt) {
      key.revokedAt = new Date();
      await this.repo.save(key);
    }
  }
}
