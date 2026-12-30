CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"code" text NOT NULL,
	"holder_name" text NOT NULL,
	"completed_on" date NOT NULL,
	"show_name" boolean DEFAULT false NOT NULL,
	"issued_by" uuid NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"revoke_reason" text DEFAULT '' NOT NULL,
	CONSTRAINT "certificates_code_unique" UNIQUE("code"),
	CONSTRAINT "certificates_org_id_key" UNIQUE("organization_id","id")
);
--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "min_attendance_percent" integer;--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "require_courses" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_enrollment_fk" FOREIGN KEY ("organization_id","enrollment_id") REFERENCES "public"."enrollments"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "certificates_one_valid_idx" ON "certificates" USING btree ("enrollment_id") WHERE "certificates"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "certificates_program_idx" ON "certificates" USING btree ("program_id");--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_min_attendance" CHECK ("programs"."min_attendance_percent" is null or "programs"."min_attendance_percent" between 0 and 100);