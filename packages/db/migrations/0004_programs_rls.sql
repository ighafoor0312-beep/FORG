-- Programs: the API may read, create and update, never delete (programs are archived).
GRANT SELECT, INSERT, UPDATE ON programs TO foroz_app;
--> statement-breakpoint
ALTER TABLE programs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON programs
  USING (organization_id = app_org_id())
  WITH CHECK (organization_id = app_org_id());
