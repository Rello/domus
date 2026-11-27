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
            window.writes = [];
            window.notifications = [];
            Domus.UI.showNotification = message => notifications.push(message);
            window.failSave = true;
            Domus.Api.createDistribution = async (id, data) => {
                writes.push(data);
                if (failSave) throw new Error('Fixture retry');
            };
            Domus.Api.updateDistribution = async (property, id, data) => { writes.push(data); };
        });
        for (const width of [1280, 390]) {
            await page.setViewportSize({width, height: 900});
            await page.evaluate(() => { window.failSave = true; Domus.Distributions.openCreateKeyModal(2); });
            const dialog = page.getByRole('dialog');
            await dialog.locator('[name="name"]').fill('Mixed costs');
            await dialog.locator('[name="type"]').selectOption('mixed');
            assert.equal(await dialog.locator('textarea').count(), 0);
            assert.ok(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1));
            await dialog.getByRole('spinbutton', {name: 'Weight', exact: true}).first().fill('3');
            await dialog.getByRole('button', {name: 'Save', exact: true}).click();
            await page.waitForFunction(() => notifications.includes('Fixture retry'));
            await page.waitForFunction(() => !document.querySelector('[type="submit"]').disabled);
            assert.equal(await dialog.getByRole('spinbutton', {name: 'Weight', exact: true}).first().inputValue(), '3');
            await page.evaluate(() => { window.failSave = false; });
            await dialog.getByRole('button', {name: 'Save', exact: true}).focus();
            await page.keyboard.press('Enter');
            await dialog.waitFor({state: 'detached'});
            assert.deepEqual(await page.evaluate(() => JSON.parse(writes.at(-1).configJson)), [{type: 'area', weight: 3}, {type: 'unit', weight: 1}]);
        }
        for (const parts of [
            [{type: 'mixed', weight: 1}, {type: 'area', weight: 1}],
            [{type: 'consumption', weight: 1}, {type: 'persons', weight: 1}],
            [{type: 'area', weight: -1}, {type: 'unit', weight: 1}],
            [{type: 'area', weight: 0}, {type: 'unit', weight: 1}],
            [{type: 'area', weight: 'Infinity'}, {type: 'unit', weight: 1}],
            [{type: 'area', weight: 1}, {type: 'area', weight: 1}]
        ]) {
            const count = await page.evaluate(parts => {
                Domus.Distributions.openEditKeyModal(2, {id: 5, name: 'Existing mix', type: 'mixed', validFrom: '2026-01-01', configJson: JSON.stringify(parts)});
                return writes.length;
            }, parts);
            const dialog = page.getByRole('dialog');
            await dialog.getByRole('button', {name: 'Save', exact: true}).click();
            assert.equal(await page.evaluate(() => writes.length), count);
            await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
        }
        await page.evaluate(() => Domus.Distributions.openEditKeyModal(2, {id: 5, name: 'Existing mix', type: 'mixed', validFrom: '2026-01-01', configJson: '[{"type":"area","weight":3},{"type":"consumption","weight":7}]'}));
        const edit = page.getByRole('dialog');
        await edit.getByRole('button', {name: 'Add component', exact: true}).focus();
        await page.keyboard.press('Enter');
        assert.equal(await edit.getByRole('combobox', {name: 'Allocation method', exact: true}).count(), 3);
        await edit.getByRole('button', {name: 'Remove component', exact: true}).last().click();
        await edit.getByRole('button', {name: 'Save', exact: true}).click();
        await edit.waitFor({state: 'detached'});
        assert.deepEqual(await page.evaluate(() => JSON.parse(writes.at(-1).configJson)), [{type: 'area', weight: 3}, {type: 'consumption', weight: 7}]);
        assert.deepEqual(errors, []);
        console.log('PASS mixed allocation create/edit, invalid combinations, retry, keyboard and phone');
    } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
