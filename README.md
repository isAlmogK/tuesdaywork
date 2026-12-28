<div align="center">

<img src="apps/web/src/app/icon.svg" alt="" width="72">

# Tuesday

### Work management and a sales CRM in one, with the AI you already use.

**An open-source alternative to monday.com. Claude, Cursor or Codex work on the same boards as your team.**

[![CI](https://github.com/isAlmogK/tuesdaywork/actions/workflows/ci.yml/badge.svg)](https://github.com/isAlmogK/tuesdaywork/actions/workflows/ci.yml)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![Self-host: free](https://img.shields.io/badge/self--host-free-brightgreen.svg)](docs/self-hosting.md)
[![Node](https://img.shields.io/badge/node-%E2%89%A522-brightgreen.svg)](https://nodejs.org)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000.svg?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![Postgres](https://img.shields.io/badge/Postgres-17-4169e1.svg?logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![MCP](https://img.shields.io/badge/MCP-OAuth%202.1-6b4fbb.svg)](#connect-your-ai)
[![Made by Almog Koren](https://img.shields.io/badge/made%20by-almog.io-14213a.svg)](https://almog.io)

[Website](https://tuesdaywork.com) · [Why](#why-i-built-this) · [Features](#features) · [Connect your AI](#connect-your-ai) · [Install](#install) · [Development](#local-development) · [How it's built](#how-its-built) · [Roadmap](#roadmap) · [Docs](#docs) · [About me](#about-me) · [License](#license)

</div>

---

<p align="center">
  <img src="apps/web/public/site/board.png" alt="A Tuesday board called Launch: items with their owner, status, due date, priority, budget and tags" width="98%">
</p>

Tuesday is a board your whole team can read at a glance, and one your AI can work on too. Anything a person can do in the
app, an AI can do through MCP, the REST API or the CLI, with that person's permissions. Every change is in the activity
log, with undo.

**Two ways to use it:**

| | Tuesday Cloud | Your own server |
|---|---|---|
| **Price** | One price for the whole team: [see the plans](https://tuesdaywork.com/pricing) | Free |
| **Features** | Every feature, on every plan | Every feature |
| **Members** | Up to your plan's limit | No limit |
| **To start** | [A 14-day trial, no card](https://tuesdaywork.com) | [The self-hosting guide](docs/self-hosting.md) |

## Why I built this

I've run teams on monday.com, Asana and ClickUp. A board of coloured statuses is still the clearest way I know to see what
a team is doing. But the bill grew with every person, and the AI cost extra on top.

I wanted the board without the rest: fast, calm, and open to the AI I already use. So Tuesday has one price per team, and
Claude, Cursor or Codex work on the same boards you do. You can also run the whole thing yourself, for nothing.

## Features

<p align="center">
  <img src="apps/web/public/site/kanban.png" alt="The same kind of board as a kanban, with cards grouped by stage" width="49%">
  <img src="apps/web/public/site/my-work.png" alt="My Work: everything assigned to one person, grouped into Focus, Today, This week and Next week" width="49%">
</p>

**Plan the work**
- **Boards:** workspaces, boards, groups, items and one level of subitems, with table, kanban, calendar and timeline (Gantt) views.
- **Columns:** 25 types, including status, people, date, timeline, numbers, tags, files, doc, location, formula, rollup and goal.
- **My Work:** one screen with Focus, what's due, Plan my day, a standup report and your Google Calendar events.
- **Docs and files:** markdown docs and uploads in folders, with links to items. PDFs, CSV files, Markdown and images open in Tuesday, and Markdown files can be edited in place.

**Work together**
- **Comments** with @mentions, and an **Inbox** with email notifications.
- **Activity log** with undo. It records where each change came from: the app, MCP, the API or an automation.
- **Forms:** public intake forms that create items on a board.
- **Teams:** invites, and admin and member roles. Sign in with an email link, or with Google if you set it up.

**Let it run**
- **Automations:** rules built as a sentence ("When Status changes to Done, move the item to Done"), with recipes,
  schedules, date triggers, webhooks, emails and run history.
- **Sales email:** connect a Google Workspace mailbox and email people from an item. AI labels each reply with your own
  Anthropic key, rules turn the interested ones into leads, and a daily summary says what came in.

**Bring your work**
- **Import** from CSV and Excel, or have an AI app copy your boards from monday.com.

<p align="center">
  <img src="apps/web/public/site/replies.png" alt="Replies to sales emails, each labelled Hot, Question, Referral or Not now, with the reason" width="49%">
  <img src="apps/web/public/site/connect.png" alt="Connecting Claude to Tuesday from Settings, in four steps" width="49%">
</p>

## Connect your AI

Settings → Connected apps has step-by-step guides for Claude, Claude Code, Cursor, VS Code and Codex. For Claude Code, it
is one command:

```bash
claude mcp add --transport http --scope user tuesday https://tuesdaywork.com/mcp
```

On your own server, use your own address followed by `/mcp`. Then ask for things like:

- "What's stuck on the Launch board, and who owns it?"
- "Add these meeting notes as items, and assign them."
- "When an item is done, move it to the Done group. Set that up as a rule."

There is also a REST API and the `tuesday` CLI, with personal tokens.

## Install

You need Node.js 22 or later, pnpm 10, Postgres and an SMTP account (people sign in with a link sent by email). For
Postgres, run your own or use a hosted one: we recommend [Neon](https://neon.com), which Tuesday Cloud runs on. The guide
has [the steps for Neon](docs/self-hosting.md#use-neon-for-the-database).

Tuesday also runs on Vercel. The button copies this repository to your GitHub account and creates the project, a Neon
database and a file store. It needs Vercel Pro and a paid Neon plan, about $40 a month together in December 2026. The
guide says [what it costs and what to fill in](docs/self-hosting.md#deploy-on-vercel).

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FisAlmogK%2Ftuesdaywork&root-directory=apps%2Fweb&project-name=tuesday&repository-name=tuesday&env=BETTER_AUTH_SECRET%2CTUESDAY_SECRET_KEY%2CCRON_SECRET%2CSMTP_URL%2CEMAIL_FROM%2CTUESDAY_OWNER_EMAILS%2CTUESDAY_SIGNUP&envDefaults=%7B%22TUESDAY_SIGNUP%22%3A%22invite%22%7D&envDescription=Three%20secrets%2C%20your%20SMTP%20account%2C%20your%20email%20and%20who%20may%20sign%20up.%20The%20guide%20explains%20each%20one.&envLink=https%3A%2F%2Fgithub.com%2FisAlmogK%2Ftuesdaywork%2Fblob%2Fmain%2Fdocs%2Fself-hosting.md%23deploy-on-vercel&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

**[docs/self-hosting.md](docs/self-hosting.md) is the full guide**, from an empty database to your first team. In short:

**1. Get the code** and copy the settings file. It explains every setting.

```bash
git clone https://github.com/isAlmogK/tuesdaywork.git tuesday
```

```bash
cd tuesday && cp .env.example .env
```

**2. Fill in `.env`**, then install and create the tables.

```bash
pnpm install --frozen-lockfile
```

```bash
DATABASE_URL=<your database> pnpm --filter @tuesday/core db:migrate
```

**3. Build it and start it.**

```bash
pnpm --filter @tuesday/web build
```

```bash
pnpm --filter @tuesday/web start
```

There is no Docker image for the app yet: it's [on the roadmap](#roadmap).

## Local development

Run Postgres on `localhost:5432` with two databases, `tuesday` and `tuesday_test`. Copy `.env.example` to `.env` and fill
it in. Then:

```bash
pnpm install
```

```bash
DATABASE_URL=postgres://localhost:5432/tuesday pnpm --filter @tuesday/core db:migrate
```

```bash
pnpm --filter @tuesday/web dev
```

In development, sign-in links print in the server console. `pnpm test` runs the unit tests, and CI runs them along with
the Playwright end-to-end tests.

The marketing site shows only on Tuesday Cloud. Set `TUESDAY_SITE=on` to work on it.

## How it's built

TypeScript on Node.js, in a pnpm monorepo:

| Folder | What it is |
|---|---|
| `apps/web` | The app: Next.js (App Router), shadcn/ui and Tailwind |
| `packages/core` | Postgres with Drizzle ORM, Better Auth, and the actions every surface calls |
| `packages/mcp` | The MCP server |
| `packages/rest` | The REST API |
| `packages/cli` | The `tuesday` command |

Every operation is one action in `packages/core`, so the app, MCP, REST, the CLI and automations all follow the same rules.
Row-level security in Postgres keeps each team's data apart.

Tuesday Cloud runs on [Vercel](https://vercel.com) and [Neon](https://neon.com) Postgres, with files in Cloudflare R2.

## Roadmap

**Next:** a Docker image for the app, two-way Google Calendar sync, import straight from
monday.com with an API token, and paying for Tuesday Cloud by card.

**Later:** time tracking, dependencies between items on the timeline, a workload view, dashboards, live updates across
people, private workspaces, finer permissions and single sign-on.

## Docs

- [docs/self-hosting.md](docs/self-hosting.md): run Tuesday on your own server, or on Vercel.
- [docs/architecture.md](docs/architecture.md): how it fits together.
- [DESIGN.md](DESIGN.md): how it looks, and why.
- [CONTRIBUTING.md](CONTRIBUTING.md): report a bug or suggest a change.
- [SECURITY.md](SECURITY.md): report a security problem in private.

## About me

I'm Almog Koren. I've built software for 15 years, as an engineer and a founder. I also do search and rescue with a dog
called Echo. More about me and my other projects is at [almog.io](https://almog.io).

## License

[AGPL-3.0](LICENSE). If you change Tuesday and let people use it over a network, you share your changes under the same
license. The Tuesday name and logo are not part of it.

Copyright © 2026 Almog Ventures OÜ.

---

<div align="center">

Built by **Almog Koren** · [almog.io](https://almog.io) · [@isAlmogK](https://github.com/isAlmogK) · [tuesdaywork.com](https://tuesdaywork.com). If Tuesday helps your team, a ⭐ helps others find it.

</div>
