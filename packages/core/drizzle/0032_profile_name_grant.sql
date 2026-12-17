-- profile.rename: tuesday_app may change a person's name (and its updated_at, which Drizzle sets) and nothing else on the user table. The table has no
-- row-level security, so the action filters by id = ctx.actor.userId (see 0003 for the other Better Auth grants).
GRANT UPDATE ("name", "updated_at") ON TABLE "user" TO tuesday_app;
