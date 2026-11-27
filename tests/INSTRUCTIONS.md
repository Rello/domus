<!--
SPDX-FileCopyrightText: 2026 Marcel Scherello
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Test Instructions

This project runs tests in containers for reproducibility.

## Prerequisites
- Docker daemon running locally

## Unit Tests (PHPUnit)
- Run full suite:
  - `./tests/run-unit.sh`

Notes:
- Default container image: `php-with-phpunit:latest`
- Override image if needed:
  - `PHPUNIT_IMAGE=my-image:tag ./tests/run-unit.sh`

GitHub Actions runs this same PHPUnit configuration and the browser wrapper on pull requests and pushes to `main`. These checks use fixtures; live Nextcloud checks remain separate.

## UI Tests (Playwright)
- The wrapper uses a versioned Chromium-only runtime and reuses the installed
  image when available, building it locally when missing.
- Both full Chromium and its headless shell are included; Firefox and WebKit are not.
- When changing the runtime, update the default image tag in the test wrapper
  and any build helpers to avoid stale images.
- `PLAYWRIGHT_IMAGE` can select a custom image. For a custom Playwright version,
  build with `--build-arg PLAYWRIGHT_VERSION=<version>` and use a distinct image tag.
- Run the modal/form, dashboard, unit-workspace, and process-detail behavioral regression suites: `./tests/run-playwright.sh`.
- Run contact filtering and renter deletion fixtures with `PLAYWRIGHT_TEST=contacts ./tests/run-playwright.sh`.
  These cover the single-tenancy deletion offer, cancellation, extra dependencies, server errors and ordinary contact deletion.
- Run only renter access fixtures with `PLAYWRIGHT_TEST=renter-access ./tests/run-playwright.sh`.
  These cover partner account linking, standard Guests creation, lost-response retries,
  account status, Personal visibility and narrow layout. They do not prove live email delivery.
- The wrapper builds `nextcloud-playwright:1.58.2-chromium-v1` when missing. Override with
  `PLAYWRIGHT_IMAGE` to use an existing compatible Playwright image.
- Tests load the actual JavaScript modules and CSS in Chromium, with fixture API
  responses. They do not require a Nextcloud login or write server records.
- The Team context fixture checks Personal and multiple Team choices after navigation refresh,
  two-tab contact saves after another tab changes the persisted selection, explicit switch/reload
  behavior, and tab-scoped headers on JSON requests and all document/image uploads.
- Booking/document regressions in `modal-changes` cover partial-save retries, nested
  document editing without competing booking drafts, file-source switching/reset,
  property-scoped allocation defaults, disclosure state, and keyboard file picking.
- Coverage includes changed/unchanged forms, dismissal paths, successful/failed
  saves, asynchronous defaults, document selections, nested dialogs, keyboard
  focus, dashboard due-date groups and creation shortcuts, unit section
  navigation, contextual actions, role safeguards, process completion and reopening,
  inline step descriptions, optional actions, cancellation, reload recovery, and narrow viewports. Renter preview coverage includes simulated selection, related tenancies, read-only documents, empty and failed loads, stale responses, and landlord controls. Live
  Nextcloud checks remain separate.

- Run the dedicated renter UI with `PLAYWRIGHT_TEST=renter-portal ./tests/run-playwright.sh`.
  This checks account-derived navigation, multiple Teams, contact correction submission,
  management context switches, revoked access, stale responses, and shared Activity lists/dialogs for correction decisions on renter and partner details. Backend portal tests
  cover field filtering, direct document delivery authorization and correction decisions.
  Browser fixtures do not prove live storage permissions or guest app allowlists.

The unit-workspace suite also checks year-closing account totals, advisory errors,
confirmation, reopening, load retries, stale responses, failed saves, and phone layout.

Run `PLAYWRIGHT_TEST=dialog-template ./tests/run-playwright.sh` for shared headers and persistent footers, native form validation and Enter submission, discard confirmations, focus restoration, and welcome navigation/completion at desktop and phone widths. Nextcloud file pickers retain their own dialogs.

