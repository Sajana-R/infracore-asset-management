# InfraCore Backend (Member 1: core backend, data architecture & security)

NestJS + TypeORM + PostgreSQL 15+. API base path: `/api/v1`. Swagger UI: `/api/docs`. Spec: `openapi.json`.

## Quick start
```bash
cd backend
docker compose -f docker-compose.dev.yml up -d      # PostgreSQL (or use your own, see .env.example)
cp .env.example .env                                  # then fill JWT_ACCESS_SECRET / JWT_REFRESH_SECRET
npm install
npm run migrate                                       # schema + restricted API role + grants
npm run start:dev                                     # http://localhost:3000/api/docs
npm run test:e2e                                      # 40 tests incl. tenant isolation (uses DB infracore_test)
npm run openapi:export                                # refresh openapi.json after changing endpoints
```

## How multi-tenancy works
1. Every tenant-owned table has `tenant_id DEFAULT current_tenant_id()` + a Row-Level Security policy.
2. For every request `AuthGuard` opens a DB transaction and runs `set_config('app.tenant_id', ..., true)`.
3. The API connects as `infracore_app` (NOSUPERUSER, NOBYPASSRLS). The app refuses to boot otherwise.
4. Composite `(id, tenant_id)` foreign keys make cross-tenant references impossible.
5. The `audit_row_change()` trigger records who/what/when for every audited table automatically.

## Rules for other members
* **Schema changes:** add `src/database/migrations/00N_name.sql` (never edit applied ones). For a tenant-owned
  table: include `tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE` and call
  `SELECT app_enable_tenant_isolation('your_table');` (RLS + default + audit trigger). Then `npm run migrate`.
  The e2e test fails if any table with `tenant_id` lacks RLS.
* **Data access:** inject `TenantDb` and use `this.db.manager` (never inject `DataSource`/`Repository` directly).
  Background jobs / webhooks dispatchers: `tenantDb.run({ tenantId, actorType: 'system' }, async () => { ... })`.
* **Endpoints:** decorate with `@RequirePermissions('code')`; add new codes to `src/common/permissions.ts`.
  Routes are authenticated by default; use `@Public()` only for login-style endpoints.
* **Entities:** register in `src/entities/index.ts`; use `@TenantIdColumn()`.
* **Audit events:** row changes are automatic; for business events call `AuditService.log({ action: '...' })`.
