<!--
SPDX-FileCopyrightText: 2025 Marcel Scherello
SPDX-License-Identifier: AGPL-3.0-or-later
-->

# Technical Guidelines

## Backend

You write PHP code according to Nextcloud standards. You use Nextcloud’s backend instead of custom solutions. You use OCP\IL10N for all visible strings. You register the app via Application.php using IBootstrap. app.php is not used. Controllers use attributes like #[NoAdminRequired] or #[NoCSRFRequired] from OCP\AppFramework\Http\Attribute. The app only needs to be compatible with the current Nextcloud version 32. You do not use autoloading, as this is handled by Nextcloud. Database tables are created using migrations. database.xml is not used. You register navigation in info.xml. You register all routes in appinfo/routes.php. Use table names with a maximum of 23 characters to ensure compatibility with all database types. The full CRUD data flow is implemented from endpoint to controller, service, entity, and mapper. You use lowerCamelCase and no underscores. In entities, no getters or setters are created for attributes, as these are generated automatically. Entities implement jsonSerialize.

## Frontend

You use Vanilla JS. You follow Nextcloud guidelines. You do not use webpack. You write ES6. You structure your code using the module pattern and namespaces with submodules. You fetch content via AJAX and render it on the client. You use your own controller endpoints without OCS. You use Nextcloud’s t() API for all visible strings. You do not create language files. All AJAX requests must send the headers “‘OCS-APIREQUEST’: ‘true’” and “‘requesttoken’: OC.requestToken”. You do not use external Composer packages. The DOM hierarchy of the main page consists of 3 DIVs with the IDs app-navigation, app-content, and app-sidebar. Navigation items are displayed in  lists under app-navigation. You use lowerCamelCase and no underscores.

## Shared behavior

- Keep tenancy calendar proration in `Accounting/TenancyPeriod`, financial formulas and column definitions
  together in `Accounting/StatisticCalculations`, and date, amount, and period validation in
  `Service/InputValidation`. Screens and reports select their scope and period;
  they reuse these calculations. Keep each formula inline with its descriptive
  column key and label; overview and dashboard calculations reuse these definitions.
- Use `TenancyService` to classify and enrich current, future, and historical
  tenancies. Load collections once and group them by unit before rendering lists.
- Controllers let `ApiErrorMiddleware` map expected exceptions to the common JSON
  error contract. Use `ResourceNotFoundException` for missing records,
  `InvalidArgumentException` for invalid input, `DomainException` for denied access,
  and `ConflictException` for state conflicts. Unexpected failures are logged and
  return a generic server error. Renter/Team response wrappers use the same mapper.
- Reuse typed KPI definitions and the entity image editor in `Domus.UI`; keep
  contact actions in `Domus.Partners`. Add feature-specific values and actions at
  the call site without copying the shared markup and behavior.
- Start top-level rendering with `Domus.Router.beginView()` and check its
  `isCurrent()` guard before applying asynchronous results or errors. Register
  chart/event cleanup with `Domus.UI.onContentDispose()`. For an in-place refresh,
  use `beginView({preserveContent: true})` and call `commit()` before building the
  successful replacement; a failed refresh retains working content. Embedded
  loaders use `captureView(requestKey)` with a stable content-slot key so reopening
  the same section invalidates its older requests.
- Keep view coordinators short by separating data loading, display preparation,
  section rendering, and event binding within the existing feature modules.

## Admin audit logging

`AuditService` emits Nextcloud `CriticalActionPerformedEvent` events, following
Analytics. Administrators must enable/configure Nextcloud's `admin_audit` app to
retain them. Audit messages use stable English event names and are not UI strings.

The audit scope is deliberately limited to:
- Personal-to-Team unit moves: started, completed, failed attempts, cancelled.
- Partner Nextcloud account links, replacements and unlinks, including account deletion cleanup.
- Tenancy partner assignments and unit changes.
- Successfully prepared unit dataset exports and committed imports.
- Property, unit, tenancy and partner deletions, including deletion of a user's Personal records.

Record actor UID, entity ID, owner UID and Personal/Team scope. Include source and
destination identifiers for access changes and transfers. Deletion events include
available dependency counts; cascaded unit/tenancy deletions have their own events.
Never include document contents, financial values, contact details or secrets.
Export means the dataset was prepared; it does not confirm client receipt.

Emit after successful writes and outside transaction rollback handlers. Nested
partner creation and account cleanup defer their events until the outer commit.
Unchanged account/tenancy assignments and repeated completed/cancelled move
requests produce no new success events. Each failed move attempt is recorded;
copy progress and previews are not. Audit delivery failures are reported to the
application logger without making committed operations appear to have failed.