## Welcome wizard screenshots
- Run `./tests/capture-wizard-screenshots.sh` with the local NC35 stack running.
- The script reads the local NC35 admin login from `nc35-app-1` and captures the
  current demo apartment, finance, tenancy, and dashboard views into
  `img/pictures/`. Set `DOMUS_USER` and `DOMUS_PASSWORD` to use another account,
  or `DOMUS_BASE_URL` to target another reachable instance.
- Keep the demo apartment picture available. The script fails if it cannot load
  the real Nextcloud preview instead of silently capturing the fallback icon.
- The finance crop uses the desktop layout and keeps the left two thirds of the yearly results table.
  The dashboard crop shows the full panel row and KPI tiles; other task groups
  are hidden only while that screenshot is taken.
- Set `DOMUS_PREVIEW_DIR=/work/tests/ui-artifacts` to save full wizard previews
  for visual review. This also checks that the two screenshots display at least
  300 pixels wide in the original wizard layout.

## License Compliance (REUSE)
- Run REUSE lint:
  - `./tests/run-reuse.sh`

Analytics coverage includes account filters, year/unit drilldowns with booking counts (including zero-net activity), separate property postings, latest-year defaults, direct parent/child booking totals,
property/unit scope, year and custom selection continuity, keyboard checkboxes,
narrow layout, empty scopes, retry, and obsolete request failures.

Maintainability regression coverage includes shared financial calculations and
calendar proration, strict financial input validation, tenancy classification,
batched enrichment, distribution/report agreement, and the API error contract.
Run `PLAYWRIGHT_TEST=view-lifecycle ./tests/run-playwright.sh` for delayed
success/failure responses, repeated rendering, and chart disposal, or
`PLAYWRIGHT_TEST=ui-reuse ./tests/run-playwright.sh` for reusable KPI types and
property/unit image editors. These suites also run in the full browser wrapper.

Run `PLAYWRIGHT_TEST=rules ./tests/run-playwright.sh` for ruleset editing and
preview, task reminder choices, deferred task visibility, reference-date entry,
retry, and phone layout. Process-detail tests cover the same reminder dialog for open
process steps. Reminder tests verify rescheduled deadlines, normal-list visibility of deferred tasks,
expiry, and process access boundaries. Task lifecycle tests cover expiry rechecks, rent changes,
completion/deletion, rule disabling, invalid dates, and unauthorized reminders. The PHP rule tests cover calendar thresholds,
unknown history, ownership boundaries, scope selection, duplicate-task prevention,
snooze expiry, resolution, and background ownership-context restoration.

Run `PLAYWRIGHT_TEST=routing ./tests/run-playwright.sh` for path-based deep links,
reload initialization, browser Back/Forward, encoded route
arguments, subdirectory installations, and renter navigation restrictions.

Portfolio performance coverage in `PLAYWRIGHT_TEST=analytics ./tests/run-playwright.sh`
includes the four summary metrics, cumulative acquisition costs, all-year trends and tables, scope filters, missing
acquisition costs, provisional years, phone layout, retry, and obsolete responses.
`PortfolioPerformanceTest` verifies shared finance formulas, weighted profitability,
annual rent proration, annual rent totals, continuous years, acquisition cost accumulation by purchase year with history/current-year fallbacks, and exclusion of out-of-scope units.

Run `PLAYWRIGHT_TEST=document-templates ./tests/run-playwright.sh` for utility-template assignment,
document/process/scope rows, keyboard add and per-row removal, failed saves, readable HTTP errors,
DOCX generation selection, missing/error states, explicit Markdown fallback, and narrow dialogs.
The PHP template tests cover split Word text runs, XML escaping, unknown variables, missing IBANs,
header/footer replacement, package preservation, actor file access and Personal/Team assignments.
These fixtures do not prove office-editor rendering or permissions for a second real Team user.

