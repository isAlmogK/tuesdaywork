ALTER TABLE "lookup_sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "lookup_sources" USING (account_id = current_setting('app.account_id', true)) WITH CHECK (account_id = current_setting('app.account_id', true));--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "lookup_sources" TO tuesday_app;
