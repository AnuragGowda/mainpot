# Mainpot — Hosted setup

Provided as is, without support.

The default contributor workflow is fully local and Docker-backed:

```sh
npm install
npm run dev
```

See `README.md` for the local service URLs, authentication behavior, and database
commands. Follow this guide only when connecting Mainpot to a hosted Supabase
project or deploying the application outside the local development stack.

## 1. Prerequisites

- **Node.js 22+** and **npm**. The included `.mise.toml` pins the runner to
  the current Node 22 release.
- A free [Supabase](https://supabase.com) account.

## Production release gate

Pushes to `main` run CI but do not automatically deploy to Vercel. Feature
branches still receive preview deployments. From a clean `main` checkout:

```sh
npm run release:production -- --check
npm run release:production
```

The release command requires local HEAD to match `origin/main` and the latest
push CI run for that exact commit to pass every required job, including mobile,
multiplayer, database, and authentication checks. It uploads only committed
source. Authenticate `gh` and the Vercel CLI and link `.vercel/project.json`
first. After deployment, check the affected live journey in the browser;
deployment readiness alone is not proof that a user's existing app recovered.

Direct production deployment or promotion commands bypass this gate and are
reserved for a documented outage response. Do not use them for routine releases.

## 2. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and sign in.
2. Click **New project**, pick an organization and a name, choose a region,
   and set a database password.
3. Once the project is created, open **Project Settings → API** (or the
   **Connect** panel) and note the **Project URL** and the **anon public**
   key — you'll need both in step 4.

## 3. Deploy database migrations

The committed files in [`supabase/migrations`](supabase/migrations) are the
only database source of truth. Do not apply database changes in the Dashboard
SQL Editor: that bypasses migration history and can make later deployments
fail.

1. Authenticate the pinned CLI and link this checkout to the new project:

   ```sh
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```

   Find the project reference in **Project Settings → General**.

2. Review the local and hosted migration history, then deploy the committed
   migrations in order:

   ```sh
   npx supabase migration list
   npx supabase db push
   ```

3. Run `npx supabase migration list` again and confirm every local migration
   is recorded remotely before continuing.

Production releases go in this order:

1. Apply the migrations: `npx supabase db push`. The running app keeps working
   on the new database.
2. Deploy with `npm run release:production`. It stops if production is missing
   a migration in the commit. It reads the production URL and anon key from
   Vercel and asks that database, so it needs no Supabase login.
3. If the release changes email templates, change them at the same time as the
   deploy (see step 5 below).

To roll back, redeploy the previous app and leave the database alone.

`db push` refuses a new migration dated before one already applied. Date a
hotfix after the latest file in `supabase/migrations/`, even when that date is
in the future.

For any future database change, create and commit a migration locally, verify
it with `npm run db:reset`, then deploy it with `npx supabase db push`. Do not
use a schema snapshot or hand-run SQL as a second deployment path. If an
existing hosted project was previously bootstrapped outside migration history,
back it up and reconcile its migration history before running `db push`; do
not mark migrations as applied by guessing.

## 4. Configure environment variables

1. Copy the example env file:

   ```sh
   cp .env.example .env.local
   ```

2. Edit `.env.local` and fill in:

   ```sh
   NEXT_PUBLIC_SUPABASE_URL=your-supabase-url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
   SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key
   ```

   Replace the placeholders with the **Project URL** and **anon key** from
   step 2. Copy the **service role key** only into the server deployment
   environment; it must never be exposed through a `NEXT_PUBLIC_` variable.

3. To enable installable-game push alerts, generate a VAPID key pair and add
   the resulting values to the server environment:

   ```sh
   npm run push:generate-keys
   ```

   ```sh
   VAPID_PUBLIC_KEY=your-public-key
   VAPID_PRIVATE_KEY=your-private-key
   VAPID_SUBJECT=mailto:your-private-support-address@example.com
   ```

   Keep the private key server-only. Mainpot hides the game-alert prompt until
   the service role key and all three VAPID values are configured.

4. Product Ops telemetry is optional and disabled by default. It uses the
   existing server-only `SUPABASE_SERVICE_ROLE_KEY` to append to Mainpot's
   private outbox; it does not call a Product Ops URL. To enable it, add:

   ```sh
   NEXT_PUBLIC_PRODUCT_OPS_ENABLED=true
   PRODUCT_OPS_ACTOR_SALT=replace-with-a-long-random-server-secret
   PRODUCT_OPS_COLLECTOR_KEY=replace-with-a-separate-random-secret-of-at-least-32-characters
   MAINPOT_CANARY_KEY=replace-with-a-separate-random-secret-of-at-least-32-characters
   ```

   Do not prefix either secret with `NEXT_PUBLIC_`. Deploy the latest
   `product_ops_outbox` migrations, then configure the tailnet collector with
   the same collector key and `GET /api/product-ops/events`. It should advance
   its own `after` cursor only after persisting each returned ascending page.
   The collector does not receive a Supabase key, and the browser cannot read
   or write the outbox table.

   The migration schedules the hosted-Supabase `purge-expired-product-ops-outbox`
   job daily. It deletes only pseudonymous outbox rows whose `received_at` is
   older than 90 days.

   A monitor can use `POST /api/health/canary` with
   `Authorization: Bearer <MAINPOT_CANARY_KEY>` to check a dedicated private
   canary table plus its Realtime publication. The probe inserts and removes
   only its own synthetic row, never a customer game.

## 5. Configure authentication (optional)

Sign-in is by Google or a six-digit code sent to the player’s email. There are no
passwords. Both are configured in the Supabase dashboard.
Google OAuth also needs a public feature flag after its credentials are ready.

1. Open **Dashboard → Authentication → Providers**.
2. Open **Dashboard → Authentication → URL Configuration** and set:
   - **Site URL**: `https://mainpot.app`
   - **Redirect URLs**: `https://mainpot.app/auth/callback` and
     `http://localhost:3000/auth/callback`
3. **Email codes** (required for email sign-in):
   - In **Authentication → Sign In / Providers → Email**, enable the provider,
     set **Email OTP length** to `6` and **Email OTP expiration** to `3600`.
   - In **Authentication → Emails → Templates**, set both **Magic link or OTP**
     and **Confirm sign up** to the subject `Your Mainpot code` and the body of
     [`supabase/templates/code.html`](supabase/templates/code.html). The body
     must show `{{ .Token }}`; the default templates send only a link.
   - On an existing installation, change the templates at the same time as you
     release the app version that asks for a code, not before.
   - The built-in Supabase mail service is rate limited, and some newer free
     projects cannot edit templates without it being replaced. Configure your
     own SMTP sender before real use.
4. **Google OAuth**:
   - Create OAuth credentials in the [Google Cloud
     Console](https://console.cloud.google.com) (Credentials → Create
     credentials → OAuth client ID, application type **Web application**).
   - Add the Supabase callback as an authorized redirect URI:
     `https://<project-ref>.supabase.co/auth/v1/callback`
     (replace `<project-ref>` with your project reference from Project
     Settings → General).
   - Paste the resulting **Client ID** and **Client secret** into
     Supabase's Google provider settings.
   - Set `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` in `.env.local`. Mainpot keeps
     the Google button hidden until this flag is present, avoiding a dead
     sign-in path while the provider is unconfigured.
5. If you are upgrading an existing installation, apply any new files in
   [`supabase/migrations`](supabase/migrations) that have not yet been run.
6. Set `NEXT_PUBLIC_SITE_URL=https://mainpot.app` in Vercel. Use
   `http://localhost:3000` in `.env.local` while developing locally.

### Optional creator support

Set `NEXT_PUBLIC_SUPPORT_URL` to your own HTTPS support page to show a quiet
“Support Mainpot” link in the shared public-page footer. Buy Me a Coffee,
Ko-fi, GitHub Sponsors, or a custom page can be used; confirm that the provider
accepts your software-support use case. Leave it blank to hide the link.
Rebuild after changing this public environment variable. Mainpot uses a plain
external link and does not embed a payment widget or collect support payments.

### Apple sign-in

Do not expose an Apple button until the provider is fully configured and
tested. Apple sign-in requires an active Apple Developer membership, an App ID
with Sign in with Apple enabled, a website Services ID, and a signing key. The
Services ID return URL must be:

```text
https://<project-ref>.supabase.co/auth/v1/callback
```

After those credentials exist, enable the Apple provider in Supabase, test the
complete callback flow on `https://mainpot.app`, and only then add the button.
There is intentionally no inactive Apple button in the current UI.

When the Supabase env vars are missing entirely, the auth UI shows the
**"Connect Supabase to enable accounts"** fallback and the app keeps working
in single-device localStorage mode.

## 6. Install and run

```sh
npm install
npm run dev:app
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## 7. How the app behaves without env vars

- **Without** `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  the app runs in **single-device mode**, storing all data in the browser's
  `localStorage`. There is no cross-device realtime sync.
- **With** the env vars set, the app uses **Supabase realtime**: games,
  buy-ins, and cash-outs sync live across devices.
- The default `npm run dev` command starts the local Docker-backed Supabase
  stack and supplies its generated connection values automatically. Use
  `npm run dev:app` when relying on `.env.local` instead.

## 8. Production launch checklist

Before pointing a public domain at Mainpot, complete the following in a
separate production Supabase project. Do not reuse local or staging keys.

1. Link the production project, run `npx supabase migration list`, then deploy
   the committed migrations with `npx supabase db push`; do not use the SQL
   Editor as a second schema-deployment path. Afterward, verify that `games
   read with room access` is present on `games` and that `game_access` has RLS
   enabled. These are the policies that prevent a signed-in user from reading
   arbitrary room codes.
2. Enable daily database backups and point-in-time recovery in Supabase for the
   production project. Confirm the backup retention and a restoration owner
   before inviting beta users.
3. Add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SITE_URL`,
   `NEXT_PUBLIC_SUPPORT_EMAIL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and
   `VAPID_SUBJECT` to the production environment. Keep server-only values out
   of browser-visible variables, and keep staging in a separate deployment and
   Supabase project with its own keys.
4. Configure an uptime monitor to request `https://<production-domain>/api/health`
   every few minutes and alert on a non-200 response. Connect your host's error
   tracking integration (for example, its built-in runtime error alerts) and
   route alerts to the launch owner.
5. Set the Supabase Auth Site URL and redirect URLs to the production domain,
   then test sign-in by emailed code (and Google, if enabled) there.
6. Run the manual smoke test below from at least two browsers/devices before
   announcing the beta. Record the deployment, migration version, and result
   in the release notes.

### Web Push retry worker

The dispatch endpoint records an authorized alert before attempting delivery.
To resume queued work independently of the initiating browser on the official
`mainpot.app` deployment, set `MAINPOT_PUSH_RETRY_SECRET` in the server's
production environment and store the same random value, at least 32
characters, in the production Supabase Vault as `mainpot_push_retry_secret`.
The `retry-mainpot-push-deliveries` database Cron job calls the fixed production
worker URL every minute when work is due. Provision the Vault secret for the
`mainpot.app` project after the worker route is deployed.

In Supabase Cron, check that the job is active. Confirm the worker returns
HTTP 200 on a due batch via the pg_net response status or application request
logs. Browser delivery should be checked separately on an opted-in device.
Without the Vault secret the database does not call the production worker.
Join alerts expire after 10 minutes and settlement alerts after one day.

### Production smoke test

1. Create a game as the host and open its invite on a second device/browser.
2. Join as a second player; verify both devices see the same roster.
3. Record a buy-in and a rebuy, then verify the bank totals and activity feed
   agree on both devices.
4. Cash out every player, enter settlement, finalize the game, and confirm the
   result survives a page refresh and appears in account history.
5. Use the support link and check that it opens the configured private inbox.
6. Install Mainpot on one iPhone/iPad and one Chromium device, enable game
   alerts, then verify player-joined, cash-out, and finalized-settlement pushes
   open the correct private game.

### Beta release evidence

For each beta deployment, record the production URL, deploy SHA, migration
version, timestamp, tester devices/browsers, and result in the release notes.
Before expanding the cohort, attach evidence for each of these checks:

1. Trigger and acknowledge one real uptime alert and one host error-tracking
   alert; confirm both reach the launch owner.
2. Restore a production backup into a non-production project. Record the
   restoration owner, recovery point objective, and recovery time.
3. On the production domain, test a first sign-in by code, a second one, Google,
   sign-out, and the configured auth redirect URLs.
4. Complete the production smoke test above on desktop Chrome, mobile Safari,
   and Android Chrome. Include one brief offline/reconnect check during an
   active game.

`/api/health` confirms that the application is reachable; database and
realtime health still require the user-flow checks above.

### Account and data deletion requests

`/delete-account` promises that a request is done within **30 days**. Nothing
deletes an account automatically: a person does it with the steps below. Run the
SQL in the Supabase **SQL Editor** (these change data, not the schema).

Check at least weekly, for requests made in the app and for emails to the
support address:

```sql
select u.email, r.requested_at
from public.account_deletion_requests r join auth.users u on u.id = r.user_id
where r.status = 'pending' order by r.requested_at;
```

**Delete an account.** For an emailed request, first check it comes from the
account's own address. Put that address in the script and run it once. It
replaces the person's name in past games, removes their rating comments and
internal records, then deletes the user. The pending request row is deleted with
the user, so there is nothing to mark completed.

<!-- delete-account -->
```sql
do $$
declare
  address text := lower('person@example.com');
  who uuid := (select id from auth.users where lower(email) = address);
  seat record;
  alias text;
begin
  if who is null then raise exception 'No account with that email'; end if;
  for seat in select id, game_id, name from public.players where user_id = who loop
    alias := 'Deleted ' || left(seat.id::text, 8);
    update public.players set name = alias where id = seat.id;
    update public.games set host_name = alias where id = seat.game_id and host_name = seat.name;
    update public.game_events
      set metadata = replace(metadata::text, to_jsonb(seat.name)::text, to_jsonb(alias)::text)::jsonb
      where game_id = seat.game_id;
    update public.game_feedback set confusing = null where player_id = seat.id;
    delete from mainpot_private.game_creation_requests where game_id = seat.game_id;
  end loop;
  delete from mainpot_private.game_creation_requests where owner_user_id = who;
  delete from mainpot_private.cash_out_operations where actor_user_id = who;
  -- Guest sign-in tokens sent to this address that nobody has claimed yet.
  delete from public.account_transfer_tokens where lower(destination_email) = address and claimed_by_user_id is null;
  delete from auth.users where id = who;
end $$;
```

**Someone without an account** emails the table code and the name they used.
If they hosted the game and want it gone, delete it:

<!-- delete-game -->
```sql
delete from public.early_cash_outs where game_id in (select id from public.games where code = 'ABC123');
delete from mainpot_private.game_creation_requests where code = 'ABC123';
delete from public.games where code = 'ABC123';
```

If they played in someone else's game, replace their name instead:

<!-- rename-player -->
```sql
do $$
declare
  seat record;
  alias text;
begin
  select p.id, p.game_id, p.name into seat
  from public.players p join public.games g on g.id = p.game_id
  where g.code = 'ABC123' and lower(p.name) = lower('Their Name');
  if seat.id is null then raise exception 'No such player at that table'; end if;
  alias := 'Deleted ' || left(seat.id::text, 8);
  update public.players set name = alias where id = seat.id;
  update public.games set host_name = alias where id = seat.game_id and host_name = seat.name;
  update public.game_events
    set metadata = replace(metadata::text, to_jsonb(seat.name)::text, to_jsonb(alias)::text)::jsonb
    where game_id = seat.game_id;
  update public.game_feedback set confusing = null where player_id = seat.id;
  delete from mainpot_private.game_creation_requests where game_id = seat.game_id;
end $$;
```

Then reply to the person that it is done. Do not use a public issue for this.
Account holders can also download a JSON export from the profile page.

## 9. Optional: deploy to Vercel

1. Push the repo to GitHub and import it into [Vercel](https://vercel.com).
2. In the project's **Settings → Environment Variables**, add:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `NEXT_PUBLIC_SITE_URL=https://mainpot.app`
   - `NEXT_PUBLIC_SUPPORT_EMAIL=support@your-domain.example`
   - `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` only after Google is configured
3. Add `mainpot.app` in **Settings → Domains**, then use the DNS records Vercel
   provides. Keep the registrar nameservers unchanged unless you deliberately
   want Vercel to manage all DNS.
4. Deploy and verify `/manifest.webmanifest`, `/sw.js`, Google sign-in, sign-in
   by emailed code, and a game invite on the production domain.

## 10. PWA behavior

The production build registers a dependency-free service worker over HTTPS.
It provides install metadata and icons, caches versioned static assets, and
shows a small branded shell when a navigation happens offline. Live game
actions still require a network connection so the shared ledger cannot drift.

The service worker checks for an update hourly and whenever the browser comes
back online. A new worker takes control without forcing a mid-game page reload;
the newest app is used on the next navigation. Service-worker registration is
disabled in development to avoid stale local bundles.

## 11. Agent-runner deployment

The checked-in `deploy/mainpot.service` runs the production build on
`127.0.0.1:3100` as a persistent user service. It expects the repository at
`~/mainpot`; edit `WorkingDirectory` in the unit if you use another checkout
path. Optional runtime variables can be placed in
`~/.config/mainpot/mainpot.env` (the unit loads that file when it exists).
After a new build:

```sh
mkdir -p ~/.config/systemd/user
cp deploy/mainpot.service ~/.config/systemd/user/mainpot.service
systemctl --user daemon-reload
systemctl --user enable --now mainpot.service
```

The runner exposes this private service to the tailnet on HTTPS port `8443`:

```sh
tailscale serve --bg --https=8443 http://127.0.0.1:3100
```
