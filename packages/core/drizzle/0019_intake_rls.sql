-- Intake: forms, their submissions and automation email sends, with row-level security and explicit grants
-- (tuesday_app has no default privileges, see 0003). A public form page has no team yet, so tuesday_form_by_token is
-- the only way across teams: SECURITY DEFINER, it runs as the migration role, which owns the tables (so row-level
-- security does not apply to it), and returns only the form's id and account id for a form on a live board. submitForm
-- then reads the form inside withAccount for that team.
ALTER TABLE "forms" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "forms"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "forms" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "form_submissions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "form_submissions"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "form_submissions" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "email_sends" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "email_sends"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE "email_sends" TO tuesday_app;
--> statement-breakpoint
CREATE FUNCTION tuesday_form_by_token(p_token text)
RETURNS TABLE (id uuid, account_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT f.id, f.account_id FROM forms f
  JOIN boards b ON b.id = f.board_id AND b.deleted_at IS NULL
  WHERE f.token = p_token
  LIMIT 1;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_form_by_token(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION tuesday_form_by_token(text) TO tuesday_app;
