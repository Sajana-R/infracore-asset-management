import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, Public } from '../common/decorators';
import { Principal } from '../common/permissions';
import {
  AcceptInvitationDto, ChangePasswordDto, LoginDto, OAuthTokenDto, RefreshDto, RegisterOrganizationDto,
} from './auth.dto';
import { AuthService } from './auth.service';

/** Strict per-IP limit on credential endpoints (default 10 / minute). */
const authThrottle = { default: { limit: () => Number(process.env.AUTH_RATE_LIMIT_PER_MINUTE ?? 10), ttl: 60_000 } };

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(authThrottle)
  @Post('register-organization')
  @ApiOperation({
    summary: 'Create a new organization (tenant) and its first Admin user',
    description: 'Seeds the default roles (Admin, Staff, Technician, Viewer). Returns a signed-in session.',
  })
  register(@Body() dto: RegisterOrganizationDto) {
    return this.auth.registerOrganization(dto);
  }

  @Public()
  @Throttle(authThrottle)
  @HttpCode(200)
  @Post('login')
  @ApiOperation({ summary: 'Log in with organization slug + email + password (returns JWT access + refresh tokens)' })
  login(@Body() dto: LoginDto) {
    return this.auth.login(dto);
  }

  @Public()
  @Throttle(authThrottle)
  @HttpCode(200)
  @Post('refresh')
  @ApiOperation({ summary: 'Rotate a refresh token for a new access + refresh token pair' })
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Public()
  @HttpCode(204)
  @Post('logout')
  @ApiOperation({ summary: 'Revoke a refresh token' })
  async logout(@Body() dto: RefreshDto) {
    await this.auth.logout(dto.refreshToken);
  }

  @Public()
  @Throttle(authThrottle)
  @Post('accept-invitation')
  @ApiOperation({ summary: 'Accept an invitation: set name + password and sign in' })
  accept(@Body() dto: AcceptInvitationDto) {
    return this.auth.acceptInvitation(dto);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiSecurity('api-key')
  @ApiOperation({ summary: 'Current identity, roles, effective permissions and organization' })
  me(@CurrentPrincipal() me: Principal) {
    return this.auth.me(me);
  }

  @Post('change-password')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change your password (signs you out of all sessions)' })
  async changePassword(@CurrentPrincipal() me: Principal, @Body() dto: ChangePasswordDto) {
    await this.auth.changePassword(me, dto);
  }
}

@ApiTags('OAuth2')
@Controller('oauth')
export class OAuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle(authThrottle)
  @HttpCode(200)
  @Post('token')
  @ApiOperation({
    summary: 'OAuth2 token endpoint (RFC 6749)',
    description:
      'Supported grants: `password` (tenant + username + password), `refresh_token`, and `client_credentials` ' +
      '(client_secret = an API key; the token is limited to that key\'s scopes). Accepts JSON or form-encoded bodies.',
  })
  token(@Body() dto: OAuthTokenDto) {
    return this.auth.oauthToken(dto);
  }
}
