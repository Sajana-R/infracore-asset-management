import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CurrentPrincipal, RequirePermissions } from '../common/decorators';
import { PERMISSION_CATALOG, Principal } from '../common/permissions';
import { CreateRoleDto, UpdateRoleDto } from './roles.dto';
import { RolesService } from './roles.service';

@ApiTags('Roles & Permissions')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller('roles')
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  @Get('permissions')
  @RequirePermissions('role:read')
  @ApiOperation({ summary: 'List every permission code that can be put in a role or API-key scope' })
  permissions() {
    return PERMISSION_CATALOG;
  }

  @Get()
  @RequirePermissions('role:read')
  @ApiOperation({ summary: 'List roles of the organization (with user counts)' })
  list() {
    return this.roles.list();
  }

  @Get(':id')
  @RequirePermissions('role:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.roles.get(id);
  }

  @Post()
  @RequirePermissions('role:manage')
  @ApiOperation({ summary: 'Create a custom role (per-tenant RBAC)' })
  create(@Body() dto: CreateRoleDto, @CurrentPrincipal() me: Principal) {
    return this.roles.create(dto, me);
  }

  @Patch(':id')
  @RequirePermissions('role:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoleDto, @CurrentPrincipal() me: Principal) {
    return this.roles.update(id, dto, me);
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('role:manage')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.roles.remove(id);
  }
}
