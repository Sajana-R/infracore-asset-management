import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { CurrentPrincipal, RequirePermissions } from '../common/decorators';
import { Principal } from '../common/permissions';
import { CreateInvitationDto, CreateUserDto, ListUsersQuery, UpdateUserDto } from './users.dto';
import { UsersService } from './users.service';

@ApiTags('Users')
@ApiBearerAuth()
@ApiSecurity('api-key')
@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get('users')
  @RequirePermissions('user:read')
  @ApiOperation({ summary: 'List users (search, filter by role / active state, paginated)' })
  list(@Query() q: ListUsersQuery) {
    return this.users.list(q);
  }

  @Get('users/:id')
  @RequirePermissions('user:read')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @Post('users')
  @RequirePermissions('user:manage')
  @ApiOperation({ summary: 'Create a user directly (alternative to invitations)' })
  create(@Body() dto: CreateUserDto, @CurrentPrincipal() me: Principal) {
    return this.users.create(dto, me);
  }

  @Patch('users/:id')
  @RequirePermissions('user:manage')
  @ApiOperation({ summary: 'Update name, active state or role set of a user' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUserDto, @CurrentPrincipal() me: Principal) {
    return this.users.update(id, dto, me);
  }

  @Post('invitations')
  @RequirePermissions('user:manage')
  @ApiOperation({
    summary: 'Invite a user by email',
    description: 'Returns the one-time invitation token / acceptUrl. The invitee completes registration at POST /auth/accept-invitation.',
  })
  invite(@Body() dto: CreateInvitationDto, @CurrentPrincipal() me: Principal) {
    return this.users.createInvitation(dto, me);
  }

  @Get('invitations')
  @RequirePermissions('user:read')
  listInvitations() {
    return this.users.listInvitations();
  }

  @Delete('invitations/:id')
  @HttpCode(204)
  @RequirePermissions('user:manage')
  async revoke(@Param('id', ParseUUIDPipe) id: string) {
    await this.users.revokeInvitation(id);
  }
}
