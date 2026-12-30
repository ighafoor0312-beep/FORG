GRANT SELECT, INSERT ON consent_texts TO foroz_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON consents TO foroz_app;
--> statement-breakpoint
-- A consent is history: only the moment it was withdrawn may be filled in.
GRANT UPDATE (withdrawn_at) ON consents TO foroz_app;
--> statement-breakpoint
-- Withdrawing consent to application processing deletes the reviews of that application.
GRANT DELETE ON reviews, review_assignments TO foroz_app;
--> statement-breakpoint
ALTER TABLE consent_texts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON consent_texts USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON consents USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
