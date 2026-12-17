# Deploy runbook — the migration gate (#116, shape A)

Companion to `docs/superpowers/specs/2026-09-27-deploy-automation-design.md`
(the design) and `docs/superpowers/specs/2026-09-02-least-privilege-db-role-design.md`
(the `app_runtime` cutover, which is observed done in production on 2026-10-12 (the cutover date was not recorded); see its own dated note on
`pgmigrations`). This document is the operational half: what actually runs,
what CireSnave does by hand, and in what order.

## Migrations waiting for CireSnave to apply to production

One list, so they can be applied in one go. Add a row in the PR that adds a migration (its title says
`NEW MIGRATION NNNN`); remove it once production has it (check `GET /health/schema`). Only CireSnave holds the credential.

| Migration | PR | What it adds | Without it |
|---|---|---|---|
| `0046_private_references.sql` | M3.5 private lifecycle (`feat/m3-5-private-lifecycle`) | `revoked_at`, `frozen_at`, `owner_user_id`, `published_at` on `"references"`; `visibility` allows `private` | The new code reads these columns, so apply it BEFORE deploying that PR. Additive: old code runs against it unchanged. |
| (applied) | | Applied through `0045_reference_change_notifications.sql`, read back 2026-12-14 through `/health/schema` (`0045` true, a nonexistent `0099` false). Before that: through `0044` on 2026-11-16, `0042` and `0043` on 2026-11-12 (`0041` was already in). Applied files must stay byte-identical. `apps/api/test/deploy-runbook.node.test.ts` fails when a migration newer than this marker has no row here, so the PR that adds a migration adds its row | |

## How a deploy works now

Cloudflare Workers Builds deploys `main` for both Workers
(`thinkersjournal-web`, `thinkersjournal-api`) on every push — this repo's own
CI (`.github/workflows/ci.yml`) and Cloudflare's git integration are two
separate pipelines; nothing here changes that. The migration gate
(`scripts/check-migrations-applied.mjs`) runs as the **first** step of each
Worker's **build command**, configured on the Cloudflare dashboard (not in
this repo — see the one-time change below). If the gate fails (any exit
other than 0), the build command fails and Cloudflare never deploys that
push — closing the #107/0019 incident this design exists to prevent.

