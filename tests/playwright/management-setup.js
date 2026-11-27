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
        for (const width of [1280, 390]) {
            await setup(page);
            await page.setViewportSize({width, height: 900});
            await page.evaluate(() => {
                Domus.Role.setRoleInfo({availableRoles: ['landlord', 'buildingMgmt'], currentRole: 'buildingMgmt'});
                window.property = {id: 2, name: 'Legacy property', usageRole: 'landlord', units: [
                    {id: 1, label: 'Assigned', ownerAssignments: [{id: 10, startDate: '2020-01-01'}]},
                    {id: 2, label: 'Unassigned', ownerAssignments: []},
                    {id: 3, label: 'Future', ownerAssignments: [{id: 12, startDate: '2099-01-01'}]}
                ]};
                Domus.Api.getProperty = async () => property;
                Domus.Api.getProperties = async () => [property];
                Domus.Api.createProperty = async data => { window.createdProperty = data; throw new Error('Fixture stop'); };
                Domus.Api.updateProperty = async (id, data) => { window.updatedProperty = data; return property; };
                Domus.Properties.openCreateModal();
            });
            let dialog = page.getByRole('dialog');
            await dialog.waitFor();
            assert.equal(await dialog.locator('select[name="usageRole"]').count(), 0);
            await dialog.locator('[name="name"]').fill('New property');
            await dialog.getByRole('button', {name: 'Save', exact: true}).click();
            assert.equal(await page.evaluate(() => createdProperty.usageRole), 'manager');
            await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
            await page.evaluate(() => Domus.Properties.renderDetail(2));
            await page.getByText('Assigned units: 1', {exact: true}).waitFor();
            await page.getByText('Unassigned units: 2', {exact: true}).waitFor();
            await page.locator('#domus-property-masterdata').click();
            await page.getByRole('button', {name: 'Edit', exact: true}).click();
            dialog = page.getByRole('dialog');
            assert.equal(await dialog.locator('select[name="usageRole"]').count(), 0);
            await dialog.locator('[name="name"]').fill('Updated legacy');
            await dialog.getByRole('button', {name: 'Save', exact: true}).focus();
            await page.keyboard.press('Enter');
            await dialog.waitFor({state: 'detached'});
            assert.equal(await page.evaluate(() => updatedProperty.usageRole), 'landlord');
            await page.evaluate(() => {
                Domus.Role.setRoleInfo({availableRoles: ['landlord'], currentRole: 'landlord'});
                Domus.Settings.render();
            });
            await page.getByText('Nextcloud Integration Check', {exact: true}).click();
            await page.getByText('To enable Building Mgmt, ask a Nextcloud administrator to add your account to the domus_property_management group.', {exact: true}).waitFor();
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
            await page.evaluate(() => {
                Domus.Role.setRoleInfo({availableRoles: ['landlord', 'buildingMgmt'], currentRole: 'buildingMgmt'});
                Domus.state.managementContext = {activeTeamId: 'team-a', permissions: {managePortfolio: false}};
                Domus.Settings.render();
            });
            await page.getByText('Nextcloud Integration Check', {exact: true}).click();
            await page.getByText('Building Mgmt is available through your membership in the domus_property_management group.', {exact: true}).waitFor();
            await page.getByText('You have read-only access to property structure in the selected scope.', {exact: true}).waitFor();

        }
        assert.deepEqual(errors, []);
        console.log('PASS management property defaults, legacy role preservation, assignment summaries and eligibility guidance on desktop/phone');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
