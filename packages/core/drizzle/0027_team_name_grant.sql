-- team.rename: tuesday_app may change a team's name and nothing else on the organization table. The table has no
-- row-level security, so the action filters by id = ctx.accountId (see 0003 for the other Better Auth grants).
GRANT UPDATE ("name") ON TABLE "organization" TO tuesday_app;
