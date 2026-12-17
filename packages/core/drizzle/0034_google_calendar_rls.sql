-- Google Calendar. The connection is per person (user_id = app.user_id, set by withAccount); syncs and links are
-- tenant tables. tuesday_app has no default privileges (0003), so each table is granted explicitly.
ALTER TABLE "google_calendar_connections" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY own_connection ON "google_calendar_connections"
  USING (user_id = current_setting('app.user_id', true))
  WITH CHECK (user_id = current_setting('app.user_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "google_calendar_connections" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "calendar_syncs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "calendar_syncs"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "calendar_syncs" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "calendar_event_links" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "calendar_event_links"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "calendar_event_links" TO tuesday_app;
