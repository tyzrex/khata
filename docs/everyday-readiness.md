# Khata everyday use and security review

## Implementation and verification

The changes below were tested locally with synthetic data on 25 December 2026. The original findings follow as a historical record.

| Area | Result |
| --- | --- |
| Money | Linked partial refunds, serialized concurrent credits, checked foreign exchange rounding and separated refunds from earnings. A stale edit or invalid bulk selection rolls back the batch. Verified JSON budget spreads and currency protection. |
| CSV | Stable per-account identifiers and bank transaction IDs where available. Imported rows retain corrections. The preview shows duplicates and lets you change a line to or from a transfer. Each statement contributes one side. |
| Planning | Counted repeat payments through payday and excluded future cash flows. A repeated REST shift submission returned the original shift. Two dates submitted out of order produced two correct rows. |
| Restore | Refused occupied destinations. A 4,814,288-byte test export uploaded as 505,783 bytes of gzip and restored 3,001 transactions and 6,002 postings. The administrative command also restored the file. A populated migration linked the old refund and retained four journal postings. |
| Authentication | Tested sign-up, authenticator enrollment, password challenge, recovery-code sign-in, session revocation and recent-login limits. An expired freshness window blocked key creation and export. A revoked session returned 401. |
| Privacy | Tested account switching, masked quick log, undo and sample navigation in a 390 by 844 browser. A private preset stayed with the original user. Addressed invitations require verification. Tutor requests can use one selected provider account. |
| Automation | Audited REST and MCP writes. New keys default to 30 days and read-only access. Concurrent limit tests admitted exactly three of ten requests for a budget of three. |
| Local checks | Production and service worker builds, lint and type checking passed. The default suite reported 296 passes including the database placeholder. PostgreSQL suites passed 21 collaboration, 5 MCP and 6 everyday regression cases. The dependency audit found no advisories in 789 packages. |

### Deployment and remaining work

1. Back up the database, apply migrations 0028 and 0029 and verify the production environment and email sender before rollout. Test real mail, Google sign-in, push notifications, provider rotation and a timed database recovery in staging. Local tests used no live providers.
2. Check old bank lines and refunds against statements. The migration leaves historical amounts alone. Statements lacking stable IDs use a line fingerprint and occurrence number, so review overlapping exports carefully. Keep shared books in a common currency until cross-currency settlement is designed.
3. The app still needs a connection for writes. The ledger displays older days on demand and startup reuses the loaded transactions, but the client still receives the full history. Measure larger books and add server pagination and on-demand receipt retrieval before large-scale use.
4. Backups have a 50,000-row limit per table. Keep scheduled database snapshots outside Khata. Test restoration into an isolated environment. The new GitHub workflow runs on push and pull request. The browser checks were manual.

## Original review at commit `60d5367`

The sections below describe the earlier build. Their failures and recommendations refer to that revision.

## What I verified

| Check | Result |
| --- | --- |
| Build, TypeScript, service worker and lint | Passed in a clean copy without the project's environment file |
| Default Bun suite | 292 passed. One passing placeholder represents the skipped PostgreSQL collaboration suite. |
| Collaboration suite on disposable PostgreSQL 17 | 20 passed, 1 failed. Member edit and delete restrictions, version conflicts and leaving groups passed. |
| MCP integration on the same local server | 4 passed, 1 failed. All 5 passed in a temporary copy using a distinct test account name. |
| Browser | Created two accounts, saved and edited an entry, tried Quick log, masking, region settings, sign-out, sample data and group and friend details. All 12 main sections opened at 390 × 844 without page-level horizontal overflow. |
| Additional database checks | Tested CSV and JSON imports, refunds, backup and reset, weekly bills, shifts and backup sizes up to 3,000 transactions. |

These are local results. Live hosting, production configuration, database recovery, Google sign-in, email delivery, actual push notifications, payments and paid AI calls remain unverified. A page opening successfully only establishes that it rendered. This review did not exercise every route or certify security.

## Fix before relying on balances or backups

