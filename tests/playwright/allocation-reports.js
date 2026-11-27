/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {setup} = require('./ui-reuse');

async function main() {
    const browser = await chromium.launch({headless: true});
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    try {
        await setup(page);
        await page.evaluate(() => {
            Domus.Role.setRoleInfo({availableRoles: ['buildingMgmt'], currentRole: 'buildingMgmt'});
            Domus.state.managementContext = {activeTeamId: 'team-a', teamRole: 'member', permissions: {addDocuments: true, managePortfolio: false}};
            window.calls = []; window.failSave = false; window.failExport = false; window.denySave = false;
            window.report = filters => ({schemaVersion: 1, provisional: true, ...filters, previewToken: 'token-' + filters.year, warnings: ['This report includes provisional allocations.'],
                property: {name: 'House ' + filters.propertyId}, units: [{id: 1, label: 'Flat', ownerAssignments: [{startDate: '2026-01-01', endDate: null, contacts: [{name: 'Owner One'}, {name: 'Owner Two'}]}]}],
                rows: [{bookingId: 7, source: {date: '2026-01-01', description: 'Insurance'}, accountLabel: 'Insurance', distributionKey: {name: 'Area'}, status: 'finalized',
                    sourceCents: 10000, allocatedCents: 6250, unrepresentedCents: 3750, amountCents: 6250, period: {from: '2026-01-01', to: '2026-12-31'},
                    shares: [{unitId: 1, unitLabel: 'Flat', shareValue: 62.5, shareBase: 100, amount: 62.5}], reversal: null}],
                totals: {sourceCents: 10000, allocatedCents: 6250, unrepresentedCents: 3750, amountCents: 6250}, accountTotals: [{accountLabel: 'Insurance', amountCents: 6250}]});
            Domus.Api.getProperties = async () => [{id: 2, name: 'House 2'}, {id: 3, name: 'House 3'}];
            Domus.Api.getUnits = async id => [{id: Number(id) === 2 ? 1 : 4, label: 'Flat'}];
            Domus.Api.getAllocationReport = async filters => report(filters);
            Domus.Api.saveAllocationReport = async payload => { calls.push(payload); if (denySave) throw new Error('Permission denied'); if (failSave) throw new Error('Save retry'); return {links: [], filePath: '/Documents/Allocation.md'}; };
            Domus.Api.downloadAllocationReport = async (filters, format) => { calls.push({...filters, format}); if (failExport) throw new Error('Report changed. Refresh preview.'); return new Blob(['fixture'], {type: 'text/plain'}); };
        });
        for (const width of [1280, 390]) {
            await page.setViewportSize({width, height: 900});
            await page.evaluate(() => { Domus.AllocationReports.openModal({propertyId: 2, unitId: 1, year: 2026}); });
            const dialog = page.getByRole('dialog');
            await dialog.locator('#allocation-report-report').getByText('Owner contacts: Owner One, Owner Two', {exact: false}).waitFor();
            assert.match(await dialog.locator('#allocation-report-report').innerText(), /62\.5 \/ 100/);
            assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            assert.equal(await dialog.locator('#allocation-report-version').count(), 0);
            await dialog.getByText('Provisional allocation report', {exact: true}).waitFor();
            await dialog.getByText('This report includes provisional allocations.', {exact: true}).waitFor();
            await page.evaluate(() => { failExport = true; });
            await dialog.getByRole('button', {name: 'Download CSV', exact: true}).click();
            await dialog.locator('#allocation-report-status').getByText('Report changed. Refresh preview.').waitFor();
            await page.evaluate(() => { failExport = false; });
            await dialog.getByRole('button', {name: 'Refresh preview', exact: true}).click();
            await dialog.getByRole('button', {name: 'Download CSV', exact: true}).waitFor();
            const download = page.waitForEvent('download');
            await dialog.getByRole('button', {name: 'Download CSV', exact: true}).click();
            assert.match((await download).suggestedFilename(), /2026\.csv$/);
            await page.evaluate(() => { failSave = true; });
            await dialog.getByRole('button', {name: 'Save Markdown as document', exact: true}).click();
            await dialog.locator('#allocation-report-status').getByText('Save retry').waitFor();
            await page.evaluate(() => { failSave = false; });
            await dialog.getByRole('button', {name: 'Save Markdown as document', exact: true}).click();
            await dialog.locator('#allocation-report-status').getByText('Allocation report saved to Documents.').waitFor();
            assert.equal(await page.evaluate(() => calls.at(-1).previewToken), 'token-2026');
            await page.evaluate(() => { denySave = true; });
            await dialog.getByRole('button', {name: 'Save CSV as document', exact: true}).click();
            await dialog.locator('#allocation-report-status').getByText('Permission denied', {exact: true}).waitFor();
            await page.evaluate(() => { denySave = false; });

            await dialog.getByRole('button', {name: 'Close', exact: true}).click();
        }
        // Out-of-order reports and failures may not replace the active year.
        await page.evaluate(() => {
            window.pending = {};
            Domus.Api.getAllocationReport = filters => new Promise((resolve, reject) => { pending[filters.year] = {resolve: () => resolve(report(filters)), reject}; });
            Domus.AllocationReports.openModal({propertyId: 2, year: 2026});
        });
        const dialog = page.getByRole('dialog');
        await page.waitForFunction(() => pending[2026]);
        await dialog.locator('#allocation-report-year').fill('2025'); await dialog.locator('#allocation-report-year').dispatchEvent('change');
        await page.waitForFunction(() => pending[2025]);
        await page.evaluate(() => pending[2025].resolve());
        await dialog.getByRole('button', {name: 'Save Markdown as document', exact: true}).waitFor();
        await page.evaluate(() => pending[2026].reject(new Error('Stale failure')));
        assert.doesNotMatch(await dialog.innerText(), /Stale failure/);
        assert.match(await dialog.locator('#allocation-report-report').innerText(), /2025/);
        await dialog.locator('#allocation-report-year').fill('2024'); await dialog.locator('#allocation-report-year').dispatchEvent('change');
        await page.waitForFunction(() => pending[2024]);
        await page.evaluate(() => { Domus.state.managementContext.activeTeamId = 'team-b'; pending[2024].resolve(); });
        assert.equal(await dialog.locator('#allocation-report-actions button').count(), 0);
        await dialog.getByRole('button', {name: 'Close', exact: true}).click();
        await page.evaluate(() => {
            Domus.state.managementContext = {activeTeamId: 'team-a', permissions: {addDocuments: false}};
            Domus.Api.getAllocationReport = async filters => report(filters);
            Domus.AllocationReports.openModal({propertyId: 2, year: 2026});
        });
        await page.getByRole('button', {name: 'Download Markdown', exact: true}).waitFor();
        assert.equal(await page.getByRole('button', {name: 'Save Markdown as document', exact: true}).count(), 0);
        await page.getByRole('button', {name: 'Close', exact: true}).click();
        // Recover an initial property-list failure without closing the dialog.
        await page.evaluate(() => {
            window.initialFailure = true;
            Domus.Api.getProperties = async () => {
                if (initialFailure) { initialFailure = false; throw new Error('Properties retry'); }
                return [{id: 2, name: 'House 2'}, {id: 3, name: 'House 3'}];
            };
            Domus.AllocationReports.openModal({year: 2026});
        });
        await page.getByRole('dialog').locator('#allocation-report-status').getByText('Properties retry').waitFor();
        await page.getByRole('button', {name: 'Refresh preview', exact: true}).click();
        await page.getByRole('button', {name: 'Download Markdown', exact: true}).waitFor();
        await page.getByRole('button', {name: 'Close', exact: true}).click();
        // Late unit-list successes cannot restore the previous property or update a closed modal.
        await page.evaluate(() => {
            window.unitLoads = {};
            Domus.Api.getUnits = id => new Promise(resolve => { unitLoads[id] = () => resolve([{id: Number(id) === 2 ? 1 : 4, label: 'Flat ' + id}]); });
            Domus.AllocationReports.openModal({propertyId: 2, year: 2026});
        });
        await page.waitForFunction(() => unitLoads[2]);
        await page.getByRole('dialog').locator('#allocation-report-property').selectOption('3');
        await page.waitForFunction(() => unitLoads[3]);
        await page.evaluate(() => unitLoads[3]());
        await page.getByRole('button', {name: 'Download Markdown', exact: true}).waitFor();
        await page.evaluate(() => unitLoads[2]());
        assert.equal(await page.getByRole('dialog').locator('#allocation-report-unit option[value="4"]').count(), 1);
        assert.equal(await page.getByRole('dialog').locator('#allocation-report-unit option[value="1"]').count(), 0);
        assert.match(await page.getByRole('dialog').locator('#allocation-report-report').innerText(), /House 3/);
        await page.getByRole('dialog').locator('#allocation-report-property').selectOption('2');
        await page.getByRole('button', {name: 'Close', exact: true}).click();
        await page.evaluate(() => unitLoads[2]());
        assert.equal(await page.getByRole('dialog').count(), 0);
        assert.deepEqual(errors, []);
        console.log('PASS allocation report modes, precision, contacts, export/save retry, stale previews, member permissions and phone');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
