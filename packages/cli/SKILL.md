---
name: tuesday
description: Work in Tuesday (AI-first work management) from Claude Code through the `tuesday` CLI or its MCP server - find boards, read and update items, comment, and undo. Use when the user mentions Tuesday boards, items, tasks or their status.
---

# Using Tuesday

Tuesday is a work-management app. Workspaces contain boards; boards have groups (sections), columns and items,
and items can have subitems. Everything the UI can do is an **action** such as `items.update`, and you can run
every action from the CLI, MCP or REST.

## Setup

1. Ask the user for a personal token (`tue_...`). They create one in Tuesday's Settings → Connected apps; agents can't
   create, list, revoke or remove tokens. The token is shown once.
2. Log in: `tuesday login --url https://your-tuesday.example.com --token tue_...`
   This writes `~/.config/tuesday/config.json` (mode 0600). For CI or one-off runs, set `TUESDAY_URL` and
   `TUESDAY_TOKEN` instead.
3. For MCP in Claude Code, pick one:
   - `claude mcp add tuesday -- tuesday mcp` (stdio, uses the saved login)
   - `claude mcp add --transport http tuesday https://your-tuesday.example.com/mcp` (OAuth in the browser)

## CLI

- `tuesday actions` lists every action with its kind (read, write, destructive) and description.
- `tuesday <action> --json '{...}'` runs an action and prints its JSON output. Flags also work:
  `--itemId 6f1c...` or `--limit 5`. A flag value is parsed as JSON when it can be, so quote strings that look like
  numbers through `--json`.
- Exit code 0 means success. On failure the CLI prints `code: message` (for example
  `not_found: Item not found`) and exits 1.

## How the data fits together

- Find ids first: `tuesday workspaces.list`, then `tuesday boards.list --workspaceId <id>`, then
  `tuesday boards.get --boardId <id>` for the groups and columns, and `tuesday items.list --boardId <id>`.
- `items.update` takes `values` keyed by **column id**, not title:
  `tuesday items.update --itemId <id> --json '{"values": {"<status column id>": "<label id>"}}'`.
- Status, priority and dropdown values are **label ids** from that column's `settings.labels` or `settings.options`.
- People values are **user ids** from `tuesday members.list`. A `null` value clears a cell.
- A Goal cell holds how a goal is measured, for example
  `{"measure": {"kind": "count", "boardId": "<id>", "where": {"columnId": "<status column id>", "values": ["<label id>"]}}, "target": 20}`
  or `{"measure": {"kind": "manual", "current": 12}, "target": 50, "unit": "k"}` (send a new `current` to update it).
  `columns.create` describes every kind; `tuesday goals.progress --boardId <id>` reads each goal's number and status.
- `items.search --query "spec"` finds items by name across boards.

## Forms

- A form belongs to a board, and each answer creates an item there. Each question is one of the board's columns.
- Changes are saved as a **draft**. The public link and automations use the published form only, so a new or changed
  form does nothing until it is published.
- Publish in the same call with `"publish": true` on `forms.create` or `forms.update`, or call `forms.publish` after.
  A form that can't be published returns `invalid` with the problems, and nothing is saved.
- `forms.addQuestion --json '{"formId": "<id>", "type": "single_choice"}'` adds a question and creates its column.
  The new column is named after the question, and relabelling the question renames it (`syncTitle` is on). If another
  column already has that label, the new column gets a unique title ("Email 2") and `syncTitle` stays off. Pass
  `columnId` instead to ask for a column the board already has; that column keeps its own name. Publish afterwards.
- The first publish starts accepting answers. `forms.update` with `"enabled": false` stops them.

## Automations

- A rule belongs to a board: one trigger, up to 10 conditions (all must match) and 1 to 10 actions, run in order.
  `tuesday actions` shows `automations.create`'s description, which lists every trigger, condition and action.
- Read the board first: `tuesday boards.get --boardId <id>` for column, group and label ids, `tuesday members.list`
  for user ids, and `tuesday automations.list --boardId <id>` for the rules it already has, the team's other boards
  (for actions on another board), its forms and whether email is set up.
- Rules use ids, not names: a Status value is a label id, a person is a user id.
- Read the rule back to the user as one sentence (when …, if …, then …) and create it only after they agree:
  `tuesday automations.create --json '{"boardId": "<id>", "name": "Stuck alert", "trigger": {"type": "column_changed", "columnId": "<status column id>", "to": "<stuck label id>"}, "actions": [{"type": "notify", "person": "<people column id>", "message": "{item} is stuck"}]}'`
- `automations.update` changes a rule, `automations.setEnabled` switches it on or off, and `automations.runs` shows
  why a run failed. `automations.delete` can't be undone, so ask first.
- Over MCP, the `create_automation` prompt does this: the user describes the rule in words.

## Safety

- Destructive actions (anything `*.delete`) and bulk changes over 20 items need the user's OK.
  Ask before running them. Over MCP, a client without confirmation dialogs gets a dry run first, then must call
  again with `"confirm": true` once the user agrees.
- Most changes can be undone: `tuesday activity.list --targetId <item or board id>` shows changes; pass an entry's
  id to `tuesday activity.undo --activityId <id>`.
- Errors explain the fix. For example `invalid` lists the bad fields, and `not_found` means the id is wrong or
  belongs to another account.

## MCP extras

- Resources: `tuesday://workspace/{id}`, `tuesday://board/{id}` (with items) and `tuesday://item/{id}` (with comments).
- Prompts: `triage_board` (board, optional group, status, owner), `standup` (last 24 hours of activity), `plan_my_day`,
  `shutdown`, `copy_from_monday`, `copy_board` and `create_automation` (board, optional rule in words).
