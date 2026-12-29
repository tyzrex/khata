# Khata

A personal ledger for income, expenses, budgets, groceries and shared bills. Choose your base currency and time zone in Settings before entering opening balances. It runs as a Next.js app, stores entries in Neon Postgres, and installs as a progressive web app. There is no Gmail connection in this repo. A daily routine can POST JSON. CSV imports preserve existing entries and their manual corrections.

## Upgrade an existing installation

Take a database snapshot and run `bun install --frozen-lockfile` and `bun run db:migrate` before starting the new version. Migration 0028 adds shared rate limits, links recognizable old refunds and changes the default monthly earnings target for new profiles. Migration 0029 enables optional two-step sign-in. Existing API keys, personal targets and previously recorded amounts remain unchanged. Review legacy CSV transfers and excess refunds against your statements.

Password users can enable an authenticator under **Settings → Account & security**. Save the single-use recovery codes privately before confirming setup. Google sign-in uses Google's security settings. Changing or resetting a password revokes other sessions. Exporting, restoring, resetting activity and creating API keys require a sign-in within the previous 15 minutes. Sign out and sign back in to renew that window. API requests check the live database session. A signed-in page may still show cached data briefly.

Configure your trusted origin, forwarding proxy and email sender in production. Test verification and recovery email delivery with a staging account. Keep `BETTER_AUTH_SECRET` stable and backed up separately from the database. Browser data such as presets is scoped to the user. On a shared computer, use **Settings → Account & security → Clear saved browser data** to remove drafts and older unassigned data.

The Home report estimates money available through your next recorded payday. It uses recorded balances, upcoming bills, savings reserves, and open split debts. Check older statement balances before relying on the estimate.

CSV imports can link booked lines to existing entries after you confirm a match. The link leaves the original entry, notes, receipts, and splits intact. Migration `0030_statement_matches` adds the statement references. The Review page gathers unchecked imports, possible duplicates, bill dates, and changes in recurring charges.

The entry form restores unfinished new entries within the same tab. AI drafting is optional and sends only the description and available account and category labels to the selected provider. You can edit the resulting form before saving it.

See the [readiness review](docs/everyday-readiness.md) for what was tested and remaining deployment checks.

## Run locally

