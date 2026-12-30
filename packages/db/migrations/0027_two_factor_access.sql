-- Two-factor sign-in. These tables belong to a user, not a tenant (like users and
-- sessions), so they have no organization_id and no row-level security; the API
-- reaches them only for the signed-in user.
GRANT SELECT, INSERT, UPDATE, DELETE ON user_totp TO foroz_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON user_recovery_codes TO foroz_app;
--> statement-breakpoint
GRANT UPDATE (used_at) ON user_recovery_codes TO foroz_app;
--> statement-breakpoint
-- Does the signed-in user (app.user_id) hold any of these roles in an active
-- organization where they are an active member? Answers only yes or no, so the
-- sign-in flow can ask for a second factor before the person opens any tenant.
CREATE OR REPLACE FUNCTION my_roles_include(wanted tenant_role[])
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT app_user_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM role_assignments r
    JOIN memberships m ON m.organization_id = r.organization_id AND m.user_id = r.user_id AND m.status = 'active'
    JOIN organizations o ON o.id = r.organization_id AND o.status = 'active'
    WHERE r.user_id = app_user_id() AND r.role = ANY (wanted)
  )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION my_roles_include(tenant_role[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION my_roles_include(tenant_role[]) TO foroz_app;
