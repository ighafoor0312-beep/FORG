-- The participant portal lists a person's applications and enrollments in every
-- organization. Row-level security keeps each tenant's rows apart, so this narrow
-- function answers only that question, for the signed-in user (app.user_id) and
-- nobody else, and returns only ids, names and statuses. Everything else about
-- each program is then read inside that organization's own tenant transaction.
CREATE OR REPLACE FUNCTION my_participation()
RETURNS TABLE (
  organization_id uuid, organization_slug text, organization_name text,
  program_id uuid, application_id uuid, application_status application_status,
  enrollment_id uuid, offer_expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT a.organization_id, o.slug, o.name, a.program_id, a.id, a.status, e.id,
    (SELECT f.expires_at FROM offers f
      WHERE f.application_id = a.id AND f.status = 'pending' AND f.expires_at > now()
      ORDER BY f.created_at DESC LIMIT 1)
  FROM applications a
  JOIN organizations o ON o.id = a.organization_id AND o.status = 'active'
  LEFT JOIN enrollments e ON e.application_id = a.id
  WHERE app_user_id() IS NOT NULL AND a.applicant_user_id = app_user_id()
  ORDER BY a.created_at DESC
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION my_participation() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION my_participation() TO foroz_app;
