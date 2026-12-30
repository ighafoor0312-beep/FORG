GRANT SELECT, INSERT ON decisions TO foroz_app;
--> statement-breakpoint
-- Only released_at may change: the outcome and note of a recorded decision are history.
GRANT UPDATE (released_at) ON decisions TO foroz_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON offers TO foroz_app;
--> statement-breakpoint
ALTER TABLE decisions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON decisions USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON offers USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
