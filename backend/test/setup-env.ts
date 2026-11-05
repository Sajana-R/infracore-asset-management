/**
 * Test environment. Uses a SEPARATE database. Override with TEST_DATABASE_URL /
 * TEST_MIGRATION_DATABASE_URL (the defaults match the dev docker-compose.dev.yml).
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://infracore_app:app_pw@localhost:5432/infracore_test';
process.env.MIGRATION_DATABASE_URL =
  process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://infracore_owner:owner_pw@localhost:5432/infracore_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-test-access-secret-0123456789';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-test-refresh-secret-987654321';
process.env.BCRYPT_ROUNDS = '4';
process.env.AUTH_RATE_LIMIT_PER_MINUTE = '10000';
process.env.RATE_LIMIT_PER_MINUTE = '100000';
