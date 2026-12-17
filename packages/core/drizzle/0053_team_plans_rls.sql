-- Plans are written only by the owner connection (the team-creation hook, the plan:* commands, the hourly job).
ALTER TABLE "team_plans" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "team_plans" USING (account_id = current_setting('app.account_id', true)) WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
REVOKE ALL ON TABLE "team_plans" FROM tuesday_app;
--> statement-breakpoint
GRANT SELECT ON TABLE "team_plans" TO tuesday_app;
--> statement-breakpoint
-- Plan emails are the hourly job's (owner connection): row-level security with no policy, and nothing for tuesday_app.
ALTER TABLE "plan_emails" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "plan_emails" FROM tuesday_app;
--> statement-breakpoint
-- Every team that exists when plans arrive keeps working for good.
INSERT INTO "team_plans" ("account_id", "status", "note") SELECT "id", 'free_forever', 'Existed before plans' FROM "organization" ON CONFLICT DO NOTHING;
