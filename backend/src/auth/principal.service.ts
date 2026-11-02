import { Injectable, UnauthorizedException } from '@nestjs/common';
import { TenantDb } from '../common/tenant-db.service';
import { Principal } from '../common/permissions';
import { hashApiKey } from '../api-keys/api-key.util';

export interface ApiKeyPrincipal extends Principal {
  rateLimitPerMinute: number;
}

/**
 * Builds the authenticated Principal from the database.
 * Permissions are resolved on EVERY request, so role changes, user deactivation and API-key
 * revocation take effect immediately (no stale claims inside tokens).
 * Must be called while a tenant transaction is active (see AuthGuard / TenantDb.run).
 */
@Injectable()
export class PrincipalService {
  constructor(private readonly db: TenantDb) {}

  async loadUser(userId: string): Promise<Principal> {
    const rows: Array<{
      id: string; email: string; full_name: string; is_active: boolean; tenant_active: boolean;
      role_name: string | null; permissions: string[] | null;
    }> = await this.db.manager.query(
      `SELECT u.id, u.email, u.full_name, u.is_active,
              COALESCE((SELECT t.is_active FROM tenants t WHERE t.id = current_tenant_id()), false) AS tenant_active,
              r.name AS role_name, r.permissions
         FROM users u
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
        WHERE u.id = $1`,
      [userId],
    );
    if (!rows.length || !rows[0].is_active || !rows[0].tenant_active) {
      throw new UnauthorizedException('Account is disabled or no longer exists');
    }
    const permissions = new Set<string>();
    const roles: string[] = [];
    for (const r of rows) {
      if (r.role_name) roles.push(r.role_name);
      for (const p of r.permissions ?? []) permissions.add(p);
    }
    return {
      kind: 'user',
      id: rows[0].id,
      tenantId: this.db.store.tenantId!,
      name: rows[0].full_name,
      email: rows[0].email,
      roles,
      permissions,
    };
  }

  /** Look an API key up by its full raw value (X-API-Key header / OAuth2 client_credentials). */
  async loadApiKeyByRaw(raw: string): Promise<ApiKeyPrincipal> {
    return this.loadApiKey('key_hash = $1', hashApiKey(raw));
  }

  /** Look an API key up by id (OAuth2 access tokens issued to API keys). */
  async loadApiKeyById(id: string): Promise<ApiKeyPrincipal> {
    return this.loadApiKey('id = $1', id);
  }

  private async loadApiKey(where: string, param: string): Promise<ApiKeyPrincipal> {
    const rows: Array<{
      id: string; name: string; scopes: string[]; rate_limit_per_minute: number;
      expires_at: Date | null; revoked_at: Date | null; last_used_at: Date | null; tenant_active: boolean;
    }> = await this.db.manager.query(
      `SELECT id, name, scopes, rate_limit_per_minute, expires_at, revoked_at, last_used_at,
              COALESCE((SELECT t.is_active FROM tenants t WHERE t.id = current_tenant_id()), false) AS tenant_active
         FROM api_keys WHERE ${where}`,
      [param],
    );
    const k = rows[0];
    if (!k || k.revoked_at || !k.tenant_active || (k.expires_at && k.expires_at.getTime() < Date.now())) {
      throw new UnauthorizedException('Invalid, revoked or expired API key');
    }
    // Touch last_used_at at most once a minute (avoids a write per request; not audited)
    if (!k.last_used_at || Date.now() - k.last_used_at.getTime() > 60_000) {
      await this.db.manager.query(`UPDATE api_keys SET last_used_at = now() WHERE id = $1`, [k.id]);
    }
    return {
      kind: 'api_key',
      id: k.id,
      tenantId: this.db.store.tenantId!,
      name: k.name,
      roles: [],
      permissions: new Set(k.scopes),
      rateLimitPerMinute: k.rate_limit_per_minute,
    };
  }
}