Run `PLAYWRIGHT_TEST=tax-report ./tests/run-playwright.sh` for the Tax declaration settings entry,
Wiso hierarchy and row order, fixed headers and row labels while scrolling, itemized booking texts and signed amounts, year-closing status,
year selection, retry, empty state, and phone layout.
The tax-report PHP tests cover Wiso amounts and control balance, separate tenant credits/payments, child accounts,
unit/property year closure, year-scoped booking descriptions, and exclusion of foreign units. Rent and prepayments use existing
tenancy proration; expense amounts use unit bookings.

Automatic booking assignment preview checks:
- Run `./tests/run-unit.sh --filter "BookingAssignment|AiDocumentValidation"` for strict JSON/evidence validation,
  missing/ambiguous periods, explicit zero, rejection of building totals as supported individual evidence, optional Assistant,
  scans, provider availability, inaccessible files and actor/unit/scope task binding.
- Run `PLAYWRIGHT_TEST=modal-changes ./tests/run-playwright.sh` for PDF uploads and
  Nextcloud selection, empty manual fields, retry/errors, preserved drafts, nested focus,
  late task creation cleanup, Team changes, opt-out, initial dropped PDFs and replacement of inferred units.
- Run `PLAYWRIGHT_TEST=renter-preview ./tests/run-playwright.sh` for the renamed
  Nextcloud Integration Check and the AI settings toggle.
- AI document validation is off by default. Enable it in Settings → Nextcloud Integration Check in the active
  Personal/Team context. Assistant, task processing and a text provider must be available.
  Selecting a PDF opens the preview automatically; there is no manual Test button.
  Building Management forms are excluded because their account model differs.
- Live model acceptance is separate: test the Hartmutstraße annual statement (2025,
  2000 = 1939.39, 2100 = 579.48), mixed actual/plan pages and columns,
  and exclusion of reserve contributions from operating costs. Normalizer
  fixtures do not establish model extraction accuracy. Use the configured provider
  and a Nextcloud taskprocessing worker; do not change global AI configuration.
- Compare booking and document-link counts before/after, check temporary file cleanup
  and discarded task IDs. The preview only creates core taskprocessing tasks and
  temporary upload files; it must never save a booking or document link.

For newly added routes, verify the exact user-facing hostname. Nextcloud caches route
collections by hostname; a successful test through host.docker.internal does not prove
that an older localhost route cache contains the endpoint. Refresh the local web-server
cache after route changes before checking the user-facing URL.

Temporary preview timing diagnostics are opt-in via the Domus app configuration key
`bookingPreviewTraceUntil` (Unix expiry timestamp). Logs use the message
`Temporary booking preview timing` and include UTC timestamps, correlation/task IDs,
PDF preparation/scheduling/validation durations and core task queue/execution times.
Polling snapshots report the core worker timestamps; they are not provider-internal
traces and cannot distinguish model loading from generation. Document text, paths and
model output are excluded. Clear the key or let it expire to stop logging.

## Unit moves to Teams

- NC34 resolves a Team folder through the optional Team folders app: exactly one
  folder must be assigned exclusively to the Team's ID, with read permission.
  Its mounted root must match and be readable and writable for the current user.
  Multiple dedicated folders are ambiguous and are not selected automatically.
  NC35 continues to use the native exclusive-Team-folder provider.
- Run `./tests/run-unit.sh --filter 'TeamIntegrationService|UnitMove'` for native
  and NC34 folder lookup, membership checks, ambiguous/shared folders, name
  collisions, missing mounts and denied access, alongside move regressions.
- Run `./tests/run-unit.sh --filter UnitMove` for full folder trees (including empty
  folders and unlinked files), external images, duplicate document references,
  interrupted-copy recovery, changed sources/destinations, ownership rollback,
  account conflicts, authorization, cancellation and per-member folder resolution.
- Run `PLAYWRIGHT_TEST=unit-workspace ./tests/run-playwright.sh` for the move preview,
  explicit start, lost-response recovery, cancellation and phone layout.
