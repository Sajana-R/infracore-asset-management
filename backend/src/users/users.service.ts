import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { Invitation, User } from '../entities';
import type { Env } from '../config/env';
import { likePattern } from '../common/dto/pagination';
import { Principal, WILDCARD } from '../common/permissions';
import { TenantDb } from '../common/tenant-db.service';
import { AuditService } from '../audit/audit.service';
import { RolesService } from '../roles/roles.service';
import { PasswordService } from './password.service';
import { CreateInvitationDto, CreateUserDto, ListUsersQuery, UpdateUserDto } from './users.dto';

export interface UserView {
  id: string; email: string; fullName: string; isActive: boolean; lastLoginAt: Date | null;
  createdAt: Date; roles: { id: string; name: string }[];
}

export const INVITATION_TTL_DAYS = 7;

@Injectable()
export class UsersService {
  constructor(
    private readonly db: TenantDb,
    private readonly passwords: PasswordService,
    private readonly rolesService: RolesService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private get users() {
    return this.db.manager.getRepository(User);
  }

  private async attachRoles(users: User[]): Promise<UserView[]> {
    const ids = users.map((u) => u.id);
    const rows: Array<{ user_id: string; id: string; name: string }> = ids.length
      ? await this.db.manager.query(
          `SELECT ur.user_id, r.id, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id
            WHERE ur.user_id = ANY($1::uuid[]) ORDER BY r.name`,
          [ids],
        )
      : [];
    return users.map((u) => ({
      id: u.id, email: u.email, fullName: u.fullName, isActive: u.isActive,
      lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
      roles: rows.filter((r) => r.user_id === u.id).map((r) => ({ id: r.id, name: r.name })),
    }));
  }

  async list(q: ListUsersQuery) {
    const qb = this.users.createQueryBuilder('u');
    if (q.q) qb.andWhere('(u.full_name ILIKE :q OR u.email ILIKE :q)', { q: likePattern(q.q) });
    if (q.isActive !== undefined) qb.andWhere('u.is_active = :a', { a: q.isActive });
    if (q.roleId) qb.andWhere('EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = :rid)', { rid: q.roleId });
    qb.orderBy('u.full_name', 'ASC').addOrderBy('u.id', 'ASC').skip((q.page - 1) * q.limit).take(q.limit);
    const [rows, total] = await qb.getManyAndCount();
    return {
      data: await this.attachRoles(rows),
      meta: { total, page: q.page, limit: q.limit, totalPages: Math.max(1, Math.ceil(total / q.limit)) },
    };
  }

  async get(id: string): Promise<UserView> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return (await this.attachRoles([user]))[0];
  }

  /** Creates a user with a password (used by admins directly and by invitation acceptance). */
  async createUser(input: { email: string; fullName: string; password: string; roleIds: string[] }, caller?: Principal): Promise<UserView> {
    if (caller) await this.rolesService.assertRolesAssignable(input.roleIds, caller);
    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.users.save(
      this.users.create({ email: input.email, fullName: input.fullName, passwordHash, isActive: true }),
    );
    await this.setRoles(user.id, input.roleIds);
    return this.get(user.id);
  }

  async create(dto: CreateUserDto, caller: Principal): Promise<UserView> {
    return this.createUser({ ...dto, roleIds: dto.roleIds ?? [] }, caller);
  }

  async update(id: string, dto: UpdateUserDto, caller: Principal): Promise<UserView> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');

