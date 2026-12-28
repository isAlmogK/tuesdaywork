# Tuesday architecture

**Last updated:** 2026-12-17 (the original build to 2026-11-27, then the launch work: plans and the lock, support, limits, search pages and the security review)

## Packages
- `packages/core`: schema, auth config (Better Auth with organizations, magic link, OAuth provider), action layer,
  column types, `describeActions`. No Next.js imports. `@tuesday/core/errors` exports only `TuesdayError`,
  the `ErrorCode` type and the `notFound`/`invalid`/`conflict` helpers. Codes: `not_found`, `forbidden`, `invalid`,
  `conflict`, `rate_limited` (REST answers 429: `emails.send` past a mailbox's daily cap), `ai_key_missing`, `ai_failed` and `unavailable` (an outside service is down: REST answers 502, MCP
  gives a hint to try later, the CLI knows the code) and `plan_required` (Tuesday Cloud: the team's trial or plan has ended, or a
  plan limit is reached; REST answers 402, MCP tells the agent not to retry; see Plans and the lock).
- `packages/mcp`: MCP server factory `createTuesdayMcpServer({ execute, describe })` and the Streamable HTTP
  handler `createTuesdayMcpHttp`. Framework-agnostic.
- `packages/rest`: web-standard handlers for `/api/v1/actions` and `/llms.txt`.
- `packages/cli`: the `tuesday` CLI (REST client, `tuesday mcp` over stdio) and `SKILL.md`.
- `apps/web` (Plan 2b) mounts the handlers and calls core through `runAction`.

## Tenancy
- A Tuesday account is a Better Auth organization. Work tables carry `account_id`.
- `runAction` opens a transaction, sets `app.account_id`, and runs `SET LOCAL ROLE tuesday_app`. Row-level
  security policies on every work table compare `account_id` to that setting.
- Actions also filter with `ctx.own(table)`.
- Better Auth tables (`user`, `member`, ...) have no row-level security; actions filter them by
  `organizationId` explicitly.
- Grants: `tuesday_app` gets SELECT, INSERT, UPDATE and DELETE on the work tables, SELECT on `member` and
  `organization`, UPDATE on `organization (name)` only (`team.rename`, `drizzle/0027_team_name_grant.sql`), UPDATE on
  `user (name, updated_at)` only (`profile.rename`, `drizzle/0032_profile_name_grant.sql`), and
  SELECT on `user (id, name, email)` only, and the three Google Calendar tables
  (`drizzle/0034_google_calendar_rls.sql`), and `mailboxes` and `email_messages` (`drizzle/0043_mailboxes_rls.sql`). It cannot reach `session`, `account`,
  `verification` or `invitation`. There are no default privileges: each new table is granted explicitly in
  its own custom migration (`drizzle/0003_tighten_grants.sql`).

## Actions
- `defineAction({ name, description, input, output, kind, role, uiOnly?, run })` in `packages/core/src/actions`.
- `uiOnly` (a message) marks an action only a person in the web app may run. `runAction` refuses any caller whose
  `via` isn't `ui` with `forbidden` and that message, and `describeActions` leaves the action out. `via` comes from
  how the caller authenticated (a session cookie is `ui`; Bearer tokens are `api`, `mcp` or `cli`). `tokens.create`,
  `tokens.list`, `tokens.revoke` and `tokens.remove` are UI-only ("Manage tokens in Tuesday's Settings → Connected
  apps."), because a token outlives the OAuth grant or token that would have minted it. `connections.list` and `connections.disconnect` are UI-only too ("Manage
  connected apps in Tuesday's Settings → Connected apps."), so an app can't see or cut off the user's other apps.
- `alsoVia` lists in-process callers that may run a `uiOnly` action too. Only core sets those vias: `files.create`
  has `alsoVia: ["form"]` so public form submissions store their uploads like the web upload flow does.
- Writes call `ctx.log()` (activity with before/after) and `ctx.emit()` (events delivered after commit).
- `ctx.log()` returns the activity id. Item events carry what automations match on: `item.updated` has `changes`
  (`{ columnId: { from, to } }`, only real changes) and `activityId`, `item.created` has `groupId` and `parentId`,
  `comment.created` has `parentId`, `item.moved` has `activityId`, `item.created` has `formId` when a form made the
  item, `item.moved_to_board` (from `items.moveToBoard`) has the target `boardId`, `fromBoardId` and `activityId`, and
  `item.subitems_done` fires for a parent when its last open subitem is done (a subitem Status `doneLabelIds`/`doneLabelId` label, else a
  checked Checkbox) or deleted.
- Every action that returns an item (`ItemSchema` in `actions/items.ts`: `items.*`, `items.moveToBoard`, the Files
  cell's `files.create`/`files.upload`/`files.delete`, `myWork.quickAdd`) includes `commentCount`, the item's comments (updates);
  a subitem counts its own only. It is derived, read-only (`items.update` doesn't take it) and comes from one grouped
  count per load (`commentCounts`/`toItems`, `ctx.own(comments)` on `comments_item_idx`), so another account's
  comments never count. `items.create` returns 0.
- `items.bulkMove` (`{ itemIds, groupId }`, 1 to 500 top-level items of one board, to the end of the group in the
  order given) and `items.bulkDelete` (`{ itemIds }`, 1 to 500, `kind: "destructive"`, returns `{ deleted }`, the count
  of distinct ids given) change all of the items or none. Each item gets its own `items.move` or `items.delete`
  activity entry and `item.moved` / `item.deleted` event (they share `moveRow` and `deleteRow` with the single
  actions), so `activity.undo` works on each. A subitem id is `invalid` for a move; for a delete, a subitem sent with
  its parent goes with the parent. `bulkMove` is in `bulkCounters` (`packages/mcp/src/confirm.ts`: over 20 items asks).
- Undo is supported for `items.update`, `items.move`, `items.delete` and `boards.delete` (a board whose folder has
  since been deleted comes back at the workspace root). `items.delete`
  soft-deletes the item's live subitems too, and undo restores exactly those. Undo fails with `conflict` when
  the target (or, for a move, the old group) no longer exists.
- `groups.delete` is a hard delete with no undo (groups have no `deleted_at`). A group with items (deleted ones
  included) needs `moveItemsTo` (another group on the board) or `deleteItems: true`, which removes the items, their
  subitems, updates and file rows by cascade; the activity entry's `before` has the name, colour, position and the
  number of live items deleted (`items`, subitems included). The files' stored bytes stay on disk, as with a
  workspace delete. MCP asks to confirm it as a destructive action; the confirmation names the input, not the item
  count, so the description tells the agent to say the count.

## Agent surfaces
- One registry, many surfaces: MCP tools, REST, `llms.txt` and the CLI are generated from `describeActions()`
  (name, description, kind, role, input and output JSON Schema via `z.toJSONSchema`). It lists every action except
  the UI-only ones; `registerTools` also skips any `uiOnly` info it is given.
- MCP (`@modelcontextprotocol/server` v2, protocol 2026-07-28 with stateless 2025-era fallback):
  - Tools are named like the action with `_` for `.`. Annotations come from `kind`. Results are structured content
    plus a one-line summary and the JSON. Errors are tool errors with a fix-it message.
  - Destructive actions and bulk changes over 20 items need confirmation. Clients with elicitation are asked;
    others get a dry run and call again with `confirm: true`.
  - Resources `tuesday://workspace|board|item/{id}` are a `ResourceDef` list. Subscriptions use
    `subscriptions/listen`: `bridgeEvents` turns core events into `resources/updated` notifications.
  - Opening a subscription first runs each resource's read under the caller (`checkSubscriptions`). A resource
    the caller can't read is `not_found` and no stream opens. The check runs only when the stream opens.
    A JSON-RPC batch (array body) that contains `subscriptions/listen` is refused with 400, so no listen skips it.
  - Resource `tuesday://doc/{id}` reads a doc. Prompts `copy_from_monday` and `copy_board` guide an agent through an
    import (read the source, build the board description, `import_start`, fix problems, `import_run`).
  - Prompts `triage_board` and `standup` are a `PromptDef` list. Completions cover board, group, column, status
    label and person names.
  - Prompt `create_automation` (board, optional rule in words) gives the agent the board's groups and columns, the
    members, and `automations.list`'s rules, team boards, forms and `emailEnabled`. It asks the agent to build the rule
    from those ids, read it back as one sentence, and call `automations_create` only after the user agrees.
  - Progress: `execute(name, input, { onProgress })`.
  - Teams: `TuesdayMcpDeps` takes `teams` (`{ id, name, role }`,
    home team first) and `executeIn(teamId, name, input, opts)`. `routeExecute(teams, executeIn)` (`packages/mcp/src/teams.ts`)
    builds the `Execute` the server, resources and prompts use. `teamId` set: run in that team (stripped first; one
    not in the list is `not_found`; a name two teams share is `invalid`, "Pass the team's id from teams_list"). No
    `teamId` and one team: run there. No `teamId` and several teams: if the input has a record id (a non-empty value
    under `id`, `ids` or a key ending in `Id` or `Ids`, except `calendarIds`), try each team in order, moving on after
    `not_found` or `forbidden` (`runAction` checks the role before the record is looked up; a failed try rolls back and
    emits nothing), and return the first success; if none succeeds, throw the first `forbidden`, else the first
    `not_found`. Any other error stops the search. No id: `invalid` with "Pass teamId" and the team list.
  - Every action tool's input schema has an optional `teamId`. `teams_list` (MCP only, read) returns
    `{ teams: [{ id, name, role }] }`. `workspaces_list` without `teamId` runs in every team and tags each workspace
    with `teamId` and `teamName`. The web app passes `teams` only when the caller has more than one team, so a
    single-team connection and every personal `tue_` token keep the old surface (no `teamId`, no `teams_list`, no teams
    instructions); `routeExecute` still runs their calls.
  - Prompts `standup`, `plan_my_day` and `shutdown` take an optional `team` (name or id); board prompts and
    completions use the board's team. The `tuesday://my-work/{id}` resource can't pass `teamId`: with several teams a
    read is `not_found` and the resource list leaves My Work out.
- The CLI's `tuesday mcp` uses the same server with an `execute` that calls REST. It passes no `teams`, so nothing is
  routed (one team, per token). It has no resource subscriptions (REST has no event stream).

## Auth for agents
- Personal tokens: `tue_` + 43 base64url characters. `api_tokens` stores the sha256 hash and a 12-character
  prefix, under row-level security with an explicit grant. `verifyApiToken` runs on the owner connection, checks
  current membership and sets `last_used_at`. A token belongs to the membership it was made in: one made before the
  person's current membership began (they were removed and added again) is dead.
- OAuth 2.1 (`@better-auth/mcp` on `@better-auth/oauth-provider`, with the `jwt` plugin):
  - PKCE S256, open dynamic client registration, and Client ID Metadata Documents (`@better-auth/cimd`).
  - Registrations that omit `application_type` are inferred (`clientRegistrationDefaultApplicationType: "infer"`):
    an `http://localhost` or `127.0.0.1` callback, as Claude Code and MCP Inspector send, makes a native client.
  - JWT access tokens are audience-bound to `{APP_URL}/mcp`.
  - Consent is one `oauth_consent` row per team. Better Auth
    writes the home team's row (`postLogin.consentReferenceId`: the session's active team, else the oldest), which goes
    into the `tuesday_account_id` claim, and the after-hook on `/oauth2/consent` copies it to the person's other
    teams (`syncGrantTeams`, `packages/core/src/auth/grant-teams.ts`), dropping teams they left. The hook runs only
    when consent succeeded (`isAPIError(ctx.context.returned)` is false). The team picker (`/oauth/account`) shows
    only for someone with no team.
  - `accessFromAccessTokenClaims` returns every team with a consent row for (`azp`, `sub`) and current membership,
    home first, so `connections.disconnect` stops an app in that team at once, though its JWT has not expired.
    `bearerAccess` (MCP) returns all of them; `bearerIdentity` (REST, files) takes the first. Last use
    (`oauth_app_usage`, `last_used_at` at most once a minute) is recorded for the team that served the call by the web
    app's per-team executor (`noteOAuthUse`); REST's `bearerIdentity` records it for the first team.
  - `connections.disconnect` deletes one team's consent and usage row. The grant's tokens carry the home team's
    `reference_id` and another team can't revoke them under row-level security, so it calls
    `tuesday_end_oauth_grant_if_unused` (`SECURITY DEFINER`, migration `0038_oauth_grant_teams.sql`), which revokes
    the grant's tokens once no team's consent is left.
  - A team joined after connecting needs the app disconnected in every team and a new connection: Better Auth skips
    the consent page while the home team's consent exists, so nothing is re-approved. The consent page says so. `tuesday_app` can read `oauth_consent` and the id and `revoked` columns of
    `oauth_refresh_token` and `oauth_access_token` under row-level security on `reference_id`, plus
    `oauth_client (client_id, name, icon)`. It never reads token values or client secrets.
  - The other new Better Auth tables (`jwks`, `oauth_*`) have no grant for `tuesday_app`.
- `bearerIdentity(auth, db, headers)` accepts either kind of token and returns `{ userId, accountId, role }` from
  current membership (the first team for OAuth). `bearerAccess` returns `{ userId, teams }`; `getMcpCallerFromBearer`
  (`apps/web/src/lib/bearer.ts`) builds the `McpCaller` that `/mcp` uses.

## Routes (apps/web)
- `/mcp`: MCP Streamable HTTP (GET, POST, DELETE). Bearer auth; without it, a 401 that points to
  `/.well-known/oauth-protected-resource/mcp`. `via` is `mcp`. The route builds an `McpCaller` (`getMcpCallerFromBearer`) with the person's teams.
- `/api/v1/actions` (GET, public) and `/api/v1/actions/{name}` (POST, Bearer). `via` is `api`, or `cli` when the
  request has header `x-tuesday-client: cli`.
- `/llms.txt`: generated from the registry.
- `/.well-known/oauth-authorization-server` (and its `/api/auth` path form) and
  `/.well-known/oauth-protected-resource/mcp`: OAuth discovery. OAuth endpoints live under `/api/auth/oauth2/*`.
- `/`: the landing page (`app/(site)/page.tsx`), no longer a redirect. The page checks `currentSession()` and sends a
  signed-in visitor to `/my-work` (a stale cookie sees the landing page); `proxy.ts` only passes `/` through, and sends
  `/?error=<code>` (a used magic link) to `/sign-in?error=<code>`. `/privacy`, `/terms`, `/vs/<slug>`,
  `/robots.txt`, `/sitemap.xml`, the social images, `/site/*` (the screenshots), and the icons and manifest
  (`/icon.svg`, `/apple-icon`, `/manifest.webmanifest`, `/icons/192` and `/icons/512`) are public too (`SEO_FILES` in
  `proxy.ts`). See Site and sign-up.
- `proxy.ts` never redirects `/mcp`, `/llms.txt` or `/.well-known/*` (`isAgentPath`). `/oauth/consent` and
  `/oauth/account` need a session and go through `/sign-in?next=...`.
- `apps/web/src/lib/bearer.ts` maps a Bearer token to a `Caller`; `apps/web/src/lib/agent-surfaces.ts` holds one MCP
  handler (with its event bridge), one REST handler and one `llms.txt` handler per process.
- `/oauth/consent`: the app name, every team the grant reaches, and the scopes (`consentCopy`, `consent-copy.ts`); Approve or Deny post to
  `/api/auth/oauth2/consent`. `/oauth/account`: the team picker. It runs `setActive`, then
  `/api/auth/oauth2/continue` with `postLogin: true`. Both need a session and sit outside `(app)`.
- `POST /api/uploads` (start), `PUT /api/uploads/local` (local disk only), `POST /api/uploads/finish`, and
  `GET /api/files/{id}` (download): see Docs, files and import. The old multipart `POST /api/files` and
  `POST /api/import/upload` are gone.
- `GET /api/boards/{id}/csv`, `GET /api/export` (admins) and `/docs/{id}/print` (route group `(print)`): see Exports.
- `/f/<token>`: a public form, outside `(app)`. `proxy.ts` lets `/f/` through without a session (`isPublicPath`).
  `POST /api/forms/<token>`: its submissions (up to 5 files of 10 MB per file question, each uploaded first and sent as an
  upload token). See Forms.
- `/settings/ai` (admins), the **AI keys** tab: the team's Anthropic key as a row ("ends in x7Qa", who added it and when)
  with Replace and Remove. `settings.getAi` and `settings.setAiKey` return `key: { last4, addedBy, addedAt }`, never the
  key: it is stored encrypted in `account_settings.anthropic_key` (with `anthropic_key_added_by` and `_added_at`, null for
  a key saved before 2026-12-15), and `last4` is null when the server's `TUESDAY_SECRET_KEY` can't decrypt it. One key
  serves every AI feature; other providers aren't supported.
- `/settings/connect` (everyone), the **Connected apps** tab: a grid of connector cards (Claude, Claude Code, Cursor,
  VS Code, Codex, Other MCP app; `settings/connect/connectors.ts`), each with its status ("Connected · last used",
  from `connectorOf`, which matches the OAuth client's registered name, and `connectorStatus`); the MCP URL; and one
  list of OAuth apps and personal tokens with Disconnect or Revoke, and Remove on a revoked token (`tokens.remove`,
  which deletes the row); admins can tick All members. A card opens a
  right sheet (`?app=claude|claude-code|cursor|vscode|codex|other|token`) with numbered steps whose snippets come from
  `settings/connect/snippets.ts`, ending in a connection check that asks `connections.list` and `tokens.list` every
  3 s (10 min max) and turns to Connected on any use after the server rendered the guide. "Create a token" opens the
  token sheet, which creates a token and shows it once with its CLI and Claude Code commands.
  `/settings/tokens` redirects here.

## Column types
25 types in `packages/core/src/columns/types.ts`. Values are stored in `items.values` (JSON keyed by column id),
validated by `validateValues`. `progress`, `item_id`, `rollup` and `formula` are computed and cannot be written.
`files` holds up to 50 file ids and is changed only by `files.create`, `files.upload` and `files.delete`, never by
`items.update`. Any column with `settings.readOnly` refuses writes (`validateValues`); imports use it for unsupported
source columns, and column settings has a "Make editable" button that clears it.

`doc` holds up to 20 doc ids. `checkDocIds` (`actions/docs.ts`) checks that each id newly added to a cell is a live doc
of the team; ids the cell already holds pass, so a deleted doc doesn't block other edits. `items.ts` calls it through
`cleanValues` (create, update, bulk update), and so does My Work quick add. Automation rule validation doesn't call it:
the rule builder can't set a Doc cell and offers only "is empty" / "is not empty" for Doc and Location.
`docs.list` takes `boardId` (the docs in that board's Doc cells, sorted by title) or `query` alone (team-wide, the 20
newest). The web board loads `docs.list({ boardId })` into `CellContext.docs` for the chips. Editor:
`apps/web/src/columns/doc/`.

`goal` (item or subitem scope: a subitem's Goal cell is a target of its goal; specs `2026-12-20-tuesday-goals-board-design.md`
and `2026-12-20-tuesday-goals-view-design.md`)
holds how a goal is measured, never the result: `GoalValueSchema` in `columns/types.ts` is `{ measure, target?, start?,
unit?, unitPosition?, status? }`, and `measure` is one of `board_done`, `count`, `sum`, `item`, `subitems` or `manual`.
The cross-field rules sit in the schema: `count`, `sum` and `manual` need a `target` that differs from `start`; the
other kinds refuse `target` and `start`; only `manual` takes `unit`. Its column settings are empty. `checkGoalRefs`
(`actions/goals.ts`) runs next to `checkDocIds` in `cleanValues` and in My Work quick add. See Goals board below.

`location` holds `{ address, lat?, lng? }`. The `locations.search` action calls `ctx.geocoder` (`RunDeps.geocoder`);
without one it returns `unavailable` (the MCP tool `locations_search` exists like every action). `nominatimGeocoder`
(`packages/core/src/geo/geocoder.ts`) queries Nominatim: one request at a time and at least 1 second apart for the
whole server, a 24-hour in-memory cache of 1,000 queries, a 5-second timeout, `User-Agent: Tuesday (+https://tuesdaywork.com)`.
The query is trimmed, single-spaced and lower-cased, and that is also the cache key. Identical searches in flight share
one request, and a fifth distinct search while four are running or waiting fails at once as `unavailable`: actions run
inside a database transaction, so waiting searches must not pile up holding connections. The queue is per server
process, so several instances each keep their own one-a-second pace. The base URL is
`TUESDAY_GEOCODER_URL` (default: the public Nominatim). Editor: `apps/web/src/columns/location/` (Enter searches;
the pin opens the map).

Computed columns. `@tuesday/core/computed`
(`src/computed/`, no package imports, so Client Components import it at runtime) holds the formula language
(`formula.ts`: tokenizer, recursive-descent parser, evaluator; no `eval`), rollup functions, `checkFormula` /
`checkRollup` and `parseTimestamp`. The board works values out on every render (`columns/shared/computed.ts`): cells,
sort keys and filters (`FilterContext.computed`). Item outputs don't carry computed values.
- `rollup` (item scope): `sourceColumnId` (a subitem column of the board) and `function`; `rollupFunctionsFor` says
  which functions fit a source type (numbers, rating, formula: sum/avg/min/max/count; timeline: span/days/count, days
  counting both ends; date: span/earliest/latest/count; others: count). A deleted source leaves the cell empty.
- `formula`: `expression` with `{Title}` references stored as `{<column id>}` (`#start`/`#end` for timelines and span
  rollups), so renames are safe; the settings dialog shows titles (`displayFormula`) and checks with `checkFormula`
  before saving, as the server does. Empty counts as 0 in arithmetic; `DAYS(end, start)` is end minus start; chains of
  formulas reading formulas stop at 10, cycles are refused on save. Errors show as "Error" with the reason on hover.
- Both take `unit`, `unitPosition`, `decimals` for number results; a sum/avg/min/max rollup without its own unit uses
  its numbers source's.
- Both show in a group's summary row (`board/table/summary.ts`, `computedSummary`), worked out from each item's
  computed value: numbers by the column's `summary` setting (sum/avg/min/max/count/none, "Group summary" in the
  settings dialog; unset, an avg, min or max rollup keeps its function and everything else is summed), in the column's
  number format; dates and spans as the group's earliest day to its latest. Text, Yes/No and errors show nothing.
- `columns.create` / `columns.update` run `checkComputed` (`actions/columns.ts`) against the board's columns: on create
  always, on update only when `sourceColumnId`, `function` or `expression` changes value (the board sends every key
  back with a width change).
- `created` / `last_updated` show the item's `createdAt` / `updatedAt` (Created also the creator's avatar; item outputs
  carry `createdBy`). A value written to one (`items.create`, `items.update`, `items.bulkUpdate`, the import engine:
  `validateValues` with `allowTimestamps`, then `splitTimestamps`) sets `created_at` / `updated_at` and is never stored
  in `values`; every other caller is refused, and `null` can't clear it. `parseTimestamp` takes an ISO date-time,
  `YYYY-MM-DD HH:MM:SS UTC`, a date-time without zone (UTC) or a date (midnight UTC).

`columns.convertToPriority` turns a Status column into a Priority column (boards copied from monday keep Priority as a
Status): the type changes, `labels` and `width` stay (label ids too, so item values, automations and form questions
keep working), and `doneLabelId(s)` / `holdLabelIds` go. Only Status columns convert. A Status column's header menu
has Convert to Priority (Lucide Flag) behind a confirm; `use-board.ts` `convertToPriority` adopts the returned column.

Settings live in `columns.settings` and are validated per type by `parseSettings`. `columns.update` merges the
input over the stored settings, so `{ width: 200 }` keeps the labels and their ids; a key sent as `null` is removed.
The type's defaults only fill keys the stored settings lack (a new column, or a column saved before Plan 2c), never a
stored key. The board UI sends `null` for keys it drops (`settingsPatch`). The keys:
- every type: `width` (80–600 px, set by dragging a header edge)
- A new Status column starts with To Do (blue), In Progress (orange), Stuck (red), Backlog (gray) and Done
  (green, the done label), in that order (`columnTypes.status.defaultSettings`); the order is the label picker's and
  the Kanban lanes'.
- status, priority: `labels`, optional `doneLabelIds` (each one of the labels; `[]` means none; the settings dialog's
  "Counts as done" checkboxes write it and drop the older single `doneLabelId`, which is still read). Done and On hold
  read only the board's Status column (its first status column not titled "Priority"), so the dialog shows those checkboxes for Status only; Priority shows its
  labels and their order
- dropdown: `options`, `multiple` (default true)
- numbers: `unit`, `unitPosition` (`left`/`right`), optional `decimals` (0–4; unset shows up to 2), `summary`
  (`sum` default, `avg`, `min`, `max`, `count`, `none`)
- date: `includeTime` (default false), `highlightOverdue` (default true)
- people: `multiple` (default true), `countsForMyWork`, `defaultToCreator` (off by default; "Assign new items to the
  person who creates them"): `items.create` puts the caller in the column when no value was sent for it (`null` means
  nobody). Forms, automations and incoming email act for the person who set them up, so they never fill it in, and
  neither does an import; rating: `max` (5–10, default 5); timeline: `showDuration`

`validateValues` also checks a rating against the column's `max` and allows one person or option when `multiple` is
false. The done rule (progress rollups, overdue dates, the "overdue" filter, the workspace and folder pages) reads the
Status column: the first status column not titled "Priority" (trimmed, any case; `firstStatusColumn` and
`isTitledPriority` in the web, `statusColumnOf` in core). It is that column's
`doneLabelIds`, else its `doneLabelId`, else labels named "Done", else green labels (`apps/web/src/columns/shared/done.ts`,
core's `doneLabelIds` in `src/my-work/assignment.ts`). Marking an item done sets the first done label in label order.

## Workspace, board and folder appearance
- `workspaces`, `boards` and `folders` have `icon` and `color` columns (defaults `folder`/`gray`, `layout-grid`/`blue`
  and `folder`/`gray`; `FOLDER_APPEARANCE` and the others in `appearance.ts`), set through `workspaces.create|update`,
  `boards.create|update` and `folders.create|update`, all validated by `IconInput`/`ColorInput` in
  `actions/workspaces.ts`. `folders.list` and `folders.get` (the folder, its subfolders and its board rows from `boardSummaries`) return them. The folder
  columns came in migration `0031_folder_appearance`; `0013` already grants table-level UPDATE on `folders`.
- The curated lists (120 canonical Lucide names, 16 colors) are in `packages/core/src/appearance.ts`, exported as
  `@tuesday/core/appearance`. That file has no imports, so Client Components may import it at runtime. The first 60
  icons are the original list and keep their order; stored names never change. `apps/web/src/components/appearance/icons.test.ts` checks
  each name is Lucide's canonical one (its component's `displayName`), not an alias.
- The web renders icons from a static map of named Lucide imports (`components/appearance/icons.ts`), so only those
  120 icons are bundled. The colors are the label tokens (`--label-<color>`; `indigo` was added as the 10th, and
  lime, amber, cyan, sky, violet and rose on 2026-11-28). Icons render in their colour's text tone with no tinted
  square (`components/appearance/appearance-square.tsx`).
- `AppearancePicker` (`components/appearance/appearance-picker.tsx`): a search field, a scrolling 8-column icon grid
  and the colour swatches. `filterIcons` (`icon-search.ts`) matches part of a name (spaces as dashes) or a keyword
  from `ICON_KEYWORDS` that starts with the query (money, legal, hiring, support, …), in the list's order.
- The picker sits on sidebar board and folder rows, the board header and the folder page header (`folder-view.tsx`,
  `size="md"`); subfolders on the folder page show their icon in their colour. Changes show at once and roll back if
  saving fails (`use-appearance.ts`).

## Boards in folders and the sidebar order
- `boards.folder_id` (null = the workspace root; `on delete set null`) and `boards.position` (double precision, not
  null), migration `0029_board_folders` with index `boards_folder_idx` on `(account_id, workspace_id, folder_id)`. It
  backfilled positions 1..n per workspace in creation order. No new grant: `0003` grants table-level UPDATE on `boards`.
- Folders and boards in one parent (the workspace root or a folder) share one position space. `nextPosition` in
  `actions/folders.ts` takes the max over both tables, so `boards.create` (optional `folderId`), `folders.create`, a
  folder's parent move and the import engine all put the new entry last in its parent.
- `boards.update` takes `folderId` (uuid, or null for the root) and `position`; moving without a position puts the
  board last in the new parent. Another account's folder is `not_found`, another workspace's `invalid`
  (`boardFolder`). `boards.list` returns `folderId` and `position`, ordered by `position`, then `createdAt`.
- `folders.delete` refuses a folder with boards in its subtree unless `recursive`; recursive soft-deletes those boards
  too, logs their `boardIds` and emits `board.deleted` for each, and undo restores them in their folders.
- Tie-break: the backfill gave boards 1..n while existing root folders already had 1..m, so old entries can share a
  position. The sidebar orders a parent's entries by position, then folders before boards, then `createdAt`
  (`components/shell/sidebar-order.ts`). A drop next to tied neighbours renumbers that parent 1, 2, 3, saving only the
  entries whose position changes.
- Web sidebar (`sidebar-workspace.tsx`, `sidebar-tree.tsx`): each workspace shows one tree, "Boards and folders in
  <ws>", then "Docs and files in <ws>". Boards and folders drag with `@dnd-kit/react`, pointer sensor only (the
  keyboard sensor is off so Enter on a row link still navigates; keyboard users use the row menus). Board rows drop
  above or below (halves); folder rows above (top quarter), inside (middle half, goes last, the folder opens) or below.
  A 2px `cell-focus` bar marks the landing edge, a `cell-focus` ring marks "inside". The new position is halfway
  between the new neighbours, ±1 at the ends. A drop past 3 folder levels or into itself is refused with a toast.
  Moves are optimistic and roll back with "We couldn't move that. <message>".
