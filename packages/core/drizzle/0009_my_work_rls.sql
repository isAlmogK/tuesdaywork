-- My Work and Inbox tables are tenant tables: row-level security per account and explicit grants, because
-- tuesday_app has no default privileges (see 0003_tighten_grants.sql).
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "notifications"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "notifications" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "my_work_items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "my_work_items"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "my_work_items" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "my_work_days" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "my_work_days"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "my_work_days" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "user_prefs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "user_prefs"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "user_prefs" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "account_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "account_settings"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "account_settings" TO tuesday_app;
