-- Grant tuesday_app only what actions need. Better Auth tables have no row-level security and hold
-- password hashes and tokens, so the app role must not reach them. New tables get no privileges by
-- default: grant them explicitly in their own custom migration.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM tuesday_app;
--> statement-breakpoint
REVOKE ALL ON TABLE "user", "session", "account", "verification", "organization", "member", "invitation" FROM tuesday_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "workspaces", "boards", "groups", "columns", "items", "comments", "activity" TO tuesday_app;
--> statement-breakpoint
GRANT SELECT ON TABLE "member", "organization" TO tuesday_app;
--> statement-breakpoint
GRANT SELECT ("id", "name", "email") ON TABLE "user" TO tuesday_app;