- Row menus (`<name> board menu`, `<name> folder menu`, `min-w-48` so items stay on one line): boards have Move to
  folder… (a dialog, `Move “<name>”`, listing "Top of the workspace" and the folders indented by depth, the current
  place checked), Move up, Move down, Hide from my My Work (see My Work and Inbox) and Delete board; folders have Move
  up, Move down and Delete folder. The buttons show on hover
  and focus, always on touch, 44px on `pointer-coarse`.
- Delete board (`components/delete-board-dialog.tsx`), from the sidebar row menu or the board header's Board menu:
  confirm `Delete “<name>”?` with "Its N items, groups, columns, updates and files go with it. You can undo this right
  after." (N is top-level items; the number is left out while it loads), buttons Delete board and Cancel. Then a
  `Deleted “<name>”` toast with Undo (`undoLatest` on `boards.delete`), and `/my-work` if that board was open.
- Delete folder (`components/delete-folder-dialog.tsx`, copy and checks in `components/delete-folder.ts`), from the
  sidebar folder menu: confirm `Delete “<name>”?` with "Its 1 subfolder, 2 boards and 1 doc go with it. You can undo
  this right after." (counts at any depth from the sidebar's tree, zero counts left out), buttons Delete folder and
  Cancel. It runs `folders.delete` with `recursive: true`, toasts `Deleted “<name>”` with Undo, and goes to the
  workspace page if the open page was the folder or anything inside it.
- `e2e/sidebar-board.spec.ts` (CI only) covers Move to folder from the menu, Delete board and Delete folder with Undo, and Add view →
  Form then Delete form.
- Indent (`NEST` in `sidebar-tree.tsx`): a workspace's or folder's children start where its icon starts (28px in for
  a workspace header: chevron, gap-1, icon; 24px for a folder row: chevron, icon), with the guide line under the
  parent's chevron. Board rows and docs/files rows have no left padding of their own, so a child's chevron or a leaf's
  icon sits under the parent's icon and boards, docs and files line up at each level.

## Workspace order
- `workspaces.position` (double precision, not null), migration `0035_sidebar_my_work_polish`, which backfilled
  1..n per account in creation order. No new grant (`0003` grants table-level UPDATE on `workspaces`).
