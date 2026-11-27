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
            window.ownerRecord = {id: 12, unitId: 1, unitLabel: 'Owned unit', assignmentType: 'ownership',
                startDate: '2025-01-01', status: 'active', partnerIds: [3, 4], partners: [{id: 3, name: 'Owner A'}, {id: 4, name: 'Owner B'}]};
            Domus.Api.get = async () => ownerRecord;
            Domus.Api.getPartners = async () => ownerRecord.partners.map(partner => ({...partner, partnerType: 'owner'}));
            Domus.Api.getTenancies = async () => [ownerRecord, {id: 13, unitLabel: 'Rented unit', assignmentType: 'tenancy', startDate: '2025-01-01', baseRent: 900}];
            Domus.Api.updateTenancy = async (id, data) => { window.savedAssignment = data; };
        });
        for (const width of [1280, 390]) {
            await page.setViewportSize({width, height: 900});
            await page.evaluate(() => Domus.Tenancies.renderDetail(12));
            assert.equal(await page.locator('#domus-tenancy-rent-increase, #domus-tenancy-change').count(), 0);
            assert.equal(await page.getByText('Base rent', {exact: true}).count(), 0);
            await page.getByText('Owners', {exact: true}).waitFor();
            await page.locator('#domus-tenancy-edit').click();
            const dialog = page.getByRole('dialog');
            await dialog.waitFor();
            assert.equal(await dialog.locator('[name="baseRent"], [name="deposit"]').count(), 0);
            await dialog.getByRole('button', {name: 'Save', exact: true}).focus();
            await page.keyboard.press('Enter');
            await dialog.waitFor({state: 'detached'});
            assert.equal(await page.evaluate(() => 'baseRent' in savedAssignment), false);
        }
        await page.evaluate(() => { Domus.Role.setRoleInfo({availableRoles: ['landlord', 'buildingMgmt'], currentRole: 'buildingMgmt'}); Domus.Tenancies.renderList(); });
        await page.getByText('Owned unit', {exact: true}).waitFor();
        assert.equal(await page.getByText('Rented unit', {exact: true}).count(), 0);
        assert.equal(await page.getByText('Base rent', {exact: true}).count(), 0);
        await page.evaluate(() => { Domus.Role.setCurrentRoleView('landlord'); Domus.Tenancies.renderList(); });
        await page.getByText('Rented unit', {exact: true}).waitFor();
        assert.equal(await page.getByText('Owned unit', {exact: true}).count(), 0);
        await page.evaluate(() => {
            Domus.Role.setCurrentRoleView('buildingMgmt');
            Domus.Api.get = async () => ({id: 1, label: 'Management unit', propertyId: 2, activeTenancies: [], ownerAssignments: [ownerRecord]});
            Domus.Router.navigate('unitDetail', [1, 'tenancies']);
        });
        await page.getByRole('heading', {name: 'Owner assignments', exact: true}).waitFor();
        await page.getByText('Owner A', {exact: true}).first().waitFor();
        assert.equal(await page.getByRole('columnheader', {name: 'Base rent', exact: true}).count(), 0);
        await page.evaluate(() => { Domus.Api.get = async () => ownerRecord; });
        await page.evaluate(() => {
            Domus.state.managementContext = {activeTeamId: 'team-a', canManage: true, permissions: {manageTenancies: false}};
            Domus.Tenancies.renderDetail(12);
        });
        await page.getByText('Owners', {exact: true}).waitFor();
        assert.equal(await page.locator('#domus-tenancy-edit').count(), 0);
        assert.deepEqual(errors, []);
        console.log('PASS owner assignment type, view filtering, member restrictions, keyboard save and phone layout');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
