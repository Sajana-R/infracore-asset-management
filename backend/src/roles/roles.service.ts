import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '../entities';
import { DEFAULT_ROLES, Principal, WILDCARD, isKnownPermission, principalHas } from '../common/permissions';
import { TenantDb } from '../common/tenant-db.service';
import { CreateRoleDto, UpdateRoleDto } from './roles.dto';

@Injectable()
export class RolesService {
  constructor(private readonly db: TenantDb) {}

  private get repo() {
    return this.db.manager.getRepository(Role);
  }

  async list() {
    const rows: Array<Record<string, unknown>> = await this.db.manager.query(
      `SELECT r.id, r.name, r.description, r.permissions, r.is_system AS "isSystem",
              r.created_at AS "createdAt", r.updated_at AS "updatedAt",
              (SELECT count(*)::int FROM user_roles ur WHERE ur.role_id = r.id) AS "userCount"
         FROM roles r ORDER BY r.name`,
    );
    return rows;
  }

  async get(id: string): Promise<Role> {
    const role = await this.repo.findOne({ where: { id } });
    if (!role) throw new NotFoundException('Role not found');
    return role;
  }

  async create(dto: CreateRoleDto, caller: Principal): Promise<Role> {
    this.assertPermissionsGrantable(dto.permissions, caller, []);
    return this.repo.save(
      this.repo.create({ name: dto.name, description: dto.description ?? null, permissions: dto.permissions, isSystem: false }),
    );
  }

  async update(id: string, dto: UpdateRoleDto, caller: Principal): Promise<Role> {
    const role = await this.get(id);
    if (role.isSystem && role.permissions.includes(WILDCARD)) {
      throw new ForbiddenException('The Admin role cannot be modified');
    }
    if (dto.permissions) this.assertPermissionsGrantable(dto.permissions, caller, role.permissions);
    if (dto.name !== undefined) role.name = dto.name;
    if (dto.description !== undefined) role.description = dto.description;
    if (dto.permissions) role.permissions = dto.permissions;
    return this.repo.save(role);
  }

  async remove(id: string): Promise<void> {
    const role = await this.get(id);
    if (role.isSystem) throw new ForbiddenException('System roles cannot be deleted');
    const [{ n }] = await this.db.manager.query(`SELECT count(*)::int AS n FROM user_roles WHERE role_id = $1`, [id]);
    if (n > 0) throw new ConflictException(`Role is assigned to ${n} user(s); reassign them first`);
    await this.repo.delete({ id });
  }

  /** Called once per new organization (and available to the template engine). */
  async seedDefaultRoles(): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    for (const def of DEFAULT_ROLES) {
      const saved = await this.repo.save(
        this.repo.create({ name: def.name, description: def.description, permissions: def.permissions, isSystem: true }),
      );
      ids[def.name] = saved.id;
    }
    return ids;
  }

  /**
   * Privilege-escalation guard: a caller may only hand out permissions they hold themselves
   * (wildcard roles therefore require a wildcard caller). Permissions already present on the
   * role being edited are not re-checked.
   */
  private assertPermissionsGrantable(requested: string[], caller: Principal, alreadyGranted: string[]): void {
    const unknown = requested.filter((p) => !isKnownPermission(p));
    if (unknown.length) throw new BadRequestException(`Unknown permission(s): ${unknown.join(', ')}`);
    const escalated = requested.filter((p) => !alreadyGranted.includes(p) && !principalHas(caller, p));
    if (escalated.length) {
      throw new ForbiddenException(`You cannot grant permissions you do not hold: ${escalated.join(', ')}`);
    }
  }

  /** Same guard for assigning existing roles to users. Returns the validated roles. */
  async assertRolesAssignable(roleIds: string[], caller: Principal): Promise<Role[]> {
    if (roleIds.length === 0) return [];
    const roles = await this.repo.createQueryBuilder('r').where('r.id IN (:...ids)', { ids: roleIds }).getMany();
    if (roles.length !== new Set(roleIds).size) throw new BadRequestException('One or more roles do not exist');
    for (const role of roles) {
      const lacking = role.permissions.filter((p) => !principalHas(caller, p));
      if (lacking.length) {
        throw new ForbiddenException(`You cannot assign role "${role.name}": it grants permissions you do not hold`);
      }
    }
    return roles;
  }
}
