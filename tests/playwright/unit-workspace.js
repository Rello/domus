/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const unit = {
    id: 1,
    label: 'Test unit',
    propertyId: 2,
    street: 'Market Street 12',
    city: 'Sampletown',
    livingArea: 72,
    constructionYear: 1984,
    additionalNotes: 'Meter 12345\nBasement',
    activeTenancies: [{
        id: 3,
        startDate: '2025-01-01',
        baseRent: 950,
        partners: [{name: 'Test renter', email: 'renter@example.test', phone: '12345'}]
    }],
    historicTenancies: [{id: 4, partnerName: 'Former renter', startDate: '2023-01-01'}]
};
const statistics = {
    revenue: {
        columns: [
            {key: 'year', label: 'Year', format: 'year'},
            {key: 'baseRent', label: 'Base rent', format: 'currency'}
        ],
        rows: [
            {year: 2026, baseRent: 11400, netRentability: 5.6, isProvisional: true},
            {year: 2025, baseRent: 11400, netRentability: 5.6}
        ]
    },
    cost: {
        columns: [
            {key: 'year', label: 'Year', format: 'year'},
            {key: 'cost', label: 'Costs', format: 'currency'}
        ],
        rows: [{year: 2026, cost: 1200}]
    }
};

async function setup(page, role = 'landlord') {
    if (page.url() === 'about:blank') {
        await page.route('http://domus.test/**', route => route.fulfill({contentType: 'text/html', body: '<!doctype html>'}));
        await page.goto('http://domus.test/apps/domus/');
    }
    await page.setContent('<div id="app-navigation"></div><div id="app-content" class="app-domus"><div class="domus-top-navigation"><div class="domus-top-navigation-inner"><div id="domus-top-nav-primary" class="domus-top-nav-primary"></div></div></div><div id="domus-content" class="domus-content"></div></div>');
    await page.addStyleTag({path: 'css/style.css'});
    await page.evaluate(() => {
        window.t = (app, value, params = {}) => value.replace(/\{(\w+)\}/g, (_, key) => params[key] ?? key);
        window.OC = {generateUrl: path => path, requestToken: 'fixture'};
    });
    for (const module of [
        'CoreBundle', 'Wizard', 'ActionLog', 'Accounts', 'Distributions', 'Tasks',
        'Dashboard', 'Analytics', 'Properties', 'Units', 'Partners', 'Tenancies',
        'Bookings', 'Settings', 'Documents'
    ]) {
        await page.addScriptTag({path: `js/domus${module}.js`});
    }
    await page.evaluate(({unitData, stats, currentRole}) => {
        Domus.Role.setRoleInfo({availableRoles: [currentRole], currentRole});
        Domus.Navigation.render();
        Domus.state.currentYear = 2026;
        Domus.Api.get = async path => path === '/units/1' ? unitData : null;
        Domus.Api.getUnitStatistics = async () => stats;
        const originalPost = Domus.Api.post;
        Domus.Api.post = (path, payload) => path === '/rules/evaluate'
            ? Promise.resolve({alerts: [], createdTasks: 0}) : originalPost(path, payload);
        Domus.Api.getSettings = async () => ({settings: {taxRate: '25'}});
        Domus.Api.getBookings = async () => [];
        Domus.Api.getUnitPartners = async () => [];
        Domus.Api.getProperties = async () => [{id: 2, name: 'Test property'}];
        Domus.Api.getProperty = async () => ({id: 2, name: 'Test property'});
        Domus.Api.getUnits = async () => [unitData];
        Domus.Api.getDocuments = async () => [{id: 6, fileName: 'Lease.pdf', createdAt: 1790000000}];
        Domus.Api.getActionLogs = async () => [{id: 5, title: 'Inspection note', type: 'note', createdAt: 1790000000}];
        Domus.Api.getTasksByEntity = async () => [];
        Domus.Api.getWorkflowRunsByEntity = async () => [];
        Domus.Distributions.loadForUnit = async () => [];
        Domus.Distributions.canManageDistributions = () => currentRole === 'buildingMgmt';
        Domus.Accounts.toOptions = () => [
            {value: '', label: 'Select account'},
            {value: '2000', label: 'Test account'}
        ];
        Domus.Router.register('unitDetail', Domus.Units.renderDetail);
        Domus.Router.register('tenancyDetail', id => {
            Domus.UI.renderContent(`<h2>Tenancy ${id}</h2>`);
        });
        Domus.Router.navigate('unitDetail', [1]);
    }, {unitData: unit, stats: statistics, currentRole: role});
    await page.getByRole('navigation', {name: 'Unit sections'}).waitFor();
}

