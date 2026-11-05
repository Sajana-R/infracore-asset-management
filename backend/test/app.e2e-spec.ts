import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';
import { runMigrations } from '../src/database/migrate';

const PW = 'CorrectHorse123';
const uniq = () => Math.random().toString(36).slice(2, 8);

describe('InfraCore core backend (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const api = (path: string) => `/api/v1${path}`;

  interface Org { token: string; refresh: string; tenantId: string; slug: string; adminId: string; email: string }
  let A: Org;
  let B: Org;
  const auth = (o: { token: string }) => ({ Authorization: `Bearer ${o.token}` });

  async function register(label: string): Promise<Org> {
    const slug = `${label}-${uniq()}`;
    const email = `admin@${slug}.test`;
    const r = await http.post(api('/auth/register-organization')).send({
      organizationName: `Org ${slug}`, slug, adminName: 'Admin', adminEmail: email, password: PW,
    });
    expect(r.status).toBe(201);
    return { token: r.body.accessToken, refresh: r.body.refreshToken, tenantId: r.body.tenant.id, slug, adminId: r.body.user.id, email };
  }

  beforeAll(async () => {
    // fresh schema in the test database
    const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
    await owner.connect();
    await owner.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await owner.end();
    await runMigrations({ log: () => undefined });

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
    http = request(app.getHttpServer());
    A = await register('alpha');
    B = await register('bravo');
  });

  afterAll(async () => {
    await app.close();
  });

  // ------------------------------------------------------------------ gateway
  describe('gateway', () => {
    it('health is public', async () => {
      const r = await http.get(api('/health'));
      expect(r.status).toBe(200);
      expect(r.body.status).toBe('ok');
    });
    it('sets a request id and security headers', async () => {
      const r = await http.get(api('/health'));
      expect(r.headers['x-request-id']).toBeDefined();
      expect(r.headers['x-content-type-options']).toBe('nosniff');
      expect(r.headers['x-powered-by']).toBeUndefined();
    });
    it('rejects unknown properties and bad input', async () => {
      const r = await http.post(api('/auth/login')).send({ tenant: A.slug, email: 'x', password: 'y', evil: 1 });
      expect(r.status).toBe(400);
    });
    it('uses a uniform error envelope', async () => {
      const r = await http.get(api('/assets'));
      expect(r.status).toBe(401);
      expect(r.body).toMatchObject({ statusCode: 401, path: '/api/v1/assets' });
      expect(r.body.requestId).toBeDefined();
    });
  });

  // ------------------------------------------------------------------ authentication
  describe('authentication', () => {
    it('logs in and returns identity + permissions', async () => {
      const r = await http.post(api('/auth/login')).send({ tenant: A.slug, email: A.email, password: PW });
      expect(r.status).toBe(200);
      expect(r.body.user.roles).toContain('Admin');
      expect(r.body.user.permissions).toContain('*');
      const me = await http.get(api('/auth/me')).set(auth({ token: r.body.accessToken }));
      expect(me.body.tenant.slug).toBe(A.slug);
    });
    it('rejects wrong password, unknown user and unknown tenant identically', async () => {
      for (const body of [
        { tenant: A.slug, email: A.email, password: 'wrong-password-1' },
        { tenant: A.slug, email: 'nobody@x.test', password: PW },
        { tenant: 'no-such-org', email: A.email, password: PW },
      ]) {
        const r = await http.post(api('/auth/login')).send(body);
        expect(r.status).toBe(401);
        expect(r.body.message).toBe('Invalid credentials');
      }
    });
    it('does not let an account from tenant A log into tenant B', async () => {
      const r = await http.post(api('/auth/login')).send({ tenant: B.slug, email: A.email, password: PW });
      expect(r.status).toBe(401);
    });
    it('rejects missing and tampered tokens', async () => {
      expect((await http.get(api('/auth/me'))).status).toBe(401);
      const bad = A.token.slice(0, -3) + 'abc';
      expect((await http.get(api('/auth/me')).set('Authorization', `Bearer ${bad}`)).status).toBe(401);
    });
    it('refresh rotates tokens and detects reuse', async () => {
      const login = await http.post(api('/auth/login')).send({ tenant: A.slug, email: A.email, password: PW });
      const r1 = await http.post(api('/auth/refresh')).send({ refreshToken: login.body.refreshToken });
      expect(r1.status).toBe(200);
      expect(r1.body.refreshToken).not.toBe(login.body.refreshToken);
      // replay the OLD token: rejected, and the whole family is revoked
      const replay = await http.post(api('/auth/refresh')).send({ refreshToken: login.body.refreshToken });
      expect(replay.status).toBe(401);
      const r2 = await http.post(api('/auth/refresh')).send({ refreshToken: r1.body.refreshToken });
      expect(r2.status).toBe(401);
    });
    it('logout revokes the refresh token', async () => {
      const login = await http.post(api('/auth/login')).send({ tenant: A.slug, email: A.email, password: PW });
      expect((await http.post(api('/auth/logout')).send({ refreshToken: login.body.refreshToken })).status).toBe(204);
      expect((await http.post(api('/auth/refresh')).send({ refreshToken: login.body.refreshToken })).status).toBe(401);
    });
    it('locks an account after repeated failures (429)', async () => {
      const org = await register('lock');
      let last = 0;
      for (let i = 0; i < 6; i++) {
        last = (await http.post(api('/auth/login')).send({ tenant: org.slug, email: org.email, password: 'bad-password-1' })).status;
      }
      expect(last).toBe(429);
      // even the correct password is refused while locked
      expect((await http.post(api('/auth/login')).send({ tenant: org.slug, email: org.email, password: PW })).status).toBe(429);
    });
    it('OAuth2 password grant works with form encoding', async () => {
      const r = await http.post(api('/oauth/token')).type('form')
        .send({ grant_type: 'password', tenant: A.slug, username: A.email, password: PW });
      expect(r.status).toBe(200);
      expect(r.body.token_type).toBe('Bearer');
      expect((await http.get(api('/auth/me')).set('Authorization', `Bearer ${r.body.access_token}`)).status).toBe(200);
    });
    it('change-password signs the user out everywhere', async () => {
      const org = await register('pw');
      const login = await http.post(api('/auth/login')).send({ tenant: org.slug, email: org.email, password: PW });
      const ch = await http.post(api('/auth/change-password')).set(auth({ token: login.body.accessToken }))
        .send({ currentPassword: PW, newPassword: 'AnotherSecret456' });
      expect(ch.status).toBe(204);
      expect((await http.post(api('/auth/refresh')).send({ refreshToken: login.body.refreshToken })).status).toBe(401);
      expect((await http.post(api('/auth/login')).send({ tenant: org.slug, email: org.email, password: 'AnotherSecret456' })).status).toBe(200);
    });
  });

  // ------------------------------------------------------------------ RBAC
  describe('RBAC', () => {
    let staff: { token: string; id: string };
    it('seeds default roles per tenant', async () => {
      const r = await http.get(api('/roles')).set(auth(A));
      expect(r.body.map((x: any) => x.name).sort()).toEqual(['Admin', 'Staff', 'Technician', 'Viewer']);
    });
    it('Staff can read but not manage', async () => {
      const roles = (await http.get(api('/roles')).set(auth(A))).body;
      const staffRole = roles.find((x: any) => x.name === 'Staff');
      const email = `staff-${uniq()}@a.test`;
      const created = await http.post(api('/users')).set(auth(A)).send({ email, fullName: 'Stan Staff', password: PW, roleIds: [staffRole.id] });
      expect(created.status).toBe(201);
      const login = await http.post(api('/auth/login')).send({ tenant: A.slug, email, password: PW });
      staff = { token: login.body.accessToken, id: created.body.id };
      expect((await http.get(api('/assets')).set(auth(staff))).status).toBe(200);
      const denied = await http.post(api('/asset-types')).set(auth(staff)).send({ name: 'X' });
      expect(denied.status).toBe(403);
      expect((await http.get(api('/audit-logs')).set(auth(staff))).status).toBe(403);
      expect((await http.get(api('/users')).set(auth(staff))).status).toBe(403);
    });
    it('role changes apply immediately; deactivated users are locked out', async () => {
      const r = await http.patch(api(`/users/${staff.id}`)).set(auth(A)).send({ isActive: false });
      expect(r.status).toBe(200);
      expect((await http.get(api('/assets')).set(auth(staff))).status).toBe(401);
    });
    it('prevents privilege escalation via roles', async () => {
      const mgr = await http.post(api('/roles')).set(auth(A)).send({ name: 'Role Manager', permissions: ['role:manage', 'user:manage', 'role:read'] });
      expect(mgr.status).toBe(201);
      const email = `mgr-${uniq()}@a.test`;
      await http.post(api('/users')).set(auth(A)).send({ email, fullName: 'Mgr', password: PW, roleIds: [mgr.body.id] });
      const login = await http.post(api('/auth/login')).send({ tenant: A.slug, email, password: PW });
      const m = { token: login.body.accessToken };
      expect((await http.post(api('/roles')).set(auth(m)).send({ name: 'Sneaky', permissions: ['asset:delete'] })).status).toBe(403);
      expect((await http.post(api('/roles')).set(auth(m)).send({ name: 'Sneaky2', permissions: ['*'] })).status).toBe(403);
      const adminRole = (await http.get(api('/roles')).set(auth(A))).body.find((x: any) => x.name === 'Admin');
      expect((await http.post(api('/users')).set(auth(m)).send({ email: `e-${uniq()}@a.test`, fullName: 'E', password: PW, roleIds: [adminRole.id] })).status).toBe(403);
      expect((await http.patch(api(`/roles/${adminRole.id}`)).set(auth(A)).send({ permissions: [] })).status).toBe(403);
    });
    it('rejects unknown permission codes', async () => {
      const r = await http.post(api('/roles')).set(auth(A)).send({ name: 'Bad', permissions: ['nope:nope'] });
      expect(r.status).toBe(400);
    });
    it('keeps at least one active administrator', async () => {
      const r = await http.patch(api(`/users/${A.adminId}`)).set(auth(A)).send({ isActive: false });
      expect(r.status).toBe(400); // cannot deactivate yourself
      const roles = (await http.get(api('/roles')).set(auth(A))).body;
      const viewer = roles.find((x: any) => x.name === 'Viewer');
      const r2 = await http.patch(api(`/users/${A.adminId}`)).set(auth(A)).send({ roleIds: [viewer.id] });
      expect(r2.status).toBe(409);
    });
    it('cannot delete a role that is in use or a system role', async () => {
      const roles = (await http.get(api('/roles')).set(auth(A))).body;
      const staffRole = roles.find((x: any) => x.name === 'Staff');
      expect((await http.delete(api(`/roles/${staffRole.id}`)).set(auth(A))).status).toBe(403);
    });
  });

  // ------------------------------------------------------------------ invitations
  describe('invitations', () => {
    it('invite -> accept -> login with assigned role', async () => {
      const roles = (await http.get(api('/roles')).set(auth(A))).body;
      const tech = roles.find((x: any) => x.name === 'Technician');
      const email = `tech-${uniq()}@a.test`;
      const inv = await http.post(api('/invitations')).set(auth(A)).send({ email, roleIds: [tech.id] });
      expect(inv.status).toBe(201);
      expect(inv.body.invitationToken).toBeDefined();
      const bad = await http.post(api('/auth/accept-invitation')).send({ token: inv.body.invitationToken + 'x', fullName: 'T', password: PW });
      expect(bad.status).toBe(400);
      const ok = await http.post(api('/auth/accept-invitation')).send({ token: inv.body.invitationToken, fullName: 'Tina Tech', password: PW });
      expect(ok.status).toBe(201);
      expect(ok.body.user.roles).toEqual(['Technician']);
      const again = await http.post(api('/auth/accept-invitation')).send({ token: inv.body.invitationToken, fullName: 'T', password: PW });
      expect(again.status).toBe(400); // single use
    });
  });

  // ------------------------------------------------------------------ locations / asset types / assets
  describe('locations, asset types and assets', () => {
    let campus: string, building: string, room: string, typeId: string, assetId: string, assetTag: string;

    it('builds a hierarchy of any depth, prevents cycles', async () => {
      const mk = async (name: string, parentId?: string, kind?: string) =>
        (await http.post(api('/locations')).set(auth(A)).send({ name, parentId, kind })).body.id as string;
      campus = await mk('Main Campus', undefined, 'Campus');
      building = await mk('Engineering', campus, 'Building');
      room = await mk('Room B2', building, 'Room');
      const tree = await http.get(api('/locations/tree')).set(auth(A));
      expect(tree.body[0].children[0].children[0].name).toBe('Room B2');
      const path = await http.get(api(`/locations/${room}/path`)).set(auth(A));
      expect(path.body.map((x: any) => x.name)).toEqual(['Main Campus', 'Engineering', 'Room B2']);
      expect((await http.patch(api(`/locations/${campus}`)).set(auth(A)).send({ parentId: room })).status).toBe(400);
      expect((await http.delete(api(`/locations/${campus}`)).set(auth(A))).status).toBe(409);
      expect((await http.post(api('/locations')).set(auth(A)).send({ name: 'Engineering', parentId: campus })).status).toBe(409); // sibling name
    });

    it('validates custom fields against the type JSON Schema', async () => {
      const t = await http.post(api('/asset-types')).set(auth(A)).send({
        name: 'Projector',
        fieldSchema: { type: 'object', properties: { lumens: { type: 'integer', minimum: 100 }, os: { type: 'string' } }, required: ['lumens'], additionalProperties: false },
      });
      expect(t.status).toBe(201);
      typeId = t.body.id;
      expect((await http.post(api('/asset-types')).set(auth(A)).send({ name: 'Broken', fieldSchema: { type: 'object', properties: { x: { type: 'nonsense' } } } })).status).toBe(400);

      const bad = await http.post(api('/assets')).set(auth(A)).send({ name: 'P-bad', assetTypeId: typeId, customFields: { lumens: 5, color: 'red' } });
      expect(bad.status).toBe(400);
      expect(JSON.stringify(bad.body.message)).toMatch(/lumens/);

      const ok = await http.post(api('/assets')).set(auth(A)).send({ name: 'Epson 1', assetTypeId: typeId, locationId: room, customFields: { lumens: 3000, os: 'Linux' } });
      expect(ok.status).toBe(201);
      assetId = ok.body.id;
      assetTag = ok.body.assetTag;
      expect(assetTag).toMatch(/^AST-[A-Z0-9]{6}$/);
      expect(ok.body.locationPath).toEqual(['Main Campus', 'Engineering', 'Room B2']);
    });

    it('rejects a schema change that would invalidate existing assets', async () => {
      const r = await http.patch(api(`/asset-types/${typeId}`)).set(auth(A)).send({
        fieldSchema: { type: 'object', properties: { lumens: { type: 'integer', minimum: 5000 } } },
      });
      expect(r.status).toBe(409);
    });

    it('searches by text, status, location subtree and custom-field containment', async () => {
      await http.post(api('/assets')).set(auth(A)).send({ name: 'Epson 2', assetTypeId: typeId, customFields: { lumens: 4000, os: 'Windows' } });
      const byBuilding = await http.get(api(`/assets?locationId=${building}`)).set(auth(A));
      expect(byBuilding.body.meta.total).toBe(1);
      expect((await http.get(api(`/assets?locationId=${building}&includeDescendants=false`)).set(auth(A))).body.meta.total).toBe(0);
      const cf = await http.get(api('/assets')).query({ customFields: JSON.stringify({ os: 'Windows' }) }).set(auth(A));
      expect(cf.body.data.map((a: any) => a.name)).toEqual(['Epson 2']);
      expect((await http.get(api('/assets?q=epson')).set(auth(A))).body.meta.total).toBe(2);
      expect((await http.get(api('/assets?q=%25')).set(auth(A))).body.meta.total).toBe(0); // wildcard is escaped
      expect((await http.get(api('/assets?status=retired')).set(auth(A))).body.meta.total).toBe(0);
      expect((await http.get(api('/assets?sortBy=createdAt&order=desc&limit=1')).set(auth(A))).body.data).toHaveLength(1);
      expect((await http.get(api('/assets?limit=500')).set(auth(A))).status).toBe(400);
    });

    it('looks assets up by tag (QR scan) and by id', async () => {
      const r = await http.get(api(`/assets/lookup/${assetTag}`)).set(auth(A));
      expect(r.status).toBe(200);
      expect(r.body.id).toBe(assetId);
      expect((await http.get(api('/assets/lookup/NOPE')).set(auth(A))).status).toBe(404);
    });

    it('moves assets, changes status and records history in the audit trail', async () => {
      expect((await http.post(api(`/assets/${assetId}/move`)).set(auth(A)).send({ locationId: building })).status).toBe(200);
      expect((await http.post(api(`/assets/${assetId}/status`)).set(auth(A)).send({ status: 'under_maintenance' })).body.status).toBe('under_maintenance');
      expect((await http.post(api(`/assets/${assetId}/status`)).set(auth(A)).send({ status: 'broken' })).status).toBe(400);
      const h = await http.get(api(`/assets/${assetId}/history`)).set(auth(A));
      const actions = h.body.data.map((x: any) => x.action);
      expect(actions).toEqual(['UPDATE', 'UPDATE', 'INSERT']);
      expect(h.body.data[0].changedFields).toEqual(['status']);
      expect(h.body.data[1].changedFields).toEqual(['location_id']);
      expect(h.body.data[0].actorType).toBe('user');
      expect(h.body.data[0].actorId).toBe(A.adminId);
    });

    it('blocks deleting a location that still holds assets / a type that is in use', async () => {
      expect((await http.delete(api(`/locations/${building}`)).set(auth(A))).status).toBe(409);
      expect((await http.delete(api(`/asset-types/${typeId}`)).set(auth(A))).status).toBe(409);
    });
  });

  // ------------------------------------------------------------------ API keys
  describe('API keys', () => {
    it('scoped key authenticates, is limited to its scopes, and can be revoked', async () => {
      const k = await http.post(api('/api-keys')).set(auth(A)).send({ name: 'reader', scopes: ['asset:read'] });
      expect(k.status).toBe(201);
      expect(k.body.key).toMatch(/^ifk_[0-9a-f]{32}_/);
      expect(k.body.keyHash).toBeUndefined();
      const key = k.body.key;
      expect((await http.get(api('/assets')).set('X-API-Key', key)).status).toBe(200);
      expect((await http.post(api('/assets')).set('X-API-Key', key).send({})).status).toBe(403);
      expect((await http.get(api('/audit-logs')).set('X-API-Key', key)).status).toBe(403);
      // never listed with the secret
      const list = await http.get(api('/api-keys')).set(auth(A));
      expect(JSON.stringify(list.body)).not.toContain(key);
      // OAuth2 client_credentials
      const tok = await http.post(api('/oauth/token')).type('form').send({ grant_type: 'client_credentials', client_secret: key });
      expect(tok.status).toBe(200);
      expect(tok.body.scope).toBe('asset:read');
      expect((await http.get(api('/assets')).set('Authorization', `Bearer ${tok.body.access_token}`)).status).toBe(200);
      expect((await http.get(api('/audit-logs')).set('Authorization', `Bearer ${tok.body.access_token}`)).status).toBe(403);
      // revoke => immediate effect, including already-issued tokens
      expect((await http.delete(api(`/api-keys/${k.body.id}`)).set(auth(A))).status).toBe(204);
      expect((await http.get(api('/assets')).set('X-API-Key', key)).status).toBe(401);
      expect((await http.get(api('/assets')).set('Authorization', `Bearer ${tok.body.access_token}`)).status).toBe(401);
    });
    it('cannot mint scopes the creator does not hold, or wildcard keys', async () => {
      expect((await http.post(api('/api-keys')).set(auth(A)).send({ name: 'w', scopes: ['*'] })).status).toBe(400);
      expect((await http.post(api('/api-keys')).set(auth(A)).send({ name: 'w', scopes: ['bogus:thing'] })).status).toBe(400);
    });
    it('enforces a per-key rate limit', async () => {
      const k = await http.post(api('/api-keys')).set(auth(A)).send({ name: 'slow', scopes: ['asset:read'], rateLimitPerMinute: 3 });
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push((await http.get(api('/assets')).set('X-API-Key', k.body.key)).status);
      expect(codes).toEqual([200, 200, 200, 429, 429]);
    });
    it('rejects malformed keys and keys of another tenant', async () => {
      expect((await http.get(api('/assets')).set('X-API-Key', 'garbage')).status).toBe(401);
      const k = await http.post(api('/api-keys')).set(auth(A)).send({ name: 'a-key', scopes: ['asset:read'] });
      // swap the tenant part for B's: hash lookup happens inside B's tenant => not found
      const forged = k.body.key.replace(A.tenantId.replace(/-/g, ''), B.tenantId.replace(/-/g, ''));
      expect((await http.get(api('/assets')).set('X-API-Key', forged)).status).toBe(401);
    });
  });

  // ------------------------------------------------------------------ tenant isolation
  describe('tenant isolation (Row-Level Security)', () => {
    let aAsset: string, aLocation: string, aType: string;
    beforeAll(async () => {
      aLocation = (await http.post(api('/locations')).set(auth(A)).send({ name: `Iso-${uniq()}` })).body.id;
      aType = (await http.post(api('/asset-types')).set(auth(A)).send({ name: `IsoType-${uniq()}` })).body.id;
      aAsset = (await http.post(api('/assets')).set(auth(A)).send({ name: 'Secret', assetTypeId: aType, locationId: aLocation })).body.id;
    });

    it('B sees none of A\'s data through any endpoint', async () => {
      expect((await http.get(api('/assets')).set(auth(B))).body.meta.total).toBe(0);
      expect((await http.get(api('/locations')).set(auth(B))).body.meta.total).toBe(0);
      expect((await http.get(api('/asset-types')).set(auth(B))).body.meta.total).toBe(0);
      expect((await http.get(api(`/assets/${aAsset}`)).set(auth(B))).status).toBe(404);
      expect((await http.get(api(`/locations/${aLocation}`)).set(auth(B))).status).toBe(404);
      expect((await http.patch(api(`/assets/${aAsset}`)).set(auth(B)).send({ name: 'pwned' })).status).toBe(404);
      expect((await http.delete(api(`/assets/${aAsset}`)).set(auth(B))).status).toBe(404);
      expect((await http.get(api(`/assets/${aAsset}/history`)).set(auth(B))).body.meta.total).toBe(0);
      const users = (await http.get(api('/users')).set(auth(B))).body.data;
      expect(users.every((u: any) => u.email.endsWith(`${B.slug}.test`))).toBe(true);
      const audit = (await http.get(api('/audit-logs?limit=100')).set(auth(B))).body.data;
      expect(audit.length).toBeGreaterThan(0);
      expect(audit.some((e: any) => e.entityId === aAsset)).toBe(false);
    });

    it('B cannot reference A\'s rows when creating its own', async () => {
      expect((await http.post(api('/assets')).set(auth(B)).send({ name: 'x', assetTypeId: aType })).status).toBe(400);
      expect((await http.post(api('/locations')).set(auth(B)).send({ name: 'x', parentId: aLocation })).status).toBe(400);
      expect((await http.patch(api(`/users/${A.adminId}`)).set(auth(B)).send({ fullName: 'pwned' })).status).toBe(404);
    });

    it('the database itself enforces isolation (raw SQL as the API role)', async () => {
      const c = new Client({ connectionString: process.env.DATABASE_URL });
      await c.connect();
      try {
        // no tenant context => fail closed
        expect((await c.query('SELECT count(*)::int AS n FROM assets')).rows[0].n).toBe(0);
        expect((await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(0);
        expect((await c.query('SELECT count(*)::int AS n FROM audit_logs')).rows[0].n).toBe(0);
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [B.tenantId]);
        expect((await c.query('SELECT count(*)::int AS n FROM assets')).rows[0].n).toBe(0);
        expect((await c.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBeGreaterThan(0);
        // cannot write into another tenant even with a crafted statement
        await expect(c.query(`INSERT INTO locations (tenant_id, name) VALUES ($1, 'evil')`, [A.tenantId])).rejects.toThrow(/row-level security/);
        await c.query('ROLLBACK');
        // composite FK: B row cannot point at A's location even bypassing app checks
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [B.tenantId]);
        await expect(c.query(`INSERT INTO locations (name, parent_id) VALUES ('x', $1)`, [aLocation])).rejects.toThrow(/foreign key/);
        await c.query('ROLLBACK');
        // UPDATE/DELETE of another tenant's rows affects nothing
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [B.tenantId]);
        expect((await c.query(`UPDATE assets SET name = 'pwned' WHERE id = $1`, [aAsset])).rowCount).toBe(0);
        expect((await c.query(`DELETE FROM assets WHERE id = $1`, [aAsset])).rowCount).toBe(0);
        await c.query('ROLLBACK');
      } finally {
        await c.end();
      }
    });

    it('audit log is append-only for the API role', async () => {
      const c = new Client({ connectionString: process.env.DATABASE_URL });
      await c.connect();
      try {
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
        await expect(c.query(`UPDATE audit_logs SET action = 'X'`)).rejects.toThrow(/permission denied/);
        await c.query('ROLLBACK');
        await c.query('BEGIN');
        await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [A.tenantId]);
        await expect(c.query(`DELETE FROM audit_logs`)).rejects.toThrow(/permission denied/);
        await c.query('ROLLBACK');
      } finally {
        await c.end();
      }
    });

    it('every table with a tenant_id column has RLS enabled (guards other members\' future tables)', async () => {
      const owner = new Client({ connectionString: process.env.MIGRATION_DATABASE_URL });
      await owner.connect();
      const r = await owner.query(`
        SELECT c.relname FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
         WHERE c.relkind = 'r' AND c.relrowsecurity = false
           AND EXISTS (SELECT 1 FROM information_schema.columns col
                        WHERE col.table_schema = 'public' AND col.table_name = c.relname AND col.column_name = 'tenant_id')`);
      await owner.end();
      expect(r.rows.map((x) => x.relname)).toEqual([]);
    });

    it('API role is not a superuser and cannot bypass RLS', async () => {
      const c = new Client({ connectionString: process.env.DATABASE_URL });
      await c.connect();
      const r = await c.query(`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
      await c.end();
      expect(r.rows[0]).toEqual({ rolsuper: false, rolbypassrls: false });
    });
  });

  // ------------------------------------------------------------------ audit
  describe('audit logging', () => {
    it('records auth events and redacts secrets', async () => {
      const r = await http.get(api('/audit-logs?action=LOGIN&limit=5')).set(auth(A));
      expect(r.body.data.length).toBeGreaterThan(0);
      const users = await http.get(api('/audit-logs?entityTable=users&action=INSERT&limit=50')).set(auth(A));
      expect(JSON.stringify(users.body)).not.toMatch(/password_hash|\$2[aby]\$/);
    });
    it('records tenant settings changes', async () => {
      const r = await http.patch(api('/tenant')).set(auth(A)).send({ settings: { timezone: 'Asia/Colombo' } });
      expect(r.status).toBe(200);
      expect(r.body.settings.timezone).toBe('Asia/Colombo');
      const a = await http.get(api('/audit-logs?entityTable=tenants&limit=5')).set(auth(A));
      expect(a.body.data[0].changedFields).toEqual(['settings']);
    });
  });
});
