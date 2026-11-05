-- =============================================================================
-- 001_init.sql  -  InfraCore core schema (Member 1)
--
-- Multi-tenancy model
--   * Every tenant-owned table has  tenant_id uuid NOT NULL DEFAULT current_tenant_id()
--   * Row-Level Security (RLS) restricts every statement to the tenant stored in the
--     transaction-local setting  app.tenant_id  (set by the API for every request).
--   * No setting => current_tenant_id() is NULL => no rows visible, no rows writable
--     (fail-closed).
--   * Cross-table references are COMPOSITE (id, tenant_id) foreign keys, so a row can
--     never point at another tenant's row even if application code is buggy.
--   * The API connects as a NON-superuser role (see migrate.ts), so RLS is enforced.
--
-- Other members: to add a tenant-owned table in a later migration, create it with a
-- tenant_id column and then call:   SELECT app_enable_tenant_isolation('my_table');
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Session helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION current_actor_id() RETURNS uuid
LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- ---------------------------------------------------------------------------
-- tenants
-- ---------------------------------------------------------------------------
CREATE TABLE tenants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text        NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  slug        text        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  template    text,                                   -- set by the template engine (Member 3)
  settings    jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object'),
  is_active   boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Tenant lookup by slug is needed BEFORE a tenant context exists (login screen).
-- It is exposed through a narrow SECURITY DEFINER function instead of opening the table.
CREATE OR REPLACE FUNCTION resolve_tenant(p_slug text)
RETURNS TABLE (id uuid, name text, slug text, is_active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT t.id, t.name, t.slug, t.is_active FROM tenants t WHERE t.slug = lower(p_slug) $$;

ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_select ON tenants FOR SELECT USING (id = current_tenant_id());
CREATE POLICY tenant_update ON tenants FOR UPDATE USING (id = current_tenant_id()) WITH CHECK (id = current_tenant_id());
-- Registration: the API sets app.tenant_id to the NEW id first, then inserts.
CREATE POLICY tenant_insert ON tenants FOR INSERT WITH CHECK (id = current_tenant_id());

-- ---------------------------------------------------------------------------
-- users, roles, user_roles, invitations, refresh_tokens, api_keys
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  email         text NOT NULL CHECK (email = lower(btrim(email)) AND position('@' IN email) > 1),
  full_name     text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 120),
  password_hash text NOT NULL,
  is_active     boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  UNIQUE (tenant_id, email)
);

CREATE TABLE roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 60),
  description text,
  permissions text[] NOT NULL DEFAULT '{}',
  is_system   boolean NOT NULL DEFAULT false,         -- system roles cannot be deleted
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)
);
CREATE UNIQUE INDEX roles_tenant_name_uq ON roles (tenant_id, lower(name));

CREATE TABLE user_roles (
  tenant_id uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  user_id   uuid NOT NULL,
  role_id   uuid NOT NULL,
  PRIMARY KEY (user_id, role_id),
  FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id) ON DELETE CASCADE,
  FOREIGN KEY (role_id, tenant_id) REFERENCES roles (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX user_roles_role_idx ON user_roles (role_id);

CREATE TABLE invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  email       text NOT NULL CHECK (email = lower(btrim(email))),
  role_ids    uuid[] NOT NULL DEFAULT '{}',
  token_hash  text NOT NULL,
  invited_by  uuid,
  expires_at  timestamptz NOT NULL,
  accepted_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (invited_by, tenant_id) REFERENCES users (id, tenant_id) ON DELETE SET NULL (invited_by)
);
CREATE UNIQUE INDEX invitations_token_uq ON invitations (token_hash);
CREATE INDEX invitations_tenant_email_idx ON invitations (tenant_id, email);

CREATE TABLE refresh_tokens (
  id          uuid PRIMARY KEY,                       -- the JWT "jti"
  tenant_id   uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  replaced_by uuid,
  user_agent  text,
  ip          text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, tenant_id) REFERENCES users (id, tenant_id) ON DELETE CASCADE
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (tenant_id, user_id);

