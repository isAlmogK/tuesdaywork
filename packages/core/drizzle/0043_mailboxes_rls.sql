-- Email on items. mailboxes and email_messages are tenant tables; tuesday_app has no default privileges (0003), so
-- they are granted explicitly. The sync sweep finds due mailboxes across teams only through tuesday_due_mailboxes.
ALTER TABLE "mailboxes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "mailboxes"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "mailboxes" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "email_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "email_messages"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "email_messages" TO tuesday_app;
--> statement-breakpoint
-- The mailboxes that are due a check, across teams: ids only, the way tuesday_due_notification_emails works.
-- A mailbox with a queued or running sync job is left out, so a slow run never stacks jobs behind it.
CREATE FUNCTION tuesday_due_mailboxes(p_now timestamptz, p_account_id text)
RETURNS TABLE (id uuid, account_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT m.id, m.account_id
  FROM mailboxes m
  WHERE m.status = 'active'
    AND (p_account_id IS NULL OR m.account_id = p_account_id)
    AND (m.last_synced_at IS NULL OR m.last_synced_at <= p_now - interval '60 seconds')
    AND NOT EXISTS (
      SELECT 1 FROM jobs j
      WHERE j.account_id = m.account_id AND j.kind = 'mailbox_sync'
        AND j.status IN ('queued', 'running') AND j.payload->>'mailboxId' = m.id::text
    )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_due_mailboxes(timestamptz, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tuesday_due_mailboxes(timestamptz, text) TO tuesday_app;
