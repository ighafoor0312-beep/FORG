-- Language is set again when someone rejoins.
GRANT UPDATE (locale) ON enrollments TO foroz_app;
--> statement-breakpoint
-- The reminder job runs outside any one tenant. This narrow function tells it only
-- which sessions are due a reminder (ids, nothing else); it then works on each one
-- inside that organization's own tenant transaction, where it checks again.
CREATE OR REPLACE FUNCTION due_session_reminders(horizon interval)
RETURNS TABLE (organization_id uuid, session_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.organization_id, s.id
  FROM class_sessions s
  JOIN organizations o ON o.id = s.organization_id AND o.status = 'active'
  WHERE s.status = 'scheduled' AND s.reminder_sent_at IS NULL
    AND s.starts_at > now() AND s.starts_at <= now() + horizon
  ORDER BY s.starts_at
  LIMIT 200
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION due_session_reminders(interval) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION due_session_reminders(interval) TO foroz_app;
