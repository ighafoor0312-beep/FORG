-- Form versions are immutable: the API may read and add versions, never change or delete one.
GRANT SELECT, INSERT ON application_forms TO foroz_app;
--> statement-breakpoint
ALTER TABLE application_forms ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON application_forms
  USING (organization_id = app_org_id())
  WITH CHECK (organization_id = app_org_id());
