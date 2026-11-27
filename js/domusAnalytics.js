/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
(function() {
    'use strict';
    window.Domus = window.Domus || {};

    Domus.Analytics = (function() {
        let chartInstance = null;
        let requestId = 0;
        let view = null;
        let data = null;
        let filtersReady = false;
        let options = [];
        let units = [];
        let properties = [];
        let stateRole = null;
        let state = { preset: 'annual', year: '', unitId: '', propertyId: '', accounts: [], account: '', search: '', metric: 'baseRent' };
        const escape = value => Domus.Utils.escapeHtml(String(value));
        const normalize = value => String(value).replace(/^0+/, '') || '0';
        const presets = () => [
            { value: 'portfolio', label: t('domus', 'Portfolio development') },
            { value: 'annual', label: t('domus', 'Annual booking breakdown') },
            { value: 'trend', label: t('domus', 'Yearly booking trend') },
            { value: 'yearClosing', label: t('domus', 'Year closing status') },
            { value: 'custom', label: t('domus', 'Custom accounts') }
        ];
        const metrics = () => [
            { value: 'baseRent', label: t('domus', 'Annual base rent') },
            { value: 'netProfit', label: t('domus', 'Estimated annual net profit') },
            { value: 'netRentability', label: t('domus', 'Estimated profitability') },
            { value: 'acquisitionCosts', label: t('domus', 'Total acquisition costs') }
        ];
        const option = (value, label) => '<option value="' + escape(value) + '">' + escape(label) + '</option>';
        const filter = (id, label, html) => '<label class="domus-analytics-filter"><span id="domus-analytics-' + id + '-label">' + escape(label) + '</span><select aria-labelledby="domus-analytics-' + id + '-label" id="domus-analytics-' + id + '">' + html + '</select></label>';
        const element = id => document.getElementById('domus-analytics-' + id);

        function render() {
            const role = Domus.Role.isBuildingMgmtView() ? 'management' : 'landlord';
            if (stateRole !== role) {
                state = { preset: 'annual', year: '', unitId: '', propertyId: '', accounts: [], account: '', search: '', metric: 'baseRent' };
                stateRole = role;
            }
            view = Domus.Router.beginView();
            ++requestId;
            destroyChart();
            data = null;
            // Include disabled accounts: historical bookings remain relevant.
            options = Domus.Accounts.toOptions(false, null, true);
            Domus.UI.renderContent(buildLayout());
            Domus.UI.onContentDispose(destroyChart);
            element('preset').value = state.preset;
            element('account').value = state.account;
            element('search').value = state.search;
            bindControls();
            showPresetControls();
            loadFilters(view);
        }

        function buildLayout() {
            return '<div class="domus-analytics-layout"><div class="domus-analytics-panel">' +
                filter('preset', t('domus', 'View'), presets().map(p => option(p.value, p.label)).join('')) +
                (Domus.Role.isBuildingMgmtView() ? filter('property', t('domus', 'Property'), option('', t('domus', 'All properties'))) : '') +
                filter('account', t('domus', 'Account'), option('', t('domus', 'All accounts')) + [...new Map(options.map(o => [normalize(o.value), o])).values()].map(o => option(normalize(o.value), o.label)).join('')) +
                filter('unit', t('domus', 'Unit'), option('', t('domus', 'All units'))) +
                filter('year', t('domus', 'Year'), option('', t('domus', 'Latest year with bookings'))) +
                '<div id="domus-analytics-portfolio-controls" hidden>' +
                filter('metric', t('domus', 'Trend metric'), metrics().map(metric => option(metric.value, metric.label)).join('')) + '</div>' +
                '<div id="domus-analytics-custom" hidden><label class="domus-analytics-filter" for="domus-analytics-search">' + escape(t('domus', 'Search accounts')) +
                '<input id="domus-analytics-search" type="search"></label><fieldset class="domus-analytics-accounts"><legend>' + escape(t('domus', 'Accounts')) + '</legend>' +
                options.map((o, index) => '<label class="domus-analytics-account" data-search="' + escape(o.label.toLocaleLowerCase()) + '"><input type="checkbox" value="' + escape(o.value) + '" id="domus-analytics-account-' + index + '"' + (state.accounts.includes(normalize(o.value)) ? ' checked' : '') + '><span>' + escape(o.label) + '</span></label>').join('') +
                '<p id="domus-analytics-search-empty" hidden>' + escape(t('domus', 'No matching accounts.')) + '</p></fieldset></div>' +
                '<p id="domus-analytics-hint" class="domus-analytics-hint">' + escape(t('domus', 'Recorded bookings only. Each account shows its own postings; parent accounts do not include child accounts.')) + '</p>' +
                '<button id="domus-analytics-retry" type="button" hidden>' + escape(t('domus', 'Retry')) + '</button></div>' +
                '<div class="domus-analytics-results"><p id="domus-analytics-context"></p><p id="domus-analytics-status" role="status" aria-live="polite"></p>' +
                '<div id="domus-analytics-summary" class="domus-kpi-tiles domus-analytics-summary" hidden></div>' +
                '<div class="domus-analytics-chart" hidden><canvas id="domus-analytics-chart" role="img" aria-label="' + escape(t('domus', 'Recorded bookings by account')) + '"></canvas></div>' +
                '<div id="domus-analytics-values" class="domus-analytics-values" tabindex="0" role="region" aria-label="' + escape(t('domus', 'Booking totals')) + '"></div></div></div>';
        }

        function bindControls() {
            element('preset').addEventListener('change', event => {
                state.preset = event.target.value;
                showPresetControls();
                updateChart();
            });
            element('account').addEventListener('change', event => {
                state.account = event.target.value;
                updateChart();
            });
            element('year').addEventListener('change', event => {
                state.year = event.target.value;
                draw();
            });
            element('property')?.addEventListener('change', event => {
                state.propertyId = event.target.value;
                state.unitId = '';
                populateUnits();
                updateChart();
            });
            element('unit').addEventListener('change', event => {
                state.unitId = event.target.value;
                updateChart();
            });
            element('metric').addEventListener('change', event => {
                state.metric = event.target.value;
                draw();
            });
            element('custom').addEventListener('change', () => {
                state.accounts = Array.from(element('custom').querySelectorAll('input[type="checkbox"]:checked')).map(input => normalize(input.value));
                updateChart();
            });
            element('search').addEventListener('input', event => {
                state.search = event.target.value;
                searchAccounts();
            });
            element('retry').addEventListener('click', () => loadFilters(view));
        }

        function showPresetControls() {
            const yearClosing = state.preset === 'yearClosing';
            const portfolio = state.preset === 'portfolio';
            element('account').closest('label').hidden = portfolio || yearClosing || state.preset === 'custom';
            element('custom').hidden = state.preset !== 'custom';
            element('portfolio-controls').hidden = !portfolio;
            element('values').classList.toggle('domus-analytics-performance', portfolio);
            element('values').classList.toggle('domus-analytics-year-closing', yearClosing);
            element('unit').closest('label').hidden = yearClosing;
            element('year').closest('label').hidden = portfolio || yearClosing;
            element('metric').value = state.metric;
            if (yearClosing) {
                element('hint').innerHTML = yearClosingIcon(false, true) + ' · ' + yearClosingIcon(true, true);
            } else {
                element('hint').textContent = portfolio
                    ? t('domus', 'Development across all years. Rent and net profit are yearly totals. Annual net profit uses agreed rent and recorded unit costs after estimated taxes. Profitability divides this profit by current acquisition costs. Property-level postings are excluded.')
                    : t('domus', 'Recorded bookings only. Each account shows its own postings; parent accounts do not include child accounts.');
            }
            searchAccounts();
        }

        function searchAccounts() {
            const query = state.search.trim().toLocaleLowerCase();
            let matches = 0;
            element('custom').querySelectorAll('[data-search]').forEach(label => {
                label.hidden = !label.dataset.search.includes(query);
                if (!label.hidden) ++matches;
            });
            element('search-empty').hidden = matches > 0;
        }

        function populateUnits() {
            const select = element('unit');
            const visible = units.filter(unit => !state.propertyId || String(unit.propertyId) === state.propertyId);
            if (!visible.some(unit => String(unit.id) === state.unitId)) state.unitId = '';
            select.innerHTML = option('', t('domus', 'All units')) + visible.map(unit => {
                const property = properties.find(p => String(p.id) === String(unit.propertyId));
                const label = [unit.label || unit.name || String(unit.id), property?.name].filter(Boolean).join(' · ');
                return option(unit.id, label);
            }).join('');
            select.value = state.unitId;
        }

        function loadFilters(requestView) {
            filtersReady = false;
            element('retry').hidden = true;
            element('status').textContent = t('domus', 'Loading…');
            element('unit').disabled = true;
            if (element('property')) element('property').disabled = true;
            Promise.all([Domus.Api.getUnits(), Domus.Role.isBuildingMgmtView() ? Domus.Api.getProperties() : Promise.resolve([])])
                .then(([unitList, propertyList]) => {
                    if (!requestView.isCurrent() || !element('unit')) return;
                    units = unitList || [];
                    properties = propertyList || [];
                    const select = element('property');
                    if (select) {
                        if (!properties.some(p => String(p.id) === state.propertyId)) state.propertyId = '';
                        select.innerHTML = option('', t('domus', 'All properties')) + properties.map(p => option(p.id, p.name || String(p.id))).join('');
                        select.value = state.propertyId;
                        select.disabled = false;
                    }
                    populateUnits();
                    element('unit').disabled = false;
                    filtersReady = true;
                    updateChart();
                })
                .catch(() => {
                    if (!requestView.isCurrent() || !element('status')) return;
                    ++requestId;
                    data = null;
                    clearResults();
                    element('status').textContent = t('domus', 'Could not load the unit and property filters. Please retry.');
                    element('retry').hidden = false;
                });
        }

        function getSelectedAccounts() {
            const selected = state.preset === 'custom' ? options.filter(o => state.accounts.includes(normalize(o.value))) : options.filter(o => !state.account || normalize(o.value) === state.account);
            // Totals are direct postings, not rollups. Request each number exactly once.
            return [...new Map(selected.map(o => [normalize(o.value), { number: normalize(o.value), label: o.label }])).values()];
        }

        function updateChart() {
            if (!filtersReady) return;
            const currentRequest = ++requestId;
            const requestView = view;
            data = null;
            clearResults();
            updateContext();
            element('retry').hidden = true;
            element('year').disabled = true;
            if (state.preset === 'portfolio') {
                loadPortfolio(currentRequest, requestView);
                return;
            }
            if (state.preset === 'yearClosing') {
                loadYearClosingStatus(currentRequest, requestView);
                return;
            }
            const accounts = getSelectedAccounts();
            if (!accounts.length) {
                element('status').textContent = state.preset === 'custom' ? t('domus', 'Select accounts to view recorded bookings.') : t('domus', 'No accounts available.');
                return;
            }
            element('status').textContent = t('domus', 'Loading…');
            Domus.Api.getAccountTotals(accounts.map(a => a.number), { unitId: state.unitId, propertyId: state.propertyId })
                .then(result => {
                    if (!requestView.isCurrent() || currentRequest !== requestId || !element('status')) return;
                    if (!Array.isArray(result?.years) || !result.series || typeof result.series !== 'object') throw new Error('Invalid statistics response');
                    data = result;
                    draw();
                })
                .catch(() => {
                    if (!requestView.isCurrent() || currentRequest !== requestId || !element('status')) return;
                    clearResults();
                    element('status').textContent = t('domus', 'Could not load recorded bookings. Please retry.');
                    element('retry').hidden = false;
                });
        }

        function loadPortfolio(currentRequest, requestView) {
            element('status').textContent = t('domus', 'Loading…');
            Domus.Api.getPortfolioPerformance({unitId: state.unitId, propertyId: state.propertyId})
                .then(result => {
                    if (!requestView.isCurrent() || currentRequest !== requestId || !element('status')) return;
                    if (!Array.isArray(result?.years) || !Array.isArray(result.trend)) throw new Error('Invalid performance response');
                    data = result;
                    draw();
                })
                .catch(() => {
                    if (!requestView.isCurrent() || currentRequest !== requestId || !element('status')) return;
                    data = null;
                    clearResults();
                    element('status').textContent = t('domus', 'Could not load portfolio development. Please retry.');
                    element('retry').hidden = false;
                });
        }

        async function loadYearClosingStatus(currentRequest, requestView) {
            element('status').textContent = t('domus', 'Loading…');
            try {
                const result = await Domus.Api.getYearClosingStatus(state.propertyId);
                if (!requestView.isCurrent() || currentRequest !== requestId || !element('status')) return;
                if (!Array.isArray(result?.years) || !Array.isArray(result.units)) throw new Error('Invalid year closing response');
                data = result;
                draw();
            } catch {
                if (!requestView.isCurrent() || currentRequest !== requestId || !element('status')) return;
                data = null;
                clearResults();
                element('status').textContent = t('domus', 'Could not load year closing status. Please retry.');
                element('retry').hidden = false;
            }
        }

        function yearClosingIcon(closed, withLabel = false) {
            const label = escape(closed ? t('domus', 'Closed') : t('domus', 'Open'));
            const icon = '<span class="domus-year-closing-icon ' + (closed ? 'domus-year-closing-closed' : 'domus-year-closing-open') + '"';
            return withLabel
                ? icon + ' aria-hidden="true">' + (closed ? '✓' : '○') + '</span> ' + label
                : icon + ' role="img" aria-label="' + label + '" title="' + label + '">' + (closed ? '✓' : '○') + '</span>';
        }

        function drawYearClosingStatus() {
            const years = data.years;
            updateContext(years.length > 1 ? [years[years.length - 1], years[0]] : years);
            if (!data.units.length) {
                element('status').textContent = t('domus', 'No units available for this scope.');
                return;
            }

            const labels = new Map(properties.map(property => [String(property.id), property.name]));
            const rows = data.units.map(unit => ({
                ...unit,
                name: [unit.label || String(unit.unitId), labels.get(String(unit.propertyId))].filter(Boolean).join(' · ')
            })).sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true}));
            const openIcon = yearClosingIcon(false);
            const closedIcon = yearClosingIcon(true);
            const table = Domus.UI.buildTable([t('domus', 'Unit'), ...years], rows.map(unit => {
                const closedYears = new Set(unit.closedYears);
                return {
                    cells: [{content: escape(unit.name), rowHeader: true}, ...years.map(year => closedYears.has(year) ? closedIcon : openIcon)],
                    dataset: {navigate: 'unitDetail', args: unit.unitId}
                };
            }), {wrapPanel: false});
            element('values').setAttribute('aria-label', t('domus', 'Year closing status'));
            element('values').innerHTML = '<details open><summary>' + escape(t('domus', 'Details by unit and year')) + '</summary>' + table + '</details>';
            element('status').textContent = '';
            Domus.UI.bindRowNavigation();
        }

        function drawPortfolio() {
            const years = data.years.map(String);
            updateContext(years.length > 1 ? [years[0], years[years.length - 1]] : years);
            if (!data.trend.length) {
                element('status').textContent = data.unitCount ? t('domus', 'No financial history available for this scope.') : t('domus', 'No units available for this scope.');
                return;
            }
            const currency = value => value === null ? '—' : Domus.Utils.formatCurrency(value);
            const percentage = value => value === null ? '—' : Domus.Utils.formatPercentage(value);
            const provisional = t('domus', 'Provisional');
            const status = row => row.isProvisional ? provisional : t('domus', 'Closed');
            const latest = data.trend[data.trend.length - 1];
            const summary = element('summary');
            summary.hidden = false;
            summary.innerHTML = metrics().map(metric => Domus.UI.buildKpiTile({
                headline: metric.label,
                value: metric.value === 'netRentability' ? percentage(latest[metric.value]) : currency(latest[metric.value]),
                subline: String(latest.year) + ' · ' + status(latest)
            })).join('');
            const cells = row => [currency(row.baseRent), currency(row.netProfit), percentage(row.netRentability), currency(row.acquisitionCosts), status(row)].map(escape);
            const headers = [t('domus', 'Year'), ...metrics().map(metric => metric.label), t('domus', 'Status')];
            element('values').setAttribute('aria-label', t('domus', 'Portfolio development by year'));
            element('values').innerHTML = Domus.UI.buildTable(headers, data.trend.map(row => [
                {content: escape(row.year), rowHeader: true}, ...cells(row)
            ]), {wrapPanel: false, caption: t('domus', 'Portfolio development by year')});
            element('values').insertAdjacentHTML('beforeend', '<details><summary>' + escape(t('domus', 'Details by unit and year')) + '</summary>' +
                data.trend.map(period => '<details><summary>' + escape(period.year + ' · ' + status(period)) + '</summary>' +
                    Domus.UI.buildTable([t('domus', 'Unit'), ...headers.slice(1)], period.rows.map(row => ({
                        cells: [{content: escape(row.label || row.unitId), rowHeader: true}, ...cells(row)],
                        dataset: {navigate: 'unitDetail', args: row.unitId}
                    })), {wrapPanel: false, caption: String(period.year)}) + '</details>').join('') + '</details>');
            Domus.UI.bindRowNavigation();
            const notes = [t('domus', 'Applied tax rate') + ': ' + percentage(data.taxRate),
                t('domus', 'Acquisition costs accumulate from the purchase year, falling back to the first financial year or the current year when no history exists.')];
            if (data.trend.some(row => row.missingAcquisitionCosts)) notes.push(t('domus', 'Total acquisition costs exclude missing amounts.'));
            if (data.trend.some(row => row.missingCosts)) notes.push(t('domus', 'Profitability is unavailable because acquisition costs are missing for one or more units.'));
            if (data.trend.some(row => row.isProvisional)) notes.push(t('domus', 'Open years are provisional. Annual agreed rent includes the full tenancy period in that year; recorded costs may still be incomplete.'));
            element('status').textContent = notes.join(' ');
            const metric = metrics().find(item => item.value === state.metric);
            const format = state.metric === 'netRentability' ? percentage : currency;
            const values = data.trend.map(row => row[state.metric]);
            const labels = data.trend.map(row => String(row.year) + (row.isProvisional ? ' · ' + provisional : ''));
            if (!window.Chart || !values.some(value => value !== null && Number.isFinite(value))) return;
            const canvas = element('chart');
            canvas.setAttribute('aria-label', metric.label);
            canvas.parentElement.hidden = false;
            const color = getComputedStyle(canvas).getPropertyValue('--color-primary').trim() || '#0082c9';
            chartInstance = new Chart(canvas.getContext('2d'), {
                type: 'line',
                data: {labels, datasets: [{label: metric.label, data: values, borderColor: color, backgroundColor: color, tension: 0.25, spanGaps: false}]},
                options: {responsive: true, maintainAspectRatio: false, animation: false,
                    plugins: {legend: {display: false}, tooltip: {callbacks: {label: context => format(context.raw)}}},
                    scales: {y: {beginAtZero: true, ticks: {callback: value => format(value)}}}}
            });
        }

        function updateContext(years = []) {
            const property = element('property');
            const unit = element('unit');
            const unitScope = state.preset === 'yearClosing' ? t('domus', 'All units') : unit?.selectedOptions[0]?.textContent;
            const scope = [property?.selectedOptions[0]?.textContent, unitScope].filter(Boolean);
            if ((state.preset === 'portfolio' || state.preset === 'yearClosing') && !years.length) years = [t('domus', 'All years')];
            const period = years.length ? years.join(' – ') : (data ? t('domus', 'No booking years') : state.year || (state.preset === 'annual' ? t('domus', 'Latest year with bookings') : t('domus', 'All booking years')));
            element('context').textContent = [presets().find(p => p.value === state.preset).label, ...scope, period].join(' · ');
        }

        function draw() {
            if (!data || !element('year')) return;
            clearResults();
            if (state.preset === 'portfolio') {
                drawPortfolio();
                return;
            }
            if (state.preset === 'yearClosing') {
                drawYearClosingStatus();
                return;
            }
            element('values').setAttribute('aria-label', t('domus', 'Booking totals'));
            element('chart').setAttribute('aria-label', t('domus', 'Recorded bookings by account'));
            const years = data.years.map(String);
            const annual = state.preset === 'annual';
            const select = element('year');
            select.innerHTML = (annual ? '' : option('', t('domus', 'All booking years'))) + years.map(year => option(year, year)).join('');
            if (state.year && !years.includes(state.year)) state.year = '';
            select.value = state.year || (annual ? years[years.length - 1] || '' : '');
            select.disabled = !years.length;
            const shownYears = select.value ? [select.value] : years;
            updateContext(shownYears.length > 2 ? [shownYears[0], shownYears[shownYears.length - 1]] : shownYears);
            if (!years.length) {
                element('status').textContent = t('domus', 'No recorded bookings for this scope and selection.');
                return;
            }
            const accounts = getSelectedAccounts();
            const rows = accounts.map(account => ({ ...account, values: shownYears.map(year => Number(data.series[account.number]?.[years.indexOf(year)] || 0)) }));
            // Hide inactive accounts in presets; retain explicit custom selections, even at zero.
            const visible = state.preset === 'custom' ? rows : rows.filter(row => row.values.some(value => value !== 0) ||
                (data.breakdown || []).some(item => String(item.account) === row.number && shownYears.includes(String(item.year)) && item.bookingCount > 0));
            const values = element('values');
            values.innerHTML = Domus.UI.buildTable(
                [t('domus', 'Account'), ...shownYears],
                visible.map(row => [
                    { content: escape(row.label), rowHeader: true },
                    ...row.values.map(value => escape(Domus.Utils.formatCurrency(value)))
                ]),
                {
                    wrapPanel: false,
                    emptyState: false,
                    caption: t('domus', 'Recorded booking totals'),
                    footer: [
                        { content: escape(t('domus', 'Selected booking total')), rowHeader: true },
                        ...shownYears.map((year, index) => escape(Domus.Utils.formatCurrency(rows.reduce((sum, row) => sum + row.values[index], 0))))
                    ]
                }
            );
            drawBookingDetails(shownYears, accounts);
            element('status').textContent = visible.length ? '' : t('domus', 'Recorded bookings have a net total of zero for this period.');
            if (!visible.length) return;
            if (!window.Chart) {
                element('status').textContent = t('domus', 'Chart library not available. Booking totals are shown below.');
                return;
            }
            const canvas = element('chart');
            canvas.parentElement.hidden = false;
            const colors = ['#2b7cd3', '#6c4bc1', '#e8793b', '#2f9e77', '#b84592', '#d1a215'];
            chartInstance = new Chart(canvas.getContext('2d'), {
                type: annual ? 'bar' : 'line',
                data: annual ? {
                    labels: visible.map(row => row.label),
                    datasets: [{ label: select.value, data: visible.map(row => row.values[0]), backgroundColor: colors[0] }]
                } : {
                    labels: shownYears,
                    datasets: visible.map((row, index) => ({ label: row.label, data: row.values, borderColor: colors[index % colors.length], backgroundColor: colors[index % colors.length], fill: false, tension: 0.25 }))
                },
                options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: !annual, position: 'bottom' } }, scales: { y: { beginAtZero: true } } }
            });
        }

        function drawBookingDetails(shownYears, accounts) {
            const labels = new Map(accounts.map(account => [account.number, account.label]));
            const rows = (data.breakdown || []).filter(row => shownYears.includes(String(row.year)) && labels.has(String(row.account)));
            if (!rows.length) return;
            const currency = value => escape(Domus.Utils.formatCurrency(value));
            const details = shownYears.map(year => {
                const groups = new Map();
                rows.filter(row => String(row.year) === year).forEach(row => {
                    // Keep property postings separate: they must not be attributed to a unit.
                    const key = row.unitId ? 'unit:' + row.unitId : 'property:' + (row.propertyId || '');
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key).push(row);
                });
                if (!groups.size) return '';
                return '<details><summary>' + escape(year) + '</summary>' + [...groups.values()].map(group => {
                    const first = group[0];
                    const unit = units.find(item => String(item.id) === String(first.unitId));
                    const property = properties.find(item => String(item.id) === String(first.propertyId));
                    const label = first.unitId ? (unit?.label || unit?.name || String(first.unitId)) :
                        t('domus', 'Property bookings without a unit') + (property ? ' · ' + property.name : '');
                    const total = group.reduce((sum, row) => sum + Number(row.total), 0);
                    return '<details><summary>' + escape(label) + ' · ' + currency(total) + '</summary>' +
                        Domus.UI.buildTable([t('domus', 'Account'), t('domus', 'Amount'), t('domus', 'Bookings')], group.map(row => ({
                            cells: [{content: escape(labels.get(String(row.account))), rowHeader: true}, currency(row.total), escape(row.bookingCount)],
                            ...(first.unitId ? {dataset: {navigate: 'unitDetail', args: first.unitId}} : {})
                        })), {wrapPanel: false, caption: label + ' · ' + year}) + '</details>';
                }).join('') + '</details>';
            }).join('');
            element('values').insertAdjacentHTML('beforeend', '<details><summary>' + escape(t('domus', 'Details by unit and year')) + '</summary>' + details + '</details>');
            Domus.UI.bindRowNavigation();
        }

        function clearResults() {
            destroyChart();
            if (element('chart')) element('chart').parentElement.hidden = true;
            if (element('values')) element('values').innerHTML = '';
            if (element('summary')) {
                element('summary').innerHTML = '';
                element('summary').hidden = true;
            }
        }

        function destroyChart() {
            if (chartInstance) chartInstance.destroy();
            chartInstance = null;
        }
        return { render };
    })();
})();