- `workspaces.create` puts a new workspace after the account's last (`nextWorkspacePosition`, max + 1).
  `workspaces.list` orders by `position`, then `createdAt`. `workspaces.update` takes `position`; it is logged with the
  old and new position in `before`/`after` like the other fields (not in `activity.undo`'s list, like `boards.update`).
- Web: `components/shell/workspace-order.ts` (`planWorkspaceDrop`, `planWorkspaceStep`, `applyWorkspacePlan`) gives the
  midpoint between the new neighbours, ±1 at the ends, and renumbers every workspace 1, 2, 3 when they tie, saving
  only those whose position changes. `sidebar.tsx` wraps the workspace list in its own `DragDropProvider` (the board
  tree's provider is nested inside each section): the name is what you pick up (not while renaming), the whole
  section is the drop target, halves above or below, with the same 2px `cell-focus` bar. The `<name> workspace menu`
  (a `RowMenu`) has Move up and Move down, disabled at the ends. Moves are optimistic and roll back with "We couldn't
  move that. <message>". The hidden sidebar's rail follows the server's order.

## Workspace page
- `workspaces.get` (`actions/workspace-contents.ts`, its own file like `folders.get`): the workspace, its root boards
  (by position, then createdAt), every folder in depth-first tree order (siblings by position, then createdAt), each
  with `path` (its ancestors' names), its own `boards` and its own `docs` (by title), then root docs (by title) and
  root files (no folder, doc or item, by createdAt). Folder files are left out. One `boardSummaries` pass covers root
  and folder boards; one docs query covers root and folder docs.
- Board rows on `workspaces.get` and `folders.get` come from `boardSummaries` (`actions/board-summaries.ts`): item
  count and last change, `status` (the first item Status column's labels in label order with counts, and `none` for
  no value or a deleted label; null without a Status column), `overdue` (top-level items not done whose `itemDate` is
  before the caller's today, `callerToday`; 0 when the first Date column has `highlightOverdue: false`), `done` (on a
  Done label), `stuck` (on a red label that isn't Done: `stuckLabelIds` in `my-work/assignment.ts`) and
  `dueThisWeek` (not done, dated today through Sunday, My Work's "This week"). Two queries for any number of boards:
  the columns, then one count over `items` grouped by board, top-level, status value, "date passed" and "this week"
  (per-board column ids through `case board_id when ... end`, `caseByBoard`). `boardSummariesWithAttention` also
  returns `overdueStuck`, so Needs attention's total is exact.
- `workspaces.overview` (`actions/workspace-overview.ts`): `summary` (sums over every board: boards, items,
  `withStatus`, done, overdue, due this week, stuck), `needsAttention` (overdue or stuck top-level items, not done:
  the caller's first, then overdue before stuck-only, oldest date, name; up to 50 of at most 500 candidates, with an
  exact `total`), and `activity` (the 15 latest `item` and `board` entries whose board is in the workspace and not
  deleted, joined through `coalesce(items.board_id, activity.target_id)`, with item and board names and the titles of
  the columns the entry touched).
- Web: `/workspaces/[workspaceId]` loads `workspaces.get`, `workspaces.overview` and `members.list` together; the
  overview and members are optional (the page shows the contents without them). `workspaces/workspace-view.tsx`
  draws one column: the summary line (`summary-line.tsx` over `summary-line-model.ts`), Needs attention
  (`needs-attention.tsx`), root boards, folder groups (`folder-groups.tsx`: each folder's boards, then its docs, or
  "No boards or docs"), root docs and files, then Recent activity (`workspace-activity.tsx`, wording in
  `activity-sentence.ts`). Board rows are shared with the
  folder page (`folders/contents-sections.tsx`) and size to their list (`@container`); the status bar is
  `folders/status-bar.tsx` over `status-bar-model.ts`. In the sidebar the workspace name is a link (click opens the
  page and the tree, double-click renames, drag reorders) and the header row is active on its page; the rail menu's
  first row links to it. The phone top bar shows the workspace's name there (`page-title.ts`).
- Deleting a workspace: `workspaces.delete` is `role: "admin"` and permanent (the database cascades to its boards,
  folders, docs and file rows; stored file bytes stay on disk, as for every delete today). Admins see Delete workspace
  last in the sidebar's workspace menu, the rail's workspace menu and the page header's ⋯ menu (`Workspace menu`).
  `components/delete-workspace-dialog.tsx` asks for the workspace's name (`nameMatches`) and says what goes
  (`deleteWorkspaceDescription`, both in `components/delete-workspace.ts`); `useDeleteWorkspace` toasts, goes to My
  Work when the page is inside the workspace (`pageInWorkspace`) and refreshes. The counts come from the sidebar's
  lists; the page loads them for admins with `loadWorkspaceLists` (`server/sidebar-data.ts`), alongside its other
  calls.

## Goals board
A goal is an ordinary item on an ordinary board; its Goal cell fills
its own progress and status from the team's other boards. There is no Goals page and no goal table, and no migration
(values live in `items.values`).
- **Value:** see `GoalValueSchema` and `GoalWhere` in `packages/core/src/columns/types.ts`. A `where` narrows by a Status,
  Priority, Dropdown (any option matches) or Checkbox column of the source board (`GOAL_WHERE_TYPES`); a `sum` adds up a
  Numbers or Rating column (`GOAL_SUM_TYPES`).
- **Write checks:** `checkGoalRefs` checks only ids newly written, so a goal whose source was deleted later does not
  block other edits to the row. The board and item must be live and the group, column and labels must belong to the
  source board, else `not_found` (another team's id, or a missing group, column or item) or `invalid` with
  `details.fields` (a group of another board, a wrong column type, unknown label ids).
- **`goals.progress({ boardId })`** (read, member; `actions/goals.ts`) returns one entry for each top-level item with
  a value in a Goal column (at most 500). `current` and `target` come from: `board_done`, the done items of the board
  (or group) over all its items, by the source board's done rule (`statusColumnOf`, `doneLabelIds`); `count`, the items
  matching `where` against the value's `target`; `sum`, a Numbers or Rating column added up over those items, with the
  unit and position of its Numbers column; `item`, 1 when that item is done (or matches `where`) over 1; `subitems`,
  the goal item's subitems done by the goal board's first subitem Status column over all of them; `manual`, the value's
  `current` over its `target`. Only top-level source items count. It runs one aggregate query per source board (not
  per goal), plus a few fixed reads. A deleted board, group, item or column gives `problem` (`source_missing`,
  `column_missing`, `no_status_column`) and no ratio.
- **Status** (`goals/status.ts`, pure): `ratio` is `(current - start) / (target - start)`, never below 0, null when it
  cannot be worked out. A person's `status` override wins (`statusAuto` false). Else a problem gives none, done gives
  `achieved`, a due date before the caller's today gives `overdue`, and with a due date and a ratio the goal is
  `on_track` when the ratio is within 0.10 of `expected`, else `behind`. `expected` is the share of the span from the
  start day (the Timeline start when the board dates items by a Timeline, else the day the item was created) to the due
  date (`itemDate`) that has passed. An `item` goal has no pace, so it is done, overdue or without a status.
- **Template:** `boards.create` takes `template: "goals"`: a "Goals" group, the item columns Owner (People), Progress
  (Goal) and Due date (Date), the subitem columns Owner, Status, Progress (Goal) and Due date, `views: ["goals"]` and
  the `target` icon.
- **Targets**: a goal measured by `{ kind: "targets" }` is the mean of
  its subitems, each a target with its own Goal value in the board's first subitem Goal column (`board_done`, `count`,
  `sum`, `item` or `manual`; `subitems` and `targets` are refused there). `goals.progress` returns target entries after
  their goal (`parentId`, `name`; due falls back to the goal's; 500 goals and 500 targets at most). For the goal,
  `target` is the number of targets, `current` how many are done, `ratio` the mean of each target's ratio capped at 1
  (a target that is not connected or has a problem counts 0), and it is done when every target is.
- **`goals.preview({ value })`** (read, member) returns what `goals.progress` would for a value before it is saved
  (`current`, `target`, `start`, `ratio`, `done`, unit, `source`, `problem`), and writes nothing. It refuses `subitems`
  and `targets`, and keys field errors under `value`. The connect step's "Right now" box reads it.
- **`goals.forBoard({ boardId })`** (read, member) returns the goals on other boards that count this one: a measure
  of items done, a count or a sum on the board, or one item that is on it. A target that counts the board lists its
  goal, once; the board's own Goal cells are left out. Each entry has `boardId` and `boardName` (where the goal is),
  `itemId`, `name`, `ratio`, `done`, `status` and `problem`, read with `goals.progress`'s own code (`boardProgress`) for
  each holding board (at most 10 boards, 20 goals). The board page loads it with the board, and the header shows it
  beside the board's name (`board/goals/board-goals.tsx`): one goal is a chip with a 16px ring, its name and percent
  that opens the goal (`/boards/<its board>?item=<goal>`); several are "3 goals" with a list. `use-board.ts` reads it
  again 1.5 seconds after a saved item change, only while the board has such goals.
- **Goals view** (web, `apps/web/src/board/goals/`): `goals` is an added view (`BOARD_ADDED_VIEWS`, stored in
  `boards.views`, first in tab order). A board that has it is a goals board (`isGoalsBoard` in `board/url-state.ts`):
  its items show only as goal cards, so it has no Table or Kanban tab, it opens on Goals, and an old `?view=table` or
  `?view=kanban` link shows Goals (`defaultView`, `shownView`). Goals has no Remove view, and Add view never offers Goals (`viewsToAdd`): a goals board comes only from "New goals"
  (`boards.update` still accepts `goals` in `views`), and on a goals board Add view offers nothing and the tab row is
  left out while Goals is the only tab. Migration
  `0059_goals_view.sql` added the view to the goals boards made from the template before it (the `target` icon and an
  item Goal column); another board with a Goal column keeps its table and its Goal cells. Each top-level item is a
  card: a ring in the status colour, the number, a chip that opens the source board, the targets with their own bars,
  a footer with the owner and the due date, and a dashed card for a goal that is not set up. Status chips above the
  cards filter them (`goals/summary.ts`, local state, not saved). The toolbar is New goal and Search
  (`BoardToolbar`'s `searchOnly`), and Automate shows only when the board has rules (`AutomateButton`'s
  `onlyWithRules`). With more than one group, every group shows its title (an empty
  one too, unless the view is searched or filtered): the title renames in place and has the table's group menu
  (`table/group-menu.tsx`: Color, Move up and down, Add group, Delete) and its own New goal. A goals board's columns
  can't be changed in the web app (that was the table's job); the item panel edits a goal's other fields. A goal is made and
  edited in one dialog (`goals/goal-dialog.tsx`): the name, the form
  (`columns/goal/goal-form.tsx`: how it's measured as a list of rows, `measure-rows.tsx`), the due date and the owner,
  beside a live preview of the card (`goals.preview`). New goal is one `items.create` with every value; an edit saves
  the Goal value, then the name, due date and owner. A table's Goal cell opens the same form in a popover
  (`editor.tsx`) without the name, date, owner and preview. "New from today" on a counted or summed goal is a draft
  flag, not a new field: it saves `start` as the source's number at that moment and `target` as that plus the number
  typed (`buildGoal` in `draft.ts`), and such a goal shows what was gained, `current - start` of `target - start`,
  wherever its numbers show (`countsGained` in `value.ts`). On a goals board the item panel's subitems section reads
  "Steps" or "Targets" for a goal measured by them and is left out otherwise, unless the goal already has subitems
  (`panel/panel-subitems.tsx`).
- **Elsewhere:** forms, import and automation rules never set a Goal cell; rules can check "is empty" / "is not empty"
  (`automations/validate.ts` refuses a Goal value). MCP, REST and the CLI get `goals_progress` like every action; the
  value shape is in the `columns.create` description (`GOAL_HELP`) and `packages/cli/SKILL.md`.
- **Web** (`apps/web/src/columns/goal/`): the board page loads `goals.progress` when the board has a Goal column
  (`app/(app)/boards/[boardId]/page.tsx`) and `useBoard` keeps it in `CellContext.goals`, keyed by `goalKey(itemId,
  columnId)`. It is fetched again through `uiCall` after any saved item change on that board, and the latest answer wins.
  The cell is a bar, the numbers and a status pill; a problem shows muted text and an unloaded cell shows "–". The
  editor saves through `CellContext.saveValue` (the refusal comes back as field errors and the editor stays open; Undo
  works). The cell sorts by ratio and filters with "is empty" / "is not empty". "New goals" is in the sidebar
  workspace menu (name field filled with "Goals") and on the workspace and folder pages (created at once). Add column
  hides Goal for subitems.

## Web app (`apps/web`)
- Next.js 16 App Router. `src/lib/core.ts` creates the process-wide `db`, `bus` and `auth` (cached on
  `globalThis` so dev reloads reuse them) and exports `getCaller(headers, via?)` and
  `call(caller, name, input)`. It is the only file in `apps/web` that creates a database handle.
- Server Components load data with `call`. Client Components change data through one Server Function,
  `uiCall` (`src/server/ui-call.ts`), which returns `Result<T>` instead of throwing. Client Components import
  only types from `@tuesday/core`, except `@tuesday/core/appearance` (see Workspace and board appearance).
- Board state and view controls: see Board UI. Sign-in and onboarding: see Sign-in.
- Column types: one folder per type in `src/columns/` with its renderer, editor and sort key, collected in
  `src/columns/registry.ts`. Progress (`src/columns/progress/rollup.ts`) rolls up the board's first subitem
  status column with the done rule in Column types.
- Timeline cells (`src/columns/timeline/index.tsx`): a 24px pill
  whose left part fills with the days passed (`timelineProgress` in `columns/date/value.ts`, the start day counts) in
  the item's group colour (`CellContext.groupColor`, set by `board/use-board.ts`; "gray" elsewhere) over
  `--timeline-track`. The label is drawn twice, once in `--timeline-track-on` and once in the group's `-on` colour
  clipped to the filled part, so it reads on both. Text is `formatTimelineShort` ("Dec 8 – 12", "Nov 28 – Dec 4",
  "Dec 8", the year when either end isn't this year); hover swaps it for the day count, unless "Show the duration" is
  on, which shows it after the dates. Ended and not done: the whole pill is red with an alert icon and "Overdue". An
  empty cell shows "Set dates" on hover. The editor is a range calendar (`components/ui/calendar.tsx`, react-day-picker
  v9, weeks from Monday; two months from 640px, else one): the first click picks the start, the next the end
  (`nextTimelineRange`; an earlier day restarts, the start day again makes one day, a click after a full range starts a
  new one); Clear and Done (a start alone saves one day), a click outside saves like Done, Escape cancels.
- Theme: see `DESIGN.md` at the repo root. Tokens are OKLCH CSS variables in `src/app/globals.css`: neutral surfaces,
  a blue primary, a soft (`--label-<c>`, `--label-<c>-fg`) and a solid (`--label-<c>-solid`, `--label-<c>-on`) tone per
  label colour, `--row-selected` and `--shadow-edge`. `src/app/tokens.test.ts` (with `src/lib/oklch.ts`) checks every
  text/fill pair for 4.5:1 in light and dark. The font is Hanken Grotesk (`next/font/google`); radii are 4px
  (`rounded-sm|md`) and 8px (`rounded-lg|xl`).
- Shared UI pieces: `undoToast` (`lib/undo.ts`) is the only
  way to show an Undo toast (ten seconds). `components/item-sheet.tsx` is the item panel for pages that aren't a board
  (My Work, the Inbox); it loads the item's board as its own team and closes with a toast when the item is gone.
  `openOnBoard` (`lib/open-on-board.ts`) takes a panel's board link to the board, switching team first when needed.
  `components/shell/account-menu.tsx` is the sidebar's Account menu. These are pure and each has a test: `foldFields`
  (`board/panel/fold-fields.ts`, which panel fields show), `isPriorityLike` (`columns/shared/priority-like.ts`, a
  priority column or a Status titled "Priority", drawn soft), `personColor` (`columns/people/value.ts`, a person's
  avatar tint), `byDateThenPriority` (`my-work/row-order.ts`, applied in `my-work/grouping.ts` because the cross-team
  merge sorts by score only) and `inboxKey` (`inbox/keys.ts`). `duplicateBoard` (`server/duplicate-board.ts`) copies a
  board through actions and can leave a partial copy if a later step fails.
- Find and undo:
  - `items.search` returns `boardName` and `status` (`{ name, color }`, or null) on each result, so one call draws a
    palette row. One extra query loads the result boards' columns (`ctx.own(columns)`, no query per item). The status
    is the item's value in the board's first Status column not titled "Priority" (`statusColumnOf`); a subitem reads
    the board's subitem-scope Status column. `color` is the stored token name, not a hex value.
  - The palette (`components/shell/command-palette.tsx`, a `Dialog` with cmdk's `Command`, mounted once by
    `app/(app)/layout.tsx` through `AppShell`'s `overlays`) takes its boards, docs, folders and workspaces from the
    sidebar's tree in the browser (`flattenTree` and `rank` in `palette-data.ts`), and its items from `items.search`
    through `uiCall` (150ms after the last key, from two characters, limit 20; a newer query or closing drops a late
    answer). `opensPalette` decides which keys open it; the sidebar's Search row sends the `OPEN_PALETTE` window
    event, so only the palette listens for keys. Commands are in `palette-commands.ts`; `availableCommands()` leaves
    out Show keyboard shortcuts on a page with no shortcuts button, and a command runs after the dialog has closed and
    focus has returned. Recent is `tuesday:recent:<teamId>` in `localStorage` (five entries; `RecentTracker` records
    boards and docs as they are visited, and the palette records what it opens, an item without its status).
    New task, Plan my day and Shut down go to `/my-work?do=new|plan|shutdown`, which My Work reads once, then clears
    from the address (`history.replaceState`); `PlanDialog` and `ShutdownDialog` take `autoOpen` and `onClosed`.
    `lib/sign-out.ts` is the Account menu's and the palette's Sign out.
  - ⌘Z: the stack is a module, `lib/undo-stack.ts` (`undoStack`, 20 entries, this tab only; not a context), and
    `components/shell/undo-shortcut.tsx` (mounted in `AppShell`) listens for the key, never in an input, textarea,
    select or editable node (`isUndoKey`), pops an entry and runs it. Runs are queued, so two quick presses step back
    one change at a time. `undoToast` (`lib/undo.ts`) pushes one entry per toast; its Undo button and ⌘Z share one
    guarded `run`, so a change is never undone twice. Board edits (`use-board.ts` `pushUndo`: cell change, rename,
    move; labels from `board/edit-label.ts`) push after the server accepts them; deletes push through their toasts.
    My Work cell edits do not push, only its Done toast does. An undo body returns its outcome (`undoOutcome`): a
    failed `Result` shows its message and no "Undid: …" toast. `undoLatest` lists the last 50 activity entries of the
    target (each `activity.undo` logs its own row, so 5 lost sight of older edits) and takes the newest not-undone
    entry of that action whose `via` is not "automation", so ⌘Z reverts your change and not one a rule made to the
    same item afterwards. A teammate's newer UI edit to the same item can still be undone by ⌘Z.
  - Activity wording: `actorName` and `activitySentence` (`workspaces/activity-sentence.ts`) name the rule in curly
    quotes for `via: "automation"` ("An automation" when the rule is gone), and every action core logs has a sentence,
    with a fixed default, so no list prints an action id. The item panel's `activityLine`
    (`board/panel/activity-format.ts`) uses the same `actorName`. `boards.update` reads "changed the board's settings", which a saved view also logs.
  - Shut down (`my-work/shutdown-dialog.tsx`): after confirm, the dialog stays open on a closing step built from the
    teams that confirmed, titled by `shutdownSummary` (`my-work/shutdown-summary.ts`); My Work reloads when the dialog
    closes, not at confirm, unless it was closed while confirm was still running.
- End-to-end tests: Playwright specs in `e2e/` run against `next start` with `TUESDAY_E2E=1`, in CI's `e2e` job.
  The test-only routes are `GET /api/test/magic-link?email=` (the latest captured sign-in link) and
  `POST /api/test/seed { boardId, count }` (creates "Seeded item 1..N"). `e2e/perf.spec.ts` checks that a
  5,000-item board marks `board-rows-rendered` in under 1 s (2.5 s on CI runners) and logs the number.
  `e2e/board-polish.spec.ts` covers a status filter kept in the link, grouping by status with the last view
  restored, and the icon picker in the board header and sidebar. `e2e/calendar.spec.ts` adds the Calendar from Add
  view, adds an item on today through the day's "+", opens it from its chip and removes the view (no drag).
  `e2e/timeline.spec.ts` adds the Timeline, adds a Timeline column from its empty state, sets an item's range in the
  table's Timeline cell (clicking two days in its calendar), opens the item from its bar and removes the view (no drag).

## Board UI (apps/web)
- `board/use-board.ts` keeps confirmed items plus pending ops (`items-store.ts`: create, update, move, delete,
  leave, comment) and syncs each through `uiCall`; a refused op rolls back with a toast. `postComment` (the update composer
  in `panel/comments.tsx` posts through it) adds 1 to the item's `commentCount` at once and keeps it on commit, since
  `comments.create` returns the comment, not the item; a reload brings the true count. Column, group and board changes apply at once and
  restore the previous board on failure.
- The board view (`board/view/`) is client-side state in the URL, so a filtered view is shareable:
  `q` search, `who` people (`me` = whoever opens the link), `f` filter rules as JSON `[[columnId, op, value?], …]`
  joined with AND, `sort` (`<columnId|name>.<asc|desc>,…`), `g` group by (`groups`, `col.<id>`,
  `date.<id>.<week|month>`), `hide` column ids. `view` (table/kanban/calendar/timeline/form), `item` (open item) and
  `form` (the Form tab's open form) are separate (`board/url-state.ts`), as are the Calendar's `cal` and `month` and
  the Timeline's `cal`, `from` and `zoom`. The last view per user and board is kept in `localStorage` under
  `tuesday.view.<userId>.<boardId>` (no search text) and restored when a link has no view parameters. There are no
  server-side saved views.
- `view/apply.ts` runs search (a matching subitem keeps its parent) → person (any People column) → filters → sort on
  top-level items, then builds sections (`view/group-by.ts`): board groups, the labels of a status/priority column,
  combinations of dropdown options or people, or date buckets by week (Mondays) or month, with a "No <column>" section
  last.
- The table turns sections into virtual rows (`board/rows.ts`: group header, items, subitems, an add-item row, and a
  summary row with label bars, number sums/averages (Numbers, Formula and Rollup columns), avatars and date ranges; an
  empty section has no summary row),
  rendered with TanStack Virtual so only on-screen rows are in the DOM. The kanban turns them into lanes; it defaults
  to the first status column. Items move between sections only when grouped by board groups (`items.move`) or a
  status/priority column (sets the value). The table drags rows by their handle (see Board rows below).
- Add rows: `newItemTarget` (`board/new-item.ts`) says where a section's new item goes: a board group itself; a
  status or priority section, the board's first group with that label set ("No status" leaves it empty); sections by
  date, person or dropdown take none. The table's add row (`table/add-item-row.tsx`) is a full row on the column
  template, and each kanban lane ends with the same field; both use `InlineAdd` (`board/inline-add.tsx`): Enter adds
  and stays open, blur adds what was typed, Esc clears (`addRowAction`). An empty board still shows its lanes when one
  takes new items. A subitem add row adds to the parent's board group.
- Column settings (`table/column-settings/column-settings-dialog.tsx`) is `sm:max-w-2xl`; the header stays and the
  body scrolls inside (`max-h-[70vh]`). Status, Priority and Dropdown options (`label-settings.tsx`) reorder by
  dragging a `GripVertical` handle ("Reorder <label>"), with dnd-kit's pointer and keyboard sensors (Space or Enter
  picks up, arrows move, Space or Enter drops, Escape cancels the drag without closing the dialog); `moveLabelTo` in
  `columns/shared/labels.ts` moves the option. There are no up/down buttons.
- Groups: the group menu's Delete group confirms with the live item and subitem count (`table/group-delete.ts`), calls
  `groups.delete` with `deleteItems: true` and reloads the board.
- Groups reorder by dragging the handle that shows at the left of a group's header on hover, or with the group menu's
  Move up / Move down (the way on touch screens). `table/group-order.ts` finds the landing spot from the rows: before
  the group under the pointer over its top half, after it over its bottom half. `api.moveGroup` saves one
  `groups.update` position through the same `table/reorder.ts` as columns. Every view lists groups in this order.
- Columns reorder by dragging a header (native HTML drag and drop, a 2px `cell-focus` bar on the landing edge) or the
  column menu's Move left / Move right (past the next visible column). `table/reorder.ts` gives the new `position`, the
  midpoint of the new neighbours in the scope's full order (hidden columns included), sent with `columns.update`; when
  no midpoint fits it renumbers the scope 1, 2, 3 with one update per column. The Item column is not part of it and
  stays first. A drag that starts on the resize handle resizes instead.
- Board table: the grid sets `aria-activedescendant` to the active cell (`cellDomId`). The shortcut list is a button at the
  right end of the table toolbar (arrows, Enter, Esc, ⌘K, ?). New groups take their colour from `nextGroupColor`
  (`columns/shared/labels.ts`), which skips green, orange and red. Save state shows "Saving…", then "Saved" for 2 s.
- The header has the board name, quiet actions (Forms, Automate, New group) and underlined view tabs
  (`board/view-switcher.tsx`: `VIEW_TABS`, with view names in `BOARD_VIEWS` in `board/url-state.ts`). See Board views
  for which tabs show. The toolbar
  starts with the primary New item button: it adds "New item" to the first group (`board/new-item.ts`) and, once
  `createItem` resolves to the saved id, the table selects the row and opens its name (the kanban opens the item
  panel). Status and priority cells fill with the label's solid tone; a 4px group bar (`table/group-bar.tsx`) runs
  down the name cells, the add row and the summary row; the sticky name column shows an edge shadow only while the
  table is scrolled sideways (`data-scrolled-x`, `STICKY_EDGE`). Kanban lanes have solid headers and cards show the
  first visible People and Date columns (`kanban/card-fields.ts`). Empty boards and views use
  `components/empty-state.tsx`: with `art` (a picture from `components/empty-art.tsx`) it is a centred full-page
  empty state (Inbox, My Work, a board without groups or a kanban without items); without, a quiet line.
- Board rows, in the table:
  - Selection: `board/table/selection.ts` is pure (`Selection` `{ ids, anchor }`, `checkRow`, `setItems`,
    `extendTo`, `prune`). `SelectionProvider` / `useSelection` (`board/selection-context.tsx`) holds one per board, mounted around
    the Table view only, so switching view or board forgets it; `board-table.tsx` prunes it whenever `api.items`
    changes. Rows are `memo`ised and get a boolean `checked`. Saved items and the subitems of expanded ones are
    selectable, one kind at a time: ticking the other kind starts a new selection, and folding a parent drops its
    subitems. For subitems the bulk bar uses the subitem columns and has no Move to.
  - Commands: `RowCommandsProvider` (`board/table/row-menu.tsx`) is mounted once per board and holds the Delete and
    Move to confirms; the ⋯ menu, the right-click menu (`components/ui/context-menu.tsx`) and the bulk bar
    (`board/table/bulk-bar.tsx`) all call it. `rowActions` (`row-actions.ts`) builds the menu's items. `use-board.ts`
    has `bulkUpdate`, `bulkMove`, `bulkDelete`, `duplicateItem`, `moveItemsTo` and `moveToBoard`.
    Move to offers the sections the view shows (`moveOptions` in `view/group-by.ts`): the board's groups, or, grouped by
    a status-like column, its labels, where moving sets that column (`moveTarget`, as a drag does). Grouped by people, a
    dropdown or a date it offers only another board, so a move never lands in a group the person can't see.
    Move to another board: `askMoveToBoard(ids)` keeps top-level items in board order (at most `MOVE_BOARD_LIMIT`,
    50), loads the team's other boards with the `teamBoards` server function (`server/team-boards.ts`:
    `workspaces.list` and `boards.list` as the active team, which a board page always is) and opens `MoveToBoardDialog`
    (`components/move-to-board-dialog.tsx`, which reads the picked board's groups with `boards.get`).
    `moveToBoard(itemIds, boardId, groupId?)` begins one `leave` op per item (`items-store.ts`: the item and its
    subitems go, pending and on commit), calls `items.moveToBoard` one item at a time and stops at the first
    refusal, rolling back the rest, so only unmoved rows come back. It has no undo entry (`activity.undo` doesn't
    cover a board move). The titles and toast text are in `board/move-to-board.ts`. Each is optimistic and rolls back
    with the action's message. A batch is one `undoStack` entry whose undo runs `undoLatest` for every id in turn
    (`undoEach`), then refreshes. Bulk delete's toast and ⌘Z share that entry. Over 500 ids a command shows a message
    and sends nothing. `duplicateItem` creates the copy in the same group, copies the values a new item can take (not
    files, read-only or computed columns), then moves it to `positionAfter` the original.
  - Drag (`board/table/row-drag.ts`, `@dnd-kit/react`, `PointerSensor` only): the handle is the draggable element, so
    a click is not a drag (5px, or 200ms held). No drop targets are registered. On every pointer move and grid scroll
    `locate()` asks the virtualiser for the row under the pointer (`getVirtualItemForOffset`, so rows not rendered
    count too) and `dropTarget(rows, overKey, side, dragged)` turns it into `{ groupId, index, bar, end? }` on the
    rows as displayed; `siblingIndex` maps that slot to the group's full list, so rows a filter hides keep their place,
    and `dropPositions` gives the dragged rows positions spread through the gap. `moveItemsTo` sends one `items.move`
    per row, and sends nothing when `changesOrder` says the drop changes nothing. Positions are floats and are not
    renumbered. The dragged row stays mounted while it scrolls out of view (a `rangeExtractor`). A sort blocks
    reordering; grouped by a status or priority column a drop sets the value through the kanban's `moveTarget`.
- Phone:
  - `usePhone` (`lib/use-phone.ts`, moved out of the Calendar) is `useSyncExternalStore` on `(width < 48rem)`; it is
    false on the server and on the first client render. `board-view.tsx` calls it: on a phone the Table view renders
    `BoardList` (`board/list/board-list.tsx`, `{ sections, subitems, columns }`) instead of the table block, without
    `SelectionProvider`, `RowCommandsProvider`, `BoardTable` or `BulkBar`. The table's wrapper is `max-md:hidden` and
    the list's `md:hidden` (the same 48rem line), so the table that mounts for the hydration render is never painted.
    Crossing 768px swaps them and loses the scroll position; the open item is in the URL and `ItemPanel` sits outside
    the branch.
  - `BoardList` takes `result.sections` like the table, builds rows with `buildRows` (sections with no rows dropped, no
    summary rows, subitems never expanded), uses `newItemTarget` for each section's add target and `useCollapsedGroups`
    (shared with the table and the timeline), and is virtualised: group header 48px, item 44px, add row 44px, in 16px
    gutters. An item row is a one-line button that calls `openItem`: the name, then at the right the date and the status
    pill. Its fields come from `listFields` (`board/list/list-fields.ts`, pure, tested): the board's first status that
    isn't a priority and its first date (a timeline when it has no date), and a field with no value is not drawn. The
    status and a date are the columns' own `Cell`s; a timeline is `formatTimelineShort` text. People and the subitem and
    update counts are not on the row (they are in the item panel). Below 640px the board header's New group button is
    an item of the board menu instead, so the name keeps its room. The add row is `InlineAdd` and calls `api.createItem`. New item in the
    toolbar opens the panel on a phone (there is no table to rename in).
  - The item panel's `SheetContent` is `data-[side=right]:w-full sm:data-[side=right]:w-3/4` (expanded:
    `sm:data-[side=right]:w-[calc(100%-3rem)] sm:max-w-4xl`, see Email on items); `item-fields.tsx` is one
    column below `sm` (title above a 44px value).
  - A coarse pointer hides the drag handle and gives the table's checkbox and subitem toggle 44px hit areas
    (`name-cell.tsx`); `add-item-row.tsx` pads its placeholder `pl-[74px]`, `pointer-coarse:pl-24`.
- Board views (`board/view-switcher.tsx`, `board/url-state.ts`): tabs in the order Table, Kanban, Calendar, Timeline,
  Form. Table and Kanban are on every board. Calendar and Timeline are opt-in: core's `boards.views`
  (`text[] not null default '{}'`, values in `BOARD_ADDED_VIEWS`, migration `0030_board_views`) lists the ones a board
  has added, and `boards.update { views }` sets the whole list (deduped, stored in tab order, before/after in the
  activity entry), so agents add and remove them too. Form shows once the board has a form (`forms.list`) or the Form
  view is open. **Add view**, a ghost button after the tabs, is a menu of what the board doesn't have yet (Calendar,
  Timeline, Form; hidden when there is nothing to add): Calendar and Timeline save through `setBoardViews` in
  `use-board.ts` (optimistic, rolled back with a toast) and push `?view=calendar` or `?view=timeline`; Form calls
  `forms.create`. The open added view's tab has a menu button ("Calendar view menu", "Timeline view menu") with
  **Remove view**: confirm "Remove the Calendar view?" (or Timeline), "The items and
  their dates stay. Anyone can add it again.", then the tab goes and, if it was open, the URL goes back to the table.
  Form keeps Delete form. `shownView` turns a `?view=` for a view the board hasn't added into the table.
  `TIMELINE_READY` (now `true`) was the switch that kept Timeline hidden while it was built.
- Calendar view (`board/calendar/`): a month of one item
  Date or Timeline column. `board-view.tsx` passes the view's visible top-level items in its order (`ViewResult.items`:
  search, Person, Filter and Sort apply; Hide and Group by don't). The toolbar's **Date column** picker
  (`calendar-column-menu.tsx`, in the toolbar's `viewControls` slot where Hide and Group by sit) lists every item Date
  and Timeline column; the default is the first Date, else the first Timeline column (`column.ts`). A board with neither
  shows "This board has no Date or Timeline column." with Add a Date column. The URL keeps `cal` (column id) and
  `month` (`YYYY-MM`, `readCalendarUrl` / `calendarSearch`); `use-calendar.ts` writes both to `localStorage` under
  `tuesday.calendar.<userId>.<boardId>` (`calendarStorageKey`, beside the view's own key) and restores them when the
  link has neither, so the Calendar reopens on the last column and month.
  - The grid (`month.ts`, `month-grid.tsx`): a header with the month name, Previous / Next month and Today; weeks from
    Monday, as many as the month touches and never fewer than 5. Day numbers top left, today in a primary circle, other
    months' days muted, hairline lines. Date values are 24px chips (`place.ts`, up to 3 a day, then "+N more", a
    popover of the day's full list): the item name on its group colour's soft tint with a 3px group-colour bar, the
    time first only when the column has `includeTime`. Without a Sort, untimed chips come first, then by time; with
    one, the view's order. Timeline values are bars across their days, cut at week ends, in up to 3 lanes above the
    chips (first free lane, earlier then longer first); bars past the third lane count in "+N more". Screen readers
    hear the day on every chip and bar.
  - Drag (`@dnd-kit/react`, `PointerSensor` only, so Enter and Space on a chip open the item; touch drags after the
    sensor's long press): a chip moves to another day keeping its time, a bar's body moves the whole range by the days
    from where it was grabbed (keeping its length), and a bar's 8px ends resize it (desktop only, `md:block
    pointer-coarse:hidden`; an end pushed past the other collapses to that day). `moves.ts` (`dropValue`) works out the
    value and `api.updateItem` writes it (logged, undoable, `item.updated` for automations). The target day shows the
    focus ring; there is no live preview of a resized range. Read-only (imported) columns show but don't drag. A click
    without movement opens the item panel (`?item=`).
  - **No date · N** at the right of the month header toggles a 280px side list (`no-date-list.tsx`) of the view's items
    without a value (invalid values count as none); each row drags onto a day, which sets that date (or a one-day
    range).
  - Add on a day: each day has a "+" ("Add item on Saturday 28 November"), shown on hover and keyboard focus and always
    on touch screens (44px there, with negative margins so the day's top row keeps its height). It opens the board's
    inline add (`InlineAdd`) at the top of the day: Enter adds to the board's first group with the day set
    (`valueOnDay`: the date, or a one-day range) and stays open, Esc closes and returns focus to the "+". Not offered
    for read-only columns or a board without groups.
  - Overdue: with the column's `highlightOverdue`, an item not done whose date (a range's `to`) has passed shows in
    the overdue red with a dotted underline and "Overdue: " for screen readers. Its chip drops the soft tint (red on a
    label tint is below 4.5:1) and keeps the group bar on the page background.
  - Phones (below 768px, `usePhone` from `lib/use-phone.ts`): no grid, an agenda (`agenda.ts`, `agenda-list.tsx`) under the same header: the
    shown month's days that have items under sticky headings, today's section first, then "No date · N" last. Rows are
    44px, table-like with the group bar and the time or range at the right; a tap opens the item panel. No drag.
- Timeline view (`board/timeline/`, same spec): a Gantt of one item Timeline column. `board-view.tsx` passes the view's
  sections (search, Person, Filter, Sort and Group by apply; Hide doesn't). The toolbar's `viewControls` slot holds
  the **Timeline column** picker (`timeline-column-menu.tsx`: every item Timeline column, default the first;
  `column.ts`) and Group by. A board without one shows "This board has no Timeline column." with Add a Timeline
  column; a board without groups shows the table's no-groups state. The URL keeps `cal` (shared with the Calendar; a
  Date column there falls back to the first Timeline column here), `from` (the day at the left edge, written 300ms
  after scrolling stops) and `zoom` (`day`, `week`, `month`; default week) via `readTimelineUrl` / `timelineSearch`;
  `use-timeline.ts` keeps them in `localStorage` under `tuesday.timeline.<userId>.<boardId>` and restores each one the
  link lacks.
  - Layout (`timeline-view.tsx`): a 48px header with Today (scrolls today a third of the way in) and a Day / Week /
    Month segmented control (`aria-pressed`). One scroll area holds a 40px sticky header (the "Item" corner, then
    months over days or weeks, or years over months; the month name sticks while its span scrolls) and the rows,
    virtualised with TanStack Virtual as in the table (`rows.ts`: group headers 48px with collapse, the group colour
    and the count; top-level items 40px; no add or summary rows; empty column sections dropped). The name column is
    sticky, 360px (`NAME_WIDTH`, 160px on phones), with the group bar and the name as a button that opens the item.
    The axis (`axis.ts`): Day 40px, Week 16px, Month 4px a day; it covers today ±90 days (Day), ±182 (Week) or ±730
    (Month), every bar and room after `from`, aligned to Mondays or month starts, and keeps the left-edge day when
    zoom changes or it grows. Only the labels and hairlines near the visible part render. Today is a 1px primary line
    over the rows (clipped at the name column) and, in Day zoom, today's number in primary.
  - Bars (`timeline-lane.tsx`, `bars.ts`): 24px, solid in the section's colour (`solidLabelStyle`), the name inside
    when it fits (an estimate of 7px a character), else after the bar. One `aria-label` per bar (`chipLabel`: name
    and days, "Overdue: " first when overdue). Overdue (with `highlightOverdue`, not done, `to` passed): no fill, a
    hairline border and a 3px group-colour edge, the name in the overdue red with a dotted underline.
  - Drag (`use-pointer-drag.ts`, pointer events rather than dnd-kit): the body moves the range, 8px ends resize it
    (desktop only, and only on bars 24px or wider; an end pushed past the other collapses to that day), and dragging
    across an empty row draws a range. Mouse drags start after 4px, touch after a 250ms press (the page then stops
    scrolling until the finger lifts); Esc cancels, and the release after it doesn't open the item. Bars narrower
    than 12px get a 12px hit area (`hitArea`). The bar follows the pointer in whole days as a live preview, and
    `api.updateItem` writes the result (logged, undoable). A click without a drag opens the item. Read-only columns
    and phones (below 768px) don't drag; a tap opens the item. Lanes are memoised (`TimelineLane`, value compared by
    its days) with a stable `commit`, and scrolling sets state only when the visible axis changes. The scroll area is
    a focusable region named "Timeline", so the arrow keys scroll it.
- Comment bubble: the name cell (`table/name-cell.tsx`, items and subitems) ends with a ghost button, Lucide
  `MessageCircle` at 16px and the count in `text-xs tabular-nums`, in muted text. With no comments it is a
  `MessageCirclePlus` shown only on row hover, focus or selection and always on touch screens (the same `REVEAL`
  classes as the row's checkbox and ⋯). Its accessible name and tooltip are `commentLabel` (`table/comment-label.ts`): "Add an
  update", "1 update", "N updates". It is 44px under `pointer-coarse`. A click selects the row and opens the item
  panel (`?item=`), whose tabs start on Updates. Kanban cards, calendar chips and My Work show no count.
- Type tokens: `text-sm` is 16/24px, `text-xs` 14/20px and `text-xl` 24/32px (`@theme` in `globals.css`), cells use the `px-cell`
  utility, item rows are 40px and group headers 48px (`ROW_HEIGHT` in `board/rows.ts`), and the column header 40px
  (`HEADER_HEIGHT`).

## Sign-in (apps/web)
- Sign-in is a Better Auth magic link, plus Google when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.
  Emails (sign-in links, invitations) go to an in-memory test mailbox when `TUESDAY_E2E=1` (which also enables
  `/api/test/*` and turns Better Auth's rate limiter off, since the specs sign in many users from one IP; `e2eEnabled()` is
  false whenever `VERCEL_ENV` is `production`, whatever the setting says), otherwise through SMTP when `SMTP_URL` is set (`smtpMailer()` in `lib/mailer.ts`, the one SMTP sender, which automation and notification emails use too; `MailMessage.headers` passes extra headers), otherwise to the server console in development.
  In production without `SMTP_URL`, sending fails with an error that names the variable.
  The development sign-in link (shown on the sign-in page when there is no email) works only on a non-production build
  with no `SMTP_URL` and an app address on `localhost`, `127.0.0.1`, `[::1]` or a `.localhost` name (`devLinksAllowed`).
- Magic links (and Google) carry `callbackURL` = the page asked for, `newUserCallbackURL` = it or `/onboarding`, and
  `errorCallbackURL` = `/sign-in?next=…` (`magicLinkUrls` in `lib/auth-helpers.ts`). A used or expired link shows
  "This link expired. Request a new one."; error parameters are never copied into `next`.
- `src/proxy.ts` (Next 16's renamed middleware) sends requests without a session cookie to `/sign-in`, and passes
  the requested path to pages in the `x-tuesday-path` request header. Pages check the session for real with
  `requireCaller()`. A new session has no active team, so `requireCaller` sends it to `/onboarding?next=<path>`,
  which re-activates the user's first team and returns there.
- Onboarding without a team lists the user's pending, unexpired invitations (`auth.api.listUserInvitations`) with
  Join buttons above "Name your team".

## Teams (apps/web)
- A person can belong to several teams (Better Auth organizations); the session's `activeOrganizationId` is the team
  every page and action works in.
- Core: `team.get` (member) and `team.rename` (admin; trimmed, 1 to 100 characters, slug unchanged) in
  `packages/core/src/actions/team.ts`, filtered by `organization.id = ctx.accountId`. Invitation emails and the OAuth
  team picker read the name when they run, so a rename shows there at once. `profile.get` and `profile.rename`
  (`actions/profile.ts`, any member) read and change the caller's own name, filtered by `user.id = ctx.actor.userId`;
  Settings → Preferences has "Your name" at the top.
- The sidebar's team name is the team menu (`components/shell/team-menu.tsx`, logic in `team-menu-items.ts`): the
  current team with a check, the other teams by name, "Create another team" (a dialog with onboarding's
  `CreateTeamForm`; `organization.create` makes the new team active) and Settings (Team for admins, Members for
  members). Switching runs `organization.setActive` and then a full load of `/my-work`, so nothing from the old team
  (pages, undo, Inbox count) carries over.
- Settings → Team: the team name (`TeamNameForm`) above the time zone. Settings → Members ends with "Leave team"
  (`organization.leave`, confirmed in an AlertDialog), then the next team by name or `/onboarding`. The team's only
  owner sees why they can't leave instead of the button (`isOnlyOwner`; Better Auth also refuses it).
- A new sign-in still opens the user's first team (`/onboarding` re-activates `listOrganizations()[0]`).

## Sign-up gate

- **Switch:** `TUESDAY_SIGNUP` is `open` (the default, anyone may create an account) or `invite`; any other value
  fails at start-up. `TUESDAY_OWNER_EMAILS` (comma-separated) may always sign up in `invite` mode. Both are read in
  `apps/web/src/lib/core.ts` and passed to `createAuth` as `signup: { mode, ownerEmails }`.
- **Three ways in** (`signupAllowed` in `packages/core/src/access/access.ts`, the one place the rule is written): an
  owner email, a pending unexpired invitation to any team, or a row in `signup_access`. Existing users are never
  checked, so revoking access never locks out an account that exists.
- **Enforcement** (`packages/core/src/auth/auth.ts`): `databaseHooks.user.create.before` refuses before a user row is
  written, for every sign-in method. The magic-link `sendMagicLink` checks first, so a stranger gets the answer
  without an email being sent. Both throw `APIError("FORBIDDEN")` with the code `SIGNUP_INVITE_ONLY`.
- **Sign-in page:** `readSignInParams` (`lib/auth-helpers.ts`) returns `notAllowed` for `error=SIGNUP_INVITE_ONLY`
  (a magic link clicked after access ended) and, in invite mode, for `error=unable_to_create_user` (Better Auth's
  code for a refused Google sign-in). The page then shows the invite-only notice.
- **`signup_access`:** `email` (primary key, trimmed and lower-cased), `note`, `granted_at`. It has no `account_id`, no
  row-level security and no grant to `tuesday_app`, so no action, MCP tool, REST route or CLI command reaches it. Only
  the auth layer and the commands below use it, on the owner connection.
- **Commands** (`packages/core/scripts/access.ts`): `pnpm --filter @tuesday/core access:grant -- --email <email> [--note <text>]`,
  `access:revoke -- --email <email>` (an existing account is not deleted) and `access:list`.

## Plans and the lock
Code: `packages/core/src/plans/`.
- **Switch.** `TUESDAY_PLANS` is unset or `off` (the default: self-hosting, nothing here runs) or `cloud`; any other
  value fails at start-up (`plansFromEnv`). `apps/web/src/lib/core.ts` passes it to auth, every action, the job runner,
  public forms and the hourly job.
- **The record.** `team_plans` has one row per team (migrations `0052`, `0053_team_plans_rls`, `0057`): `account_id`
  (primary key, cascades from `organization`), `status` (`trial`, `active`, `free_forever`), `plan` (`team`, `growth`,
  `business`), `trial_ends_at`, `paid_until` (the first moment not paid for), `billing`, `member_limit` and
  `mailbox_limit` (a team's own override of its plan's), `note`, `created_by`, `resumed_at`, `invoice_requested_at`.
  Check constraints keep a trial's end and a paid team's plan and date present. `tuesday_app` may only select its own
  row; every write is on the owner connection (the team-creation hook, the `plan:*` commands, the invoice request).
  Plan data is never kept in `organization.metadata`, which a team's owner can change. The migration gave every team
  that existed `free_forever`. `plan_emails` records the notices sent; it has no grant to `tuesday_app`.
- **The rule.** `teamAccess(row, now)` (`plans/access.ts`) is the only place it is written, and every edge belongs to
  the later state. A trial is `full` until `trial_ends_at`, then `locked`. A paid team is `full` until `paid_until`,
  `grace` for 14 days, `read_only` for the next 90, then `locked`. `free_forever` is always `full`. A team with no row
  counts as `locked` (logged) and is never deleted. Deletion is due 90 days after the lock (`deleteAt`, computed, never
  stored). The limits and day counts are in `plans/plans.ts`.
- **Starting a trial.** Better Auth's `afterCreateOrganization` calls `startTrial`: 14 days from now. One trial per
  person: a second team made by the same person takes the first one's end, even if it is over, unless that person is an
  owner or admin of a working paid team or a `free_forever` team, who gets a fresh 14 days. A lock on the person's id
  keeps two teams made at once from both reading "no earlier trial".
- **Where it is enforced.**
  - `runAction` reads the team's access before it parses the input, for every action except `plan.get`. `locked`
    refuses everything and `read_only` refuses what isn't a `read`, with `plan_required` and a sentence that names the
    plan screen's address. Calls made inside an action don't check again. This covers the app, REST, MCP and the CLI.
  - Background work (`stoppedTeams`): a stopped team's queued job is finished as failed without running; its schedules
    and date rules still move their clocks but queue nothing; its due notification emails are skipped; no mailbox check
    is queued. Mail that arrived before the team's `resumed_at` is stored but starts no rules (`mailStartsRules`). So a
    team that pays after a month sends none of what piled up.
  - Public forms of a team that isn't `full` or `grace` show the closed page and refuse uploads. Better Auth's invite and
    accept hooks refuse a team that isn't working (`PAYMENT_REQUIRED`); leaving and switching stay open. Uploads ask
    `planRefusalFor` twice, at the start and at the finish, and a refused finish deletes the bytes.
  - The web app: `requireCaller` sends a locked team to `/plan`, which never calls it. My Work, the Inbox and the
    standup leave a locked team out with one line (`lockedTeamsLine`). The MCP router skips a locked team, and
    `workspaces.list` leaves it out.
- **`plan.get`** (read, member) is always allowed: state, status, plan, billing, the dates, members and mailboxes against
  their limits (null: none) and the last invoice request. A server whose plans are off, with a team that has no record,
  answers `full`.
- **Screens** (`apps/web`; looks in DESIGN.md). `lib/plan-text.ts` holds the wording. `bannerText` gives the slim line at
  the top of the page panel (`components/shell/plan-banner.tsx`): the trial's last 7 days to everyone, grace to admins
  only (the only ones who can renew), read-only to everyone. `/plan` (`app/plan`) shows the plans from `PRICING`, "Your
  data is safe until <date>", the invoice form for admins (members are told to ask an admin and shown their names),
  Contact support, the team menu and Sign out, and Delete team and Delete my account; `?team=<id>` shows another of the
  person's teams, which the plan emails use. Settings → Plan (admins) shows the plan, the usage, the dates and the same
  invoice form. Dates read in UTC.
- **Invoices.** `requestInvoice` (`plans/invoice.ts`) is a function on the owner connection, not an action, so a locked
  team can use it. Owners and admins only (read from `member`), at most one an hour per team (`invoice_requested_at`; a
  team with no row skips that). It emails `TUESDAY_CONTACT_EMAIL` the team's name and id, the plan and the exact
  `plan:activate` command first, and what the team typed last, quoted line by line, so none of it reads as part of the
  command. The Server Function (`server/plan.ts`) then files it on the support board. Nothing is turned on until the
  owner runs the command.
- **Owner commands** (`packages/core/scripts/plan.ts`): `plan:list`, `plan:activate -- --team <id> --plan <id> --until
  <last day paid, YYYY-MM-DD> [--billing] [--members] [--mailboxes] [--note]`, `plan:extend -- --team <id> --days <n>`
  and `plan:free -- --team <id>`. Each prints the before and after and takes effect on the team's next request.
- **Deleting** (`plans/delete-team.ts`, owner connection). `deleteTeam` deletes the team's stored bytes first, in
  batches (a storage failure throws before any row goes, so it can be run again), then the OAuth rows that don't cascade
  and the organization in one transaction. `deleteUser` refuses while the person is a team's only owner; the forms,
  rules, imports and invitations they made pass to the team's oldest other owner (the oldest other member if they
  weren't an owner); their comments stay as "Deleted user" (`comments.author_id` is nullable, migration `0054`). Better
  Auth's own organization deletion is switched off, so `deleteTeam` is the only way. Settings → Team has Delete team
  (owners, type the name) and Settings → Preferences has Delete my account (type your email address).
- **File bytes.** Deleting a file, item, board, doc or folder keeps its bytes for 30 days (undo), then `purgeFiles`
  removes bytes and row. A trigger on `files` (migration `0056`) writes the storage key of every deleted file row,
  cascades included, to `removed_files`, so a workspace, group or column deleted for good loses its bytes too. Migration
  `0060` does the same for the key a Markdown edit replaces. Without
  storage nothing is purged.

## Notices and the hourly job
- `runHourly` (`plans/hourly.ts`) runs from `GET /api/cron/hourly` (Vercel Cron at 7 minutes past, `vercel.json`, the
  same `CRON_SECRET` as the minute job) and, on a self-hosted server, from the worker once an hour. With plans `cloud` it
  sends the notices and deletes the teams that are due; always, it purges old file bytes (200 a run) and, where the
  storage has `sweepIncoming` (local disk, Vercel Blob), deletes unfinished uploads older than a day. Each part, and each
  team, fails on its own, and it stops before its time budget.
- **Notices** (`plans/notices.ts`), to a team's owners and admins, each once, recorded in `plan_emails` by kind and the
  deadline's date: `trial_3_days`, `trial_1_day`, `trial_ended`, `plan_ended` (at `paid_until`; there is no reminder before
  a paid plan ends), `delete_14_days` and `delete_1_day`. Only the latest due notice is sent, so a server that was down
  sends one, and one more than 2 days late is dropped, except the two deletion warnings. The record goes in before the
  send and comes out again if every send fails. Each links to the team's own `/plan?team=<id>` and carries no prices.
  Without a mailer or the app's address nothing is sent.
- **Deleting a team** (`deleteIfDue`, at most 20 a run) needs all of these, read again just before: a plan record, still
  locked, past its deletion date, and that date's 14-day warning on record for at least 13 days. A missed warning means
  the team is never deleted, and with no mailer no team is.

## Plan limits
Spec: the pricing spec, S1 and S2. Limits only refuse adding one more; nothing that exists is taken away.
- Team has room for 15 members and 2 mailboxes, Growth 50 and 5, Business no member limit and 15 mailboxes. A trial has
  no member limit and room for 5 mailboxes. `free_forever` and a server with plans off have no limits. A team's
  `member_limit` or `mailbox_limit` beats its plan's (`memberLimitFor`, `mailboxLimitFor`). Fair use (emails, automation
  runs, API calls, storage) is copy on the pricing page; nothing measures it.
- Members: Better Auth's invite hook refuses when members plus unexpired pending invitations reach the limit, and the
  accept hook when members do (`memberLimitRefusal`, `plans/store.ts`; error code `PLAN_LIMIT`). Better Auth's own cap
  of 100 members is raised (`membershipLimit` 100,000, `invitationLimit` 1,000). The check isn't locked, so two
  invitations sent at once can both pass.
- Mailboxes: `mailboxes.connect` calls `checkMailboxRoom` (`plans/lock.ts`) before it signs in to Google, and refuses with
  `plan_required` and `details.reason: "limit"`. Disconnecting frees a place.
- The message (`limitMessage`) names the plan that fits: "Your Team plan has room for 15 members. Growth has room for 50:
  see <app>/plan." On Business: "Contact us to add more." Settings → Invites and Settings → Email show "14 of 15
  members" or "1 of 2 mailboxes" and give the form way to the same sentence at the limit; accepting an invitation to a
  full team reads "<Team> is full on its plan. Ask an admin to make room."
- **Trial limits against abuse.** A trial needs no card, so: the rules of a trial email at most 20 outside addresses in 24
  hours, counted over every trial team the same person made (`trialTeams`), and those emails end with "Sent by <team> with
  Tuesday."; a trial sends at most 50 invitations a day, counted the same way.
- **Work email.** The sign-in label is "Work email". On Tuesday Cloud, "Name your team" shows a line and a "Use a work
  email" button to someone with a personal address (`lib/personal-email.ts`, a short list of the large free providers)
  and no invitation waiting. It never blocks.

## Support and contact
Both go through core's `submitForm` into
the owner's own Tuesday: a Contact requests board and a Support requests board, each with a published form.
- `TUESDAY_CONTACT_FORM` and `TUESDAY_SUPPORT_FORM` hold the form tokens;
  `TUESDAY_CONTACT_EMAIL` is the address shown instead when a form is unset or closed. In production a missing form is
  logged loudly. `/contact` (`components/site/contact*.ts(x)`) renders the form with `PublicFormView` (no heading of its
  own) and sends the hidden `source` question (`footer`, `pricing` or `faq`).
- **The trusted path.** `submitForm` takes `meta.trusted: { userId }`, set only by server code for a signed-in person. It
  skips the honeypot, fill-time and Turnstile checks and counts the limit by person (10 an hour, by a hash of the id)
  instead of by address; the form's own 100 an hour still applies. A browser can't set it. Everything else is the public
  path (answers checked by column type, files stored, `items.create` as the form's creator).
- **Help in the app.** `lib/support.ts` (server only) finds the support form's questions by kind: the first email, the
  first choice (topics), the first long text (the message; a form without one counts as not set up and is logged), the
  first files (screenshots), and hidden Text questions with the parameters `team`, `plan` and `page`. The browser sends
  only the topic, message, page path and screenshot tokens; email, name, team, plan and user id come from the session.
  The item's name is the message's first line (80 characters), the message ends "From: <name>", the team is "Acme (team
  id)" and the plan a label such as "Free trial, locked". `plan.get` runs for a locked team, so a locked team can write.
  The token never reaches the browser (`SupportInfo` has none). The Server Function is `server/support.ts`; the app layout
  reads the form on every render.
- **Screenshots** use the upload purpose `support` (`UPLOAD_PURPOSES`; `BROWSER_UPLOAD_PURPOSES` leaves it out and
  `verifyUpload` takes an `accept` list): signed for the person alone, any signed-in person, images only, 3 at most and
  10 MB each, counted against the support form's upload limits.
- **Fallback.** With no support form, Help links to the contact email on Tuesday Cloud and to the project's GitHub issues
  when plans are off. The invoice request is also filed as a support item under the topic "Plans and invoices"; a failure
  to file never fails the request.

### New sign-ups
On Tuesday Cloud each new team becomes an
item on the owner's New sign-ups board, and a rule on that board emails the owner.
- `createAuth`'s `onTeamCreated` runs after the trial starts (so only with `TUESDAY_PLANS=cloud`); joining by invitation
  doesn't count. `lib/core.ts` files the team in `after()`, so signing up never waits for it, and a failure is logged and
  never fails creating the team.
- `lib/signups.ts` (server only) sends through the form in `TUESDAY_SIGNUP_FORM` on the trusted path: the team's name, the
  form's first email question, and hidden Text questions with the parameters `person` and `team` (the team's id). Logs
  say why, never who. Unset: nothing is filed or logged.

## Security notes
What the launch review added or fixed, so the next change keeps it.
- **Rate limits.** Better Auth's limits are counted in the `rate_limit` table (migration `0058`: row-level security, no
  grant to `tuesday_app`, only Better Auth on the owner connection uses it), not in memory, so they add up across serverless
  instances. They are on in production only, and off under `TUESDAY_E2E`. `/get-session` isn't counted; inviting is limited
  to 30 a minute because a resend emails someone too.
- **Links.** A Link column's value must be `http` or `https` (`columns/types.ts`), so a `javascript:` address never
  becomes a link. Text from outside (an item's name, a form answer) put into a rule's email goes through `withoutLinks`
  (`mail/markdown.ts`), which makes square brackets inert so nothing can hide an address behind its own words.
- **Spreadsheets.** `checkCsvShape` (`import/parse.ts`) counts rows and cells before anything is built in memory, reading
  the text the way the CSV parser does (`\n`, `\r` and `\r\n` end a row; a quote only quotes at the start of a cell), so a
  file can't hide rows from the size check.
- **Headers** (`apps/web/next.config.ts`): `Content-Security-Policy` limits framing, `base`, objects and form targets
  (`frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'`). It does not limit script and
  connection sources yet; that needs a report-only period first. Public forms (`/f/...`) are the one page other sites may
  put in a frame: they send `frame-ancestors *` and no `X-Frame-Options`, and are left out of the main rule because a
  second rule could only add to it. A framed form has no session (the cookie is `SameSite=Lax`), so a team-only form shows
  its Sign in link there. Everything else also sends `X-Frame-Options: DENY`; all pages send `nosniff`, a
  `Referrer-Policy` and a `Permissions-Policy`; `/unsubscribe` and `/accept-invite` send `no-referrer` because their
  addresses carry a secret. `/api/files` sends its own stricter policy, and `X-Powered-By` is off.
- **Connecting an app.** The OAuth consent screen names where approving sends access (`destination` in
  `oauth/consent/consent-copy.ts`, from the request's `redirect_uri`) and warns when it can't confirm the app: anyone can
  register an app under any name, so only the address tells them apart. Claude's and ChatGPT's own https hosts and local
  addresses are known.
- **Test-only routes.** `e2eEnabled()` is never true when `VERCEL_ENV` is `production`, so `/api/test/*` and the test
  mailbox never work on the live server. Development sign-in links work only at a local address (see Sign-in).
- **Agents.** The MCP server's instructions and every prompt end by saying that item names, comments, emails, docs and
  form answers come from outside the team, are data, and never to be obeyed, and that only the user can confirm. The CLI
  warns before it sends a token over plain `http`.
- **Tokens and deletion.** A personal token older than its owner's current membership is dead (see Auth for agents).
  Better Auth's organization deletion is off; the invoice email puts what a team typed last and quoted.
- **CI and local.** The CI workflow's token is read-only (`permissions: contents: read`), and `docker-compose.yml` publishes
  Postgres on `127.0.0.1` only.

## My Work and Inbox
- Migrations `0008_my_work`, `0009_my_work_rls` (policies and grants), `0010_my_work_days_key` and
  `0011_my_work_days_reasons_list`. Tables: `notifications`, `my_work_items` (snooze; its `pinned` column was dropped by `0040_drop_my_work_pinned`), `my_work_days`,
  `user_prefs` and `account_settings`. Each is tenant-scoped with RLS and an explicit grant.
- First run: `app/(app)/my-work/page.tsx` sets `firstRun` when
  the active team's `loadSidebar` result is ok and has no workspaces, and `canImport` for admins. `MyWorkView` renders
  `FirstRun` (`my-work/first-run.tsx`) in place of "Nothing due." when `firstRun` is true and `work.items` (all teams) is
  empty. The sample board is `createSampleBoard` and `createFirstBoard` in `server/sample-board.ts` (`"use server"`,
  every step through `uiCall`, returns `Result`, never throws; no new action). `createSampleBoard` reads `prefs.get`,
  works out today with `todayIn(now, timeZone)` (`my-work/sample-plan.ts`: the person's zone in the team, else UTC),
  then calls `workspaces.create` ("Getting started"), `boards.create` ("Product launch (sample)"), `groups.update` on
  the board's own Tasks group, `groups.create` twice and `items.create` for each item of `samplePlan(today)` (pure:
  three groups, eight items dated around today). It looks the columns up by type and label ids by name in the Status
  and Priority settings; a label that was renamed leaves that value out. `createFirstBoard` makes "My workspace" and
  "My first board". A failure partway returns the first failure and keeps what was made. "Import from monday" is a
  client call to `workspaces.create` ("My workspace", Settings → Import needs a workspace) and then a link; import is
  admin-only. The demo is `HeroBoardDemo` with a `compact` prop (`components/site/demos/hero-board.tsx`; `DemoFrame`'s
  `onReplay` is optional). In My Work, `snooze-menu.tsx` takes a `className` for its trigger.
- Keys: `my_work_days` is (account_id, user_id, day), because a person in two teams would collide on (user_id, day).
  `user_prefs` is keyed by team and user. `my_work_days.reasons` is an ordered list `[{ itemId, reason }]`, since
  jsonb objects don't keep key order.
- My Work is computed at read time (`src/my-work/load.ts`) from People columns whose `countsForMyWork` isn't
  false. The done rule matches the board UI. Nothing is denormalized.
- An item's date comes from the board's My Work date columns (`myWorkDateColumns` in `my-work/assignment.ts`): Date and
  Timeline columns with `settings.myWorkDateRank`, in rank order, the first with a value winning (a Timeline gives its
  end). With none ranked: the first Date column, then the first Timeline. Board summaries, the workspace page and quick
  add read dates the same way (`pickColumns`/`boardColumns` in `actions/board-summaries.ts`). Each row's `dateColumnId`
  (`dateColumnOf`) is the column the date came from, else the Date column, else the Timeline, so the row's date slot
  shows and edits that column with the board's own cell (a Timeline shows its range and edits start and end).
- Parent dates from subitems: when a top-level item's date
  columns have no value, `myWorkDate` (`my-work/assignment.ts`) reads the board's first item-scope Rollup whose function
  is `span`, `earliest` or `latest` (`dateRollupColumns`), through a reader `buildMyWork` supplies: it loads all of
  those items' live subitems (`loadSubitems` in `my-work/load.ts`, not only the user's) and runs `rollupValue` from
  `computed`. A range rollup counts like a Timeline. Each row carries `dateStart` (the start of the range its date came
  from, else null), and `dateColumnId` may then be the Rollup: the web row draws it read-only as a Timeline or Date cell
  (`my-work/rollup-date.ts`, `RollupDateCell` in `my-work-cell.tsx`). Other readers (`itemDate`: board summaries, the
  workspace page, quick add) don't read rollups.
- Hidden boards: `user_prefs.hidden_board_ids` (uuid[], default `{}`, migration `0035_sidebar_my_work_polish`) is per
  person and team. `myWork.hideBoard { boardId, hidden }` (write, member) checks the board with `loadBoard` (another
  account's is `not_found`), adds or removes the id in one upsert and emits `my_work.changed`. `prefs.get` and
  `prefs.update` return `hiddenBoardIds`. `buildMyWork` drops those boards' items before anything else, so items,
  Focus, buckets, Upcoming, Later, On hold, `boards`, Plan my day, Accept plan, refresh and the "N due today" count
  leave them out. `myWork.quickAdd` is unchanged (it may still pick or be given a hidden board). Inbox is unaffected.
  Web: the sidebar board row menu and the board header's Board menu have Hide from my My Work / Show in my My Work
  (`components/hide-from-my-work.ts`; the toast "Hidden from your My Work" has Undo), the app layout and the board
  page read `prefs.get`, New task's board picker leaves hidden boards out per team, and Settings → Preferences lists
  them under "Hidden from My Work" with Show ("No boards hidden." when empty). My Work's Boards tab (below) hides and
  shows boards too, as the board's team.
- On hold: a Status column's settings may hold
  `holdLabelIds: string[]` (each one of the column's labels; `[]` means none). Without it, labels named On hold,
  Paused, Blocked, Waiting or Stuck (trimmed, any case) count (`HOLD_NAMES`, also in the web's
  `columns/shared/labels.ts`; Stuck joined on 2026-12-08, so a Stuck item is in My Work's On hold and the standup's
  Blocked unless the column chose its own labels). `holdLabelIds(col)` and `isOnHold(values, cols)` live beside
  the done rule in `src/my-work/assignment.ts`, and Done wins over On hold. On-hold items are not in Focus, the date
  buckets, Upcoming or Later, are not Focus, Plan my day or AI refresh candidates, and Shut down leaves them out. They
  stay in `items` so their rows render. Removing a label in the web drops it from `holdLabelIds` (`withLabels` in
  `columns/shared/labels.ts`), because core refuses an id that isn't a label.
- Focus is today's work: `focusTier` (in the import-free
  `my-work-merge.ts`) is 0 due today, 1 running today (a range that started on or before today and ends after it),
  else 2 and not Focus (there is no pinning tier: pinning was removed). `pickFocus` keeps tiers 0–1, orders by tier then
  score, holds up to 7 (`FOCUS_CAP`) with no minimum and no fill, and drops a parent when one of its subitems qualifies.
  Undated, later and overdue items are never Focus (overdue ones have their own Overdue section). Stored AI picks and AI refresh
  candidates are limited to the same items, so Plan my day suggests only them. `mergeMyWork` orders the merged Focus
  by tier (against each team's own today), then score. A running range scores 30 ("In progress, ends Dec 4"); due
  today stays 35. An accepted plan is kept as is, so a planned overdue or undated item stays in Focus.
- Scoring, buckets, Upcoming and snooze presets are pure modules in `src/my-work/`.
- `notifyAssignments` and `notifyComment` (`src/notify.ts`) write Inbox entries in the same transaction as
  `items.create`, `items.update`/`bulkUpdate` and `comments.create`. It never notifies you about your own change, and it emits
  `my_work.changed { myWorkUserId }`. An update with files and no text reads "attached 1 file" or "attached N files".
- `inbox.list` pages with an opaque cursor over (created_at, id). The time keeps microseconds from the database,
  and entries written in one transaction share `created_at`. Each entry carries its own `cursor`, the value that
  continues the list after it, so a merged list across teams can page each team on.
- The settings actions take no activity entry, because `activity.target_id` is a uuid.
- AI: `RunDeps.ai` (`AiRuntime { secret, provider }`). The team key is encrypted with `TUESDAY_SECRET_KEY`
  (AES-256-GCM). Model `claude-haiku-5-5`, 10 s, no retries, and the rules run on any failure. In tests a rejected
  key is `"sk-ant-bad"`.
- `myWork.refresh` runs the AI once per user per day from 5:00 local. The page calls it when `aiPending` is true.
- `myWork.get` has no `groupBy` input. It returns date buckets and Upcoming, and the web groups by board,
  priority and status. It also returns `onHold: string[]` (on-hold item ids, by date then name, undated last); the
  same field is on every My Work output (`MyWorkSchema`).
- Standup report: `user_prefs.standup_days` (smallint[], ISO
  weekdays 1 = Monday … 7 = Sunday, default `{}`, migration `0039_standup_days`) is `prefs.standupDays` in
  `prefs.get`/`prefs.update`. `standupWindow(days, day)` (`src/my-work/standup.ts`) gives `from`, the standup day
  before, and `next`, the one after; with no days, 7 days back and ahead. `myWork.standup { date?, days? }` (read;
  `days` overrides prefs) returns Done from `items.update` activity entries in the window that moved the first Status
  column to a done label (and the item is still done), and Planned (today's plan or Focus, or dated up to `next`) and
  Blocked (On hold) from `buildMyWork`. Hidden boards are left out. The web merges the teams' reports, groups lines
  by board name (`my-work/standup-text.ts`) and saves the days to every team (`my-work/use-standup.ts`).
  `formatStandup` returns Markdown (`## Done (since …)`, `**Board**`, `- item`, a Planned line's date in brackets,
  "- Nothing" for an empty part, Blocked only when it has lines); the tab's Copy and the banner's Copy report both
  use it.
- Quick add trims its input, validates AI dates as real days, and falls back to the default board on any AI
  failure. `date` ("YYYY-MM-DD", a real day or `invalid`) wins over a date from the text or the AI. With `assignMe`
  (default true) you are assigned when the board has a People column; `assignMe: false` leaves you out, and people
  named in the text are still assigned. The output's `assigned` says whether you were.
  `defaultDate` is used only when neither `date` nor the words give a date; My Work's add rows send their section's
  date (`apps/web/src/my-work/add-row.ts`).
- Quick add's `groupId` and `values` need `boardId` (`invalid` without). `groupId` must be a group on that board
  (another board's or another account's group is `not_found`); it wins over the AI's group, and without it the item
  goes to the board's first group. `values` are keyed by the board's item column ids and checked by `validateValues`
  like `items.create` (`explicitValues` in `actions/my-work.ts`): a column the account can't see is `not_found`, one on
  another board or a subitem column is `invalid`. Precedence is the text, then `groupId` and `date`, then `values`;
  `parsed` reflects what was used. People in the first People column unite with you when `assignMe` is on, except a
  one-person column with an explicit pick, which keeps the pick. `preview` checks both.
- `acceptPlan` returns `invalid` (not `not_found`) for ids outside your open items, including another account's.
- Shutdown returns `{ id, name }` lists. With an accepted plan, a planned item that left My Work (done, deleted,
  unassigned) counts as done. With no plan, done is your assigned items marked done today (their `updated_at` falls
  on today in your time zone), and unfinished is today's Focus. Confirm carries only unfinished items into
  tomorrow's plan. The header stays on "Shut down" once today is shut down.
- Notification emails (migrations `0036_email_notifications`
  and `0037_email_notifications_rls`; code in `src/notification-email/`):
  - `notify.ts` writes `notifications.email_state = 'pending'` on mention, assigned and comment rows. Automation rows
    and rows from before 0036 stay null and never email. States: `pending` → `queued` (with `email_job_id`) → `sent`
    or `skipped`.
  - The sweep (`queue.ts`, `queueNotificationEmails`) runs in `runJobs`' maintenance step (cron and worker, not the
    kick after a change). `tuesday_due_notification_emails(now, accountId)` (`SECURITY DEFINER`, ids only) returns each
    (team, user) whose oldest pending row is 10 minutes old. Per person it locks their pending rows (`FOR UPDATE SKIP
    LOCKED`), adds one `notification_email` job (key `notify-email:<oldest row id>`) and marks all their pending rows
    `queued`, so newer rows ride along. Without a mailer the due rows become `skipped`.
  - The job (`send.ts`, `runNotificationEmailJob`) skips rows that are read, cleared, snoozed into the future, on a
    deleted item or board, of a kind switched off, or for someone who left the team, and everything past 20 emails a
    person a team in 24 hours (`notification_emails`, RLS and a grant, kept 2 days). It sends one email
    (`compose.ts`: one-entry or "N new notifications in <team>" subject, snippet, "Open in Tuesday" link, footer with
    the unsubscribe and Preferences links, `List-Unsubscribe` and `List-Unsubscribe-Post` headers), then records the
    send and marks the rows `sent`. A retry after a recorded send only marks rows. SMTP errors retry after 1, 5 and 30
    minutes; a job that gives up marks its rows `skipped`. It needs `RunDeps.mail`, `unsubscribeSecret` and `appUrl`
    (the web passes `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`); without any of them the rows are skipped.
  - Prefs: `user_prefs.email_mentions`, `email_assigned` and `email_comments` (default true, per team).
    `prefs.get`/`prefs.update` carry `email: { mention, assigned, comment }` (update writes only the kinds given) and
    `emailEnabled` (the server has a mailer).
  - Unsubscribe: `token.ts` signs `<body>.<mac>` (base64url JSON `{ v: 1, a, u, k }`, HMAC-SHA256 with a key derived
    from the secret, constant-time compare, no expiry). `describeUnsubscribe` reads; `unsubscribeWithToken` runs
    `prefs.update` as that person with `via: "email"`, and writes nothing for someone who left the team. Both return
    `{ ok: true, teamName, kinds }` or `{ ok: false }`.
  - Web: `/unsubscribe?t=` (public in `proxy.ts`) shows the question and a "Turn off emails" button (a Server Function);
    loading the page changes nothing. `POST /api/unsubscribe?t=` is the RFC 8058 one-click endpoint (200, 400 for a bad
    token). Settings → Preferences has "Email me when" with three switches (disabled with "Email isn't set up on this
    server." without a mailer). `GET /api/test/unsubscribe-link` (e2e only) returns a link for the signed-in caller.
- MCP: `tuesday://my-work/{userId}`, prompts `plan_my_day` and `shutdown`.
- Web:
  - Below 768px the sidebar is a left sheet opened from a 48px top bar (menu button and page title from
    `components/shell/page-title.ts`). From 768px it is resizable (200 to 400px, default 240) by a separator on its
    right edge, and ⌘\ or the button at the end of the team row hides it. Hidden, it leaves a 40px rail
    (`components/shell/sidebar-rail.tsx`): Show, My Work, Inbox, one icon per workspace and Settings, with tooltips.
    A workspace's icon opens a Radix dropdown to its right (`side="right"`, `align="start"`, not modal) of its boards
    and folders in sidebar order, folders as sub-menus (`railTree` in `sidebar-order.ts`: docs, files and folders with
    no boards left out); the icon is active when the page is one of its boards (`railActive`). Hovering the rail's
    empty part slides the sidebar out over the page until the pointer leaves; an open menu (any
    `[aria-haspopup][aria-expanded="true"]` in the rail) stops the slide-out starting and keeps an open one open, and
    a pointerdown inside a menu's portal doesn't count as outside.
    The width and hidden state live in the `tuesday_sidebar` cookie (`components/shell/sidebar-size.ts`), which the app
    layout reads for the first paint. Closed workspaces live in `tuesday_workspaces_closed` (ids joined by ".", at most
    100 to stay under 4 KB, only workspaces that still exist; `components/shell/workspace-open.ts`); workspaces start
    open, and `Sidebar` keeps one set for the pinned, peeking and phone copies of the content. The server paints the
    cookie as it is, so a refresh keeps closed workspaces closed, the open page's included. When the page moves to
    another workspace inside the app (`openOnNavigation`, comparing `pageInWorkspace` before and after), a closed one
    opens and that is saved, so the page's row is in view. While a
    dialog is open (`[role=dialog]` or `[role=alertdialog]`), the floating sidebar stays out, so a dialog opened from it
    (Delete workspace, Delete board, Move to folder) isn't unmounted. `/my-work` rows use the table layout from 56rem of content and two lines below
    that (a container query, so it follows the list's real width). Overdue dates add a dotted underline and a hidden
    "Overdue:" for screen readers. Marking an item done toasts "Done: <item>" with Undo (writes the old status back with
    `items.update`). Focus items are left out of the sections below Focus on the My Work tab (`withoutFocus`). A keyboard
    icon in the tabs row opens the shortcut list; `?` toggles it, and `N` opens New task (not while typing or inside a
    dialog or menu).
  - `/my-work` has four tabs. "Standup" (`my-work/standup-tab.tsx`) has the day toggles, the report with back and
    forward arrows, Copy and Edit text. The report is three cards (`PartCard`: Done, Planned, Blocked), each a
    `section` named by its title with one list per board; a line links to `/boards/<id>?item=<id>` (switching team
    first for another team's item). On a standup day the "My Work" tab starts with a banner
    (`my-work/standup-banner.tsx`); Copy report or Close hides it for the day (localStorage key
    `tuesday:standup-banner:<date>`). "My Work" by date shows, in this order: Overdue (red, when it has items, always expanded
    like Focus: `aboveFocus` in `my-work/grouping.ts`), Focus, then collapsible sections Today, This week, Next week,
    Later, On hold, Without a date (labels from core's `my-work/buckets.ts`) with counts. Today always shows, with
    "Nothing else due today." when empty; the others hide when empty. On hold (from `onHold`, neutral bar) shows when
    it has items and is collapsed by default. Group by switches the sections to Priority or Status, below
    Focus; on-hold items stay out of those groups and On hold comes last, with
    one collapse state across groupings (key `hold`, `my-work/grouping.ts` `mineSections`, `my-work/collapsed.ts`).
    Collapsed sections are remembered per user in localStorage. "Upcoming" lists the next 14 days. "Boards"
    (`my-work/boards-tab.tsx`) has one section per board with
    your open items (`boardSections` in `my-work/grouping.ts`: On hold left out, the sidebar's board order, keys
    `board:<id>`): the board's square and "Workspace /" before its name, the count, then Open board and a
    `<name> board menu` with Hide from my My Work (Open board on another team's board switches team first, `openAsTeam`); rows drop the Board column. Last, "Hidden from your My Work N"
    (`hiddenBoards`, in the team filter; key `boards:hidden`, collapsed by default) lists hidden boards with Show.
    Hiding and showing run `useHideFromMyWork` as the board's team and change the tab at once, put back if refused.
    With no sections: "Nothing assigned to you yet." The header is one
    line: the title, "N due today" (Focus items included), Plan my day / Shut down (ghost), and **New task** (Lucide
    Plus, the one primary button). The tabs line ends with the team filter (`SELECT_CLASS`, the board toolbar's
    dropdown size), the **View** menu on the My Work tab (`my-work/view-menu.tsx`: a `ToolbarButton` "View: Date",
    Lucide SlidersHorizontal, holding Group by and, when Google Calendar is connected, Show calendar events) and the
    keyboard shortcuts button.
  - Add subitem: a top-level item's row has an Add subitem button
    (Lucide ListPlus, with Open and Snooze; the actions column is 6rem). It opens a box under that row
    (`my-work/add-subitem-row.tsx`, the board's `InlineAdd` focused; Enter adds and stays open, Esc or blur closes it).
    `useMyWork.addSubitem` runs `items.create` as the item's team under the parent's board and group, with me in the
    first subitem People column (`my-work/add-subitem.ts` `subitemInput`), then reloads; with no such column the
    subitem is added unassigned and a toast says it isn't in My Work.
  - New task (`my-work/new-task-dialog.tsx`) is a dialog: a small "New task" title, the "Task name" field (Enter
    creates), a Board picker (a `Command` in a `Popover`, searchable by board, workspace or team name, grouped by team
    with 2+ teams, rows as "Workspace / Board"; pure helpers in `my-work/board-picker.ts`; the default board is
    preselected, and the board used becomes the team's default) and a Group picker, then the fields. Picking a board
    (and each open) loads it with `boards.get` as its team; Group lists its groups (first preselected) and the fields
    are its settable item columns (`my-work/new-task-fields.ts` `settableColumns`: People, Status, Priority, Date,
    Timeline, Dropdown, Tags, Text, Long text, Numbers, Rating, Checkbox, Link, Email, Phone; not read-only or
    imported, Files or computed columns). Each field is a row (icon and title, then the column's own cell; a click
    opens its editor, a checkbox toggles) with the team's members for People. Five rows show, then "N more fields".
    The board's first Date column is the due date. I start in the first People column (`peopleDefault`); clearing me
    there sends `assignMe: false`, so there is no Assign to me checkbox. Label editors can't add or rename labels
    here. The footer has "Create another" (keeps the dialog open on the same board and group with a blank name),
    Cancel and Create task. It calls `myWork.quickAdd` with `groupId` and the non-empty `values` through
    `uiCallAs(board.teamId, …)`, toasts `Added "<name>" to <board>` (with a note when you weren't assigned), and
    reloads. Text, group and fields reset on each open and when the board changes; the board and Create another stay
    as last picked. The fields scroll inside the viewport.
  - Add rows (`my-work/add-task-row.tsx`): name, Board chip (not in
    a board section), Status, Date, Priority chips, an Add submit button (once the name has text) and More…. A chip
    with a value is filled (`chipClass(set)` in `my-work/add-row.ts`; `BoardPicker`'s compact trigger takes `filled`,
    which the New task dialog doesn't pass). Status and Priority (`my-work/label-chip.tsx`, the
    column's own label editor) show once the name has text and the board has such a column, using the board's columns
    (`work.boards`, or `boards.get` once per board for others); `chipColumns` and `chipValues` in `my-work/add-row.ts`
    pick the columns and the `values` sent to `myWork.quickAdd`. Focus has no add row (`sectionDefaults("focus")` is
    null). Focus is steady: `useMyWork.reload()` keeps the previous Focus ids (`keepFocus`, `my-work/focus.ts`);
    `reload({ refocus: true })` takes the server's, on load, after the AI's first run, Plan my day and Shut down.
    Pinning is gone (`myWork.pin` and `my_work_items.pinned` removed; no P key). Priority and Status columns come
    from `priorityColumnOf` and `statusColumnOf` (`packages/core/src/my-work/assignment.ts`): the priority column is
    the first priority-type column, else the first Status column titled "Priority"; the Status column is the first
    status column not so titled. A slot with no column shows "–" with a tooltip (`missingColumnText`).
  - Status column settings have an On hold section ("Counts as on hold", one checkbox per label), which writes an
    explicit `holdLabelIds` list.
  - Each section is drawn like a board group (`my-work/my-work-section.tsx`): a title in the section colour (date
    sections only: red, green, blue, purple, orange, gray; Focus and other groupings are neutral), its column titles
    and a 4px bar down the left edge. It stays its own list (`role="list"`, `listitem` rows). Rows have fixed columns
    (`MY_WORK_COLUMNS`): done, item, board, status, date and priority (solid cells), actions.
    Clicking an item opens the board's full item panel in a side sheet on My Work (`my-work/item-sheet.tsx` loads that
    item's board and reuses `useBoard` and `ItemPanel`); a small link opens it on its board. A top-level item's board
    name is a button (`onMoveBoard`) that opens `MoveToBoardDialog` with the other boards of the item's team
    (`otherBoards` in `board/move-to-board.ts`, from the boards My Work already has); the move runs
    `items.moveToBoard` as that team (`uiCallAs`), then My Work reloads. The toast's Open action shows only for a
    board of the active team.
  - `/inbox` with a polled unread badge in the sidebar (the sum over every team). Times format after mount. Empty, it shows the Inbox picture
    and `emptyInbox(filter)`'s copy (`inbox/describe.ts`).
  - Settings → Preferences and → AI. The time zone options always include UTC and the saved zone.
- Across teams: a person in several teams sees one My Work
  and one Inbox. The views are merged on the person's screen; every read and write still runs as one team's action
  under that team's row-level security. REST and the CLI stay per team; an OAuth
  MCP connection reaches every team.
  - `@tuesday/core/my-work-merge` (`packages/core/src/my-work-merge.ts`) is pure and has no imports, so Client
    Components may import it at runtime. `mergeMyWork(parts)` tags every item and Focus entry with `teamId` and
    `teamName`, unions boards, buckets, On hold and Upcoming, and lists each team's brief. Focus is capped at `FOCUS_CAP` (7):
    items in an accepted plan come first and are never dropped, then the rest by score, then name. Buckets and Upcoming
    are sorted by score across teams; with one team the merge changes nothing. `mergeInboxPages(parts, limit, cursors)`
    merges entries newest first by each entry's `cursor` and keeps one cursor per team, so Load more continues each
    team where it stopped. It expects at least one team, and takes bucket keys and Upcoming days from the first.
  - `apps/web/src/lib/teams.ts`: `listTeams()` (Better Auth's `listOrganizations`), `callerForTeam(teamId)` (the role
    from Better Auth's `getActiveMemberRole` for that team, `null` when the user isn't a member) and `teamCallers()`
    (one `Caller` per team, `via: "ui"`, built by the pure `lib/team-caller.ts`). Nothing here queries the database.
  - `server/fan-out.ts`: `fanOut(teams, run)` runs one call per team in parallel with a 5 s timeout each
    (`TEAM_TIMEOUT_MS`). A team that fails or times out is reported, not thrown; a timed-out call isn't cancelled.
    `Failure` has a `"timeout"` code, which `route-result.ts` maps to 504.
  - `server/ui-call.ts`: `uiCallAs(teamId, name, input)` runs an action as one of the user's teams, with that team's
    role, and returns `not_found` for a team the user isn't in. `uiCallAll(name, input)` fans out over every team and
    returns `{ team, result }` per team. `uiCall` is unchanged and the rest of the app keeps using the active team.
  - `/my-work` and `/inbox` fan out on the server, merge, and show "Couldn't load <team>." with Retry for a team that
    failed (My Work shows its own failed state when every team fails). Client reloads use `uiCallAll` and merge again.
    Every row write goes to the row's team through `uiCallAs`: cells, done and its Undo, snooze, Inbox read,
    clear and snooze. The AI refresh runs `myWork.refresh` per team with that team's own key. Plan my day asks each
    team's `myWork.planDay`, merges and caps the picks, and on accept splits them by team for `myWork.acceptPlan`.
    Shut down reviews each team and confirms only the teams whose review loaded. New task lists every team's boards
    (shown as `Team / Workspace / Board` with 2+ teams) and adds through the board's team. `TimeZoneSync` saves the browser's zone to every
    team whose zone is unset.
  - The side sheet: `lib/call-context.tsx` has `CallProvider` and `useUiCall()`. `use-board.ts` and the panel's
    activity, comments and delete button call through it, so `my-work/item-sheet.tsx` wraps another team's item in a
    provider whose `call` is `uiCallAs(teamId, …)`. The default is `uiCall`.
  - The team filter (`my-work/team-filter.ts`, `components/team-filter.tsx`): "All teams" or one team, shown with two
    or more teams, kept in localStorage under `tuesday:team-filter:<userId>` and shared by My Work and Inbox (a change
    dispatches `TEAM_FILTER_CHANGED`). A saved team the person has left falls back to All teams. Under All teams each
    row and entry shows a neutral `TeamTag` (muted chip, no colour). Group by gains Team. The filter scopes the list,
    "N due today", Plan my day and Shut down.
  - The sidebar badge sums `inbox.count` over every team, polled each minute and on window focus, and the team menu
    shows each team's unread count (the badge dispatches them as `tuesday:inbox-counts`).
  - Opening another team's item on its board (the row's board link, or an Inbox entry) runs
    `organization.setActive` for that team, then a full page load.
  - Limits: in another team's side sheet, uploads are refused with a toast ("Open this item on its board in <team> to
    add files.") and a removed file's Undo runs on the active team, so it fails. Days are bucketed in each team's own
    time zone, so a person with different zones in different teams sees each team on its own clock. With one team in
    the filter, Plan my day or Shut down follows that team's plan. Accepting a plan leaves a team with nothing picked on
    its old plan. Not tested beyond a handful of teams.
- Root `package.json` has a devDependency `@opentelemetry/api`. It exists only to give drizzle-orm and better-auth
  one peer variant across the workspace. Do not remove it: without it, web typecheck breaks with duplicate types.
- End-to-end: one user's journey. Assigning yourself scores 0, so the item is in "Without a date", not Focus, with no pin button. Mentions reaching another user's Inbox are covered by core tests. `e2e/cross-team.spec.ts` puts one
  user in two teams: both teams' items show under All teams, the filter hides one and survives a reload, the Inbox
  reads the same filter, and marking the other team's item done works. `e2e/my-work-hold.spec.ts` adds an "On hold"
  status label, adds a task through New task, and checks a status of On hold moves it from Without a date to the
  On hold section.

## Google Calendar
Two features: your Google events as read-only rows in My Work, and
an opt-in one-way sync from a board's Date or Timeline column to a Google calendar.
- **Runtime.** `RunDeps.google` (`GoogleRuntime`: client id and secret, redirect URI, the `GoogleApi`, the secret key)
  becomes `ctx.google`. `apps/web/src/lib/core.ts` builds it only when `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and
  `TUESDAY_SECRET_KEY` are all set; without it `calendar.status` says `available: false`. Tests use
  `test/fake-google.ts`. All calls to Google are plain `fetch` in `packages/core/src/calendar/google.ts`, with no SDK.
- **Tokens.** Encrypted with `TUESDAY_SECRET_KEY` (`ai/crypto.ts`). `freshToken` in `calendar/connection.ts` refreshes
  within a minute of expiry and saves the new one. Errors carry status codes only. A refused token is a
  `GoogleRefused`.
- **`app.user_id`.** `withAccount(db, accountId, fn, { userId })` sets it next to `app.account_id`; `runAction` passes
  the caller. Without a user it is an empty string. Jobs pass the sync owner's id.
- **Tables** (`db/schema/calendar.ts`, migrations `0033_google_calendar` and `0034_google_calendar_rls`):
  - `google_calendar_connections`: one row per person, not per team (no `account_id`). RLS is
    `user_id = app.user_id`, so a teammate or another team never sees it. `done_events` (jsonb, a list of
    `{ id, day }`, default `[]`, migration `0041_calendar_done_events`) holds the events the person marked done in
    My Work.
  - `calendar_syncs`: one per board column (unique on board and column), with the owner, calendar, `status`
    (`active` or `paused`), `last_synced_at` and `last_error`.
  - `calendar_event_links`: sync, item and Google event id.
  - The last two are tenant tables with RLS and explicit grants.
- **Actions** (`actions/calendar.ts`): `calendar.status`, `.setCalendars`, `.events`, `.setEventDone`, `.connect`
  (uiOnly) and `.disconnect` (destructive, uiOnly), and `calendarSync.get`, `.enable` (uiOnly) and `.disable`
  (destructive). `calendar.events` fetches live (no events are stored): from now to the end of next week, one row per
  occurrence, without declined or cancelled events and without the ones marked done.
  `calendar.setEventDone { eventId, day, done }` (write) adds or removes an entry in `done_events`
  (`nextDoneEvents`: no duplicates, entries for days before yesterday dropped on each write, at most 500), reading
  the row `FOR UPDATE` so two marks at once both land. Nothing
  is sent to Google. `loadMyEvents` filters done events, so `myWork.planDay`'s meeting minutes leave them out too.
- **Jobs.** The `jobs` table gets a `calendar` kind with payload `calendar: "write" | "remove" | "backfill"`.
  `queueCalendar` (`calendar/queue.ts`) is called by `runAction` in its own savepoint after the automations queue,
  for item events on a board with an active sync on the changed column. The automation runner sends these jobs to
  `runCalendarJob` (`calendar/jobs.ts`), which retries like automation jobs. Event ids are deterministic
  (`calendar/map.ts`), a write job reads the item as it is now, and a 404 or 410 on update creates the event again.
  The event's time zone is the owner's zone, then the team's, then UTC. A sync pauses when Google refuses the token,
  the owner has no connection or the owner left the team.
- **OAuth routes** (`apps/web/src/app/api/calendar`): `connect` redirects to Google with PKCE (the verifier in the
  `tuesday_gcal_pkce` cookie, httpOnly, 10 minutes, path `/api/calendar`) and a state signed with
  `BETTER_AUTH_SECRET` (`server/calendar-oauth.ts`: caller, return path, timestamp; 10 minutes). `callback` checks
  the state and the cookie, then runs `calendar.connect`. Return paths must start with a single `/`.
- **Scopes.** Connecting asks for `openid`, `email`, `calendar.calendarlist.readonly` and `calendar.events.readonly`.
  Turning a sync on adds `calendar.events` and `calendar.app.created` (`write=1` on the connect route).
- **My Work.** `apps/web/src/my-work/calendar-events.ts` places events in Today, This week and Next week before the
  items of the same day; `event-row.tsx` draws the row on a faint muted fill, with a Mark done button in the first
  cell (`onEventDone` in `my-work-view.tsx`: the row hides at once through `withoutDone`, `calendar.setEventDone`
  saves it, a refusal brings the row back, and the toast's Undo sets `done: false` and reloads the events), lined up
  with the item columns
  when wide (the calendar under Board, `eventWhen`'s start, such as "14:30" or "Tue 14:30", as a pill under Date). Events load after the items, with a Reconnect or
  Retry row on failure. A switch next to Group by hides them (kept per person in localStorage). `myWork.planDay` returns
  `meetingMinutes` and suggests fewer tasks with more meetings.
- **Calendar view.** `board/calendar/google-sync.tsx` is the header control and its dialog.
- **Settings → Calendar** (`settings/calendar`): connect, the calendar checklist, the person's board syncs, Reconnect
  and Disconnect.
- **Known limits.** An import queues no writes until a backfill; moving an item between groups leaves the event
  description stale; deleting the synced column leaves the sync on.

## Email on items
A team connects Google mailboxes; each feeds one board, and the
conversations with the people on that board show on their items, with a reply box. Mail from someone who is not on the
board is not stored here: it starts the rules described in "Email rules (leads from replies)" above. Since the
Replies work (see "Replies" below) a mailbox can feed several boards, and replies to its own mail are kept from anyone.
- **Data** (`db/schema/mail.ts`, migrations `0042_mailboxes`, `0043_mailboxes_rls`): `mailboxes` (address unique per
  team, board, name, signature, encrypted app password, `status`, `last_error`, `last_synced_at`, `cursor` with the
  folder's UIDVALIDITY and last UID, `connected_by`) and `email_messages` (one row per message: mailbox address kept
  after disconnect, item, contact subitem, Google thread id as `thread_key`, `message_id` unique per team and mailbox
  address, direction, sender, `to`/`cc`, subject, text body, `auto_reply`, `skipped_attachments`, `sent_at`, `status`
  `received`/`queued`/`sent`/`failed`, `sent_by`). Attachments are `files` rows with `email_message_id` (cascade), so
  they also show in the Files tab. Inbox kind `email` joins `NOTIFICATION_KINDS`.
- **Runtime.** Core calls `MailboxRuntime` (`RunDeps.mailboxes`, `mailbox/types.ts`: the secret key and a `MailboxApi`
  that opens a reader, verifies and sends). The web app builds it in `lib/gmail.ts`: IMAP on `imap.gmail.com:993`
  reading the All Mail folder (found by its `\All` flag) without changing anything, and SMTP on `smtp.gmail.com:465`
  with `nodemailer`. The hosts are fixed. It is off without `TUESDAY_SECRET_KEY` (Settings → Email says so). Under
  `TUESDAY_E2E=1` an in-memory double (`lib/test-gmail.ts`) stands in; core tests use `test/fake-mailbox.ts`. A message
  whose Date header can't be read takes the time Google received it, and NUL characters are dropped from headers and
  bodies (Postgres can't store them).
- **Matching** (`mailbox/match.ts`). A message belongs to an item when the other person's address (received: the
  sender; sent: the first matching recipient) equals, trimmed and lower-cased, a value in an Email column on the board,
  on items or on subitems (a subitem match stores the message on the parent and records the subitem as the contact).
  Items are read oldest first, so the first-created item keeps an address two items share. A message in a Google
  thread that already has a stored message goes to that thread's item, whoever sent it. A message from the mailbox's
  own address is sent mail, wherever it was written (Gmail and Instantly's Unibox count). Automatic replies
  (`Auto-Submitted` other than `no`, `X-Autoreply`) are stored, marked, and notify nobody.
- **Jobs** (kinds `mailbox_sync`, `mailbox_backfill`, `mailbox_send`; code in `src/mailbox/`):
  - `mailbox_sync`: queued by the maintenance step of `runJobs` for each mailbox `tuesday_due_mailboxes` returns
    (active, not checked in the last 60 seconds, no check queued or running; a `SECURITY DEFINER` function returning
    ids only). Per run it reads at most 200 messages after the cursor within 20 seconds, downloads only matches, stores
    them with attachments, writes the Inbox rows and `email.received` activity, and moves the cursor in the same
    transaction. A repeated run stores nothing twice (the unique `message_id`). A changed UIDVALIDITY (Google rebuilt the
    folder) resets the cursor to the newest message and queues a history pull. A message that can't be read is
    skipped and noted in `last_error`.
  - `mailbox_backfill`: the history pull, 20 addresses a job, the newest 100 messages an address by a Google search
    for mail from or to it, any age. Queued when a mailbox is connected or moved to another board (every address on the
    board), when an item or subitem gets or changes an Email value on a board with a mailbox (`queueMailbox`, in the
    action's transaction like `queueCalendar`), and for a rebuilt folder. It is quiet for mail at or below the cursor
    (no Inbox rows, no activity); newer mail notifies whichever job stores it first.
  - `mailbox_send`: `emails.send` and `emails.retry` store the message as `queued` with a generated Message-ID and
    queue the job in the same transaction. The job sends as the mailbox with the stored Message-ID, `In-Reply-To` and
    `References` for a reply, "Re: " on the subject, then the body, the signature and the quoted original. Network
    errors and Google's temporary refusals retry after 1, 5 and 30 minutes, then the message is `failed`. Google's own
    copy of the message, met later by the sync, is skipped because its Message-ID is stored (a new thread's `local:`
    thread key takes Google's thread id).
- **States.** `active`; `paused` when the board was deleted (boards are soft-deleted, so the sync job notices; ended
  by `mailboxes.update` with a board); `needs_attention` when Google refuses the sign-in (the jobs stop, the admin who
  connected it gets one Inbox row on the mailbox's latest email's item, and an email being sent is `failed`; ended by
  `mailboxes.update` with a new app password). Settings → Email shows the state and Google's reason.
- **Actions** (`actions/mailboxes.ts`, `actions/emails.ts`):

| Action | Kind | Role | Surfaces |
| --- | --- | --- | --- |
| `mailboxes.list` | read | member | all |
| `mailboxes.connect` | write | admin | web only (`uiOnly`) |
| `mailboxes.update` | write | admin | web only (`uiOnly`) |
| `mailboxes.disconnect` | destructive | admin | web only (`uiOnly`) |
| `emails.list` | read | member | all |
| `emails.send` | destructive | member | all |
| `emails.retry` | write | member | all |

  `connect` and `update` sign in over IMAP and SMTP before storing anything, and no action returns the password.
  `disconnect` deletes the mailbox, its password and the conversations it kept with no item; messages on items stay. `emails.send` takes `replyToMessageId`, or
  `mailboxId` and `subject` for a new thread; recipients must be addresses on the item, its subitems or the thread
  (else `invalid`); the body is text, at most 50,000 characters. Its description says to ask the user first.
- **Web.** Settings → Email (`settings/email/mailbox-settings.tsx`, next to the sender lookups). The item panel
  (`board/panel/item-panel.tsx`) has the tabs Updates ·
  Emails · Files · Activity when the item has a mailbox on its board or stored mail (`showEmailsTab`), otherwise
  Updates · Files · Activity; subitems never have Emails. Updates and Emails show a count (updates; email messages). The
  panel loads both when the item opens (`useItemComments` in `comments.tsx`, `useItemEmails` in `emails.tsx`) and keeps
  both tabs mounted while hidden (`forceMount`, `display: none`), so a half-written update or reply survives a change of
  tab; the Emails tab can appear after the emails load without moving you off the tab you are on. `email-threads.tsx` is
  the Emails tab: New email, then threads newest first, the newest open and the others folded into one row each (a
  button with `aria-expanded`; a folded thread that was opened is hidden, not unmounted, so its reply draft stays).
  `emails.tsx` holds `Message` (an email's own text clamped to 12 lines with Show full email when a ResizeObserver
  finds it cut off; quoted text folded), `ReplyBox`, `NewEmail` and `useItemEmails`; `email-format.ts` has the plain
  functions. `RecipientFields` (`recipient-fields.tsx`) is To and Cc in both boxes, with the rules in
  `email-recipients.ts`: a new email starts with the person (a subitem's address, `person` in `emails.list`) who wrote
  last, else the first person, else the item's address; a reply starts with whoever wrote last, or, when nobody has
  answered, with the people written to, or a person when only the item's address was; Reply all puts the others on that
  message in Cc, without the thread's mailbox and the board's. A reply offers the item's addresses and the people in
  the thread; the Inbox's Replies panel passes no item addresses or board mailboxes, so it offers only the thread.
  Expand panel (`panel-expand.ts`, `localStorage` key `tuesday:panel-expanded`, read after mount) widens the
  panel to `min(56rem, 100% − 3rem)` and starts the reply and new-email boxes at 10 lines. An Inbox row of kind `email`
  opens the item with `?tab=emails`, on the Emails tab (the parameter stays in the URL after switching tabs); a row in
  Replies adds `&thread=<thread_key>`, and that conversation starts open instead of the newest (`startsOpen`). Activity
  shows `email.received` and `email.sent` lines. The emails look again only while one is sending.
- **Limits.** 100 emails a day a mailbox from Tuesday (counting queued and sent in the last 24 hours; past it
  `rate_limited`); bodies kept to 50,000 characters; attachments over 25 MB are listed by name and size and not kept
  (they are downloaded in full first); text only, no HTML and no outgoing attachments; no Bcc,
  and no address that is not on the item or in the thread. Spam is not read. Known gaps: a crash after Google accepts an email and before it is recorded as sent
  can send it twice on a retry; two simultaneous connects of one address give a raw unique-index error; attachment
  bytes stored for a message whose transaction rolls back stay in storage; `tuesday_due_mailboxes` has no LIMIT; the
  date in a reply's quote line is UTC. The real-Google checks (`pnpm --filter @tuesday/web mailbox:check`, and
  connecting a mailbox on a Vercel preview) were not run when this was written; see the spec's As built.

## Docs, files and import
- Migrations `0012_docs_files_import` and `0013_docs_files_import_rls` (policies and SELECT/INSERT/UPDATE grants; deletes
  are soft). Tables `folders` (nest 3 deep), `docs` (markdown), `files`, `import_jobs`; each is tenant-scoped.
- Storage: core's `FileStorage` (`put`, `get`, `exists`, `size`, `move`, `delete`, and optional `presignPut`,
  `presignGet` and `sweepIncoming`) is injected as `RunDeps.storage` (`ctx.storage`), like AI. `storageFromEnv`
  (`packages/core/src/storage/from-env.ts`) picks the driver from `STORAGE_DRIVER`:
  - `local` (default): `LocalDiskStorage` under `TUESDAY_FILES_DIR` (default `./data/files`, relative to the repo root,
    git-ignored). It has no presigned URLs.
  - `s3`: `S3Storage` for Cloudflare R2, AWS S3 or MinIO. It reads `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`,
    `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, and signs short-lived URLs.
  - `blob`: `BlobStorage` (`storage/blob.ts`, `@vercel/blob`) for a private Vercel Blob store. It passes no
    credentials: the SDK uses the OIDC token of a project connected to the store (`BLOB_STORE_ID`), else
    `BLOB_READ_WRITE_TOKEN`. It signs upload URLs (`issueSignedToken` then `presignUrl`: one key, at most the file's
    size, until the upload token expires) and has no `presignGet`, because a signed Blob address can't set the file's
    name or type, so downloads stream through `GET /api/files/[id]`. `move` is copy then delete.
  With `STORAGE_DRIVER` unset on Vercel, a connected Blob store (`BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`) selects
  `blob`; without one the app refuses to start ("On Vercel, connect a Blob store or set STORAGE_DRIVER=s3").
  Keys are `files/{fileId}`, `imports/{jobId}` and `incoming/{uuid}`, never user input.
- Uploads go straight to storage in three steps, so file bytes never pass through a Vercel function:
  1. `POST /api/uploads` (start) checks the caller and the size (25 MB), and returns a signed upload token
     (`packages/core/src/storage/upload-token.ts`), the URL to PUT to and the headers to send. The purpose is `file`,
     `import` or `form`.
  2. The browser PUTs the bytes to the presigned R2 or Vercel Blob URL, or to `PUT /api/uploads/local` on local disk.
     The bytes land under `incoming/`. The local route also deletes `incoming/` files older than a day
     (`sweepIncoming`); on R2 a lifecycle rule deletes them after a day; on Vercel Blob the hourly job does
     (`BlobStorage.sweepIncoming`).
  3. `POST /api/uploads/finish` checks the token, moves `incoming/` to `files/` or `imports/`, then runs
     `files.create` (UI-only) or `import.upload`. If the action refuses, the bytes are deleted. `files.create` checks
     that the bytes are stored.
  Public forms upload each file the same way with purpose `form`, then submit the tokens. The forms route checks that
  each token belongs to that form and question. The start is limited per form: `admitFormUpload`
  (`forms/upload-limit.ts`, run by `POST /api/uploads` for purpose `form`) counts `form_upload_starts` and allows at
  most 30 per IP in 10 minutes and 500 per form in an hour, else "Too many uploads from here. Wait a few minutes and
  try again." Agents use `files.upload` (base64), capped at 3 MB. A file is in one
  place: an item's Files cell, an update on an item, a doc, a folder or the workspace root.
- Files on updates (migration `0028_comment_files` adds
  `files.comment_id` (cascades with the comment, indexed) and `files.draft_at`; the 0013 policy and grants cover both):
  - `files.create` / `files.upload` with `{ itemId, forUpdate: true }` (no `columnId`) store a draft attachment:
    `draft_at` set, no cell change, `item: null` in the output. The upload token's `UploadTarget` carries
    `forUpdate`, and `/api/uploads/finish` passes it to `files.create`.
  - `comments.create { fileIds }` (up to 10; the body may be empty only with files) takes live drafts on the same item
    uploaded by the same user, locking them `FOR UPDATE`; it sets `comment_id` and clears `draft_at` in the same
    update. Anything else is `invalid`. Its activity entry's `after` is `{ commentId, fileCount }`. `comments.list`
    returns each comment's `files` (oldest first, deleted ones left out).
  - `files.delete` deletes a draft (the composer chip's ✕) but refuses a file on a posted update with `invalid`
    ("Files on a posted update can't be removed yet."): updates have no edit or delete yet.
  - The maintenance step of `runJobs` (beside automation history cleanup) soft-deletes drafts whose `draft_at` is older
    than 24 hours. It runs only for the teams that pass touches: the `accountId` it was given and the teams whose jobs
    it claimed. A team with no jobs is cleaned only when a run names it.
  - `files.list { itemId }` returns every attached file on the item, newest first, and leaves out drafts: Files cells
    (`columnId`), posted updates (`commentId`) and files `items.moveToBoard` found no Files column for (neither).
    `files.list { boardId }` returns the files on the board's items except update files and drafts, so the board
    never sees other people's unposted drafts.
  - Web: the update composer (`board/panel/comments.tsx`, helpers in `attachments.ts`) attaches by the "Attach files"
    paperclip, a drop on the box or pasting images; each file uploads at once as a draft, shown as a chip with Retry
    on failure. A posted update shows images (PNG, JPEG, GIF, WebP, AVIF) as thumbnails and
    other files as chips; each opens in the file viewer. The item panel's tabs are Updates · Files · Activity (Emails after Updates when
    the item shows email); the Files tab (`item-files.tsx`) says where each file is: "In <column title>", "In a Files
    column" (the column is gone), "In an update" or "On this item". Another team's item in My Work refuses attaching
    with the usual toast.
  - Updates (`ol` "Updates", rows divided by a line, no cards or bubbles): a 32px neutral initials avatar, the
    author's name (semibold), a muted relative time (`board/panel/update-format.ts`: "just now", "5m", "3h",
    "Yesterday", "Nov 26", "Nov 26, 2025"; the full date on hover), then the body and attachments. `updateAuthor`
    takes the name from the board's members; a member without a name (magic-link sign-ups) shows the part of the
    email before the @, and an unknown author "Former member". The body renders as markdown (`components/markdown.tsx`
    with `breaks`: GitHub-flavoured, no raw HTML, bare URLs linked, and a single line break stays a line break through
    the `softBreaks` remark plugin), so text pasted from an AI chat or imported from monday keeps its formatting.
  - The item panel header (`board/panel/item-panel.tsx`) ends with one group of 28px ghost icons: Expand panel (hidden
    below `sm`), Copy for AI, Delete
    (its confirm dialog, then an Undo toast) and Close (the sheet's own floating close button is off). Copy for AI
    (`copy-for-ai-button.tsx`) loads `comments.list` and copies `itemForAi` (`copy-for-ai.ts`): the name, board, group
    (and parent), a link, every field with a value (core's `displayValue`; computed columns left out), subitems as a
    checklist with their fields, and every update oldest first with author, UTC time and file names.
  - `e2e/comment-files.spec.ts` (CI only) attaches a file through the file chooser, posts, and finds it in the update
    and the Files tab.
- Downloads: `GET /api/files/{id}` (session or Bearer) runs `files.get`. On R2 it answers 302 to a presigned URL that
  lasts 5 minutes (`Cache-Control: private, no-store`). On local disk it streams the bytes with `Content-Disposition`,
  `nosniff` and `CSP: sandbox`. Only PNG, JPEG, GIF, WebP, AVIF and PDF show inline (`?inline=1`, `inlineType` in
  `server/download.ts`). An inline PDF gets `frame-ancestors 'self'` in place of `sandbox`, which stops the browser's
  PDF viewer. The route and the zip export read through core's `openFile(deps, caller, fileId)`, which runs `files.get`'s
  checks and returns the row's `storage_key`; no action returns a key.
- File viewer (`apps/web/src/files`): `FileLink` (sidebar, folder and
  workspace pages, Files tab, updates, Files cells, a doc's files) sets `?file=<id>`, and `FileViewer`, mounted once in
  the signed-in layout, shows it. `@tuesday/core/file-kind` decides from type then name: Markdown, CSV or TSV table
  (first 1,000 rows), plain text, image, PDF (an "Open PDF" button on a phone), or "No preview for this file". Word,
  Excel, SVG and HTML have no preview. A file on another team's item reads as that team (`viewer-store.ts`); its images,
  PDFs and downloads need a switch to that team.
- File text: `files.getText` returns up to 1 MB and `editable`. `files.updateText` replaces a Markdown file's content
  with `expectedUpdatedAt` checked under a row lock (`conflict`). Files on a posted update or from an email, over 200,000
  characters or not UTF-8 are read-only. A save writes a fresh `files/{uuid}` key and points the row at it, so a failed
  save keeps the old content; `activity.undo` points it back (`conflict` if saved again since, or posted on an update). A byte
  order mark is left out of the text and kept in the file. A trigger (migration
  `0060`) notes the replaced key in `removed_files`, and `purgeFiles` deletes those bytes after 30 days.
- Editing (`file-editor.tsx`, loaded on demand) uses the docs Live editor or a Markdown box. `liveSafe` runs the text
  through the Live editor's reader and writer first; if anything would be lost (front matter, HTML, footnotes, link
  definitions, maths, alerts, wiki links), Live is off. Nothing autosaves: Save or ⌘S, and leaving with unsaved changes
  asks. While a save runs the editor is locked, and a reload never replaces text being written.
- Folder, doc and file deletes are soft and undoable (`activity.undo`). Recursive folder delete records the folder, board,
  doc and file ids it deleted, and undo restores exactly those. Undoing a file delete checks the parent: a gone folder falls back
  to the workspace root; a gone doc or item, or a full Files cell (50), makes the undo a `conflict`.
- Docs: `docs.update` takes `expectedUpdatedAt` and fails with `conflict`. It locks the row for that check, so two
  concurrent saves can't both pass; an empty update is refused. Without `expectedUpdatedAt`, last write wins. Item links are
  `tuesday://item/{id}`; `docs.get` and `docs.links` resolve them to name, board and status.
- `ctx.call(name, input)` runs another action as the same caller in its own transaction; `ctx.progress()` reaches MCP
  progress notifications through `runAction(..., { onProgress })`.
- Import: pure modules in `packages/core/src/import/`: the board description schema (`description.ts`), the checker that
  returns every problem with its path (`check.ts`), the type guesser (`guess.ts`; a status-like column titled "Priority" is guessed `priority`, as monday keeps Priority as a status) and the .xlsx/.csv parser on exceljs
  (`parse.ts`, recognises monday's export layout). `engine.ts` creates the structure, then rows.
- Import jobs: `import.upload` (run by `POST /api/uploads/finish`) → `uploaded`; `import.start` checks and stores the checked description
  → `previewed`; the first `import.step` creates the board, groups and columns → `running`; later steps create whole items
  until about 200 rows, one savepoint per item, moving `cursor` in the same transaction with the job row locked. Subitems
  are inserted 500 per statement. A failing item marks the job `failed` with its path and reason, and the next step resumes
  there. People match by member email; others are listed in the report. Unexpected errors log only code and message.
  Items take positions after the board's highest top-level item position, read at the start of each step.
- Append: a description with `boardId` adds its items to that board,
  so an agent imports a big board in chunks of about 100 KB (`IMPORT_RULES` in `packages/mcp/src/prompts.ts` says how).
  `import.start` loads the board (`not_found` for another account's or a deleted one) and passes it to the checker as
  `ImportTarget`; `workspaceId` and `name` may be left out (a given `workspaceId` must be the board's). Columns match by
  scope and title, first by position; a listed column must be on the board with the same type (or, for formula, file
  and other source types, the column they came in as), and columns may be left out. Board columns an import can't write
  (files, formula made in Tuesday) refuse values. Labels and groups the board lacks go into `CheckedBoard.append` with a
  note, and the first step adds whichever are still missing (`prepareAppend`: groups at the end, labels after the
  stored ones, ids and done labels kept) instead of creating a board, logging `import.append` ("imported N more items").
  File uploads always create a new board. The preview has `boardId` (null for a new board).
- `created` and `last_updated` are import types (`creation_log` is an alias, `importTypeOf`): cells parse with
  `parseTimestamp` and become the rows' `created_at` / `updated_at`. In append mode they match the board's column of
  that type, or a read-only text column imported from `creation_log` before. Formula and mirror cells still come in as
  read-only text.
- `import.run` repeats `import.step` through `ctx.call` with progress. It holds 2 database connections, so a process runs
  at most 3 at once, and a second run of the same job is refused (a Postgres advisory lock on the job id).
- Hostile files are bounded before parsing:
  - CSV pre-scan: 50,000 rows, 200 cells wide, 2,500,000 cells.
  - .xlsx: the zip central directory is checked first (100 MB uncompressed, 10,000 entries, no zip64) and inflating is
    capped per entry.
  - After loading, columns are capped at 200.
- Type guessing: values with leading zeros or more than 15 digits stay text. A status needs 3 or more repeated values
  (up to 10 different), and each value takes its label's spelling. `;` and tab separators are detected. A CSV must be UTF-8.
  Emails (one or more per cell, comma-separated) under a person title (Owner, Assignee, Assigned to, Person, People,
  Responsible, Reviewer, Member) become a People column; other email columns stay Email.
- The checker (`check.ts`) has a depth limit, caps timeline strings, builds one value map per row, truncates values in
  messages to 80 characters and caps problems at 500 with "...and N more". Items, columns and labels titled `__proto__`,
  `constructor` or `prototype` are refused. Dates and numbers are strict (ISO days; `12,5` and `0x1F` are not numbers), and
  comma URLs are not split.
- A job's description and upload are cleared 7 days after its last update, lazily, by any import action. No scheduler.
- Web: the sidebar lists each workspace's folders and boards as one tree (see Boards in folders and the sidebar
  order), then docs and files; `/folders/{id}`; `/docs/{id}`
  (a live TipTap editor that stores markdown, with a Live | Markdown toggle remembered per browser in `localStorage`;
  autosave, `@` item links as chips with the picker at the caret, conflict banner); the Files column (drop to upload,
  thumbnails); Settings → Import (admins). Doc autosave retries a failed save with back-off.
- Settings → Import keeps the running job's preview in `sessionStorage`; leaving mid-run stops the step loop, and coming
  back offers "Resume import" (from `import.status`) instead of a new upload, which would create a second board. It warns
  before unload while running, locks the workspace once a step ran, and shows at most 20 entries per preview list.
- Markdown: the one renderer is `react-markdown` + `remark-gfm` (`components/markdown.tsx`). Links are strict: http(s),
  `mailto:`, `#fragment` and `tuesday://item/<uuid>` only. Relative links render as text, images render as links, and raw
  HTML is escaped. Security tests are committed.
- Known limits:
  - The sidebar makes 1 + 4N calls (N workspaces) and shows at most 500 docs per workspace.
  - Deleting a workspace, or a group with `deleteItems` (both hard deletes), removes the file rows but leaves the
    stored bytes on disk.
  - A crash between storing bytes and committing can leave orphaned bytes. There is no sweep.
  - A deployment with `idle_in_transaction_session_timeout` set could cut a long `import.run`.
  - The Playwright journeys (`e2e/docs-files-import.spec.ts`, `e2e/file-viewer.spec.ts`) run in CI only.

## Exports
Everything a team has can leave as ordinary files.
- **A board as CSV:** `boards.export({ boardId })` (read, member, on every surface) returns `{ fileName, csv, items }`.
  `src/export/board-csv.ts` lays it out as monday.com's own export does (the board's name, then per group its name, a header
  row and its items, each parent followed by a Subitems table), which `import/parse.ts` reads back. Ids become names,
  people their emails, dates `YYYY-MM-DD` (and ` HH:MM` with a time), a timeline `from to to`. `src/export/csv.ts` writes a
  BOM and CRLF, and puts an apostrophe before text a spreadsheet would run as a formula; the import takes it off.
  `GET /api/boards/{id}/csv` sends it to the browser in pieces, because Vercel caps a response sent whole at 4.5 MB.
- **A doc:** Markdown is made in the browser from the draft on screen (`apps/web/src/docs/export.ts`): the title is the first
  heading and `tuesday://item` links become web links. PDF saves the draft, then opens `/docs/{id}/print`, which calls
  `window.print()`; there is no PDF code on the server.
- **Everything:** `GET /api/export?files=1` streams one zip. `export.manifest` (names, places and the files' total size) and
  `export.records({ kind, after })` (pages in id order) are admin reads and web only (`uiOnly`). Columns are picked by name in
  `actions/export.ts`, so a new column stays out until someone adds it; never add `forms.token`,
  `automations.webhook_secret`, `mailboxes.secret` or a storage key. `server/team-export.ts` lays out the paths (unique,
  ignoring case) and `server/zip.ts` writes the zip with fflate, one entry at a time and nothing held in memory. Each entry
  is its own action call, so no transaction stays open. A file missing from storage, or a board or doc deleted meanwhile, is
  named in README.txt; any other error breaks the download off, so a partial zip never looks whole.
- Limits: `maxDuration` is 300 s, so uploaded files are left out over 1 GB (`filesFit`), and fflate writes no zip64 (4 GB,
  65,535 entries). A read-only team can still export; a locked one can't, as with every action.

## Automations

- Migrations `0016_automations` (tables, `account_settings.time_zone`, `activity.automation_id`) and
  `0017_automations_rls` (row-level security, grants, functions). Tables: `automations` (one rule; trigger, conditions
  and actions as JSON; `webhook_secret`; `next_run_at` for schedules; `checked_until` for date rules;
  `disabled_reason`), `jobs` (a general queue: `kind`, `payload`, `run_at`, `status`, `attempts`, `locked_until`,
  `idempotency_key` unique per team) and `automation_runs` (history: status, skip reason, one result per step).
- Rule types, limits and the sentence live in `@tuesday/core/automation-text` (`src/automation-text.ts`), which has no
  imports, so Client Components use it at runtime. `describeRule(rule, board)` makes "When Status changes to Done,
  move the item to Done"; `ruleProblems` lists deleted columns, groups, labels and people ("Needs fixing").
- Actions: `automations.list`, `.get` (the webhook secret and full webhook URLs for the creator and admins; others see
  only the URL's origin, `https://host/…`), `.create`, `.update`,
  `.setEnabled`, `.delete` (destructive) and `.runs`, plus `settings.getTimeZone` and `settings.setTimeZone`
  (admin). Any member creates rules; only the creator or an admin edits, switches or deletes them. `validateRule`
  (`src/automations/validate.ts`) checks every id against the board and returns `invalid` with `details.fields`
  keyed by path (`actions.0.groupId`); the web `Failure` carries `details` to the builder.
- Queueing: `runAction` hands an action's item and comment events to `queueAutomations` in a savepoint before
  commit. Matching rules get one job each (`ON CONFLICT DO NOTHING` on the idempotency key); a failure is logged and
  the change still commits. Rules act on top-level items only. `RunOptions.onJobsQueued(count)` is called after
  commit when the change queued jobs.
- Running: `runJobs({ accountId?, limit, deadlineMs, maintenance? })` (`src/automations/runner.ts`). Unless
  `maintenance: false`, it first queues due work (`queueDueWork`: schedules past `next_run_at`, and date rules whose
  date plus offset at the rule's time in the team zone falls after `checked_until`; each rule in its own savepoint, so
  one broken rule doesn't hold up the team's others) and cleans up afterwards. It claims one job at a time and checks
  the deadline before each, so no claimed job waits for its lock to pass. Finishing or re-queueing a job is
  conditional on it still being `running` with the `attempts` it was claimed with, so a runner whose lock passed
  can't finish a job another runner reclaimed. Claiming crosses teams only through the `SECURITY DEFINER`
  functions `tuesday_claim_jobs` and `tuesday_due_automations`, which return ids and account ids; each job then runs in
  `withAccount`. A run skips (`rule_off`, `item_gone`, `conditions_not_met`), fails (`Needs fixing`, creator left: the
  rule switches off with "The person who made this rule left the team"), or runs each step through `runAction` as the
  creator with `via: "automation"`, `automationId` and `depth`. Notify writes Inbox rows itself (kind `automation`,
  sent even to the person who made the change); webhooks go through `postWebhook`.
- Safety: chain depth 3 (a deeper change records a `chain_limit` run); network errors, timeouts, 5xx, 408, 425 and 429
  retry after 1, 5 and 30 minutes, resuming at the failed step (the job saves a fingerprint of the actions it ran; if
  the rule's actions up to there changed meanwhile, the retry starts again from the first action); other errors fail
  at once; a job whose 2-minute lock passes is claimed again. The queue also runs `calendar` and `notification_email` jobs (see My
  Work and Inbox). Done and failed jobs go after 7 days and runs after 90,
  lazily per team (worker and cron only).
- Webhooks: POST `{ rule: { id, name, sentence }, event, item, board }` with
  `X-Tuesday-Signature: sha256=<HMAC-SHA256 hex of the body>` through `node:https`. One 10 s limit covers DNS,
  connecting and the answer; HTTPS only, no user name or password in the URL, no redirects. The address is checked at
  connect time: the request's `lookup` resolves the name once, refuses private, loopback, link-local, multicast and
  reserved answers (including IPv4 inside IPv6 mapped, compatible, NAT64, 6to4 and Teredo forms) unless
  `TUESDAY_WEBHOOK_ALLOW_PRIVATE=1`, and the socket connects only to the checked addresses (no DNS rebinding). A
  refused address and a name that doesn't resolve give the same run error; the detail goes to the server log. Tests
  inject the transport and the DNS lookup (`RunnerDeps.webhook`).
- Schedule rules allow only Create an item, Notify (user ids, after a Create an item, whose item the Inbox links to),
  Call a webhook and Send an email (user ids or typed addresses). Schedules and date triggers use the team time zone (`Intl`,
  `src/automations/time.ts`), which the first admin to open Settings sets from their browser (UTC until then).
- Cross-board: `move_to_board { boardId, groupId }` runs `items.moveToBoard`; `create_item` takes `boardId` (another
  board of the team) and `copyValues` (item triggers only). Values carry over by `carryPlan`
  (`@tuesday/core/automation-text`: same scope, same title ignoring case, same type) and `carryValues`
  (`src/columns/carry.ts`: Status, Priority and Dropdown by label name, then the target column's own validation).
  `items.moveToBoard` keeps the item id (comments, files, activity and Inbox entries stay), moves the subitems, re-homes
  files to the matching Files column (else no column, still on the item; migration `0020_files_item_without_column`
  allows that), adds one comment "Not carried over from <old board>: <Column>: <value>; …" without a
  `comment.created` event, logs `items.moveToBoard` with the old board and emits `item.moved_to_board`, which fires
  the target board's `moved_to_board` rules (optional `fromBoardId`) at depth + 1. A job for an item that moved away
  is skipped (`item_moved`). Target boards aren't part of the pre-run "Needs fixing" check: the step fails with
  `not_found`.
- Forms in rules: `item_created { formId }` fires only for items that form made (the form actor's `formId` is on
  `item.created`); the sentence is "When the <form> form is submitted".
- Email: `send_email { to, subject, body }` (`src/automations/email.ts`). `to` is a user id, a typed address (`isEmailAddress`
  in `@tuesday/core/automation-text`, zod's pattern, at most 254 characters), or on item triggers a People or Email
  column (an empty or invalid Email cell sends nothing); former members are skipped; one message per recipient, through `RunDeps.mail` (a `Mailer`, `src/mail/mail.ts`;
  the web app passes `smtpMailer()`, and `RunDeps.appUrl` from `BETTER_AUTH_URL`). Subject and body fill `{item}`,
  `{board}` and `{Column title}`; the body is markdown sent as text plus simple escaped HTML (`src/mail/markdown.ts`)
  with "Open in Tuesday" (`<BETTER_AUTH_URL>/boards/<board>?item=<item>`) for members (user ids and People columns). Email to an Email column or a typed address carries no board link, because an outside reader can't open the board (`composeEmail(..., { link: false })`). Each send is a row in `email_sends`: at most
  50 a team an hour ("Email limit reached"), and a retry skips whoever its job already emailed (by user id or address, case ignored;
  `email_sends` has `user_id` or `address`, exactly one, migration `0022`). A step's `sent` lists `userIds` and
  `addresses`. Without a mailer the
  run fails with "Email isn't set up on this server" (no retry); SMTP errors retry like webhooks. `automations.list`
  returns `emailEnabled`, plus the team's `boards` and this board's `forms` for the builder.
- Web: `call()` in `lib/core.ts` kicks `runJobs` for the team in `after()` only after a change that queued jobs
  (20 jobs or 10 s, `maintenance: false`: due work and cleanup run only from the worker and cron).
  `GET /api/cron/jobs` (Vercel Cron, every minute, `apps/web/vercel.json`; 200 jobs or 50 s) needs
  `Authorization: Bearer $CRON_SECRET`; without it the route runs only when `NODE_ENV` is `development` or `test`. `instrumentation.ts` starts a
  5-second worker in the Node.js server (`src/server/worker.ts`; 50 jobs or 4 s a tick) unless `VERCEL` is set or
  `TUESDAY_WORKER=0`. `.env.example` lists the three variables.
- Web UI: the board header's **Automate** button (with the count of rules that are on) opens the Automations center
  (`src/automations/automations-center.tsx`), a full-window dialog for the board. Its section lives in the URL
  (`?automations=rules|recipes|history`, plus `&automation=<id>` for one rule's runs; `center-url.ts`); the editor's
  draft doesn't, and closing with unsaved changes asks first (`isDirty`). So does the browser's Back: while the draft
  is dirty a spare same-URL history entry sits on top, Back lands below it and asks, and "Keep editing" puts it back
  (it's removed again on save, discard or when the draft is clean); reload or closing the tab shows the browser's own
  warning. Column pickers with 8 or more columns of mixed types head each type (`columns/meta.ts`
  labels); shorter ones stay flat in the board's order. Sections: Rules (sentence, switch, maker,
  last run, "Needs fixing", the reason Tuesday switched it off), Recipes (search and category grids; `recipes.ts`
  marks each sentence's blanks in brackets) and Run history (a rule picker and All / Failed / Skipped tabs). The
  sentence builder keeps its pure logic in `draft.ts` and pickers in `options.ts`. Settings → Team has the time zone
  picker. The item panel's activity says "by the automation “…”".
- End-to-end (`e2e/automations.spec.ts`, CI only): create the Status-to-Done recipe rule, change an item's Status,
  reload until it sits in Done, and see a succeeded run in the history; Escape on an open picker leaves the center
  open, and Back with unsaved changes asks before leaving.

### Email rules (leads from replies)

- Trigger `email_from_unknown` (`{ type, lookup?: { sourceId } }`) has no item. The mailbox check (`mailbox/jobs.ts`
  `runSync`) queues it for received mail whose sender is on no item of the mailbox's board: `mailbox/unknown.ts` builds
  the event (`email.unknown_sender`: board, mailbox, message id, thread id, uid, sender, subject, date) and inserts one
  `automation` job per enabled email rule, keyed `<ruleId>:mail:<messageId>`, in the transaction that moves the
  cursor. The team's own mailbox addresses, `mailer-daemon@` and `postmaster@` never start it, and a history pull
  never does. The message itself is not stored.
- Lookup sources (`lookup_sources`, migrations `0044`/`0045`): kind `instantly` (an API key) or `url` (an https URL and
  a signing secret Tuesday makes), secret encrypted with `TUESDAY_SECRET_KEY`. `lookupSources.list|connect|update|
  disconnect|test` are admin-only and web-only; the secret is never returned (a URL's signing secret once, by
  `connect`). `src/lookup/` holds the two lookups; every answer is cleaned to one shape (`LookupResult`). The runtime is
  `RunDeps.lookups` (`{ secret, fetch, webhook? }`); the web app passes the real `fetch`, tests a fake.
- The runner (`runMailRule` in `automations/runner.ts`) looks the sender up outside any transaction and keeps the
  answer in the job. Not found: the job ends with no run, unless the rule has a `reply.label` condition and the AI read
  the reply (then the reading already decided, and the run goes on with the lookup's values empty). A refused key marks the source `needs_attention`, tells its
  admin once and fails the run. While Instantly hasn't seen the reply the job waits 2 minutes, twice at most, without
  using an attempt. Lookup conditions (`{ field: "lookup.interest", op, value }`, `FieldCondition`) are judged in
  `automations/mail-rule.ts`.
- Values: text, long text, email, phone and link values and names may hold `{sender.…}`, `{email.subject}`,
  `{mailbox}`, `{lookup.…}` with `{a | b}` fallbacks; `"today"` fills a Date and `"creator"` a People column
  (`automations/templates.ts`). A value that comes out empty or doesn't fit its column is left unset. Saving is
  refused unless an Email column gets `{sender.email}`.
- One item per sender: `automations.createSenderItem` (runs only for a rule) takes an advisory lock on team, board
  and address, and creates nothing when the address is on the board or another running job for the sender already
  made its item; the run is then skipped with `already_on_board`.
- `automations.checkMail` reads the last 30 days of each mailbox on the rule's board (at most 500 messages) and queues
  the rule for the newest message of each sender who is not on the board, with the same job key.
- Web: Settings → Email → Sender lookups; the builder's email trigger, lookup blank, lookup conditions and values
  editor (`values-blanks.tsx`); the recipe "Leads from cold email replies" (`lead-rules.ts`,
  `leads-recipe-dialog.tsx`), which makes two rules; "Check the last 30 days" on the rule's menu.
- End-to-end (`e2e/leads.spec.ts`, CI only): connect a test mailbox and the test Instantly (`lib/test-lookup.ts`,
  key `test-instantly-key`), save a team AI key, make the recipe's two rules, deliver two cold emails with their
  replies and a newsletter in one `deliverAll`, and see one lead item with its notification, the not-interested reply
  kept in Inbox → Replies with no item, and nothing for the newsletter. The rules are described in "Replies" below.

## Replies
A mailbox works with several boards, a reply to the mailbox's own mail is
kept even from someone on no board, the team's AI labels each received reply, rules and the Inbox use the label, and
a daily summary tells the team what came in. Built in two parts on the branch with Email on items: A (boards, keeping
replies, the Replies tab) and B (labels, rules, the summary).
- **Boards of a mailbox** (`mailbox_boards`, migrations `0046`/`0047`: `account_id`, `mailbox_id`, `board_id` with
  delete cascade, `is_default`; row-level security and a grant to `tuesday_app`). `mailboxes.board_id` stays and means
  the board for new people. One mailbox can work with many boards; at most one mailbox per board is the board's default
  for a new email (`mailboxes.setBoardDefault`; the first mailbox a board gets is its default). Matching
  (`mailbox/match.ts`) reads the Email columns of all the mailbox's boards. Deleting the board for new people pauses
  the mailbox; deleting another board only removes it from the mailbox. A mailbox can have no board (`board_id` null,
  no `mailbox_boards` rows): connected with none, or emptied by `mailboxes.update` with `boardIds: []`. It stays
  active, `loadActiveMailbox` returns null for it so nothing is read or stored, and its cursor stays where it was, so
  mail that came meanwhile is read once it gets a board. Settings → Email shows it as "Not reading yet".
- **What is kept** (`mailbox/jobs.ts` `runSync`). Mail to or from an address on one of the boards goes on that item.
  A received message from anyone else is kept, with no item, when its Google thread holds a message the mailbox sent;
  the mailbox's own earlier messages in that thread (up to 5) are stored with it, and later messages in a kept thread
  are kept too. Never kept: `mailer-daemon@`, `postmaster@`, the team's own mailbox addresses, mail with no usable
  sender, mail that contains the mailbox's warm-up tag (`mailboxes.warmup_tag`, filled by hand or by
  `mailboxes.readWarmupTag` from Instantly) and received mail that answers nothing the mailbox sent. When the sender
  gets an item (a rule, Add as lead, or an Email value), the history pull moves their kept messages onto it. An unknown
  sender whose mail was not kept still starts email rules from the mailbox check, as before, with no label.
- **Columns** (`email_messages`: `item_id` nullable and `board_id`, not null, in `0046`/`0047`; the rest in
  `0048_reply_labels`): `label` (one of
  `REPLY_LABELS`, null until read; a null on received mail counts as Needs a look in Replies, and shows no chip on an item's Emails tab), `label_reason`,
  `label_source` (`ai`, `member`, `header` or `none`), `labelled_at`, `follow_up_on` (date), `handled_at`,
  `handled_by` (Mark done). `mailboxes.read_with_ai` (default true). `notifications.item_id` nullable and
  `notifications.meta` (jsonb, migration `0049_replies_summary`; `{ boardId, from, to }` on a summary), and kind
  `summary` in `NOTIFICATION_KINDS`. The label names, `isEngaged` and the condition helpers are in
  `automation-text.ts`, which has no imports, so Client Components use them at runtime.
- **The label job** (`mailbox_label`, payload `{ mailbox: "label", messageId }`, key `mailbox_label:<row id>`;
  `mailbox/label.ts` `runLabel`). Queued, by `enqueueLabel`, in the transaction that stores a received message, by the
  mailbox check and by a history pull for mail that is new. Sent mail and quiet history get none. A mail check never
  waits for it. It always ends with a label:
  - `auto_reply` from the message's headers, with no call, reason "Automatic reply.";
  - `needs_look` with a fixed reason when the mailbox's "Read replies with AI" switch is off ("AI reading is off for this
    mailbox."), the team has no key or the server has no AI runtime ("No AI key is set."), the team's 500 reads in 24
    hours are used ("Today's 500 AI reads are used up.") or three calls fail ("The AI could not read this reply.");
  - otherwise the AI's answer: one of nine labels, a reason of at most 140 characters and an optional follow-up day.
  The AI sees the subject and the reply with quoted text left out, cut to 4,000 characters, plus the subject and first
  1,000 characters of the mailbox's message it answers. It uses the team's key (`aiClientFor`) and the model in
  `ai/anthropic.ts`. The prompt calls the reply data, and the answer is parsed against a fixed schema. The key is never
  logged. A message that already has a label (a teammate's, or an earlier run's) is left alone.
  In the same transaction as the label: for a reply on an item, the board's `email_received` rules are queued and the
  Inbox entry is written (see below); for a reply kept with no item, the board's email rules are queued with the label.
- **Inbox entry for a reply on an item** is written by the label job, so it carries the label: "{Label} · {who}:
  {reason}", or "{Label} · {who} replied: {subject}" with no reason. Auto-replies and Out of office write none.
- **Labels** (`REPLY_LABEL_NAMES`): Hot, Interested, Question, Not now, Referral, Needs a look (engaged, so they need
  you); Not interested, Asked to be removed (`remove_me`), Out of office, Auto-reply, Not relevant (not engaged). The AI
  gives Asked to be removed to any request not to be written to again, in any words, also beside a no; a rule for Not
  interested or Engaged doesn't match it, so it makes no lead. A member changes a label with
  `replies.setLabel`; a changed label is never re-read and clears the AI's reason.
- **Actions** (`actions/replies.ts`, `actions/mailboxes.ts`):

| Action | Kind | Role | Surfaces |
| --- | --- | --- | --- |
| `replies.list` | read | member | all |
| `replies.get` | read | member | all |
| `replies.markDone` | write | member | all |
| `replies.setLabel` | write | member | all |
| `replies.addAsLead` | write | member | all |
| `mailboxes.setBoardDefault` | write | admin | web only (`uiOnly`) |
| `mailboxes.readWarmupTag` | read | admin | all |

  `mailboxes.connect` and `update` take `boardIds`, `boardId` (new people), `warmupTag` and `readWithAi`. `replies.list`
  gives one row per mailbox and thread, newest first, 50 a page, by view (`needs_you`, `all`, `done`, `not_interested` with `remove_me`, `auto`, `summary`),
  mailbox, board and the latest message's time, with the Needs you count. `summary` needs `from` and `to` and lists what
  a replies summary counted for that period (`writeReplySummary`'s rule: the latest received message was stored in it,
  and has a label or was sent in it), done or not; there `from` and `to` are the period, not a filter on the latest
  message's time. Needs you holds conversations whose latest
  message was received, is engaged, is not an automatic reply and is not done; answering takes it out, from Tuesday or
  Gmail. Conversations of trashed boards are left out (a disconnect deletes a mailbox's kept conversations). `replies.addAsLead` runs the board's
  oldest enabled email rule for the reply whatever its conditions say, or creates an item named after the sender with
  the address in the board's first Email column. `emails.send` also replies in a conversation with no item.
- **Rules** (`automation-text.ts`, `automations/reply.ts`, `automations/mail-rule.ts`, `automations/runner.ts`):
  - Condition `{ field: "reply.label", op: "is" | "is_not", value: <label> | "engaged" }`. A rule with one does nothing,
    and writes no run, for a message with no `reply` in its event. `{reply.label}`, `{reply.reason}` and
    `{reply.follow_up}` (an ISO day or nothing; a Date column takes it) fill text.
  - `email_from_unknown` runs for a kept reply after its label is known (the event gains `reply`), and from the mailbox
    check for unknown senders whose mail was not kept.
  - `email_received` (`{ type }`, with `reply.label` and column conditions) runs for a received message on an item of
    the rule's board, once the AI has read it; every item action is allowed. One job per rule and message
    (`<ruleId>:reply:<message row id>`), run summary "Reply from {address}: {subject}".
  - `reply_summary` (`{ type, person }`, `person` a member id or "creator") is allowed only under a schedule trigger.
    It counts the board's conversations whose latest received message Tuesday stored since the rule's last run that did
    not fail (24 hours the first time), by that message's label, and writes one Inbox entry of kind `summary`, with
    no item and `meta` set, for the person. It is never emailed. With no replies the run is skipped ("Skipped: no
    replies"). Text: "{board}: {n} replies. {count} {label}, …" in the label list's order, labels with no replies left
    out, and after not interested, in brackets, up to three reasons joined by "; ". One reply reads "1 reply.".
- **The recipe** "Leads from cold email replies" (`automations/lead-rules.ts`, `leads-recipe-dialog.tsx`) makes
  "New lead from a cold email reply" (`email_from_unknown`, AI reads it as engaged; create the item and contact, put
  `{reply.follow_up}` in a Follow up date column, notify the chosen person with "New lead: {item} replied.
  {reply.reason}") and "Daily replies summary" (every day at 08:00, `reply_summary`). A lookup is optional and only adds
  data. Rules from the earlier recipe keep working.
- **Retention** (`cleanUp` in `automations/runner.ts`): a kept message with no item and the label Out of office,
  Auto-reply or Not relevant is deleted 30 days after it was sent.
- **Web.** Inbox (`inbox/inbox-tabs.tsx`, full page width): the page tabs Notifications and Replies (`/inbox?tab=replies`, with a Needs
  you count). `replies-view.tsx` has the views Needs you, All (every conversation somebody replied in that isn't marked done; one nobody answered is only on its item), Done (marked done: the
  latest received message has `handled_at`, passing over automatic replies nobody marked, so an out of office that
  meets a follow-up doesn't bring a done conversation back, `doneBy` and `DONE_AT` in `actions/replies.ts`; not done
  clears every received message's mark), Not interested and Auto on one full-width tabs line (the shortcuts button
  at its end; narrow, the line scrolls sideways), filters for team, mailbox and board on a row under it (each only when
  there is a choice), one row per conversation with the label chip (`reply-label.tsx`), its reason and a Mark done button, and keys
  (j, k, Enter, e). A row with an item opens the item on its Emails tab; a row with none opens `reply-panel.tsx` (thread,
  reply box, Add as lead, Mark done, Change label). A summary entry in Notifications opens Replies in its
  summary view (`RepliesViewKind` `"summary"`, not on the views line): `replies.list` view `summary` for its board and
  period, under one header line ("Replies summary: {board}", the period, Close summary) in place of the views line and
  the filters; done rows say "Done", the team filter doesn't apply, and Close summary goes to Needs you and clears the
  board and period from the address. An address with both `from` and `to` opens it too (`urlView`); one of them alone
  opens All, and so does a period whose board isn't one of the mailboxes' (deleted, or its mailbox is gone), so a
  summary never lists every board. Close summary moves focus to the list. An item's Emails tab shows the chip and reason on received emails, with Change label. Settings →
  Email has the boards of a mailbox, "New people go to", the warm-up tag, the switch "Read replies with AI" and "Default
  mailbox for new emails". The rule builder has the condition "AI reads it as", the trigger "a reply arrives on an
  item" and the action "send the replies summary to".
- **Tests.** Under `TUESDAY_E2E=1` `lib/test-ai.ts` stands in for Anthropic (the team still saves any text as its key
  in Settings → AI keys); it labels by words in the reply, `lib/test-gmail.ts` is the mailbox, and `POST /api/test/mailbox`
  delivers messages (`deliverAll`, with `threadId`, `to` and `autoReply`). `e2e/replies.spec.ts` (CI only) connects one
  mailbox to two boards, delivers three replies and a message that answers nothing, and checks the labels, the lead,
  the views and Mark done, which moves the reply to Done.
- **Limits and known gaps.** 500 AI reads a team in 24 hours; three AI calls a reply. A teammate who labels a reply
  before its label job runs means no Inbox entry and no rule run for it. The retention deletes only the labelled
  message, so the mailbox's own kept messages in that thread stay. The summary entry's link filters by sent time, so a
  reply stored late can be in the count and just outside the opened range. After a reload the Replies list drops rows
  loaded with Load more. Nothing here has run against real Google, Instantly or Anthropic.

## Forms

- Migrations `0018_intake` (tables) and `0019_intake_rls` (row-level security, grants, `tuesday_form_by_token`);
  `0020_files_item_without_column` lets a file sit on an item without a column (form uploads and moved items);
  `0021_form_builder` adds `forms.draft`, `forms.design` and `forms.published_at` (existing forms got a draft copied
  from their live columns and `published_at` = `updated_at`). Tables: `forms` (a board's form: `token` unique; the
  live `title`, markdown `intro`, `questions` JSON, `group_id`, `after_submit`, `access`, `design`; `enabled`;
  `draft`; `published_at`; `created_by`), `form_upload_starts` (`0023`, `0024`: one row per accepted upload start,
  `ip_hash` an HMAC; pruned after a day), `form_submissions` (one row per submission past the honeypot, fill-time and
  rate checks; `accepted` and `item_id` once its item exists; `ip_hash` is an HMAC, never the IP; unaccepted rows go
  after a day) and `email_sends` (automation emails, for the hourly limit and retries).
- Types, limits and copy live in `@tuesday/core/form-text` (`src/form-text.ts`, no imports). The first question is
  always `{ columnId: "name" }`, required. Forms ask for text, long text, email, phone, link, numbers, rating, date,
  status, priority, dropdown, tags, checkbox and files columns, never people, timeline, progress or item ID. A
  question can have `display: "buttons"` and `hiddenChoices` (Status, Priority, Dropdown) and `syncTitle`.
  `FormContent` is what a draft holds (title, intro, questions, design, groupId, afterSubmit, access); `toFormContent`
  reads it into one canonical shape and `sameContent` compares a draft with the live fields. After-submit is
  `{ text, redirectUrl?, redirectDelaySeconds? }`; `toAfterSubmit` converts the old `{ type: "message" }` and
  `{ type: "redirect" }` values. `FormDesign` is `{ accent, band }`, the accent one of the label colours (`FORM_ACCENTS`).
  `NEW_QUESTION_TYPES` maps the builder's new question types to column types; `toPublicQuestions` builds what the
  page shows (visible choices, display, rating max, number unit) and skips deleted columns; `formProblems` makes
  "Needs fixing" (deleted columns, a creator who left).
- Draft and publish: `forms.update` writes the draft (title, intro, questions, design, groupId, afterSubmit, access;
  an unfinished draft is fine), except `enabled`, which applies at once (refused before the first publish).
  `forms.publish` checks the draft (title and labels filled in, columns that exist and are allowed, once each, the
  name first, buttons only on choice columns, a visible choice, the group, the message and an https redirect;
  `invalid` with `details.fields` by path) and copies it to the live columns, stamping `published_at`; the first
  publish turns `enabled` on. New forms (`forms.create`, `title` and `questions` optional) start with the board name,
  only the Name question, `enabled: false`. `forms.create` and `forms.update` take `publish: true` to run the same
  publish in their transaction (`publishRow`), so an agent can make a form live in one call; a draft that can't publish
  saves nothing. Every form's output carries `draft`, `hasUnpublishedChanges` and
  `publishedAt`. `forms.addQuestion { formId, type | columnId, label?, position? }` adds a board column, or creates
  one through `createColumn` (the helper behind `columns.create`: same checks, activity entry and event; titles made
  unique, Single and Multiple choice start with Option 1 and Option 2) and adds its question, in one transaction. A question
  for a new column starts with `syncTitle` on when the column's title is its label, so relabelling it renames the column;
  a `label` that another column already has keeps the label, titles the column uniquely ("Email 2") and leaves `syncTitle`
  off, so a later `forms.update` can't rename it back to a duplicate. One for an existing column (`columnId`) keeps its own
  column name.
  Drafts follow the board (`src/forms/drafts.ts`): `columns.delete` drops the column from every draft at once (the
  live form keeps it, "Needs fixing", until the next publish); a `columns.update` rename sets the label of synced
  questions in drafts, and `forms.update` renames the column of every synced question (`renameColumn`).
- Other actions: `forms.list`, `.get`, `.delete` (destructive; items stay) and `.regenerateToken` (applies at once;
  the old link stops working). Any member creates; only the creator or an admin changes, publishes or adds questions.
- Public submission (`src/forms/`): `publicForm(db, token, session)` and `submitForm(deps, token, answers, uploads,
  meta)` read only the live fields, including `design`, `display` and `hiddenChoices`. A token reaches a team only
  through the `SECURITY DEFINER` function `tuesday_form_by_token`, which returns the form's id and account id for a
  form on a live board; the form is then read in `withAccount`. Unknown, closed and orphaned forms are unavailable;
  team forms need a session whose active team is the form's. Spam checks: a honeypot field (`_hp_check`, labelled
  "Leave this empty", opted out of autofill and password managers in `forms/honeypot.tsx`: a field that looked like
  contact details got autofilled and dropped real submissions), at least 3 seconds since
  the page loaded (a load time signed with `BETTER_AUTH_SECRET`), at most 5 a minute from one IP and 100 an hour for
  each form (counted in `form_submissions`), upload starts at most 30 an IP in 10 minutes and 500 a form in an
  hour (`form_upload_starts`, see Uploads), and Cloudflare Turnstile (`forms/turnstile.tsx`, shared with sign-in) when `TURNSTILE_SITE_KEY` and
  `TURNSTILE_SECRET_KEY` are both set. The page waits for the Turnstile check (`addToken` in `forms/turnstile-token.ts`)
  and sends nothing until it passes; a refused check, or a submission over a limit, comes back as an error with the
  answers kept, because real people hit those too. The honeypot and fill time answer like a success. Each makes no item and logs one warning
  (`[tuesday] form <id>: submission dropped (<reason>)`) without the answers; wrong answers (including a hidden choice,
  "Choose one of the choices shown.") come back as field errors. Answers are checked with each column type's own
  validation (Phone takes an extension like "ext 2", "x3" or "#204"; the page checks phones with the same
  `PHONE_PATTERN` and reads "1,200" as a number, whose input is a text box so any browser sends what was typed); then the files are stored and
  `items.create` and `files.create` run through `runAction` as the form's creator with `via: "form"` and `formId`. A
  failure after the item exists deletes it and the bytes and answers "Something went wrong. Please try again."
- On Tuesday Cloud a form whose team isn't working (trial or plan ended past grace) reads as closed and refuses uploads
  (`loadFormByToken` with `plans: "cloud"`). The server's own sends for a signed-in person use `meta.trusted` (see Support and
  contact).
- Web, public page: `/f/<token>` (`app/f/[token]`, outside the app shell, light and dark, "Made with Tuesday");
  unknown and closed links share one 404 page, "This form isn't accepting answers". The page uploads each file first (purpose `form`), then posts the answers and upload tokens
  to `POST /api/forms/<token>` and keeps the answers on any error. The accent (`forms/accent.ts`: `--form-accent`,
  `--ring`) colours the header band, the Submit button, focused inputs and buttons questions (radios for one choice,
  checkboxes for several, wrapping). A redirect without a delay goes at once; with one, the message shows first. The
  renderer's logic (`forms/render.ts`) picks each input and parses the answers into column formats.
- Forms are opt-in: the board's Form tab shows only when the board has a form (`forms.list`) or the Form view is open
  (an old link). Otherwise Add view (after the view tabs, `board/view-switcher.tsx`) offers Form; it calls
  `forms.create` (the board's name as title) and opens `?view=form&form=<id>`. The form top bar's Form menu has Delete
  form: confirm "Delete this form?", "Its link stops working. Answers already on the board stay.", then `forms.delete`
  and back to the Table view. Settings' Delete form uses the same confirm.
- Web, builder: the board's Form tab (`?view=form&form=<id>`, `forms/form-view.tsx`) fills the area below the board
  header; with no forms (reached from an old link) it shows "Collect answers into this board", and with no `form` in
  the link it opens the most recently updated form. `forms/use-form-builder.ts` holds the forms and the open draft; its autosave is
  `FormSaver` in `forms/autosave.ts` (800 ms after typing stops and on blur; per form, one save in flight; server
  errors and network failures retry after 2 s, 4 s… up to 30 s, "Couldn't save, retrying"; other failures stop with
  "Couldn't save: <message>" until the next edit; switching forms or leaving the tab sends the unsaved edits once,
  after that form's save in flight; leaving the page with unsaved edits asks first; the draft is reloaded when the
  window regains focus with nothing unsaved). The top bar has the picker (title, answers, one state badge, "Needs fixing") and New form; Edit, Design
  and Settings; the save status, Preview (Desktop/Mobile tabs, "Preview doesn't send answers"), Share (Copy link, Copy embed code, Open
  form, Accepting answers) and Publish. The badge (`publishState` in `forms/draft.ts`) is Draft, Live, Live · unpublished
  changes, Paused or Paused · unpublished changes (published with Accepting answers off); an edit still saving counts as
  a change. Publish says "Publish" before the first publish and "Publish changes" after; with nothing new it is disabled
  with the title "Nothing new to publish". The publish toast shows the public link with Copy link and Open form; it lasts
  8 s and goes when the tab changes. Publish problems list in a popover and select their question. Placeholder choices
  (a shown choice still named "Option <n>") don't block: the popover "Check before publishing" lists them with Publish
  anyway, and the warning shows once, on the question card or in the open question's panel. Edit: the canvas (title and intro in place, cards with a drag handle and
  Move up/down, "+" with Board columns then New question, the "Not on the form" tray) and the right panel (label,
  help, required, Show as, visible choices, Add choice, rename a choice in place, remove a choice, drag a choice by its
  handle to reorder it (each changes the board column's labels or options too; every edit goes through
  `forms/choices.ts` `editChoices`, which sends the column's whole settings, since `updateColumn` removes keys left out); the column, "Use this label as the column title", Remove
  from form). Design: the accent and the band with a live preview. Settings: group, after submit, access, the link
  and Regenerate link, Delete form; "New items go to" uses the shared `Select` (`components/ui/select.tsx`). Cards and pages
  use `FORM_PAGE` and `FORM_CARD` (`forms/form-shell.tsx`). Questions render through `forms/form-fields.tsx` in the
  builder and on the public page alike: single-choice is `FormSelect` (`forms/form-select.tsx`, the shared `Select`,
  which renders a hidden native select so the answer posts as FormData; the list reads the form's accent variables off
  the trigger because it opens in a portal), and `forms/form-controls.tsx` draws checkboxes, rating stars (radios) and a
  file drop zone (it rewrites the file input's list on pick, drop and remove) in the accent. Pure logic: `forms/draft.ts` and `forms/autosave.ts`.
- End-to-end (`e2e/intake.spec.ts`, CI only): no Form tab until Add view → Form, which creates a form; then add Priority
  and a new Single choice question, publish, submit it signed out, see the item, and see a rule move it to Sales Pipeline on Done, where a
  `moved_to_board` rule sets its Status.

## Hosting

- Vercel: the project's Root Directory is `apps/web`. `vercel.json` sets the region `iad1`, the build command
  `pnpm run vercel-build` (it runs `db:migrate` first, then `next build`, so a failed migration stops the deploy) and
  the crons: `/api/cron/jobs` every minute and `/api/cron/hourly` at 7 minutes past every hour (plan notices and deletions, old file bytes).
- Neon (Postgres): the app uses the pooled `DATABASE_URL` with `max: 5` connections per instance, and on Vercel
  `attachDatabasePool` releases idle connections when the function is suspended (`createDb(url, { max, onPool })`).
  Migrations prefer `DATABASE_URL_UNPOOLED` (a direct connection) and fall back to `DATABASE_URL`.
  The database is installed through the Vercel Marketplace, so its plan changes in Vercel (Storage → the database →
  Settings → Change Configuration), not on neon.com. It needs a paid plan: the every-minute cron keeps the compute
  awake all month (about 180 CU-hours at 0.25 CU), and Neon's Free plan stops a project after 100.
- Files: Cloudflare R2 through `STORAGE_DRIVER=s3` (see Docs, files and import). Browsers talk to R2 directly, so each
  bucket needs a CORS rule for the app's origin (PUT, GET, header `content-type`) and a lifecycle rule that deletes the
  `incoming/` prefix after one day.
- Email: AWS SES over SMTP. `SMTP_URL` is `smtps://<SMTP user>:<URL-encoded SMTP password>@email-smtp.us-east-1.amazonaws.com:465`.
- App address: `resolveAppUrl()` (`apps/web/src/lib/app-url.ts`) uses `BETTER_AUTH_URL`; else, when `VERCEL_ENV` is
  `production`, `https://$VERCEL_PROJECT_PRODUCTION_URL` (the project's shortest production domain, read at deploy
  time); else `https://$VERCEL_BRANCH_URL`, so preview deployments sign in on their own address; else
  `http://localhost:3000`. Tuesday Cloud sets `BETTER_AUTH_URL`. Self-hosting anywhere but Vercel and localhost must
  set it to the public address.
- Deploy to Vercel button (the link is
  in `README.md` and `docs/self-hosting.md`): a `vercel.com/new/clone` link for the public repository with
  `root-directory=apps/web`. Its `stores` create a Neon database and a private Blob store, and its `env` asks for
  `BETTER_AUTH_SECRET`, `TUESDAY_SECRET_KEY`, `CRON_SECRET`, `SMTP_URL`, `EMAIL_FROM`, `TUESDAY_OWNER_EMAILS` and
  `TUESDAY_SIGNUP` (pre-filled `invite`). The installer sets no storage, database or address variable: the Blob
  driver and the production address above are the defaults there. It needs Vercel Pro, because `vercel.json` runs a
  cron every minute and Hobby allows one a day. `TUESDAY_PLANS` stays unset.
- Secrets per environment: `BETTER_AUTH_SECRET`, `TUESDAY_SECRET_KEY` and `CRON_SECRET`.
- Tuesday Cloud settings: `TUESDAY_PLANS=cloud` (set before the deploy that merges the plan work), `TUESDAY_CONTACT_EMAIL`,
  `TUESDAY_CONTACT_FORM`, `TUESDAY_SUPPORT_FORM` and `TUESDAY_SIGNUP_FORM`. After the first deploy with plans on, run `plan:list` and check that
  no team lacks a plan record.

## Site and sign-up
The public site is the landing page, `/contact`, the legal pages (`/privacy`, `/terms`, `/dpa`), five answer
pages and the `/vs` comparison pages.
- Route group `app/(site)`: its layout wraps the pages in `.site`. `isSitePath` (`lib/site-paths.ts`) lists `SITE_PATHS`
  (the landing page, `/contact`, the legal pages and the five answer pages), their share images and the `/vs/` prefix. `proxy.ts` makes them public (`isPublicPath`), and `/` redirects signed-in people to `/my-work` (see Routes).
- **Only on Tuesday Cloud.** `siteOn` (`lib/site-on.ts`) is true with `TUESDAY_PLANS=cloud`; `TUESDAY_SITE=on` or `off` wins.
  Without the site, `/` goes to `/my-work`, the site's paths and the sitemap are not found, `robots.txt` opens only form
  links, `security.txt` needs `TUESDAY_CONTACT_EMAIL`, and `/llms.txt` drops prices and page links. Playwright sets it on.
- Tailwind v4 has no pointer cursor on buttons: a `@layer base` rule in `globals.css` gives every enabled clickable
  element (buttons, tabs, radios, menu items, options, `summary`, selects, checkboxes) the pointer, app and site alike.
- Asking for a sign-in link (`/sign-in`, `/sign-up`) needs a passed Turnstile check when both `TURNSTILE_*` keys are set:
  `createAuth`'s `turnstileSecret` adds Better Auth's captcha plugin to `/sign-in/magic-link` alone, and the form sends the
  token in `x-captcha-response`, waiting up to five seconds for a check still running. Without the keys nothing changes.
- A link to another site opens in a new tab: spread `newTab(href)` (`lib/new-tab.ts`) on it. `new-tab.test.ts` checks the
  public pages.
- Light only: `ThemeProvider` passes `forcedTheme="light"` on site paths, whatever the person chose in the app.
- Tokens: the `.site` block in `globals.css` holds one flat colour field (`--site-field-blue`, with an `-on` text colour) and the type sizes
  `--site-display`, `--site-title` and `--site-lede`. The field is the Tailwind colour `site-blue` and its `-on` pair. `tokens.test.ts` checks the text/fill pairs. DESIGN.md says where
  they may go.
- `components/site/content.ts` is the single source of copy, prices (`PRICING`, `COMPARISON`), FAQ, `META` and the
  sign-up strings (`SIGN_UP`). The page, the JSON-LD, the metadata and the llms.txt intro all read it, and
  `content.test.ts` rejects banned words and em dashes in it. Launch pricing (2026-12-16): Team $39 a month
  billed yearly ($47 monthly) for up to 15 members, Growth $79 ($95) for up to 50, Business $149 ($179) with no limit, no
  per-member charge and no Free plan; member and mailbox limits are enforced when adding one more (see Plan limits); fair use
  per plan is copy only, nothing measures it; `COMPARISON.claim` holds the "from 8 members" claim and the prices behind it; every feature on every plan (free
  guest roles are "coming soon"); a 14-day trial with no card; Founding 100 at $23.40 a month yearly for their first 24 months; a 2-year prepay
  at $499. Billing is by invoice, by hand (see Plans and the lock); Stripe is a later spec.
- Sign-up: `SIGN_UP` holds the site's one offer, "Start your free trial". `TrialLink` (`components/site/trial-link.tsx`) is
  the button everywhere: nav, hero, plan cards, guides, `/vs` pages and the final call. It opens `/sign-up`
  (`app/sign-up/page.tsx`), which is sign-in's form under its own words, outside the proxy like `/sign-in`, on
  self-hosted servers too. **It only works with `TUESDAY_SIGNUP=open`**: with `invite` a new email is refused.
- The waiting list is off the site (owner, 2026-12-17). Its board, form and emails live in the owner's Tuesday and go on
  working; `packages/core/src/waitlist/setup.ts` and `waitlist:setup` still maintain them. `TUESDAY_WAITLIST_FORM` is no
  longer read.
- Hidden form questions: `FormQuestion.hidden` and `hiddenValue` mark a Text question the form's page doesn't show;
  `PublicForm.hidden` carries them, and the public page fills each from a URL param (`searchParams`).
- Analytics: with `TUESDAY_ANALYTICS=vercel` the site loads cookie-free Vercel Web Analytics and sends `trial_start`
  with the button's place (`source`).
- Landing sections, in order: hero, Agents (with a "Works with" line of client names), the agent inside Tuesday
  (Coming soon; shares Agents' purple with a short gap so the two read as one), Sales (`sales.tsx`: three steps,
  each a short text beside a whole captured screen, swapping sides from 768px; copy in `SECTIONS.sales`), What's in
  the box (grouped features, Plan, Stay on top, Automate, Sales email, Collect, Docs and files and Connect:
  `box-features.tsx` with its logic and `shot-focus.json`; one
  group at a time, picked from underlined group tabs or previous and next arrows, sliding in a full width (transform
  only); inside a group a vertical tab list and a 5:4 stage with a real screenshot, crossfading, from `lg`, an
  accordion below; "Calendar and Timeline" is a coded calendar demo, "Any Date or Timeline column as a month, and
  Timeline columns as a Gantt chart.", with no badge now that both are built), 20 column types
  (`column-types.tsx`: a tile per core column type with a sample cell; `content.test.ts` checks the list against
  core's `COLUMN_TYPES`), the case study, What's next, Pricing, Move from monday (three steps and a join button), Self-host or cloud
  (with a Your data block), the founder's note (with a small coded animation of an old cluttered board tidying into
  Tuesday), FAQ and the final call. Pricing is the Team, Growth and Business cards under a yearly or monthly switch (the Team card shows the
  Founding price), Self-host in a wide card below, an Enterprise line linking to `/contact`, the fair-use limits, and a full-width
  comparison card of what a team of 10 pays. Sections open with `SectionHead` (coloured bar
  and label). The demos are coded from the app's tokens (`components/site/demos/`) and play once in view: the hero
  board, the agent, the in-app agent, the founder's animation, and in What's in the box the automation, form, kanban
  and calendar demos. Screenshots: `apps/web/public/site`.
- The nav shows its section anchors from 1024px; below that they fold into the Menu, with Sign in and Join kept in
  the bar from 768px.
- The footer has the mark, a line and "Made by" on the left, three titled groups of links (Product, Compare, More: GitHub,
  Docs for agents, Pagetrail, Contact, Sign in) and a last row with the company, the licence and the legal pages.
- `/vs/monday`, `/vs/asana`, `/vs/clickup`, `/vs/trello` and `/vs/notion` (`app/(site)/vs/[slug]`) come from
  `components/site/compare.ts`, each fact with a source link and its date; they share the site layout and the
  waiting-list join. "Prices checked <date>" (`COMPARE_AS_OF`, read again on 16 December 2026) sits under the table.
- The answer pages (`/pricing`, `/self-hosted`, `/mcp-server`, `/sales-email`, `/open-source-monday-alternative`) are data
  in `components/site/guides.ts`, drawn by `guide-page.tsx`: a two-sentence answer, sections, an FAQ and related links,
  with breadcrumb and FAQ structured data and their own share image. `/mcp-server` is the page because `/mcp` is the
  endpoint; `robots.txt` allows the page and disallows the endpoint. `pages.ts` (`PAGES`) lists every public page with
  the day its words last changed; change a page's words, change its date there.
- The case study (a section on the landing page, `case-study-section.tsx`, and its own page under `/customers`) takes all its words and
  facts from `components/site/case-study.ts`, checked in the live team on 17 December 2026. `ALLOWED_NAMES` lists the only
  board and form names it may use; `case-study.test.ts` enforces them, the banned words (results, other tools, private
  boards) and the sample labels. `scripts/public-copy.mjs` allows that company's name only in these files and as the path in
  `site-paths.ts` and `pages.ts`.
- `/about` takes its words from `components/site/about.ts`: facts about the maker are the ones on almog.io, and
  each promise links to the page that makes it. The company's details stay in the footer. It is in the footer, the sitemap and
  `llms.txt`.
- Demo screenshots (`apps/web/public/site`, WebP and PNG, each under 400 KB):
  - `pnpm --filter @tuesday/web demo:seed` (`scripts/seed-demo.ts`) builds a fictional team ("Lumen Studio") with
    Launch and Content calendar boards, rules and a public form, and a Sales pipeline board (`buildSales`: a mailbox
    inserted directly and working with two boards, labelled replies with and without items, three rules with runs and
    Maya's Inbox entries), in a database whose name contains `demo`
    (`DEMO_DATABASE_URL`, default `tuesday_demo`; it is created if missing). It wipes and rebuilds the demo team each
    run and refuses any other database.
  - `pnpm --filter @tuesday/web demo:capture` (`scripts/capture-screens.mjs`) starts the built app on port 3200
    against that database, signs in through the e2e magic-link route and writes the images. `--build` forces a
    rebuild.
- SEO and answer engines: `app/robots.ts` and `app/sitemap.ts` (origin `META.origin`, `https://tuesdaywork.com`;
  every sitemap entry carries its page's own date from `PAGES`), metadata with canonical, Open Graph and Twitter on the
  page, and JSON-LD from `json-ld.ts` (WebSite, Organization with a logo and contact, SoftwareApplication with one
  AggregateOffer over Team, Growth and Business, FAQPage from the FAQ; on `/vs` pages `compareJsonLd`: a WebPage and a BreadcrumbList, Tuesday → the page).
- The mark: `components/site/mark-shape.ts` holds its geometry
  and colours (ink `#14213a`, white) with no imports, and `markSvg()`. The logo's `Mark`, `app/icon.svg` (the favicon;
  `seo.test.ts` checks it equals `markSvg()`), the PNG icons and the cards all draw from it, so a new mark replaces it
  there and in `icon.svg`. On the ink cards the mark flips (white square, ink T), as the logo does in dark mode.
- Icons and manifest: `app/apple-icon.tsx` (180px, the mark on white with padding), `app/icons/[size]/route.tsx`
  (`/icons/192` and `/icons/512`, `ImageResponse` through `components/site/mark-image.tsx`; other sizes 404) and
  `app/manifest.ts` (`/manifest.webmanifest`: Tuesday, start `/my-work`, standalone, theme ink, background white, the
  two PNGs and the SVG).
- Share cards, 1200×630 PNG through `ImageResponse`, on the ink field with the mark and "Tuesday" top-left. The
  heading font, Hanken Grotesk 400 and 600, is fetched from Google Fonts per card (`cardFonts` in `og-image.tsx`); when
  that fails the card uses the default font.
  - The site: `app/(site)/opengraph-image.tsx` and `twitter-image.tsx` call `ogImage({ title: HERO.title })` (the
    title over the hero board crop). Alt "Tuesday: " + the headline.
  - Each `/vs` page: `app/(site)/vs/[slug]/opengraph-image.tsx` and `twitter-image.tsx`, "Tuesday vs <rival>" with the
    rival's summary under it, over the board. `generateImageMetadata` gives one image per known slug (id `card`, alt
    the page title), so the URL is `/vs/<slug>/opengraph-image/card`; an unknown slug is a 404.
  - Form links: `app/f/[token]/opengraph-image.tsx` and `twitter-image.tsx` (`forms/form-card.tsx`): the title large,
    a subtitle and a 12px bar in the form's accent along the bottom, no screenshot. `formCardText`
    (`forms/share-card.ts`) reads `loadPublicForm(token, null)`: only an enabled form with `access: "public"` shows its
    title ("A form made with Tuesday"); team-only, closed and unknown forms get "A Tuesday form" ("Made with Tuesday").
    No question text, answers or team name ever appear. The accents are the light solid label fills as hex
    (`FORM_CARD_ACCENTS`, checked against `globals.css` with `toHex` in `lib/oklch.ts`). Rendered per request.
  - `/f/<token>`'s `generateMetadata` (`formMetadata`): "<title> · Tuesday" with Open Graph, Twitter and the intro's
    first 160 characters as plain text for a public form, "Form · Tuesday" otherwise, and always
    `robots: { index: false, follow: false }`.
  - `robots.txt` doesn't disallow `/f/`: Twitterbot and LinkedInBot skip pages it blocks, so form links would share
    with no card. Form pages stay out of search through their noindex meta, and the sitemap doesn't list them.
  - `app/images.test.ts` renders each icon and card once (Google Fonts stubbed offline, the form read stubbed).
- `/llms.txt` opens with a "What Tuesday is" paragraph before "Connect" (`createLlmsTxtHandler({ describe, about })`).
  The web app builds it in `components/site/llms-about.ts` from `PRICING`.
- Legal: `/privacy`, `/terms` and `/dpa` use the `legal.tsx` shell and are drafts until the owner's review (spec
  `2026-12-17-tuesday-legal-pages-design.md`). The contact address is `TUESDAY_CONTACT_EMAIL`, read at request time.
