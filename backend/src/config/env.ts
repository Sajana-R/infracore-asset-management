export interface Env {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  DB_POOL_MAX: number;
  JWT_ACCESS_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_ACCESS_TTL_SECONDS: number;
  JWT_REFRESH_TTL_DAYS: number;
  BCRYPT_ROUNDS: number;
  CORS_ORIGINS: string[];
  FRONTEND_URL: string;
  TRUST_PROXY: string;
  RATE_LIMIT_PER_MINUTE: number;
  AUTH_RATE_LIMIT_PER_MINUTE: number;
  SWAGGER_ENABLED: boolean;
  ALLOW_ORGANIZATION_SIGNUP: boolean;
}

function num(raw: Record<string, unknown>, key: string, def: number, min = 1): number {
  const v = raw[key];
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min) throw new Error(`Environment variable ${key} must be a number >= ${min}`);
  return n;
}

function str(raw: Record<string, unknown>, key: string, def?: string): string {
  const v = raw[key];
  if (typeof v === 'string' && v.length > 0) return v;
  if (def !== undefined) return def;
  throw new Error(`Environment variable ${key} is required (see .env.example)`);
}

/** Validates process.env at boot and returns a typed configuration object. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const access = str(raw, 'JWT_ACCESS_SECRET');
  const refresh = str(raw, 'JWT_REFRESH_SECRET');
  if (access.length < 32 || refresh.length < 32) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be at least 32 characters');
  }
  if (access === refresh) throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ');
  return {
    NODE_ENV: str(raw, 'NODE_ENV', 'development'),
    PORT: num(raw, 'PORT', 3000),
    DATABASE_URL: str(raw, 'DATABASE_URL'),
    DB_POOL_MAX: num(raw, 'DB_POOL_MAX', 20),
    JWT_ACCESS_SECRET: access,
    JWT_REFRESH_SECRET: refresh,
    JWT_ACCESS_TTL_SECONDS: num(raw, 'JWT_ACCESS_TTL_SECONDS', 900),
    JWT_REFRESH_TTL_DAYS: num(raw, 'JWT_REFRESH_TTL_DAYS', 7),
    BCRYPT_ROUNDS: num(raw, 'BCRYPT_ROUNDS', 12, 4),
    CORS_ORIGINS: str(raw, 'CORS_ORIGINS', 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
    FRONTEND_URL: str(raw, 'FRONTEND_URL', 'http://localhost:5173').replace(/\/$/, ''),
    TRUST_PROXY: str(raw, 'TRUST_PROXY', '0'),
    RATE_LIMIT_PER_MINUTE: num(raw, 'RATE_LIMIT_PER_MINUTE', 300),
    AUTH_RATE_LIMIT_PER_MINUTE: num(raw, 'AUTH_RATE_LIMIT_PER_MINUTE', 10),
    SWAGGER_ENABLED: str(raw, 'SWAGGER_ENABLED', 'true') !== 'false',
    ALLOW_ORGANIZATION_SIGNUP: str(raw, 'ALLOW_ORGANIZATION_SIGNUP', 'true') !== 'false',
  };
}