CREATE TABLE api_keys (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id             uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  name                  text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  key_prefix            text NOT NULL,                -- first characters, safe to display
  key_hash              text NOT NULL,                -- sha256 of the full key; the key itself is never stored
  scopes                text[] NOT NULL DEFAULT '{}',
  rate_limit_per_minute integer NOT NULL DEFAULT 600 CHECK (rate_limit_per_minute BETWEEN 1 AND 100000),
  created_by            uuid,
  expires_at            timestamptz,
  last_used_at          timestamptz,
  revoked_at            timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (created_by, tenant_id) REFERENCES users (id, tenant_id) ON DELETE SET NULL (created_by)
);
CREATE UNIQUE INDEX api_keys_hash_uq ON api_keys (key_hash);

-- ---------------------------------------------------------------------------
-- locations (hierarchy of any depth)
-- ---------------------------------------------------------------------------
CREATE TABLE locations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  parent_id     uuid,
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  kind          text,                                  -- free label, e.g. Campus / Building / Room / Rack
  code          text,
  description   text,
  attributes    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(attributes) = 'object'),
  is_reservable boolean NOT NULL DEFAULT false,        -- rooms/halls that can be booked (Member 3)
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  CHECK (parent_id IS NULL OR parent_id <> id),
  FOREIGN KEY (parent_id, tenant_id) REFERENCES locations (id, tenant_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX locations_sibling_name_uq
  ON locations (tenant_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
CREATE INDEX locations_parent_idx ON locations (tenant_id, parent_id);

-- ---------------------------------------------------------------------------
-- asset_types (+ JSON Schema for custom fields) and assets
-- ---------------------------------------------------------------------------
CREATE TABLE asset_types (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  category      text,
  description   text,
  field_schema  jsonb NOT NULL DEFAULT '{"type":"object","properties":{}}'::jsonb
                CHECK (jsonb_typeof(field_schema) = 'object'),
  is_reservable boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id)
);
CREATE UNIQUE INDEX asset_types_name_uq ON asset_types (tenant_id, lower(name));

CREATE TABLE assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  asset_tag     text NOT NULL CHECK (length(btrim(asset_tag)) BETWEEN 1 AND 64),
  name          text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  asset_type_id uuid NOT NULL,
  location_id   uuid,
  status        text NOT NULL DEFAULT 'available'
                CHECK (status IN ('available','in_use','under_maintenance','retired')),
  serial_number text,
  description   text,
  custom_fields jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(custom_fields) = 'object'),
  created_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  UNIQUE (tenant_id, asset_tag),
  FOREIGN KEY (asset_type_id, tenant_id) REFERENCES asset_types (id, tenant_id) ON DELETE RESTRICT,
  FOREIGN KEY (location_id, tenant_id)   REFERENCES locations (id, tenant_id)   ON DELETE SET NULL (location_id),
  FOREIGN KEY (created_by, tenant_id)    REFERENCES users (id, tenant_id)       ON DELETE SET NULL (created_by)
);
CREATE INDEX assets_type_idx     ON assets (tenant_id, asset_type_id);
CREATE INDEX assets_location_idx ON assets (tenant_id, location_id);
CREATE INDEX assets_status_idx   ON assets (tenant_id, status);
CREATE INDEX assets_name_idx     ON assets (tenant_id, lower(name));
CREATE INDEX assets_custom_gin   ON assets USING gin (custom_fields jsonb_path_ops);

