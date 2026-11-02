import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Env } from '../config/env';
import { RolesModule } from '../roles/roles.module';
import { TenantsModule } from '../tenants/tenants.module';
import { UsersModule } from '../users/users.module';
import { ApiKeyRateLimiter } from './api-key-rate-limiter';
import { AuthController, OAuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { PermissionsGuard } from './permissions.guard';
import { PrincipalService } from './principal.service';
import { TokensService } from './tokens.service';

/**
 * API-gateway security module. The three global guards run in this order:
 *   1. ThrottlerGuard   - per-IP rate limit (cheap, runs before any DB work)
 *   2. AuthGuard        - JWT / API key authentication + tenant context (RLS) + per-key rate limit
 *   3. PermissionsGuard - RBAC (@RequirePermissions)
 */
@Module({
  imports: [
    JwtModule.register({}),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        throttlers: [{ name: 'default', ttl: 60_000, limit: config.get('RATE_LIMIT_PER_MINUTE', { infer: true }) }],
      }),
    }),
    UsersModule,
    RolesModule,
    TenantsModule,
  ],
  controllers: [AuthController, OAuthController],
  providers: [
    AuthService, TokensService, PrincipalService, ApiKeyRateLimiter,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
  ],
  exports: [TokensService, PrincipalService],
})
export class AuthModule {}
