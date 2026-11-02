import {
  CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable,
  InternalServerErrorException, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { parseApiKey } from '../api-keys/api-key.util';
import { IS_PUBLIC_KEY } from '../common/decorators';
import { Principal } from '../common/permissions';
import { requestStorage } from '../common/request-context';
import { TenantDb } from '../common/tenant-db.service';
import { ApiKeyRateLimiter } from './api-key-rate-limiter';
import { ApiKeyPrincipal, PrincipalService } from './principal.service';
import { TokensService } from './tokens.service';

/**
 * Global authentication guard (the "gateway" auth step).
 *  Accepts   Authorization: Bearer <JWT access token>     (users, OAuth2 tokens)
 *       or   X-API-Key: ifk_...                            (scoped API keys)
 * On success it opens the tenant-scoped DB transaction (RLS context) for the request and
 * attaches the Principal to req.principal.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokensService,
    private readonly db: TenantDb,
    private readonly principals: PrincipalService,
    private readonly limiter: ApiKeyRateLimiter,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()])) return true;

    const http = ctx.switchToHttp();
    const req = http.getRequest<Request & { principal?: Principal }>();
    const res = http.getResponse<Response>();
    const store = requestStorage.getStore();
    if (!store) throw new InternalServerErrorException('Request context missing');

    const authz = req.headers.authorization;
    const apiKeyHeader = req.headers['x-api-key'];
    let principal: Principal;

    if (typeof authz === 'string' && /^Bearer\s+\S+$/i.test(authz)) {
      const payload = await this.tokens.verifyAccess(authz.replace(/^Bearer\s+/i, ''));
      await this.db.begin(store, { tenantId: payload.tid, actorId: payload.sub, actorType: payload.kind });
      principal =
        payload.kind === 'api_key'
          ? await this.principals.loadApiKeyById(payload.sub)
          : await this.principals.loadUser(payload.sub);
    } else if (typeof apiKeyHeader === 'string') {
      const parsed = parseApiKey(apiKeyHeader);
      if (!parsed) throw new UnauthorizedException('Invalid API key');
      await this.db.begin(store, { tenantId: parsed.tenantId, actorType: 'api_key' });
      principal = await this.principals.loadApiKeyByRaw(apiKeyHeader);
      await this.db.setActor(store, principal.id, 'api_key');
    } else {
      throw new UnauthorizedException('Missing credentials: send "Authorization: Bearer <token>" or "X-API-Key"');
    }

    if (principal.kind === 'api_key') {
      const limit = (principal as ApiKeyPrincipal).rateLimitPerMinute;
      const r = this.limiter.consume(principal.id, limit);
      res.setHeader('X-RateLimit-Limit', String(limit));
      res.setHeader('X-RateLimit-Remaining', String(r.remaining));
      if (!r.allowed) {
        res.setHeader('Retry-After', String(r.retryAfterSeconds));
        throw new HttpException('API key rate limit exceeded', HttpStatus.TOO_MANY_REQUESTS);
      }
    }

    req.principal = principal;
    store.principal = principal;
    return true;
  }
}