    if (dto.roleIds) {
      await this.rolesService.assertRolesAssignable(dto.roleIds, caller);
      await this.assertOtherAdminRemains(id, dto.roleIds);
    }
    if (dto.isActive === false) {
      if (id === caller.id) throw new BadRequestException('You cannot deactivate your own account');
      await this.assertOtherAdminRemains(id, null);
    }
    if (dto.fullName !== undefined) user.fullName = dto.fullName;
    if (dto.isActive !== undefined) user.isActive = dto.isActive;
    await this.users.save(user);
    if (dto.roleIds) await this.setRoles(id, dto.roleIds);
    if (dto.isActive === false) {
      // Kill every refresh token immediately; access tokens die on their next request (is_active check).
      await this.db.manager.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [id]);
    }
    return this.get(id);
  }

  private async setRoles(userId: string, roleIds: string[]): Promise<void> {
    await this.db.manager.query(`DELETE FROM user_roles WHERE user_id = $1`, [userId]);
    if (roleIds.length) {
      await this.db.manager.query(
        `INSERT INTO user_roles (user_id, role_id) SELECT $1, unnest($2::uuid[])`,
        [userId, roleIds],
      );
    }
  }

  /**
   * Lock-out protection: at least one other ACTIVE user must keep a wildcard (Admin) role.
   * `newRoleIds === null` means the user is being deactivated.
   */
  private async assertOtherAdminRemains(userId: string, newRoleIds: string[] | null): Promise<void> {
    const [current] = await this.db.manager.query(
      `SELECT EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                       WHERE ur.user_id = $1 AND $2 = ANY(r.permissions)) AS is_admin`,
      [userId, WILDCARD],
    );
    if (!current.is_admin) return;
    if (newRoleIds) {
      const [keep] = await this.db.manager.query(
        `SELECT EXISTS (SELECT 1 FROM roles r WHERE r.id = ANY($1::uuid[]) AND $2 = ANY(r.permissions)) AS keeps`,
        [newRoleIds, WILDCARD],
      );
      if (keep.keeps) return;
    }
    const [others] = await this.db.manager.query(
      `SELECT count(*)::int AS n FROM users u
        WHERE u.is_active AND u.id <> $1
          AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                       WHERE ur.user_id = u.id AND $2 = ANY(r.permissions))`,
      [userId, WILDCARD],
    );
    if (others.n === 0) throw new ConflictException('At least one other active administrator must remain');
  }

  // ------------------------------------------------------------------ invitations
  async createInvitation(dto: CreateInvitationDto, caller: Principal) {
    const roleIds = dto.roleIds ?? [];
    await this.rolesService.assertRolesAssignable(roleIds, caller);
    const existing = await this.users.findOne({ where: { email: dto.email } });
    if (existing) throw new ConflictException('A user with this email already exists');

    const tenantId = this.db.store.tenantId!;
    const secret = randomBytes(32).toString('base64url');
    // Token = <tenant id (32 hex)>.<secret>; only the hash of the secret is stored.
    const token = `${tenantId.replace(/-/g, '')}.${secret}`;
    const repo = this.db.manager.getRepository(Invitation);
    const inv = await repo.save(
      repo.create({
        email: dto.email,
        roleIds,
        tokenHash: hashSecret(secret),
        invitedBy: caller.kind === 'user' ? caller.id : null,
        expiresAt: new Date(Date.now() + INVITATION_TTL_DAYS * 86400_000),
      }),
    );
    const frontend = this.config.get('FRONTEND_URL', { infer: true });
    return {
      id: inv.id, email: inv.email, roleIds, expiresAt: inv.expiresAt,
      // Shown ONCE. Delivering it by email is the notification service's job (Member 3).
      invitationToken: token,
      acceptUrl: `${frontend}/accept-invitation?token=${encodeURIComponent(token)}`,
    };
  }

  listInvitations() {
    return this.db.manager.getRepository(Invitation).find({ order: { createdAt: 'DESC' }, take: 200 });
  }

  async revokeInvitation(id: string): Promise<void> {
    const res = await this.db.manager.getRepository(Invitation).delete({ id });
    if (!res.affected) throw new NotFoundException('Invitation not found');
  }

  /** Used by AuthService.acceptInvitation (runs inside the invitation's tenant context). */
  async consumeInvitation(secret: string): Promise<Invitation> {
    const inv = await this.db.manager
      .getRepository(Invitation)
      .createQueryBuilder('i')
      .where('i.token_hash = :h', { h: hashSecret(secret) })
      .getOne();
    if (!inv || inv.acceptedAt || inv.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('Invitation is invalid, already used, or expired');
    }
    return inv;
  }

  async markInvitationAccepted(id: string): Promise<void> {
    await this.db.manager.query(`UPDATE invitations SET accepted_at = now() WHERE id = $1`, [id]);
  }
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}
