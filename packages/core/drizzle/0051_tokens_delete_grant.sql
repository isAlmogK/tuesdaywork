-- A revoked token can now be removed from the list (tokens.remove); a token in use is still revoked first.
-- account_settings' new columns need no grant: its table-level grant (0009_my_work_rls.sql) covers them.
GRANT DELETE ON TABLE "api_tokens" TO tuesday_app;
