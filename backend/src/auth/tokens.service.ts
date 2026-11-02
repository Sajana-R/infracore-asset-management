import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../config/env';

export interface AccessPayload {
  sub: string;                    // user id or API key id
  tid: string;                    // tenant id
  kind: 'user' | 'api_key';
  typ: 'access';
}
export interface RefreshPayload {
  sub: string;
  tid: string;
  jti: string;
  typ: 'refresh';
}

const ISSUER = 'infracore';

@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  get accessTtlSeconds(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }
  get refreshTtlSeconds(): number {
    return this.config.get('JWT_REFRESH_TTL_DAYS', { infer: true }) * 86400;
  }

  signAccess(sub: string, tid: string, kind: 'user' | 'api_key'): Promise<string> {
    const payload: AccessPayload = { sub, tid, kind, typ: 'access' };
    return this.jwt.signAsync(payload, {
      secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
      expiresIn: this.accessTtlSeconds,
      issuer: ISSUER,
      algorithm: 'HS256',
    });
  }

  signRefresh(sub: string, tid: string, jti: string): Promise<string> {
    const payload: RefreshPayload = { sub, tid, jti, typ: 'refresh' };
    return this.jwt.signAsync(payload, {
      secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
      expiresIn: this.refreshTtlSeconds,
      issuer: ISSUER,
      algorithm: 'HS256',
    });
  }

  async verifyAccess(token: string): Promise<AccessPayload> {
    try {
      const p = await this.jwt.verifyAsync<AccessPayload>(token, {
        secret: this.config.get('JWT_ACCESS_SECRET', { infer: true }),
        issuer: ISSUER,
        algorithms: ['HS256'],
      });
      if (p.typ !== 'access' || !p.sub || !p.tid) throw new Error('bad token type');
      return p;
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }
  }

  async verifyRefresh(token: string): Promise<RefreshPayload> {
    try {
      const p = await this.jwt.verifyAsync<RefreshPayload>(token, {
        secret: this.config.get('JWT_REFRESH_SECRET', { infer: true }),
        issuer: ISSUER,
        algorithms: ['HS256'],
      });
      if (p.typ !== 'refresh' || !p.sub || !p.tid || !p.jti) throw new Error('bad token type');
      return p;
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
  }
}
