# Run Tuesday on your own server

Free, with every feature, no member limit, no trial and nothing that locks.

No server? [Deploy on Vercel](#deploy-on-vercel) sets Tuesday up from a button.

Last run from a clean copy on 17 December 2026 (Node.js 22, pnpm 10, Postgres 19).

## What you need

- **A server** with Node.js 22 or later and pnpm 10.
- **Postgres.** CI runs on 17. Run your own, or use a hosted one. We recommend [Neon](https://neon.com): Tuesday Cloud
  runs on it, and [the steps are below](#use-neon-for-the-database).
- **An SMTP account.** People sign in with a link sent by email, so a production server without SMTP lets nobody in.
- **A web address with HTTPS,** through a reverse proxy such as Caddy or nginx.

## Use Neon for the database

[Neon](https://neon.com) is hosted Postgres: no database to install or upgrade, and you can restore it to an
earlier moment. It is the database Tuesday Cloud runs on, so Tuesday is used on it every day.

1. Create a project at [neon.com](https://neon.com), in the region nearest your server.
2. **Skip step 1 below.** Neon makes the database, and its role may create roles, which is all Tuesday asks for.
3. Open **Connect** in the Neon console and copy two addresses: the pooled one (its host has `-pooler` in it) and the
   direct one.
4. In `.env`, set `DATABASE_URL` to the pooled address.
5. In step 3, run the migration with the direct address:

```bash
DATABASE_URL=<the direct address> pnpm --filter @tuesday/core db:migrate
```

**Choose a paid plan.** Tuesday looks for due automations and emails every few seconds, so the database never goes to
sleep. Neon's Free plan includes enough compute for about 17 days of that a month, and then stops the database until
the next month. The pay-as-you-go plan has no monthly minimum: the smallest size, running all month, was about $20 in
December 2026.

## 1. Create the database

On Neon, skip this step.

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

## Deploy on Vercel

Tuesday also runs on [Vercel](https://vercel.com), with no server to look after. A server of your own costs less. Choose
this if you already use Vercel.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FisAlmogK%2Ftuesdaywork&root-directory=apps%2Fweb&project-name=tuesday&repository-name=tuesday&env=BETTER_AUTH_SECRET%2CTUESDAY_SECRET_KEY%2CCRON_SECRET%2CSMTP_URL%2CEMAIL_FROM%2CTUESDAY_OWNER_EMAILS%2CTUESDAY_SIGNUP&envDefaults=%7B%22TUESDAY_SIGNUP%22%3A%22invite%22%7D&envDescription=Three%20secrets%2C%20your%20SMTP%20account%2C%20your%20email%20and%20who%20may%20sign%20up.%20The%20guide%20explains%20each%20one.&envLink=https%3A%2F%2Fgithub.com%2FisAlmogK%2Ftuesdaywork%2Fblob%2Fmain%2Fdocs%2Fself-hosting.md%23deploy-on-vercel&stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%2C%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

The button copies this repository to your GitHub account and makes a Vercel project from it. It also creates a
[Neon](https://neon.com) database and a private Vercel Blob store for uploaded files, and connects both to the project.
The first build creates the tables.

### What it costs

Prices read in December 2026.

| What | Cost |
| --- | --- |
| Vercel Pro | $20 a month, which includes $20 of usage. The Hobby plan can't run Tuesday: it allows a scheduled job once a day, Tuesday's runs every minute, and Vercel refuses the deploy |
| Neon | A paid plan. The smallest size, running all month, was about $20. The every-minute job keeps the database awake, and the Free plan stops it part-way through the month |
| Vercel Blob | By use, out of the usage Pro includes: about 2 cents a month for each gigabyte stored, and less for uploads and downloads |
| Email | Whatever your SMTP account costs |

### Before you click

Have an SMTP account ready: people sign in with a link sent by email. Then make three secrets. This prints them:

```bash
for name in BETTER_AUTH_SECRET TUESDAY_SECRET_KEY CRON_SECRET; do echo "$name=$(openssl rand -base64 32)"; done
```

### What to fill in

| Field | What to put |
| --- | --- |
| `BETTER_AUTH_SECRET` | The first secret |
| `TUESDAY_SECRET_KEY` | The second. It encrypts saved AI keys and mailbox passwords, so keep a copy somewhere safe: without it they can't be read |
| `CRON_SECRET` | The third. Vercel sends it with each scheduled call, so nobody else can run your jobs |
| `SMTP_URL` | Your SMTP account, such as `smtp://user:password@smtp.example.com:587`. URL-encode the password |
| `EMAIL_FROM` | The sender people see, such as `Tuesday <no-reply@example.com>`. Your SMTP account must be allowed to send from it |
| `TUESDAY_OWNER_EMAILS` | Your email. Add more with commas |
| `TUESDAY_SIGNUP` | Leave `invite`: only the owner emails and people invited to a team can create an account. `open` lets anyone who finds the address create a team |

When Vercel asks about the database and the file store:

- **Region:** choose Washington, D.C. (`iad1`) for both. The app runs there, and a database far from it makes every page slower.
- **Neon plan:** choose a paid plan, not Free.

### After the deploy

1. In the Vercel project, open the production address under **Domains**, not the address of one deployment. Sign-in
   links go to the production address.
2. Sign in with the email you put in `TUESDAY_OWNER_EMAILS` and name your team.

Uploads, automations and email work from the first sign-in. There is no bucket, CORS rule or cron job to set up.

### Your own domain

Add it under **Domains** in the Vercel project, then redeploy. Tuesday reads the project's address when it is deployed,
so links in emails use the new domain after that. With more than one domain Vercel gives Tuesday the shortest. To choose
another, set `BETTER_AUTH_URL` to it and redeploy.

### Update

Back up first: Neon can restore the database to an earlier moment.

The copy the button makes is a repository of its own, not a fork, so GitHub has no "Sync fork" button for it. In a clone
of your copy:

```bash
git remote add upstream https://github.com/isAlmogK/tuesdaywork.git
```

```bash
git fetch upstream
```

```bash
git reset --hard upstream/main
```

```bash
git push --force
```

This makes your copy the same as Tuesday's code, so use it only if you haven't changed the code. If you have, merge
`upstream/main` instead. Vercel builds the push, and the build runs the migrations before the new version goes live.

### What is different on Vercel

- Automations, emails and clean-up run from a scheduled call once a minute, not every five seconds, so a timed
  automation can start up to a minute late.
- Files are in Vercel Blob, not on disk. Back up the database and the Blob store.
- `TUESDAY_FILES_DIR` and `TUESDAY_WORKER` do nothing there.

## Files

Uploads go to `data/files` in the repository folder. To keep them elsewhere, set `TUESDAY_FILES_DIR`. To keep them in an
S3-compatible bucket, set `STORAGE_DRIVER=s3` and the `S3_*` settings. On Vercel they go to the project's Vercel Blob store.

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
