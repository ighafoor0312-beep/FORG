-- Applications are never deleted by the API: a person withdraws instead.
GRANT SELECT, INSERT, UPDATE ON applications TO foroz_app;
--> statement-breakpoint
ALTER TABLE applications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON applications
  USING (organization_id = app_org_id())
  WITH CHECK (organization_id = app_org_id());