-- ---------------------------------------------------------------------------
-- reservations & maintenance_tickets: schema only.
-- Workflow / conflict-detection logic and endpoints belong to Member 3.
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE reservations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id       uuid,
  location_id    uuid,
  requested_by   uuid NOT NULL,
  approved_by    uuid,
  title          text NOT NULL,
  notes          text,
  start_at       timestamptz NOT NULL,
  end_at         timestamptz NOT NULL,
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','approved','rejected','cancelled','checked_out','completed')),
  checked_out_at timestamptz,
  checked_in_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  CHECK (end_at > start_at),
  CHECK (num_nonnulls(asset_id, location_id) = 1),     -- books EITHER an asset OR a location (room)
  FOREIGN KEY (asset_id, tenant_id)     REFERENCES assets (id, tenant_id)    ON DELETE RESTRICT,
  FOREIGN KEY (location_id, tenant_id)  REFERENCES locations (id, tenant_id) ON DELETE RESTRICT,
  FOREIGN KEY (requested_by, tenant_id) REFERENCES users (id, tenant_id)     ON DELETE RESTRICT,
  FOREIGN KEY (approved_by, tenant_id)  REFERENCES users (id, tenant_id)     ON DELETE SET NULL (approved_by),
  -- Database-level double-booking guard (safety net under Member 3's transactional logic)
  CONSTRAINT reservations_no_asset_overlap EXCLUDE USING gist (
    tenant_id WITH =, asset_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
    WHERE (asset_id IS NOT NULL AND status IN ('pending','approved','checked_out')),
  CONSTRAINT reservations_no_location_overlap EXCLUDE USING gist (
    tenant_id WITH =, location_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
    WHERE (location_id IS NOT NULL AND status IN ('pending','approved','checked_out'))
);
CREATE INDEX reservations_user_idx ON reservations (tenant_id, requested_by);

CREATE TABLE maintenance_tickets (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id         uuid NOT NULL,
  title            text NOT NULL,
  description      text,
  priority         text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
  status           text NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','assigned','in_progress','resolved','closed')),
  reported_by      uuid NOT NULL,
  assigned_to      uuid,
  due_date         date,
  resolution_notes text,
  resolved_at      timestamptz,
  attachments      jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(attachments) = 'array'),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, tenant_id),
  FOREIGN KEY (asset_id, tenant_id)    REFERENCES assets (id, tenant_id) ON DELETE RESTRICT,
  FOREIGN KEY (reported_by, tenant_id) REFERENCES users (id, tenant_id)  ON DELETE RESTRICT,
  FOREIGN KEY (assigned_to, tenant_id) REFERENCES users (id, tenant_id)  ON DELETE SET NULL (assigned_to)
);
CREATE INDEX maintenance_asset_idx  ON maintenance_tickets (tenant_id, asset_id);
CREATE INDEX maintenance_status_idx ON maintenance_tickets (tenant_id, status);

-- ---------------------------------------------------------------------------
-- audit_logs (append-only: the API role gets SELECT + INSERT only, see migrate.ts)
-- ---------------------------------------------------------------------------
CREATE TABLE audit_logs (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id      uuid NOT NULL DEFAULT current_tenant_id() REFERENCES tenants(id) ON DELETE CASCADE,
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  actor_type     text NOT NULL DEFAULT 'system' CHECK (actor_type IN ('user','api_key','system')),
  actor_id       uuid,
  action         text NOT NULL,                        -- INSERT / UPDATE / DELETE / LOGIN / ...
  entity_table   text,
  entity_id      uuid,
  old_data       jsonb,
  new_data       jsonb,
  changed_fields text[],
  request_id     text,
  ip             text
);
CREATE INDEX audit_tenant_time_idx   ON audit_logs (tenant_id, occurred_at DESC);
CREATE INDEX audit_tenant_entity_idx ON audit_logs (tenant_id, entity_table, entity_id, occurred_at DESC);
CREATE INDEX audit_tenant_actor_idx  ON audit_logs (tenant_id, actor_id, occurred_at DESC);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON audit_logs FOR SELECT USING (tenant_id = current_tenant_id());
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (tenant_id = current_tenant_id());