- Live acceptance requires a Personal fixture unit and a Team with its own folder.
  Verify different source/destination storage IDs, new file IDs, retained originals,
  and a new upload by a second Team member after completion. Also verify the exact
  user-facing hostname's move routes, pending-write rejection and cancellation.
- Migration copies current file contents and Domus metadata. File versions, shares,
  comments and other Nextcloud metadata are not copied. Missing source folders are disclosed in the preview and recreated at the
  destination; unreadable folders or missing unit images stop the move. Missing/unreadable document attachments are listed for explicit skip consent; optional link cleanup runs only in the successful ownership transaction. Cancellation retains links, and changed availability requires another review. No source or staged files are deleted;
  cancelling releases the write pause and retains destination copies for review.

Run `./tests/run-unit.sh --filter 'TeamScopedMapper|AccountService|UnitMove'`
for Personal account isolation, shared read-only system accounts, and Personal-to-Team
account transfer.

Run `./tests/run-unit.sh --filter 'SystemTaskTemplate|DefaultCatalogueInstall|TaskTemplate|WorkflowRun|DomusMigrationRoundTrip'`
and `PLAYWRIGHT_TEST=system-templates ./tests/run-playwright.sh` for shared templates,
override precedence, Personal/Team isolation, protected steps, customize/reset/disable,
fresh-install account and template seeding, and portable imports.
The browser fixture covers editing, scope switching, reset cancellation, request
failures and phone layout. Live Nextcloud installation/route validation remains separate.

## User deletion

Run `./tests/run-unit.sh --filter 'UserCleanup|BackgroundRuleService|RenterAccess|ManagementAccessContext'`
for transactional Personal-data cleanup, dependent records, Team/history preservation,
repeated cleanup, failed cleanup rollback, renter UID reuse, Domus AI-task cancellation,
and rule evaluation through an authorized remaining Team member. Team actor discovery
uses Nextcloud's seen-user iterator only when persisted actors are no longer eligible;
Teams without an eligible account remain untouched and are reconsidered on the next run.
User deletion removes move journals but retains destination copies. Core handles user
files and preferences; Domus does not delete generic Nextcloud metadata jobs.
For live-test teardown, remove pending `UpdateSingleMetadata` jobs whose arguments
match the exact temporary test UID through `IJobList` before deleting that test account.
Never remove jobs based only on a UID prefix or remove jobs belonging to real users.

## Admin audit events

Run `./tests/run-unit.sh --filter 'Audit|UnitMove|UnitTransfer|UserCleanup'` for
account changes, unchanged relationships, allowed event scope, deletion ordering,
move retries/failures and import commit/rollback behavior. Full tests use a stub
audit dispatcher. Live validation can resolve the affected services through
Nextcloud's container without modifying records. End-to-end audit-file delivery
requires an enabled/configured `admin_audit` app and separate fixture actions.

## Consolidated 1.3 migration

`Version1003Date20261112000000` contains the final schema and data changes since 1.2,
replacing all beta-only migrations (0006–0011). Migrations 0001–0005 shipped in
1.2 and remain unchanged. The new ID also runs on beta installations; existing
columns, tables and indexes are retained without rewriting migration records.
The default-catalogue repair step remains registered for installation and upgrade.

Run `docker exec nc35-app-1 php /var/tmp/own_apps/domus/tests/verify-migration-schema.php`
for schema validation using Nextcloud's installed Doctrine/schema classes. The
script does not bootstrap Nextcloud or connect to its database: it applies SQL
only to in-memory SQLite. It checks fresh schema creation, a 1.2 upgrade with
existing rows in every table, partial/completed beta schemas and safe retries.
It also runs the consolidated data migration against separate 1.2 and beta.6
SQLite schemas with custom account hierarchies, customized/disabled templates,
Team records and existing processes. The query adapter uses real SQL and database
constraints, while user/group lookup uses fixtures. Nextcloud's updater itself
and older data migrations are outside this check. The SQL fixtures also verify account
2700 conversion, account 2200/link cleanup, late-failure rollback, and fresh default installation.

