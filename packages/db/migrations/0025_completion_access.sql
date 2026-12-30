GRANT SELECT, INSERT ON certificates TO foroz_app;
--> statement-breakpoint
-- Certificates are never rewritten: the holder can choose to show their name, and
-- staff can revoke one with a reason. Erasure clears the name.
GRANT UPDATE (show_name, revoked_at, revoked_by, revoke_reason, holder_name) ON certificates TO foroz_app;
--> statement-breakpoint
ALTER TABLE certificates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON certificates USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
-- The public verification page answers one question for anyone holding a code:
-- is this certificate genuine and still valid? It returns only what the page shows,
-- and the holder's name only if they chose to show it. Never the revocation reason.
CREATE OR REPLACE FUNCTION verify_certificate(lookup text)
RETURNS TABLE (
  organization_name text, program_name text, completed_on date, issued_at timestamptz,
  holder_name text, revoked boolean
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT o.name, p.name, c.completed_on, c.issued_at,
    CASE WHEN c.show_name AND c.holder_name <> '' THEN c.holder_name ELSE NULL END,
    c.revoked_at IS NOT NULL
  FROM certificates c
  JOIN organizations o ON o.id = c.organization_id
  JOIN programs p ON p.id = c.program_id AND p.organization_id = c.organization_id
  WHERE c.code = upper(btrim(lookup))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION verify_certificate(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION verify_certificate(text) TO foroz_app;
