-- Application role: what the API's login role inherits. No BYPASSRLS, owns no tables.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'foroz_app') THEN
    CREATE ROLE foroz_app NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO foroz_app;
--> statement-breakpoint

-- Tenant context helpers. Empty or unset means "no tenant" (null), which matches no rows.
CREATE OR REPLACE FUNCTION app_org_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint

-- Global identity tables: no RLS, but the app cannot delete identities.
GRANT SELECT, INSERT, UPDATE ON users, login_codes, sessions TO foroz_app;
--> statement-breakpoint
GRANT SELECT ON platform_admins TO foroz_app;
--> statement-breakpoint
-- Organizations are created only by platform-operator tools (admin role).
GRANT SELECT ON organizations TO foroz_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON memberships, role_assignments TO foroz_app;
--> statement-breakpoint
-- Audit log is append-only for the app.
GRANT SELECT, INSERT ON audit_logs TO foroz_app;
--> statement-breakpoint
-- The API only enqueues; the worker role (later) reads and marks processed.
GRANT INSERT ON outbox_events TO foroz_app;
--> statement-breakpoint

-- Row-level security. A user also sees their own memberships and roles in other
-- organizations (needed for /me), but can only write inside the current tenant.
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON memberships
  USING (organization_id = app_org_id() OR user_id = app_user_id())
  WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
ALTER TABLE role_assignments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON role_assignments
  USING (organization_id = app_org_id() OR user_id = app_user_id())
  WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON audit_logs
  USING (organization_id = app_org_id())
  WITH CHECK (organization_id = app_org_id());
