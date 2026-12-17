-- The sign-up access list belongs to no team: no row-level security, and nothing for tuesday_app. It has no default
-- privileges (see 0003); this revoke keeps it that way even if a grant is added by mistake later. Only Better Auth
-- (owner connection) and the access:* commands read and write it.
REVOKE ALL ON TABLE "signup_access" FROM tuesday_app;
