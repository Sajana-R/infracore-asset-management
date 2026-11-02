import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { parseApiKey } from '../api-keys/api-key.util';
import { AuditService } from '../audit/audit.service';
import type { Env } from '../config/env';
import { Principal } from '../common/permissions';
import { TenantDb } from '../common/tenant-db.service';
import { RefreshToken, Tenant, User } from '../entities';
import { RolesService } from '../roles/roles.service';
import { TenantsService } from '../tenants/tenants.service';
import { PasswordService } from '../users/password.service';
import { UsersService } from '../users/users.service';
import {
  AcceptInvitationDto, ChangePasswordDto, LoginDto, OAuthTokenDto, RegisterOrganizationDto,
} from './auth.dto';
import { PrincipalService } from './principal.service';
import { TokensService } from './tokens.service';

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_WINDOW_MINUTES = 15;

export interface SessionResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: { id: string; email: string | undefined; fullName: string; roles: string[]; permissions: string[] };
  tenant: { id: string; name: string; slug: string };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: TenantDb,
    private readonly tokens: TokensService,
    private readonly passwords: PasswordService,
    private readonly principals: PrincipalService,
    private readonly tenants: TenantsService,
    private readonly roles: RolesService,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  // ------------------------------------------------------------------ registration
  async registerOrganization(dto: RegisterOrganizationDto): Promise<SessionResponse> {
    if (this.config.get('ALLOW_ORGANIZATION_SIGNUP', { infer: true }) === false) {
      throw new ForbiddenException('Self-service organization sign-up is disabled');
    }
    let slug = dto.slug ?? this.slugify(dto.organizationName);
    if (await this.tenants.resolveBySlug(slug)) {
      if (dto.slug) throw new ConflictException('This organization identifier is already taken');
      slug = `${slug.slice(0, 33)}-${randomBytes(3).toString('hex')}`;
    }

    const tenantId = randomUUID();
    return this.db.run({ tenantId, actorType: 'system' }, async () => {
      await this.db.manager.getRepository(Tenant).insert({ id: tenantId, name: dto.organizationName, slug });
      const roleIds = await this.roles.seedDefaultRoles();
      const admin = await this.users.createUser({
        email: dto.adminEmail, fullName: dto.adminName, password: dto.password, roleIds: [roleIds['Admin']],
      });
      await this.audit.log({
        action: 'ORGANIZATION_REGISTERED', entityTable: 'tenants', entityId: tenantId,
        actorType: 'user', actorId: admin.id, data: { name: dto.organizationName, slug },
      });
      return this.session(admin.id, { id: tenantId, name: dto.organizationName, slug });
    });
  }

  // ------------------------------------------------------------------ login
  async login(dto: Pick<LoginDto, 'tenant' | 'email' | 'password'>): Promise<SessionResponse> {
    const tenant = await this.tenants.resolveBySlug(dto.tenant);
    if (!tenant || !tenant.isActive) {
      await this.passwords.verifyDummy(dto.password);
      throw new UnauthorizedException('Invalid credentials');
    }

    type Outcome = { ok: true; session: SessionResponse } | { ok: false; locked: boolean };
    const outcome = await this.db.run<Outcome>({ tenantId: tenant.id, actorType: 'system' }, async () => {
      const user = await this.db.manager
        .getRepository(User)
        .createQueryBuilder('u')
        .addSelect('u.passwordHash')
        .where('u.email = :email', { email: dto.email })
        .getOne();

      if (user) {
        const [{ n }] = await this.db.manager.query(
          `SELECT count(*)::int AS n FROM audit_logs
            WHERE action = 'LOGIN_FAILED' AND entity_id = $1 AND occurred_at > now() - make_interval(mins => $2)`,
          [user.id, LOCKOUT_WINDOW_MINUTES],
        );
        if (n >= MAX_FAILED_LOGINS) return { ok: false, locked: true };
      }

      const valid = user && user.isActive ? await this.passwords.verify(dto.password, user.passwordHash) : false;
      if (!user || !valid) {
        if (!user) await this.passwords.verifyDummy(dto.password);
        await this.audit.log({
          action: 'LOGIN_FAILED', entityTable: 'users', entityId: user?.id ?? null,
          actorType: 'system', actorId: null, data: { email: dto.email },
        });
        return { ok: false, locked: false };
      }

      await this.db.manager.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [user.id]);
      await this.audit.log({
        action: 'LOGIN', entityTable: 'users', entityId: user.id, actorType: 'user', actorId: user.id,
      });
      return { ok: true, session: await this.session(user.id, tenant) };
    });

    if (!outcome.ok) {
      if (outcome.locked) {
        throw new HttpException('Too many failed attempts; try again later', HttpStatus.TOO_MANY_REQUESTS);
      }
      throw new UnauthorizedException('Invalid credentials');
    }
    return outcome.session;
  }

  // ------------------------------------------------------------------ refresh / logout
  async refresh(refreshToken: string): Promise<SessionResponse> {
    const payload = await this.tokens.verifyRefresh(refreshToken);
    type Outcome = { ok: true; session: SessionResponse } | { ok: false; reason: string };
    const outcome = await this.db.run<Outcome>({ tenantId: payload.tid, actorId: payload.sub, actorType: 'user' }, async () => {
      const repo = this.db.manager.getRepository(RefreshToken);
      const row = await repo.findOne({ where: { id: payload.jti } });
      if (!row || row.userId !== payload.sub) return { ok: false, reason: 'unknown' };
      if (row.revokedAt) {
        // A rotated/revoked token was presented again: assume theft and kill the whole session family.
        await this.db.manager.query(
          `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [row.userId]);
        await this.audit.log({
          action: 'REFRESH_TOKEN_REUSE_DETECTED', entityTable: 'users', entityId: row.userId,
          actorType: 'user', actorId: row.userId,
        });
        return { ok: false, reason: 'reused' };
      }
      if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: 'expired' };

      const [tenant] = await this.db.manager.query(`SELECT id, name, slug FROM tenants WHERE id = current_tenant_id()`);
      const session = await this.session(row.userId, tenant, row.id);
      return { ok: true, session };
    });
    if (!outcome.ok) throw new UnauthorizedException('Invalid or expired refresh token');
    return outcome.session;
  }

  async logout(refreshToken: string): Promise<void> {
    let payload;
    try {
      payload = await this.tokens.verifyRefresh(refreshToken);
    } catch {
      return; // already invalid: nothing to revoke
    }
    await this.db.run({ tenantId: payload.tid, actorId: payload.sub, actorType: 'user' }, async () => {
      await this.db.manager.query(
        `UPDATE refresh_tokens SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 AND user_id = $2`,
        [payload.jti, payload.sub],
      );
      await this.audit.log({ action: 'LOGOUT', entityTable: 'users', entityId: payload.sub, actorType: 'user', actorId: payload.sub });
    });
  }

  // ------------------------------------------------------------------ invitations
  async acceptInvitation(dto: AcceptInvitationDto): Promise<SessionResponse> {
    const [tenantHex, secret] = dto.token.split('.');
    if (!/^[0-9a-f]{32}$/.test(tenantHex ?? '') || !secret) throw new BadRequestException('Invitation is invalid, already used, or expired');
    const tenantId = `${tenantHex.slice(0, 8)}-${tenantHex.slice(8, 12)}-${tenantHex.slice(12, 16)}-${tenantHex.slice(16, 20)}-${tenantHex.slice(20)}`;

    return this.db.run({ tenantId, actorType: 'system' }, async () => {
      const inv = await this.users.consumeInvitation(secret);
      const existing = await this.db.manager.getRepository(User).findOne({ where: { email: inv.email } });
      if (existing) throw new ConflictException('A user with this email already exists');
      const [tenant] = await this.db.manager.query(`SELECT id, name, slug FROM tenants WHERE id = current_tenant_id()`);
      if (!tenant) throw new BadRequestException('Invitation is invalid, already used, or expired');
      const validRoleIds = (
        await this.db.manager.query(`SELECT id FROM roles WHERE id = ANY($1::uuid[])`, [inv.roleIds])
      ).map((r: { id: string }) => r.id);
      const user = await this.users.createUser({
        email: inv.email, fullName: dto.fullName, password: dto.password, roleIds: validRoleIds,
      });
      await this.users.markInvitationAccepted(inv.id);
      await this.audit.log({
        action: 'INVITATION_ACCEPTED', entityTable: 'users', entityId: user.id, actorType: 'user', actorId: user.id,
      });
      return this.session(user.id, tenant);
    });
  }

  // ------------------------------------------------------------------ profile
  async me(principal: Principal) {
    const tenant = await this.db.manager.getRepository(Tenant).findOne({ where: {} });
    return {
      kind: principal.kind,
      id: principal.id,
      email: principal.email,
      fullName: principal.name,
      roles: principal.roles,
      permissions: [...principal.permissions].sort(),
      tenant: tenant ? { id: tenant.id, name: tenant.name, slug: tenant.slug } : null,
    };
  }

  async changePassword(principal: Principal, dto: ChangePasswordDto): Promise<void> {
    if (principal.kind !== 'user') throw new ForbiddenException('Only users have passwords');
    const user = await this.db.manager.getRepository(User).createQueryBuilder('u')
      .addSelect('u.passwordHash').where('u.id = :id', { id: principal.id }).getOne();
    if (!user || !(await this.passwords.verify(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    user.passwordHash = await this.passwords.hash(dto.newPassword);
    await this.db.manager.getRepository(User).save(user);
    // Sign the user out everywhere
    await this.db.manager.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [user.id]);
  }

  // ------------------------------------------------------------------ OAuth2 token endpoint
  async oauthToken(dto: OAuthTokenDto) {
    switch (dto.grant_type) {
      case 'password': {
        const tenant = dto.tenant ?? dto.client_id;
        if (!tenant || !dto.username || !dto.password) {
          throw new BadRequestException('password grant requires tenant (or client_id), username and password');
        }
        return this.toOAuth(await this.login({ tenant, email: dto.username, password: dto.password }));
      }
      case 'refresh_token': {
        if (!dto.refresh_token) throw new BadRequestException('refresh_token is required');
        return this.toOAuth(await this.refresh(dto.refresh_token));
      }
      case 'client_credentials': {
        const parsed = dto.client_secret ? parseApiKey(dto.client_secret) : null;
        if (!parsed) throw new UnauthorizedException('Invalid client credentials');
        return this.db.run({ tenantId: parsed.tenantId, actorType: 'api_key' }, async () => {
          const key = await this.principals.loadApiKeyByRaw(dto.client_secret!);
          await this.db.setActor(this.db.store, key.id, 'api_key');
          await this.audit.log({
            action: 'OAUTH_CLIENT_TOKEN_ISSUED', entityTable: 'api_keys', entityId: key.id, actorType: 'api_key', actorId: key.id,
          });
          return {
            access_token: await this.tokens.signAccess(key.id, parsed.tenantId, 'api_key'),
            token_type: 'Bearer',
            expires_in: this.tokens.accessTtlSeconds,
            scope: [...key.permissions].join(' '),
          };
        });
      }
      default:
        throw new BadRequestException('unsupported_grant_type');
    }
  }

  private toOAuth(s: SessionResponse) {
    return {
      access_token: s.accessToken,
      token_type: 'Bearer',
      expires_in: s.expiresIn,
      refresh_token: s.refreshToken,
      scope: s.user.permissions.join(' '),
    };
  }

  // ------------------------------------------------------------------ helpers
  /** Issues an access + refresh token pair (must run inside a tenant transaction). */
  private async session(
    userId: string,
    tenant: { id: string; name: string; slug: string },
    rotateFrom?: string,
  ): Promise<SessionResponse> {
    const principal = await this.principals.loadUser(userId);
    const jti = randomUUID();
    const store = this.db.store;
    await this.db.manager.getRepository(RefreshToken).insert({
      id: jti,
      userId,
      expiresAt: new Date(Date.now() + this.tokens.refreshTtlSeconds * 1000),
      userAgent: store.userAgent || null,
      ip: store.ip ?? null,
    });
    if (rotateFrom) {
      await this.db.manager.query(`UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $1 WHERE id = $2`, [jti, rotateFrom]);
    }
    return {
      accessToken: await this.tokens.signAccess(userId, tenant.id, 'user'),
      refreshToken: await this.tokens.signRefresh(userId, tenant.id, jti),
      tokenType: 'Bearer',
      expiresIn: this.tokens.accessTtlSeconds,
      user: {
        id: principal.id, email: principal.email, fullName: principal.name,
        roles: principal.roles, permissions: [...principal.permissions].sort(),
      },
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
    };
  }

  private slugify(name: string): string {
    const s = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 38);
    const base = s.length >= 3 ? s : `${s || 'org'}-${randomBytes(2).toString('hex')}`;
    return base.replace(/-+$/, '').padEnd(3, 'x');
  }
}
