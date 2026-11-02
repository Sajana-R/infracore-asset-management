/**
 * Minimal SQL migration runner.
 *
 *  - Applies every  src/database/migrations/NNN_name.sql  file in filename order, once each,
 *    each inside its own transaction. Applied versions are tracked in  schema_migrations.
 *  - Runs with MIGRATION_DATABASE_URL (database owner / admin).
 *  - Creates / updates the restricted API role named in DATABASE_URL (NOSUPERUSER, NOBYPASSRLS)
 *    so Row-Level Security is actually enforced for the running API.
 *  - Re-applies grants after every run, so tables added by other members' migrations are
 *    covered automatically. audit_logs stays append-only (no UPDATE / DELETE for the API role).
 *
 * Usage:  npm run migrate        (dev, ts-node)
 *         npm run migrate:prod   (compiled)
 */
import 'dotenv/config';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Client } from 'pg';

export async function runMigrations(opts?: {
  adminUrl?: string;
  appUrl?: string;
  log?: (msg: string) => void;
}): Promise<string[]> {
  const log = opts?.log ?? ((m: string) => console.log(m));
  const adminUrl = opts?.adminUrl ?? process.env.MIGRATION_DATABASE_URL;
  const appUrl = opts?.appUrl ?? process.env.DATABASE_URL;
  if (!adminUrl) throw new Error('MIGRATION_DATABASE_URL is not set');
  if (!appUrl) throw new Error('DATABASE_URL is not set');

  const app = new URL(appUrl);
  const appRole = decodeURIComponent(app.username);
  const appPassword = decodeURIComponent(app.password);
  const dbName = app.pathname.replace(/^\//, '');
  if (!appRole || !appPassword) throw new Error('DATABASE_URL must contain the API role user and password');
  if (appRole === new URL(adminUrl).username) {
    throw new Error('DATABASE_URL must use a different role than MIGRATION_DATABASE_URL (RLS would be bypassed)');
  }

  const client = new Client({ connectionString: adminUrl });
  await client.connect();
  const applied: string[] = [];
  try {
    // Serialize concurrent migration runs
    await client.query('SELECT pg_advisory_lock(727274)');

    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);

    // ---- API role (NOSUPERUSER NOBYPASSRLS) ----
    const q = (s: string) => client.escapeIdentifier(s);
    const exists = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [appRole]);
    const attrs = 'LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS';
    const pw = client.escapeLiteral(appPassword);
    await client.query(
      exists.rowCount ? `ALTER ROLE ${q(appRole)} ${attrs} PASSWORD ${pw}` : `CREATE ROLE ${q(appRole)} ${attrs} PASSWORD ${pw}`,
    );
    await client.query(`GRANT CONNECT ON DATABASE ${q(dbName)} TO ${q(appRole)}`);

    // ---- Apply pending migrations ----
    const dir = join(__dirname, 'migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const done = new Set((await client.query('SELECT version FROM schema_migrations')).rows.map((r) => r.version));
    for (const file of files) {
      if (done.has(file)) continue;
      log(`> applying ${file}`);
      const sql = readFileSync(join(dir, file), 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }

    // ---- Grants (idempotent, re-applied every run) ----
    const r = q(appRole);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${r}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${r}`);
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${r}`);
    await client.query(`REVOKE ALL ON schema_migrations FROM ${r}`);
    await client.query(`REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM ${r}`);   // append-only audit trail
    await client.query(`REVOKE DELETE, TRUNCATE ON tenants FROM ${r}`);               // tenants are never deleted via the API
    log(applied.length ? `Applied ${applied.length} migration(s).` : 'Database is up to date.');
  } finally {
    await client.query('SELECT pg_advisory_unlock(727274)').catch(() => undefined);
    await client.end();
  }
  return applied;
}

if (require.main === module) {
  runMigrations().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