This project uses [Bun](https://bun.sh) (1.4+) as its package manager and script runner. Node 20.9+ is still needed because Next.js builds and serves under Node.

```bash
bun install
cp .env.example .env.local
# paste your Neon URLs into .env.local
bun run db:migrate
bun run db:seed
bun run dev
```

Open [http://127.0.0.1:3847](http://127.0.0.1:3847).

`bun run db:seed` loads `seed/week-of-2026-10-05.json`. For the week of 5–11 October 2026 that file is **NPR 820 spent** and **NPR 3,600 credited** (income 1,600 + the NIMB transfer 2,000). Running the seed again updates those rows instead of duplicating them.

`bun run test` checks that week math without a database.

## Neon

1. Create a project in the [Neon console](https://console.neon.tech). The database is Lakebase Postgres.
2. Open **Connect** and copy both strings:
   - **Pooled** (hostname contains `-pooler`) → `DATABASE_URL`. The app uses this.
   - **Direct** (no `-pooler`) → `DATABASE_URL_UNPOOLED`. Drizzle migrations use this. A pooled connection can fail mid-migration with prepared-statement errors.
3. Put them in `.env.local` for your machine, and in the Vercel project for production. Do not commit either file. `.env.example` only has placeholders.

Apply the schema:

```bash
bun run db:migrate
```

That runs the SQL in `drizzle/`. Generate a new migration after a schema change with `bun run db:generate`, then migrate again.

To start over from nothing with two connected accounts — everything in every table
is deleted first, so only point this at a database you are testing against:

```bash
bun run db:reset-demo -- http://localhost:3847
```

It signs both accounts in through the real API rather than writing rows, so what
you get is exactly what a sign-up produces.

Optional sample data, once `DATABASE_URL` is set:

```bash
bun run db:seed
```

The seed script falls back to `DATABASE_URL_UNPOOLED` if `DATABASE_URL` is empty.

## Accounts

Khata uses [Better Auth](https://www.better-auth.com). Email and password work without an email provider; password reset and email-change links need one (`RESEND_API_KEY`). Google is optional until the client id and secret are set. There is no shared passcode.

Sessions are httpOnly cookies (`better-auth.session_token`, prefixed `__Secure-` on HTTPS), `SameSite=Lax`, and `Secure` in production. Better Auth checks the request origin on sign-in and sign-up. The signed cookie cache lasts five minutes so most page loads skip a database read. A route still calls `getSession` before it reads the ledger.

Every ledger and share row stores `user_id`. Queries only return the signed-in account. `bun run db:seed` writes rows with a null owner; the first account that signs in adopts those rows. A second account gets its own empty book. The sample week uses stable ids, so only one account can hold that sample.

**Settings → Your details / Password / Signed-in devices / Delete this account** covers managing the account. Name changes are immediate. Changing the email sends a confirmation link to the new address and nothing moves until it is clicked, so the sender must be a real domain — `INVITE_FROM_EMAIL`, not the `onboarding@resend.dev` sandbox. Deleting never happens in one step: Better Auth's `sendDeleteAccountVerification` short-circuits the immediate delete, so every deletion is confirmed by a link emailed to the address on the account. The password field in that dialog is an identity pre-check, and it is skipped for a Google-only account. The link's callback runs `beforeDelete`, which clears `settlements` and `shared_expenses` first: those hold `ON DELETE RESTRICT` references to `people`, and RESTRICT is checked as each row goes, so leaving them to the cascade from `user.id` can fail outright.

**Forgot password** is wired up at `/reset-password`, also linked from the sign-in screen. It emails a single-use link that expires in an hour; opening it lands back on `/reset-password?token=…`, which asks for the new password. Requests are rate limited to 5 per five minutes per address so this cannot be used to flood someone's inbox, and the response never says whether the address exists. Like every other email here it needs `RESEND_API_KEY` and a real `INVITE_FROM_EMAIL` — with no key the request still succeeds, the link is never sent, and the server logs why. A Google-only account has no password to reset: sign in with Google instead (Google is a trusted provider for account linking).

Migration `0008_auth_timestamps_timezone` moves Better Auth's timestamp columns to `timestamptz`. The app runs in Asia/Kathmandu while the database is UTC, so a naive column stored local wall clock and Node read it back as UTC — expiry checks drifted by the offset, and a session list would show sessions that had already expired. Existing rows are reinterpreted in the database session's time zone; session lifetimes are 30 days, so nothing is revoked by the change.

## Deploy on Vercel

`vercel.json` sets the install command to `bun install --frozen-lockfile` and the build command to `bun run build`. That runs Next.js and then Serwist, which writes `public/sw.js`. Vercel’s default Next.js command is only `next build`, so leave this override in place or the service worker will be missing. Migrations are not part of the build. A deploy can succeed before the database exists; the app will answer 503 until the tables are there.

In the Vercel project, set:

| Name | Required | Where it comes from |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Neon **pooled** string, hostname contains `-pooler` |
| `DATABASE_URL_UNPOOLED` | Yes, for migrations | Neon **direct** string, no `-pooler` |
| `BETTER_AUTH_SECRET` | Yes | `openssl rand -base64 32`. At least 32 characters. |
| `BETTER_AUTH_URL` | Production and local | Canonical origin, no trailing slash. Leave **unset** on Vercel Preview. |
| `GOOGLE_CLIENT_ID` | For Google sign-in | Google Cloud OAuth web client |
| `GOOGLE_CLIENT_SECRET` | For Google sign-in | Same client |

Do not commit those values. `.env.example` is placeholders only. `.env.local` is gitignored.

Node 20.9 or newer. The app uses `node-postgres`. On Vercel Fluid, `attachDatabasePool` closes idle connections before the function suspends.

Apply the schema from a machine that has the Neon URLs. A variable already in the shell wins over `.env.local`, so a local file does not point this at the wrong database:

```bash
DATABASE_URL_UNPOOLED='postgresql://USER:PASSWORD@ep-example.region.aws.neon.tech/neondb?sslmode=require' bun run db:migrate
DATABASE_URL='postgresql://USER:PASSWORD@ep-example-pooler.region.aws.neon.tech/neondb?sslmode=require' bun run db:seed
```

`db:migrate` applies `drizzle/0000_pink_husk.sql` (categories, transactions), `drizzle/0001_share_book.sql` (people, groups, splits, settlements), and `drizzle/0002_sparkling_colonel_america.sql` (Better Auth tables, plus `user_id` on the ledger). `db:seed` is idempotent: bank rows upsert on `externalId`, and the sample share book upserts on its stable ids. Those seeded rows stay unowned until the first sign-in claims them.

There is no Neon URL in this workspace. The commands above are what to run once you paste yours. A local Postgres URL in `.env.local` is only for development.

## Google sign-in

1. Open [Google Cloud Console](https://console.cloud.google.com/) → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
2. Authorized JavaScript origins:
   - `http://127.0.0.1:3847`
   - `http://localhost:3847`
   - `https://YOUR_PRODUCTION_DOMAIN`
3. Authorized redirect URIs (Better Auth’s callback):
   - `http://127.0.0.1:3847/api/auth/callback/google`
   - `http://localhost:3847/api/auth/callback/google`
   - `https://YOUR_PRODUCTION_DOMAIN/api/auth/callback/google`
4. Copy the client id and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` locally and on Vercel. Restart `bun run dev` after changing `.env.local`.
5. Set `BETTER_AUTH_URL` to the origin you actually open. Locally that is `http://127.0.0.1:3847` if you follow the link above. A mismatch here makes Google’s redirect fail.
6. Preview deployments each have their own host. Leave `BETTER_AUTH_URL` empty on the Preview environment. Add that preview origin and `https://<preview-host>/api/auth/callback/google` in Google Cloud if you need Google on that URL, or use a stable branch alias.

Email and password do not use Google. The Google button stays hidden until both client variables are set.

Vercel’s own deployment protection (team SSO) is separate. Once this app has accounts, you can turn that protection off for visitors who are not on the Vercel team. The ledger still requires a Khata session.

Install Khata from the browser once it is served over HTTPS (or localhost). The manifest, icons, and service worker are part of the production build. API calls are not cached, so an offline open shows the shell and asks for the network before it invents a balance.

### Push notifications

Khata sends a web push when someone shares an expense or records a settlement in a book you are part of. Generate a VAPID key pair once and put it in `.env.local` locally and in the Vercel project for production:

```bash
bun run vapid:generate   # prints a public/private pair
```

Set all three of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https://` contact). The public key reaches the browser; the private key signs every send and must never be committed. If any of the three is missing the app still runs, but the Settings card says the notification service is not configured and nothing is ever sent.

People turn notifications on per browser under **Settings → Notifications**, alongside three account-wide preferences: shared expenses, settlements, and whether to include amounts. Amounts are off by default so a lock screen does not show what someone owes. `POST /api/push/test` sends a test to the caller's own subscriptions, rate limited to 5 an hour.

Two things follow from push being per browser and the endpoint being unique per subscription:

- A browser can only be registered to one account. Signing in as somebody else moves that endpoint, which is why signing out detaches it first — the next person on a shared device does not inherit the previous one's notifications.
- A subscription row is removed automatically when the push service reports it gone (404/410), and after repeated permanent failures. The Settings card offers "Register this browser" if the browser holds a subscription the account no longer owns.

Push only works against a production build over HTTPS. `bun run dev` disables the service worker, and the client refuses to subscribe there; use `bun run build && bun run start`, or a preview deployment. Delivery is fire-and-forget: a push that fails never turns a committed expense or settlement into an error.

### The in-app feed

The bell polls `GET /api/notifications` once a minute (plus on window focus). When the poll returns ids this tab has not seen before, the share book and ledger go along with it — a shared write moves balances as well as adding a feed row, so an open tab would otherwise sit on numbers that stopped being true.

## Daily JSON import

`POST /api/import` accepts either shape:

```json
{ "transactions": [ /* rows */ ] }
```

```json
[ /* rows */ ]
```

Each row:

| Field | Notes |
| --- | --- |
| `externalId` | Stable id, unique. A Gmail message id works. Re-importing the same id updates the row. |
| `date` | `YYYY-MM-DD` |
| `type` | `expense`, `income`, or `transfer` |
| `amount` | Positive number. Nepalese rupees. Omit it when the row is foreign and carries `foreignAmount` + `fxRate`. |
| `currency` | Optional. `NPR` (the default) or the three-letter code the entry was really made in. |
| `foreignAmount`, `fxRate` | Optional, and only together. The amount in `currency` and NPR per one unit of it. The stored NPR value is `foreignAmount × fxRate`. |
| `category` | Free text. Unknown names are created. |
| `merchant` | Description shown in the ledger |
| `account` | One of the caller's own accounts. `GET /api/v1/context` lists them; names match case-insensitively and an unknown name is rejected. |
| `note` | Optional |
| `source` | Optional. Defaults to `gmail` |

Example:

```bash
curl -X POST "$APP_URL/api/import" \
  -H "content-type: application/json" \
  -H "authorization: Bearer $KHATA_SESSION_TOKEN" \
  -d @seed/week-of-2026-10-05.json
```

`KHATA_SESSION_TOKEN` is the `better-auth.session_token` cookie from a signed-in browser (devtools → Application → Cookies). The same value can be sent as that cookie instead of a bearer token. The import is stored on that account.

The response is `{ "created": 0, "updated": 6, "invalid": [] }` after a second run of the sample week.

`GET /api/export` downloads the same shape as `{ "transactions": [ ... ] }`. The Sync screen also has a one-click download.

**Export is ledger-only.** It carries your bank and cash lines (the `transactions` list) and nothing else. Friends, groups, shared expenses and payments, categories (their colours and order) and accounts are not included, and importing a file recreates categories and accounts from the entries that name them, with default colours. Do not treat an export as a full backup.

Dashboard income excludes transfers and linked repayments. In the cash-paid view, the sample week shows NPR 820 spent and NPR 1,600 income, giving a net of NPR 780. The “Your share” view replaces linked shared charges with your own share and includes your shares of bills paid by others.

The NIMB line is a transfer: “LAW/NIBL transfer”. The share book records Sameer’s settlement as NPR 2,018 and links it to that bank credit of NPR 2,000. The NPR 18 gap stays on the bank line.

### Money in another currency

Every stored amount is NPR — that is the only figure summaries, balances and splits ever read. An entry can still record what it really was: pick a currency in the entry dialog (or send `currency` with `foreignAmount` and `fxRate` on the API) and the NPR value is computed from the two, while the ledger row keeps the original, e.g. `$20 @ 134.25`. The dialog shows the converted figure live before you save.

Rates are never looked up — you type them, so nothing here depends on a rates API and no historical total silently changes later. The column holds six decimals, and `manualTransactionSchema` refuses a foreign row that is missing either half, so a rate can never be stored without the amount it belongs to. Switching the dialog back to NPR drops both fields instead of leaving them behind. Shared expenses are always NPR.

## Friends, groups, and settling

People, groups, shared expenses, and settlements live in their own tables. Cash-paid reporting uses bank/cash expense entries; personal spending uses your shares of shared expenses. Link the bank lines to shared entries to avoid duplicates. Linked repayments are excluded from income and spending.

- Equal, exact, shares, and percent splits. Amounts are stored in paisa so a split always adds up to the total.
- Balances are per person: you owe, you are owed, and what other people owe each other. A simplified list shows the fewest payments with the same nets.
- Shared expenses record who added and last edited them, keep prior revisions, and reject stale edits instead of silently overwriting someone else's change. Group owners can correct any entry; members can only change entries they created.
- Settlements can be edited, are protected by the same owner-or-creator rule, and can point at one bank transaction. Cine Mark is linked to the two Nabil charges the same way, without merging those charges into the share total.
- Members can leave a joined group once their balances are settled. Historical entries remain with the group.
- `bun run db:seed` and **Load sample week** load both the bank week and Biker Gang (You, Sameer, Anita, Rajan).

After the sample, you owe Anita NPR 2,000, Sameer owes you NPR 1,425, and Rajan owes you NPR 300.

## Inviting friends to a group

Friends sign up for their own Khata account and join your group as real members.

1. Open **Groups**, pick a group you own, and press **Invite**.
2. Optional: enter an email. That invite works once for a signed-in account that has verified that address. The invite page offers a verification email. Without an email, the link works for anyone who has it until it expires (7 days).
3. Optional: pick a name already in the group (for example a placeholder you added earlier). When the friend joins, that person is linked to their account, so past shares and balances carry over. Otherwise a new member is created from their account name.
4. Copy the link and send it. If `RESEND_API_KEY` is set, an email with the link is sent too.
5. The friend opens `/invite/<token>`, signs in or creates an account, and presses **Join**. They land on **Groups**.

Members see the group's expenses, balances, and members, and can add or edit shared expenses and record settlements inside that group. Each person's bank ledger stays private. Only the group owner can invite, rename, or change members. Group data is stored in the owner's book and shared with members through `group_user_access`. Removing a linked person from the owner's People list revokes that account's access.

Optional env vars: `RESEND_API_KEY` and `INVITE_FROM_EMAIL` (for example `Khata <invites@mail.your-domain.example>`). Without a key the invite link is still created and can be shared by hand.

### Keeping invites out of Promotions

Gmail files mail into Promotions mostly on sender reputation and on how the message looks. The code side is handled: each invite is sent as `"<Inviter> via Khata" <your address>`, with `Reply-To` set to the inviter, a plain-text part, a short HTML part with one link and no images, buttons, tracking or unsubscribe footer, and a unique `X-Entity-Ref-ID` so separate invites do not thread together.

The rest is DNS and cannot be fixed in code:

1. Do not send from `onboarding@resend.dev`. Verify your own domain in Resend, ideally a subdomain such as `mail.your-domain.example`, and add the SPF and DKIM records it gives you.
2. Add a DMARC record, for example `_dmarc.your-domain.example TXT "v=DMARC1; p=none; rua=mailto:dmarc@your-domain.example"`.
3. Keep invites on that subdomain only. Do not send newsletters or marketing from the same address.
4. New domains start with no reputation. The first invites can still land in Promotions or spam; replies and "Move to Primary" from recipients teach Gmail quickly.

Migration `0003_multi_user_invites` adds `group_invites`, `group_user_access`, and `people.linked_user_id`, and backfills owner rows for existing groups. Migration `0009_vengeful_magik` adds expense/settlement authorship, optimistic versions, and durable shared-expense revisions. Run `bun run db:migrate`.

## Pages

Each section is its own route, so links, the back button and bookmarks work:

| Route | What it shows |
| --- | --- |
| `/` | Dashboard. `?range=week\|month\|year\|all\|custom`, `?at=YYYY-MM-DD` to step to another period, `?from=&to=` for a custom range |
| `/ledger` | Every bank and cash entry. Filters live in the URL: `?q=`, `?type=expense\|income\|transfer`, `?category=`, `?from=`, `?to=` |
| `/friends`, `/friends/:id` | Friends and one friend's shared books |
| `/groups`, `/groups/:id` | Groups and one group's expenses and balances |
| `/balances`, `/activity` | Who owes whom; every shared expense and payment |
| `/categories`, `/sync`, `/settings` | Categories, JSON import and export, preferences |

Old `/?view=ledger` links redirect to the matching route. `?action=add` or `?action=split` on any page opens the entry or split dialog (the installed app's shortcuts use this).

The signed-in layout reads the session, paints the navigation, and reads the ledger and share book on the server in parallel while a skeleton of the requested page shows. Writes then update that data in place without a reload.

## API for bots and AI assistants

`/api/v1` lets a bot or assistant (a Telegram bot, a custom GPT, an MCP tool) act for one Khata user. It takes names instead of ids: "split 1200 with Sameer and Anita" becomes `POST /api/v1/expenses {"description":"Dinner","amount":1200,"splitWith":["Sameer","Anita"]}`.

1. In Khata, open **Settings → API keys** and create a key per bot. The full key (`khata_...`) is shown once; only a SHA-256 hash is stored.
2. Send it as `Authorization: Bearer khata_...` or `X-API-Key: khata_...`.
3. Point the bot at `/api/v1/openapi.json` (OpenAPI 3.1) or `/api/v1/llms.txt` (a short guide for a language model). Both, and the `/api/v1` index, are public.

Retries are safe on the writes that move money: send an `Idempotency-Key` header (or an `externalId` in the body) with `POST /expenses` and `POST /settlements`. The first request runs; sending the same key again returns the first answer with status 200 and does not add a second entry. Reusing a key for a different request is a 409. `POST /transactions` takes `externalId` the same way.

Every response is `{ ok: true, message, data }` or `{ ok: false, error, candidates? }`. `message` is a sentence the bot can read back. When a name matches more than one friend, the call fails with `candidates` so the bot asks instead of guessing. `POST /transactions` accepts an `externalId` so retries do not double-add. Writes are limited to 300 per user per hour.

| Endpoint | What it does |
| --- | --- |
| `GET /context` | Me, friends, groups, categories, accounts, today and balances. Call first |
| `GET/POST /transactions`, `GET/PATCH/DELETE /transactions/:id` | Personal ledger, with totals on search |
| `GET/POST /friends` | Friends with net balances; add by name |
| `GET/POST /groups`, `GET/PATCH /groups/:group` | Groups by id or name; rename, add or remove members |
| `GET/POST /expenses`, `GET/PATCH/DELETE /expenses/:id` | Shared expenses split equal, exact, by shares or percent |
| `GET/POST /settlements`, `GET/PATCH/DELETE /settlements/:id` | Record or remove a payment |
| `GET /balances` | Who owes whom, with ready-to-read sentences |

Revoking a key in Settings takes effect on the bot's next call. Keys cannot list or create other keys; that needs a signed-in session. Migration `0006_agent_api_keys` adds the `api_keys` table. Run `bun run db:migrate`.

## Native MCP and detailed receipts

Khata now provides `/api/mcp` (Streamable HTTP), plus `bun run mcp:stdio` for local clients. Create one API key per bot in Settings, choosing read-only, read/write or read/write/delete access and optional expiry. Tools include item-by-item split previews, expense/payment edits with version checks, stable retry IDs and per-bot activity history. Receipt details persist with shared expenses and appear in their dialog.

Run `bun run db:migrate` to apply migration `0015_robust_gideon`. Existing keys retain their previous permissions. New keys default to read-only access for 30 days. REST and MCP writes appear in the agent history. See [MCP setup and receipt examples](docs/mcp.md) for connection configuration, permissions and tests.

## Receipt scanning with your own key

Open **Settings → API & automation → Receipt reader**, choose Gemini, OpenAI or Anthropic, optionally override the model, and paste an API key. The key is encrypted with AES-256-GCM using `BETTER_AUTH_SECRET`, never returned to the browser, and only loaded when a scan is requested. Changing the model does not require re-entering the key; switching providers does.

In a personal expense or an itemized shared expense, **Take photo** opens the device camera where supported, while **Choose image** selects an existing picture. The photo is resized in the browser and sent to the selected provider for extraction. **Paste eBon / text** uses a free deterministic parser and needs no key. Khata does not store the raw photo or pasted text; saved personal expenses retain editable receipt line items. Later, **Split** can reuse those items in a shared expense: choose which items to share and who shares each one. Tax and tip are apportioned over the selected items. AI scans are limited to 30 per user per hour; pasted eBon parsing is only subject to a broad abuse cap.

Run `bun run db:migrate` to apply migration `0020_early_micromacro`, which adds `receipt_reader_configs`.

Run `bun run db:migrate` to apply migration `0022_curly_puck`, which adds receipt details to personal transactions.

## Other routes

- `GET/POST /api/transactions` and `PATCH/DELETE /api/transactions/:id`
- `GET/POST /api/categories` and `PATCH/DELETE /api/categories/:id`
- `GET /api/summary` — this week and this month in the book time zone. Credits include refunds and earned income excludes them.
- `POST /api/seed` — bank week plus the sample share book
- `GET /api/shares` — people, groups, balances, expenses, settlements
- `GET /api/notifications` — the in-app feed
- `POST /api/people`, `POST /api/groups`, `POST /api/shared-expenses`, `POST /api/settlements`

Default categories: Food, Transport, Parking, Entertainment, Shopping, Bills, Health, Transfer, Income, Other. They are editable. A category that still has entries cannot be deleted; rename it instead.

## Dependency security

Run `bun audit` to check the locked dependency tree. The `esbuild` override in
`package.json` keeps Drizzle Kit's legacy loader on the same patched version as
the build tooling instead of its vulnerable `0.18.x` dependency. After changing
this override, verify `bun run build` and Drizzle's TypeScript schema loading:

```bash
bunx drizzle-kit export --dialect postgresql --schema ./src/db/schema.ts > /tmp/khata-schema.sql
```

The [CI workflow](.github/workflows/check.yml) runs the dependency audit, lint, build, type check, unit tests and PostgreSQL integration suites. Next.js and its ESLint
configuration are pinned to 16.4.6; the lockfile also updates body-parser,
fast-uri, ip-address and undici. Zod is overridden to 4.6.7 or newer to cover
older v4 pins in Serwist and Vercel tooling; shadcn was updated to its Zod v4
release. Keep these overrides until upstream dependency ranges are patched.

## Account balances, journal and planning

Apply `drizzle/0016_cute_quicksilver.sql` with `bun run db:migrate` before running
this version. The migration backfills stable account IDs and a balanced journal
from existing entries. Existing single-account transfers retain their original
cash direction (incoming) and appear as unclassified transfers. Review those
entries to assign a source/destination or mark outgoing transfers; the migration
does not infer missing historical accounts.

- **Accounts** supports a signed opening balance: money held before the first
  recorded entry. Bank and cash balances include opening amounts and both sides
  of internal transfers. Opening amounts are not income.
- **New entry → Transfer** accepts a source and destination account. For external
  transfers, leave the destination empty and choose money received or sent.
  Internal transfers preserve total holdings and never become income or spending.
  JSON import/export, the agent API, and MCP use `destinationAccount` and
  `transferDirection` (`in` / `out`) with the same behavior.
- **Dashboard → Cash paid / Your share** separates bank expenses from personal
  consumption. Your share includes expenses in joined books; unlinked bank
  expenses remain visible, so link duplicate representations before using budgets.
- **Planning and reconciliation** (`/finance`) contains monthly AD budgets,
  recurring bill reminders, statement comparisons, possible duplicate warnings,
  review markers, linked-payment differences and the latest 50 journal events.
  Review markers clear when an entry's amount, date, type or accounts change.
- Recording a bill as paid creates one expense on its scheduled date and advances
  the due date atomically. Retries do not duplicate it. Monthly/yearly schedules
  retain the original day across shorter months. Reminders do not charge money
  or insert expenses automatically.

Database triggers append balanced debit/credit postings for bank movements,
opening balances and the owner's shared obligations. Edits append reversals or
adjustments; posted journals cannot be modified or extended after commit.
Shared entries are posted after their splits and bank links are complete. Linked
repayments reduce receivables/payables; discrepancies remain in an unmatched
clearing account and appear on the reconciliation screen. Joined-book balances
continue to come from the shared book; another member's bank information remains
private. Reconciliation is manual and does not fetch bank statements automatically.

The accounting test runs all migrations on embedded PostgreSQL (PGlite), then
checks backfills, balanced postings, shared obligations, repayment classification,
transfer edits/deletes, immutability, cross-user isolation, recurring bill retries,
backup restoration and user deletion. `bun run test` runs it without a database URL.
The existing collaboration tests still use `KHATA_TEST_DATABASE_URL`.

## Portable book backups

**Sync → Full book backup** downloads regional settings, accounts, categories,
transactions, owned friends and groups, comments, splits, settlements, expense
revisions, journal history, budgets, recurring bills, shifts, goals and grocery records.
Store this plain-text file in a private, encrypted location. Joined books are included as a readable archive. The existing
`/api/export` remains a ledger-only interchange format.

Restore previews the record counts and requires an empty book. It replaces default
accounts/categories and remaps all IDs inside one database transaction. Failed
validation or insertion rolls back the entire restore. It never overwrites an
existing book, grants group access, or restores login credentials, API keys,
invitations or device subscriptions. Restored owned groups are private copies;
invite friends again. Joined-book archives do not restore memberships. Legacy backups require you to select the original currency. Resetting activity keeps journal history and cannot prepare an account for restore.

The browser automatically compresses larger uploads. The limits are 4,000,000 bytes in transit and 32,000,000 bytes of decoded JSON. For larger version 2 files, a database administrator can restore into a newly created empty user with the intended `DATABASE_URL` configured.

```bash
bun scripts/restore-backup.ts <empty-user-id> <backup.json> --restore
```

Both paths enforce the same validation, including a 50,000-row cap per table. Keep provider-level snapshots for disaster recovery, especially for books approaching that limit. Check entry counts, account balances, refunds and journal totals after each drill.

Session-authenticated endpoints: `GET/POST /api/backup` and `GET/POST /api/finance`.
Financial journal triggers apply to every write path, including imports and MCP.

### Quick split and public bills

Open **Splits → Quick split** (also linked from the shared-expense form) to add names, enter or extract receipt items, choose who shares each item, and select who paid. Each item is divided equally between its selected people, with cents allocated exactly. Tax and tip can be added as an item. Check extracted receipt totals and discounts before sharing. Creating a public link saves a separate read-only snapshot; it does not add friends, ledger entries, or settlements. Anyone with the link can see the names and amounts without signing in. The owner can replace or revoke a link from Quick split; replacing invalidates the previous link. A restored backup includes the bill summary but does not reactivate its old public link: create a new link after restoring.

MCP provides `list_quick_splits`, `create_quick_split`, `renew_quick_split_link`, and `revoke_quick_split`. Creation and replacement return a relative path, to be combined with the Khata server origin. Public paths grant read access to anyone holding them. Mutations require the appropriate key scope and a stable `requestId` for retries.
