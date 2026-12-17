-- Connect AI: oauth_app_usage is a tenant table. The web app also reads Better Auth's consents and revokes its
-- tokens, so those tables get row-level security on reference_id (the account a grant is bound to) and
-- column-level grants that never include token values or client secrets. Better Auth runs on the owner
-- connection, which owns these tables, so row-level security does not apply to it.
ALTER TABLE "oauth_app_usage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "oauth_app_usage"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, DELETE ON TABLE "oauth_app_usage" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "oauth_consent" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "oauth_consent"
  USING (reference_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, DELETE ON TABLE "oauth_consent" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "oauth_refresh_token" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "oauth_refresh_token"
  USING (reference_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT ("id", "client_id", "user_id", "reference_id", "revoked"), UPDATE ("revoked") ON TABLE "oauth_refresh_token" TO tuesday_app;
--> statement-breakpoint
ALTER TABLE "oauth_access_token" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "oauth_access_token"
  USING (reference_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT ("id", "client_id", "user_id", "reference_id", "revoked"), UPDATE ("revoked") ON TABLE "oauth_access_token" TO tuesday_app;
--> statement-breakpoint
GRANT SELECT ("client_id", "name", "icon") ON TABLE "oauth_client" TO tuesday_app;
