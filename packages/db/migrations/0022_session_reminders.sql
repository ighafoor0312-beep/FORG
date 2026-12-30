ALTER TABLE "class_sessions" ADD COLUMN "reminder_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;