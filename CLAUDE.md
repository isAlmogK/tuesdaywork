# Tuesday

AI-first work management (open-source alternative to monday.com). How it fits
together: `docs/architecture.md`.

## Rules
- UI follows `DESIGN.md`: tokens, where colour may go, type, radii, icons, copy and the ban list. New colours are
  tokens in `apps/web/src/app/globals.css`, and new text/fill pairs get a line in `apps/web/src/app/tokens.test.ts`.
- Every operation is an action in `packages/core/src/actions`, created with `defineAction` and added to
  `actions/index.ts`. UI, REST, MCP, CLI, AI chat and automations call `runAction`. Never query the
  database from `apps/` directly.
- Actions use only `ctx.tx`, and every query includes `ctx.own(table)`. New tenant tables need
  `account_id`, a row-level security policy AND an explicit `GRANT` to `tuesday_app`, both in a custom
  migration (see `drizzle/0002_rls.sql` and `drizzle/0003_tighten_grants.sql`). `tuesday_app` has no
  default privileges, so a table without a grant fails with "permission denied".
- Another account's IDs must return `not_found`. Each action test file has a cross-account test.
- Destructive actions use `kind: "destructive"` and say "Ask the user to confirm first" in the description.
- Action outputs are plain JSON (ISO date strings).
- MCP, REST and the CLI never touch the database: they take `execute`/`call` functions that run `runAction`
  (in-process) or REST (CLI). New actions appear on every surface automatically; add a bulk action's item count to
  `bulkCounters` in `packages/mcp/src/confirm.ts`, and new MCP resources or prompts as `ResourceDef`/`PromptDef`.
- `packages/mcp`, `packages/rest` and `packages/cli` import core's runtime only from `@tuesday/core/errors`.
- In `apps/web`, only `src/lib/core.ts` creates a database handle. Client Components import only types from
  `@tuesday/core`, except `@tuesday/core/appearance`, `@tuesday/core/my-work-merge`, `@tuesday/core/computed`,
  `@tuesday/core/email-text` and `@tuesday/core/file-kind` (no package imports, safe at runtime).
  Server Functions return `Result` and never throw.

## Commands
- Local Postgres: native (for example Homebrew) on localhost:5432, with databases `tuesday` and `tuesday_test`.
  Copy `.env.example` to `.env`. `docker-compose.yml` is only for self-hosting.
- `pnpm --filter @tuesday/<core|mcp|rest|cli> test <file>` runs one test file. CI runs everything
  (`pnpm test` runs the packages one at a time because core and mcp share the test database).
- `node packages/cli/bin/tuesday.mjs <command>` runs the CLI from the repo.
- `pnpm --filter @tuesday/core db:generate --name <name>` creates a migration after a schema change.
- Web app: migrate the dev database once (`DATABASE_URL=postgres://localhost:5432/tuesday pnpm --filter @tuesday/core db:migrate`),
  then `pnpm --filter @tuesday/web dev`. It reads the root `.env`.
- `pnpm --filter @tuesday/web test <file>` runs one web test file. Playwright specs (`apps/web/e2e`) run in
  CI's `e2e` job; run `pnpm --filter @tuesday/web e2e` locally only when the owner asks (it builds the app and
  uses `TEST_DATABASE_URL`).
- Uploads are stored under `TUESDAY_FILES_DIR` (default `./data/files`, resolved against the repo root; `data/` is
  git-ignored). Tests use a temp folder.
- AI needs TUESDAY_SECRET_KEY in .env (openssl rand -base64 32); each team then sets its Anthropic key in Settings → AI.
