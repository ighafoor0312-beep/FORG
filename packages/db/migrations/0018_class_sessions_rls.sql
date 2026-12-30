-- Sessions are cancelled, never deleted, so attendance taken at them stays.
GRANT SELECT, INSERT, UPDATE ON class_sessions TO foroz_app;
--> statement-breakpoint
-- Attendance is corrected in place (status only); every change is audited.
GRANT SELECT, INSERT ON attendance TO foroz_app;
--> statement-breakpoint
GRANT UPDATE (status, recorded_by, updated_at) ON attendance TO foroz_app;
--> statement-breakpoint
ALTER TABLE class_sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON class_sessions USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON attendance USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
