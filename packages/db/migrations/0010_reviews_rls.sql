GRANT SELECT, INSERT, UPDATE ON review_settings TO foroz_app;
--> statement-breakpoint
-- Assignments are replaced when a manager changes reviewers, so the API may delete them.
GRANT SELECT, INSERT, DELETE ON review_assignments TO foroz_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON reviews TO foroz_app;
--> statement-breakpoint
ALTER TABLE review_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE review_assignments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON review_settings USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON review_assignments USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON reviews USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
