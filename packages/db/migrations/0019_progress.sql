CREATE TYPE "public"."progress_source" AS ENUM('staff', 'participant');--> statement-breakpoint
CREATE TYPE "public"."progress_status" AS ENUM('not_started', 'in_progress', 'completed');--> statement-breakpoint
CREATE TYPE "public"."progress_verification" AS ENUM('pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"title" jsonb NOT NULL,
	"description" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"url" text DEFAULT '' NOT NULL,
	"required" boolean DEFAULT true NOT NULL,
	"due_on" date,
	"position" integer DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "courses_org_id_key" UNIQUE("organization_id","id"),
	CONSTRAINT "courses_org_program_id_key" UNIQUE("organization_id","program_id","id")
);
--> statement-breakpoint
CREATE TABLE "progress_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"status" "progress_status" NOT NULL,
	"percent" integer,
	"note" text DEFAULT '' NOT NULL,
	"evidence_url" text DEFAULT '' NOT NULL,
	"source" "progress_source" NOT NULL,
	"verification" "progress_verification" NOT NULL,
	"submitted_by" uuid NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "progress_records_percent" CHECK ("progress_records"."percent" is null or "progress_records"."percent" between 0 and 100),
	CONSTRAINT "progress_records_staff_verified" CHECK ("progress_records"."source" = 'participant' or "progress_records"."verification" = 'verified')
);
--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_program_fk" FOREIGN KEY ("organization_id","program_id") REFERENCES "public"."programs"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "progress_records" ADD CONSTRAINT "progress_records_enrollment_fk" FOREIGN KEY ("organization_id","enrollment_id") REFERENCES "public"."enrollments"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "progress_records" ADD CONSTRAINT "progress_records_course_fk" FOREIGN KEY ("organization_id","program_id","course_id") REFERENCES "public"."courses"("organization_id","program_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "courses_program_idx" ON "courses" USING btree ("program_id","position");--> statement-breakpoint
CREATE INDEX "progress_records_enrollment_course_idx" ON "progress_records" USING btree ("enrollment_id","course_id","created_at");--> statement-breakpoint
CREATE INDEX "progress_records_pending_idx" ON "progress_records" USING btree ("program_id") WHERE "progress_records"."verification" = 'pending';