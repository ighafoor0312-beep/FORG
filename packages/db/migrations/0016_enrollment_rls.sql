-- Cohorts: read, create and update. Never deleted once used (the enrollment foreign key refuses it).
GRANT SELECT, INSERT, UPDATE ON cohorts TO foroz_app;
--> statement-breakpoint
-- Enrollments: after creation only the cohort, the status, and the name (erased with the application) change.
GRANT SELECT, INSERT ON enrollments TO foroz_app;
--> statement-breakpoint
GRANT UPDATE (cohort_id, status, full_name, updated_at) ON enrollments TO foroz_app;
--> statement-breakpoint
-- History is append-only.
GRANT SELECT, INSERT ON enrollment_history TO foroz_app;
--> statement-breakpoint
ALTER TABLE cohorts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE enrollment_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON cohorts USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON enrollments USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON enrollment_history USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