async function main() {
    const browser = await chromium.launch({headless: true});
    let failures = 0;
    async function test(name, action, role = 'landlord', viewport = {width: 1280, height: 900}) {
        const page = await browser.newPage({viewport});
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        try {
            await setup(page, role);
            await action(page);
            assert.deepEqual(errors, [], 'No browser errors');
            console.log(`PASS ${name}`);
        } catch (error) {
            failures++;
            console.error(`FAIL ${name}\n${error.stack}`);
        } finally {
            await page.close();
        }
    }

    for (const viewport of [{width: 1280, height: 900}, {width: 390, height: 844}]) {
        await test(`utility report selects tenancy before compact preview at ${viewport.width}px`, async page => {
            await page.evaluate(() => {
                Domus.Api.get = async () => ({ready: false, error: 'No document template configured.'});
                Domus.Api.getUnitSettlements = async () => [{
                    groupId: 'partner-1', partnerId: 1, partnerName: 'Test renter', months: 12,
                    periods: [{startDate: '2025-01-01', endDate: null}],
                    serviceCharge: 2400, houseFee: 1380, propertyTax: 240, saldo: 780,
                    houseFeeItems: [
                        {account: '2000', label: 'Maintenance fee', amount: 1200},
                        {account: '2001', label: 'Additional <costs>', amount: 180}
                    ]
                }];
                Domus.UnitSettlements.openModal(1);
            });
            const dialog = page.getByRole('dialog');
            await dialog.locator('#domus-settlement-year option').first().waitFor({state: 'attached'});
            await dialog.locator('#domus-settlement-continue').click();
            const table = dialog.locator('#domus-settlement-table');
            await table.getByText('Test renter', {exact: true}).waitFor();
            assert.deepEqual(await table.locator('th').allTextContents(), ['Name', 'Period']);
            assert.equal(await table.locator('input[type="radio"]').isChecked(), true);
            assert.ok((await table.innerText()).includes(await page.evaluate(() => Domus.Utils.formatDate('2025-01-01') + ' – open')));
            assert.ok(!(await table.innerText()).includes(await page.evaluate(() => Domus.Utils.formatCurrency(2400))));
            assert.equal(await dialog.getByRole('heading', {name: 'Create utility report – 2025', exact: true}).count(), 1);
            await dialog.locator('#domus-settlement-next').click();
            assert.deepEqual(await dialog.locator('.domus-settlement-preview th').allTextContents(), ['Tenant', 'Prepayment', 'Maintenance fee', 'Additional <costs>', 'Property tax', 'Credit']);
            assert.equal(await dialog.locator('costs').count(), 0);
            assert.ok(!(await dialog.innerText()).includes(await page.evaluate(() => Domus.Utils.formatCurrency(1380))));
            assert.ok((await dialog.innerText()).includes(await page.evaluate(() => Domus.Utils.formatCurrency(780))));
            const previewHeight = await dialog.locator('.domus-settlement-preview').evaluate(el => el.getBoundingClientRect().height);
            assert.ok(previewHeight < 230, `Compact financial preview: ${previewHeight}px`);
            await page.evaluate(() => {
                Domus.Api.createUnitSettlementReport = async () => ({
                    documents: [{fileId: 42, fileName: 'Utility Bill Statement 2025', fileUrl: 'http://domus.test/report'}],
                    reportPath: '/Reports/utility-2025.md'
                });
                window.OCA = {Viewer: {open: options => { window.reviewedReportPath = options.path; }}};
            });
            await dialog.locator('#domus-create-settlement').click();
            await dialog.locator('.domus-settlement-review').waitFor();
            assert.equal(await dialog.locator('.domus-guided-step.is-current').innerText(), 'Review');
            assert.equal(await dialog.locator('.domus-settlement-review dt').count(), 0);
            assert.deepEqual(await dialog.locator('.domus-settlement-report-row button').allTextContents(), ['Open document']);
            const centers = await dialog.locator('.domus-settlement-report-row').evaluate(el =>
                [...el.children].map(child => { const rect = child.getBoundingClientRect(); return rect.top + rect.height / 2; })
            );
            assert.ok(Math.max(...centers) - Math.min(...centers) < 1, JSON.stringify(centers));
            assert.equal(await dialog.locator('#domus-settlement-preview').count(), 0);
            assert.equal(await dialog.locator(':scope > .domus-modal-footer #domus-settlement-close').count(), 1);
            await page.evaluate(() => { window.open = (...args) => { window.openedReport = args; }; });
            await dialog.getByRole('button', {name: 'Open document', exact: true}).click();
            assert.deepEqual(await page.evaluate(() => window.openedReport), ['http://domus.test/report', '_blank', 'noopener,noreferrer']);
            const layout = await dialog.evaluate(el => ({width: el.clientWidth, scroll: el.scrollWidth}));
            assert.ok(layout.scroll <= layout.width, JSON.stringify(layout));
        }, 'landlord', viewport);
    }

    await test('tenancy identity and locale dates remain readable at narrow widths', async page => {
        await page.setViewportSize({width: 390, height: 844});
        await page.evaluate(() => {
            Domus.Api.get = async () => ({id: 1, unitId: 1, unitLabel: 'Apartment with a very long descriptive name', unitStreet: 'Street with a long name 123', unitCity: 'Munich', partnerName: 'Tenant with a long name', startDate: '2025-01-01', endDate: '2026-12-31', period: '2025-01-01 - 2026-12-31', status: 'active', partners: []});
            Domus.Tenancies.renderDetail(1);
        });
        await page.getByRole('heading', {name: 'Apartment with a very long descriptive name'}).waitFor();
        assert.match(await page.locator('.domus-hero-meta-stack').innerText(), /Street with a long name 123, Munich/);
        assert.equal(await page.locator('.domus-hero-kicker').count(), 0);
        assert.ok(!(await page.locator('.domus-hero-meta-stack').innerText()).includes('2025-01-01'));
        const layout = await page.evaluate(() => ({width: innerWidth, scroll: document.documentElement.scrollWidth}));
        assert.ok(layout.scroll <= layout.width, JSON.stringify(layout));
    });

    await test('tenancy details counts completed fields and opens the existing view and edit dialogs', async page => {
        await page.evaluate(() => {
            window.detailTenancy = {id: 1, unitId: 1, unitLabel: 'Test unit', partnerIds: [2], startDate: '2025-01-01', status: 'active'};
            Domus.Api.get = async () => window.detailTenancy;
            Domus.Api.getPartners = async () => [{id: 2, name: 'Test renter', partnerType: 'tenant'}];
            return Domus.Tenancies.renderDetail(1);
        });
        const link = page.locator('#domus-tenancy-details');
        assert.equal(await link.getAttribute('aria-label'), 'Tenancy details (3/7)');
        await link.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', {name: 'Tenancy details', exact: true});
        await dialog.waitFor();
        await dialog.getByRole('button', {name: 'Edit', exact: true}).click();
        await page.getByRole('dialog', {name: 'Edit Tenancy', exact: true}).waitFor();
        await page.getByRole('button', {name: 'Cancel', exact: true}).click();
        await page.evaluate(() => {
            Object.assign(window.detailTenancy, {baseRent: 950, serviceCharge: 0, deposit: 0, conditions: 'Standard terms'});
            return Domus.Tenancies.renderDetail(1);
        });
        assert.equal(await link.getAttribute('aria-label'), 'Tenancy details (7/7)');
        assert.equal(await page.locator('.domus-completion-circle').evaluate(el => el.style.getPropertyValue('--domus-completion-progress')), '100%');
        await page.setViewportSize({width: 390, height: 844});
        assert.ok(await link.isVisible());
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    });

    await test('owner assignment completion excludes financial fields in building management', async page => {
        await page.evaluate(() => {
            Domus.Api.get = async () => ({assignmentType: 'ownership', id: 1, unitId: 1, unitLabel: 'Test unit', partnerIds: [2], startDate: '2025-01-01', conditions: 'Standard terms', status: 'active'});
            return Domus.Tenancies.renderDetail(1);
        });
        assert.equal(await page.locator('#domus-tenancy-details').getAttribute('aria-label'), 'Owner assignment (4/4)');
    }, 'buildingMgmt');

    await test('failed entity images have an accessible fallback', async page => {
        await page.evaluate(() => {
            const image = document.querySelector('.domus-entity-image img');
            image.dispatchEvent(new Event('error'));
        });
        assert.equal(await page.locator('.domus-entity-image-missing img').isVisible(), false);
        assert.ok(await page.locator('.domus-entity-image-missing').getAttribute('aria-label'));
    });

    await test('unit details opens viewing and editing while delete stays secondary', async page => {
        assert.equal(await page.locator('#domus-unit-edit, #domus-unit-details').count(), 0);
        assert.match(await page.locator('#domus-unit-masterdata').innerText(), /Unit details/);
        assert.equal((await page.locator('#app-content').innerText()).includes('Meter 12345'), false);
        await page.locator('#domus-unit-masterdata').click();
        await page.getByRole('dialog', {name: 'Unit details', exact: true}).waitFor();
        await page.getByRole('dialog', {name: 'Unit details', exact: true}).getByRole('button', {name: 'Edit', exact: true}).click();
        await page.getByRole('dialog', {name: 'Edit unit', exact: true}).waitFor();
        assert.equal(await page.locator('#domus-unit-additionalNotes').inputValue(), 'Meter 12345\nBasement');
        const year = page.locator('#domus-unit-constructionYear');
        assert.equal(await year.inputValue(), '1984');
        await year.fill('1984.5');
        assert.equal(await year.evaluate(el => el.checkValidity()), false);
        await year.fill('');
        assert.equal(await year.evaluate(el => el.checkValidity()), true);
        await year.fill('1984');

        await page.getByRole('dialog', {name: 'Edit unit', exact: true}).getByRole('button', {name: 'Cancel'}).click();
        assert.equal(await page.getByRole('button', {name: 'Delete', exact: true}).isVisible(), false);
        await page.getByRole('button', {name: 'More actions'}).click();
        assert.equal(await page.getByRole('button', {name: 'Delete', exact: true}).isVisible(), true);
        assert.equal(await page.locator('#domus-unit-masterdata').count(), 1);
    });

    await test('landlord section navigation, rent labels, tenancy link and booking context', async page => {
        const sections = page.getByRole('navigation', {name: 'Unit sections'});
        const layout = await page.evaluate(() => {
            const bounds = selector => document.querySelector(selector).getBoundingClientRect();
            const back = bounds('.domus-unit-workspace > .domus-back-button');
            const hero = bounds('.domus-unit-workspace .domus-detail-hero');
            const picture = bounds('.domus-unit-workspace .domus-hero-indicator');
            const metaLines = [...document.querySelectorAll('.domus-unit-workspace .domus-hero-meta-stack > .domus-hero-meta-line')]
                .map(node => node.getBoundingClientRect().top);
            const nav = bounds('.domus-unit-sections');
            const actions = bounds('.domus-unit-direct-actions');
            const cards = bounds('.domus-kpi-tiles-unit-detail');
            return {backBottom: back.bottom, heroTop: hero.top, heroBottom: hero.bottom, pictureWidth: picture.width,
                metaLines, navTop: nav.top, actionsTop: actions.top, cardsTop: cards.top};
        });
        assert.ok(layout.pictureWidth >= 128, `Unit picture is prominent: ${JSON.stringify(layout)}`);
        assert.equal(layout.metaLines.length, 2);
        assert.ok(Math.abs(layout.metaLines[0] - layout.metaLines[1]) <= 1, `Address and size share a line: ${JSON.stringify(layout)}`);
        assert.ok(layout.heroTop - layout.backBottom < 18, `Unit identity follows the Back control: ${JSON.stringify(layout)}`);
        assert.ok(Math.abs(layout.navTop - layout.actionsTop) <= 8, `Sections and actions share a row: ${JSON.stringify(layout)}`);
        assert.ok(layout.cardsTop - layout.heroBottom < 100, `Unit information starts near the header: ${JSON.stringify(layout)}`);
        assert.equal(await page.locator('.domus-unit-direct-actions .domus-dashboard-quick-card-subtitle').count(), 0);
        assert.equal(await sections.getByRole('link', {name: 'Overview'}).getAttribute('aria-current'), 'page');
        await sections.getByRole('link', {name: 'Finances'}).press('Enter');
        await page.getByRole('heading', {name: 'Finances'}).waitFor();
        assert.equal(await page.locator('#domus-unit-kpi-detail .domus-kpi-detail-close').count(), 0);
        assert.equal(await sections.getByRole('link', {name: 'Finances'}).getAttribute('aria-current'), 'page');
        assert.match(await page.locator('.domus-unit-finance-summary').innerText(), /Agreed monthly base rent[\s\S]*950[\s\S]*Agreed annual base rent[\s\S]*11[.,]400[\s\S]*Applied tax rate[\s\S]*25 %/);
        assert.match(await page.locator('.domus-unit-finance-explanation').innerText(), /not recorded payments received[\s\S]*entered bookings[\s\S]*estimates/);
        const yearAction = page.locator('#domus-unit-kpi-detail [data-stat-year-open]').first();
        await yearAction.press('Enter');
        assert.equal(await yearAction.getAttribute('aria-expanded'), 'true');
        await sections.getByRole('link', {name: 'Documents'}).click();
        await page.getByRole('heading', {name: 'Documents'}).waitFor();
        await page.locator('#domus-unit-kpi-detail').getByText('Lease.pdf').waitFor();
        assert.equal(await sections.getByRole('link', {name: 'Documents'}).getAttribute('aria-current'), 'page');
        await sections.getByRole('link', {name: 'Activity'}).click();
        await page.getByRole('heading', {name: 'Activity'}).waitFor();
        await page.getByRole('button', {name: 'Add Action log entry'}).waitFor();
        await page.getByText('Inspection note').waitFor();
        await page.goBack();
        await page.getByRole('heading', {name: 'Documents'}).waitFor();
        await page.goBack();
        await page.getByRole('heading', {name: 'Finances'}).waitFor();
        await sections.getByRole('link', {name: 'Tenancies'}).click();
        await page.getByText('Former renter').waitFor();
        await sections.getByRole('link', {name: 'Overview'}).click();
        await page.getByRole('link', {name: 'Annual base rent'}).click();
        await page.getByRole('heading', {name: 'Finances'}).waitFor();
        await page.evaluate(() => Domus.Router.navigate('unitDetail', [1, 'cost']));
        await page.getByRole('heading', {name: 'Costs'}).waitFor();
        assert.equal(await sections.getByRole('link', {name: 'Finances'}).getAttribute('aria-current'), 'page');
        await page.evaluate(() => Domus.Router.navigate('unitDetail', [1, 'finances']));
        await page.getByRole('heading', {name: 'Finances'}).waitFor();
        await sections.getByRole('link', {name: 'Overview'}).click();
        await page.getByRole('button', {name: 'Show phone number'}).click();
        assert.equal(await sections.getByRole('link', {name: 'Overview'}).getAttribute('aria-current'), 'page');
        assert.equal(await page.locator('.domus-detail-hero [data-current-tenancy-id]').count(), 0);
        await page.locator('[data-current-tenancy-id]').click();
        await page.getByRole('heading', {name: 'Tenancy 3'}).waitFor();
        await page.goBack();
        await page.getByRole('navigation', {name: 'Unit sections'}).waitFor();
        await page.locator('#domus-unit-direct-booking').press('Enter');
        await page.getByRole('dialog', {name: /^Add (booking|Booking or Document)$/}).waitFor();
        assert.equal(await page.locator('input[name="unitId"]').inputValue(), '1');
    });

    await test('unit tenancy names open details from the first cell', async page => {
        await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Tenancies'}).click();
        const table = page.locator('#domus-unit-kpi-detail table.domus-table');
        const firstRow = table.locator('tbody tr').first();
        const name = firstRow.getByRole('link', {name: 'Test renter'});
        assert.equal(await name.getAttribute('href'), '/apps/domus/tenancyDetail/3');
        assert.equal(await name.getAttribute('class').then(value => value.includes('domus-table-primary-action')), true);
        assert.equal(await name.evaluate(element => getComputedStyle(element).textDecorationLine), 'none');
        assert.equal(await name.evaluate(element => getComputedStyle(element.closest('tr')).cursor), 'pointer');
        assert.equal(await firstRow.getByRole('link', {name: 'Email'}).count(), 1);
        assert.equal(await firstRow.getByRole('button', {name: 'Show phone number'}).count(), 1);
        assert.equal(await table.getByRole('link', {name: 'Former renter'}).getAttribute('href'), '/apps/domus/tenancyDetail/4');
        await name.press('Enter');
        await page.getByRole('heading', {name: 'Tenancy 3'}).waitFor();
    });

    await test('tenancy periods appear newest first in shared and main lists', async page => {
        const tenancies = [
            {id: 10, startDate: '2021-10-01', status: 'active'},
            {id: 11, startDate: '2008-01-01', endDate: '2012-12-31', status: 'inactive'},
            {id: 12, startDate: '2013-01-01', endDate: '2017-09-30', status: 'inactive'},
            {id: 13, startDate: '2017-10-01', endDate: '2021-09-30', status: 'inactive'},
            {id: 14, startDate: null, status: 'inactive'}
        ];
        const originalOrder = tenancies.map(item => String(item.id));
        await page.evaluate(items => {
            Domus.UI.renderContent(Domus.Tenancies.renderInline(items, {statusAsBadge: true}));
            window.tenancyFixture = items;
        }, tenancies);
        const rowIds = () => page.locator('#domus-content table tbody tr').evaluateAll(rows => rows.map(row => row.dataset.args));
        assert.deepEqual(await rowIds(), ['10', '13', '12', '11', '14']);
        assert.deepEqual(await page.evaluate(() => window.tenancyFixture.map(item => String(item.id))), originalOrder);
        await page.evaluate(() => {
            Domus.Api.getTenancies = async () => window.tenancyFixture;
            Domus.Tenancies.renderList();
        });
        await page.locator('#domus-content table tbody tr').first().waitFor();
        assert.deepEqual(await rowIds(), ['10', '13', '12', '11', '14']);
        assert.deepEqual(await page.evaluate(() => window.tenancyFixture.map(item => String(item.id))), originalOrder);
    });

    await test('narrow unit workspace keeps section navigation usable', async page => {
        const sections = page.getByRole('navigation', {name: 'Unit sections'});
        const firstScreen = await page.evaluate(() => {
            const rect = selector => document.querySelector(selector).getBoundingClientRect();
            const settings = rect('.domus-nav-settings');
            const menu = rect('.domus-nav-top');
            const menuLinks = [...document.querySelectorAll('.domus-nav-top a')].map(link => link.getBoundingClientRect());
            const links = [...document.querySelectorAll('.domus-unit-section-link')].map(link => link.getBoundingClientRect());
            const title = document.querySelector('#domus-unit-direct-document .domus-dashboard-quick-card-title');
            const word = title.firstChild;
            const characterTops = [...word.textContent.matchAll(/Document/g)].map(match => [...'Document'].map((_, offset) => {
                const range = document.createRange();
                range.setStart(word, match.index + offset);
                range.setEnd(word, match.index + offset + 1);
                return range.getBoundingClientRect().top;
            }));
            return {
                settingsTop: settings.top,
                menuTop: menu.top,
                menuLinksVisible: menuLinks.every(link => link.left >= 0 && link.right <= settings.left),
                cardsTop: rect('.domus-kpi-tiles-unit-detail').top,
                tabsVisible: links.every(link => link.left >= 0 && link.right <= innerWidth && link.bottom <= innerHeight),
                documentWordIntact: characterTops.every(tops => tops.every(top => top === tops[0]))
            };
        });
        assert.ok(Math.abs(firstScreen.settingsTop - firstScreen.menuTop) < 2, JSON.stringify(firstScreen));
        assert.ok(firstScreen.menuLinksVisible, JSON.stringify(firstScreen));
        assert.ok(firstScreen.cardsTop < 844, JSON.stringify(firstScreen));
        assert.ok(firstScreen.tabsVisible, JSON.stringify(firstScreen));
        assert.ok(firstScreen.documentWordIntact, JSON.stringify(firstScreen));
        if (process.env.SCREENSHOT_DIR) {
            await page.screenshot({path: path.join(process.env.SCREENSHOT_DIR, 'unit-phone-overview.png')});
        }
        const pageOverflow = () => page.evaluate(() => ({
            amount: document.documentElement.scrollWidth - window.innerWidth,
            elements: [...document.querySelectorAll('#app-content *')]
                .filter(element => element.getBoundingClientRect().right > window.innerWidth + 1)
                .slice(0, 5)
                .map(element => `${element.tagName}.${element.className}: ${Math.round(element.getBoundingClientRect().right)}`)
        }));
        const overviewOverflow = await pageOverflow();
        assert.ok(overviewOverflow.amount <= 1, `Overview fits the viewport: ${JSON.stringify(overviewOverflow)}`);
        await sections.getByRole('link', {name: 'Finances'}).click();
        if (process.env.SCREENSHOT_DIR) {
            await page.screenshot({path: path.join(process.env.SCREENSHOT_DIR, 'unit-phone-finances.png')});
        }
        const financeOverflow = await pageOverflow();
        assert.ok(financeOverflow.amount <= 1, `Finances fits the viewport: ${JSON.stringify(financeOverflow)}`);
        await sections.getByRole('link', {name: 'Documents'}).press('Enter');
        await page.getByRole('heading', {name: 'Documents'}).waitFor();
        assert.equal(await sections.isVisible(), true);
        assert.equal(await sections.getByRole('link', {name: 'Documents'}).getAttribute('aria-current'), 'page');
        const overflow = await page.evaluate(() => ({
            amount: document.documentElement.scrollWidth - window.innerWidth,
            elements: [...document.querySelectorAll('#app-content *')]
                .filter(element => element.getBoundingClientRect().right > window.innerWidth + 1)
                .slice(0, 5)
                .map(element => `${element.tagName}.${element.className}: ${Math.round(element.getBoundingClientRect().right)}`)
        }));
        assert.ok(overflow.amount <= 1, `No horizontal page overflow: ${JSON.stringify(overflow)}`);
    }, 'landlord', {width: 390, height: 844});

    await test('enlarged text and longer unit labels remain readable on phones', async page => {
        const layout = await page.evaluate(() => {
            document.querySelector('#app-content').style.fontSize = '20px';
            document.querySelector('.domus-nav-settings a span:last-child').textContent = 'Einstellungen';
            document.querySelector('[data-unit-section="documents"]').textContent = 'Dokumente und Dateien';
            document.querySelector('[data-unit-section="activity"]').textContent = 'Aktivitäten';
            document.querySelector('#domus-unit-direct-document .domus-dashboard-quick-card-title').textContent = 'Dokument hinzufügen';
            const settings = document.querySelector('.domus-nav-settings').getBoundingClientRect();
            const menu = document.querySelector('.domus-nav-top').getBoundingClientRect();
            const tabs = [...document.querySelectorAll('.domus-unit-section-link')].map(link => link.getBoundingClientRect());
            return {overflow: document.documentElement.scrollWidth - innerWidth,
                settingsTop: settings.top, menuTop: menu.top,
                tabsVisible: tabs.every(tab => tab.left >= 0 && tab.right <= innerWidth)};
        });
        assert.ok(layout.overflow <= 1, JSON.stringify(layout));
        assert.ok(Math.abs(layout.settingsTop - layout.menuTop) < 2, JSON.stringify(layout));
        assert.ok(layout.tabsVisible, JSON.stringify(layout));
        if (process.env.SCREENSHOT_DIR) {
            await page.screenshot({path: path.join(process.env.SCREENSHOT_DIR, 'unit-phone-enlarged.png')});
        }
    }, 'landlord', {width: 390, height: 844});

    await test('tenant has read-only unit actions', async page => {
        assert.equal(await page.locator('#domus-unit-edit').count(), 0);
        assert.equal(await page.locator('#domus-unit-direct-booking').count(), 0);
        assert.equal(await page.locator('#domus-unit-direct-document').count(), 0);
        assert.equal(await page.locator('#domus-unit-direct-activity').count(), 0);
        await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Tenancies'}).click();
        await page.getByRole('heading', {name: 'My tenancies'}).waitFor();
    }, 'tenant');

    await test('document and activity actions retain the current unit', async page => {
        await page.evaluate(() => {
            window.unitActionCalls = [];
            Domus.Documents.openLinkModal = (...args) => window.unitActionCalls.push(['document', args[0], args[1], args[4]?.propertyId]);
            Domus.ActionLog.openCreateModal = options => window.unitActionCalls.push(['activity', options.entityType, options.entityId]);
        });
        await page.locator('#domus-unit-direct-document').click();
        await page.locator('#domus-unit-direct-activity').click();
        assert.deepEqual(await page.evaluate(() => window.unitActionCalls), [
            ['document', 'unit', '1', 2],
            ['activity', 'unit', '1']
        ]);
    });

    await test('unit documents indicate tenancy assignments beside the file name', async page => {
        await page.evaluate(() => {
            Domus.Api.getDocuments = async () => [
                {id: 61, fileName: 'Lease.pdf', assignedToTenancy: true},
                {id: 62, fileName: 'Invoice.pdf', assignedToTenancy: false}
            ];
        });
        await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Documents'}).click();
        const indicator = page.getByRole('img', {name: 'Assigned to a tenancy'});
        await indicator.waitFor();
        assert.equal(await indicator.count(), 1);
        assert.equal(await indicator.getAttribute('title'), 'Assigned to a tenancy');
        assert.match(await indicator.locator('..').innerText(), /Lease.pdf/);
        assert.equal(await page.locator('[data-doc-info="62"] .domus-document-tenancy-indicator').count(), 0);
        const icon = indicator.locator('.domus-icon-tenancy');
        assert.equal(await icon.count(), 1);
        assert.ok((await icon.boundingBox()).width > 0);
    });

    await test('unit tasks keep dashboard urgency and process identity', async page => {
        await page.evaluate(() => {
            const dueDate = offset => {
                const date = new Date();
                date.setDate(date.getDate() + offset);
                return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
            };
            Domus.Api.getWorkflowRunsByEntity = async () => [
                {id: 11, name: 'Year End 2025', year: 2025, steps: [{id: 21, title: 'Review records', status: 'open', dueDate: dueDate(-2)}]},
                {id: 12, name: 'Year End 2026', year: 2026, steps: [{id: 22, title: 'Review records', status: 'open', dueDate: dueDate(3)}]}
            ];
            Domus.Api.getTasksByEntity = async () => [
                {id: 31, title: 'Call caretaker', status: 'open', dueDate: dueDate(-1)}
            ];
            Domus.Tasks.loadUnitTasks(1);
        });
        await page.locator('#domus-unit-tasks-body .domus-dashboard-task-group-later').waitFor();
        assert.match(await page.locator('#domus-unit-tasks-panel').innerText(), /Needs attention/);
        assert.deepEqual(await page.locator('#domus-unit-tasks-body .domus-dashboard-task-group-title').allTextContents(), ['Overdue 2', 'Later 1']);
        const overdue = await page.locator('#domus-unit-tasks-body .domus-dashboard-task-group-overdue').innerText();
        assert.match(overdue, /Review records[\s\S]*Year End 2025[\s\S]*2 days overdue/);
        assert.match(overdue, /Call caretaker[\s\S]*1 day overdue/);
        assert.ok(!overdue.includes('Year End 2026'));
        const later = await page.locator('#domus-unit-tasks-body .domus-dashboard-task-group-later').innerText();
        assert.match(later, /Review records[\s\S]*Year End 2026[\s\S]*In 3 days/);
    });

    await test('building management retains finance and tenancy sections', async page => {
        const sections = page.getByRole('navigation', {name: 'Unit sections'});
        await sections.getByRole('link', {name: 'Finances'}).click();
        await page.getByRole('heading', {name: 'Finances'}).waitFor();
        await sections.getByRole('link', {name: 'Owner assignments'}).click();
        await page.getByRole('heading', {name: 'Owner assignments'}).waitFor();
    }, 'buildingMgmt');

    await test('unit section switch restores its financial year without moving focus or scroll', async page => {
        await page.evaluate(unitData => {
            Domus.Api.getBookings = async ({unitId, year}) => String(unitId) === '1' && String(year) === '2025'
                ? [{id: 101, unitId: 1, account: '2000', amount: 10, date: '2025-01-01', description: 'Year fixture'}] : [];
            Domus.Api.get = async path => ({...unitData, id: path === '/units/2' ? 2 : 1});
            const root = document.getElementById('app-content');
            root.style.height = '400px';
            root.style.overflow = 'auto';
        }, unit);
        const sections = page.getByRole('navigation', {name: 'Unit sections'});
        await sections.getByRole('link', {name: 'Finances'}).click();
        await page.locator('#domus-unit-kpi-detail tr[data-stat-year="2025"] [data-stat-year-open]').click();
        await page.getByRole('button', {name: /^Edit Booking #101: /}).waitFor();
        await sections.getByRole('link', {name: 'Documents'}).click();
        const scrollBeforeReturn = await page.evaluate(() => {
            const root = document.getElementById('app-content');
            const finances = document.querySelector('[data-unit-section="finances"]');
            finances.focus({preventScroll: true});
            root.scrollTop = 80;
            const scroll = root.scrollTop;
            finances.click();
            return scroll;
        });
        await page.getByRole('button', {name: /^Edit Booking #101: /}).waitFor();
        assert.equal(await page.locator('.domus-stat-year-selected').getAttribute('data-stat-year'), '2025');
        assert.equal(await page.locator('#domus-unit-kpi-detail tr[data-stat-year="2025"] [data-stat-year-open]').getAttribute('aria-expanded'), 'true');
        assert.equal(await page.evaluate(() => document.activeElement.dataset.unitSection), 'finances');
        assert.equal(await page.evaluate(() => document.getElementById('app-content').scrollTop), scrollBeforeReturn);

        await page.evaluate(() => Domus.Router.navigate('unitDetail', [2, 'revenue']));
        await page.getByRole('navigation', {name: 'Unit sections'}).waitFor();
        assert.equal(await page.locator('.domus-stat-year-selected').count(), 0);
        await page.evaluate(() => Domus.Router.navigate('unitDetail', [1, 'revenue']));
        await page.waitForFunction(() => document.querySelector('.domus-stat-year-selected')?.dataset.statYear === '2025');
    });


    await test('unit year copies only reviewed selections and refreshes bookings', async page => {
        await page.evaluate(() => {
            Domus.Accounts.label = () => 'Maintenance';
            const candidates = [
                {id: 51, fingerprint: 'recurring', booking: {account: 2000, amount: 40, date: '2026-04-01', description: 'Recurring fee'}},
                {id: 52, fingerprint: 'one-off', booking: {account: 2000, amount: 75, date: '2026-06-01', description: 'One-off fee with a longer description that wraps on a narrow screen'}},
                {id: 53, alreadyExists: true, booking: {account: 2000, amount: 10, date: '2026-07-01', description: 'Existing fee'}}
            ];
            window.copyCalls = [];
            Domus.Api.previewPreviousYearBookings = async (id, year) => {
                window.copyPreview = [Number(id), year];
                return candidates;
            };
            Domus.Api.copyPreviousYearBookings = async (id, year, selection) => {
                window.copyCalls.push([Number(id), year, selection]);
                if (window.copyCalls.length === 1) throw new Error('Copy failed');
                Domus.Api.getBookings = async () => [{...candidates[0].booking, id: 101, unitId: 1}];
                return {count: 1};
            };
        });
        await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Finances'}).click();
        const selectYear = year => page.locator(`#domus-unit-kpi-detail tr[data-stat-year="${year}"] [data-stat-year-open]`).press('Enter');
        await selectYear(2025);
        assert.equal(await page.getByRole('button', {name: 'Copy bookings from 2024'}).count(), 0);
        await selectYear(2026);
        const copyLabel = 'Copy bookings from 2025';
        const emptyState = page.locator('#domus-unit-bookings-body .domus-empty-state');
        await emptyState.getByRole('button', {name: copyLabel}).press('Enter');
        assert.equal(await emptyState.innerText(), copyLabel);
        const dialog = page.getByRole('dialog', {name: 'Copy bookings to 2026'});
        const recurring = dialog.getByRole('checkbox', {name: /Recurring fee/});
        const copy = dialog.getByRole('button', {name: 'Copy selected bookings'});
        await recurring.waitFor();
        const choices = dialog.locator('[data-copy-choices]');
        assert.deepEqual(await choices.locator('strong').allTextContents(), ['Maintenance', 'Maintenance', 'Maintenance']);
        assert.doesNotMatch(await choices.innerText(), /2000|202[56]/);
        assert.equal(await choices.evaluate(list => list.scrollWidth <= list.clientWidth), true);
        assert.equal(await copy.isDisabled(), true);
        assert.equal(await dialog.getByRole('checkbox', {name: /Existing fee.*Matching booking already exists/}).isDisabled(), true);
        await recurring.focus();
        await recurring.press('Space');
        assert.equal(await dialog.getByRole('checkbox', {name: /One-off fee/}).isChecked(), false);
        await copy.click();
        await dialog.getByRole('alert').getByText('Copy failed').waitFor();
        assert.equal(await recurring.isChecked(), true);
        await copy.click();
        await dialog.waitFor({state: 'detached'});
        await page.getByRole('button', {name: /^Edit Booking #101:/}).waitFor();
        assert.deepEqual(await page.evaluate(() => window.copyPreview), [1, 2026]);
        assert.deepEqual(await page.evaluate(() => window.copyCalls), [
            [1, 2026, {51: 'recurring'}], [1, 2026, {51: 'recurring'}]
        ]);
        assert.equal(await page.locator('.domus-stat-year-selected').getAttribute('data-stat-year'), '2026');
        assert.equal(await page.locator('#domus-unit-bookings-panel').getByRole('button', {name: copyLabel}).count(), 0);
        const moreActions = page.getByRole('button', {name: 'More actions', exact: true});
        await moreActions.press('Enter');
        await page.locator('#domus-unit-action-menu').getByRole('button', {name: copyLabel}).press('Enter');
        await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
        assert.equal(await moreActions.getAttribute('aria-expanded'), 'false');
        assert.equal(await moreActions.evaluate(button => document.activeElement === button), true);
        await selectYear(2025);
        assert.equal(await page.locator('#domus-unit-action-menu').getByText(copyLabel, {exact: true}).count(), 0);
    }, 'landlord', {width: 390, height: 844});

    await test('unit financial year survives booking save, failed refresh and Back', async page => {
        await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Finances'}).click();
        const year = page.locator('#domus-unit-kpi-detail tr[data-stat-year="2025"] [data-stat-year-open]');
        await year.press('Enter');
        await page.locator('#domus-unit-bookings-body .domus-empty-state').waitFor();
        await page.evaluate(() => {
            Domus.Api.createBooking = async () => ({id: 99});
            Domus.Router.register('other', () => Domus.UI.renderContent('<p>Other view</p>'));
        });
        await page.evaluate(() => {
            const root = document.getElementById('app-content');
            root.style.height = '400px'; root.style.overflow = 'auto';
        });
        await page.locator('#domus-add-unit-booking-inline').press('Enter');
        const scrollBeforeSave = await page.evaluate(() => document.getElementById('app-content').scrollTop);
        await page.getByRole('dialog', {name: 'Add booking', exact: true}).waitFor();
        assert.equal(await page.locator('input[name="date"]').inputValue(), '2025-12-31');
        assert.equal(await page.locator('input[name="deliveryDate"]').inputValue(), '2025-12-31');
        assert.match((await page.locator('.domus-booking-assignment-context').allTextContents()).join(' '), /Test unit/);
        await page.locator('[data-role="account"]').first().selectOption('2000');
        await page.locator('[data-role="amount"]').first().fill('10');
        await page.getByRole('button', {name: 'Save', exact: true}).click();
        await page.getByRole('dialog', {name: 'Add booking', exact: true}).waitFor({state: 'detached'});
        await page.waitForFunction(() => !document.querySelector('.domus-unit-workspace')?.hasAttribute('aria-busy'));
        await page.waitForFunction(() => document.querySelector('.domus-stat-year-selected')?.dataset.statYear === '2025');
        assert.equal(await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Finances'}).getAttribute('aria-current'), 'page');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'domus-add-unit-booking-inline');
        assert.equal(await page.evaluate(() => document.getElementById('app-content').scrollTop), scrollBeforeSave);
        await page.evaluate(() => {
            Domus.Api.getUnitStatistics = async () => {throw new Error('Statistics failed');};
            Domus.Units.refreshDetail(1);
        });
        await page.getByText('Statistics failed', {exact: true}).waitFor();
        assert.equal(await year.getAttribute('aria-expanded'), 'true');
        await page.evaluate(stats => {
            Domus.Api.getUnitStatistics = async () => stats;
            Domus.Router.navigate('other');
            Domus.Router.back();
        }, statistics);
        await page.waitForFunction(() => document.querySelector('.domus-stat-year-selected')?.dataset.statYear === '2025');
        assert.equal(await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Finances'}).getAttribute('aria-current'), 'page');

        await page.evaluate(() => {
            const booking = {id: 101, unitId: 1, account: '2000', amount: 10, date: '2025-01-01', description: 'Year fixture'};
            Domus.Api.getBookings = async () => [booking];
            Domus.Api.get = async path => path === '/bookings/101' ? booking : {id: 1, label: 'Test unit', propertyId: 2};
            Domus.Api.updateBooking = async (id, payload) => Object.assign(booking, payload);
            Domus.Api.getDocuments = async () => [];
            Domus.Units.refreshDetail(1);
        });
        await page.getByRole('button', {name: /^Edit Booking #101: /}).waitFor();
        await page.getByRole('button', {name: /^Edit Booking #101: /}).press('Enter');
        await page.getByRole('dialog', {name: 'Edit booking', exact: true}).waitFor();
        await page.getByRole('textbox', {name: 'Description', exact: true}).fill('Edited year fixture');
        await page.getByRole('button', {name: 'Save', exact: true}).click();
        await page.getByRole('dialog', {name: 'Edit booking', exact: true}).waitFor({state: 'detached'});
        await page.waitForFunction(() => document.querySelector('.domus-stat-year-selected')?.dataset.statYear === '2025' && document.activeElement.matches('[data-domus-booking-edit]') && document.activeElement.closest('[data-booking-id]')?.dataset.bookingId === '101');
    });

    for (const confirmStep of [false, true]) {
        await test(`year warnings ${confirmStep ? 'omit the booking action on confirmation' : 'link to bookings from completion checks'}`, async page => {
            await page.getByRole('navigation', {name: 'Unit sections'}).getByRole('link', {name: 'Finances'}).click();
            await page.evaluate(hasBookings => {
                window.yearCalls = [];
                Domus.Api.getAccounts = async () => [{number: '2000', label: 'Missing expense'}];
                Domus.Api.getBookings = async filter => {
                    window.bookingFilter = filter;
                    return hasBookings ? [{id: 101, unitId: 1, account: '2000', amount: -10, date: '2025-12-31'}] : [];
                };
                Domus.Api.closeBookingYear = async () => window.yearCalls.push('closed');
            }, confirmStep);
            await page.evaluate(() => Domus.Units.openYearStatusModal(1, {revenue: {rows: [
                {year: 2026, isProvisional: true}, {year: 2025, isProvisional: true}
            ]}}));
            const dialog = page.getByRole('dialog').filter({has: page.locator('.domus-year-status-form')});
            await dialog.locator('select[name="year"]').selectOption('2025');
            await dialog.getByRole('button', {name: 'Next', exact: true}).click();
            await dialog.getByRole('button', {name: 'Check bookings', exact: true}).waitFor();
            if (confirmStep) {
                await dialog.getByRole('button', {name: 'Next', exact: true}).click();
                assert.equal(await dialog.getByRole('button', {name: 'Check bookings', exact: true}).count(), 0);
                assert.deepEqual(await dialog.locator('.domus-modal-footer button').allTextContents(), ['Back', 'Close year']);
                assert.equal(await dialog.locator('.domus-modal-footer button.primary').innerText(), 'Close year');
                return;
            }
            assert.equal(await dialog.locator('.domus-modal-footer button.primary').innerText(), 'Check bookings');
            await dialog.getByRole('button', {name: 'Check bookings', exact: true}).click();
            await dialog.waitFor({state: 'detached'});
            await page.waitForFunction(() => {
                const body = document.getElementById('domus-unit-bookings-body');
                return body === document.activeElement || body?.contains(document.activeElement);
            });
            assert.equal(await page.locator('.domus-stat-year-selected').getAttribute('data-stat-year'), '2025');
            assert.deepEqual(await page.evaluate(() => window.bookingFilter), {unitId: 1, year: '2025'});
            assert.deepEqual(await page.evaluate(() => window.yearCalls), []);
            assert.equal(await page.evaluate(() => document.activeElement.tagName), 'TABLE');
            await page.waitForFunction(() => {
                const rect = document.getElementById('domus-unit-bookings-panel').getBoundingClientRect();
                return rect.top >= 0 && rect.top < innerHeight;
            });
        }, 'landlord', confirmStep ? {width: 390, height: 844} : {width: 1280, height: 900});
    }

    await test('year closing checks only primary 2* accounts and allows closing with advisory errors', async page => {
        await page.evaluate(() => {
            window.yearCalls = [];
            Domus.Api.getAccounts = async () => [
                {number: '1000', label: 'Revenue'},
                {number: '2000', label: 'Maintenance <cost>', children: [
                    {number: '2001', label: 'Missing child account'},
                    {number: '2010', label: 'Booked child account'}
                ]},
                {number: '2990', label: 'Zero total'},
                {number: '2300', label: 'Missing booking'},
                {number: '2500', label: 'Negative total', status: 'disabled'}
            ];
            Domus.Api.getBookings = async filter => {
                window.bookingFilter = filter;
                return [{account: 2000, amount: 12.34}, {account: 2000, amount: 0.01},
                    {account: 2010, amount: 4}, {account: 2990, amount: 10},
                    {account: 2990, amount: -10}, {account: 2500, amount: -3}];
            };
            Domus.Api.closeBookingYear = async (year, scope) => window.yearCalls.push({year, scope});
            Domus.Units.openYearStatusModal(1, {revenue: {rows: [{year: 2026, isProvisional: true}]}}, () => { window.yearRefreshed = true; });
        });
        const dialog = page.getByRole('dialog').filter({has: page.locator('.domus-year-status-form')});
        await dialog.getByRole('button', {name: 'Next', exact: true}).click();
        await dialog.locator('tbody tr').first().waitFor();
        assert.equal(await dialog.locator('tbody tr').count(), 4);
        assert.equal(await dialog.getByText('Missing child account', {exact: true}).count(), 0);
        assert.equal(await dialog.getByText('Booked child account', {exact: true}).count(), 0);
        assert.equal(await dialog.locator('.domus-guided-content h3').count(), 0);
        assert.equal(await dialog.locator('.domus-year-check-pass').count(), 1);
        assert.equal(await dialog.locator('.domus-year-check-fail').count(), 3);
        assert.match(await dialog.locator('tbody tr').first().innerText(), /Maintenance <cost>/);
        const value = await page.evaluate(() => Domus.Utils.formatCurrency(12.35));
        assert.equal(await dialog.locator('tbody tr').first().locator('td').nth(1).innerText(), value);
        assert.deepEqual(await page.evaluate(() => window.bookingFilter), {unitId: 1, year: 2026});
        assert.deepEqual(await page.evaluate(() => window.yearCalls), []);
        await dialog.getByRole('button', {name: 'Next', exact: true}).click();
        assert.match(await dialog.innerText(), /3 accounts need attention/);
        await dialog.getByRole('button', {name: 'Close year', exact: true}).click();
        await dialog.waitFor({state: 'detached'});
        assert.deepEqual(await page.evaluate(() => window.yearCalls), [{year: 2026, scope: {unitId: 1}}]);
        assert.equal(await page.evaluate(() => window.yearRefreshed), true);
    });

    await test('year checks retry failed loads, ignore stale responses, and confirm reopening', async page => {
        await page.evaluate(() => {
            window.yearCalls = [];
            Domus.Api.getAccounts = async () => [{number: '2100', label: 'Maintenance'}];
            Domus.Api.getBookings = () => new Promise(resolve => { window.resolveOldYear = resolve; });
            Domus.Api.reopenBookingYear = async (year, scope) => window.yearCalls.push({year, scope});
            Domus.Units.openYearStatusModal(1, {revenue: {rows: [
                {year: 2026, isProvisional: true}, {year: 2025, isProvisional: true}, {year: 2024, isProvisional: false}
            ]}}, null, {defaultYear: 2025});
        });
        const dialog = page.getByRole('dialog').filter({has: page.locator('.domus-year-status-form')});
        assert.equal(await dialog.locator('select').inputValue(), '2025');
        assert.equal(await dialog.locator('.domus-modal-header h3').innerText(), 'Close year 2025');
        await dialog.getByRole('button', {name: 'Next', exact: true}).click();
        assert.equal(await dialog.getByRole('button', {name: 'Next', exact: true}).isDisabled(), true);
        await dialog.getByRole('button', {name: 'Back', exact: true}).click();
        await page.evaluate(() => {
            Domus.Api.getBookings = async () => { throw new Error('Bookings unavailable'); };
        });
        await dialog.locator('select').selectOption('2026');
        assert.equal(await dialog.locator('.domus-modal-header h3').innerText(), 'Close year 2026');
        await dialog.getByRole('button', {name: 'Next', exact: true}).click();
        await dialog.getByRole('button', {name: 'Retry', exact: true}).waitFor();
        await page.evaluate(() => window.resolveOldYear([{account: 2100, amount: 999}]));
        assert.match(await dialog.innerText(), /Bookings unavailable/);
        assert.equal(await dialog.getByRole('button', {name: 'Next', exact: true}).isDisabled(), true);
        await page.evaluate(() => { Domus.Api.getBookings = async () => [{account: 2100, amount: 50}]; });
        await dialog.getByRole('button', {name: 'Retry', exact: true}).click();
        await dialog.locator('.domus-year-check-pass').waitFor();
        await dialog.getByRole('button', {name: 'Back', exact: true}).click();
        await dialog.locator('select').selectOption('2024');
        assert.equal(await dialog.locator('.domus-modal-header h3').innerText(), 'Reopen year 2024');
        await dialog.getByRole('button', {name: 'Next', exact: true}).click();
        assert.equal(await dialog.locator('table').count(), 0);
        assert.match(await dialog.innerText(), /Reopen year 2024/);
        await dialog.getByRole('button', {name: 'Reopen year', exact: true}).click();
        await dialog.waitFor({state: 'detached'});
        assert.deepEqual(await page.evaluate(() => window.yearCalls), [{year: 2024, scope: {unitId: 1}}]);
    });

    await test('year closing stays readable on phones and recovers from a failed save', async page => {
        await page.evaluate(() => {
            Domus.Api.getAccounts = async () => [{number: '2100', label: 'Maintenance costs with a longer descriptive account name'}];
            Domus.Api.getBookings = async () => [];
            Domus.Api.closeBookingYear = async () => { throw new Error('Closing unavailable'); };
            Domus.Units.openYearStatusModal(1, {revenue: {rows: [{year: 2026, isProvisional: true}]}});
        });
        const dialog = page.getByRole('dialog').filter({has: page.locator('.domus-year-status-form')});
        await dialog.getByRole('button', {name: 'Next', exact: true}).press('Enter');
        await dialog.locator('.domus-year-check-fail').waitFor();
        const layout = await dialog.evaluate(el => ({width: el.clientWidth, scroll: el.scrollWidth}));
        assert.ok(layout.scroll <= layout.width, JSON.stringify(layout));
        await dialog.getByRole('button', {name: 'Next', exact: true}).click();
        await dialog.getByRole('button', {name: 'Close year', exact: true}).click();
        await page.waitForFunction(() => document.body.textContent.includes('Closing unavailable'));
        assert.equal(await dialog.getByRole('button', {name: 'Close year', exact: true}).isEnabled(), true);
        await dialog.getByRole('button', {name: 'Back', exact: true}).click();
        await dialog.locator('.domus-year-check-fail').waitFor();
        assert.equal(await dialog.getByRole('button', {name: 'Cancel', exact: true}).count(), 0);
        await dialog.getByRole('button', {name: 'Close modal', exact: true}).click();
        await dialog.waitFor({state: 'detached'});
    }, 'landlord', {width: 390, height: 844});

    async function prepareMove(page, loseResponse = false, missingDocuments = []) {
        await page.evaluate(({unitData, loseResponse, missingDocuments}) => {
            let saved = {status: 'new'};
            let lost = false;
            window.moveCalls = [];
            Domus.Api.get = async path => {
                if (path === '/units/1') return {...unitData, propertyId: null};
                if (path === '/teams') return {teams: [{teamId: 'team-a', displayName: 'Management', role: 'admin'}]};
                if (path === '/units/1/move') return saved;
                return null;
            };
            Domus.Api.post = async (path, data) => {
                window.moveCalls.push({path, data});
                if (path === '/rules/evaluate') return {alerts: [], createdTasks: 0};
                if (path.endsWith('/preview')) return {missingDocuments, token: 'preview-token', destination: 'Management', files: 3, folders: 2, bytes: 100, tenancies: 1, bookings: 2, contacts: 1, tasks: 0, workflowRuns: 1, taskSteps: 4, activities: 2, sourceFolderMissing: true};
                if (path.endsWith('/start')) {
                    saved = {status: 'copying', teamId: 'team-a', copied: 1, total: 5, verified: 0};
                    if (loseResponse && !lost) { lost = true; throw new Error('Connection lost'); }
                    return saved;
                }
                if (path.endsWith('/advance')) return saved = {...saved, status: 'complete'};
                if (path.endsWith('/cancel')) return saved = {...saved, status: 'cancelled'};
                throw new Error('Unexpected request: ' + path);
            };
            Domus.Units.renderDetail(1);
        }, {unitData: unit, loseResponse, missingDocuments});
        await page.locator('#domus-unit-move').waitFor({state: 'attached'});
        await page.getByRole('button', {name: 'More actions', exact: true}).click();
        await page.getByRole('button', {name: 'Move to Team…', exact: true}).click();
        const dialog = page.getByRole('dialog', {name: 'Move to Team…', exact: true});
        await dialog.getByRole('button', {name: 'Review move', exact: true}).click();
        await dialog.getByText('3 files and 2 folders (100 bytes).', {exact: true}).waitFor();
        await dialog.getByText('Standalone tasks: 0. Processes: 1. Process steps: 4.', {exact: true}).waitFor();
        await dialog.getByText('Activities: 2.', {exact: true}).waitFor();
        await dialog.getByText('The configured source folder was not found. Check the document location before continuing. A new unit folder will be created and accessible linked files will be copied.', {exact: true}).waitFor();
        assert.equal(await page.evaluate(() => window.moveCalls.filter(call => call.path.endsWith('/start')).length), 0, 'Preview does not start a move');
        return dialog;
    }

    await test('unit move reviews the destination and resumes a lost start response', async page => {
        const dialog = await prepareMove(page, true);
        await dialog.getByRole('button', {name: 'Move unit', exact: true}).click();
        await dialog.getByText('Connection lost', {exact: true}).waitFor();
        await dialog.getByRole('button', {name: 'Resume move', exact: true}).click();
        await dialog.getByRole('button', {name: 'Open in Team', exact: true}).waitFor();
        assert.equal(await page.evaluate(() => window.moveCalls.filter(call => call.path.endsWith('/start')).length), 1);
        assert.equal(await page.evaluate(() => window.moveCalls.find(call => call.path.endsWith('/start')).data.token), 'preview-token');
        await dialog.getByText('Unit moved. Original files retained.', {exact: true}).waitFor();
    });

    await test('missing move documents require explicit consent and optional cleanup', async page => {
        const dialog = await prepareMove(page, false, [{fileId: 11446, references: 'Tenancy "2025-01-01" (ID 20), document "Contract.pdf" (attachment ID 71)'}]);
        await dialog.getByText(/File ID 11446:.*Contract.pdf/).waitFor();
        const move = dialog.getByRole('button', {name: 'Move unit', exact: true});
        const ignore = dialog.getByRole('checkbox', {name: 'Continue without these document files', exact: true});
        const cleanup = dialog.getByRole('checkbox', {name: 'Remove their document links when the move completes', exact: true});
        assert.equal(await move.isEnabled(), false);
        assert.equal(await cleanup.isEnabled(), false);
        await ignore.check();
        assert.equal(await move.isEnabled(), true);
        assert.equal(await cleanup.isChecked(), false);
        await cleanup.check();
        await ignore.uncheck();
        assert.equal(await cleanup.isChecked(), false);
        assert.equal(await move.isEnabled(), false);
        await ignore.check();
        await cleanup.check();
        await move.click();
        await dialog.getByRole('button', {name: 'Open in Team', exact: true}).waitFor();
        const request = await page.evaluate(() => window.moveCalls.find(call => call.path.endsWith('/start')).data);
        assert.equal(request.ignoreMissingDocuments, true);
        assert.equal(request.removeMissingLinks, true);
    }, 'landlord', {width: 390, height: 844});

    await test('unit move cancellation keeps copies and fits a phone', async page => {
        const dialog = await prepareMove(page, true);
        await dialog.getByRole('button', {name: 'Move unit', exact: true}).click();
        await dialog.getByText('Connection lost', {exact: true}).waitFor();
        await dialog.getByRole('button', {name: 'Cancel move', exact: true}).click();
        await dialog.getByText('Move cancelled. Original files and any destination copies are retained.', {exact: true}).waitFor();
        const size = await dialog.evaluate(el => ({width: el.clientWidth, scroll: el.scrollWidth}));
        assert.ok(size.scroll <= size.width, JSON.stringify(size));
        assert.equal(await page.evaluate(() => window.moveCalls.some(call => call.path.endsWith('/cancel'))), true);
    }, 'landlord', {width: 390, height: 844});

    await test('selected Team downloads unit export in its own scope', async page => {
        let exportHeaders;
        await page.route('**/units/1/export', async route => {
            exportHeaders = route.request().headers();
            await route.fulfill({contentType: 'application/json', body: JSON.stringify({teamId: 'team-a', unit: {id: 1, label: 'Shared unit'}})});
        });
        await page.evaluate(() => {
            Domus.state.managementContext = {activeTeamId: 'team-a', teamRole: 'member', permissions: {managePortfolio: false}};
            return Domus.Units.renderDetail(1);
        });
        await page.getByRole('button', {name: 'More actions', exact: true}).click();
        const downloading = page.waitForEvent('download');
        await page.locator('#domus-unit-export').click();
        const download = await downloading;
        assert.match(download.suggestedFilename(), /^domus-unit-shared-unit-.*\.json$/);
        assert.equal(exportHeaders['x-domus-team'], 'team-a');
    });

    for (const [sourceTeam, targetTeam] of [[null, null], [null, 'team-a'], ['team-b', null], ['team-b', 'team-a'], ['team-a', 'team-a']]) {
        await test(`unit import from ${sourceTeam || 'Personal'} to ${targetTeam || 'Personal'}`, async page => {
            let imported;
            await page.route('**/units/import', async route => {
                imported = {headers: route.request().headers(), body: route.request().postDataJSON()};
                await route.fulfill({contentType: 'application/json', body: JSON.stringify({unitId: 1, warnings: []})});
            });
            await page.evaluate(teamId => {
                Domus.state.managementContext = {activeTeamId: teamId, teamRole: 'admin', permissions: {managePortfolio: true}};
                Domus.Api.getUnitsStatisticsOverview = async () => ({rows: []});
                Domus.Units.renderList();
            }, targetTeam);
            await page.locator('#domus-unit-import').click();
            await page.locator('#domus-unit-import-file').setInputFiles({
                name: 'unit.json', mimeType: 'application/json',
                buffer: Buffer.from(JSON.stringify({teamId: sourceTeam, unit: {label: 'Imported unit'}}))
            });
            await page.locator('#domus-unit-import-submit').click();
            await page.locator('#domus-unit-import-form').waitFor({state: 'detached'});
            assert.equal(imported.headers['x-domus-team'], targetTeam || 'Personal');
            assert.equal(imported.body.payload.teamId, sourceTeam);
            assert.equal(imported.body.payload.unit.label, 'Imported unit');
        });
    }

    await browser.close();
    if (failures) process.exitCode = 1;
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
