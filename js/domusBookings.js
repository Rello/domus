/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

(function() {
    'use strict';

    window.Domus = window.Domus || {};

    Domus.Bookings = (function() {
        function formatAccount(booking) {
            const nr = booking.account || '';
            const label = Domus.Accounts.label(nr);
            return label || '';
        }

        function buildDocumentIndicator(booking) {
            if (!booking?.hasDocuments) {
                return '';
            }
            const label = t('domus', 'Document attached');
            return '<span class="domus-doc-indicator" title="' + Domus.Utils.escapeHtml(label) + '">' +
                '<span class="domus-icon domus-icon-document" aria-hidden="true"></span>' +
                '<span class="domus-visually-hidden">' + Domus.Utils.escapeHtml(label) + '</span>' +
                '</span>';
        }

        function buildAccountCell(booking) {
            const accountLabel = Domus.Utils.escapeHtml(formatAccount(booking));
            const indicator = buildDocumentIndicator(booking);
            if (!indicator) {
                return accountLabel;
            }
            return '<span class="domus-inline-label">' + accountLabel + indicator + '</span>';
        }

        function buildBookingEditButton(booking) {
            const date = Domus.Utils.formatDate(booking.date);
            if (!booking.id) {
                return Domus.Utils.escapeHtml(date);
            }
            const label = t('domus', 'Edit {entity}', { entity: t('domus', 'Booking') }) + ' #' + booking.id;
            return '<button type="button" class="domus-table-action-button" data-domus-booking-edit aria-label="' +
                Domus.Utils.escapeHtml(label + ': ' + date) + '">' +
                Domus.Utils.escapeHtml(date) + '</button>';
        }

        function buildBookingListAccountCell(booking) {
            const number = Domus.Utils.escapeHtml(String(booking.account ?? ''));
            const label = formatAccount(booking);
            return (label ? number + ' · ' : '') + (label ? buildAccountCell(booking) : number + buildDocumentIndicator(booking));
        }

        const bookingCsvColumns = [
            'account',
            'date',
            'deliveryDate',
            'amount',
            'propertyId',
            'unitId',
            'distributionKeyId',
            'periodFrom',
            'periodTo',
            'description'
        ];

        const bookingsPageSize = 20;
        let bookingsCache = [];
        let bookingsCurrentPage = 1;
        let bookingListContext = { distMap: {}, unitMap: {}, propertyMap: {}, duplicateUnitLabels: {}, isBuildingMgmt: false, role: null };
        let bookingFilters = { query: '', unitId: '', account: '', dateMode: 'invoice', from: '', to: '' };
        const inlineBookingsState = {};

        function sortBookings(bookings) {
            return (bookings || []).slice().sort((first, second) => {
                const firstDate = first?.date || '';
                const secondDate = second?.date || '';
                if (firstDate === secondDate) {
                    const firstId = Number(first?.id || 0);
                    const secondId = Number(second?.id || 0);
                    return secondId - firstId;
                }
                return firstDate < secondDate ? 1 : -1;
            });
        }

        function paginateBookings(bookings, page) {
            return Domus.UI.paginateArray(bookings, page, bookingsPageSize);
        }

        function getInlineKey(options = {}) {
            if (options.inlineKey) {
                return String(options.inlineKey);
            }
            const view = options.refreshView || 'inline';
            const id = options.refreshId !== undefined && options.refreshId !== null ? String(options.refreshId) : 'list';
            return `${view}-${id}`;
        }

        function getInlineWrapperId(key) {
            return 'domus-inline-bookings-' + String(key).replace(/[^a-zA-Z0-9-]/g, '-');
        }

        function buildInlineBookingsMarkup(pageInfo, options = {}) {
            const showDescription = options.refreshView === 'unitDetail';
            const rows = (pageInfo.items || []).map(b => ({
                cells: [
                    buildBookingEditButton(b),
                    buildAccountCell(b),
                    ...(showDescription ? [Domus.Utils.escapeHtml(b.description || '—')] : []),
                    { content: Domus.Utils.escapeHtml(Domus.Utils.formatCurrency(b.amount)), alignRight: true }
                ],
                dataset: b.id ? {
                    'booking-id': b.id,
                    'refresh-view': options.refreshView,
                    'refresh-id': options.refreshId
                } : null
            }));
            const table = Domus.UI.buildTable([
                t('domus', 'Invoice date'),
                t('domus', 'Account'),
                ...(showDescription ? [t('domus', 'Description')] : []),
                { label: t('domus', 'Amount'), alignRight: true }
            ], rows, { wrapPanel: false });
            const pagination = Domus.UI.buildPagination(pageInfo);
            return { table, pagination };
        }

        function renderInlineBookingsPage(key) {
            const state = inlineBookingsState[key];
            if (!state) {
                return;
            }
            const wrapper = document.getElementById(state.wrapperId);
            if (!wrapper) {
                return;
            }
            const pageInfo = paginateBookings(state.bookings, state.currentPage);
            state.currentPage = pageInfo.page;
            const markup = buildInlineBookingsMarkup(pageInfo, state.options);
            wrapper.innerHTML = markup.table + markup.pagination;
            Domus.UI.bindRowNavigation();
            bindBookingEditActions(wrapper);
            Domus.UI.bindPagination(wrapper, {
                currentPage: state.currentPage,
                onPageChange: nextPage => {
                    state.currentPage = nextPage;
                    renderInlineBookingsPage(key);
                }
            });
        }

        function getBookingUnitLabel(id) {
            const unit = bookingListContext.unitMap[String(id)];
            if (!unit?.label) return `${t('domus', 'Unit')} #${id}`;
            return bookingListContext.duplicateUnitLabels[String(id)] ? `${unit.label} · #${id}` : unit.label;
        }

        function getBookingScope(booking) {
            const unit = bookingListContext.unitMap[String(booking.unitId || '')];
            const property = bookingListContext.propertyMap[String(booking.propertyId || '')];
            const unitLabel = booking.unitId
                ? getBookingUnitLabel(booking.unitId)
                : '';
            const propertyLabel = property?.name || unit?.propertyName || (booking.propertyId
                ? `${t('domus', 'Property')} #${booking.propertyId}`
                : '');
            return { unitLabel, propertyLabel };
        }

        function filterBookingList() {
            const query = Domus.Utils.normalizeSearchValue(bookingFilters.query);
            return bookingsCache.filter(booking => {
                if (bookingFilters.unitId && String(booking.unitId || '') !== bookingFilters.unitId) return false;
                if (bookingFilters.account && String(booking.account || '') !== bookingFilters.account) return false;

                const dateFrom = bookingFilters.dateMode === 'period' ? (booking.periodFrom || booking.date || '') : (booking.date || '');
                const dateTo = bookingFilters.dateMode === 'period' ? (booking.periodTo || booking.periodFrom || booking.date || '') : (booking.date || '');
                if (bookingFilters.from && dateTo < bookingFilters.from) return false;
                if (bookingFilters.to && dateFrom > bookingFilters.to) return false;

                if (!query) return true;
                const scope = getBookingScope(booking);
                const values = [booking.description, scope.unitLabel, scope.propertyLabel, booking.account,
                    formatAccount(booking), booking.date, booking.periodFrom, booking.periodTo];
                return Domus.Utils.normalizeSearchValue(values.filter(Boolean).join(' ')).includes(query);
            });
        }

        function buildBookingsTableMarkup(pageInfo) {
            const headers = [t('domus', 'Invoice date'), t('domus', 'Account'), t('domus', 'Unit / Property'), t('domus', 'Description')];
            if (bookingListContext.isBuildingMgmt) headers.push(t('domus', 'Distribution'));
            headers.push({ label: t('domus', 'Amount'), alignRight: true });

            const rows = pageInfo.items.map(b => {
                const scope = getBookingScope(b);
                const scopeLabel = scope.unitLabel || scope.propertyLabel || '—';
                const propertyDetail = scope.unitLabel && scope.propertyLabel && bookingListContext.isBuildingMgmt
                    ? '<span class="domus-booking-scope-secondary">' + Domus.Utils.escapeHtml(scope.propertyLabel) + '</span>'
                    : '';
                const cells = [
                    buildBookingEditButton(b),
                    buildBookingListAccountCell(b),
                    '<span class="domus-booking-scope-primary">' + Domus.Utils.escapeHtml(scopeLabel) + '</span>' + propertyDetail,
                    Domus.Utils.escapeHtml(b.description || '—')
                ];
                if (bookingListContext.isBuildingMgmt) {
                    const key = `${b.propertyId || ''}:${b.distributionKeyId || ''}`;
                    cells.push(Domus.Utils.escapeHtml(bookingListContext.distMap[key] || '—'));
                }
                cells.push({ content: Domus.Utils.escapeHtml(Domus.Utils.formatCurrency(b.amount)), alignRight: true });
                return {
                    cells,
                    dataset: { 'booking-id': b.id, 'refresh-view': 'bookings' }
                };
            });

            const table = Domus.UI.buildTable(headers, rows, { wrapPanel: false });
            const pagination = Domus.UI.buildPagination(pageInfo);
            return { table, pagination };
        }

        function buildBookingFiltersMarkup() {
            const unitIds = Array.from(new Set(bookingsCache.map(b => String(b.unitId || '')).concat(bookingFilters.unitId).filter(Boolean)));
            const unitOptions = unitIds.map(id => {
                const unit = bookingListContext.unitMap[id];
                const label = getBookingUnitLabel(id);
                const propertyName = bookingListContext.isBuildingMgmt
                    ? (bookingListContext.propertyMap[String(unit?.propertyId || '')]?.name || unit?.propertyName || '')
                    : '';
                return { id, label: propertyName ? `${label} · ${propertyName}` : label };
            }).sort((first, second) => first.label.localeCompare(second.label));
            const accountNumbers = Array.from(new Set(bookingsCache.map(b => String(b.account || '')).concat(bookingFilters.account).filter(Boolean)))
                .sort((first, second) => first.localeCompare(second, undefined, { numeric: true }));
            const option = (value, label, selected) => '<option value="' + Domus.Utils.escapeHtml(value) + '"' +
                (selected ? ' selected' : '') + '>' + Domus.Utils.escapeHtml(label) + '</option>';

            return '<div class="domus-booking-filters" role="group" aria-label="' + Domus.Utils.escapeHtml(t('domus', 'Booking filters')) + '">' +
                '<label class="domus-booking-filter-search">' + Domus.Utils.escapeHtml(t('domus', 'Search bookings')) +
                '<input id="domus-booking-search" type="search" autocomplete="off" value="' + Domus.Utils.escapeHtml(bookingFilters.query) +
                '" placeholder="' + Domus.Utils.escapeHtml(t('domus', 'Description, unit or account')) + '"></label>' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'Unit')) + '<select id="domus-booking-unit-filter">' +
                option('', t('domus', 'All units'), !bookingFilters.unitId) +
                unitOptions.map(unit => option(unit.id, unit.label, bookingFilters.unitId === unit.id)).join('') + '</select></label>' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'Account / category')) + '<select id="domus-booking-account-filter">' +
                option('', t('domus', 'All accounts'), !bookingFilters.account) +
                accountNumbers.map(number => option(number, `${number} ${Domus.Accounts.label(number) || ''}`.trim(), bookingFilters.account === number)).join('') +
                '</select></label>' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'Date type')) + '<select id="domus-booking-date-mode">' +
                option('invoice', t('domus', 'Invoice date'), bookingFilters.dateMode === 'invoice') +
                option('period', t('domus', 'Booking period'), bookingFilters.dateMode === 'period') + '</select></label>' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'From')) + '<input id="domus-booking-date-from" type="date" value="' +
                Domus.Utils.escapeHtml(bookingFilters.from) + '"></label>' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'To')) + '<input id="domus-booking-date-to" type="date" value="' +
                Domus.Utils.escapeHtml(bookingFilters.to) + '"></label>' +
                '<button type="button" class="domus-ghost domus-booking-clear-filters" id="domus-booking-clear-filters">' +
                Domus.Utils.escapeHtml(t('domus', 'Clear filters')) + '</button>' +
                '</div>';
        }

        function renderBookingsPage(page) {
            const panel = document.getElementById('domus-bookings-table');
            if (!panel) {
                renderBookingListContent();
                return;
            }
            const filtered = filterBookingList();
            const pageInfo = paginateBookings(filtered, page);
            bookingsCurrentPage = pageInfo.page;
            if (bookingsCache.length === 0) {
                const message = t('domus', 'No bookings yet. Create the first one.');
                panel.innerHTML = '<div class="domus-empty-state"><button type="button" class="domus-empty-state-action" ' +
                    'id="domus-bookings-empty-create"><span class="domus-icon domus-icon-booking" aria-hidden="true"></span>' +
                    '<span class="domus-empty-state-text">' + Domus.Utils.escapeHtml(message) + '</span></button></div>';
                document.getElementById('domus-bookings-empty-create')?.addEventListener('click', () => openCreateModal());
            } else if (filtered.length === 0) {
                panel.innerHTML = '<div class="domus-booking-no-matches">' + Domus.Utils.escapeHtml(t('domus', 'No bookings match these filters.')) + '</div>';
            } else {
                const markup = buildBookingsTableMarkup(pageInfo);
                panel.innerHTML = markup.table + markup.pagination;
            }
            const count = document.getElementById('domus-booking-result-count');
            if (count) {
                count.textContent = t('domus', 'Bookings: {count} of {total}', { count: filtered.length, total: bookingsCache.length });
            }
            bindTableNavigation();
        }

        function renderBookingListContent() {
            const toolbar = '<div class="domus-toolbar">' +
                Domus.UI.buildScopeAddButton('domus-icon-booking', t('domus', 'Add {entity}', { entity: t('domus', 'Booking') }), {
                    id: 'domus-booking-create',
                    className: 'primary'
                }) +
                '</div>';

            Domus.UI.renderContent(toolbar + buildBookingFiltersMarkup() +
                '<div class="domus-booking-result-count" id="domus-booking-result-count" role="status" aria-live="polite"></div>' +
                '<div class="domus-panel domus-panel-table domus-booking-results" id="domus-bookings-table"></div>' +
                buildImportPanel());
            bindList();
            renderBookingsPage(bookingsCurrentPage);
            Domus.Router.restoreContentContext();
        }

        function renderList() {
            const refreshing = !!document.getElementById('domus-bookings-table');
            const restoreContext = refreshing ? Domus.UI.captureContentContext() : null;
            const view = Domus.Router.beginView({ preserveContent: refreshing });
            const role = Domus.Role.getCurrentRole();
            const showLoadError = err => {
                if (!view.isCurrent()) return;
                document.getElementById('domus-bookings-table')?.removeAttribute('aria-busy');
                if (refreshing) Domus.UI.showNotification(err.message, 'error');
                else Domus.UI.showError(err.message);
            };
            if (!refreshing) Domus.UI.showLoading(t('domus', 'Loading {entity}…', { entity: t('domus', 'Bookings') }));
            document.getElementById('domus-bookings-table')?.setAttribute('aria-busy', 'true');
            const isBuildingMgmt = role === 'buildingMgmt';
            Promise.all([
                Domus.Api.getBookings({ includeAll: true }),
                Domus.Api.getUnits(),
                isBuildingMgmt ? Domus.Api.getProperties() : Promise.resolve([])
            ])
                .then(([bookings, units, properties]) => {
                    if (!view.isCurrent()) return;
                    const bookingsList = filterBookingsForRole(bookings || []);
                    const distributionPromise = isBuildingMgmt ? buildDistributionTitleMap(bookingsList) : Promise.resolve({});

                    distributionPromise.then(distMap => {
                        if (!view.isCurrent()) return;
                        view.commit();
                        if (bookingListContext.role !== role) {
                            bookingFilters = { query: '', unitId: '', account: '', dateMode: 'invoice', from: '', to: '' };
                            bookingsCurrentPage = 1;
                        }
                        const unitMap = Object.fromEntries((units || []).map(unit => [String(unit.id), unit]));
                        const propertyMap = Object.fromEntries((properties || []).map(property => [String(property.id), property]));
                        const unitLabelCounts = {};
                        (units || []).forEach(unit => {
                            const label = Domus.Utils.normalizeSearchValue(unit.label);
                            if (label) unitLabelCounts[label] = (unitLabelCounts[label] || 0) + 1;
                        });
                        const duplicateUnitLabels = Object.fromEntries((units || [])
                            .filter(unit => unitLabelCounts[Domus.Utils.normalizeSearchValue(unit.label)] > 1)
                            .map(unit => [String(unit.id), true]));
                        bookingsCache = sortBookings(bookingsList);
                        bookingListContext = { distMap, unitMap, propertyMap, duplicateUnitLabels, isBuildingMgmt, role };
                        if (refreshing && document.getElementById('domus-bookings-table')) {
                            renderBookingsPage(bookingsCurrentPage);
                            document.getElementById('domus-bookings-table')?.removeAttribute('aria-busy');
                            restoreContext?.();
                        } else {
                            renderBookingListContent();
                        }
                    }).catch(showLoadError);
                })
                .catch(showLoadError);
        }

        function buildDistributionTitleMap(bookings) {
            const propertyIds = Array.from(new Set((bookings || [])
                .filter(b => b.propertyId && b.distributionKeyId)
                .map(b => b.propertyId)));
            const fetches = propertyIds.map(pid => Domus.Api.getDistributions(pid).then(list => ({ pid, list: list || [] })));
            return Promise.all(fetches).then(results => {
                const map = {};
                results.forEach(({ pid, list }) => {
                    list.forEach(item => {
                        map[`${pid}:${item.id}`] = item.name || (`#${item.id}`);
                    });
                });
                return map;
            });
        }

        function bindTableNavigation() {
            const panel = document.getElementById('domus-bookings-table');
            Domus.UI.bindPagination(panel, {
                currentPage: bookingsCurrentPage,
                onPageChange: nextPage => renderBookingsPage(nextPage)
            });
            Domus.UI.bindRowNavigation();
            bindBookingEditActions(panel);
        }

        function bindBookingEditActions(root) {
            root?.querySelectorAll('[data-domus-booking-edit]').forEach(button => {
                if (button.dataset.domusBookingEditBound) return;
                button.dataset.domusBookingEditBound = 'true';
                button.addEventListener('click', event => {
                    event.stopPropagation();
                    const row = button.closest('[data-booking-id]');
                    const bookingId = row?.getAttribute('data-booking-id');
                    if (!bookingId) return;
                    openEditModal(bookingId, {
                        refreshView: row.getAttribute('data-refresh-view'),
                        refreshId: row.getAttribute('data-refresh-id')
                    });
                });
            });
        }

        function bindBookingFilters() {
            const fields = [
                ['domus-booking-search', 'query', 'input'],
                ['domus-booking-unit-filter', 'unitId', 'change'],
                ['domus-booking-account-filter', 'account', 'change'],
                ['domus-booking-date-mode', 'dateMode', 'change'],
                ['domus-booking-date-from', 'from', 'change'],
                ['domus-booking-date-to', 'to', 'change']
            ];
            fields.forEach(([id, key, event]) => {
                document.getElementById(id)?.addEventListener(event, function() {
                    bookingFilters[key] = this.value;
                    renderBookingsPage(1);
                });
            });
            document.getElementById('domus-booking-clear-filters')?.addEventListener('click', () => {
                bookingFilters = { query: '', unitId: '', account: '', dateMode: 'invoice', from: '', to: '' };
                fields.forEach(([id, key]) => {
                    const control = document.getElementById(id);
                    if (control) control.value = bookingFilters[key];
                });
                renderBookingsPage(1);
                document.getElementById('domus-booking-search')?.focus();
            });
        }

        function bindList() {
            document.getElementById('domus-booking-create')?.addEventListener('click', () => openCreateModal());
            bindBookingFilters();
            bindImportActions();
        }

        function filterBookingsForRole(bookings) {
            const currentRole = Domus.Role.getCurrentRole();
            return (bookings || []).filter(booking => {
                const accountNumber = booking?.account !== undefined && booking?.account !== null
                    ? String(booking.account)
                    : '';
                if (!accountNumber) {
                    return true;
                }
                if (currentRole === 'landlord') {
                    return !accountNumber.startsWith('4');
                }
                if (currentRole === 'buildingMgmt') {
                    return !accountNumber.startsWith('2');
                }
                return true;
            });
        }

        function renderInline(bookings, options = {}) {
            const key = getInlineKey(options);
            const wrapperId = getInlineWrapperId(key);
            inlineBookingsState[key] = {
                bookings: sortBookings(bookings || []),
                currentPage: inlineBookingsState[key]?.currentPage || 1,
                options,
                wrapperId
            };
            const pageInfo = paginateBookings(inlineBookingsState[key].bookings, inlineBookingsState[key].currentPage);
            inlineBookingsState[key].currentPage = pageInfo.page;
            const markup = buildInlineBookingsMarkup(pageInfo, options);
            return '<div class="domus-inline-bookings" id="' + Domus.Utils.escapeHtml(wrapperId) +
                '" data-inline-key="' + Domus.Utils.escapeHtml(key) + '">' +
                markup.table + markup.pagination + '</div>';
        }

        function bindInlineTables() {
            document.querySelectorAll('.domus-inline-bookings').forEach(wrapper => {
                const key = wrapper.getAttribute('data-inline-key') || '';
                const state = inlineBookingsState[key];
                if (!state) {
                    return;
                }
                bindBookingEditActions(wrapper);
                Domus.UI.bindPagination(wrapper, {
                    currentPage: state.currentPage,
                    onPageChange: nextPage => {
                        state.currentPage = nextPage;
                        renderInlineBookingsPage(key);
                    }
                });
            });
        }

        function openPreviousYearCopy(unitId, year, onCopied) {
            if (!Domus.Access.require('editBookings')) return;
            const escape = Domus.Utils.escapeHtml;
            const modal = Domus.UI.openModal({
                title: t('domus', 'Copy bookings to {year}', {year}),
                description: t('domus', 'Select bookings from {year} to copy as drafts.', {year: year - 1}),
                size: 'booking-copy',
                content: '<form class="domus-form domus-booking-copy">' +
                    '<div data-copy-choices></div><p data-copy-error role="alert"></p>' +
                    '<button type="button" data-copy-reload hidden>' + escape(t('domus', 'Reload bookings')) + '</button>' +
                    '<div class="domus-form-actions">' +
                    '<button type="button" data-copy-cancel>' + escape(t('domus', 'Cancel')) + '</button>' +
                    '<button type="submit" class="primary" disabled>' + escape(t('domus', 'Copy selected bookings')) + '</button>' +
                    '</div></form>'
            });
            const form = modal.modalEl.querySelector('form');
            const choices = form.querySelector('[data-copy-choices]');
            const error = form.querySelector('[data-copy-error]');
            const reload = form.querySelector('[data-copy-reload]');
            const submit = modal.modalEl.querySelector('[type="submit"]');
            let candidates = [];
            let saving = false;
            const updateSubmit = () => {
                submit.disabled = saving || !choices.querySelector('input:checked');
            };

            async function loadCandidates() {
                error.textContent = '';
                reload.hidden = true;
                choices.innerHTML = '<p role="status">' + escape(t('domus', 'Loading bookings…')) + '</p>';
                updateSubmit();
                try {
                    candidates = await Domus.Api.previewPreviousYearBookings(unitId, year);
                    choices.innerHTML = candidates.length ? candidates.map((candidate, index) => {
                        const booking = candidate.booking;
                        const account = formatAccount(booking) || t('domus', 'Unknown account');
                        const status = candidate.alreadyExists
                            ? t('domus', 'Matching booking already exists')
                            : candidate.unavailableReason;
                        return '<div class="domus-checkbox-row">' +
                            '<input type="checkbox" class="checkbox" id="domus-copy-booking-' + index + '" value="' + index + '"' +
                            (status ? ' disabled' : '') + '>' +
                            '<label for="domus-copy-booking-' + index + '">' +
                            '<span class="domus-booking-copy-details"><strong>' + escape(account) + '</strong>' +
                            (booking.description ? '<span>' + escape(booking.description) + '</span>' : '') +
                            (status ? '<span>' + escape(status) + '</span>' : '') + '</span>' +
                            '<span class="domus-booking-copy-amount">' + escape(Domus.Utils.formatCurrency(booking.amount)) +
                            '</span></label></div>';
                    }).join('') : '<p>' + escape(t('domus', 'No bookings available to copy from {year}.', {year: year - 1})) + '</p>';
                } catch (err) {
                    choices.replaceChildren();
                    error.textContent = err.message;
                    reload.hidden = false;
                }
            }

            reload.addEventListener('click', loadCandidates);
            choices.addEventListener('change', updateSubmit);
            modal.modalEl.querySelector('[data-copy-cancel]').addEventListener('click', () => modal.requestClose());
            form.addEventListener('submit', async event => {
                event.preventDefault();
                if (submit.disabled) return;
                const selection = Object.fromEntries(Array.from(choices.querySelectorAll('input:checked'), input => {
                    const {id, fingerprint} = candidates[Number(input.value)];
                    return [id, fingerprint];
                }));
                saving = true;
                updateSubmit();
                error.textContent = '';
                reload.hidden = true;
                try {
                    const {count} = await Domus.Api.copyPreviousYearBookings(unitId, year, selection);
                    modal.close('saved');
                    Domus.UI.showNotification(count
                        ? t('domus', 'Bookings copied.')
                        : t('domus', 'Matching bookings already exist in {year}.', {year}), 'success');
                    onCopied();
                } catch (err) {
                    error.textContent = err.message;
                    reload.hidden = false;
                } finally {
                    saving = false;
                    updateSubmit();
                }
            });
            loadCandidates();
        }

        function buildImportPanel() {
            const columnsLabel = Domus.Utils.escapeHtml(t('domus', 'Columns (in order): {columns}', {
                columns: bookingCsvColumns.join(', ')
            }));
            return '<div class="domus-panel domus-booking-import domus-collapsed">' +
                '<button type="button" class="domus-booking-import-toggle" id="domus-booking-import-toggle" aria-expanded="false">' +
                Domus.Utils.escapeHtml(t('domus', 'Import bookings')) +
                '</button>' +
                '<div class="domus-panel-body domus-booking-import-body">' +
                '<p>' + Domus.Utils.escapeHtml(t('domus', 'Download the CSV template to see the required column order, then paste your rows below.')) + '</p>' +
                '<div class="domus-booking-import-actions">' +
                '<button type="button" class="domus-ghost" id="domus-booking-csv-template">' + Domus.Utils.escapeHtml(t('domus', 'Download CSV template')) + '</button>' +
                '</div>' +
                '<div class="muted domus-booking-import-columns">' + columnsLabel + '</div>' +
                '<label class="domus-booking-import-label">' +
                Domus.Utils.escapeHtml(t('domus', 'Paste CSV data')) +
                '<textarea id="domus-booking-csv-input" placeholder="account,date,deliveryDate,amount,propertyId,unitId,distributionKeyId,periodFrom,periodTo,description"></textarea>' +
                '</label>' +
                '<div class="domus-booking-import-actions">' +
                '<button type="button" class="primary" id="domus-booking-csv-import">' + Domus.Utils.escapeHtml(t('domus', 'Import bookings')) + '</button>' +
                '</div>' +
                '<div class="domus-booking-import-status muted" id="domus-booking-import-status"></div>' +
                '</div>' +
                '</div>';
        }

        function buildBookingCsvTemplate(masterdata) {
            const lines = [];
            if (masterdata) {
                const properties = masterdata.properties || [];
                const units = masterdata.units || [];
                const distributionKeys = masterdata.distributionKeys || {};
                if (properties.length) {
                    lines.push('# ' + t('domus', 'Properties (id - name)'));
                    properties.forEach(property => {
                        lines.push(`# ${property.id} - ${property.name || t('domus', 'Property') + ' #' + property.id}`);
                    });
                    lines.push('#');
                }
                if (units.length) {
                    lines.push('# ' + t('domus', 'Units (id - label - propertyId)'));
                    units.forEach(unit => {
                        lines.push(`# ${unit.id} - ${unit.label || t('domus', 'Unit') + ' #' + unit.id} - ${unit.propertyId || ''}`);
                    });
                    lines.push('#');
                }
                const distributionKeysEntries = Object.entries(distributionKeys);
                if (distributionKeysEntries.length) {
                    lines.push('# ' + t('domus', 'Distribution keys (propertyId: id - name)'));
                    distributionKeysEntries.forEach(([propertyId, keys]) => {
                        (keys || []).forEach(key => {
                            lines.push(`# ${propertyId}: ${key.id} - ${key.name || t('domus', 'Distribution') + ' #' + key.id}`);
                        });
                    });
                    lines.push('#');
                }
            }
            lines.push(bookingCsvColumns.join(','));
            lines.push('4000,2024-01-15,2024-01-15,120.50,1,10,3,2024-01-01,2024-01-31,"' + t('domus', 'Sample booking').replace(/"/g, '""') + '"');
            return lines.join('\n') + '\n';
        }

        function downloadBookingCsvTemplate() {
            const baseTemplate = () => buildBookingCsvTemplate(null);
            updateImportStatus(t('domus', 'Preparing template…'));
            return Promise.all([
                Domus.Api.getProperties(),
                Domus.Api.getUnits()
            ])
                .then(([properties, units]) => {
                    const propertyList = properties || [];
                    const distributionRequests = propertyList.map(property => (
                        Domus.Api.getDistributions(property.id)
                            .then(keys => ({ propertyId: property.id, keys: keys || [] }))
                            .catch(() => ({ propertyId: property.id, keys: [] }))
                    ));
                    return Promise.all(distributionRequests)
                        .then(results => {
                            const distributionKeys = {};
                            results.forEach(resultItem => {
                                distributionKeys[resultItem.propertyId] = resultItem.keys || [];
                            });
                            return buildBookingCsvTemplate({
                                properties: propertyList,
                                units: units || [],
                                distributionKeys
                            });
                        });
                })
                .catch(() => baseTemplate())
                .then(content => {
                    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = 'domus-bookings-template.csv';
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                    updateImportStatus(t('domus', 'Template ready.'));
                });
        }

        function parseCsvText(text) {
            const rows = [];
            let row = [];
            let field = '';
            let inQuotes = false;
            const pushField = () => {
                row.push(field);
                field = '';
            };
            const pushRow = () => {
                pushField();
                rows.push(row);
                row = [];
            };

            for (let i = 0; i < text.length; i += 1) {
                const char = text[i];
                if (inQuotes) {
                    if (char === '"') {
                        if (text[i + 1] === '"') {
                            field += '"';
                            i += 1;
                        } else {
                            inQuotes = false;
                        }
                    } else {
                        field += char;
                    }
                } else if (char === '"') {
                    inQuotes = true;
                } else if (char === ',') {
                    pushField();
                } else if (char === '\n') {
                    pushRow();
                } else if (char === '\r') {
                    if (text[i + 1] === '\n') {
                        i += 1;
                    }
                    pushRow();
                } else {
                    field += char;
                }
            }

            if (field.length || row.length) {
                pushRow();
            }

            return rows.filter(values => values.some(value => value.trim() !== ''));
        }

        function parseBookingCsv(text) {
            const rows = parseCsvText(text || '').filter(values => {
                const firstValue = values.find(value => value.trim() !== '');
                return !firstValue || !firstValue.trim().startsWith('#');
            });
            const errors = [];
            if (!rows.length) {
                errors.push(t('domus', 'No CSV rows found.'));
                return { entries: [], errors };
            }

            const expectedHeaders = bookingCsvColumns.map(col => col.toLowerCase());
            const header = rows[0].map(cell => cell.trim().toLowerCase());
            const hasHeader = expectedHeaders.every((col, idx) => header[idx] === col);
            const dataRows = hasHeader ? rows.slice(1) : rows;

            const entries = [];
            dataRows.forEach((row, index) => {
                const rowNumber = hasHeader ? index + 2 : index + 1;
                const values = bookingCsvColumns.map((_, idx) => (row[idx] || '').trim());
                if (values.every(value => value === '')) {
                    return;
                }

                const payload = {};
                const rowErrors = [];
                const [account, date, deliveryDate, amount, propertyId, unitId, distributionKeyId, periodFrom, periodTo, description] = values;

                if (account) payload.account = account;
                if (date) payload.date = date;
                if (deliveryDate) payload.deliveryDate = deliveryDate;
                if (amount !== '') payload.amount = amount;

                const propertyResult = parseOptionalInteger(propertyId, t('domus', 'Property'));
                if (propertyResult.errorMessage) {
                    rowErrors.push(propertyResult.errorMessage);
                } else if (propertyResult.value !== null) {
                    payload.propertyId = propertyResult.value;
                }
                const unitResult = parseOptionalInteger(unitId, t('domus', 'Unit'));
                if (unitResult.errorMessage) {
                    rowErrors.push(unitResult.errorMessage);
                } else if (unitResult.value !== null) {
                    payload.unitId = unitResult.value;
                }
                const distributionResult = parseOptionalInteger(distributionKeyId, t('domus', 'Distribution key'));
                if (distributionResult.errorMessage) {
                    rowErrors.push(distributionResult.errorMessage);
                } else if (distributionResult.value !== null) {
                    payload.distributionKeyId = distributionResult.value;
                }

                if (periodFrom) payload.periodFrom = periodFrom;
                if (periodTo) payload.periodTo = periodTo;
                if (description) payload.description = description;

                if (!payload.account) {
                    rowErrors.push(t('domus', 'Account is required.'));
                }
                if (!payload.date) {
                    rowErrors.push(t('domus', 'Invoice date is required.'));
                }
                if (payload.amount === undefined || payload.amount === '') {
                    rowErrors.push(t('domus', 'Amount is required.'));
                } else if (Number.isNaN(Number(payload.amount))) {
                    rowErrors.push(t('domus', 'Enter a valid amount.'));
                }
                if (payload.propertyId === undefined && payload.unitId === undefined) {
                    rowErrors.push(t('domus', 'At least one relation is required.'));
                }

                if (rowErrors.length) {
                    errors.push(t('domus', 'Row {row}: {message}', { row: rowNumber, message: rowErrors.join(' ') }));
                    return;
                }

                entries.push({ payload, rowNumber });
            });

            return { entries, errors };
        }

        function parseOptionalInteger(value, label) {
            if (!value) {
                return { value: null, errorMessage: '' };
            }
            const parsed = parseInt(value, 10);
            if (Number.isNaN(parsed)) {
                return { value: null, errorMessage: t('domus', '{label} must be a number.', { label }) };
            }
            return { value: parsed, errorMessage: '' };
        }

        function bindImportActions() {
            const downloadBtn = document.getElementById('domus-booking-csv-template');
            const importBtn = document.getElementById('domus-booking-csv-import');
            const toggleBtn = document.getElementById('domus-booking-import-toggle');
            if (downloadBtn) {
                downloadBtn.addEventListener('click', downloadBookingCsvTemplate);
            }
            if (importBtn) {
                importBtn.addEventListener('click', handleCsvImport);
            }
            if (toggleBtn) {
                toggleBtn.addEventListener('click', () => {
                    const panel = document.querySelector('.domus-booking-import');
                    if (!panel) {
                        return;
                    }
                    const isCollapsed = panel.classList.toggle('domus-collapsed');
                    toggleBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
                });
            }
        }

        function updateImportStatus(message) {
            const status = document.getElementById('domus-booking-import-status');
            if (status) {
                status.textContent = message;
            }
        }

        function handleCsvImport() {
            const input = document.getElementById('domus-booking-csv-input');
            const raw = input ? input.value.trim() : '';
            if (!raw) {
                Domus.UI.showNotification(t('domus', 'Paste CSV data before importing.'), 'error');
                updateImportStatus(t('domus', 'No CSV data provided.'));
                return;
            }

            const result = parseBookingCsv(raw);
            if (result.errors.length) {
                Domus.UI.showNotification(t('domus', 'Please fix the CSV errors before importing.'), 'error');
                updateImportStatus(result.errors.join(' '));
                return;
            }

            if (!result.entries.length) {
                Domus.UI.showNotification(t('domus', 'No bookings found to import.'), 'error');
                updateImportStatus(t('domus', 'No bookings found in the CSV.'));
                return;
            }

            updateImportStatus(n('domus', 'Importing %n booking…', 'Importing %n bookings…', result.entries.length));
            const requests = result.entries.map(entry => (
                Domus.Api.createBooking(entry.payload)
                    .then(() => ({ ok: true, rowNumber: entry.rowNumber }))
                    .catch(err => ({ ok: false, rowNumber: entry.rowNumber, message: err.message }))
            ));

            Promise.all(requests).then(results => {
                const failures = results.filter(resultItem => !resultItem.ok);
                const successCount = results.length - failures.length;

                if (successCount > 0) {
                    Domus.UI.showNotification(n('domus', 'Imported %n booking.', 'Imported %n bookings.', successCount), 'success');
                    if (input) {
                        input.value = '';
                    }
                }

                if (failures.length) {
                    const failureMessages = failures.map(item => t('domus', 'Row {row}: {message}', {
                        row: item.rowNumber,
                        message: item.message || t('domus', 'Import failed.')
                    }));
                    Domus.UI.showNotification(t('domus', 'Some bookings could not be imported.'), 'error');
                    updateImportStatus(failureMessages.join(' '));
                } else {
                    updateImportStatus(t('domus', 'Import completed.'));
                }

                if (successCount > 0) {
                    renderList();
                }
            });
        }

        function dedupeTargets(targets) {
            const seen = new Set();
            return targets.filter(target => {
                if (!target || target.entityId === undefined || target.entityId === null) {
                    return false;
                }
                const key = `${target.entityType}:${target.entityId}`;
                if (seen.has(key)) {
                    return false;
                }
                seen.add(key);
                return true;
            });
        }

        function attachDocumentsToEntities(bookingIds, metadata, selection, extraTargets = []) {
            if (!selection) {
                return Promise.resolve();
            }

            const targets = [];
            (bookingIds || []).forEach(id => targets.push({ entityType: 'booking', entityId: id }));
            if (metadata?.unitId) targets.push({ entityType: 'unit', entityId: metadata.unitId });
            if (metadata?.propertyId) targets.push({ entityType: 'property', entityId: metadata.propertyId });
            (Array.isArray(extraTargets) ? extraTargets : []).forEach(target => {
                if (!target || !target.entityType) {
                    return;
                }
                targets.push({
                    entityType: String(target.entityType),
                    entityId: target.entityId
                });
            });

            const uniqueTargets = dedupeTargets(targets);
            if (!uniqueTargets.length) {
                return Promise.resolve();
            }

            const derivedYear = (() => {
                if (selection.year !== undefined && selection.year !== null) return selection.year;
                if (metadata?.date) {
                    const d = new Date(metadata.date);
                    if (!Number.isNaN(d.getTime())) return d.getFullYear();
                }
                return Domus.state.currentYear;
            })();

            return Domus.Api.attachDocumentToTargets({
                type: selection.type,
                file: selection.file,
                filePath: selection.filePath,
                sourceLinkId: selection.sourceLinkId,
                title: selection.title,
                note: selection.note,
                documentDate: selection.documentDate,
                year: derivedYear,
                targets: uniqueTargets
            });
        }

        function applyInitialDocumentSelection(widget, selection) {
            if (!widget || !selection) {
                return;
            }

            if (selection.type === 'upload' && selection.file && widget.dropZone?.setFile) {
                widget.dropZone.setFile([selection.file]);
            }

            if (selection.type === 'link' && selection.filePath && typeof widget.setPath === 'function') {
                widget.setPath(selection.filePath);
            }

            if (widget.uploadNameInput && selection.title) {
                widget.uploadNameInput.value = selection.title;
                widget.uploadNameInput.dataset.autoTitle = '';
            }
            if (widget.noteInput && selection.note) {
                widget.noteInput.value = selection.note;
            }

            if (widget.uploadYearInput && selection.year !== undefined && selection.year !== null) {
                widget.uploadYearInput.value = selection.year;
            }
        }

        function mountAssignmentPreview(parent, widget, unitId, units, onBook) {
            if (!widget) return () => {};
            const scope = Domus.state.managementContext?.activeTeamId || 'Personal';
            const route = window.location.href;
            const current = () => parent.modalEl.isConnected
                && (Domus.state.managementContext?.activeTeamId || 'Personal') === scope
                && window.location.href === route
                && (!unitId || String(parent.modalEl.querySelector('[name="unitId"]')?.value ?? unitId) === String(unitId));
            const base = OC.generateUrl('/apps/domus/api/units/' + encodeURIComponent(unitId || 0) + '/booking-assignment-preview');
            const request = async (method, suffix = '', body) => {
                const response = await fetch(base + suffix, {
                    method, body,
                    headers: {'requesttoken': OC.requestToken, 'X-Domus-Team': scope}
                });
                const data = await response.json().catch(() => null);
                if (!response.ok) throw new Error(data?.message || t('domus', 'Server request failed ({status}). Reload the page and try again.', {status: response.status}));
                if (!data) throw new Error(t('domus', 'Preview processing failed. Please try again.'));
                return data;
            };
            const discard = id => { if (id) request('DELETE', '/' + id).catch(() => {}); };
            let preview = null;
            let generation = 0;
            let taskId = null;
            let timer = null;
            const stop = () => {
                generation++;
                clearTimeout(timer);
                discard(taskId);
                taskId = null;
            };
            const unitField = parent.modalEl.querySelector('[name="unitId"]');
            let automaticUnit = '';
            let applyingUnit = false;
            let manualUnit = Boolean(unitField?.value);
            const setAutomaticUnit = value => {
                if (!unitField) return;
                applyingUnit = true;
                unitField.value = value;
                unitField.dispatchEvent(new Event('change', {bubbles: true}));
                applyingUnit = false;
                automaticUnit = value;
            };
            if (!unitId) unitField?.addEventListener('change', () => {
                if (!applyingUnit) { manualUnit = true; automaticUnit = ''; }
            });
            let lastSelection = null;
            let selectionVersion = 0;
            const selectionChanged = async () => {
                const selection = widget.getSelection();
                const identity = selection?.file || selection?.filePath || null;
                if (identity === lastSelection) return;
                lastSelection = identity;
                if (!unitId && !manualUnit && automaticUnit) setAutomaticUnit('');
                const version = ++selectionVersion;
                preview?.close();
                const name = selection?.file?.name || selection?.filePath || '';
                if (!/\.pdf$/i.test(name) || !current()) return;
                try {
                    const response = await fetch(OC.generateUrl('/apps/domus/api/settings/ai-document-validation'), {
                        headers: {requesttoken: OC.requestToken, 'X-Domus-Team': scope}
                    });
                    if (!response.ok) return;
                    const status = await response.json();
                    if (version !== selectionVersion || !current() || !status.available || !status.enabled) return;
                    openPreview();
                } catch (error) {
                    // AI is optional; document entry remains available if the check fails.
                }
            };
            const lifecycle = setInterval(() => {
                if (!current()) {
                    clearInterval(lifecycle);
                    selectionVersion++;
                    preview?.close();
                    stop();
                }
            }, 200);
            const openPreview = () => {
                if (!current()) return;
                const selection = widget.getSelection();
                const content = document.createElement('div');
                const result = document.createElement('div');
                result.setAttribute('role', 'status');
                result.setAttribute('aria-live', 'polite');
                const footer = document.createElement('div');
                footer.className = 'domus-form-actions';
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.textContent = t('domus', 'Retry');
                const close = document.createElement('button');
                close.type = 'button';
                close.textContent = t('domus', 'Close');
                const book = document.createElement('button');
                book.type = 'button';
                book.textContent = t('domus', 'Book');
                book.disabled = true;
                let suggestions = [];
                let reportingPeriod = null;
                book.addEventListener('click', () => {
                    if (!current() || book.disabled) return;
                    onBook(suggestions, reportingPeriod);
                    preview?.close();
                });
                footer.append(retry, book, close);
                content.append(result, footer);
                preview = Domus.UI.openModal({title: t('domus', 'Automatic assignment preview'), content, onClose: () => {
                    stop();
                    preview = null;
                }});
                close.addEventListener('click', () => preview?.close());
                const render = data => {
                    if (!unitId) {
                        const field = parent.modalEl.querySelector('[name="unitId"]');
                        const matched = units.find(item => String(item.id) === String(data.unitId));
                        if (matched && field && !manualUnit) setAutomaticUnit(String(matched.id));
                    }
                    reportingPeriod = data.period;
                    suggestions = data.accounts.filter(row => row.amount !== null);
                    book.disabled = !suggestions.length || !onBook;
                    result.replaceChildren();
                    let debug = null;
                    if (!unitId && data.unitIdentification) {
                        debug = document.createElement('details');
                        const summary = document.createElement('summary');
                        summary.textContent = t('domus', 'Unit detection details');
                        debug.appendChild(summary);
                        const identity = document.createElement('table');
                        identity.className = 'domus-table';
                        [
                            [t('domus', 'PDF object address → Unit street'), data.unitIdentification.addresses],
                            [t('domus', 'PDF unit number → Unit number'), data.unitIdentification.unitNumbers]
                        ].forEach(([label, values]) => {
                            const line = identity.insertRow();
                            const heading = document.createElement('th');
                            heading.scope = 'row';
                            heading.textContent = label;
                            line.appendChild(heading);
                            line.insertCell().textContent = values?.length ? values.join(' · ') : t('domus', 'Not found');
                        });
                        debug.appendChild(identity);
                    }
                    const period = document.createElement('p');
                    period.textContent = t('domus', 'Reporting period') + ': ' + [data.period.start, data.period.end].filter(Boolean).join(' – ');
                    const table = document.createElement('table');
                    table.className = 'domus-table';
                    const header = table.createTHead().insertRow();
                    [t('domus', 'Account'), t('domus', 'Suggested value'), t('domus', 'PDF page')].forEach(label => {
                        const cell = document.createElement('th');
                        cell.scope = 'col';
                        cell.textContent = label;
                        header.appendChild(cell);
                    });
                    const body = table.createTBody();
                    data.accounts.forEach(row => {
                        const line = body.insertRow();
                        line.insertCell().textContent = Domus.Accounts.label(row.account);
                        const value = line.insertCell();
                        value.textContent = row.amount === null ? '' : Domus.Utils.formatCurrency(row.amount);
                        if (row.amount !== null) {
                            const confidence = document.createElement('small');
                            confidence.textContent = row.confidence === 'supported'
                                ? t('domus', 'Evidence matched')
                                : t('domus', 'Low confidence');
                            confidence.title = row.confidence === 'supported'
                                ? t('domus', 'The source text, individual amount and reporting period passed validation. This is not a guarantee of correctness.')
                                : t('domus', 'The individual amount or reporting period could not be verified. This may be a building total.');
                            value.append(document.createElement('br'), confidence);
                        }
                        line.insertCell().textContent = row.amount === null ? '' : (row.pages?.join(', ') || '—');
                    });
                    const derivedUnit = document.createElement('p');
                    const matchedUnit = units.find(item => String(item.id) === String(unitId || data.unitId));
                    derivedUnit.textContent = t('domus', 'Unit') + ': ' + (matchedUnit?.label || t('domus', 'No unique unit match. Select the unit manually.'));
                    result.append(period, derivedUnit, table);
                    if (debug) result.appendChild(debug);
                };
                const run = async () => {
                    book.disabled = true;
                    suggestions = [];
                    stop();
                    const version = generation;
                    const valid = () => version === generation && preview && current();
                    result.textContent = t('domus', 'Reading PDF and preparing AI request…');
                    const body = new FormData();
                    if (selection.type === 'upload') body.append('file', selection.file);
                    else body.append('filePath', selection.filePath);
                    try {
                        const created = await request('POST', '', body);
                        if (!valid()) { discard(created.taskId); return; }
                        taskId = created.taskId;
                        result.textContent = t('domus', 'PDF text extracted. Waiting for the AI worker…');
                        const poll = async () => {
                            try {
                                if (!valid()) return;
                                const response = await request('GET', '/' + taskId);
                                if (!valid()) return;
                                if (response.status === 'complete') render(response.result);
                                else {
                                    let message = response.phase === 'running'
                                        ? t('domus', 'AI is extracting the reporting period and suggested values…')
                                        : response.phase === 'queued'
                                            ? t('domus', 'PDF text extracted. Waiting for the AI worker…')
                                            : t('domus', 'Waiting for task status…');
                                    if (response.phase === 'running' && typeof response.progress === 'number' && Number.isFinite(response.progress)) {
                                        message += ' ' + t('domus', '{progress}% complete', {progress: Math.round(Math.max(0, Math.min(1, response.progress)) * 100)});
                                    }
                                    if (result.textContent !== message) result.textContent = message;
                                    timer = setTimeout(poll, 1500);
                                }
                            } catch (error) {
                                if (valid()) result.textContent = error.message;
                            }
                        };
                        await poll();
                    } catch (error) {
                        if (valid()) result.textContent = error.message;
                    }
                };
                retry.addEventListener('click', run);
                run();
            };
            Promise.resolve().then(selectionChanged);
            return selectionChanged;
        }

        function mountBookingDocumentWidget(modalEl, options = {}) {
            const placeholder = modalEl.querySelector('#domus-booking-documents');
            if (!placeholder) {
                return null;
            }
            const dateLabel = document.createElement('label');
            dateLabel.dataset.role = 'document-date';
            dateLabel.textContent = t('domus', 'Document date');
            const dateInput = document.createElement('input');
            dateInput.type = 'date';
            dateInput.name = 'documentDate';
            dateInput.value = options.initialSelection?.documentDate || options.defaultDate || '';
            dateLabel.appendChild(dateInput);
            placeholder.prepend(dateLabel);
            const lockedSelection = options.lockSelection === true ? options.initialSelection : null;
            if (lockedSelection?.type === 'link') {
                placeholder.closest('.domus-booking-section')?.classList.add('domus-booking-document-locked');
                const root = document.createElement('div');
                root.className = 'domus-doc-attachment domus-doc-attachment-modern';
                const card = document.createElement('div');
                card.className = 'domus-doc-card';
                if (!placeholder.querySelector('.domus-booking-documents-existing')) {
                    const previewUrl = String(lockedSelection.fileUrl || '').trim();
                    const previewPath = String(lockedSelection.filePath || '').trim();
                    const previewTitle = String(
                        (previewPath ? previewPath.split('/').pop() : '')
                        || lockedSelection.title
                        || t('domus', 'Document')
                    ).trim();
                    const previewIconHtml = '<span class="domus-icon domus-icon-document domus-dropzone-icon" aria-hidden="true"></span>';

                    if (previewUrl) {
                        card.innerHTML = '' +
                            '<a class="domus-booking-document-preview" href="' + Domus.Utils.escapeHtml(previewUrl) + '" target="_blank" rel="noopener">' +
                            '<div class="domus-booking-document-preview-content">' +
                            previewIconHtml +
                            '<strong>' + Domus.Utils.escapeHtml(previewTitle) + '</strong>' +
                            '</div>' +
                            '</a>';
                        Domus.Documents.bindPdfLink(card.querySelector('a'), {
                            id: lockedSelection.sourceLinkId,
                            fileName: previewTitle,
                            filePath: previewPath,
                            fileUrl: previewUrl
                        });
                    } else {
                        card.innerHTML = '' +
                            '<div class="domus-booking-document-preview">' +
                            '<div class="domus-booking-document-preview-content">' +
                            previewIconHtml +
                            '<strong>' + Domus.Utils.escapeHtml(previewTitle) + '</strong>' +
                            '</div>' +
                            '</div>';
                    }

                }

                const {uploadNameLabel, uploadNameInput: titleInput, noteLabel, noteInput} = Domus.Documents.createMetadataFields(lockedSelection);
                card.append(uploadNameLabel, noteLabel);
                root.appendChild(card);
                placeholder.appendChild(root);
                return {
                    root,
                    getSelection: () => ({
                        type: 'link',
                        filePath: String(lockedSelection.filePath || ''),
                        fileId: lockedSelection.fileId || undefined,
                        sourceLinkId: lockedSelection.sourceLinkId || undefined,
                        fileUrl: lockedSelection.fileUrl || undefined,
                        title: titleInput.value.trim() || undefined,
                        year: lockedSelection.year,
                        documentDate: lockedSelection.documentDate,
                        note: noteInput.value.trim() || undefined
                    })
                };
            }

            const widget = Domus.Documents.createAttachmentWidget({
                defaultYear: Domus.state.currentYear,
                includeYearInput: false,
                title: t('domus', 'Document'),
                subtitle: t('domus', 'Drop or select a file, or reuse one from Nextcloud.'),
                showHeader: false,
                largeDropZone: false,
                onSelectionChange: options.onSelectionChange
            });
            const titleField = widget.uploadNameInput?.closest('label');
            if (titleField) {
                titleField.classList.add('domus-booking-doc-title');
            }
            placeholder.appendChild(widget.root);

            if (widget.pickerButton && typeof OC !== 'undefined' && OC.dialogs?.filepicker) {
                widget.pickerButton.addEventListener('click', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    const startPath = options.getPickerPath?.() || undefined;
                    OC.dialogs.filepicker(t('domus', 'Select file'), function(path) {
                        widget.setPath(path);
                    }, false, '', true, 1, startPath);
                });
            }

            applyInitialDocumentSelection(widget, options.initialSelection);
            return widget;
        }

        function resolveCreateContext(formConfig = {}) {
            const configuredContext = String(formConfig.createContext || '').toLowerCase();
            if (configuredContext === 'booking' || configuredContext === 'document') {
                return configuredContext;
            }
            return formConfig.initialDocumentSelection ? 'document' : 'booking';
        }

        function buildCreateSectionMode(context, hasInitialDocumentSelection = false, options = {}) {
            const isDocumentPrimary = context === 'document';
            const bookingInitiallyEnabled = options.initialBookingEnabled === true || !isDocumentPrimary;
            return {
                primary: isDocumentPrimary ? 'document' : 'booking',
                booking: {
                    enabled: bookingInitiallyEnabled,
                    required: !isDocumentPrimary,
                    title: isDocumentPrimary
                        ? t('domus', 'Create a booking for this document')
                        : t('domus', 'Booking')
                },
                document: {
                    enabled: isDocumentPrimary || hasInitialDocumentSelection,
                    required: isDocumentPrimary,
                    title: isDocumentPrimary
                        ? t('domus', 'Document')
                        : t('domus', 'Add a document to this booking')
                }
            };
        }

        function resolveCreateSuccessMessage(successMessage, submission) {
            if (submission.bookingEnabled && submission.documentEnabled) {
                return t('domus', 'Booking and document created.');
            }
            if (!submission.bookingEnabled && submission.documentEnabled) {
                return t('domus', 'Document added.');
            }
            return successMessage;
        }

        async function saveBookingEntries(data, defaults, config) {
            if (!data.bookingEnabled) return [];
            const metadata = Array.isArray(config.editDocumentBookings)
                ? Object.fromEntries(Object.entries(data.metadata).filter(([key, value]) => String(value ?? '') !== String(defaults[key] ?? '')))
                : data.metadata;
            // Wait for every request before allowing a retry, including partial failures.
            const results = await Promise.allSettled(data.entries.map(async entry => {
                const {bookingId, row, ...values} = entry;
                const id = bookingId || config.editBookingId;
                if (id) {
                    await Domus.Api.updateBooking(id, {...metadata, ...values});
                    return id;
                }
                const created = await Domus.Api.createBooking({...data.metadata, ...values});
                row.dataset.bookingId = created.id;
                row.querySelector('[data-role="remove-entry"]')?.remove();
                return created.id;
            }));
            const failure = results.find(result => result.status === 'rejected');
            if (failure) throw failure.reason;
            return results.map(result => result.value);
        }

        async function saveBookingTenancyAssignments(data) {
            const selected = new Set(data.additionalTenancyIds || []);
            const initial = new Set(data.initialTenancyIds || []);
            const added = [...selected].filter(id => !initial.has(id));
            const removed = [...initial].filter(id => !selected.has(id));
            if (data.documentEnabled && (added.length || removed.length)) {
                for (const detail of data.bookingDocumentDetails || []) {
                    const links = detail.linkedEntities || [];
                    const targets = links.filter(link => link.entityType !== 'tenancy' || !removed.includes(String(link.entityId)))
                        .map(link => ({entityType: link.entityType, entityId: link.entityId}));
                    added.forEach(entityId => targets.push({entityType: 'tenancy', entityId}));
                    await attachDocumentsToEntities([], {}, {
                        type: 'link',
                        filePath: detail.document.filePath,
                        sourceLinkId: detail.document.id,
                        title: detail.document.fileName,
                        note: detail.document.note,
                        documentDate: detail.document.documentDate
                    }, targets);
                    await Promise.all(links.filter(link => link.entityType === 'tenancy' && removed.includes(String(link.entityId)))
                        .map(link => Domus.Api.unlinkDocument(link.id)));
                }
            }
        }

        function saveBookingDocument(data, bookingIds, formConfig) {
            const editDocumentLinkId = formConfig.editDocumentLinkId;
            const documentEditMode = Boolean(editDocumentLinkId);
            if (!data.documentEnabled || !data.document) {
                return Promise.resolve();
            }
            const documentMetadata = documentEditMode ? {} : data.metadata;

            const managedIds = new Set(data.managedTenancyIds || []);
            const selectedIds = new Set(data.additionalTenancyIds || []);
            const targets = (formConfig.documentTargets || []).filter(target => target.entityType !== 'tenancy' || !managedIds.has(String(target.entityId)) || selectedIds.has(String(target.entityId)));
            (data.additionalTenancyIds || []).forEach(entityId => targets.push({entityType: 'tenancy', entityId}));
            if (!documentEditMode) {
                return attachDocumentsToEntities(bookingIds, documentMetadata, data.document, targets);
            }
            return attachDocumentsToEntities(bookingIds, documentMetadata, data.document, targets)
                .then(links => {
                    const retained = (links || []).some(link => String(link.id) === String(editDocumentLinkId));
                    const removedIds = (formConfig.documentLinks || [])
                        .filter(link => link.entityType === 'tenancy' && managedIds.has(String(link.entityId)) && !selectedIds.has(String(link.entityId)))
                        .map(link => String(link.id));
                    if (!retained) removedIds.push(String(editDocumentLinkId));
                    return Promise.all(Array.from(new Set(removedIds), id => Domus.Api.unlinkDocument(id)));
                });
        }

        function openCreateModal(defaults = {}, onCreated, formConfig = {}) {
            const accountFilter = formConfig.accountFilter !== undefined
                ? formConfig.accountFilter
                : (Domus.Role.isBuildingMgmtView()
                    ? (nr) => String(nr).startsWith('4')
                    : (Domus.Role.getCurrentRole() === 'landlord'
                        ? (nr) => String(nr).startsWith('2')
                        : null));
            const parsedEditBookingId = formConfig.editBookingId !== undefined && formConfig.editBookingId !== null
                ? parseInt(formConfig.editBookingId, 10)
                : null;
            const parsedEditDocumentLinkId = formConfig.editDocumentLinkId !== undefined && formConfig.editDocumentLinkId !== null
                ? parseInt(formConfig.editDocumentLinkId, 10)
                : null;
            const editBookingId = Number.isNaN(parsedEditBookingId) ? null : parsedEditBookingId;
            const editDocumentLinkId = Number.isNaN(parsedEditDocumentLinkId) ? null : parsedEditDocumentLinkId;
            const bookingEditMode = editBookingId !== null;
            const documentEditMode = editDocumentLinkId !== null;
            const hidePropertyField = Boolean(defaults.propertyId) || Boolean(formConfig.hidePropertyField);
            const hideUnitField = (Boolean(defaults.unitId) && !Domus.Role.isBuildingMgmtView()) || Boolean(formConfig.hideUnitField);
            const createContext = resolveCreateContext(formConfig);
            const sectionMode = formConfig.sectionMode || buildCreateSectionMode(createContext, Boolean(formConfig.initialDocumentSelection), {
                initialBookingEnabled: formConfig.initialBookingEnabled
            });
            const readOnly = (bookingEditMode || documentEditMode) && formConfig.readOnly === true;
            if (readOnly) {
                sectionMode.booking = {enabled: !formConfig.omitBookingSection, required: true};
                sectionMode.document = {enabled: true, required: true, title: t('domus', 'Documents')};
            }
            const title = readOnly ? (documentEditMode ? t('domus', 'Edit document') : t('domus', 'Display Booking')) : formConfig.title || (documentEditMode
                ? t('domus', 'Edit document')
                : (bookingEditMode
                    ? t('domus', 'Edit booking')
                    : (createContext === 'document' ? t('domus', 'Add document') : t('domus', 'Add booking'))));
            const successMessage = formConfig.successMessage || t('domus', '{entity} created.', { entity: t('domus', 'Booking') });
            const multiEntry = formConfig.multiEntry !== undefined ? formConfig.multiEntry : !bookingEditMode;
            const today = new Date();
            const pad = (value) => String(value).padStart(2, '0');
            const todayValue = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
            if (!defaults.date) {
                defaults = Object.assign({}, defaults, { date: todayValue });
            }

            Promise.all([
                Domus.Api.getProperties(),
                Domus.Api.getUnits()
            ])
                .then(([properties, units]) => {
                    const accountOptions = Domus.Accounts.toOptions(true, accountFilter, false, false);
                    const propertyOptions = [{ value: '', label: t('domus', 'Select property') }].concat((properties || []).map(p => ({
                        value: p.id,
                        label: p.name || `${t('domus', 'Property')} #${p.id}`
                    })));
                    const effectiveUnits = (formConfig.restrictUnitsToProperty && defaults.propertyId)
                        ? (units || []).filter(u => String(u.propertyId) === String(defaults.propertyId))
                        : (units || []);
                    const unitOptions = [{ value: '', label: t('domus', 'Select unit') }].concat(effectiveUnits.map(u => ({
                        value: u.id,
                        label: u.label || `${t('domus', 'Unit')} #${u.id}`
                    })));

                    const modal = Domus.UI.openModal({
                        title,
                        headerActions: [
                            ...(readOnly ? ['<span class="domus-badge domus-badge-alert">' + Domus.Utils.escapeHtml(t('domus', 'Year already closed')) + '</span>'] : []),
                            ...(bookingEditMode && defaults.propertyId && !defaults.unitId && defaults.distributionKeyId && Domus.Role.isBuildingMgmtView()
                                ? [Domus.UI.buildModalAction(t('domus', 'Cost allocation'), () => Domus.Allocations.openModal(defaults.propertyId, Number(defaults.date.slice(0, 4)), editBookingId))] : [])
                        ],
                        content: buildBookingForm({ accountOptions, propertyOptions, unitOptions }, defaults, {
                            multiEntry,
                            readOnly,
                            hidePropertyField,
                            hideUnitField,
                            sectionMode,
                            editBookingId,
                            editDocumentLinkId,
                            omitBookingSection: formConfig.omitBookingSection,
                            tenancyAssignment: formConfig.tenancyAssignment
                        })
                    });
                    let selectionChanged = () => {};
                    const docWidget = readOnly && !documentEditMode ? null : mountBookingDocumentWidget(modal.modalEl, {
                        onSelectionChange: () => selectionChanged(),
                        initialSelection: formConfig.initialDocumentSelection || null,
                        defaultDate: defaults.date,
                        lockSelection: formConfig.lockDocumentSelection === true,
                        getPickerPath: () => {
                            const unitId = modal.modalEl.querySelector('[name="unitId"]')?.value;
                            return effectiveUnits.find(unit => String(unit.id) === String(unitId))?.documentPath;
                        }
                    });
                    if (!Domus.Role.isBuildingMgmtView() && (defaults.unitId || createContext === 'document') && !bookingEditMode && !documentEditMode && !readOnly
                        && (createContext === 'document' || (formConfig.assignmentPreview && !formConfig.omitBookingSection))) {
                        selectionChanged = mountAssignmentPreview(modal, docWidget, defaults.unitId, effectiveUnits, formConfig.omitBookingSection ? null : (rows, period) => {
                            const toggle = modal.modalEl.querySelector('[data-role="section-toggle"][data-section="booking"]');
                            if (toggle?.getAttribute('aria-expanded') === 'false') toggle.click();
                            const entries = modal.modalEl.querySelector('#domus-booking-entries');
                            if (!entries) return;
                            const invoiceDate = modal.modalEl.querySelector('input[name="date"]');
                            const yearSource = period?.end || period?.start || invoiceDate?.value || '';
                            const year = /^(\d{4})-\d{2}-\d{2}$/.exec(yearSource)?.[1];
                            if (year) {
                                ['date', 'deliveryDate'].forEach(name => {
                                    const input = modal.modalEl.querySelector(`input[name="${name}"]`);
                                    if (!input) return;
                                    input.value = `${year}-12-31`;
                                    input.dispatchEvent(new Event('input', {bubbles: true}));
                                    input.dispatchEvent(new Event('change', {bubbles: true}));
                                });
                            }
                            // Keep manually entered lines; replace only unused placeholder rows.
                            entries.querySelectorAll('.domus-booking-entry').forEach(row => {
                                const account = row.querySelector('[data-role="account"]');
                                const amount = row.querySelector('[data-role="amount"]');
                                if (!account?.value && (!amount?.value || amount.dataset.defaultAmount === '1')) row.remove();
                            });
                            rows.forEach(row => entries.appendChild(buildBookingEntryRow(accountOptions, {account: row.account, amount: row.amount}, multiEntry)));
                            if (multiEntry) addTrailingBookingEntryIfNeeded(entries, accountOptions);
                            updateRemoveButtons(entries);
                            entries.dispatchEvent(new Event('input', {bubbles: true}));
                        });
                    }
                    bindBookingForm(modal, data => {
                        return saveBookingEntries(data, defaults, {...formConfig, editBookingId})
                            .then(async bookingIds => {
                                await saveBookingTenancyAssignments(data);
                                await saveBookingDocument(data, bookingIds, formConfig);
                            })
                            .then(() => {
                                const message = bookingEditMode || documentEditMode
                                    ? t('domus', 'Changes saved.')
                                    : resolveCreateSuccessMessage(successMessage, data);
                                Domus.UI.showNotification(message, 'success');
                                modal.close();
                                (onCreated || renderList)();
                            })
                            .catch(err => Domus.UI.showNotification(err.message, 'error'));
                    }, {
                        multiEntry,
                        readOnly,
                        accountOptions,
                        editBookingId,
                        editDocumentLinkId,
                        initialEntries: Array.isArray(formConfig.initialEntries) && formConfig.initialEntries.length
                            ? formConfig.initialEntries
                            : (defaults && (defaults.account || defaults.amount) ? [{ account: defaults.account, amount: defaults.amount }] : []),
                        docWidget,
                        documentTargets: formConfig.documentTargets || [],
                        sectionMode,
                        lockDocumentSelection: formConfig.lockDocumentSelection === true,
                        allowDocumentWithoutRelation: formConfig.allowDocumentWithoutRelation === true,
                        onDeleted: () => {
                            modal.close();
                            (onCreated || renderList)();
                        }
                    });
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function openEditModal(id, refreshContext = {}, formConfig = {}) {
            Domus.Api.get('/bookings/' + id)
                .then(booking => {
                    const defaults = {
                        propertyId: booking?.propertyId || undefined,
                        unitId: booking?.unitId || undefined,
                        date: booking?.date || undefined,
                        deliveryDate: booking?.deliveryDate || booking?.date || undefined,
                        distributionKeyId: booking?.distributionKeyId || undefined,
                        description: booking?.description || undefined
                    };
                    const nextFormConfig = Object.assign({}, formConfig, {
                        editBookingId: id,
                        readOnly: booking?.yearClosed === true,
                        multiEntry: false,
                        createContext: 'booking',
                        initialBookingEnabled: true,
                        initialEntries: [{
                            account: booking?.account || '',
                            amount: booking?.amount !== undefined && booking?.amount !== null ? booking.amount : ''
                        }],
                        initialDocumentSelection: null,
                        lockDocumentSelection: false
                    });
                    openCreateModal(defaults, () => refreshBookingContext(refreshContext), nextFormConfig);
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function refreshBookingContext(context) {
            const view = context?.refreshView;
            const entityId = context?.refreshId;
            if (view === 'propertyDetail' && entityId) {
                Domus.Properties.renderDetail(entityId);
                return;
            }
            if (view === 'unitDetail' && entityId) {
                Domus.Units.refreshDetail(entityId);
                return;
            }
            if (view === 'bookings') {
                renderList();
                return;
            }
        }

        function bindBookingForm(modalContext, onSubmit, options = {}) {
            const form = modalContext.modalEl.querySelector('[data-role="booking-form"]');
            const cancel = modalContext.modalEl.querySelector('#domus-booking-cancel');
            const entriesContainer = modalContext.modalEl.querySelector('#domus-booking-entries');
            const multiEntry = options.multiEntry !== false;
            const docWidget = options.docWidget;
            const bookingSection = form?.querySelector('[data-section="booking"]');
            const documentSection = form?.querySelector('[data-section="document"]');
            const bookingToggle = form?.querySelector('[data-role="section-toggle"][data-section="booking"]');
            const documentToggle = form?.querySelector('[data-role="section-toggle"][data-section="document"]');
            const sectionState = {
                bookingEnabled: options.sectionMode
                    ? options.sectionMode.booking?.enabled !== false
                    : (bookingToggle ? bookingToggle.getAttribute('aria-expanded') === 'true' : true),
                documentEnabled: options.sectionMode
                    ? options.sectionMode.document?.enabled !== false
                    : (documentToggle ? documentToggle.getAttribute('aria-expanded') === 'true' : true)
            };
            const distributionSelect = modalContext.modalEl.querySelector('#domus-booking-distribution');
            // The initial selection is applied after the options arrive. Loading
            // those options is initialization, not a change to the user's draft.
            let distributionValue = distributionSelect?.dataset.selected || '';
            const propertySelect = form?.querySelector('[name="propertyId"]');
            const invoiceDateInput = form?.querySelector('input[name="date"]');
            const deliveryDateInput = form?.querySelector('input[name="deliveryDate"]');
            const deleteBookingButton = modalContext.modalEl.querySelector('#domus-booking-delete');
            const deleteDocumentButton = modalContext.modalEl.querySelector('#domus-document-delete');
            const unitField = form?.querySelector('[data-role="unit-field"]');
            const unitSelect = form?.querySelector('select[name="unitId"]');
            const isBuildingMgmt = Domus.Role.isBuildingMgmtView();
            const unitAllocationValue = 'unit-allocation';
            let lastInvoiceDate = invoiceDateInput ? invoiceDateInput.value : '';
            let deliveryTouched = deliveryDateInput
                ? (deliveryDateInput.value !== '' && deliveryDateInput.value !== lastInvoiceDate)
                : false;

            initializeBookingEntries(entriesContainer, options.accountOptions || [], options.initialEntries || [{}], multiEntry && !options.readOnly);
            if (options.readOnly) {
                modalContext.modalEl.querySelectorAll('input, select, textarea, [data-section="document"] button').forEach(control => { control.disabled = true; });
                cancel?.addEventListener('click', () => modalContext.close());
                form?.addEventListener('submit', event => event.preventDefault());
                if (distributionSelect) {
                    const selected = distributionSelect.dataset.selected || '';
                    const option = document.createElement('option');
                    option.value = selected;
                    option.textContent = selected === unitAllocationValue ? t('domus', 'Unit allocation') : selected;
                    distributionSelect.replaceChildren(option);
                    const propertyId = form.querySelector('[name="propertyId"]')?.value;
                    if (propertyId && selected && selected !== unitAllocationValue) {
                        Domus.Api.getDistributions(propertyId).then(list => {
                            option.textContent = (list || []).find(item => String(item.id) === selected)?.name || selected;
                        }).catch(error => Domus.UI.showNotification(error.message, 'error'));
                    }
                }
                return;
            }

            function setSectionEnabled(sectionName, enabled) {
                const section = sectionName === 'booking' ? bookingSection : documentSection;
                const toggle = sectionName === 'booking' ? bookingToggle : documentToggle;
                if (!section) {
                    return;
                }
                const documentDateLabel = form?.querySelector('[data-role="document-date"]');
                if (documentDateLabel) documentDateLabel.hidden = sectionState.bookingEnabled && !options.editDocumentLinkId;
                section.classList.toggle('is-disabled', !enabled);
                section.dataset.enabled = enabled ? '1' : '0';
                if (toggle) {
                    toggle.setAttribute('aria-expanded', String(enabled));
                }

                section.querySelectorAll('input, select, textarea, button').forEach(control => {
                    if (control === toggle) {
                        return;
                    }
                    if (control.tagName === 'INPUT' && control.type === 'hidden') {
                        return;
                    }
                    if (control.dataset.domusOriginalDisabled === undefined) {
                        control.dataset.domusOriginalDisabled = control.disabled ? '1' : '0';
                    }
                    if (enabled) {
                        const originalDisabled = control.dataset.domusOriginalDisabled === '1';
                        control.disabled = originalDisabled;
                        if (control.dataset.domusRequired === '1') {
                            control.required = true;
                            control.dataset.domusRequired = '';
                        }
                        return;
                    }
                    if (control.required) {
                        control.dataset.domusRequired = '1';
                        control.required = false;
                    }
                    control.disabled = true;
                });
            }

            function toggleUnitField(isVisible) {
                if (!unitField) {
                    return;
                }
                if (isVisible) {
                    unitField.removeAttribute('hidden');
                    unitSelect?.setAttribute('required', '');
                } else {
                    unitField.setAttribute('hidden', '');
                    unitSelect?.removeAttribute('required');
                    if (unitSelect) {
                        unitSelect.value = '';
                    }
                }
            }

            let distributionRequest = 0;
            function updateDistributionOptions(propertyId) {
                const request = ++distributionRequest;
                if (!distributionSelect) {
                    return;
                }
                const emptyOption = '<option value="">' + Domus.Utils.escapeHtml(t('domus', 'Select distribution')) + '</option>';
                const unitAllocationOption = isBuildingMgmt
                    ? '<option value="' + Domus.Utils.escapeHtml(unitAllocationValue) + '">' + Domus.Utils.escapeHtml(t('domus', 'Unit allocation')) + '</option>'
                    : '';
                if (!propertyId) {
                    distributionSelect.innerHTML = emptyOption + unitAllocationOption;
                    distributionSelect.disabled = true;
                    toggleUnitField(false);
                    return;
                }
                distributionSelect.disabled = true;
                Domus.Api.getDistributions(propertyId)
                    .then(list => {
                        if (request !== distributionRequest || !form.isConnected) return;
                        const optionsHtml = (list || []).map(d => '<option value="' + Domus.Utils.escapeHtml(d.id) + '">' + Domus.Utils.escapeHtml(d.name || ('#' + d.id)) + ' (' + Domus.Utils.escapeHtml(Domus.Distributions.getTypeLabel(d.type)) + ')</option>');
                        distributionSelect.innerHTML = emptyOption + unitAllocationOption + optionsHtml.join('');
                        const desired = distributionValue;
                        if (desired) {
                            distributionSelect.value = desired;
                        }
                        if (isBuildingMgmt) {
                            toggleUnitField(distributionSelect.value === unitAllocationValue);
                        }
                        distributionSelect.disabled = false;
                    })
                    .catch(err => {
                        if (request !== distributionRequest || !form.isConnected) return;
                        Domus.UI.showNotification(err.message, 'error');
                        distributionSelect.innerHTML = emptyOption;
                        distributionSelect.disabled = false;
                    });
            }

            const tenancyAssignmentRoot = form?.querySelector('[data-role="document-tenancy-assignment"]');
            let tenancyRequest = 0;
            let tenancyUnitId = null;
            let bookingDocumentDetails = [];
            let initialTenancyIds = Array.from(form.querySelectorAll('[name="additionalTenancyIds"]:checked'), input => input.value);
            async function updateTenancyAssignment(force = false) {
                if (!tenancyAssignmentRoot || options.editDocumentLinkId) return;
                const unitId = form.querySelector('[name="unitId"]')?.value || '';
                tenancyAssignmentRoot.hidden = !sectionState.documentEnabled || (!unitId && !options.editBookingId);
                if (tenancyAssignmentRoot.hidden || (!force && tenancyUnitId === unitId)) return;
                tenancyUnitId = unitId;
                const request = ++tenancyRequest;
                bookingDocumentDetails = [];
                initialTenancyIds = [];
                tenancyAssignmentRoot.innerHTML = '<span class="muted">' + Domus.Utils.escapeHtml(t('domus', 'Loading…')) + '</span>';
                try {
                    const tenancies = await Domus.Api.get(unitId ? '/units/' + unitId + '/tenancies' : '/tenancies');
                    if (request !== tenancyRequest || !form.isConnected || form.querySelector('[name="unitId"]')?.value !== unitId) return;
                    let documentTargets = options.documentTargets;
                    let details = [];
                    if (options.editBookingId) {
                        const documents = await Domus.Api.getDocuments('booking', options.editBookingId);
                        details = await Promise.all((documents || []).map(document => Domus.Api.getDocumentDetail(document.id)));
                        documentTargets = details.flatMap(detail => detail.linkedEntities || []);
                    }
                    if (request !== tenancyRequest || !form.isConnected || form.querySelector('[name="unitId"]')?.value !== unitId) return;
                    const assignment = Domus.Documents.buildTenancyAssignment(tenancies, documentTargets);
                    bookingDocumentDetails = details;
                    initialTenancyIds = assignment.existing.map(option => String(option.id));
                    tenancyAssignmentRoot.innerHTML = (assignment.available.length + assignment.existing.length)
                        ? renderTenancyAssignment(assignment, details.length > 0 && !Domus.Access.can('deleteRecords'))
                        : '<span class="muted">' + Domus.Utils.escapeHtml(t('domus', 'No tenancies available.')) + '</span>';
                } catch (error) {
                    if (request !== tenancyRequest || !form.isConnected || form.querySelector('[name="unitId"]')?.value !== unitId) return;
                    tenancyAssignmentRoot.innerHTML = '<span class="muted">' + Domus.Utils.escapeHtml(t('domus', 'Could not load tenancies.')) + '</span> ' +
                        '<button type="button">' + Domus.Utils.escapeHtml(t('domus', 'Retry')) + '</button>';
                    tenancyAssignmentRoot.querySelector('button').addEventListener('click', () => updateTenancyAssignment(true));
                }
            }
            unitSelect?.addEventListener('change', () => {
                if (options.editDocumentLinkId) return;
                ++tenancyRequest;
                tenancyUnitId = null;
                tenancyAssignmentRoot.innerHTML = '';
                updateTenancyAssignment();
            });
            form.addEventListener('domus:booking-documents-loaded', () => updateTenancyAssignment(true));
            updateTenancyAssignment();

            [bookingToggle, documentToggle].forEach(toggle => {
                toggle?.addEventListener('click', function() {
                    const enabled = this.getAttribute('aria-expanded') !== 'true';
                    if (this.dataset.section === 'booking') {
                        sectionState.bookingEnabled = enabled;
                    } else {
                        sectionState.documentEnabled = enabled;
                    }
                    if (!sectionState.bookingEnabled && !sectionState.documentEnabled) {
                        if (this.dataset.section === 'booking') {
                            sectionState.bookingEnabled = true;
                        } else {
                            sectionState.documentEnabled = true;
                        }
                    }
                    setSectionEnabled('booking', sectionState.bookingEnabled);
                    setSectionEnabled('document', sectionState.documentEnabled);
                    updateTenancyAssignment();
                });
            });

            setSectionEnabled('booking', sectionState.bookingEnabled);
            setSectionEnabled('document', sectionState.documentEnabled);
            if (distributionSelect) {
                updateDistributionOptions(propertySelect ? propertySelect.value : null);
            } else if (isBuildingMgmt) {
                toggleUnitField(false);
            }

            if (isBuildingMgmt && distributionSelect) {
                const initialDistribution = distributionSelect.dataset.selected || distributionSelect.value || '';
                toggleUnitField(initialDistribution === unitAllocationValue);
            }

            if (multiEntry) {
                entriesContainer?.addEventListener('input', (e) => {
                    if (e.target && e.target.dataset && e.target.dataset.role === 'amount') {
                        addTrailingBookingEntryIfNeeded(entriesContainer, options.accountOptions || []);
                    }
                });

                entriesContainer?.addEventListener('click', (e) => {
                    if (e.target && e.target.dataset && e.target.dataset.role === 'remove-entry') {
                        const row = e.target.closest('.domus-booking-entry');
                        if (row && entriesContainer) {
                            row.remove();
                            ensureAtLeastOneBookingEntry(entriesContainer, options.accountOptions || []);
                            updateRemoveButtons(entriesContainer);
                        }
                    }
                });
            }

            cancel?.addEventListener('click', modalContext.requestClose);
            deleteBookingButton?.addEventListener('click', () => {
                Domus.UI.confirmAction({
                    title: t('domus', 'Delete {entity}?', { entity: t('domus', 'Booking') }),
                    message: t('domus', 'Delete {entity}?', { entity: t('domus', 'Booking') }),
                    confirmLabel: t('domus', 'Delete')
                }).then(confirmed => {
                    if (!confirmed || !options.editBookingId) {
                        return;
                    }
                    Domus.Api.deleteBooking(options.editBookingId)
                        .then(() => {
                            Domus.UI.showNotification(t('domus', '{entity} deleted.', { entity: t('domus', 'Booking') }), 'success');
                            options.onDeleted?.();
                        })
                        .catch(err => Domus.UI.showNotification(err.message, 'error'));
                });
            });
            deleteDocumentButton?.addEventListener('click', () => {
                Domus.UI.confirmAction({
                    title: t('domus', 'Delete {entity}?', { entity: t('domus', 'Document') }),
                    message: t('domus', 'Delete {entity}?', { entity: t('domus', 'Document') }),
                    confirmLabel: t('domus', 'Delete')
                }).then(confirmed => {
                    if (!confirmed || !options.editDocumentLinkId) {
                        return;
                    }
                    Domus.Api.unlinkDocument(options.editDocumentLinkId)
                        .then(() => {
                            Domus.UI.showNotification(t('domus', '{entity} deleted.', { entity: t('domus', 'Document') }), 'success');
                            options.onDeleted?.();
                        })
                        .catch(err => Domus.UI.showNotification(err.message, 'error'));
                });
            });
            propertySelect?.addEventListener('change', function() {
                distributionValue = '';
                updateDistributionOptions(this.value);
            });
            distributionSelect?.addEventListener('change', function() {
                distributionValue = this.value;
                if (isBuildingMgmt) {
                    toggleUnitField(this.value === unitAllocationValue);
                }
            });
            deliveryDateInput?.addEventListener('change', function() {
                deliveryTouched = deliveryDateInput.value !== '' && deliveryDateInput.value !== invoiceDateInput?.value;
            });
            invoiceDateInput?.addEventListener('change', function() {
                if (!deliveryDateInput) {
                    return;
                }
                if (!deliveryTouched || deliveryDateInput.value === '' || deliveryDateInput.value === lastInvoiceDate) {
                    deliveryDateInput.value = this.value;
                    deliveryTouched = false;
                }
                lastInvoiceDate = this.value;
            });
            modalContext.protectChanges(() => ({
                fields: Domus.UI.getFormState(form, '#domus-booking-entries input, #domus-booking-entries select, #domus-booking-distribution, [name="additionalTenancyIds"]'),
                additionalTenancyIds: (() => {
                    const selected = Array.from(form.querySelectorAll('[name="additionalTenancyIds"]:checked'), input => input.value);
                    return [...selected.filter(id => !initialTenancyIds.includes(id)), ...initialTenancyIds.filter(id => !selected.includes(id))].sort();
                })(),
                distribution: distributionValue,
                documentPath: docWidget?.getSelection()?.filePath || '',
                entries: Array.from(entriesContainer?.querySelectorAll('.domus-booking-entry') || []).map(row => {
                    const account = row.querySelector('[data-role="account"]')?.value || '';
                    const input = row.querySelector('[data-role="amount"]');
                    const amount = input?.value || '';
                    const emptyDefault = input?.dataset.defaultAmount === '1' && Number(amount) === 0;
                    if (!account && (amount === '' || emptyDefault) && !input?.validity.badInput) {
                        return null;
                    }
                    return [account, amount === '' ? '' : Number(amount), !!input?.validity.badInput];
                }).filter(Boolean)
            }));
            let saving = false;
            form?.addEventListener('submit', function(e) {
                e.preventDefault();
                if (saving) return;
                const bookingEnabled = sectionState.bookingEnabled;
                const documentEnabled = sectionState.documentEnabled;
                const formData = {};
                Array.prototype.forEach.call(form.elements, el => {
                    if (el.name && !el.disabled && !el.closest('.domus-booking-entry') && !el.closest('#domus-booking-documents')) {
                        formData[el.name] = el.value;
                    }
                });
                Object.keys(formData).forEach(key => {
                    if (formData[key] === '' && key !== 'description') delete formData[key];
                });
                const additionalTenancyIds = documentEnabled
                    ? Array.from(form.querySelectorAll('[name="additionalTenancyIds"]:checked'), input => input.value)
                    : [];
                delete formData.additionalTenancyIds;

                let entries = [];
                if (bookingEnabled) {
                    const { entries: collectedEntries, error } = collectBookingEntries(entriesContainer, multiEntry);
                    if (error) {
                        Domus.UI.showNotification(error, 'error');
                        return;
                    }
                    entries = collectedEntries;

                    if (isBuildingMgmt && distributionSelect) {
                        const selection = distributionSelect.value;
                        if (selection === unitAllocationValue) {
                            if (!formData.unitId) {
                                Domus.UI.showNotification(t('domus', 'Select unit'), 'error');
                                return;
                            }
                            formData.distributionKeyId = null;
                        } else if (selection) {
                            formData.unitId = null;
                        }
                    }

                    if (!formData.date) {
                        Domus.UI.showNotification(t('domus', 'Invoice date is required.'), 'error');
                        return;
                    }
                    if (!formData.deliveryDate) {
                        Domus.UI.showNotification(t('domus', 'Delivery date is required.'), 'error');
                        return;
                    }
                    if (!formData.propertyId && !formData.unitId) {
                        Domus.UI.showNotification(t('domus', 'Select a related property or unit.'), 'error');
                        return;
                    }
                }

                let documentSelection = documentEnabled && docWidget?.getSelection ? docWidget.getSelection() : null;
                if (documentSelection) {
                    const documentDate = bookingEnabled && !options.editDocumentLinkId ? formData.date : form.querySelector('[name="documentDate"]')?.value;
                    if (!documentDate || !/^\d{4}-\d{2}-\d{2}$/.test(documentDate)) {
                        Domus.UI.showNotification(t('domus', 'Invalid document date.'), 'error');
                        return;
                    }
                    documentSelection = Object.assign({}, documentSelection, {documentDate, year: Number(documentDate.slice(0, 4))});
                }
                if (options.sectionMode && documentEnabled && !documentSelection && options.lockDocumentSelection !== true && !options.editBookingId) {
                    Domus.UI.showNotification(t('domus', 'Choose a file to upload or link.'), 'error');
                    return;
                }
                if (!bookingEnabled && documentEnabled && !formData.propertyId && !formData.unitId && !additionalTenancyIds.length && !options.allowDocumentWithoutRelation) {
                    Domus.UI.showNotification(t('domus', 'Select a related property or unit, or enable booking creation.'), 'error');
                    return;
                }

                const payload = {
                    metadata: formData,
                    entries,
                    document: documentSelection,
                    bookingEnabled,
                    documentEnabled,
                    additionalTenancyIds,
                    initialTenancyIds,
                    bookingDocumentDetails,
                    managedTenancyIds: Array.from(form.querySelectorAll('[name="additionalTenancyIds"]'), input => input.value)
                };
                saving = true;
                const submit = modalContext.modalEl.querySelector('button[type="submit"]');
                if (submit) submit.disabled = true;
                form.setAttribute('aria-busy', 'true');
                Promise.resolve(onSubmit(payload)).finally(() => {
                    saving = false;
                    if (submit) submit.disabled = false;
                    form.removeAttribute('aria-busy');
                });
            });
        }

        function renderTenancyAssignment(assignment, readOnly = false) {
            const choices = [...(assignment?.existing || []).map(option => ({...option, checked: true})), ...(assignment?.available || [])];
            if (!choices.length) return '';
            return '<fieldset class="domus-document-tenancies"><legend>' + Domus.Utils.escapeHtml(t('domus', 'Assign to tenancies')) + '</legend>' +
                choices.map(option => '<label class="domus-document-tenancy-option"><input type="checkbox" name="additionalTenancyIds" value="' + Domus.Utils.escapeHtml(option.id) + '"' + (option.checked ? ' checked' : '') + (readOnly ? ' disabled' : '') + '>' +
                    '<span>' + Domus.Utils.escapeHtml(option.label) + '</span></label>').join('') + '</fieldset>';
        }

        function buildBookingForm(options, booking, formOptions = {}) {
            const formId = 'domus-booking-form-' + Math.random().toString(36).slice(2);
            const propertyOptions = Array.isArray(options?.propertyOptions)
                ? options.propertyOptions
                : [{ value: '', label: t('domus', 'Select property') }];
            const unitOptions = Array.isArray(options?.unitOptions)
                ? options.unitOptions
                : [{ value: '', label: t('domus', 'Select unit') }];
            const multiEntry = formOptions.multiEntry !== undefined ? formOptions.multiEntry : !booking;
            const bookingDate = booking?.date ? Domus.Utils.escapeHtml(booking.date) : '';
            const bookingDeliveryDate = booking?.deliveryDate
                ? Domus.Utils.escapeHtml(booking.deliveryDate)
                : bookingDate;
            const propertyLocked = Boolean(booking?.propertyId) || Boolean(formOptions.lockProperty);
            const isBuildingMgmt = Domus.Role.isBuildingMgmtView();
            const unitLocked = Boolean(formOptions.lockUnit) || (!isBuildingMgmt && Boolean(booking?.unitId));
            const selectedProperty = booking?.propertyId ? String(booking.propertyId) : '';
            const selectedUnit = booking?.unitId ? String(booking.unitId) : '';
            const unitAllocationValue = 'unit-allocation';
            const selectedDistributionKey = booking?.distributionKeyId
                ? String(booking.distributionKeyId)
                : (booking?.unitId && isBuildingMgmt ? unitAllocationValue : '');
            const isBookingEditMode = Boolean(formOptions.editBookingId);
            const hideProperty = formOptions.hidePropertyField || Domus.Role.getCurrentRole() === 'landlord';
            const hideUnit = Boolean(formOptions.hideUnitField) && Boolean(selectedUnit);
            const showDistribution = Domus.Distributions.canManageDistributions();
            const existingDocuments = isBookingEditMode
                ? '<div class="domus-booking-documents-existing">' +
                Domus.Documents.renderList('booking', formOptions.editBookingId, {
                    showLinkAction: false,
                    // Keep one owner of the booking draft when opening a nested document editor.
                    editBookings: false,
                    canManageDocuments: !formOptions.readOnly && Domus.Role.hasCapability('manageDocuments'),
                    showUnlinkAction: !formOptions.readOnly,
                    onLoaded: (documents, container) => {
                        container?.closest('form')?.dispatchEvent(new Event('domus:booking-documents-loaded'));
                        if (!documents.length) return;
                        const toggle = container?.closest('[data-section="document"]')?.querySelector('[data-role="section-toggle"]');
                        if (!toggle) return;
                        if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
                        const heading = document.createElement('h4');
                        heading.className = 'domus-booking-section-name';
                        heading.textContent = t('domus', 'Documents');
                        toggle.replaceWith(heading);
                    }
                }) +
                '</div>'
                : '';
            const bookingSectionContent = '<div class="domus-booking-dates">' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'Invoice date')) + ' *<input type="date" name="date" required value="' + bookingDate + '"></label>' +
                '<label>' + Domus.Utils.escapeHtml(t('domus', 'Delivery date')) + ' *<input type="date" name="deliveryDate" required value="' + bookingDeliveryDate + '"></label>' +
                '</div>' +
                '<div class="domus-booking-entries-wrapper">' +
                '<div class="domus-booking-entries-header">' + Domus.Utils.escapeHtml(t('domus', 'Amounts')) + '</div>' +
                (Domus.Role.getCurrentRole() === 'landlord'
                    ? '<div class="domus-booking-hint">' + Domus.Utils.escapeHtml(t('domus', 'Agreed base rent is calculated from tenancies. This form records expenses, not rent payments received.')) + '</div>'
                    : '') +
                '<div id="domus-booking-entries" class="domus-booking-entries" data-multi="' + (multiEntry ? '1' : '0') + '"></div>' +
                (formOptions.readOnly || !multiEntry ? '' : '<div class="domus-booking-hint">' + Domus.Utils.escapeHtml(t('domus', 'Add multiple booking lines. A new row appears automatically when you enter an amount.')) + '</div>') +
                '</div>' +
                '<label class="domus-booking-description-field">' + Domus.Utils.escapeHtml(t('domus', 'Description')) +
                '<input type="text" name="description" value="' + Domus.Utils.escapeHtml(String(booking?.description || '')) + '"></label>';
            const tenancyAssignmentContent = '<div data-role="document-tenancy-assignment">' +
                renderTenancyAssignment(formOptions.tenancyAssignment) + '</div>';
            const relationSectionContent = '<div class="domus-booking-relations">' +
                '<div class="domus-booking-entries-header">' + Domus.Utils.escapeHtml(t('domus', 'Assignment')) + '</div>' +
                (hideProperty ? (selectedProperty ? '<p class="domus-booking-assignment-context">' + Domus.Utils.escapeHtml(t('domus', 'Property')) + ': ' + Domus.Utils.escapeHtml(propertyOptions.find(opt => String(opt.value) === selectedProperty)?.label || selectedProperty) + '</p><input type="hidden" name="propertyId" value="' + Domus.Utils.escapeHtml(selectedProperty) + '">' : '')
                    : ('<label>' + Domus.Utils.escapeHtml(t('domus', 'Property')) + '<select name="propertyId"' + (propertyLocked ? ' disabled' : '') + '>' +
                    propertyOptions.map(opt => '<option value="' + Domus.Utils.escapeHtml(opt.value) + '"' + (String(opt.value) === selectedProperty ? ' selected' : '') + '>' + Domus.Utils.escapeHtml(opt.label) + '</option>').join('') +
                    '</select>' + (propertyLocked ? '<input type="hidden" name="propertyId" value="' + Domus.Utils.escapeHtml(selectedProperty) + '">' : '') + '</label>')) +
                (showDistribution ? '<label>' + Domus.Utils.escapeHtml(t('domus', 'Distribution key')) + '<select name="distributionKeyId" id="domus-booking-distribution" data-selected="' + Domus.Utils.escapeHtml(selectedDistributionKey) + '">' +
                '<option value="">' + Domus.Utils.escapeHtml(t('domus', 'Select distribution')) + '</option>' +
                '</select></label>' : '') +
                (hideUnit
                    ? '<p class="domus-booking-assignment-context domus-booking-fixed-unit">' + Domus.Utils.escapeHtml(t('domus', 'Unit')) + ': ' + Domus.Utils.escapeHtml(unitOptions.find(opt => String(opt.value) === selectedUnit)?.label || selectedUnit) + '</p><input type="hidden" name="unitId" value="' + Domus.Utils.escapeHtml(selectedUnit) + '">'
                    : ('<div class="domus-booking-unit-field" data-role="unit-field">' +
                        '<label>' + Domus.Utils.escapeHtml(t('domus', 'Unit')) + '<select name="unitId"' + (unitLocked ? ' disabled' : '') + '>' +
                        unitOptions.map(opt => '<option value="' + Domus.Utils.escapeHtml(opt.value) + '"' + (String(opt.value) === selectedUnit ? ' selected' : '') + '>' + Domus.Utils.escapeHtml(opt.label) + '</option>').join('') +
                        '</select>' + (unitLocked ? '<input type="hidden" name="unitId" value="' + Domus.Utils.escapeHtml(selectedUnit) + '">' : '') + '</label>' +
                        '</div>')) +
                '</div>';
            const documentSectionContent = existingDocuments;
            const sectionMode = formOptions.sectionMode || null;
            const useSectionMode = Boolean(sectionMode);
            const renderSection = (sectionKey, title, enabled, required, content) => '<section class="domus-booking-section' + (enabled ? '' : ' is-disabled') + '" data-section="' + Domus.Utils.escapeHtml(sectionKey) + '" data-required="' + (required ? '1' : '0') + '">' +
                '<div class="domus-booking-section-header">' +
                (required
                    ? '<h4 class="domus-booking-section-name">' + Domus.Utils.escapeHtml(title) + '</h4>'
                    : '<button type="button" class="domus-booking-disclosure" data-role="section-toggle" data-section="' + Domus.Utils.escapeHtml(sectionKey) + '" aria-expanded="' + String(enabled) + '">' + Domus.Utils.escapeHtml(sectionKey === 'document' ? t('domus', 'Attach document (optional)') : title) + '</button>') +
                '</div>' +
                '<div class="domus-booking-section-body"' + (sectionKey === 'document' ? ' id="domus-booking-documents"' : '') + '>' + content + '</div>' +
                '</section>';
            const bookingArea = useSectionMode
                ? (() => {
                    const bookingSection = {
                        key: 'booking',
                        title: sectionMode.booking?.title || t('domus', 'Booking'),
                        enabled: sectionMode.booking?.enabled !== false,
                        required: sectionMode.booking?.required === true,
                        content: bookingSectionContent
                    };
                    const documentSection = {
                        key: 'document',
                        title: sectionMode.document?.title || t('domus', 'Document'),
                        enabled: sectionMode.document?.enabled !== false,
                        required: sectionMode.document?.required === true,
                        content: documentSectionContent
                    };
                    const orderedSections = sectionMode.primary === 'document'
                        ? [documentSection, bookingSection]
                        : [bookingSection, documentSection];
                    const sections = '<div class="domus-booking-sections">' +
                        orderedSections.filter(section => !formOptions.omitBookingSection || section.key !== 'booking').map(section => renderSection(section.key, section.title, section.enabled, section.required, section.content)).join('') +
                        '</div>';
                    return sectionMode.primary === 'document' || formOptions.editDocumentLinkId
                        ? sections + relationSectionContent
                        : relationSectionContent + sections;
                })()
                : ('<div class="domus-booking-layout">' +
                    relationSectionContent +
                    bookingSectionContent +
                    documentSectionContent +
                    '</div>');
            return '<div class="domus-form' + (sectionMode?.primary === 'document' || formOptions.editDocumentLinkId ? ' domus-document-form' : '') + '">' +
                '<form id="' + formId + '" data-role="booking-form">' +
                bookingArea + tenancyAssignmentContent +
                '<div class="domus-form-actions">' +
                (formOptions.readOnly ? '<button type="button" id="domus-booking-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Close')) + '</button>' : (
                (sectionMode?.primary === 'document' || formOptions.editDocumentLinkId ? '' : '<button type="button" id="domus-booking-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>') +
                (isBookingEditMode && Domus.Access.can('deleteRecords') ? '<button type="button" class="domus-ghost" id="domus-booking-delete">' + Domus.Utils.escapeHtml(t('domus', 'Delete')) + '</button>' : '') +
                (formOptions.editDocumentLinkId && Domus.Access.can('deleteRecords') ? '<button type="button" class="domus-ghost" id="domus-document-delete">' + Domus.Utils.escapeHtml(t('domus', 'Delete document')) + '</button>' : '') +
                '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button>')) +
                '</div>' +
                '</form>' +
                '</div>';
        }

        function initializeBookingEntries(container, accountOptions, initialEntries, multiEntry) {
            if (!container) {
                return;
            }
            container.innerHTML = '';
            const entries = initialEntries && initialEntries.length ? initialEntries : [{ amount: 0, isDefaultAmount: true }];
            entries.forEach(entry => {
                container.appendChild(buildBookingEntryRow(accountOptions, entry, multiEntry));
            });
            if (multiEntry) {
                addTrailingBookingEntryIfNeeded(container, accountOptions);
            }
            updateRemoveButtons(container);
        }

        function buildBookingEntryRow(accountOptions, entry = {}, multiEntry = true) {
            const row = document.createElement('div');
            row.className = 'domus-booking-entry';
            if (entry.bookingId) row.dataset.bookingId = entry.bookingId;

            const accountSelect = document.createElement('select');
            accountSelect.name = 'account[]';
            accountSelect.dataset.role = 'account';
            accountSelect.setAttribute('aria-label', t('domus', 'Account'));
            accountOptions.forEach(opt => {
                const option = document.createElement('option');
                option.value = opt.value;
                option.textContent = opt.label;
                if (String(opt.value) === String(entry.account || '')) {
                    option.selected = true;
                }
                accountSelect.appendChild(option);
            });
            if (entry.account && !accountOptions.some(option => String(option.value) === String(entry.account))) {
                const option = document.createElement('option');
                option.value = entry.account;
                option.textContent = entry.account;
                option.selected = true;
                accountSelect.appendChild(option);
            }

            const amountInput = document.createElement('input');
            amountInput.type = 'number';
            amountInput.step = '0.01';
            amountInput.name = 'amount[]';
            amountInput.dataset.role = 'amount';
            amountInput.setAttribute('aria-label', t('domus', 'Amount'));
            if (entry.amount || entry.amount === 0) {
                amountInput.value = entry.amount;
                if (entry.isDefaultAmount) {
                    amountInput.dataset.defaultAmount = '1';
                }
            }

            row.appendChild(accountSelect);
            row.appendChild(amountInput);

            if (multiEntry && !entry.bookingId) {
                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'domus-booking-remove';
                removeBtn.dataset.role = 'remove-entry';
                removeBtn.setAttribute('aria-label', t('domus', 'Remove booking line'));
                removeBtn.textContent = '×';
                row.appendChild(removeBtn);
            }

            return row;
        }

        function addTrailingBookingEntryIfNeeded(container, accountOptions) {
            if (!container || !container.childElementCount) {
                container?.appendChild(buildBookingEntryRow(accountOptions, {}, true));
                return;
            }
            const rows = container.querySelectorAll('.domus-booking-entry');
            const lastRow = rows[rows.length - 1];
            const amountInput = lastRow?.querySelector('[data-role="amount"]');
            const isDefaultAmount = amountInput?.dataset?.defaultAmount === '1';
            if (amountInput && amountInput.value !== '' && !(isDefaultAmount && amountInput.value === '0')) {
                container.appendChild(buildBookingEntryRow(accountOptions, {}, true));
                updateRemoveButtons(container);
            }
        }

        function ensureAtLeastOneBookingEntry(container, accountOptions) {
            if (!container) {
                return;
            }
            if (!container.childElementCount) {
                container.appendChild(buildBookingEntryRow(accountOptions, {}, true));
            }
            addTrailingBookingEntryIfNeeded(container, accountOptions);
        }

        function updateRemoveButtons(container) {
            if (!container) {
                return;
            }
            const rows = Array.from(container.querySelectorAll('.domus-booking-entry'));
            const buttons = container.querySelectorAll('.domus-booking-remove');
            const disableRemoval = rows.length <= 1;
            buttons.forEach(btn => {
                btn.style.display = disableRemoval ? 'none' : '';
            });
        }

        function collectBookingEntries(container, multiEntry) {
            const entries = [];
            let error = null;
            if (!container) {
                return { entries: [], error: t('domus', 'No {entity} available.', { entity: t('domus', 'Booking lines') }) };
            }

            const rows = Array.from(container.querySelectorAll('.domus-booking-entry'));
            rows.forEach(row => {
                const account = row.querySelector('[data-role="account"]')?.value || '';
                const amountInput = row.querySelector('[data-role="amount"]');
                const amountValue = (amountInput?.value || '').trim();
                const isDefaultAmount = amountInput?.dataset?.defaultAmount === '1';
                const hasAmount = amountValue !== '' && !(isDefaultAmount && amountValue === '0' && account === '');
                const hasAccount = account !== '';

                if (!hasAmount && !hasAccount && !row.dataset.bookingId) {
                    return;
                }
                if (!hasAmount) {
                    error = t('domus', 'Enter an amount for each booking line.');
                    return;
                }
                if (!hasAccount) {
                    error = t('domus', 'Select an account for each amount.');
                    return;
                }
                const amount = parseFloat(amountValue);
                if (Number.isNaN(amount)) {
                    error = t('domus', 'Enter a valid amount.');
                    return;
                }
                entries.push(row.dataset.bookingId
                    ? { account, amount: amountValue, bookingId: Number(row.dataset.bookingId) }
                    : { account, amount: amountValue, row });
            });

            if (!error && !entries.length) {
                error = t('domus', 'Enter at least one amount.');
            }

            if (!multiEntry && entries.length > 1) {
                entries.splice(1);
            }

            return { entries, error };
        }

        return { renderList, renderInline, bindInlineTables, openCreateModal, openEditModal, openPreviousYearCopy };
    })();

    /**
     * Task templates (settings)
     */
})();