Run `./tests/run-unit.sh --filter 'ConsolidatedMigration|DefaultCatalogueInstall'`
for catalogue visibility, unchanged defaults, guest/deleted-user exclusions,
conflict rollback, retries and repair-step compatibility. Legacy global custom
catalogues have no creator UID: copies go only to existing, non-guest users with
Personal Domus data (including disabled accounts for later reactivation). Team-only
users and future users receive no legacy copies. Original catalogue rows and
process references remain intact; conflicting newer scoped definitions stop the
upgrade with a diagnostic instead of overwriting either version.

Run `./tests/run-unit.sh --filter 'TenancyService|BookingYearService|UnitTransferService|WorkflowRunService'`
for tenancy replacement/condition-change rollback after insert or relation failures,
pre-write storage limits, parent-lock ordering and failure rollback, duplicate-year
reopening with Team/year isolation, early-completion export/import/reopen (including
legacy archives), invalid completion markers, and bounded dashboard run retrieval
at 1 and 1,000 open steps. Mapper fixtures verify query routing and operation counts;
live concurrent requests across database backends remain a separate acceptance check.

Run `PLAYWRIGHT_TEST=rent-increase ./tests/run-playwright.sh` for the active-tenancy
rent calculator: range/cap intersection, price selection, invalid inputs, unit-load
retry, missing area, role/status visibility, and desktop/phone layout.

Run `PLAYWRIGHT_TEST=rent-increase-letter ./tests/run-playwright.sh` for the German
Markdown rent-increase letter: substituted names/address and amounts, explicit
current-tenancy adjustment dates and rent-index-year placeholders, editable review, upload targets, failed-save retries,
duplicate-click prevention, permission visibility, and desktop/phone layout.
The fixture uses the existing document attachment API contract; it does not prove
live Nextcloud file creation or permissions.

Rent-increase Word generation is covered by `RentIncreaseReportServiceTest`,
`DocumentTemplateServiceTest`, `DocxTemplateProcessorTest` and
`PortfolioSettingsServiceTest`: scoped/stale records, calculation bounds, dates,
variable mapping and template isolation. The `rent-increase-letter` browser suite
also covers required Word fields, retry and explicit Markdown fallback;
`document-templates` covers independent assignment/removal of both processes.

Run `PLAYWRIGHT_TEST=pdf-reader ./tests/run-playwright.sh` for the embedded PDF reader:
Personal/Team request scope, desktop and phone layout, download, Files fallback,
failed or non-PDF responses, close-during-load cleanup and keyboard focus restoration.
The fixture uses full Chromium with native PDF support; live Nextcloud delivery and
Safari/Firefox PDF rendering remain separate manual checks.

## Account cleanup upgrade rehearsal

`tests/verify-account-upgrade.php` exercises the consolidated 1003 migration through
Nextcloud's real migration runner and MariaDB query builder. It requires a disposable
MariaDB container named `domus-upgrade-rehearsal-db` on the app containers' network,
with database `domus_rehearsal`, root access without a password and no published ports.
Import a pre-upgrade dump of `oc_domus_*` and `oc_migrations` before each run; the copied
migration records must include the beta catalogue migration 0008 but not 1003 and the copied bookings must include account 2700.
This focused account rehearsal expects an already-migrated beta catalogue; the separate
SQLite check above covers the complete 1.2 upgrade and fresh installation.
The source Nextcloud database must never be used as the target.

Run against either local framework version:

- `docker exec -u www-data nc34-app-1 php /var/tmp/own_apps/domus/tests/verify-account-upgrade.php`
- Restore the disposable database from the same pre-upgrade dump, then run
  `docker exec -u www-data nc35-app-1 php /var/tmp/own_apps/domus/tests/verify-account-upgrade.php`.