The gate asks the **already-deployed, currently-live** production `web`
Worker (`GET /health/schema?migration=<name>`, proxied to the `api` Worker —
see `apps/api/src/routes/health-schema.ts` and
`apps/web/src/pages/health/schema.ts`) whether the newest gate-eligible
migration in `apps/api/migrations/` has been applied. No credential of any
kind was added for this (CireSnave ruled option 2 in the design's §4): the
deployed Worker answers from the database access it already has.

## Before editing: check each Worker's build root directory

Workers Builds runs the build command from whatever **"Root directory"** that
Worker's project is configured with in the Cloudflare dashboard — which is
**not necessarily this repo's root**, and the correct path to
`check-migrations-applied.mjs` depends on it:

- Root directory = repo root → `node scripts/check-migrations-applied.mjs`
- Root directory = `apps/web` or `apps/api` → `node ../../scripts/check-migrations-applied.mjs`

**Before relying on this**, CireSnave should either run the exact command once
in a shell at that root directory (so a typo or wrong relative path surfaces
immediately, not on the next real deploy), or watch the first real build log
after making the dashboard change below and confirm the gate's own
`MIGRATION GATE: checking ...` line appears rather than a "file not found"
build failure.

The script itself does not care which root directory it was launched from:
`scripts/check-migrations-applied.mjs` resolves `apps/api/migrations` from its
**own file location** (`import.meta.url`), never from `process.cwd()` — same
pattern as `apps/api/scripts/migrate.mjs`'s own migrations-directory
resolution — so it finds the right directory regardless of where the build
command's shell happens to be sitting.

## The one-time dashboard change (CireSnave)

**Status: done.** CireSnave confirmed on 2026-10-25 (board 287, S15 a) that the build command carries the gate. If a Worker is ever
re-created or its build settings reset, redo it from the steps below.

For **each** Worker — `thinkersjournal-web` and `thinkersjournal-api` — open
its Cloudflare Workers Builds settings and change the build command to (using
the correct relative path for that Worker's root directory, per the section
above):

```
node scripts/check-migrations-applied.mjs && <the CURRENT build command>
```

The current build commands live only in the Cloudflare dashboard — they are
**not** in this repo (see `apps/api/src/routes/health-build.ts`'s own header
for why the `api` Worker in particular has no build script here to hook
into). **Keep whatever is there today after the `&&`; don't guess it.**

⚠️ **`MIGRATION_GATE_BASE_URL` must never be set in the Workers Builds
environment for either Worker.** It exists only so the gate script can be
pointed at a non-production host for local testing; setting it in the real
build environment would silently point the gate at the wrong host while
still deploying from this one. The script prints the base URL it actually
checked on every run (`MIGRATION GATE: checking <url> for migration
<name>...`), so a build log always shows if this has happened.

⚠️ **Ordering matters, and it only goes one way.** Make this dashboard change
**only after** this PR's code is live in production — production does not
serve `/health/schema` at all until the deploy that ships it lands, so
pointing the build command at the gate any earlier would make every build
fail closed against a route that doesn't exist yet. Confirm the route is
live first:

```
curl -s https://community.thinkersjournal.com/health/schema?migration=0001_users_and_profiles
# expect: {"applied":true}
```

Only once that returns as expected is it safe to make the dashboard change,
and only then for both Workers.

## The web Worker deploys with `cf` (`@astrojs/cloudflare` 15): dashboard change

**Status: the deploy command was changed by the PM on 2026-12-14, before the merge** (root directory
`apps/web`; there is no non-production branch trigger). Its `wrangler` path deployed `7e03fe8`
(`GET /health/build`, 2026-12-15); the `cf` path first runs on this change's merge. `web` is configured by `apps/web/cloudflare.config.ts` and builds to
`apps/web/.cloudflare/output/v1/`. The `api` Worker is unchanged and stays on wrangler.

In **Workers & Pages → `thinkersjournal-web` → Settings → Builds**, make this change **BEFORE
the merge** (and preferably before the branch is pushed, so its non-production build uses it).
Root directory (`apps/web`) and build command stay.

Deploy command (was `npx wrangler deploy`):

```
if [ -f cloudflare.config.ts ]; then npx cf deploy --prebuilt; else npx wrangler deploy; fi
```

Non-production branch deploy command (was `npx wrangler versions upload`):

```
if [ -f cloudflare.config.ts ]; then npx cf workers versions create --prebuilt; else npx wrangler versions upload; fi
```

Each picks the tool from the code being built, so old and new code both deploy correctly.

⚠️ **This assumes the root directory is `apps/web`**, which is not verified here: check it
first. From any other directory the test is false and `wrangler` runs on the new code, where
it finds no Wrangler config and may auto-configure the project instead of failing
(`wrangler setup --dry-run` 4.173.1 there proposes `astro add cloudflare` and
`wrangler deploy`), deploying a `web` without its bindings. Also check the "was" values
against the dashboard.

Keep `--prebuilt`: without it `cf` builds again itself, not through `scripts/build-web.mjs`.

After the first build, read `GET /health/build` for a new `web` version, check `/` renders (the
`API` binding), and read the Worker's bindings, its `PURGE_SECRET` secret and its
`workers.dev` setting in the dashboard. **Then check that the next CI deploy does not abort**
(see below).

**Not verified** (no command here touched the account; only `--dry-run` was run): that the
Workers Builds token and account variables authenticate `cf`; that the dashboard runs the
`if` line in a shell; that the first `cf` upload is not itself refused as a conflict; and that
it keeps the existing `PURGE_SECRET` (`cf` 1.1.0's code sends `keepSecrets: true`).

**Back out:** revert the change. The two commands can stay.

### `cf deploy` aborts on remote changes

`wrangler deploy` warned and carried on in CI. `cf` 1.1.0 does not: without a terminal,
`cf deploy` **aborts** (exit 1, "Aborting the upload operation because of conflicts") unless
`--force` is passed, and `cf workers versions create` is always strict. By `cf`'s code the
conflicts include a dashboard edit that the upload would undo (for example
`SECURITY_COUNTING`) and a Worker last deployed through the script API, which may be how
`scripts/auto-rollback.sh`'s deployment is recorded. How Cloudflare's side records either is
**not verified**.

So **after the first `cf` deploy, after any auto-rollback and after any dashboard edit of
`web`**, someone checks that the next CI deploy does not abort. If it does:

1. **A dashboard edit:** revert it in the dashboard (or land the same value in
   `apps/web/cloudflare.config.ts`, if `cf` then sees no difference), and retry the build.
2. **Otherwise,** read the conflict in the build log, and if `main` should overwrite it, run
   `npx cf deploy --prebuilt --force` by hand from `apps/web`, after
   `pnpm --filter @thinkersjournal/web build` on a clean checkout of `main` **with the same
   build variables as Workers Builds** (without `PUBLIC_TURNSTILE_SITE_KEY` the build ships
   the dummy Turnstile token). `--force` discards the remote changes.

Do not add `--force` to the dashboard command: it would overwrite remote changes on every push.

## Shipping a PR with an additive migration

0. **Step 0 (one-time, before the first deploy containing `reserved_email_hmac`):**
   set the `RESERVED_EMAIL_KEY` secret — see
   [One-time secret: `RESERVED_EMAIL_KEY`](#one-time-secret-reserved_email_key-0023-before-that-deploy-ships) below.

1. **Merge.** **Both Workers** carry the gate (per the dashboard change
   above), so the next build for **each** of `thinkersjournal-web` and
   `thinkersjournal-api` **fails at the gate** — this is expected, not a
   regression. The gate's own log line says which migration is missing:

   ```
   MIGRATION GATE: production has not applied 0020_dsa_notices — apply it
   (see docs/runbooks/deploy.md), then retry the build.
   ```

2. **The PM applies the migration manually**, using `TJ_PROD_DATABASE_URL` —
   **never** `DATABASE_URL`, per the design's §1/§4 naming discipline (the
   property that keeps this safe is that `DATABASE_URL` is never set to the
   production value anywhere an agent's ordinary invocation would pick it
   up). Confirmed against `apps/api/scripts/migrate.mjs`, which resolves its
   connection string from `process.env.DATABASE_URL` for the `dev` target
   (its default) — so the exact command shape is:

   **bash:**

   ```
   DATABASE_URL="$TJ_PROD_DATABASE_URL" node apps/api/scripts/migrate.mjs dev up --allow-remote
   ```

   **PowerShell:**

   ```powershell
   $env:DATABASE_URL=$env:TJ_PROD_DATABASE_URL; node apps/api/scripts/migrate.mjs dev up --allow-remote; Remove-Item Env:DATABASE_URL
   ```

   **`migrate.mjs` refuses to guess its target (2026-10-17).** It prints
   `migrate dev up: <host>:<port>/<database> (from DATABASE_URL)` BEFORE it
   connects (never the user or password): read that line and stop if the host
   or database is not the one you meant. With `DATABASE_URL` unset it now
   fails instead of silently migrating the localhost dev database (a
   production URL held under another variable name did exactly that); `pnpm
   migrate` passes `--local` to ask for the localhost default on purpose. A
   non-localhost host is refused without `--allow-remote`, so the production
   commands here carry it, and a bare `DATABASE_URL=<prod> node ... dev up`
   stops with a message.

   Run from a trusted machine. The credential is only ever set for that one
   command — never written to a file, a CI secret, or a shell profile — and
   the PowerShell form's trailing `Remove-Item Env:DATABASE_URL` clears it
   from the session afterward (bash's inline `VAR=value cmd` form does not
   leave it in the shell's environment to begin with).

3. **Retry the build** in the Cloudflare dashboard, **for both Workers**
   (for the 0023 deploy: only after Step 0's `RESERVED_EMAIL_KEY` is set)
   (whichever of them failed at step 1 — ordinarily both, since both carry
   the gate). The gate now sees `{"applied":true}` and each build proceeds —
   the deploy ships.

4. **`prod-smoke.yml` runs after the push**, as it already does for every
   push to `main` (unchanged by this work — see that workflow).

## Reference store: `0042` must be applied BEFORE the deploy

`0042_references.sql` adds the `"references"` and `post_references` tables (M3.1b). It is additive and inert for the old code, so apply it first with the steps in "Shipping a PR with an additive migration" above. The new code reads `post_references` only for a post whose markdown contains a `{{ref:` marker, and nothing writes a marker until the picker ships (M3.4), so skew affects no post today; apply it before the deploy anyway. No grants are needed (default privileges give the runtime role DML on new tables). **Rollback** is the file's `-- Down Migration` (it drops both tables and every stored snapshot).

## Reference refresh counter: `0043` must be applied BEFORE the deploy

`0043_references_refresh_failures.sql` adds `"references".refresh_failures integer NOT NULL DEFAULT 0` (M3.2c). It is additive and inert for the old code, so apply it first with the steps in "Shipping a PR with an additive migration" above. Nothing reads or writes the column until the refresh runner ships (M3.2c-2), so skew affects nothing; apply it before the deploy anyway. **Rollback** is the file's `-- Down Migration` (it drops the column and the retry counts with it).

## Evidence cards: `0044` must be applied BEFORE the code that names it ships

`0044_moderation_snapshot_cards.sql` adds `moderation_snapshots.card_snapshots jsonb` (nullable, no default; M3.2d follow-up). It is additive and inert for the OLD code, but the NEW code's delete of a post under moderation (`handleDeletePost`) names the column, so that delete errors until it exists. The migration gate holds the deploy for exactly this, so the order is the one in "Shipping a PR with an additive migration": merge, both builds fail at the gate, apply, retry.

- **Apply:** step 2 above, unchanged (`DATABASE_URL="$TJ_PROD_DATABASE_URL" node apps/api/scripts/migrate.mjs dev up --allow-remote`); read the printed `migrate dev up: <host>:<port>/<database>` line first.
- **Read back that it applied:** `GET /health/schema?migration=0044_moderation_snapshot_cards` answers `{"applied":true}`; and on the production database `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'moderation_snapshots' AND column_name = 'card_snapshots';` returns exactly one row: `card_snapshots | jsonb | YES`.
- **Rollback:** the file's `-- Down Migration`, `ALTER TABLE moderation_snapshots DROP COLUMN IF EXISTS card_snapshots;`. Never automated. Redeploy the previous code FIRST: with the new code live, dropping the column makes the delete of a moderated post fail. Dropping it also discards the copied card evidence, so do not roll back once a moderated post has been deleted without asking.
- **Not gated on the reference-refresh queue:** `0044` and the card copy do not touch `REFRESH_QUEUE`. The queue `reference-refresh` was created and the API deployed on 2026-11-14T04:12Z (lane state; the PM can confirm with `npx wrangler queues list`), and this PR changes no binding.

## Reference refresh queue: create it BEFORE the deploy, then flip the flag
M3.2c-3c adds a Queue producer (`REFRESH_QUEUE`) and consumer for the queue `reference-refresh` to `apps/api/wrangler.jsonc`. **A Worker that names a queue that does not exist fails its deploy**, so the PM creates it first: `npx wrangler queues create reference-refresh` (the Cloudflare token wrangler already uses), then read it back with `npx wrangler queues list` (the name must be listed). Merge and let Workers Builds deploy the api; read `/health/build` for a new version.

The sweep ships OFF: `REFERENCE_REFRESH` in `vars` is `"0"`, so nothing is sent and the consumer is idle. To turn it on, change it to `"1"` in the file, merge and deploy (a dashboard edit is reset by the next deploy). Read back by looking at the queue's backlog and the api's logs for `references: refresh sweep failed` (absent when it works). **Rollback:** set the flag back to `"0"`; for the code, `wrangler rollback` to the previous api version. Delete the queue only after no deployed version names it.

## Terms acceptance record: `0039` must be applied BEFORE the deploy

`0039_terms_acceptances.sql` adds the `terms_acceptances` table (one row per account and Terms version). It is additive and inert for the old code, so apply it first with the steps in "Shipping a PR with an additive migration" above. The new signup writes a row inside its transaction, so deploying the code against a database without `0039` fails every signup. **Rollback** is the file's `-- Down Migration`.

## DMCA notices: `0040` must be applied BEFORE the deploy

`0040_dmca.sql` adds `dmca_notices`, `dmca_counter_notices`, `moderation_actions.dmca_notice_id` (with the `dmca_notice` source) and the two DMCA outbox kinds, for the whole DMCA feature (ROADMAP R9) in one go. It is additive and inert for the old code, so apply it first with the steps in "Shipping a PR with an additive migration" above. The new intake writes `dmca_notices`, so deploying the code against a database without `0040` fails every notice (and the daily cron's reaper logs an error). **Rollback** is the file's `-- Down Migration`; it refuses once a DMCA-sourced action row exists (the log is append-only).

## Member reporter outcome: `0041` must be applied BEFORE the deploy

`0041_member_reporter_outcome.sql` adds `reports.outcome_action_id`, the outbox kind `member_reporter_outcome` and a second unique index on the outbox (S14c). It is additive and inert for the old code, so apply it first with the steps in "Shipping a PR with an additive migration" above, and only after `0040`. The new decision code updates `reports.outcome_action_id` inside every content ruling, so deploying it against a database without `0041` fails every moderation decision. **Rollback** is the file's `-- Down Migration` (it deletes any queued `member_reporter_outcome` rows).

## Upload refusal record: `0038` must be applied BEFORE the deploy

`0038_media_upload_refusals.sql` adds the `media_upload_refusals` table (one row per refused upload of held or
restricted bytes). It is **additive and inert for the old code**: apply it first with the steps in "Shipping a PR
with an additive migration" above. The new code only logs an error (and still answers the generic 415) if the
table is missing, so skew loses the evidence, not the refusal. **Rollback** is the file's `-- Down Migration`.

## Post idempotency key: `0037` must be applied BEFORE the deploy

`0037_post_idempotency_key.sql` adds two nullable columns and a partial unique index to `posts`
(`idempotency_key`, `idempotency_request_sha256`, `posts_author_idempotency_key`). It is **additive and inert
for the old code**, so apply it first with the steps in "Shipping a PR with an additive migration" above. The new
code writes the columns on every `POST /posts` (as `NULL` when the request carries no `Idempotency-Key`), so
deploying it against a database without `0037` fails every post create.

**Rollback** is the file's `-- Down Migration` (drops the index, both checks and both columns). Dropping only the
code path is also safe: the columns are harmless and can stay.

## Notice outbox PR 2: `0036` and the deploy are a PAIR

`0036_moderation_notice_outbox_per_notice.sql` adds `moderation_notice_outbox.dsa_notice_id` and swaps the
`UNIQUE (action_id, kind)` constraint for two partial unique indexes (one row per `(action_id, kind)`, or per
`(action_id, kind, dsa_notice_id)` for a reporter row), so one ruling that resolves several DSA notices queues
one outcome per reporter.

⚠️ **Both directions of skew fail, so apply it and let the deploy follow immediately.** PR 1's code inserts with
`ON CONFLICT (action_id, kind)`, which no longer infers a unique index after `0036`: until the new code is live,
a content decision that queues an author notice fails (and rolls back, by design) and is retried by the
moderator. The new code inserts `dsa_notice_id`, so it fails the same way against a database without `0036`.
The deploy gate already refuses a build until the migration is applied, so apply, then retry the build.

**Rollback** is the file's `-- Down Migration`: it deletes the reporter rows (they cannot exist under the old
constraint), restores the constraint and drops the column.

## Media ownership records: `0035` must be applied BEFORE the deploy

`0035_media_owner_nullable.sql` makes `media.owner_id` nullable and adds
`media.owner_cleared_at`. The code it ships with writes `NULL` into `owner_id`
when an account is anonymised (and in the daily sweep). **Apply it first** with
the steps in "Shipping a PR with an additive migration" above. If the code
deploys against a database that still has `NOT NULL`, the anonymisation
transaction fails on that write and rolls the account's scrub back: the account
is retried on the next daily run, so nothing is lost, but nothing is anonymised
until the migration lands. The migration itself is additive and inert for the
old code.

**Rollback** is the file's `-- Down Migration` section:

```sql
ALTER TABLE media DROP COLUMN owner_cleared_at;
ALTER TABLE media ALTER COLUMN owner_id SET NOT NULL;
```

It **refuses while any `media.owner_id IS NULL` row exists** (the `SET NOT NULL`
fails and the transaction leaves both statements unapplied). Those rows have no
owner to restore, so a down past that point is a data decision for a person.
After a code rollback, leave the migration in place: it is inert.

## One-time secret: `RESERVED_EMAIL_KEY` (0023, BEFORE that deploy ships)

`0023_reserved_email_hmac` makes a banned account's email reservation an
HMAC-SHA-256 keyed by the `api` Worker secret `RESERVED_EMAIL_KEY`
(`apps/api/src/auth/reserved-email.ts`). **Set the secret before the code that
needs it deploys**, i.e. before step 3's build retry for the 0023 PR:

```
openssl rand -base64 32 | npx wrangler secret put RESERVED_EMAIL_KEY --name thinkersjournal-api
```

(or the dashboard equivalent: Workers & Pages → `thinkersjournal-api` →
Settings → Variables and Secrets → add a **Secret** named `RESERVED_EMAIL_KEY`
holding 32 random bytes, base64-encoded). Never commit it, and never paste it
into a chat, an issue or a log.

Without it the code fails closed, by design: **every signup answers
`503 SERVICE_UNAVAILABLE`**, and the anonymisation reaper leaves each
**banned** account that is due for deletion unscrubbed (logged as a failed
row, retried nightly) while it scrubs the others normally.

⚠️ **Never rotate this key casually.** Every reservation stored under the old
key stops matching, which silently frees those banned users' addresses for a
new signup. A rotation needs a plan for the existing rows; there is none
today.

## Security alerting: the flags

`SECURITY_COUNTING` (api and web; "off" is the counting kill switch),
`SECURITY_ALERTS_ENABLED` and `ACCOUNT_NOTICES_ENABLED` (api) live in each
config: the api's in `apps/api/wrangler.jsonc` `vars` (so is `LOGIN_CHALLENGE`, which has its
own section below), web's `SECURITY_COUNTING` in `apps/web/cloudflare.config.ts`
(`bindings.text`). Flipping one is a one-line PR plus a deploy.
A dashboard edit works as an emergency stop. **On the api, the next `wrangler deploy`
resets it to the file's value. On web, the next CI deploy can abort instead** (see
["`cf deploy` aborts on remote changes"](#cf-deploy-aborts-on-remote-changes)).

Deploy order for the first deploy: the api (which creates the two Durable
Object classes, migration `v4`) before the web Worker (which binds the api's
counter class cross-script).

## The login challenge flag (`LOGIN_CHALLENGE`)

Past a soft threshold (3 attempts a minute on one address, 3 from one IP on one
address, 15 from one IP; per Cloudflare location) the api asks a login for a
solved Turnstile token before it looks at the password
(`docs/superpowers/specs/2026-10-11-login-turnstile-challenge-design.md`).
`LOGIN_CHALLENGE` in `apps/api/wrangler.jsonc` `vars` is its switch: `"1"` is on,
anything else is off, and off means the soft limiters are not even consumed, so
the route is exactly what it was before the challenge. **It ships `"1"` (on since S10, CireSnave 2026-10-25).** It is
an **api-only** change in both directions: the web Worker (which renders the
widget) is never redeployed to flip it, and a web that is live before the api
flag is on is harmless.

- **Order to turn it on:** the web Worker with the challenge page is live
  **first** (an api that challenges a web that cannot render the widget leaves a
  user at "Invalid email or password." with no way forward), then the flag.
- **On** (reviewed): change `"LOGIN_CHALLENGE": "0"` to `"1"` in
  `apps/api/wrangler.jsonc`, merge, and let Workers Builds deploy the api.
- **Off in an emergency** (a Turnstile outage that is locking challenged users
  out, a widget that will not render). ⚠️ **Break-glass only: this path skips the
  migration gate**, because it is a manual `wrangler deploy` and not Workers
  Builds. It deploys whatever is checked out, so first make sure that is what is
  live:
  1. Read the live build: `GET /health/build` on the production api answers
     `version.id` and `version.timestamp` (Cloudflare's own registry; it carries
     no git SHA). Match it to a commit through the Workers Builds log for that
     version, or by comparing `version.timestamp` with `git log origin/main`
     commit times.
  2. If `origin/main` is **ahead** of what is deployed, or has a migration not yet
     applied to production, do **not** deploy `origin/main`: check out the
     **deployed** commit in a clean worktree instead. Or run `wrangler rollback`
     to the last api version from before the flag was flipped (it has
     `LOGIN_CHALLENGE` = `"0"`), which touches no other code.
  3. From that clean checkout:
     `pnpm --filter @thinkersjournal/api exec wrangler deploy --var LOGIN_CHALLENGE:0`
     (the same manual api deploy the break-glass section below names).
  4. **The next normal deploy resets the var to the file's value**, so land the
     one-line `"1"` to `"0"` PR the same day, or the flag comes back on.
  - UNVERIFIED: a dashboard edit (thinkersjournal-api, Settings, Variables and
    Secrets, `LOGIN_CHALLENGE` = `0`) may be read-only for a config-managed var.
    Nobody has tried it. Verify once, with the flag already `"0"`, before relying
    on it in an emergency.
- **Verify it took:** the next login attempt past the threshold logs
  `security: auth_failure /auth/login challenge_required` when on, and never when
  off; read the property back, not the exit code of the deploy.

## Security alerting: `DEVICE_HASH_KEY` (set BEFORE the PR that records browsers merges)

`DEVICE_HASH_KEY` is the `api` Worker secret that keys each account's list of
known browsers (HMAC-SHA-256, `deviceHash` in
`packages/shared/src/account-notices.ts`; security-alerting spec §4.1).

⚠️ **Set it in production BEFORE the PR that records browsers (security
alerting PR 2) merges.** Device recording runs from the first deploy, whatever
`ACCOUNT_NOTICES_ENABLED` says; without the key it silently stops.

⚠️ **A Worker secret cannot be read back.** Keep the current value in your
password manager: rotation (below) and restoring a lost key both need it.

### Set it (once)

1. In your password manager, generate a random value of at least 32
   characters (its own generator; letters and digits are fine) and save it as
   "thinkersjournal-api DEVICE_HASH_KEY — current".
2. Run `npx wrangler secret put DEVICE_HASH_KEY --name thinkersjournal-api` and
   paste the value at the masked prompt (wrangler 4.146.0, the version
   `apps/api/package.json` pins, asks with `prompt("Enter a secret value:",
   { isSecret: true })`, so the value is not echoed). Never pass it as an
   argument, never pipe it from a command, and never paste it into a chat, an
   issue or a log: a command line lands in shell history.
3. Confirm it exists without revealing it:
   `npx wrangler secret list --name thinkersjournal-api` lists the NAME only.

Without it, device notices are DISABLED (no browser is recorded, no sign-in
notice is sent) with no log line per sign-in; the ledger sends one
`config_fault` a day while it is missing, whatever `ACCOUNT_NOTICES_ENABLED`
says. Reset notices do not depend on it.

### ⚠️ ALWAYS rotate `DEVICE_HASH_KEY` with `_PREV`

That is the PM's ruling, verbatim: **"ALWAYS rotate DEVICE_HASH_KEY with
_PREV".**

1. In the password manager, rename the current entry to "… DEVICE_HASH_KEY —
   previous", and generate a new "… — current".
2. `npx wrangler secret put DEVICE_HASH_KEY_PREV --name thinkersjournal-api`:
   paste the PREVIOUS value.
3. `npx wrangler secret put DEVICE_HASH_KEY --name thinkersjournal-api`: paste
   the NEW value. (Between steps 2 and 3 both secrets hold the old value, which
   is harmless.) Browsers that sign in are rewritten to the new key.
4. After 90 days, `npx wrangler secret delete DEVICE_HASH_KEY_PREV --name
   thinkersjournal-api`, and delete the "previous" entry. A browser unused for
   those 90 days then counts as new at its next sign-in and mails, like an
   expiry.

Replacing the key WITHOUT `_PREV` makes every account's next sign-in "new": a
wave of notices (spread over 6 hours, never dropped, but a wave). If the key is
ever lost from the Worker, restore the SAME value from the password manager:
that causes no wave.

PR 2 adds no cross-script binding (`DEVICE_HASH_KEY` and `_PREV` are `api`
secrets, and the web Worker's new `X-TJ-Client-Country` header rides the
existing `API` Service Binding), so it adds no deploy-order constraint.

## Security alerting: PR 3 (admin page, health check; migration 0033 BEFORE the deploy)

PR 3 adds migration `0033_security_ref_resolved`, which adds
`security_ref_resolved` to the `moderation_actions` action CHECK constraint.
It is additive and carries no `-- deploy: after-code` marker. Ship it with
[Shipping a PR with an additive migration](#shipping-a-pr-with-an-additive-migration),
in this order:

1. **Apply migration 0033 to production BEFORE the deploy.** The new admin
   route (`GET /admin/security/account-ref/:ref`) inserts a `moderation_actions`
   row whose `action` is `security_ref_resolved`, which the old CHECK constraint
   rejects: deployed first, every ref lookup would fail at the insert. Use the
   command from step 2 of that section (`TJ_PROD_DATABASE_URL`, never
   `DATABASE_URL`).
2. **Merge.** The gate on each Worker fails the build until step 1 has landed
   (expected, as above), so with 0033 already applied the first build passes.
3. **Retry the build** of both Workers if either failed at the gate.

PR 3 adds no cross-script binding, so it adds no deploy-order constraint
between the api and the web Worker.

### Post-deploy check list (run once in production; nothing user-facing changes)

After the PR 3 deploy has finished on both Workers:

1. **`/admin/security` lists every class.** Open `/admin/security` behind the
   Cloudflare Access login. The class links `account`, `stuffing`, `ip_burst`
   and `infra` are all present, and each one loads (an empty class reads
   "Nothing held in <class>.").
2. **`GET /health/security-ledger` answers `{"status":"ok"}` (200) after the
   ledger's first alarm.** Until the ledger's alarm has run once, the liveness
   key it writes does not exist and the route answers `{"status":"stale"}`
   (503): that is expected right after the deploy, not a fault. A fresh `ok`
   can lag by up to 60 s, the edge cache time for an `ok`.
3. **The wrong-secret purge check.** Send a purge request with a WRONG
   secret to the production purge endpoint, `POST
   https://community.thinkersjournal.com/internal/purge`, with the header
   `X-Purge-Secret: not-the-real-secret-wrong-on-purpose` and a JSON body
   such as `{"tags":["x"]}`. Never use the real `PURGE_SECRET`. Confirm:
   - it answers **403** (`{"code":"FORBIDDEN"}`); a 429 instead means your IP
     has already spent its failure limit, so wait and retry;
   - Workers Logs for the web Worker show a `security:` line for it:
     `security: auth_failure /internal/purge bad_purge_secret` (the submitted
     value is never logged);
   - there is **NO** `security: alerting_fault security-counter
     counter_unreachable` line. That line means the counting call to the
     security ledger failed; the 403 is unchanged either way, so the status
     alone does not prove counting works.

   Unverified: the log search itself (Workers Logs query syntax) is not
   scripted here, and whether this request raises a purge alert depends on
   whether alerting is switched on in production (the spec's purge rule has
   threshold 1, severity critical), so expect one if it is.

### Health

`GET /health/security-ledger` answers `{"status":"ok"}` (200) while the ledger's
alarm has run within 2 hours, else `{"status":"stale"}` (503). It is cached at
the edge for 60 s and makes no Durable Object call. The admin page that every
held-subject report links to is `/admin/security` (Cloudflare Access).

## Security alerting: turning it off and rolling it back

⚠️ **Do not use `wrangler rollback` (or the dashboard's Deployments view) to
take the api back to a version from before security alerting.** Cloudflare
refuses a rollback when "a Durable Object class lifecycle change (via
`exports` or the legacy `migrations` array) has occurred between the version
in the active deployment and the version selected to roll back to", and
migration `v4` (which creates `SecurityCounterDO` and `SecurityLedgerDO`) is
exactly such a change. Source: Cloudflare, "Rollbacks",
<https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/>
(page last updated 2026-07-15; read 2026-10-07). A plain `git revert` of the
whole PR will not deploy either: it drops the two class exports and the `v4`
entry while the classes still exist, and while the web Worker still binds
`SECURITY_COUNTER` cross-script.

Use these steps instead, in order, stopping at the first one that is enough:

1. **Stop counting.** Set `SECURITY_COUNTING="off"` on BOTH Workers (api and
   web). In an emergency, edit it in the dashboard, then land the same change as
   a one-line PR (`apps/api/wrangler.jsonc` and `apps/web/cloudflare.config.ts`): the next
   api `wrangler deploy` resets a dashboard value, and the next web CI deploy can abort on it
   (see the flags section above). Counting is the only thing PR 1 turns on:
   `SECURITY_ALERTS_ENABLED` and `ACCOUNT_NOTICES_ENABLED` are already `"0"`.
2. **Revert behaviour, keep the classes.** Revert the wiring only: the
   `index.ts` scope wrapper and its cron lines (`ensureLedgerAlarm`,
   `sweepForgottenAccounts`), login's counting argument, the reapers' forget
   calls, and the web purge page's counting sink. **Keep** both classes exported
   from `apps/api/src/index.ts`, keep their bindings, and keep migration `v4`
   in `apps/api/wrangler.jsonc`. This is the only code revert that is safe to
   deploy.
3. **Full removal (irreversible: deletes every counter and ledger object and
   all of its stored data).** Cloudflare's legacy-migrations page requires that,
   before a delete migration, the class's binding and every code reference are
   removed and no other Worker depends on it; a deploy that deletes a class
   another Worker still binds is rejected. Source: Cloudflare, "Durable Object
   class migrations (legacy)",
   <https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/>,
   and "Durable Objects migrations",
   <https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/>
   (both last updated 2026-09-28; read 2026-10-07). So:
   1. deploy the **web** Worker without its `SECURITY_COUNTER` binding (and
      without the code that uses it) first;
   2. then deploy the **api** with both classes' bindings and exports removed,
      and a new migration
      `{ "tag": "v5", "deleted_classes": ["SecurityCounterDO", "SecurityLedgerDO"] }`
      appended after `v4`.

   Migration tags are unique names, each applied once, in order (same legacy
   page), so `v5` can never be reused: bringing the classes back later needs a
   new tag (`v6`) with `new_sqlite_classes`.

**Reverting PR 2 (browsers and notices) follows step 2's pattern: revert behaviour, keep the class.**
PR 2 adds no Durable Object class or migration, but every `UserSecurityDO` that recorded a browser
holds a stored alarm (up to 400 days out), and a class without an `alarm()` handler turns each one into
a failing, retried invocation. So keep `UserSecurityDO` and its `alarm()` as they are, and revert only the
wiring: the `afterSignIn`/`afterPasswordReset` calls in login, signup and reset, and the web Worker's
`deviceCookieFrom` and `applyClientCountryHeader` lines. (If the class must change, leave it a no-op
`async alarm() { await this.ctx.storage.deleteAlarm(); }`.)

## Moderation notice outbox PR 1: apply 0034 BEFORE the deploy

Migration `0034_moderation_notice_outbox.sql` creates `moderation_notice_outbox`
(additive, no `-- deploy: after-code` marker). **Apply it before the api
deploys:** the new code enqueues the author's decision notice INSIDE the
decision's transaction, so on a database without the table every
`POST /admin/decision` that has a notice to send (anything except a restore of
never-hidden content, or an anonymised author) fails and rolls back. The
normal gate for an additive migration (see "Shipping a PR with an additive
migration" above) therefore covers this one: the build fails until it is
applied, then proceeds.

After the deploy a decision no longer mails the author from the request. The
notice is queued, and the existing `*/2 * * * *` cron sends it (the same tick
that runs the media backfill and the email drain), so an author's notice can
arrive up to a couple of minutes after the decision, and a Postmark outage
retries on 2 m, 10 m, 1 h, 6 h, 24 h, 24 h and is then marked `undeliverable`
instead of being lost. The daily `30 3 * * *` tick also purges outbox rows past
`retain_until` (365 days from the decision).

**Rollback.** Roll the api back first, then (only if you must) run the
migration's `-- Down Migration` SQL:

```sql
DROP INDEX IF EXISTS moderation_notice_outbox_retain_until_idx;
DROP INDEX IF EXISTS moderation_notice_outbox_due_idx;
DROP TABLE IF EXISTS moderation_notice_outbox;
```

Never drop the table while the new api is live (every decision would fail), and
note that dropping it discards any notice still queued for delivery.
`moderation_notice_records` (0032) is untouched by this PR and still records
account notices until PR 2.

## Destructive migrations

Mark a destructive migration (drop column, drop table, rename, `NOT NULL`
tightening) with the line `-- deploy: after-code` anywhere in its first 20
lines (`scripts/check-migrations-applied.mjs`'s `pickGateMigration` looks for
this exact line and gates on the migration before it instead — this is the
design's §2 "destructive migrations run after the code that stops using the
old shape" contract, made mechanical). Deploy the code that stops referencing
the dropped shape first; apply the after-code migration only once that code
is live and healthy.

**When applying migrations and a pending one is marked after-code, apply them
one at a time and stop before it** — `node-pg-migrate`'s `up` has no "stop
before this named migration" option, only "apply at most N pending
migrations", so `apps/api/scripts/migrate.mjs` now takes an optional 3rd
`count` argument for exactly this (#116 fix round 1, item 4):

```
DATABASE_URL="$TJ_PROD_DATABASE_URL" node apps/api/scripts/migrate.mjs dev up 1 --allow-remote
```

Run this once per pending additive migration (checking `pgmigrations` or the
gate's own output between runs), and **do not** run a bare `up` (no count,
applies everything pending) when an after-code migration is anywhere in the
pending set — that would apply it too, before the code that still depends on
the old shape has deployed.

## Break-glass: the gate itself is blocking every deploy

The gate fails closed by design (no bypass flag), which means anything that
makes `GET /health/schema` unable to answer `200 {"applied":true}` blocks
**every** deploy to **both** Workers, including the deploy that would fix the
underlying problem. This can happen without any migration actually being
missing — for example: the `api`/`web` Worker or the database is down, a
runtime role (`app_runtime`, which both Hyperdrive configs authenticate as) loses
`SELECT` on `pgmigrations` (the gate depends on that grant; see the dated
note in `docs/superpowers/specs/2026-09-02-least-privilege-db-role-design.md`
§4), or `HYPERDRIVE_FRESH` itself is misconfigured.

**To get unstuck, CireSnave temporarily removes the gate, not its
guarantee:**

1. In the Cloudflare dashboard, temporarily change the affected Worker's
   build command back to just `<the CURRENT build command>` — i.e. remove
   the `node ...check-migrations-applied.mjs &&` prefix added in "The
   one-time dashboard change" above. (Or, for a single urgent deploy, run
   `wrangler deploy` manually from a trusted machine instead of going through
   Workers Builds at all.)
2. Deploy the fix for whatever is actually broken (the api, Hyperdrive, the
   DB, or the grant).
3. Confirm `GET /health/schema?migration=<a known-applied name>` answers
   `200 {"applied":true}` again from production.
4. **Restore the gate** — put the `node ...check-migrations-applied.mjs &&`
   prefix back on the build command — and confirm the next build passes it.

The script itself still has, and must keep, **no bypass flag** — this
break-glass path is a human, dashboard-level action taken deliberately and
visibly, never something the script can be told to skip through an
environment variable or argument.

## Rollback

⚠️ **Not for security alerting:** a rollback of the api across Durable Object
migration `v4` is refused by Cloudflare. Use "Security alerting: turning it off
and rolling it back" above instead.

For everything else: a manual `wrangler rollback` (or the equivalent in the Cloudflare dashboard's
Deployments view) for the affected Worker. **The migration is never
auto-reverted** (design §3 step 3: node-pg-migrate's `down` is not generally
a safe automated action, and an additive migration left in place after a
code rollback is inert, not harmful).

**Automatic rollback (S15 b, ruled 2026-10-25).** After a push to `main` whose smoke check keeps failing, the `rollback` job in
`.github/workflows/prod-smoke.yml` runs `scripts/auto-rollback.sh`: both Workers back to their previous deployment (api first),
then a re-check and an issue. It does nothing until CireSnave creates the `production-rollback` Environment and token; what to
create, and every guard, is in `docs/superpowers/specs/2026-10-25-auto-rollback-design.md`. It stops, and leaves the rollback
to a person, when the push changed a `wrangler.jsonc` or `apps/web/cloudflare.config.ts` (the Durable Object case above).
`auto-rollback.sh` uses only the REST API, so `web` moving to `cf` changes nothing in it. If the token is ever suspected of
exposure, revoke it in the Cloudflare dashboard; the rollback is then the manual one above.

## Current order constraint

Production migrations apply in numeric order. **0001-0025, 0027 and 0029-0032 were
applied** when this section was written (0026 and 0028 are unused numbers: PR 3's
migration was renumbered from 0026 to 0033 after 0027 and 0029-0032 landed), and
0033 (`security_ref_resolved`) was then the only one still to apply, before the
PR 3 deploy. Migrations 0033-0038 now exist on `main`; this repository does not
record which are applied to production, so read `GET /health/schema` before a
deploy. Do not apply a later migration before an earlier one has landed.

## Adding a cross-script binding (web → an api Durable Object)

Workers Builds builds and deploys **both** Workers in parallel on every push to
`main`; nothing orders `api` before `web`. A web binding with `script_name:
"thinkersjournal-api"` points at a Durable Object class that must already be
**deployed** on the api Worker, i.e. after the api's DO migration that adds it.
So a change that **adds** such a binding needs one of:

1. **Two pushes:** first the api change (the class and its migration), then, once
   "Workers Builds: thinkersjournal-api" is green, the web change with the binding.
2. **One push and a retry:** if "Workers Builds: thinkersjournal-web" fails
   while the api build succeeds, read that build's log in the dashboard. If it
   names the missing class or script, use **Retry build** on the web build once
   the api build is green.

Until the web retry succeeds, production keeps serving the **previous** web
version (the failed build never deploys), and the smoke check still passes.
Seen on 15213d7 (#157): the api build succeeded and the web build failed 5 s
earlier, while `SecurityCounterDO` had not yet been deployed. The next push
(3db31a4, #158) rebuilt both Workers with the class already live, and the web
build succeeded. That is consistent with this ordering race. The build log was
not read, so it is not proven.