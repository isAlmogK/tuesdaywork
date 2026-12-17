-- Email notifications. notification_emails is a tenant table; tuesday_app has no default privileges (0003), so it is
-- granted explicitly. The sweep finds due people across teams only through tuesday_due_notification_emails.
ALTER TABLE "notification_emails" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "notification_emails"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "notification_emails" TO tuesday_app;
--> statement-breakpoint
-- People with a pending Inbox row at least 10 minutes old: team and user ids only.
CREATE FUNCTION tuesday_due_notification_emails(p_now timestamptz, p_account_id text)
RETURNS TABLE (account_id text, user_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT n.account_id, n.user_id FROM notifications n
  WHERE n.email_state = 'pending' AND (p_account_id IS NULL OR n.account_id = p_account_id)
  GROUP BY n.account_id, n.user_id
  HAVING min(n.created_at) <= p_now - interval '10 minutes'
  ORDER BY min(n.created_at)
  LIMIT 500;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_due_notification_emails(timestamptz, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tuesday_due_notification_emails(timestamptz, text) TO tuesday_app;