The script supplements copied bookings with Team/property allocations, negative and
zero amounts, custom child accounts, and document/activity links. It checks 2700 → 2300
in-place conversion, amount reconciliation, 2200 cleanup, unchanged unrelated tables,
recorded migration versions, normal/forced retries and full rollback after a deliberately
failed account deletion. It changes only the disposable database. This rehearses the
app's database migrations, not the full Nextcloud updater, and a local snapshot does
not establish the state of production or recover previously deleted local records.

## Server-wide scope policy

Run `./tests/run-unit.sh --filter ScopePolicyServiceTest` and
`PLAYWRIGHT_TEST=scope-policy ./tests/run-playwright.sh` for administrator-only
policy writes, assigned/enabled Team intersection, explicit and implicit Personal
rejection, revoked scopes, background execution, no-scope settings recovery, Team
search, failed saves and phone layout. The admin directory adapter uses the Teams
app's unscoped listing (with an isolated NC34 query adapter). Live directory and
dependency-injection checks are separate from fixture tests.

Existing installations allow Personal and all Teams until the first policy save.
Saving stores an explicit Team list; Teams created later require activation.
Disabling a scope preserves records and files. Only server administrators can
configure this policy, regardless of their portfolio/Team role.

## Team administrator/member permissions


- Run `./tests/run-unit.sh --filter 'TeamPermission|TeamIntegration|ManagementAccess'` for the mutation policy, payload escalation checks, middleware role changes, and role adapter.
- Run `PLAYWRIGHT_TEST=team-permissions ./tests/run-playwright.sh` for member/admin UI controls, demotion refresh, direct form entry and missing-capability behavior.
- Demo workspace restrictions are covered by `./tests/run-unit.sh --filter DemoContentService` and the `team-permissions` browser suite: both demo types remain available in Personal, Team creation is denied before writes, initial onboarding skips Teams, and changing to a Team during confirmation cancels creation.
- With local NC34/NC35 stacks running, run `docker exec -u www-data nc34-app-1 php /var/tmp/own_apps/domus/tests/verify-team-roles.php` and the equivalent for `nc35-app-1`.
  The live check creates temporary users and Teams, exercises effective direct and nested membership, promotion, demotion and revocation, then removes its fixtures. It does not change existing memberships or portfolios.
- Domus maps effective Circles owner/administrator to admin and moderator/member to member. Members can edit contacts and open-year bookings, add documents, and manage task progress. Structural changes, renter-account assignment, settings, document replacement/removal and deletion require admin. Existing validations and file permissions still apply. Circles owns membership-cache refresh; Domus does not persist role decisions.

## Financial history cleanup

- Run `./tests/run-unit.sh --filter FinancialHistoryServiceTest` for cutoff boundaries, preview invalidation, transaction rollback, document reassignment, distribution dependencies and Personal/Team isolation.
- Run `PLAYWRIGHT_TEST=financial-history ./tests/run-playwright.sh` for desktop/phone preview, available-year dropdown and retry, unit-only requests, confirmation, changed year, stale-preview errors, cancellation and permissions.
- From a unit's **More actions → Remove financial history**, choose the first retained year from its available financial years and review the preview. The selected year itself is retained. This removes older bookings (including closed years), deletes tenancies ending before the cutoff, and moves overlapping tenancy start dates to 1 January with a dated note in their conditions. This can change rent-review reminders.
- All files, document metadata and contacts are preserved. Document links belonging to removed records are reassigned to their unit/property; general documents are unchanged. Old closure records and activities referencing deleted records are removed; reminders directly referencing deleted tenancies are closed.
- The dialog always targets the current unit. Cleanup is blocked if it leaves property distributions or property-level closures behind; whole-property cleanup is not offered by this dialog. A changed preview requires a new review. Cleanup does not prohibit later imports or entries for older years.
- Fixtures do not run cleanup against existing Nextcloud data. A live destructive smoke test requires a disposable portfolio.

## Tenant change