-- ---------------------------------------------------------------------------
-- Generic audit trigger: records who changed what and when, with before/after.
-- Actor identity comes from transaction-local settings set by the API.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION audit_row_change() RETURNS trigger
LANGUAGE plpgsql AS
$$
DECLARE
  v_old     jsonb;
  v_new     jsonb;
  v_changed text[];
  v_row     jsonb;
  v_redact  text[] := ARRAY['password_hash', 'key_hash', 'token_hash'];
  v_ignore  text[] := ARRAY['updated_at', 'last_used_at', 'last_login_at'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_new := to_jsonb(NEW); v_row := v_new;
  ELSIF TG_OP = 'DELETE' THEN
    v_old := to_jsonb(OLD); v_row := v_old;
  ELSE
    v_old := to_jsonb(OLD); v_new := to_jsonb(NEW); v_row := v_new;
    SELECT array_agg(n.key ORDER BY n.key) INTO v_changed
      FROM jsonb_each(v_new) n
     WHERE v_old -> n.key IS DISTINCT FROM n.value
       AND n.key <> ALL (v_ignore);
    IF v_changed IS NULL THEN            -- only noise columns changed: do not log
      RETURN NEW;
    END IF;
  END IF;

  INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, entity_table, entity_id,
                          old_data, new_data, changed_fields, request_id, ip)
  VALUES ((v_row ->> 'tenant_id')::uuid,
          COALESCE(NULLIF(current_setting('app.actor_type', true), ''), 'system'),
          current_actor_id(),
          TG_OP,
          TG_TABLE_NAME,
          COALESCE(v_row ->> 'id', v_row ->> 'user_id')::uuid,
          v_old - v_redact,
          v_new - v_redact,
          v_changed,
          NULLIF(current_setting('app.request_id', true), ''),
          NULLIF(current_setting('app.ip', true), ''));

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Helper for any migration that adds a tenant-owned table (all members use this)
--   p_table must already have a tenant_id uuid NOT NULL column.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_enable_tenant_isolation(p_table regclass, p_audit boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql AS
$$
BEGIN
  EXECUTE format('ALTER TABLE %s ALTER COLUMN tenant_id SET DEFAULT current_tenant_id()', p_table);
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', p_table);
  EXECUTE format('CREATE POLICY tenant_isolation ON %s USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())', p_table);
  IF p_audit THEN
    EXECUTE format('DROP TRIGGER IF EXISTS audit_row_change ON %s', p_table);
    EXECUTE format('CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION audit_row_change()', p_table);
  END IF;
END;
$$;

SELECT app_enable_tenant_isolation('users');
SELECT app_enable_tenant_isolation('roles');
SELECT app_enable_tenant_isolation('user_roles');
SELECT app_enable_tenant_isolation('invitations');
SELECT app_enable_tenant_isolation('refresh_tokens', false);   -- high-volume, not audited
SELECT app_enable_tenant_isolation('api_keys');
SELECT app_enable_tenant_isolation('locations');
SELECT app_enable_tenant_isolation('asset_types');
SELECT app_enable_tenant_isolation('assets');
SELECT app_enable_tenant_isolation('reservations');
SELECT app_enable_tenant_isolation('maintenance_tickets');

-- tenants has its own policies above; audit it too (entity id is tenants.id, tenant_id derived)
CREATE OR REPLACE FUNCTION audit_tenant_change() RETURNS trigger LANGUAGE plpgsql AS
$$
DECLARE v_changed text[];
BEGIN
  SELECT array_agg(n.key ORDER BY n.key) INTO v_changed
    FROM jsonb_each(to_jsonb(NEW)) n
   WHERE to_jsonb(OLD) -> n.key IS DISTINCT FROM n.value AND n.key <> 'updated_at';
  IF v_changed IS NULL THEN RETURN NEW; END IF;
  INSERT INTO audit_logs (tenant_id, actor_type, actor_id, action, entity_table, entity_id,
                          old_data, new_data, changed_fields, request_id, ip)
  VALUES (NEW.id, COALESCE(NULLIF(current_setting('app.actor_type', true), ''), 'system'),
          current_actor_id(), 'UPDATE', 'tenants', NEW.id, to_jsonb(OLD), to_jsonb(NEW), v_changed,
          NULLIF(current_setting('app.request_id', true), ''), NULLIF(current_setting('app.ip', true), ''));
  RETURN NEW;
END;
$$;
CREATE TRIGGER audit_tenant_change AFTER UPDATE ON tenants
  FOR EACH ROW EXECUTE FUNCTION audit_tenant_change();
