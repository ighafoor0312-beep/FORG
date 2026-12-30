DROP INDEX "outbox_unprocessed_idx";--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "failed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "outbox_pending_idx" ON "outbox_events" USING btree ("available_at") WHERE processed_at is null and failed_at is null;--> statement-breakpoint

-- Worker role: the only role that reads the outbox. The API role (foroz_app) can
-- still only INSERT, so a compromised API cannot read queued messages back.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'foroz_worker') THEN
    CREATE ROLE foroz_worker NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO foroz_worker;
--> statement-breakpoint
GRANT SELECT, UPDATE, DELETE ON outbox_events TO foroz_worker;