### 1. Protect existing data during restore

**Reproduced.** A destination with one unposted shift and one pantry item passed the empty-book check. Restore succeeded and both records disappeared. The check also omits student profiles, savings goals, basket items and product aliases before deleting them. Custom zero-balance accounts and categories can be replaced. A USD backup restored into a fresh EUR book retained EUR as the reporting currency.

**Change** — Check every affected table inside the transaction. Distinguish untouched defaults from user edits. Return a preview of conflicts and refuse destructive replacements. Include base currency, locale and timezone in a versioned backup. Define how to handle older backups with unknown base currency. Document the treatment of shared comments, which are missing from the owned-book backup.

**Pass when** — Any occupied destination keeps every row on refusal. A fresh restore preserves balances, budget allocations, region settings and linked records. Compare a restored book against the source before declaring success.

See [restore checks and deletions](../src/db/backup.ts#L268), [backup tables](../src/lib/backup-schema.ts) and [preview](../src/components/backup-card.tsx#L88).

### 2. Make downloaded backups usable

**Reproduced.** A test book with 3,000 simple transactions produced a 4,786,701-byte formatted download. The picker rejects files over 4,000,000 bytes. Compact JSON took 3,476,110 bytes. Receipt details and revisions will change these figures. Resetting a previously used book also left journal history that blocked restoring its backup.

**Change** — Export compact JSON, show whether the download fits the restore path, and provide a tested large-book restore workflow. Preserve journal integrity. Explain that resetting activity does not prepare a book for restore. Offer a recoverable snapshot before reset and show counts for everything affected, including work shifts, savings goals, recurring bills and shared records.

See [download and picker](../src/components/backup-card.tsx#L18), [server limit](../src/app/api/backup/route.ts#L20), [reset](../src/db/reset-book.ts) and [confirmation](../src/components/settings-view.tsx#L307).

### 3. Prevent bank imports from moving or hiding purchases

**Reproduced.** Two identical €8 REWE lines from the same bank format, one in Girokonto and one in Tagesgeld, left one €8 row in Tagesgeld. The second import updated the first. A “PayPal *Spotify” purchase became an internal transfer because PayPal was an account name.

**Change** — Scope each CSV identifier to a stable account ID and use the bank's transaction ID when available. Handle old identifiers explicitly to prevent duplicates after rollout. Preview new, changed and ambiguous rows. Ask for confirmation before reclassifying a purchase as a transfer. Match both sides of transfers when importing two statements. Surface the 500-row and request-size limits before submission.

**Pass when** — Two accounts retain two independent purchases. Re-importing either statement adds zero duplicates and preserves manual corrections. Importing both legs of a transfer leaves total holdings unchanged.

See [CSV matching](../src/lib/bank-csv.ts#L213), [account selection](../src/components/bank-import-card.tsx#L67), [database write](../src/db/ledger.ts#L310) and [row cap](../src/lib/schemas.ts#L458).

### 4. Enforce the remaining refundable amount

**Reproduced.** A $120 purchase accepted two $80 refunds. The ledger recorded $160 of credits. Each request compares against the original amount independently. The browser and REST refund routes lack a stable retry key.

**Change** — Link credits to the original purchase using a database reference. Lock that purchase while checking the remaining refundable amount and saving the credit. Make retries return the same result. Show the remaining amount in the dialog and distinguish refunds from earned income in reports.

**Pass when** — After an $80 credit only $40 remains refundable, including concurrent submissions. A retry of the first request leaves exactly one credit. Cover partial refunds in foreign currency.

See [refund logic](../src/db/ledger.ts#L227), [browser route](../src/app/api/transactions/%5Bid%5D/refund/route.ts) and [period summaries](../src/lib/period.ts#L76).

### 5. Keep historical currency and budget allocations accurate

**Reproduced.** Switching the base currency from EUR to USD changed €122.50 of historical spending to $122.50 without conversion. Editing a purchase from one month to three reopened as one month. A three-month entry also reverted to one month after a ledger JSON export and import.

**Change** — Let users choose the base currency during setup and lock it once monetary records exist until a migration can preserve historical values. Keep display locale independent. Define the settlement currency of each shared book. Save `budgetMonths` on edits and validate it on import. Preserve receipt details on re-import. Reject stale or missing personal-entry edits instead of reporting success with a null transaction.

**Pass when** — A $120 purchase spread across three months counts as $40 per month after single edit, bulk edit, reload and round trip. Changing a locale never changes the monetary unit.

See [preferences](../src/db/book-preferences.ts#L22), [settings](../src/components/settings-view.tsx#L165), [edit](../src/db/ledger.ts#L134), [import schema](../src/lib/schemas.ts#L132) and [PATCH response](../src/app/api/transactions/%5Bid%5D/route.ts#L11).

### 6. Correct the spending forecast

**Reproduced in the agent service.** On 25 December, a weekly €20 bill starting 26 December with a 22 January payout reserved €20. Four payments fall before payout, totalling €80. The browser uses the same one-payment calculation. Both paths also include future ledger entries in liquid balances and identify blocked accounts by matching their names.

**Change** — Share one forecast function between the app and agents. Expand each schedule through the cutoff, exclude future credits from cash available today and let users mark funds as restricted. Show the dated items behind the forecast.

See [browser](../src/components/finance-view.tsx#L320), [agent](../src/server/services/agent/student.ts#L71) and [schedule logic](../src/lib/finance.ts#L10).

## Security and privacy

### Confirmed in the browser

- **Account switching exposes personal presets.** After sign-out, a second account using the same browser saw the first account's custom preset label and amount once its dashboard had entries. I did not see the first account's ledger rows in the second account. Presets store merchant, account and category in a single browser-wide key. Store personal presets per user, clear legacy unscoped data on upgrade and clear sensitive local state on sign-out. Review cached grocery translations and saved monthly costs at the same time. Test account switching in one tab and two tabs. See [presets](../src/components/quick-log-bar.tsx#L23), [translations](../src/components/groceries-view.tsx#L230) and [sign-out](../src/components/app-frame.tsx#L51).
- **Hide balances misses confirmations.** With masking on, the Coffee quick action displayed the amount in its success message. Use the masked formatter in all messages, tooltips and accessible labels. See [Quick log](../src/components/quick-log-bar.tsx#L170).

### Findings from code and configuration

1. **Verify email ownership for addressed invitations.** The public preview includes the recipient's full email. Acceptance checks the account's email string without reading its verified status. A valid invite token is still required. Mask the address in public previews, require a verified match for addressed links and make general links an explicit choice. Show when accepting also opens an existing direct book. See [invite lookup and acceptance](../src/db/invites.ts#L125) and [automatic link creation](../src/components/invite-dialog.tsx#L160).
2. **Protect recovery and destructive operations.** Enable session revocation on password reset and offer it on password change. Check the current database session and require recent authentication before reset, full export, restore or key creation. The current book reset uses a confirmation constant supplied by the UI. A cached session can remain valid for up to 60 seconds after revocation. Test with two sessions and verify that the revoked one immediately loses access to sensitive actions. See [auth configuration](../src/server/auth.ts#L48), [session checks](../src/server/session.ts#L12), [Better Auth reset options](https://better-auth.com/docs/reference/options), [cookie cache guidance](https://better-auth.com/docs/concepts/session-management) and [OWASP reauthentication guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html#require-re-authentication-for-sensitive-features).
3. **Reduce automation exposure.** The key form defaults to write access without expiry. Prefer read-only and an explicit lifetime. Recent agent actions record MCP operations, while REST v1 calls lack equivalent history. Record both transports with key ID, action, result and time. Exclude secrets, receipt content and financial notes from logs. Use shared rate counters for multiple server instances. See [key defaults](../src/components/api-keys-card.tsx#L55), [MCP history](../src/server/mcp/runtime.ts#L186) and [in-memory limits](../src/server/request-guard.ts#L83).
4. **Clarify AI data sharing.** The grocery tutor sends spending summaries, product and store details, pantry and basket context. Enabled providers can rotate or receive a retry. Show the data categories and eligible providers before sending, allow one-provider selection and provide a clear-local-data option. Verify delivery failure and timeout behavior with test providers. See [tutor](../src/app/api/groceries/tutor/route.ts), [provider selection](../src/server/services/receipt-reader.ts#L82) and [settings](../src/components/receipt-reader-card.tsx#L101).

**Existing safeguards worth keeping** include session checks in route handlers, explicit group permissions, scoped and hashed agent keys, encrypted receipt credentials, origin checks, database-backed journal tests and a service worker that avoids caching private pages or API responses.

### Dependency audit

`bun audit` reported **7 advisories** across the locked tree on the review date. The two high ratings are conditional. Khata's configured plugins do not include the [Better Auth phone-number plugin](https://github.com/advisories/GHSA-q747-mqgr-4gh7). The [cross-spawn advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f) concerns Windows command execution. Neither rating establishes compromise of this deployment.

Update Better Auth from 1.7.7 to a patched compatible release at least 1.7.16 and cross-spawn from 7.1.0 to at least 7.1.1 on that branch. Resolve the remaining semver, postcss-selector-parser, Hono and minimatch advisories through their parent packages. Re-run the audit, production build and database suites. Replace the dated clean-audit claim in the README with automated checks.

## Make the daily workflow easier

| Priority | What gets in the way | Recommended change |
| --- | --- | --- |
| 1 | New books assume particular German accounts, categories and campus purchases. The sample book put activity in September and October while December showed zero spending. | Ask for currency, timezone, opening balances and preferred payment account. Keep examples in a separate demo or open their actual date range. |
| 2 | Quick log can silently fall back to the first category or account. Bulk changes run sequentially with a refresh after each item. | Show the target account, require replacement of missing choices, add undo, and commit bulk actions as one batch with an explicit result. |
| 3 | The student job service returned a 23 December shift after I added a 20 December shift. It selects the latest by date. Summaries also use only the latest 400 shifts. | Return the inserted row by ID, support retries and compute totals for the requested period independently of list pagination. See [agent response](../src/server/services/agent/student.ts#L161) and [shift query](../src/db/finance.ts#L40). |
| 4 | The editable job cap defaults to €556 in several places. | Label personal targets separately from legal thresholds. If intended as a German Minijob reference, the 2026 regular monthly average is €603 and individual months can vary under the [Minijob-Zentrale guidance](https://www.minijob-zentrale.de/DE/meta/faq-bereich/lohn/18_mehr_als_556euro_verdienen/faq_18_mehr_als_603_euro_verdienen). Use dated defaults and preserve intentional overrides. |
| 5 | The [initial data load](../src/server/initial-data.ts#L27) reads the entire ledger and shared history. The summary reads transactions again. A weak connection makes retries hard to interpret. | Load summaries separately, paginate older entries, fetch receipt details on demand and show pending, saved or failed status. Keep private offline storage opt-in. Measure on a phone with several years of entries. |

## Release checks

- Make a disposable PostgreSQL instance part of CI. Apply migrations, set `KHATA_TEST_DATABASE_URL` to that instance, then run `bun run test:db` and `bun run test:mcp:db` alongside the default tests, lint, build and dependency audit.
- Fix the [MCP fixture](../scripts/mcp-db.test.ts#L193) that creates the already seeded Cash account. Decide whether groups accept custom labels. The [collaboration test](../src/db/shares-permissions.test.ts#L387) expects rejection while the [current schema](../src/lib/share-schemas.ts#L64) explicitly permits custom text. Test separately that personal categories stay private.
- Automate the reproduced cases above. Include a restore drill into a fresh database and a mobile browser test covering sign-up, expense entry, edit, split, settlement, sign-out and a different account signing in.
- Before wider use, verify deployment secrets and origins, reset-email delivery, provider key rotation, redacted error logs, database backups and a timed recovery exercise in staging.
