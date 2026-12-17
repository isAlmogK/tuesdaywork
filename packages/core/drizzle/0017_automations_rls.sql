-- Automations: three tenant tables with row-level security and explicit grants (tuesday_app has no default
-- privileges, see 0003). The runner crosses teams only through the two SECURITY DEFINER functions below. They run as
-- the migration role, which owns the tables (so row-level security does not apply to it), and return only ids and
-- account ids. Each job then runs inside withAccount for its own team. Runs are history: no UPDATE grant.
ALTER TABLE "automations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "automations"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "automations" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "jobs"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "jobs" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "automation_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "automation_runs"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE "automation_runs" TO tuesday_app;
--> statement-breakpoint
-- Claims up to p_limit due jobs (all teams when p_account_id is null): queued ones, and running ones whose lock passed
-- (a crashed worker). Locks them for 2 minutes and counts the attempt.
CREATE FUNCTION tuesday_claim_jobs(p_limit integer, p_account_id text, p_now timestamptz)
RETURNS TABLE (id uuid, account_id text)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE jobs j
  SET status = 'running', attempts = j.attempts + 1, locked_until = p_now + interval '2 minutes', updated_at = p_now
  WHERE j.id IN (
    SELECT c.id FROM jobs c
    WHERE c.run_at <= p_now
      AND (c.status = 'queued' OR (c.status = 'running' AND c.locked_until < p_now))
      AND (p_account_id IS NULL OR c.account_id = p_account_id)
    ORDER BY c.run_at
    LIMIT least(greatest(p_limit, 0), 500)
    FOR UPDATE SKIP LOCKED
  )
  RETURNING j.id, j.account_id;
$$;
--> statement-breakpoint
-- Enabled rules on live boards with work to queue: schedules whose next_run_at passed, and date rules not checked in
-- the last minute.
CREATE FUNCTION tuesday_due_automations(p_now timestamptz, p_account_id text)
RETURNS TABLE (id uuid, account_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.id, a.account_id FROM automations a
  JOIN boards b ON b.id = a.board_id AND b.deleted_at IS NULL
  WHERE a.enabled
    AND (p_account_id IS NULL OR a.account_id = p_account_id)
    AND ((a.trigger->>'type' = 'schedule' AND a.next_run_at <= p_now)
      OR (a.trigger->>'type' = 'date_arrives' AND (a.checked_until IS NULL OR a.checked_until <= p_now - interval '1 minute')))
  ORDER BY a.account_id
  LIMIT 1000;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_claim_jobs(integer, text, timestamptz) FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_due_automations(timestamptz, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tuesday_claim_jobs(integer, text, timestamptz) TO tuesday_app;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tuesday_due_automations(timestamptz, text) TO tuesday_app;
