-- Public form upload starts: row-level security and an explicit grant (tuesday_app has no default privileges, see
-- 0003). admitFormUpload reads and writes them inside withAccount for the form's own team. Rows are only counted,
-- added and pruned: no UPDATE grant.
ALTER TABLE "form_upload_starts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "form_upload_starts"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON TABLE "form_upload_starts" TO tuesday_app;
