-- api_tokens is a tenant table: row-level security per account, and an explicit grant, because tuesday_app has
-- no default privileges (see 0003_tighten_grants.sql). No DELETE: tokens are revoked, never deleted.
ALTER TABLE "api_tokens" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "api_tokens"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "api_tokens" TO tuesday_app;