Year closing/reopening, booking changes, document attachments and correction
request decisions belong in a future Activities implementation, not this audit
log. Do not extend the audit allowlist for ordinary business activity.


## Document templates

Settings assigns `utilityReportTemplate` and `rentIncreaseTemplate` independently
through `DocumentTemplateService`. Both keys follow the selected Personal/Team
scope in `PortfolioSettingsService`; file access resolves through the acting
user's mounted files. The existing utility endpoint remains unchanged.
Rent templates use GET/PUT `/api/settings/rent-increase-template`.

Utility DOCX templates can use `${prepaymentAmount}` for the total and
`${prepaymentBreakdown}` for the months and monthly rates in the recipient's
settlement, such as `6 × 90,00 €, 6 × 120,00 €`. Put the breakdown on its own
line in the template to display it below the prepayment label. Partial months
use the same calendar proration as the total.

POST `/api/tenancies/{id}/rent-increase-report` creates a DOCX linked to the unit
and tenancy without changing the contract. `RentIncreaseReportService` reloads
scoped records, checks active status and stale rent/area, recomputes the range and
limit, and validates the chosen price, charge and dates before rendering. It
receives `calculation` plus `documentDate`, `rentIndexYear`, `consentDeadline` and
`effectiveDate`; dates are explicit inputs, not inferred from delivery.

The calculator uses an assigned Word template when ready. With no assignment it
opens the editable Markdown fallback. A broken assignment offers an explicit
Markdown choice; a failed DOCX request never silently changes output format.

Rent-increase placeholders use `${name}` syntax. German amounts have two decimal
places without a currency suffix; dates use `DD.MM.YYYY`.

| Group | Variables |
| --- | --- |
| Recipient | `recipientName`, `recipientStreet`, `recipientPostalCode`, `recipientCity` |
| Unit | `unitStreet`, `unitPostalCode`, `unitCity`, `livingArea` |
| Dates | `documentDate`, `tenancyStartDate`, `lastRentAdjustmentDate`, `consentDeadline`, `effectiveDate` |
| Rent index | `rentIndexYear`, `rentIndexLower`, `rentIndexUpper`, `rentIndexSpread` (percentage without ± or %) |
| Rent | `currentBaseRent`, `currentBaseRentPerSquareMeter`, `newBaseRent`, `newBaseRentPerSquareMeter`, `increasePercent`, `increaseLimit` |
| Total | `currentServiceCharge`, `actualServiceCharge` (previous year’s allocable costs and property tax per month), `newServiceCharge`, `newTotalRent` |

`lastRentAdjustmentDate` and `tenancyStartDate` use the current tenancy's start
date. Multiple linked renter names are combined; the first renter supplies the
postal address, falling back to the unit address. This workflow calculates and
renders the selected values; it does not validate legal eligibility or send the
letter. The user's Word template remains a separate file, outside app source.


## Optional Assistant PDF extraction

AI booking assignment needs embedded PDF text. Domus ships no Composer
dependencies, so `BookingAssignmentPdfParser` borrows the `smalot/pdfparser`
library bundled with the Assistant app. That library is not a Nextcloud public
API and may change or disappear with an Assistant update. Keep all access in
`BookingAssignmentPdfParser`: it loads the parser once, checks the
`parseContent()` → `getPages()` → `getText()` contract, and reports a missing
or changed parser as "Assistant PDF parsing is unavailable" rather than as an
unreadable PDF. `AiDocumentValidationService::status()` exposes this as
`pdfParser`, and AI validation is only `available` when it is true.

## Management views and financial history

Data scope (Personal or Team), Team action capabilities, and eligibility for the
Landlord/Building Mgmt views are independent server decisions. See
`02_TeamsAndGuestsIntegration.md` for their current contracts. Dated unit/contact
records retain `assignmentType` (`tenancy` or `ownership`); existing records and legacy imports default to
`tenancy`. Rental calculations and automation must use rental records only. Owner contacts do not receive
renter access, and allocation shares belong to units rather than individual owners.

Financial mutations lock property parents, then units, in stable ID order. Property
imports participate in the same lock as allocation finalization. Finalized sources
and generated postings retain their provenance; reversal creates compensating
postings. Property/portfolio totals count sources once, while unit totals use unit
postings. Allocation snapshots and reversal metadata remain on bookings. Property
and unit reports are generated on demand from those records and current owner
contacts; downloads and saved document copies use the reviewed preview token.
Reports have no issuance workflow, version history or separate history table.
Saving a report uses the existing document infrastructure and `addDocuments`
capability; each explicit save creates a new file copy.
