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
    page.on('pageerror', error => errors.push(error.message));
    try {
        await setup(page);
        await page.evaluate(() => {
            Domus.Role.setRoleInfo({availableRoles: ['buildingMgmt'], currentRole: 'buildingMgmt'});
            window.calls = [];
            Domus.Api.getBookings = async () => [{id: 8, propertyId: 2, distributionKeyId: 4, description: 'Heating', amount: 100}];
            window.envelope = {bookingId: 8, status: 'draft', previewToken: 'token', reversal: null, snapshot: {
                schemaVersion: 1, source: {description: 'Heating'}, accountLabel: 'Costs', distributionKey: {name: 'Area', type: 'area'},
                period: {from: '2026-01-01', to: '2026-12-31'}, sourceTotal: 100, allocatedTotal: 80, unrepresentedTotal: 20,
                shares: [{unitId: 1, unitLabel: 'Unit one', amount: 80}]
            }};
            Domus.Api.previewAllocation = async () => structuredClone(envelope);
            let fail = true;
            Domus.Api.finalizeAllocation = async (id, data) => {
                calls.push({operation: 'finalize', data});
                if (fail) { fail = false; throw new Error('Response lost: retry'); }
                envelope.status = 'distributed'; envelope.snapshot.finalizedAt = 1794700000; envelope.snapshot.finalizedBy = 'Admin';
                return structuredClone(envelope);
            };
            let reverseFail = true;
            Domus.Api.reverseAllocation = async (id, data) => {
                calls.push({operation: 'reverse', data});
                if (reverseFail) { reverseFail = false; throw new Error('Reverse response lost'); }
                envelope.status = 'reversed'; envelope.reversal = {reason: data.reason};
                return structuredClone(envelope);
            };
            Domus.Allocations.openModal(2, 2026);
        });
        const dialog = page.getByRole('dialog', {name: 'Cost allocation'});
        await dialog.getByRole('button', {name: 'Finalize allocation', exact: true}).waitFor();
        await dialog.getByText('Unrepresented amount', {exact: true}).waitFor();
        await dialog.getByRole('button', {name: 'Finalize allocation', exact: true}).click();
        await dialog.getByText('Response lost: retry', {exact: true}).waitFor();
        await dialog.getByRole('button', {name: 'Finalize allocation', exact: true}).click();
        await dialog.getByRole('heading', {name: 'Finalized', exact: true}).waitFor();
        assert.equal(await page.evaluate(() => calls[0].data.requestId === calls[1].data.requestId), true);
        await page.setViewportSize({width: 390, height: 844});
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await dialog.locator('#allocation-reason').fill('Corrected invoice');
        await dialog.getByRole('button', {name: 'Reverse allocation', exact: true}).focus();
        await page.keyboard.press('Enter');
        await dialog.getByText('Reverse response lost', {exact: true}).waitFor();
        assert.equal(await dialog.locator('#allocation-reason').inputValue(), 'Corrected invoice');
        await dialog.getByRole('button', {name: 'Reverse allocation', exact: true}).click();
        await dialog.getByRole('heading', {name: 'Reversed', exact: true}).waitFor();
        assert.equal(await page.evaluate(() => calls[2].data.requestId === calls[3].data.requestId), true);
        await dialog.locator('#allocation-close').click();
        await page.evaluate(() => {
            envelope.status = 'draft'; envelope.reversal = null;
            Domus.Api.finalizeAllocation = async () => { throw new Error('Allocation inputs changed. Review a new preview.'); };
            Domus.Allocations.openModal(2, 2026);
        });
        await dialog.getByRole('button', {name: 'Finalize allocation', exact: true}).waitFor();
        await dialog.getByRole('button', {name: 'Finalize allocation', exact: true}).click();
        await dialog.getByText('Allocation inputs changed. Review a new preview.', {exact: true}).waitFor();
        await page.evaluate(() => { envelope.previewToken = 'fresh-token'; envelope.snapshot.source.description = 'Fresh preview'; });
        await dialog.getByRole('button', {name: 'Refresh preview', exact: true}).click();
        await dialog.getByText('Fresh preview · Costs', {exact: true}).waitFor();
        assert.equal(await dialog.getByRole('heading', {name: 'Preview', exact: true}).count(), 1);
        await dialog.locator('#allocation-close').click();
        await page.evaluate(() => {
            envelope.status = 'draft'; envelope.reversal = null;
            Domus.state.managementContext = {activeTeamId: 'team-a', permissions: {finalizeDistributions: false, reverseDistributions: false}};
            Domus.Allocations.openModal(2, 2026);
        });
        await dialog.getByRole('heading', {name: 'Preview', exact: true}).waitFor();
        assert.equal(await dialog.locator('#allocation-finalize').count(), 0);
        await page.evaluate(() => {
            Domus.Api.previewAllocation = () => new Promise(resolve => { window.finishOldPreview = resolve; });
        });
        await dialog.getByRole('button', {name: 'Refresh preview', exact: true}).click();
        await page.evaluate(() => {
            Domus.state.managementContext.activeTeamId = 'team-b';
            finishOldPreview({...envelope, status: 'distributed'});
        });
        assert.equal(await dialog.getByRole('heading', {name: 'Finalized', exact: true}).count(), 0);
        assert.deepEqual(errors, []);
        console.log('PASS allocation preview/finalize/reverse, stable retries, member permissions, stale Team response, keyboard and phone');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
