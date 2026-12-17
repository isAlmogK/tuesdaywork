# Run Tuesday on your own server

Free, with every feature, no member limit, no trial and nothing that locks.

Last run from a clean copy on 17 December 2026 (Node.js 22, pnpm 10, Postgres 19).

## What you need

- **A server** with Node.js 22 or later and pnpm 10.
- **Postgres.** CI runs on 17.
- **An SMTP account.** People sign in with a link sent by email, so a production server without SMTP lets nobody in.
- **A web address with HTTPS,** through a reverse proxy such as Caddy or nginx.

## 1. Create the database

Tuesday's database user owns the database and may create roles. The first migration makes a second role, `tuesday_app`,
which row-level security uses to keep teams apart. The user does not need to be a superuser.

```sql
CREATE ROLE tuesday LOGIN CREATEROLE PASSWORD 'choose-a-password';
CREATE DATABASE tuesday OWNER tuesday;
```

## 2. Get the code and fill in the settings

```bash
git clone https://github.com/isAlmogK/tuesdaywork.git tuesday
```

```bash
cp .env.example .env
```

Set these in `.env`. The file explains every other setting.

| Setting | What to put |
| --- | --- |
| `DATABASE_URL` | `postgres://tuesday:<password>@localhost:5432/tuesday` |
| `BETTER_AUTH_SECRET` | The output of `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | Your public address, such as `https://work.example.com`. Links in emails use it |
| `TUESDAY_SECRET_KEY` | Another `openssl rand -base64 32`. It encrypts saved keys and passwords. Without it, AI features and email on items are off |
| `SMTP_URL` and `EMAIL_FROM` | Your SMTP account and the sender people see |

Keep `.env` private, and keep a copy of `TUESDAY_SECRET_KEY` with your backups: without it, saved AI keys and mailbox
passwords can't be read.

## 3. Install, migrate, build, start

```bash
pnpm install --frozen-lockfile
```

```bash
DATABASE_URL=postgres://tuesday:<password>@localhost:5432/tuesday pnpm --filter @tuesday/core db:migrate
```

```bash
pnpm --filter @tuesday/web build
```

```bash
pnpm --filter @tuesday/web start --port 3000 --hostname 127.0.0.1
```

The log says `automation worker started`. Automations, email and clean-up run inside this process, so there is no
second service and no cron job to set up. Keep it running with systemd or any process manager.

Point your reverse proxy at port 3000. Have it **set** `X-Forwarded-For` to the visitor's address and not pass on a value
the visitor sent: limits on sign-in and forms count by that address.

## 4. Sign in, then close the door

Open your address, sign in with your email and name your team.

By default anyone who can reach the server can create an account and a team of their own. To let in only people you
invite, set this in `.env` and restart:

```bash
TUESDAY_SIGNUP=invite
```

## Files

Uploads go to `data/files` in the repository folder. To keep them elsewhere, set `TUESDAY_FILES_DIR`. To keep them in an
S3-compatible bucket, set `STORAGE_DRIVER=s3` and the `S3_*` settings.

## Back up

Back up two things: the database (`pg_dump`) and the files folder or bucket.

## Update

Back up first. Then get the new code, run step 3 again, and restart.

## Good to know

- `TUESDAY_PLANS` stays unset. It turns on Tuesday Cloud's trials and locks.
- A self-hosted server opens the app at `/`. The marketing site, prices and legal pages belong to Tuesday Cloud, and you
  write your own privacy notice for the people who use your server.
- Run one server process: that is the setup this guide was tested with.
- There is no Docker image for the app yet. `docker-compose.yml` starts Postgres alone, on port 5433, for development.
