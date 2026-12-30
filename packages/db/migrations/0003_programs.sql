CREATE TYPE "public"."program_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" "program_status" DEFAULT 'draft' NOT NULL,
	"capacity" integer,
	"timezone" text DEFAULT 'Asia/Kabul' NOT NULL,
	"applications_open_at" timestamp with time zone,
	"applications_close_at" timestamp with time zone,
	"starts_on" date,
	"ends_on" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "programs_org_id_key" UNIQUE("organization_id","id"),
	CONSTRAINT "programs_capacity_positive" CHECK ("programs"."capacity" is null or "programs"."capacity" > 0),
	CONSTRAINT "programs_window_order" CHECK ("programs"."applications_close_at" is null or "programs"."applications_open_at" is null or "programs"."applications_close_at" > "programs"."applications_open_at"),
	CONSTRAINT "programs_dates_order" CHECK ("programs"."ends_on" is null or "programs"."starts_on" is null or "programs"."ends_on" >= "programs"."starts_on"),
	CONSTRAINT "programs_published_has_window" CHECK ("programs"."status" <> 'published' or ("programs"."applications_open_at" is not null and "programs"."applications_close_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "programs_org_status_idx" ON "programs" USING btree ("organization_id","status");