The bundled Tenant change template has one forwarding-address/contact-details step.
Creating a new tenancy starts it for the latest tenancy ended by that creation,
only when the contact sets are disjoint. Manual end-date changes, already ended
tenancies, first lettings, condition changes, shared-contact continuations and
owner contacts do not start it. Each departing tenant gets one process with a
contact-edit action; saving the contact does not complete the step.
Tenancy replacement and process creation share a transaction and roll back together.
Disabling the template in the selected portfolio suppresses automatic creation.
There is no historical backfill or scheduled background trigger.

Run `./tests/run-unit.sh --filter 'TenantChange|TenancyService|DefaultCatalogue|ConsolidatedMigration|UnitTransfer'`
and `PLAYWRIGHT_TEST=process-detail ./tests/run-playwright.sh`. These are fixture checks, not a live tenancy change.

## Typed unit assignments

`Version1004Date20261115000000` adds the non-null `assignment_type` with
`tenancy` as its default, without changing tenancy IDs or existing `tenancy`
contact/document relation keys. Existing records remain rental tenancies, with
financial amounts and relationships preserved. There is no historical owner
classification, contact scanning, review flag or rental-field clearing workflow.

Run `./tests/run-unit.sh --filter 'OwnerAssignment|AssignmentMigration|TenancyService|TenantChange|RenterAccess|RenterPortal|UnitTransfer|DomusMigrationRoundTrip|Dashboard|FinancialHistory'`.
The existing `tests/verify-migration-schema.php` command tests the schema,
legacy rental preservation, fresh installs and retries in isolated SQLite using
Nextcloud's DBAL classes. It does not upgrade live portfolios.

Assignment responses expose `assignmentType` (`tenancy` or `ownership`).
Creation derives the type from the authorized view, and ordinary edits cannot
change it. Structural Team-admin permissions apply; updates validate contact type
and same-Team contacts. Unit responses expose `ownerAssignments` (all periods)
separately from rental-only tenancy enrichment. Legacy unit and user migration
archives without a type default to `tenancy`; explicitly typed imports validate
their type and related data. Existing rental financial amounts are retained
regardless of the selected view. Financial history cleanup, renter access, rent
reminders and rent-increase reports exclude owner assignments.

## Property allocation lifecycle

Run `./tests/run-unit.sh --filter 'Allocation|FinancialDomain|BookingService|BookingYear|TeamPermission|PropertyDeletion|FinancialHistory|UnitTransfer'` for allocation snapshots, stale previews, idempotent finalize/reverse requests, reversal provenance, rollback, Team capability gates, effective-date ambiguity and integer-cent reconciliation. The common financial lock orders properties before units; year transitions and allocation-input changes use the same parents. Fixture tests do not prove concurrent behavior across database backends.

The read-only `GET api/bookings/{id}/distribution/preview` returns `{bookingId, status, previewToken, snapshot, reversal}`. `POST .../finalize` requires `previewToken` and a stable `requestId` (16–100 ASCII letters/digits/hyphens/underscores). `POST .../reverse` requires a stable `requestId` and a non-empty `reason` of at most 2000 characters. Request identities are per source booking and operation. Keep the same request ID when retrying a lost response. Changed inputs require a new preview. Both write operations require Building Mgmt eligibility and their explicit administrator capability; preview remains read-only.

Snapshot schema version 1 includes source booking fields, account label, period, key config/validity, unit inputs, dated values, per-unit shares and source/allocated/unrepresented totals. Finalization adds actor, timestamp, scope, preview token, request ID and posting identities. Reversal preserves the snapshot and records separate actor/reason/time and original/reversal posting IDs. A reversed source remains locked; corrections use a new draft. No owner contact splits are calculated. Partial-property remainders remain unallocated, and dates crossing a key/value change must be split explicitly. Legacy distributions without snapshots cannot be finalized or reversed through these endpoints.

Finalization and reversal require open property and affected-unit years. Generated postings and finalized sources cannot be edited/deleted through ordinary booking, unit/property deletion or financial-history cleanup. Unit-only imports reject allocation-linked bookings instead of stripping their provenance. Property/global account totals count source expenses once; unit totals use the generated postings. Validate live routes at the user-facing hostname and concurrent finalization/year closure only with a disposable portfolio; do not use existing business data.

