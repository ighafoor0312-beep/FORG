-- Courses are archived, never deleted.
GRANT SELECT, INSERT, UPDATE ON courses TO foroz_app;
--> statement-breakpoint
-- Progress is history: only the review of a pending submission is filled in later.
GRANT SELECT, INSERT ON progress_records TO foroz_app;
--> statement-breakpoint
GRANT UPDATE (verification, reviewed_by, reviewed_at, review_note) ON progress_records TO foroz_app;
--> statement-breakpoint
ALTER TABLE courses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE progress_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON courses USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
CREATE POLICY tenant_isolation ON progress_records USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