## Allocation reports

Run `./tests/run-unit.sh --filter 'AllocationReport|FinancialHistory|UnitTransfer|DomusMigrationRoundTrip|TeamPermission'`
and `PLAYWRIGHT_TEST=allocation-reports ./tests/run-playwright.sh`. Reports provide
an on-demand property overview or unit detail with dated owner contact groups.
Costs belong to units and are not split among individual owners. Finalized
allocation amounts come from booking snapshots; reversals retain their provenance.
Owner contacts reflect the current dated assignments when generating a new report.
Reports with draft allocations or unavailable historical allocation details are
marked provisional and disclose the reason; they can still be downloaded or saved.

The routes are `GET api/allocation-reports`, `GET api/allocation-reports/export`
and `POST api/allocation-reports/documents`. Supply property/year and optional unit
filters; exports and saved copies also use the selected format and preview token
so changed inputs require a new preview. Markdown and CSV are supported.
Team members and administrators can view and download reports when eligible for
Building Mgmt. Saving a document copy requires `addDocuments`, the same capability
used for ordinary document additions, and the usual file permissions.

Reports have no issuance, correction/version workflow or separate history table.
Saving creates a new file copy through existing document infrastructure on each
explicit request; after an uncertain response, check Documents before retrying.
Existing allocation snapshots and reversals on bookings remain protected by the
allocation lifecycle rules above. Report generation adds no separate retention
restrictions to deletion, moves, imports or account cleanup.

Browser fixtures cover desktop/phone layout, decimal shares, owner contact groups,
downloads, saved-copy errors, permissions and stale responses. These fixtures do
not write live business records or prove file permissions for another Team member.

## Coordinated management acceptance

The full browser wrapper includes `management-setup`, `owner-assignments`,
`mixed-allocation`, `allocation-lifecycle` and `allocation-reports`. These cover
view eligibility versus Team permissions, assigned/unassigned units, owner
assignments, allocation configuration,
posting/reversal retries and on-demand report downloads/saved copies at desktop and phone widths.
They use fixture APIs, not live Nextcloud business data.

Run the isolated schema check under both frameworks:

- `docker exec nc34-app-1 php /var/tmp/own_apps/domus/tests/verify-migration-schema.php`
- `docker exec nc35-app-1 php /var/tmp/own_apps/domus/tests/verify-migration-schema.php`

The public OCS unit endpoint uses an explicit field projection: internal assignment
collections are not added to its response. Live HTTP routing, actual Team file
permissions and concurrent application requests require separate disposable acceptance
fixtures; in-memory migration checks do not establish those properties.

### Disposable MariaDB migration and lock rehearsal

`tests/verify-allocation-database.php` uses Nextcloud's real migration runner, DBAL
and financial mapper against a new, empty MariaDB container. It refuses a nonempty
database and fixes its target to `domus-final-acceptance-db` / `domus_acceptance`;
no installation database settings are used for writes. It creates synthetic legacy
schema/data, applies 1004, checks legacy rental preservation, migration recording
and retries, and tests financial parent-lock contention
and release using two real database connections. Historical data migrations are not
replayed by this focused rehearsal.

Create a temporary container on the same Docker network as the local app containers
(`testnet` in this setup), with no published ports:

```sh
docker run -d --rm --name domus-final-acceptance-db --network testnet \
  -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 -e MARIADB_DATABASE=domus_acceptance mariadb:11.8
# Wait for the disposable server to be ready, then run one framework:
docker exec nc35-app-1 php /var/tmp/own_apps/domus/tests/verify-allocation-database.php
docker stop domus-final-acceptance-db
```

Recreate the empty disposable container before running the equivalent command with
`nc34-app-1`. This is database-level acceptance, not concurrent HTTP lifecycle
acceptance or proof of real Team/file permissions. Do not run `occ upgrade` against
existing business data as part of this rehearsal.
