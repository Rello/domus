/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

(function () {
    'use strict';

    window.Domus = window.Domus || {};

    Domus.Units = (function () {
        let kpiChartInstances = [];
        let kpiPartnerNameFitRafId = null;
        let kpiPartnerNameResizeBound = false;
        let unitPanelHeightRafId = null;
        let unitPanelHeightEventsBound = false;
        const statisticsPaginationState = {};
        const statisticsTablePageSize = 10;
        const listState = {
            units: [],
            unitOverviewById: {},
            query: ''
        };

        function getTenancySearchValues(tenancy) {
            const values = [tenancy?.partnerName];
            (tenancy?.partners || []).forEach(partner => {
                values.push(partner?.name);
                values.push(partner?.email);
                values.push(partner?.phone);
            });
            return values;
        }

        function getUnitSearchText(unit) {
            const values = [
                unit?.label,
                unit?.propertyName,
                unit?.street,
                unit?.zip,
                unit?.city,
                unit?.country,
                unit?.unitNumber,
                unit?.landRegister,
                unit?.unitType,
                unit?.taxId,
                unit?.notes
            ];
            (unit?.activeTenancies || []).concat(unit?.futureTenancies || []).forEach(tenancy => values.push(...getTenancySearchValues(tenancy)));
            (unit?.historicTenancies || []).forEach(tenancy => values.push(...getTenancySearchValues(tenancy)));
            return Domus.Utils.normalizeSearchValue(values.filter(Boolean).join(' '));
        }

        function getSortedUnits(units) {
            return (units || [])
                .slice()
                .sort((a, b) => {
                    const propertyA = (a?.propertyName || '').toLowerCase();
                    const propertyB = (b?.propertyName || '').toLowerCase();
                    if (propertyA < propertyB) {
                        return -1;
                    }
                    if (propertyA > propertyB) {
                        return 1;
                    }
                    const labelA = (a?.label || '').toLowerCase();
                    const labelB = (b?.label || '').toLowerCase();
                    if (labelA < labelB) {
                        return -1;
                    }
                    if (labelA > labelB) {
                        return 1;
                    }
                    return 0;
                });
        }

        function filterUnits(units, query) {
            const normalizedQuery = Domus.Utils.normalizeSearchValue(query);
            if (!normalizedQuery) {
                return getSortedUnits(units);
            }
            return getSortedUnits(units).filter(unit => getUnitSearchText(unit).includes(normalizedQuery));
        }

        function updateNavSearch() {
            Domus.Navigation.setPrimarySearch({
                views: ['units'],
                label: t('domus', 'Search units'),
                placeholder: t('domus', 'Search units, addresses or renters'),
                value: listState.query,
                onInput: value => {
                    listState.query = value || '';
                    renderListContent();
                }
            });
        }

        function buildOccupancyBadge(value) {
            if (Domus.Role.isBuildingMgmtView()) return '';
            const normalized = String(value || '').toLowerCase();
            if (normalized === 'occupied') {
                return '<span class="domus-badge domus-badge-occupied">' + Domus.Utils.escapeHtml(t('domus', 'Occupied')) + '</span>';
            }
            if (normalized === 'vacant') {
                return '<span class="domus-badge domus-badge-alert domus-badge-vacant">' + Domus.Utils.escapeHtml(t('domus', 'Vacant')) + '</span>';
            }
            return '';
        }

        function buildUnitAddress(unit) {
            const parts = [unit?.street, unit?.city]
                .filter(Boolean)
                .map(part => Domus.Utils.escapeHtml(part));
            if (!parts.length) {
                return Domus.Utils.escapeHtml(unit?.propertyName || t('domus', 'No property assigned'));
            }
            return '<span class="domus-icon domus-icon-location domus-overview-subtitle-icon" aria-hidden="true"></span>' +
                '<span class="domus-overview-subtitle-text">' + parts.join(', ') + '</span>';
        }

        function getUnitOccupancyStatus(unit) {
            return (unit?.activeTenancies || []).length > 0 ? 'occupied' : 'vacant';
        }

        function getUnitMonthlyBaseRent(unit) {
            return (unit?.activeTenancies || []).reduce((sum, tenancy) => {
                return sum + (Number(tenancy?.baseRent) || 0);
            }, 0);
        }

        function getUnitRentability(unit) {
            const overviewRentability = unit?.overviewStatistics?.netRentability;
            if (overviewRentability === undefined || overviewRentability === null || overviewRentability === '') {
                return '';
            }
            return Domus.Utils.formatPercentage(overviewRentability);
        }

        function mergeUnitsWithOverview(units, overview) {
            const rows = overview?.rows || [];
            const overviewById = rows.reduce((acc, row) => {
                const unitId = Number(row?.unitId);
                if (!unitId) {
                    return acc;
                }
                acc[unitId] = row;
                return acc;
            }, {});

            listState.unitOverviewById = overviewById;

            return (units || []).map(unit => ({
                ...unit,
                overviewStatistics: overviewById[Number(unit?.id)] || null
            }));
        }

        function buildUnitCard(unit) {
            const occupancyStatus = getUnitOccupancyStatus(unit);
            const address = buildUnitAddress(unit);
            const stats = [
                {
                    label: t('domus', 'Living area'),
                    value: Domus.Utils.escapeHtml(unit?.livingArea ? `${Domus.Utils.formatNumber(unit.livingArea, { minimumFractionDigits: 0, maximumFractionDigits: 2 })} m²` : '—')
                },
                {
                    label: t('domus', 'Monthly base rent'),
                    value: Domus.Utils.escapeHtml(Domus.Utils.formatCurrency(getUnitMonthlyBaseRent(unit)) || '€ 0.00')
                },
                {
                    label: t('domus', 'Estimated rentability'),
                    value: Domus.Utils.escapeHtml(getUnitRentability(unit) || '—')
                }
            ];

            if (Domus.Role.isBuildingMgmtView()) stats.splice(1);
            return {
                className: 'domus-unit-overview-card',
                imageHtml: Domus.UI.buildEntityImage('unit', unit, {
                    variant: 'overview',
                    alt: unit.label || t('domus', 'Unit')
                }),
                title: Domus.Utils.escapeHtml(unit.label || ''),
                subtitle: address,
                metaTitle: '',
                metaHtml: unit?.unitType
                    ? '<span class="domus-badge domus-badge-outline">' + Domus.Utils.escapeHtml(unit.unitType) + '</span>'
                    : '<span class="domus-overview-meta-empty">—</span>',
                statusHtml: buildOccupancyBadge(occupancyStatus),
                badgesHtml: unit?.propertyName
                    ? '<span class="domus-badge domus-badge-muted">' + Domus.Utils.escapeHtml(unit.propertyName) + '</span>'
                    : '',
                stats,
                footerHtml: '',
                dataset: unit.id ? { navigate: 'unitDetail', args: unit.id } : null
            };
        }

        function resetStatisticsPaginationState() {
            Object.keys(statisticsPaginationState).forEach(key => {
                delete statisticsPaginationState[key];
            });
        }

        function getStatisticsPaginationWrapperId(paginationKey) {
            const safeKey = String(paginationKey || '').replace(/[^a-zA-Z0-9-]/g, '-');
            return 'domus-unit-statistics-' + safeKey;
        }

        function bindStatisticsPagination(root = document) {
            const container = root || document;
            container.querySelectorAll('[data-domus-stat-pagination]').forEach(wrapper => {
                const paginationKey = wrapper.getAttribute('data-domus-stat-pagination');
                if (!paginationKey || !statisticsPaginationState[paginationKey]) {
                    return;
                }
                const state = statisticsPaginationState[paginationKey];
                Domus.UI.bindPagination(wrapper, {
                    currentPage: state.currentPage || 1,
                    onPageChange: nextPage => {
                        renderStatisticsTablePage(paginationKey, nextPage);
                    }
                });
            });
        }

        function resetStatisticsPaginationForContainer(container) {
            if (!container) {
                return;
            }
            container.querySelectorAll('[data-domus-stat-pagination]').forEach(wrapper => {
                const paginationKey = wrapper.getAttribute('data-domus-stat-pagination');
                if (!paginationKey || !statisticsPaginationState[paginationKey]) {
                    return;
                }
                statisticsPaginationState[paginationKey].currentPage = 1;
            });
        }

        function renderStatisticsTablePage(paginationKey, page) {
            const state = statisticsPaginationState[paginationKey];
            if (!state) {
                return;
            }
            const wrapper = document.getElementById(getStatisticsPaginationWrapperId(paginationKey));
            if (!wrapper) {
                return;
            }
            const markup = renderStatisticsTable(state.statistics, {
                ...state.options,
                page: page,
                wrapPanel: false
            });
            wrapper.outerHTML = markup;
            Domus.UI.bindRowNavigation();
            bindStatisticsPagination();
            const nextState = statisticsPaginationState[paginationKey];
            if (nextState && typeof nextState.options?.onPageRender === 'function') {
                nextState.options.onPageRender();
            }
        }

        function formatPartnerNames(partners) {
            return (partners || [])
                .map(p => p.name)
                .filter(Boolean)
                .join(', ');
        }

        function normalizeChartValue(value) {
            if (value === undefined || value === null || value === '') {
                return null;
            }
            const numeric = Number(value);
            return Number.isNaN(numeric) ? null : numeric;
        }

        function getRentabilityChartSeries(statistics) {
            const rows = (statistics?.revenue?.rows || [])
                .map(row => ({
                    year: normalizeChartValue(row?.year),
                    rentability: normalizeChartValue(row?.netRentability),
                    coldRent: normalizeChartValue(row?.baseRent)
                }))
                .filter(row => row.year);

            if (!rows.length) {
                return null;
            }

            rows.sort((a, b) => a.year - b.year);

            const labels = rows.map(row => String(row.year));
            const rentability = rows.map(row => row.rentability);
            const coldRent = rows.map(row => row.coldRent);
            const hasValues = rentability.some(value => value !== null) || coldRent.some(value => value !== null);

            if (!hasValues) {
                return null;
            }

            return {labels, rentability, coldRent};
        }

        function getLatestClosedYear(rows = []) {
            const parsedRows = rows
                .map(row => ({
                    year: normalizeChartValue(row?.year),
                    isProvisional: row?.isProvisional !== undefined ? !!row.isProvisional : true
                }))
                .filter(row => row.year);
            if (!parsedRows.length) {
                return null;
            }
            const closedYears = parsedRows
                .filter(row => !row.isProvisional)
                .map(row => row.year);
            if (!closedYears.length) {
                return null;
            }
            return Math.max(...closedYears);
        }

        function getLatestYear(rows = []) {
            const years = rows
                .map(row => normalizeChartValue(row?.year))
                .filter(year => year);
            if (!years.length) {
                return null;
            }
            return Math.max(...years);
        }

        function destroyKpiCharts() {
            kpiChartInstances.forEach(instance => instance?.destroy());
            kpiChartInstances = [];
        }

        function renderKpiLineChart(canvasId, labels, values, options = {}) {
            const chart = Domus.UI.renderKpiTrendChart(canvasId, labels, values, options);
            if (chart) kpiChartInstances.push(chart);
        }

        function renderKpiTileCharts(statistics) {
            destroyKpiCharts();
            const series = getRentabilityChartSeries(statistics);
            if (!series) {
                return;
            }
            renderKpiLineChart('domus-kpi-rentability-chart', series.labels, series.rentability);
            renderKpiLineChart('domus-kpi-cold-rent-chart', series.labels, series.coldRent);
        }

        function fitKpiPartnerNames() {
            const defaultFontSize = 25;
            const minFontSize = 10;
            const names = document.querySelectorAll('.domus-kpi-value .domus-partner-name');
            names.forEach(nameEl => {
                nameEl.style.fontSize = `${defaultFontSize}px`;
                nameEl.style.whiteSpace = 'nowrap';
                nameEl.style.wordBreak = 'normal';
                nameEl.style.overflowWrap = 'normal';
                nameEl.style.overflow = 'visible';
                nameEl.style.textOverflow = 'unset';
                const availableWidth = nameEl.clientWidth;
                if (!availableWidth) {
                    return;
                }
                let fontSize = defaultFontSize;
                while (fontSize > minFontSize && nameEl.scrollWidth > availableWidth) {
                    fontSize -= 1;
                    nameEl.style.fontSize = `${fontSize}px`;
                }
                if (nameEl.scrollWidth > availableWidth) {
                    nameEl.style.whiteSpace = 'normal';
                    nameEl.style.wordBreak = 'break-word';
                    nameEl.style.overflowWrap = 'anywhere';
                    nameEl.style.textOverflow = 'unset';
                }
            });
        }

        function scheduleKpiPartnerNameFit() {
            if (kpiPartnerNameFitRafId !== null) {
                cancelAnimationFrame(kpiPartnerNameFitRafId);
            }
            kpiPartnerNameFitRafId = requestAnimationFrame(() => {
                kpiPartnerNameFitRafId = null;
                fitKpiPartnerNames();
            });
        }

        function bindKpiPartnerNameFitResize() {
            if (kpiPartnerNameResizeBound) {
                return;
            }
            kpiPartnerNameResizeBound = true;
            const onResize = () => scheduleKpiPartnerNameFit();
            window.addEventListener('resize', onResize);
            Domus.UI.onContentDispose(() => {
                window.removeEventListener('resize', onResize);
                cancelAnimationFrame(kpiPartnerNameFitRafId);
                kpiPartnerNameFitRafId = null;
                kpiPartnerNameResizeBound = false;
            });
        }

        function applyUnitPanelHeights() {
            const panelRow = document.querySelector('.domus-unit-landlord-panels');
            if (!panelRow) {
                return;
            }
            const panelColumns = panelRow.querySelectorAll('.domus-unit-upcoming-panel, .domus-unit-panel-column');
            if (!panelColumns.length) {
                return;
            }
            if (window.matchMedia('(max-width: 1000px)').matches) {
                panelColumns.forEach(column => column.style.removeProperty('--domus-unit-panel-height'));
                return;
            }
            const viewportHeight = Math.floor(window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight || 0);
            const bottomGap = 20;
            panelColumns.forEach(column => {
                const rect = column.getBoundingClientRect();
                const availableHeight = Math.floor(viewportHeight - rect.top - bottomGap);
                if (availableHeight <= 0) {
                    column.style.removeProperty('--domus-unit-panel-height');
                    return;
                }
                const dynamicHeight = Math.min(430, Math.max(220, availableHeight));
                column.style.setProperty('--domus-unit-panel-height', `${dynamicHeight}px`);
            });
        }

        function scheduleUnitPanelHeightSync() {
            if (unitPanelHeightRafId !== null) {
                cancelAnimationFrame(unitPanelHeightRafId);
            }
            unitPanelHeightRafId = requestAnimationFrame(() => {
                unitPanelHeightRafId = null;
                applyUnitPanelHeights();
            });
        }

        function bindUnitPanelHeightEvents() {
            if (unitPanelHeightEventsBound) {
                return;
            }
            unitPanelHeightEventsBound = true;
            const onViewportChange = () => {
                if (Domus.state.currentView === 'unitDetail') {
                    scheduleUnitPanelHeightSync();
                }
            };
            window.addEventListener('resize', onViewportChange, { passive: true });
            window.addEventListener('scroll', onViewportChange, { passive: true });
            window.visualViewport?.addEventListener('resize', onViewportChange, { passive: true });
            window.visualViewport?.addEventListener('scroll', onViewportChange, { passive: true });
            Domus.UI.onContentDispose(() => {
                window.removeEventListener('resize', onViewportChange);
                window.removeEventListener('scroll', onViewportChange);
                window.visualViewport?.removeEventListener('resize', onViewportChange);
                window.visualViewport?.removeEventListener('scroll', onViewportChange);
                cancelAnimationFrame(unitPanelHeightRafId);
                unitPanelHeightRafId = null;
                unitPanelHeightEventsBound = false;
            });
        }

        function buildKpiDetailPanel(title, body, action) {
            const header = title ? Domus.UI.buildSectionHeader(title, action) : '';
            return header + '<div class="domus-panel-body">' + body + '</div>';
        }

        function buildKpiDetailShell(content) {
            return '<div class="domus-kpi-detail-shell">' +
                '<div class="domus-kpi-detail-content">' + content + '</div>' +
                '</div>';
        }

        function getUnitSection(target) {
            if (target === 'revenue' || target === 'cost' || target === 'finances') return 'finances';
            if (target === 'tenancies' || target === 'tenancy') return 'tenancy';
            if (target === 'documents') return 'documents';
            if (target === 'activity') return 'activity';
            return 'overview';
        }

        function buildUnitSectionNav(unitId, tenancyLabel) {
            const sections = [
                {name: 'overview', target: '', label: t('domus', 'Overview')},
                {name: 'finances', target: 'revenue', label: t('domus', 'Finances')},
                {name: 'tenancy', target: 'tenancies', label: tenancyLabel},
                {name: 'documents', target: 'documents', label: t('domus', 'Documents')},
                {name: 'activity', target: 'activity', label: t('domus', 'Activity')}
            ];
            return '<nav class="domus-unit-sections" aria-label="' + Domus.Utils.escapeHtml(t('domus', 'Unit sections')) + '">' +
                sections.map(section => {
                    const route = Domus.Router.url('unitDetail', section.target ? [unitId, section.target] : [unitId]);
                    return '<a class="domus-unit-section-link" href="' + Domus.Utils.escapeHtml(route) + '" data-unit-section="' + section.name + '" data-unit-target="' + section.target + '">' +
                        Domus.Utils.escapeHtml(section.label) + '</a>';
                }).join('') +
                '</nav>';
        }

        function bindKpiDetailArea(detailMap, onRender, options = {}) {
            const detailArea = document.getElementById('domus-unit-kpi-detail');
            if (!detailArea) {
                return;
            }
            const detailView = detailArea.closest('.domus-unit-workspace');
            const routeId = options.routeId ? String(options.routeId) : '';

            const clearTransitionState = () => {
                detailArea.classList.remove('domus-kpi-detail-opening', 'domus-kpi-detail-opening-active');
                detailArea.style.removeProperty('--domus-kpi-detail-from-x');
                detailArea.style.removeProperty('--domus-kpi-detail-from-y');
                detailArea.style.removeProperty('--domus-kpi-detail-from-scale-x');
                detailArea.style.removeProperty('--domus-kpi-detail-from-scale-y');
            };

            const setDetailMode = (active) => {
                detailView?.classList.toggle('domus-unit-detail-table-mode', active);
            };

            const updateSectionLinks = target => {
                const activeSection = getUnitSection(target);
                detailView?.querySelectorAll('.domus-unit-section-link').forEach(link => {
                    if (link.dataset.unitSection === activeSection) {
                        link.setAttribute('aria-current', 'page');
                    } else {
                        link.removeAttribute('aria-current');
                    }
                });
            };

            const closeTarget = (updateRoute = true) => {
                clearTransitionState();
                detailArea.setAttribute('hidden', '');
                detailArea.dataset.kpiTarget = '';
                detailArea.innerHTML = '';
                setDetailMode(false);
                updateSectionLinks('');
                if (updateRoute && routeId && Domus.state.currentView === 'unitDetail') {
                    Domus.Router.setCurrentArgs([routeId], {pushHistory: true});
                }
                Domus.state.unitDetailTarget = '';
                if (typeof onRender === 'function') {
                    onRender('overview');
                }
            };

            const getTransitionSource = (triggerEl) => {
                const tile = triggerEl?.closest('.domus-kpi-tile');
                if (!tile) {
                    return null;
                }
                const rect = tile.getBoundingClientRect();
                if (!rect.width || !rect.height) {
                    return null;
                }
                return {
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height
                };
            };

            const animateOpenFromTile = (sourceRect) => {
                if (!sourceRect || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    clearTransitionState();
                    return;
                }
                const detailRect = detailArea.getBoundingClientRect();
                if (!detailRect.width || !detailRect.height) {
                    clearTransitionState();
                    return;
                }
                clearTransitionState();
                detailArea.style.setProperty('--domus-kpi-detail-from-x', `${sourceRect.left - detailRect.left}px`);
                detailArea.style.setProperty('--domus-kpi-detail-from-y', `${sourceRect.top - detailRect.top}px`);
                detailArea.style.setProperty('--domus-kpi-detail-from-scale-x', `${sourceRect.width / detailRect.width}`);
                detailArea.style.setProperty('--domus-kpi-detail-from-scale-y', `${sourceRect.height / detailRect.height}`);
                detailArea.classList.add('domus-kpi-detail-opening');
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        if (detailArea.isConnected) detailArea.classList.add('domus-kpi-detail-opening-active');
                    });
                });
                detailArea.addEventListener('transitionend', clearTransitionState, {once: true});
            };

            const openTarget = (target, forceOpen = false, triggerEl = null, updateRoute = true) => {
                const content = target ? detailMap[target] : null;
                if (!content) {
                    if (forceOpen) {
                        closeTarget(updateRoute);
                    }
                    return;
                }
                const currentTarget = detailArea.dataset.kpiTarget || '';
                const isVisible = !detailArea.hasAttribute('hidden');
                if (!forceOpen && isVisible && currentTarget === target) {
                    return;
                }
                const sourceRect = getTransitionSource(triggerEl);
                setDetailMode(true);
                detailArea.innerHTML = buildKpiDetailShell(content);
                if (!options.preservePagination) resetStatisticsPaginationForContainer(detailArea);
                detailArea.removeAttribute('hidden');
                detailArea.dataset.kpiTarget = target;
                updateSectionLinks(target);
                if (updateRoute && routeId && Domus.state.currentView === 'unitDetail') {
                    const routeArgs = target ? [routeId, target] : [routeId];
                    Domus.Router.setCurrentArgs(routeArgs, {pushHistory: true});
                }
                Domus.state.unitDetailTarget = target || '';
                detailArea.querySelectorAll('.domus-section-jump-link[data-kpi-target]').forEach(link => {
                    link.addEventListener('click', (event) => {
                        event.preventDefault();
                        const nextTarget = link.getAttribute('data-kpi-target');
                        if (nextTarget) {
                            openTarget(nextTarget, true);
                        }
                    });
                });
                Domus.UI.bindRowNavigation();
                Domus.Partners.bindContactActions();
                if (typeof onRender === 'function') {
                    onRender(target);
                }
                if (updateRoute && routeId && getUnitSection(target) === 'finances') {
                    const year = selectedYears.get(yearContextKey(routeId));
                    const row = year ? detailArea.querySelector('tr[data-stat-year="' + CSS.escape(year) + '"]') : null;
                    if (row) {
                        const restoreContext = Domus.UI.captureContentContext();
                        row.domusRestoreContext = restoreContext;
                        row.querySelector('[data-stat-year-open]')?.click();
                        restoreContext();
                    }
                }
                animateOpenFromTile(sourceRect);
            };

            document.querySelectorAll('.domus-kpi-more[data-kpi-target], .domus-kpi-headline-link[data-kpi-target]').forEach(btn => {
                btn.addEventListener('click', (event) => {
                    if (btn.tagName.toLowerCase() === 'a') {
                        event.preventDefault();
                    }
                    const target = btn.getAttribute('data-kpi-target');
                    openTarget(target, false, btn);
                });
            });

            detailView?.querySelectorAll('.domus-unit-section-link').forEach(link => {
                link.addEventListener('click', event => {
                    event.preventDefault();
                    const target = link.dataset.unitTarget || '';
                    if (target) {
                        openTarget(target);
                    } else {
                        closeTarget();
                    }
                });
            });

            if (options.initialTarget) {
                openTarget(options.initialTarget, true, null, false);
            } else {
                updateSectionLinks('');
            }
        }

        function renderList() {
            const view = Domus.Router.beginView();
            Domus.state.selectedUnitId = null;
            Domus.state.unitDetailTarget = '';
            updateNavSearch();
            Domus.UI.showLoading(t('domus', 'Loading {entity}…', {entity: t('domus', 'Units')}));
            Promise.all([
                Domus.Api.getUnits(),
                Domus.Api.getUnitsStatisticsOverview().catch(() => ({ rows: [] }))
            ])
                .then(([units, unitOverview]) => {
                    if (!view.isCurrent()) return;
                    listState.units = mergeUnitsWithOverview(units || [], unitOverview || {});
                    renderListContent();
                })
                .catch(err => { if (view.isCurrent()) Domus.UI.showError(err.message); });
        }

        function renderListContent() {
            const canImport = !Domus.Role.isTenantView();
            const importButton = canImport
                ? Domus.UI.createIconButton('domus-icon-add', t('domus', 'Import'), {
                    permission: 'managePortfolio', id: 'domus-unit-import',
                    className: 'domus-scope-add-button secondary'
                }).outerHTML
                : '';
            const header = '<div class="domus-toolbar">' +
                Domus.UI.buildScopeAddButton('domus-icon-unit', t('domus', 'Add {entity}', {entity: t('domus', 'Unit')}), {
                    permission: 'managePortfolio', id: 'domus-unit-create',
                    className: 'primary'
                }) +
                importButton +
                '</div>';
            const filteredUnits = filterUnits(listState.units, listState.query);
            const cards = filteredUnits.map(buildUnitCard);
            const hasSearch = Domus.Utils.normalizeSearchValue(listState.query) !== '';
            const emptyState = Domus.UI.buildEmptyStateAction(
                t('domus', 'There is no {entity} yet. Create the first one', {
                    entity: t('domus', 'Units')
                }),
                {
                    iconClass: 'domus-icon-unit',
                    permission: 'managePortfolio', actionId: 'domus-units-empty-create'
                }
            );
            const content = cards.length
                ? Domus.UI.buildOverviewList(cards)
                : hasSearch
                    ? Domus.UI.buildOverviewList([], {
                        emptyMessage: t('domus', 'No matching {entity} found.', {entity: t('domus', 'Units')})
                    })
                    : emptyState;

            Domus.UI.renderContent(header + content);
            bindList();
        }

        function bindList() {
            const createBtn = document.getElementById('domus-unit-create');
            if (createBtn) createBtn.addEventListener('click', () => openCreateModal());
            document.getElementById('domus-units-empty-create')?.addEventListener('click', () => openCreateModal());
            const importBtn = document.getElementById('domus-unit-import');
            if (importBtn) importBtn.addEventListener('click', () => openImportModal());
            Domus.UI.bindRowNavigation();
        }

        function renderListInline(units) {
            const rows = (units || []).map(u => ({
                cells: [
                    '<div class="domus-table-entity">' +
                    Domus.UI.buildEntityImage('unit', u, {
                        variant: 'table',
                        alt: u.label || t('domus', 'Unit')
                    }) +
                    '<div class="domus-table-entity-label">' + Domus.Utils.escapeHtml(u.label || '') + '</div>' +
                    '</div>',
                    Domus.Utils.escapeHtml(u.unitNumber || ''),
                    Domus.Utils.escapeHtml(u.unitType || '')
                ],
                dataset: u.id ? {navigate: 'unitDetail', args: u.id} : null
            }));
            return Domus.UI.buildTable([t('domus', 'Label'), t('domus', 'Number'), t('domus', 'Type')], rows, {wrapPanel: false});
        }

        function renderStatisticsTable(statistics, options = {}) {
            if (!statistics) {
                return Domus.UI.buildEmptyStateAction();
            }

            const wrapPanel = options.wrapPanel !== false;
            const columns = statistics.columns || [];
            const rowsData = statistics.rows || [];
            const yearColumn = columns.find(col => (col.key || '').toLowerCase() === 'year' || (col.label || '').toLowerCase() === 'year');

            if (!rowsData.length && options.emptyMessage) {
                return Domus.UI.buildEmptyStateAction(options.emptyMessage, {
                    iconClass: options.emptyIconClass,
                    actionId: options.emptyActionId
                });
            }

            function shouldAlignRight(format, hasNumericValues) {
                if (!format && !hasNumericValues) return false;
                if (format === 'year') return false;
                return ['currency', 'percentage', 'ratio', 'number'].includes(format || (hasNumericValues ? 'currency' : ''));
            }

            function escapeHelpData(value) {
                return Domus.Utils.escapeHtml(String(value || ''));
            }

            function translateStatLabel(value) {
                const label = String(value || '');
                return label ? t('domus', label) : '';
            }

            function buildStatisticsHeader(column) {
                const help = column?.help;
                const translatedLabel = translateStatLabel(column.label || column.key || '');
                if (!help || typeof help !== 'object') {
                    return {
                        label: translatedLabel,
                        alignRight: column.alignRight
                    };
                }
                const helpLabel = t('domus', 'Explain {label}', {
                    label: translatedLabel
                });
                return {
                    label: translatedLabel,
                    alignRight: column.alignRight,
                    className: 'domus-stat-help-header',
                    dataset: {
                        helpTitle: escapeHelpData(translateStatLabel(help.title || column.label || column.key || '')),
                        helpSummary: escapeHelpData(help.summary || ''),
                        helpCalculation: escapeHelpData(help.calculation || ''),
                        helpIncludes: escapeHelpData(help.includes || ''),
                        helpExcludes: escapeHelpData(help.excludes || ''),
                        helpLabel: escapeHelpData(helpLabel),
                        helpHint: escapeHelpData(t('domus', 'Show help'))
                    },
                    title: t('domus', 'Show help')
                };
            }
            
            function normalizeHelpHeaderTitle(header) {
                if (!header || !header.dataset || !header.dataset.helpHint) {
                    return '';
                }
                const label = header.label || '';
                return label
                    ? t('domus', '{label} - {hint}', {
                        label,
                        hint: header.dataset.helpHint
                    })
                    : header.dataset.helpHint;
            }

            const columnMeta = columns.map(col => {
                const isYearColumn = (col.key || '').toLowerCase() === 'year';
                const columnFormat = col.format || (isYearColumn ? 'year' : null);
                const hasNumericValues = rowsData.some(row => {
                    const value = row[col.key];
                    return value !== undefined && value !== null && !Number.isNaN(Number(value));
                });
                return Object.assign({}, col, {
                    format: columnFormat,
                    alignRight: isYearColumn ? false : shouldAlignRight(columnFormat, hasNumericValues)
                });
            });
            const headers = columnMeta.map(col => {
                const header = buildStatisticsHeader(col);
                if (header && header.className === 'domus-stat-help-header') {
                    header.title = normalizeHelpHeaderTitle(header);
                }
                return header;
            });

            const sortedRows = [...rowsData];
            if (yearColumn && options.sortByYear !== false) {
                sortedRows.sort((a, b) => (parseInt(b[yearColumn.key], 10) || 0) - (parseInt(a[yearColumn.key], 10) || 0));
            }
            const paginationEnabled = options.pagination === true && !!options.paginationKey;
            const paginationKey = paginationEnabled ? String(options.paginationKey) : '';
            const pageSize = Math.max(1, parseInt(options.pageSize, 10) || statisticsTablePageSize);
            const requestedPage = parseInt(options.page, 10);
            const currentPage = Number.isNaN(requestedPage)
                ? (statisticsPaginationState[paginationKey]?.currentPage || 1)
                : requestedPage;
            const pageInfo = paginationEnabled
                ? Domus.UI.paginateArray(sortedRows, currentPage, pageSize)
                : null;
            const visibleRows = pageInfo ? pageInfo.items : sortedRows;

            if (paginationEnabled) {
                const stateOptions = {
                    ...options,
                    pagination: true,
                    paginationKey,
                    pageSize
                };
                delete stateOptions.page;
                statisticsPaginationState[paginationKey] = {
                    statistics,
                    options: stateOptions,
                    currentPage: pageInfo.page
                };
            }

            const rows = visibleRows.map(row => {
                const rowDataset = typeof options.buildRowDataset === 'function'
                    ? options.buildRowDataset(row) || null
                    : null;
                const cells = columnMeta.map((col, index) => {
                    const value = row[col.key];
                    if (col.key === 'label') {
                        return {
                            content: '<div class="domus-table-entity">' +
                                Domus.UI.buildEntityImage('unit', row, {
                                    variant: 'table',
                                    alt: value || t('domus', 'Unit')
                                }) +
                                '<div class="domus-table-entity-label">' + Domus.Utils.escapeHtml(value || '') + '</div>' +
                                '</div>',
                            alignRight: false
                        };
                    }
                    if (col.format === 'occupancy') {
                        return {
                            content: buildOccupancyBadge(value),
                            alignRight: false,
                            isHtml: true
                        };
                    }
                    const formatted = formatStatValue(value, col.format, col.unit);
                    if (formatted && formatted.alignRight && headers[index]) {
                        headers[index].alignRight = true;
                    }
                    const isYearColumn = (col.key || '').toLowerCase() === 'year' || (col.label || '').toLowerCase() === 'year';
                    const yearContent = isYearColumn && rowDataset?.['stat-year']
                        ? '<button type="button" class="domus-table-action-button domus-stat-year-open" data-stat-year-open aria-controls="domus-unit-bookings-panel" aria-expanded="false" aria-label="' +
                            Domus.Utils.escapeHtml(t('domus', 'Bookings') + ' (' + formatted.content + ')') + '">' +
                            Domus.Utils.escapeHtml(formatted.content) + '</button>'
                        : Domus.Utils.escapeHtml(formatted.content);
                    if (isYearColumn && row.isProvisional) {
                        const badgeLabel = Domus.Utils.escapeHtml(t('domus', 'Provisional'));
                        return {
                            content: '<span class="domus-statistics-year-value">' + yearContent + '</span>' +
                                '<button type="button" class="domus-badge domus-badge-warning domus-badge-provisional" data-year-status-open="1" aria-label="' +
                                Domus.Utils.escapeHtml(t('domus', 'Provisional') + ': ' + t('domus', 'Close or open year') + ' ' + formatted.content) + '">' +
                                badgeLabel +
                                '</button>',
                            alignRight: false,
                            className: 'domus-statistics-year-cell'
                        };
                    }
                    return {
                        content: isYearColumn ? yearContent : (formatted.isHtml ? formatted.content : Domus.Utils.escapeHtml(formatted.content)),
                        alignRight: isYearColumn ? false : formatted.alignRight
                    };
                });

                if (rowDataset) {
                    return {cells, dataset: rowDataset};
                }

                return cells;
            });

            const totalsHtml = buildStatisticsTotals(columnMeta, rowsData, options.totals || []);
            const tableHtml = Domus.UI.buildTable(headers, rows, {wrapPanel: false});
            if (paginationEnabled) {
                const paginationHtml = Domus.UI.buildPagination(pageInfo, {pageSize});
                const wrapperId = getStatisticsPaginationWrapperId(paginationKey);
                const content = '<div class="domus-unit-statistics-table" id="' + Domus.Utils.escapeHtml(wrapperId) + '"' +
                    ' data-domus-stat-pagination="' + Domus.Utils.escapeHtml(paginationKey) + '">' +
                    tableHtml +
                    paginationHtml +
                    totalsHtml +
                    '</div>';
                if (!wrapPanel) {
                    return content;
                }
                return '<div class="domus-panel domus-panel-table">' + content + '</div>';
            }
            if (!wrapPanel) {
                return tableHtml + totalsHtml;
            }
            return '<div class="domus-panel domus-panel-table">' + tableHtml + totalsHtml + '</div>';
        }

        function buildStatisticsHelpContent(data) {
            const sections = [
                data?.summary ? '<section class="domus-help-panel-section"><h3>' + Domus.Utils.escapeHtml(t('domus', 'Meaning')) + '</h3><p>' + Domus.Utils.escapeHtml(data.summary) + '</p></section>' : '',
                data?.calculation ? '<section class="domus-help-panel-section"><h3>' + Domus.Utils.escapeHtml(t('domus', 'Calculation')) + '</h3><p>' + Domus.Utils.escapeHtml(data.calculation) + '</p></section>' : '',
                data?.includes ? '<section class="domus-help-panel-section"><h3>' + Domus.Utils.escapeHtml(t('domus', 'Includes')) + '</h3><p>' + Domus.Utils.escapeHtml(data.includes) + '</p></section>' : '',
                data?.excludes ? '<section class="domus-help-panel-section"><h3>' + Domus.Utils.escapeHtml(t('domus', 'Excludes')) + '</h3><p>' + Domus.Utils.escapeHtml(data.excludes) + '</p></section>' : ''
            ].filter(Boolean).join('');

            return '<div class="domus-help-panel">' +
                '<div class="domus-help-panel-eyebrow">' + Domus.Utils.escapeHtml(t('domus', 'Context help')) + '</div>' +
                '<div class="domus-help-panel-body">' + sections + '</div>' +
                '</div>';
        }

        function bindStatisticsHelpInteractions(root = document) {
            const container = root || document;
            if (container.dataset && container.dataset.domusStatHelpBound === 'true') {
                return;
            }
            if (container.dataset) {
                container.dataset.domusStatHelpBound = 'true';
            }
            container.addEventListener('click', event => {
                const header = event.target instanceof Element
                    ? event.target.closest('th.domus-stat-help-header[data-help-title]')
                    : null;
                if (!header) {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
                Domus.UI.openModal({
                    title: header.dataset.helpTitle || '',
                    content: buildStatisticsHelpContent({
                        title: header.dataset.helpTitle || '',
                        summary: header.dataset.helpSummary || '',
                        calculation: header.dataset.helpCalculation || '',
                        includes: header.dataset.helpIncludes || '',
                        excludes: header.dataset.helpExcludes || ''
                    }),
                    size: 'lg'
                });
            });
        }

        function buildStatisticsTotals(columnMeta, rowsData, totalsConfig) {
            if (!totalsConfig.length) {
                return '';
            }

            const items = totalsConfig.map(config => {
                const column = columnMeta.find(col => col.key === config.key);
                if (!column) {
                    return null;
                }
                let sum = 0;
                let hasValues = false;
                rowsData.forEach(row => {
                    const value = Number(row[column.key]);
                    if (!Number.isNaN(value)) {
                        sum += value;
                        hasValues = true;
                    }
                });
                if (!hasValues) {
                    return null;
                }
                const formatted = formatStatValue(sum, column.format, column.unit);
                const translatedLabel = translateStatLabel(column.label || column.key);
                const label = config.label || t('domus', 'Total {label}', {label: translatedLabel});
                return '<div class="domus-table-summary-item">' +
                    '<span class="domus-table-summary-label">' + Domus.Utils.escapeHtml(label) + '</span>' +
                    '<span class="domus-table-summary-value">' + Domus.Utils.escapeHtml(formatted.content) + '</span>' +
                    '</div>';
            }).filter(Boolean);

            if (!items.length) {
                return '';
            }

            return '<div class="domus-table-summary">' + items.join('') + '</div>';
        }

        function formatStatValue(value, format, unit) {
            if (value === undefined || value === null) {
                return {content: '', alignRight: false};
            }

            const numeric = Number(value);
            const isNumeric = !Number.isNaN(numeric);

            const resolvedFormat = format || (isNumeric ? 'currency' : null);
            const resolvedUnit = unit || (resolvedFormat === 'currency' ? '€' : null);

            const withUnit = (content) => {
                if (content === undefined || content === null || content === '') {
                    return content;
                }
                return resolvedUnit ? `${content} ${resolvedUnit}` : content;
            };

            if ((resolvedFormat === 'percentage' || resolvedFormat === 'ratio') && isNumeric) {
                return {content: withUnit(Domus.Utils.formatPercentage(numeric)), alignRight: true};
            }

            if (resolvedFormat === 'currency' && isNumeric) {
                const formatted = Domus.Utils.formatNumber(numeric, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                });
                return {content: withUnit(formatted), alignRight: true};
            }

            if (resolvedFormat === 'year' && isNumeric) {
                return {content: withUnit(Domus.Utils.formatYear(numeric)), alignRight: false};
            }

            if (isNumeric) {
                return {content: withUnit(Domus.Utils.formatNumber(numeric)), alignRight: true};
            }

            return {content: withUnit(String(value)), alignRight: false};
        }

        function openFinancialHistoryModal({unitId}, onComplete) {
            if (!unitId || !Domus.Access.can('deleteRecords')) return;
            const escape = Domus.Utils.escapeHtml;
            let years = [];
            let year = null;
            let preview = null;
            let busy = true;
            let closed = false;
            let errorMessage = '';
            const container = document.createElement('div');
            const modal = Domus.UI.openModal({
                title: t('domus', 'Remove financial history'), content: container, size: 'large',
                onClose: () => { closed = true; }
            });
            const payload = () => ({year, unitId});
            const date = value => escape(value ? Domus.Utils.formatDate(value) : '—');
            function render() {
                const yearOptions = years.map(value => '<option value="' + value + '"' + (value === year ? ' selected' : '') + '>' + escape(Domus.Utils.formatYear(value)) + '</option>').join('');
                let content = '<p>' + escape(t('domus', 'Remove bookings and tenancy history before the first retained year. Documents and contacts are kept.')) + '</p><br>' +
                    Domus.UI.buildFormTable([
                        Domus.UI.buildFormRow({label: t('domus', 'First retained year'), content: '<select id="domus-history-year" required' + (busy || !years.length ? ' disabled' : '') + '>' + yearOptions + '</select>'})
                    ]);
                if (errorMessage) content += '<p role="alert">' + escape(errorMessage) + '</p>';
                if (busy) content += '<p role="status">' + escape(t('domus', 'Loading…')) + '</p>';
                if (preview) {
                    content += '<div id="domus-history-preview"><h3 id="domus-history-preview-heading" tabindex="-1">' + escape(t('domus', 'Preview')) + '</h3><p>' +
                        escape(t('domus', 'Remove history before {year}.', {year: preview.year})) + '</p>';
                    const summary = [
                        [t('domus', 'Bookings to delete'), preview.bookings.length],
                        [t('domus', 'Tenancies to delete'), preview.deleteTenancies.length],
                        [t('domus', 'Tenancies to adjust'), preview.adjustTenancies.length],
                        [t('domus', 'Year closures to remove'), preview.removedClosures],
                        [t('domus', 'Activities to remove'), preview.removedActivities],
                        [t('domus', 'Obsolete reminders to close'), preview.closedTasks],
                        [t('domus', 'Document assignments to preserve'), preview.preservedDocuments]
                    ];
                    content += Domus.UI.buildTable([t('domus', 'Change'), t('domus', 'Count')], summary.map(row => row.map(value => escape(String(value)))), {wrapPanel: false});
                    if (preview.bookings.length) content += '<h4>' + escape(t('domus', 'Bookings to delete')) + '</h4>' + Domus.UI.buildTable(
                        [t('domus', 'ID'), t('domus', 'Year'), t('domus', 'Date'), t('domus', 'Description'), t('domus', 'Amount')],
                        preview.bookings.map(row => [escape(String(row.id)), escape(String(row.year)), date(row.date), escape(row.description), escape(Domus.Utils.formatCurrency(row.amount))]), {wrapPanel: false});
                    const tenancies = [...preview.deleteTenancies.map(row => ({...row, action: t('domus', 'Delete')})),
                        ...preview.adjustTenancies.map(row => ({...row, action: t('domus', 'Adjust start date')}))];
                    if (tenancies.length) content += '<h4>' + escape(t('domus', 'Tenancy changes')) + '</h4>' + Domus.UI.buildTable(
                        [t('domus', 'ID'), t('domus', 'Start date'), t('domus', 'End date'), t('domus', 'Change')],
                        tenancies.map(row => [escape(String(row.id)), date(row.startDate), date(row.endDate), escape(row.action) + (row.newStartDate ? ': ' + date(row.newStartDate) : '')]), {wrapPanel: false});
                    if (preview.adjustTenancies.length) content += '<p>' + escape(t('domus', 'Existing conditions are kept and a dated note records each original and adjusted start date. Date changes can affect rent-review reminders.')) + '</p>';
                    content += '<p>' + escape(t('domus', 'All files are kept. Documents assigned to removed bookings or tenancies remain available on their unit or property. General documents are unchanged.')) + '</p>';
                    preview.blockers.forEach(message => { content += '<p role="alert">' + escape(message) + '</p>'; });
                    if (!preview.hasChanges) content += '<p>' + escape(t('domus', 'There is no financial history before this year.')) + '</p>';
                    if (preview.hasChanges && !preview.blockers.length) content += '<p>' + escape(t('domus', 'This permanently removes financial history, including closed years. It cannot be undone in Domus.')) + '</p><br>' +
                        '<div class="domus-checkbox-row"><input class="checkbox" id="domus-history-confirm" type="checkbox"' + (busy ? ' disabled' : '') + '><label for="domus-history-confirm">' + escape(t('domus', 'I have reviewed the preview and want to remove this financial history.')) + '</label></div>';
                    content += '</div>';
                }
                content += '<div class="domus-form-actions"><button type="button" id="domus-history-preview-button"' + (busy ? ' disabled' : '') + '>' + escape(years.length || busy ? t('domus', 'Preview') : t('domus', 'Retry')) + '</button>' +
                    (preview?.hasChanges && !preview.blockers.length ? '<button type="button" class="primary" id="domus-history-remove" disabled>' + escape(t('domus', 'Remove financial history')) + '</button>' : '') + '</div>';
                container.innerHTML = '<div class="domus-form">' + content + '</div>';
                modal.refreshFooter();
                const invalidate = () => {
                    year = Number(container.querySelector('#domus-history-year').value);
                    preview = null;
                    container.querySelector('#domus-history-preview')?.remove();
                    modal.modalEl.querySelector('#domus-history-remove')?.remove();
                    errorMessage = '';
                };
                container.querySelector('#domus-history-year').addEventListener('change', invalidate);
                modal.modalEl.querySelector('#domus-history-preview-button')?.addEventListener('click', loadPreview);
                container.querySelector('#domus-history-confirm')?.addEventListener('change', event => {
                    modal.modalEl.querySelector('#domus-history-remove').disabled = !event.target.checked || busy;
                });
                modal.modalEl.querySelector('#domus-history-remove')?.addEventListener('click', removeHistory);
            }
            async function loadYears() {
                busy = true;
                errorMessage = '';
                render();
                try {
                    const statistics = await Domus.Api.getUnitStatistics(unitId);
                    years = Domus.Utils.collectStatisticsYears(statistics);
                    year = years[years.length - 1];
                } catch (error) { errorMessage = error.message; }
                finally { busy = false; if (!closed) render(); }
            }
            async function loadPreview() {
                if (busy) return;
                if (!years.length) { await loadYears(); return; }
                const input = container.querySelector('#domus-history-year');
                if (!input.reportValidity()) return;
                year = Number(input.value);
                busy = true;
                preview = null;
                errorMessage = '';
                render();
                try { preview = await Domus.Api.previewFinancialHistory(payload()); }
                catch (error) { errorMessage = error.message; }
                finally { busy = false; if (!closed) { render(); modal.modalEl.querySelector('#domus-history-preview-heading')?.focus(); } }
            }
            async function removeHistory() {
                if (busy || !preview || !container.querySelector('#domus-history-confirm')?.checked) return;
                const data = {...payload(), token: preview.token};
                busy = true;
                errorMessage = '';
                render();
                try {
                    await Domus.Api.removeFinancialHistory(data);
                    modal.close();
                    Domus.UI.showNotification(t('domus', 'Financial history removed. Documents were preserved.'), 'success');
                    onComplete?.();
                } catch (error) {
                    // A failed/stale preview must be requested and reviewed again.
                    preview = null;
                    errorMessage = error.message;
                } finally { busy = false; if (!closed) render(); }
            }
            loadYears();
        }

        function openYearStatusModal(unitId, statistics, onComplete, modalOptions = {}) {
            const years = Domus.Utils.collectStatisticsYears(statistics);
            const provisionalMap = Domus.Utils.collectProvisionalMap(statistics);
            const defaultYear = Number(modalOptions.defaultYear);
            let selectedYear = years.includes(defaultYear) ? defaultYear : years[0];
            let currentStep = 0;
            let checkState = 'idle';
            let checks = [];
            let checkError = '';
            let requestId = 0;
            let saving = false;
            const escape = Domus.Utils.escapeHtml;
            const container = document.createElement('div');
            container.className = 'domus-year-status-form';
            const modal = Domus.UI.openModal({
                title: t('domus', 'Close or open year'),
                content: container,
                size: 'large',
                onClose: () => { requestId++; }
            });
            const isOpen = () => provisionalMap[selectedYear] !== false;
            const failedCount = () => checks.filter(account => account.total <= 0).length;

            function button(id, label, primary = false, disabled = false) {
                if (id === 'submit' && !Domus.Access.can('closeYears')) disabled = true;
                return '<button type="button" id="domus-year-status-' + id + '"' +
                    (primary ? ' class="primary"' : '') + (disabled ? ' disabled' : '') + '>' + escape(label) + '</button>';
            }

            function renderStep(moveFocus = true) {
                const focusedId = modal.modalEl.contains(document.activeElement) ? document.activeElement.id : null;
                modal.modalEl.querySelector('.domus-modal-header h3').textContent = isOpen()
                    ? t('domus', 'Close year {year}', {year: selectedYear})
                    : t('domus', 'Reopen year {year}', {year: selectedYear});
                const steps = isOpen()
                    ? [{label: t('domus', 'Select year')}, {label: t('domus', 'Check completion')}, {label: t('domus', 'Confirm')}]
                    : [{label: t('domus', 'Select year')}, {label: t('domus', 'Confirm')}];
                let content = '';
                if (currentStep === 0) {
                    const options = years.map(year => '<option value="' + escape(String(year)) + '"' +
                        (year === selectedYear ? ' selected' : '') + '>' + escape(String(year)) + '</option>').join('');
                    content = Domus.UI.buildFormTable([Domus.UI.buildFormRow({
                        label: t('domus', 'Year'),
                        content: '<select id="domus-year-status-year" name="year">' + options + '</select>'
                    })]) + '<p class="muted domus-year-status-hint" id="domus-year-status-hint">' + escape(isOpen()
                        ? t('domus', 'This year is still open. Figures are provisional.')
                        : t('domus', 'This year is closed.')) + '</p>';
                } else if (isOpen() && currentStep === 1) {
                    content = '<p>' + escape(t('domus', 'Check the accounts for incomplete bookings')) + '</p>';
                    if (checkState === 'loading') {
                        content += '<p role="status">' + escape(t('domus', 'Loading bookings…')) + '</p>';
                    } else if (checkState === 'error') {
                        content += '<p role="alert">' + escape(checkError) + '</p>' + button('retry', t('domus', 'Retry'));
                    } else if (checkState === 'ready') {
                        const rows = checks.map(account => {
                            const passed = account.total > 0;
                            const status = passed ? t('domus', 'Available') : t('domus', 'Missing');
                            return [
                                escape(account.label),
                                {content: escape(Domus.Utils.formatCurrency(account.total)), className: 'domus-year-check-value'},
                                {content: '<span role="img" aria-label="' + escape(status) + '" title="' + escape(status) +
                                    '" class="domus-year-check-status ' + (passed ? 'domus-year-check-pass' : 'domus-year-check-fail') + '">' +
                                    '<span aria-hidden="true">' + (passed ? '✓' : '✗') + '</span></span>', className: 'domus-year-check-result'}
                            ];
                        });
                        content += checks.length
                            ? Domus.UI.buildTable([t('domus', 'Account'), {label: t('domus', 'Booking totals'), className: 'domus-year-check-value'}, {label: t('domus', 'Status'), className: 'domus-year-check-result'}], rows, {wrapPanel: false})
                            : '<p>' + escape(t('domus', 'No accounts starting with 2 are configured.')) + '</p>';
                        if (checks.length) content += '<p role="status">' + escape(failedCount()
                            ? t('domus', '{count} accounts need attention. You can still close the year.', {count: failedCount()})
                            : t('domus', 'All mandatory accounts have positive booking totals.')) + '</p>';
                    }
                } else {
                    content = '<p>' + escape(isOpen()
                        ? t('domus', 'Close year {year}? Bookings for this year will be locked.', {year: selectedYear})
                        : t('domus', 'Reopen year {year}? Bookings for this year can be edited again.', {year: selectedYear})) + '</p>';
                    if (isOpen() && failedCount()) {
                        content += '<p class="domus-year-check-fail">' + escape(t('domus', '{count} accounts need attention. You can still close the year.', {count: failedCount()})) + '</p>';
                    }
                }
                const isConfirm = currentStep === steps.length - 1;
                const showCheckBookings = isOpen() && currentStep === 1 && checkState === 'ready' && failedCount() > 0;
                content += '<div class="domus-form-actions">' +
                    (currentStep > 0 ? button('back', t('domus', 'Back'), false, saving) : '') +
                    (showCheckBookings ? button('check-bookings', t('domus', 'Check bookings'), true, saving) : '') +
                    (isConfirm
                        ? button('submit', isOpen() ? t('domus', 'Close year') : t('domus', 'Reopen year'), !showCheckBookings, saving)
                        : button('next', t('domus', 'Next'), !showCheckBookings, !selectedYear || (currentStep === 1 && checkState !== 'ready'))) + '</div>';
                container.innerHTML = Domus.UI.buildGuidedWorkflowLayout(steps, currentStep, '<div class="domus-form">' + content + '</div>');
                modal.refreshFooter();
                modal.modalEl.querySelector('#domus-year-status-year')?.addEventListener('change', event => {
                    selectedYear = Number(event.target.value);
                    checkState = 'idle';
                    checks = [];
                    requestId++;
                    renderStep();
                });
                modal.modalEl.querySelector('#domus-year-status-check-bookings')?.addEventListener('click', () => {
                    modal.close();
                    selectStatisticsYear(unitId, String(selectedYear), {
                        showLinkAction: Domus.Role.hasCapability('manageDocuments'),
                        provisionalMap,
                        focusBookings: true
                    });
                });
                modal.modalEl.querySelector('#domus-year-status-back')?.addEventListener('click', () => {
                    requestId++;
                    currentStep--;
                    renderStep();
                    if (currentStep === 1) loadChecks();
                });
                modal.modalEl.querySelector('#domus-year-status-next')?.addEventListener('click', () => {
                    currentStep++;
                    renderStep();
                    if (isOpen() && currentStep === 1) loadChecks();
                });
                modal.modalEl.querySelector('#domus-year-status-retry')?.addEventListener('click', loadChecks);
                modal.modalEl.querySelector('#domus-year-status-submit')?.addEventListener('click', save);
                if (moveFocus) {
                    (modal.modalEl.querySelector('select') || modal.modalEl.querySelector('#domus-year-status-back'))?.focus();
                } else if (focusedId) {
                    modal.modalEl.querySelector('#' + focusedId)?.focus();
                }
            }

            function loadChecks() {
                const currentRequest = ++requestId;
                checkState = 'loading';
                renderStep(false);
                Promise.all([Domus.Api.getAccounts(), Domus.Api.getBookings({unitId, year: selectedYear})])
                    .then(([accounts, bookings]) => {
                        if (currentRequest !== requestId || !container.isConnected) return;
                        const totals = new Map();
                        (bookings || []).forEach(booking => {
                            const number = String(booking.account);
                            totals.set(number, (totals.get(number) || 0) + Math.round(Number(booking.amount) * 100));
                        });
                        checks = Domus.Accounts.flattenHierarchy(accounts).filter(account => account.level === 0 && String(account.number).startsWith('2'))
                            .map(account => ({number: String(account.number), label: account.label || '', total: (totals.get(String(account.number)) || 0) / 100}));
                        checkState = 'ready';
                        renderStep(false);
                    })
                    .catch(error => {
                        if (currentRequest !== requestId || !container.isConnected) return;
                        checkState = 'error';
                        checkError = error.message || t('domus', 'An error occurred');
                        renderStep(false);
                    });
            }

            function save() {
                if (saving) return;
                saving = true;
                renderStep(false);
                const closing = isOpen();
                const action = closing ? Domus.Api.closeBookingYear : Domus.Api.reopenBookingYear;
                action(selectedYear, {unitId})
                    .then(() => {
                        Domus.UI.showNotification(closing ? t('domus', 'Year closed.') : t('domus', 'Year reopened.'), 'success');
                        modal.close();
                        onComplete?.();
                    })
                    .catch(error => {
                        Domus.UI.showError(error.message);
                        saving = false;
                        if (container.isConnected) renderStep();
                    });
            }

            renderStep(false);
        }

        function bindYearStatusAction(unitId, statistics) {
            document.getElementById('domus-unit-year-status')?.addEventListener('click', () => {
                openYearStatusModal(unitId, statistics, () => refreshDetail(unitId));
            });
        }

        function bindProvisionalYearStatusBadges(unitId, statistics) {
            document.querySelectorAll('[data-year-status-open="1"]').forEach(badge => {
                if (badge.dataset.domusYearStatusBound) {
                    return;
                }
                badge.dataset.domusYearStatusBound = 'true';
                badge.addEventListener('click', (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const yearAttr = badge.closest('tr')?.getAttribute('data-stat-year');
                    const year = Number(yearAttr);
                    const modalOptions = Number.isFinite(year) ? {defaultYear: year} : {};
                    openYearStatusModal(unitId, statistics, () => refreshDetail(unitId), modalOptions);
                });
            });
        }

        function getUnitWorkflowSteps(partnerTypeLabel) {
            return [
                {label: t('domus', 'Create unit')},
                {label: t('domus', 'Create {partnerType}', {partnerType: partnerTypeLabel})},
                {label: t('domus', 'Create {entity}', { entity: Domus.Role.getTenancyLabels().singular })}
            ];
        }

        function openUnitCreateForm(defaults = {}, onCreated, modalOptions = {}) {
            if (!Domus.Access.require('managePortfolio')) return;
            Domus.Api.getProperties()
                .then(properties => {
                    const propertyOptions = [{
                        value: '',
                        label: t('domus', 'Select property')
                    }].concat((properties || []).map(p => ({
                        value: p.id,
                        label: p.name || `${t('domus', 'Property')} #${p.id}`
                    })));
                    const availableProperties = propertyOptions.slice(1);
                    const requireProperty = Domus.Permission.shouldRequireProperty();
                    const firstPropertyId = availableProperties[0]?.value;

                    if (requireProperty && !availableProperties.length) {
                        Domus.UI.showNotification(t('domus', 'Create a property first before adding units.'), 'error');
                        return;
                    }

                    const effectiveDefaults = Object.assign({propertyId: requireProperty ? firstPropertyId : ''}, defaults);
                    const showPropertySelect = !Domus.Permission.shouldHidePropertyField(effectiveDefaults)
                        && (requireProperty || availableProperties.length > 1);
                    const defaultPropertyId = effectiveDefaults.propertyId;

                    const content = buildUnitForm(propertyOptions, effectiveDefaults, {
                        showPropertySelect,
                        requireProperty,
                        defaultPropertyId
                    });
                    const wrappedContent = typeof modalOptions.wrapContent === 'function' ? modalOptions.wrapContent(content) : content;
                    const modal = Domus.UI.openModal({
                        title: modalOptions.title || t('domus', 'Add {entity}', {entity: t('domus', 'Unit')}),
                        content: wrappedContent,
                        size: modalOptions.size
                    });
                    bindUnitForm(modal, data => Domus.Api.createUnit(data)
                            .then(created => {
                                Domus.UI.showNotification(t('domus', '{entity} created.', {entity: t('domus', 'Unit')}), 'success');
                                modal.close();
                                if (typeof onCreated === 'function') {
                                    onCreated(created);
                                } else {
                                    renderList();
                                }
                            })
                            .catch(err => Domus.UI.showNotification(err.message, 'error')),
                        {requireProperty});
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function openGuidedPartnerStep(unit, steps, partnerType, partnerTypeLabel, onFinished) {
            const partnerTypeConfig = {
                defaultType: partnerType,
                hideField: true,
                disabled: true
            };
            Domus.Partners.openCreateModal(
                {partnerType},
                createdPartner => {
                    openGuidedTenancyStep(unit, createdPartner, steps, onFinished);
                },
                {
                    title: t('domus', 'Create {partnerType}', {partnerType: partnerTypeLabel}),
                    successMessage: t('domus', '{entity} created.', {entity: partnerTypeLabel}),
                    partnerTypeConfig,
                    wrapContent: content => Domus.UI.buildGuidedWorkflowLayout(steps, 1, content),
                    size: 'large'
                }
            );
        }

        function openGuidedTenancyStep(unit, partner, steps, onFinished) {
            const prefill = {
                unitId: unit?.id,
                partnerIds: partner?.id ? [partner.id] : []
            };
            Domus.Tenancies.openCreateModal(
                prefill,
                created => {
                    if (Domus.Permission.isBuildingManagement()) {
                        openGuidedUnitDistributionStep(unit, steps, onFinished);
                        return;
                    }
                    finalizeGuidedUnitWorkflow(unit, onFinished, created);
                },
                Domus.Api.createTenancy,
                t('domus', 'Create {entity}', { entity: Domus.Role.getTenancyLabels().singular }),
                null,
                {
                    useGuidedWorkflow: false,
                    wrapContent: content => Domus.UI.buildGuidedWorkflowLayout(steps, 2, content),
                    size: 'large'
                }
            );
        }

        function openGuidedUnitDistributionStep(unit, steps, onFinished) {
            Domus.Distributions.openCreateUnitValueModal(
                unit,
                null,
                {},
                {
                    allowMultiple: true,
                    onContinue: () => finalizeGuidedUnitWorkflow(unit, onFinished),
                    wrapContent: content => Domus.UI.buildGuidedWorkflowLayout(steps, 3, content),
                    size: 'large'
                }
            );
        }

        function finalizeGuidedUnitWorkflow(unit, onFinished, createdTenancy) {
            if (typeof onFinished === 'function') {
                onFinished(createdTenancy);
                return;
            }
            if (unit?.id) {
                Domus.Router.navigate('unitDetail', [unit.id]);
                return;
            }
            renderList();
        }

        function openGuidedCreateWorkflow(defaults = {}, onFinished) {
            if (!Domus.Access.require('managePortfolio')) return;
            const partnerType = Domus.Permission.getTenancyPartnerFilter();
            const partnerTypeLabel = Domus.Partners.getPartnerTypeLabel(partnerType);
            const steps = getUnitWorkflowSteps(partnerTypeLabel);
            openUnitCreateForm(
                defaults,
                createdUnit => {
                    openGuidedPartnerStep(createdUnit, steps, partnerType, partnerTypeLabel, onFinished);
                },
                {
                    title: t('domus', 'Create unit'),
                    wrapContent: content => Domus.UI.buildGuidedWorkflowLayout(steps, 0, content),
                    size: 'large'
                }
            );
        }

        function openCreateModal(defaults = {}, onCreated, options = {}) {
            if (!Domus.Access.require('managePortfolio')) return;
            if (options.useGuidedWorkflow === false) {
                openUnitCreateForm(defaults, onCreated, options);
                return;
            }
            openGuidedCreateWorkflow(defaults, onCreated);
        }

        function getStatisticsRowYear(row, statistics) {
            if (!statistics || !statistics.columns) {
                return null;
            }
            const yearColumn = statistics.columns.find(col => {
                const key = (col.key || '').toLowerCase();
                const label = (col.label || '').toLowerCase();
                return key === 'year' || label === 'year';
            });
            if (!yearColumn) {
                return null;
            }
            const value = row[yearColumn.key];
            return value === undefined || value === null || value === '' ? null : value;
        }

        function renderPreviousYearCopyAction(body, unitId, year, hasBookings) {
            const label = t('domus', 'Copy bookings from {year}', {year: Number(year) - 1});
            const id = 'domus-copy-previous-year-bookings';
            const openCopy = () => Domus.Bookings.openPreviousYearCopy(unitId, Number(year), () => refreshDetail(unitId));
            if (hasBookings) {
                const menu = document.getElementById('domus-unit-action-menu');
                const menuPanel = menu?.querySelector('.domus-action-menu-panel');
                if (!menuPanel) return;
                menuPanel.insertAdjacentHTML('beforeend', Domus.UI.buildIconLabelButton('domus-icon-booking', label, {
                    id, className: 'domus-action-menu-item'
                }));
                Domus.UI.bindActionMenus();
                document.getElementById(id).addEventListener('click', () => {
                    menu.querySelector('.domus-action-menu-toggle')?.focus();
                    openCopy();
                });
                return;
            }

            const emptyState = body.querySelector('.domus-empty-state');
            if (!emptyState) return;
            emptyState.innerHTML = Domus.UI.buildIconLabelButton('domus-icon-booking', label, {
                id, className: 'domus-empty-state-action'
            });
            emptyState.querySelector('button').addEventListener('click', openCopy);
        }

        function renderUnitBookingsByYear(unitId, year, options = {}) {
            const panel = document.getElementById('domus-unit-bookings-panel');
            const body = document.getElementById('domus-unit-bookings-body');
            if (!panel || !body) {
                return;
            }
            const wasHidden = panel.hasAttribute('hidden');
            panel.removeAttribute('hidden');
            document.getElementById('domus-copy-previous-year-bookings')?.remove();
            body.innerHTML = '<div class="muted">' + Domus.Utils.escapeHtml(t('domus', 'Loading bookings…')) + '</div>';
            const loading = body.firstElementChild;
            const isCurrent = () => loading.isConnected && String(Domus.state.selectedUnitId) === String(unitId)
                && selectedYears.get(yearContextKey(unitId)) === String(year);
            Domus.Api.getBookings({unitId, year})
                .then(bookings => {
                    if (!isCurrent()) return;
                    body.innerHTML = Domus.Bookings.renderInline(bookings || [], {
                        inlineKey: 'unit-' + unitId + '-year-' + year,
                        refreshView: 'unitDetail',
                        refreshId: unitId
                    });
                    if (Number(year) > 1 && options.provisionalMap?.[year] !== false && Domus.Access.can('editBookings')) {
                        renderPreviousYearCopyAction(body, unitId, year, Boolean(bookings?.length));
                    }
                    Domus.UI.bindRowNavigation();
                    Domus.Bookings.bindInlineTables();
                    if (options.focusBookings) {
                        const target = body.querySelector('table') || body;
                        target.setAttribute('tabindex', '-1');
                        target.focus({preventScroll: true});
                        panel.scrollIntoView({behavior: 'smooth', block: 'start'});
                    } else if (options.restoreContext) {
                        options.restoreContext();
                    } else if (wasHidden) {
                        panel.scrollIntoView({behavior: 'smooth', block: 'start'});
                    }
                })
                .catch(err => {
                    if (isCurrent()) {
                        body.innerHTML = '<div class="muted">' + Domus.Utils.escapeHtml(err.message || '') + '</div>';
                    }
                });
        }

        function renderUnitDocumentsByYear(unitId, year, options = {}) {
            Domus.Documents.renderList('unit', unitId, {
                showLinkAction: options.showLinkAction,
                year
            });
        }

        function getUnitMasterdataStatus(unit, options = {}) {
            const includeManagementExcludedFields = options.includeManagementExcludedFields !== false;
            const showPropertySelect = options.showPropertySelect === true;
            let total = 0;
            let completed = 0;

            const addField = (value) => {
                total += 1;
                if (Domus.Utils.isValueFilled(value)) {
                    completed += 1;
                }
            };

            if (showPropertySelect) {
                addField(unit?.propertyId);
            }
            addField(unit?.label);
            addField(unit?.unitNumber);
            addField(unit?.unitType);
            if (includeManagementExcludedFields) {
                addField(unit?.street);
                addField(unit?.zip);
                addField(unit?.city);
                addField(unit?.country);
                addField(unit?.landRegister);
            }
            addField(unit?.livingArea);
            addField(unit?.constructionYear);
            addField(unit?.notes);
            if (includeManagementExcludedFields) {
                addField(unit?.buyDate);
                addField(unit?.totalCosts);
                addField(unit?.taxId);
                addField(unit?.iban);
                addField(unit?.bic);
            }

            return {completed, total};
        }

        function selectStatisticsYear(unitId, year, options = {}) {
            selectedYears.set(yearContextKey(unitId), year);
            document.querySelectorAll('#domus-unit-kpi-detail table.domus-table tr[data-stat-year]').forEach(row => {
                const selected = row.getAttribute('data-stat-year') === year;
                row.classList.toggle('domus-stat-year-selected', selected);
                row.querySelector('[data-stat-year-open]')?.setAttribute('aria-expanded', String(selected));
            });
            renderUnitBookingsByYear(unitId, year, options);
            renderUnitDocumentsByYear(unitId, year, options);
        }

        function bindStatisticsBookingRows(unitId, options = {}) {
            const detailArea = document.getElementById('domus-unit-kpi-detail');
            if (!detailArea) {
                return;
            }
            const openYear = row => {
                const year = row.getAttribute('data-stat-year');
                if (!year) return;
                selectStatisticsYear(unitId, year, {...options, restoreContext: row.domusRestoreContext});
                delete row.domusRestoreContext;
            };
            detailArea.querySelectorAll('table.domus-table tr[data-stat-year]').forEach(row => {
                if (row.dataset.domusStatYearBound) {
                    return;
                }
                row.dataset.domusStatYearBound = 'true';
                row.addEventListener('click', (event) => {
                    if (event.target.closest('a') || event.target.closest('button')) {
                        return;
                    }
                    openYear(row);
                });
                row.querySelector('[data-stat-year-open]')?.addEventListener('click', () => openYear(row));
            });
        }

        const selectedYears = new Map();
        const yearContextKey = unitId => JSON.stringify([Domus.Role.getCurrentRole(), String(unitId), Domus.state.unitDetailTarget || '']);

        function getYearBookingDefaults(unit, unitId) {
            const year = selectedYears.get(yearContextKey(unitId));
            return {propertyId: unit?.propertyId, unitId, date: year ? `${year}-12-31` : undefined};
        }

        function refreshDetail(id) {
            if (Domus.state.currentView !== 'unitDetail' || String(Domus.state.selectedUnitId) !== String(id)) return;
            renderDetail(id, Domus.state.unitDetailTarget, true);
        }

        function loadUnitDetailData(id) {
            return Domus.Api.get('/units/' + id)
                .then(unit => {
                    const distributionsPromise = Domus.Role.isBuildingMgmtView()
                        ? Domus.Distributions.loadForUnit(id).catch(() => [])
                        : Promise.resolve([]);
                    return Promise.all([
                        Promise.resolve(unit),
                        Domus.Api.getUnitStatistics(id),
                        Domus.Api.getBookings({unitId: id}),
                        distributionsPromise,
                        Domus.Api.getUnitPartners(id).catch(() => []),
                        Domus.Api.getSettings().catch(() => null)
                    ]);
                });
        }

        function prepareUnitDetailData({ unit, statistics, distributions }) {
            const tenancyLabels = Domus.Role.getTenancyLabels();
            const unitDetailConfig = Domus.Role.getUnitDetailConfig();
            const canManageTenancies = Domus.Role.hasCapability('manageTenancies');
            const canManageBookings = Domus.Role.hasCapability('manageBookings') && unitDetailConfig.showBookings;
            const canManageDistributions = Domus.Distributions.canManageDistributions();
            const documentActionsEnabled = Domus.Role.hasCapability('manageDocuments');
            const isLandlord = Domus.Role.getCurrentRole() === 'landlord';
            const isBuildingManagement = Domus.Role.isBuildingMgmtView();
            const useKpiLayout = isLandlord;
            const showPartners = isLandlord;
            const showRentabilityPanels = !isBuildingManagement;
            const filteredDistributions = Domus.Distributions.filterList(distributions, {excludeSystemDefaults: true});
            const allTenancies = Domus.Tenancies.filterForView((unit.activeTenancies || []).concat(unit.futureTenancies || [], unit.historicTenancies || [], unit.ownerAssignments || []));
            const currentTenancy = unit.currentTenancy !== undefined
                ? unit.currentTenancy : (unit.activeTenancies || [])[0] ?? null;
            const currentTenantPrimaryPartner = (currentTenancy?.partners || [])
                .find(partner => partner && (partner.name || partner.email || partner.phone)) || null;
            const currentBaseRent = currentTenancy?.baseRent;
            const annualRevenueRows = statistics?.revenue?.rows || [];
            const latestClosedYear = getLatestClosedYear(annualRevenueRows);
            const latestYear = getLatestYear(annualRevenueRows);
            const rentabilityRow = latestClosedYear
                ? annualRevenueRows.find(row => Number(row.year) === latestClosedYear)
                : null;
            const netRentability = rentabilityRow?.netRentability;
            const latestRentRow = latestYear
                ? annualRevenueRows.find(row => Number(row.year) === latestYear)
                : null;
            const annualBaseRent = latestRentRow?.baseRent;
            return {
                tenancyLabels, unitDetailConfig, canManageTenancies, canManageBookings, canManageDistributions,
                documentActionsEnabled, isLandlord, isBuildingManagement, useKpiLayout, showPartners,
                showRentabilityPanels, filteredDistributions, allTenancies, currentTenancy, currentTenantPrimaryPartner,
                currentBaseRent, latestClosedYear, latestYear, netRentability, annualBaseRent
            };
        }

        function buildUnitDetailHeader({
            unit, tenancyLabels, unitDetailConfig, canManageTenancies, canManageBookings, canManageDistributions,
            documentActionsEnabled, isLandlord, isBuildingManagement, useKpiLayout, showPartners, currentTenancy,
            currentBaseRent, netRentability
        }) {
            const livingAreaLabel = unit.livingArea ? `${Domus.Utils.formatAmount(unit.livingArea)} m²` : '';
            const kicker = unit.notes || '';
            const street = !isBuildingManagement ? (unit.street || unit.propertyStreet) : '';
            const city = !isBuildingManagement ? (unit.city || unit.propertyCity) : '';
            const addressLine = [street, city].filter(Boolean).join(', ') || (!isBuildingManagement ? (unit.address || '') : '');
            const stats = (useKpiLayout || isBuildingManagement) ? '' : Domus.UI.buildStatCards([
                {
                    label: t('domus', 'Current Tenancy'),
                    value: Domus.Utils.formatCurrency(currentBaseRent) || '—',
                    hint: t('domus', 'Base rent') || '—',
                    formatValue: false
                },
                {
                    label: ' ',
                    value: Domus.Utils.formatPercentage(netRentability) || '—',
                    hint: t('domus', 'Estimated rentability'),
                    formatValue: false
                },
                {
                    label: t('domus', 'Living area'),
                    value: unit.livingArea ? `${Domus.Utils.formatAmount(unit.livingArea)} m²` : '—',
                    hint: t('domus', 'Reported size')
                },
                {
                    label: t('domus', 'Year'),
                    value: Domus.Utils.formatYear(Domus.state.currentYear),
                    hint: t('domus', 'Reporting context'),
                    formatValue: false
                }
            ]);
            const masterdataStatus = getUnitMasterdataStatus(unit, {
                showPropertySelect: false,
                includeManagementExcludedFields: !Domus.Role.isBuildingMgmtView()
            });
            const masterdataIndicator = Domus.UI.buildCompletionIndicator(t('domus', 'Unit details'), masterdataStatus.completed, masterdataStatus.total, {
                id: 'domus-unit-masterdata'
            });
            const roleMenuActions = isBuildingManagement
                ? [
                    canManageDistributions ? Domus.UI.buildIconLabelButton('domus-icon-document', t('domus', 'Allocation report'), {
                        id: 'domus-unit-distribution-report',
                        className: 'domus-action-menu-item'
                    }) : ''
                ]
                : (isLandlord
                    ? [
                        Domus.UI.buildIconLabelButton('domus-icon-document', t('domus', 'Create utility report'), {
                            id: 'domus-unit-service-charge',
                            className: 'domus-action-menu-item'
                        }),
                        showPartners ? Domus.UI.buildIconLabelButton('domus-icon-partner', t('domus', 'Unit contacts'), {
                            id: 'domus-unit-toggle-partners',
                            className: 'domus-action-menu-item'
                        }) : ''
                    ]
                    : [
                        (unitDetailConfig.showTenancyActions && canManageTenancies && tenancyLabels.action) ? Domus.UI.buildIconLabelButton('domus-icon-tenancy', tenancyLabels.action, {
                            permission: 'manageTenancies', id: 'domus-add-tenancy',
                            className: 'domus-action-menu-item'
                        }) : '',
                        canManageBookings ? Domus.UI.buildIconLabelButton('domus-icon-booking', t('domus', 'Add {entity}', {entity: t('domus', 'Booking')}), {
                            id: 'domus-add-unit-booking',
                            className: 'domus-action-menu-item'
                        }) : '',
                        canManageDistributions ? Domus.UI.buildIconLabelButton('domus-icon-document', t('domus', 'Add {entity}', {entity: t('domus', 'Distribution')}), {
                            permission: 'managePortfolio', id: 'domus-add-unit-distribution',
                            className: 'domus-action-menu-item'
                        }) : '',
                        canManageDistributions ? Domus.UI.buildIconLabelButton('domus-icon-document', t('domus', 'Allocation report'), {
                            id: 'domus-unit-distribution-report',
                            className: 'domus-action-menu-item'
                        }) : '',
                        Domus.UI.buildIconLabelButton('domus-icon-document', t('domus', 'Create utility report'), {
                            id: 'domus-unit-service-charge',
                            className: 'domus-action-menu-item'
                        }),
                        showPartners ? Domus.UI.buildIconLabelButton('domus-icon-partner', t('domus', 'Unit contacts'), {
                            id: 'domus-unit-toggle-partners',
                            className: 'domus-action-menu-item'
                        }) : ''
                    ]);
            const menuActions = []
                .concat(roleMenuActions, [
                Domus.UI.buildIconLabelButton('domus-icon-settings', t('domus', 'Document location'), {
                    id: 'domus-unit-document-location',
                    className: 'domus-action-menu-item'
                }),
                !Domus.state.managementContext?.activeTeamId && !unit.propertyId ? Domus.UI.buildIconLabelButton('domus-icon-unit', t('domus', 'Move to Team…'), {
                    permission: 'managePortfolio', id: 'domus-unit-move',
                    className: 'domus-action-menu-item'
                }) : '',
                Domus.UI.buildIconLabelButton('domus-icon-document', t('domus', 'Export data'), {
                    id: 'domus-unit-export',
                    className: 'domus-action-menu-item'
                }),
                Domus.UI.buildIconLabelButton('domus-icon-delete', t('domus', 'Delete'), {permission: 'deleteRecords',
                    id: 'domus-unit-delete',
                    className: 'domus-action-menu-item'
                }),
                Domus.UI.buildIconLabelButton('domus-icon-confirm-year', t('domus', 'Remove financial history'), {
                    permission: 'deleteRecords', id: 'domus-unit-history-remove', className: 'domus-action-menu-item'
                })
            ]).filter(Boolean);
            const actionMenu = Domus.UI.buildActionMenu(menuActions, {
                id: 'domus-unit-action-menu',
                label: t('domus', 'More actions'),
                ariaLabel: t('domus', 'More actions')
            });
            const currentTenantSummary = currentTenancy
                ? formatPartnerNames(currentTenancy.partners) || currentTenancy.partnerName
                : '';
            const currentTenancyLink = currentTenancy?.id
                ? '<a class="domus-unit-current-tenancy-link" href="' + Domus.Utils.escapeHtml(Domus.Router.url('tenancyDetail', [currentTenancy.id])) + '" data-current-tenancy-id="' + Domus.Utils.escapeHtml(String(currentTenancy.id)) + '">' +
                    Domus.Utils.escapeHtml(currentTenantSummary || t('domus', 'Current tenancy')) + '</a>'
                : Domus.Utils.escapeHtml(currentTenantSummary || t('domus', 'Vacant'));
            const unitInlineMeta = '<div class="domus-hero-meta-line domus-hero-meta-line-inline">' +
                '<span class="domus-icon domus-icon-ruler" aria-hidden="true"></span>' +
                '<span>' + Domus.Utils.escapeHtml(livingAreaLabel || '—') + '</span>' +
                '</div>';
            const unitMetaLines = [
                addressLine ? Domus.UI.buildHeroMetaLine('domus-icon-location', addressLine) : '',
                unitInlineMeta
            ].filter(Boolean).join('');
            const occupancyBadge = isBuildingManagement ? '' : buildOccupancyBadge(getUnitOccupancyStatus(unit));

            const hero = Domus.UI.buildDetailHero({
                indicator: '<div class="domus-hero-indicator domus-hero-image-card">' +
                    Domus.UI.buildEntityImage('unit', unit, {variant: 'hero', alt: unit.label || t('domus', 'Unit')}) +
                    '<button type="button" class="domus-hero-image-edit" ' + (Domus.Access.can('managePortfolio') ? '' : 'disabled ') + 'id="domus-unit-image-edit" aria-label="' + Domus.Utils.escapeHtml(t('domus', 'Edit picture')) + '">' +
                    '<span class="domus-icon domus-icon-edit" aria-hidden="true"></span></button></div>',
                kicker,
                title: unit.label,
                badges: occupancyBadge + (unit.unitType ? '<span class="domus-badge">' + Domus.Utils.escapeHtml(unit.unitType) + '</span>' : ''),
                meta: unitMetaLines,
                actions: actionMenu,
                status: masterdataIndicator
            });

            const directActions = '<div class="domus-unit-direct-actions" aria-label="' + Domus.Utils.escapeHtml(t('domus', 'Unit actions')) + '">' +
                (canManageBookings ? Domus.UI.buildQuickActionCard({
                    iconClass: 'domus-icon-booking', title: t('domus', 'Add {entity}', {entity: t('domus', 'Booking')}),
                    id: 'domus-unit-direct-booking', className: 'domus-unit-direct-action', compact: true
                }) : '') +
                (documentActionsEnabled ? Domus.UI.buildQuickActionCard({
                    iconClass: 'domus-icon-document', title: t('domus', 'Add {entity}', {entity: t('domus', 'Document')}),
                    id: 'domus-unit-direct-document', className: 'domus-unit-direct-action', compact: true
                }) : '') +
                (!Domus.Role.isTenantView() ? Domus.UI.buildQuickActionCard({
                    iconClass: 'domus-icon-action-note', title: t('domus', 'Log Activity'),
                    id: 'domus-unit-direct-activity', className: 'domus-unit-direct-action', compact: true
                }) : '') +
                '</div>';

            return { stats, currentTenancyLink, hero, directActions };
        }

        function buildUnitFinanceTables({ id, unit, statistics, canManageBookings, canManageDistributions, documentActionsEnabled }) {
            const distributionsHeader = Domus.UI.buildSectionHeader(t('domus', 'Distribution'), canManageDistributions ? {
                permission: 'managePortfolio', id: 'domus-add-unit-distribution-inline',
                title: t('domus', 'Add {entity}', {entity: t('domus', 'Distribution')}),
                iconClass: 'domus-icon-add'
            } : null);
            const bookingsHeader = canManageBookings ? Domus.UI.buildSectionHeader(t('domus', 'Bookings'), {
                id: 'domus-add-unit-booking-inline',
                title: t('domus', 'Add {entity}', {entity: t('domus', 'Booking')}),
                iconClass: 'domus-icon-add'
            }) : '';
            const yearStatusAction = {
                id: 'domus-unit-year-status',
                title: t('domus', 'Close or open year'),
                iconClass: 'domus-icon-confirm-year'
            };
            const bindStatisticInteractions = () => {
                bindStatisticsBookingRows(id, {
                    showLinkAction: documentActionsEnabled,
                    provisionalMap: Domus.Utils.collectProvisionalMap(statistics)
                });
                bindProvisionalYearStatusBadges(id, statistics);
                bindStatisticsHelpInteractions();
            };
            const statisticsHeader = Domus.UI.buildSectionHeader(t('domus', 'Revenue'), [
                yearStatusAction,
                {
                    href: '#domus-unit-cost-table-main',
                    label: t('domus', 'to costs'),
                    className: 'domus-link domus-section-action-link domus-section-jump-link',
                    align: 'left'
                }
            ]);
            const bookingEmptyState = canManageBookings ? {
                emptyMessage: t('domus', 'There is no {entity} yet. Create the first one', {
                    entity: t('domus', 'Booking')
                }),
                emptyActionId: 'domus-unit-statistics-booking-create',
                emptyIconClass: 'domus-icon-booking'
            } : {};
            const revenueTable = renderStatisticsTable(statistics ? statistics.revenue : null, {
                buildRowDataset: row => {
                    const year = getStatisticsRowYear(row, statistics ? statistics.revenue : null);
                    return year ? {'stat-year': year} : null;
                },
                wrapPanel: false,
                pagination: true,
                paginationKey: `unit-${id}-result`,
                pageSize: statisticsTablePageSize,
                onPageRender: bindStatisticInteractions,
                ...bookingEmptyState
            });
            const costTable = statistics && statistics.cost
                ? '<div id="domus-unit-cost-table-main">' + Domus.UI.buildSectionHeader(t('domus', 'Costs'), {
                    href: '#domus-unit-revenue-table-main',
                    label: t('domus', 'to revenue'),
                    className: 'domus-link domus-section-action-link domus-section-jump-link',
                    align: 'left'
                }) + renderStatisticsTable(statistics.cost, {
                buildRowDataset: row => {
                    const year = getStatisticsRowYear(row, statistics ? statistics.cost : null);
                    return year ? {'stat-year': year} : null;
                },
                wrapPanel: false,
                pagination: true,
                paginationKey: `unit-${id}-cost`,
                pageSize: statisticsTablePageSize,
                onPageRender: bindStatisticInteractions,
                ...bookingEmptyState
            }) + '</div>'
                : '';
            return {
                distributionsHeader, bookingsHeader, yearStatusAction, bindStatisticInteractions, statisticsHeader,
                bookingEmptyState, revenueTable, costTable
            };
        }

        function buildUnitOverview({
            id, unit, statistics, bookings, partners, settingsResponse, canManageBookings, documentActionsEnabled,
            useKpiLayout, showPartners, currentTenantPrimaryPartner, latestClosedYear, latestYear, netRentability,
            annualBaseRent, currentTenancyLink, bookingsHeader
        }) {
            const rentabilityTrend = getRentabilityChartSeries(statistics);
            const hasRentabilityTrend = !!(rentabilityTrend?.rentability || []).some(value => value !== null);
            const hasBaseRentTrend = !!(rentabilityTrend?.coldRent || []).some(value => value !== null);
            const rentabilityYearLabel = latestClosedYear
                ? t('domus', 'Reporting year {year}', {year: Domus.Utils.formatYear(latestClosedYear)})
                : '';
            const annualRentYearLabel = latestYear
                ? t('domus', 'Reporting year {year}', {year: Domus.Utils.formatYear(latestYear)})
                : '';
            const monthlyBaseRentLabel = Domus.Utils.formatCurrency(getUnitMonthlyBaseRent(unit)) || '—';
            const defaultDocumentsContainerId = `domus-unit-default-documents-${id}`;
            const detailDocumentsContainerId = `domus-unit-detail-documents-${id}`;
            const documentsHeaderAction = documentActionsEnabled ? {
                dataset: { unitDocumentCreate: '1' },
                title: t('domus', 'Add {entity}', { entity: t('domus', 'Document') }),
                iconClass: 'domus-icon-add'
            } : null;
            const documentsHeader = Domus.UI.buildSectionHeader(t('domus', 'Documents'), documentsHeaderAction);
            const openUnitDocumentCreateModal = () => {
                Domus.Documents.openLinkModal('unit', id, () => refreshDetail(id), 'link', {
                    propertyId: unit?.propertyId
                });
            };
            const tasksPanel = Domus.Role.isTenantView() ? '' : Domus.Tasks.buildUnitTasksPanel();
            const tasksPanelContent = Domus.Role.isTenantView() ? '' : Domus.Tasks.buildUnitTasksPanel({wrapPanel: false});
            const kpiTiles = useKpiLayout
                ? '<div class="domus-kpi-tiles domus-kpi-tiles-unit-detail domus-unit-landlord-default-block">' +
                Domus.UI.buildTypedKpiTile('percentage', {
                    headline: t('domus', 'Estimated rentability (net)'),
                    value: netRentability,
                    valueClassName: 'domus-kpi-value-priority',
                    subline: rentabilityYearLabel,
                    chartId: 'domus-kpi-rentability-chart',
                    showChart: hasRentabilityTrend,
                    tileClassName: 'domus-unit-kpi-tile',
                    linkLabel: t('domus', 'View finances'),
                    linkIconClass: 'domus-icon-arrow-right',
                    linkHref: Domus.Router.url('unitDetail', [id, 'revenue']),
                    detailTarget: 'revenue'
                }) +
                Domus.UI.buildTypedKpiTile('money', {
                    headline: t('domus', 'Annual base rent'),
                    value: annualBaseRent,
                    valueClassName: 'domus-kpi-value-priority',
                    subline: annualRentYearLabel,
                    chartId: 'domus-kpi-cold-rent-chart',
                    showChart: hasBaseRentTrend,
                    tileClassName: 'domus-unit-kpi-tile',
                    linkLabel: t('domus', 'View finances'),
                    linkIconClass: 'domus-icon-arrow-right',
                    linkHref: Domus.Router.url('unitDetail', [id, 'revenue']),
                    detailTarget: 'revenue'
                }) +
                Domus.UI.buildTypedKpiTile('contact', {
                    headline: t('domus', 'Tenancies'),
                    contactNameHtml: currentTenancyLink,
                    contactPartner: currentTenantPrimaryPartner,
                    caption: t('domus', 'Current tenancy'),
                    showChart: false,
                    tileClassName: 'domus-unit-kpi-tile domus-unit-kpi-tile-tenancy',
                    linkLabel: t('domus', 'View tenancies'),
                    linkIconClass: 'domus-icon-arrow-right',
                    linkHref: Domus.Router.url('unitDetail', [id, 'tenancies']),
                    detailTarget: 'tenancies'
                }) +
                Domus.UI.buildTypedKpiTile('documents', {
                    headline: t('domus', 'Files'),
                    folderPath: unit.documentPath || '',
                    subline: t('domus', 'All documents or pictures'),
                    showChart: false,
                    tileClassName: 'domus-unit-kpi-tile',
                    linkLabel: t('domus', 'View documents'),
                    linkIconClass: 'domus-icon-arrow-right',
                    linkHref: Domus.Router.url('unitDetail', [id, 'documents']),
                    detailTarget: 'documents'
                }) +
                '</div>'
                : '';
            const upcomingPanel = (!Domus.Role.isTenantView() && useKpiLayout)
                ? '<div class="domus-panel domus-unit-default-panel domus-unit-upcoming-panel domus-upcoming-card-shell domus-upcoming-card-shell-compact" id="domus-unit-tasks-panel">' +
                tasksPanelContent +
                '</div>'
                : '';
            const documentsPanelDefault = useKpiLayout
                ? '<div class="domus-unit-panel-column domus-unit-documents-column">' +
                documentsHeader +
                '<div class="domus-panel domus-unit-default-panel domus-unit-documents-panel domus-unit-panel-no-header">' +
                '<div class="domus-panel-body">' +
                Domus.Documents.renderLatestList('unit', id, {
                    defer: true,
                    pageSize: 8,
                    containerId: defaultDocumentsContainerId,
                    emptyActionId: 'domus-unit-documents-empty-create',
                    onEmptyAction: openUnitDocumentCreateModal
                }) +
                '</div>' +
                '</div>' +
                '</div>'
                : '';
            const partnersPanel = showPartners
                ? Domus.PartnerRelations.renderSection(partners || [], {entityType: 'unit', entityId: id, sectionTitle: t('domus', 'Unit contacts')})
                : '';
            const partnersPanelWrapper = showPartners
                ? '<div id="domus-unit-partners-panel" class="' + (useKpiLayout ? 'domus-hidden' : '') + '">' +
                partnersPanel +
                '</div>'
                : '';

            const kpiDetailArea = '<div class="domus-panel domus-kpi-detail" id="domus-unit-kpi-detail" hidden></div>';

            const configuredTaxRate = Number(settingsResponse?.settings?.taxRate);
            const taxRateLabel = settingsResponse && Number.isFinite(configuredTaxRate)
                ? Domus.Utils.formatNumber(configuredTaxRate, {minimumFractionDigits: 0, maximumFractionDigits: 2}) + ' %'
                : t('domus', 'Unavailable');
            const financeSummary = '<div class="domus-unit-finance-summary">' +
                '<div class="domus-unit-finance-year">' + Domus.Utils.escapeHtml(t('domus', 'Reporting year {year}', {year: Domus.Utils.formatYear(latestYear || Domus.state.currentYear)})) + '</div>' +
                '<div><span>' + Domus.Utils.escapeHtml(t('domus', 'Agreed monthly base rent')) + '</span><strong>' + Domus.Utils.escapeHtml(monthlyBaseRentLabel) + '</strong></div>' +
                '<div><span>' + Domus.Utils.escapeHtml(t('domus', 'Agreed annual base rent')) + '</span><strong>' + Domus.Utils.escapeHtml(Domus.Utils.formatCurrency(annualBaseRent) || '—') + '</strong></div>' +
                '<div><span>' + Domus.Utils.escapeHtml(t('domus', 'Applied tax rate')) + '</span><strong>' + Domus.Utils.escapeHtml(taxRateLabel) + '</strong></div>' +
                '<p class="domus-unit-finance-explanation">' + Domus.Utils.escapeHtml(t('domus', 'Agreed rent comes from tenancy terms, not recorded payments received. Costs come from entered bookings. Taxes, net profit and rentability are estimates using the applied tax rate.')) + '</p>' +
                '</div>';

            const bookingsPanelInline = canManageBookings
                ? '<div class="domus-panel-body" id="domus-unit-bookings-panel" hidden>' + bookingsHeader + '<div class="domus-panel-body" id="domus-unit-bookings-body">' +
                Domus.Bookings.renderInline(bookings || [], {refreshView: 'unitDetail', refreshId: id}) +
                '</div></div>'
                : '';
            return {
                defaultDocumentsContainerId, detailDocumentsContainerId, documentsHeaderAction,
                openUnitDocumentCreateModal, tasksPanel, kpiTiles, upcomingPanel, documentsPanelDefault,
                partnersPanelWrapper, kpiDetailArea, financeSummary, bookingsPanelInline
            };
        }

        function buildUnitDetailContent({
            id, tenancyLabels, useKpiLayout, stats, hero, directActions, tasksPanel, kpiTiles, upcomingPanel,
            documentsPanelDefault, partnersPanelWrapper, kpiDetailArea
        }) {
            const content = useKpiLayout
                ? '<div class="domus-detail domus-dashboard domus-unit-detail-landlord domus-unit-workspace">' +
                Domus.UI.buildBackButton('units') +
                hero +
                '<div class="domus-unit-workspace-toolbar">' +
                buildUnitSectionNav(id, tenancyLabels.plural) +
                directActions +
                '</div>' +
                kpiTiles +
                '<div class="domus-panel-row domus-unit-landlord-panels domus-unit-landlord-default-block">' +
                upcomingPanel +
                documentsPanelDefault +
                '</div>' +
                partnersPanelWrapper +
                kpiDetailArea +
                '</div>'
                : '<div class="domus-detail domus-dashboard domus-unit-workspace">' +
                Domus.UI.buildBackButton('units') +
                hero +
                '<div class="domus-unit-workspace-toolbar">' +
                buildUnitSectionNav(id, tenancyLabels.plural) +
                directActions +
                '</div>' +
                '<div class="domus-unit-default-block">' + stats + tasksPanel + partnersPanelWrapper + '</div>' +
                kpiDetailArea +
                '</div>';
            return { content };
        }

        function buildUnitSharedPanels({
            id, tenancyLabels, unitDetailConfig, canManageTenancies, allTenancies, detailDocumentsContainerId,
            documentsHeaderAction, openUnitDocumentCreateModal
        }) {
            return {
                tenancies: buildKpiDetailPanel(tenancyLabels.plural, Domus.Tenancies.renderInline(allTenancies, {
                    hideUnitColumn: true,
                    statusAsBadge: true,
                    emptyMessage: canManageTenancies ? t('domus', 'There is no {entity} yet. Create the first one', {
                        entity: tenancyLabels.plural
                    }) : undefined,
                    emptyActionId: 'domus-unit-tenancies-empty-create',
                    emptyIconClass: 'domus-icon-tenancy'
                }), (unitDetailConfig.showTenancyActions && canManageTenancies && tenancyLabels.action) ? {
                    permission: 'manageTenancies', id: 'domus-add-tenancy-inline',
                    title: tenancyLabels.action,
                    iconClass: 'domus-icon-add'
                } : null),
                documents: buildKpiDetailPanel(t('domus', 'Documents'), Domus.Documents.renderLatestList('unit', id, {
                    defer: true,
                    pageSize: 10,
                    containerId: detailDocumentsContainerId,
                    emptyActionId: 'domus-unit-documents-empty-create-detail',
                    onEmptyAction: openUnitDocumentCreateModal
                }), documentsHeaderAction),
                activity: buildKpiDetailPanel(t('domus', 'Activity'), '<div id="domus-unit-activity-body"></div>', {
                    id: 'domus-unit-action-log-create',
                    title: t('domus', 'Add {entity}', {entity: t('domus', 'Action log entry')}),
                    iconClass: 'domus-icon-add'
                })
            };
        }

        function buildUnitLandlordFinancePanels({
            id, unit, statistics, yearStatusAction, bindStatisticInteractions, revenueTable, financeSummary,
            bookingsPanelInline, bookingEmptyState
        }) {
            const costDetailTable = '<div id="domus-unit-cost-table-detail">' + renderStatisticsTable(statistics ? statistics.cost : null, {
                buildRowDataset: row => {
                    const year = getStatisticsRowYear(row, statistics ? statistics.cost : null);
                    return year ? {'stat-year': year} : null;
                },
                wrapPanel: false,
                pagination: true,
                paginationKey: `unit-${id}-cost`,
                pageSize: statisticsTablePageSize,
                onPageRender: bindStatisticInteractions,
                ...bookingEmptyState
            }) + '</div>';
            return {
                revenue: buildKpiDetailPanel(t('domus', 'Finances'), financeSummary + '<div id="domus-unit-revenue-table-detail">' + revenueTable + '</div>', [
                    yearStatusAction,
                    {
                        href: Domus.Router.url('unitDetail', [id, 'cost']),
                        label: t('domus', 'to costs'),
                        className: 'domus-link domus-section-action-link domus-section-jump-link',
                        align: 'left',
                        dataset: {'kpi-target': 'cost'}
                    }
                ]) + bookingsPanelInline,
                cost: buildKpiDetailPanel(t('domus', 'Costs'), financeSummary + costDetailTable, {
                    href: Domus.Router.url('unitDetail', [id, 'revenue']),
                    label: t('domus', 'to revenue'),
                    className: 'domus-link domus-section-action-link domus-section-jump-link',
                    align: 'left',
                    dataset: {'kpi-target': 'revenue'}
                }) + bookingsPanelInline
            };
        }

        function buildUnitStandardFinancePanels({
            id, bookings, canManageBookings, canManageDistributions, isBuildingManagement, showRentabilityPanels,
            filteredDistributions, distributionsHeader, bookingsHeader, statisticsHeader, revenueTable, costTable,
            financeSummary
        }) {
            const standardDistributionPanel = canManageDistributions
                ? '<div class="domus-panel">' + distributionsHeader + '<div class="domus-panel-body" id="domus-unit-distributions">' +
                    Domus.Distributions.renderTable(filteredDistributions, {
                        showUnitValue: true,
                        hideConfig: true,
                        excludeSystemDefaults: true,
                        wrapPanel: false,
                        variant: isBuildingManagement ? 'propertyDetail' : undefined
                    }) + '</div></div>'
                : '';
            const standardStatisticsPanel = showRentabilityPanels
                ? '<div class="domus-panel">' + statisticsHeader + '<div class="domus-panel-body">' +
                    '<div id="domus-unit-revenue-table-main">' + revenueTable + '</div>' + costTable + '</div></div>'
                : '';
            const standardBookingsPanel = canManageBookings
                ? '<div class="domus-panel" id="domus-unit-bookings-panel">' + bookingsHeader +
                    '<div class="domus-panel-body" id="domus-unit-bookings-body">' +
                    Domus.Bookings.renderInline(bookings || [], {refreshView: 'unitDetail', refreshId: id}) +
                    '</div></div>'
                : '';
            return {
                revenue: buildKpiDetailPanel(t('domus', 'Finances'), financeSummary + standardDistributionPanel + standardStatisticsPanel + standardBookingsPanel),
                cost: buildKpiDetailPanel(t('domus', 'Finances'), financeSummary + standardDistributionPanel + standardStatisticsPanel + standardBookingsPanel)
            };
        }

        function bindUnitSectionActions(target, detail) {
            document.getElementById('domus-copy-previous-year-bookings')?.remove();
            const {id, unit, statistics, useKpiLayout, canManageDistributions, filteredDistributions,
                bindStatisticInteractions, detailDocumentsContainerId, openUnitDocumentCreateModal} = detail;
            if (target === 'overview') {
                const workspace = document.querySelector('.domus-unit-workspace');
                requestAnimationFrame(() => {
                    if (workspace?.isConnected) renderKpiTileCharts(statistics);
                });
            }
            if (target === 'tenancies') {
                ['domus-add-tenancy-inline', 'domus-unit-tenancies-empty-create'].forEach(buttonId => {
                    document.getElementById(buttonId)?.addEventListener('click', () => {
                        Domus.Tenancies.openCreateModal({unitId: id}, () => refreshDetail(id));
                    });
                });
            }
            if (target === 'revenue' || target === 'cost') {
                bindYearStatusAction(id, statistics);
                bindStatisticsPagination();
                bindStatisticInteractions();
                Domus.Bookings.bindInlineTables();
                ['domus-add-unit-booking-inline', 'domus-unit-statistics-booking-create'].forEach(buttonId => {
                    document.getElementById(buttonId)?.addEventListener('click', () => {
                        Domus.Bookings.openCreateModal(getYearBookingDefaults(unit, id), () => refreshDetail(id), {
                            assignmentPreview: true,
                            accountFilter: accountNumber => String(accountNumber).startsWith('2'),
                            hidePropertyField: Domus.Role.getCurrentRole() === 'landlord'
                        });
                    });
                });
                if (!useKpiLayout && canManageDistributions) {
                    Domus.Distributions.bindTable('domus-unit-distributions', filteredDistributions, {
                        mode: 'unit',
                        onUnitEdit: distribution => Domus.Distributions.openCreateUnitValueModal(unit, () => refreshDetail(id), {distributionKeyId: distribution?.id})
                    });
                    document.getElementById('domus-add-unit-distribution-inline')?.addEventListener('click', () => {
                        Domus.Distributions.openCreateUnitValueModal(unit, () => refreshDetail(id));
                    });
                }
            }
            if (target === 'documents') {
                document.querySelectorAll('[data-unit-document-create="1"]').forEach(button => {
                    button.addEventListener('click', openUnitDocumentCreateModal);
                });
                Domus.Documents.loadLatestList('unit', id, {
                    pageSize: 10,
                    containerId: detailDocumentsContainerId,
                    emptyActionId: 'domus-unit-documents-empty-create-detail',
                    onEmptyAction: openUnitDocumentCreateModal
                });
            }
            if (target === 'activity') {
                const activityBody = document.getElementById('domus-unit-activity-body');
                const activityOptions = {entityType: 'unit', entityId: id, entityLabel: unit.label || '', onSaved: () => refreshDetail(id)};
                if (activityBody) {
                    activityBody.innerHTML = Domus.ActionLog.renderList('unit', id, {
                        ...activityOptions,
                        containerId: `domus-unit-action-log-${id}`,
                        emptyActionId: 'domus-unit-action-log-empty-create'
                    });
                }
                Domus.ActionLog.bindCreateButtons(['domus-unit-action-log-create'], activityOptions);
            }
        }

        function bindUnitDetailView(detail) {
            const {id, unit, statistics, useKpiLayout, showPartners, bindStatisticInteractions,
                normalizedInitialTarget, normalizedUnitId, refreshing, defaultDocumentsContainerId, openUnitDocumentCreateModal} = detail;

            Domus.UI.bindBackButtons();
            Domus.UI.bindRowNavigation();
            bindStatisticsPagination();
            bindStatisticInteractions();
            Domus.Bookings.bindInlineTables();
            Domus.UI.bindActionMenus();
            Domus.UI.bindCollapsibles();
            bindUnitPanelHeightEvents();
            scheduleUnitPanelHeightSync();
            Domus.Partners.bindContactActions();
            if (showPartners) {
                Domus.PartnerRelations.bindSection({
                    entityType: 'unit',
                    entityId: id,
                    onRefresh: () => refreshDetail(id)
                });
            }
            bindDetailActions(id, unit);
            if (useKpiLayout) {
                bindKpiPartnerNameFitResize();
                scheduleKpiPartnerNameFit();
                renderKpiTileCharts(statistics);
            }
            const panels = {
                ...buildUnitSharedPanels(detail),
                ...(useKpiLayout ? buildUnitLandlordFinancePanels(detail) : buildUnitStandardFinancePanels(detail))
            };
            bindKpiDetailArea(panels, target => bindUnitSectionActions(target, detail), {
                initialTarget: normalizedInitialTarget,
                routeId: normalizedUnitId,
                preservePagination: refreshing
            });
            if (!Domus.Role.isTenantView()) {
                Domus.Tasks.loadUnitTasks(id);
                if (useKpiLayout) {
                    Domus.Documents.loadLatestList('unit', id, {
                        pageSize: 8,
                        containerId: defaultDocumentsContainerId,
                        emptyActionId: 'domus-unit-documents-empty-create',
                        onEmptyAction: openUnitDocumentCreateModal
                    });
                }
            }
        }

        function renderDetail(id, initialTarget, refreshing = false) {
            const view = Domus.Router.beginView({preserveContent: refreshing});
            const restoreContext = refreshing ? Domus.UI.captureContentContext() : null;
            const selectedYear = refreshing ? document.querySelector('.domus-stat-year-selected')?.getAttribute('data-stat-year') : null;

            Domus.Navigation.clearPrimarySearch();
            if (!refreshing) resetStatisticsPaginationState();
            const normalizedUnitId = id !== undefined && id !== null ? String(id) : '';
            const requestedTarget = initialTarget ? String(initialTarget) : '';
            let normalizedInitialTarget = requestedTarget === 'finances' ? 'revenue'
                : requestedTarget === 'tenancy' ? 'tenancies' : requestedTarget;
            Domus.state.selectedUnitId = normalizedUnitId;
            Domus.state.unitDetailTarget = normalizedInitialTarget;
            if (normalizedUnitId && Domus.state.currentView === 'unitDetail') {
                const routeArgs = normalizedInitialTarget ? [normalizedUnitId, normalizedInitialTarget] : [normalizedUnitId];
                Domus.Router.setCurrentArgs(routeArgs, {replaceUrl: true});
            }
            if (!refreshing) Domus.UI.showLoading(t('domus', 'Loading {entity}…', {entity: t('domus', 'Unit')}));
            document.querySelector('.domus-unit-workspace')?.setAttribute('aria-busy', 'true');
            loadUnitDetailData(id)
                .then(([unit, statistics, bookings, distributions, partners, settingsResponse]) => {
                    if (!view.isCurrent()) return;
                    view.commit();
                    if (refreshing) normalizedInitialTarget = Domus.state.unitDetailTarget || '';

                    let detail = { id, unit, statistics, bookings, distributions, partners, settingsResponse, normalizedInitialTarget, normalizedUnitId, refreshing };
                    detail = { ...detail, ...prepareUnitDetailData(detail) };
                    detail = { ...detail, ...buildUnitDetailHeader(detail) };
                    detail = { ...detail, ...buildUnitFinanceTables(detail) };
                    detail = { ...detail, ...buildUnitOverview(detail) };
                    Domus.UI.renderContent(buildUnitDetailContent(detail).content);
                    Domus.UI.onContentDispose(destroyKpiCharts);
                    bindUnitDetailView(detail);
                    const yearToRestore = selectedYear || selectedYears.get(yearContextKey(id));
                    if (yearToRestore) {
                        const row = document.querySelector('#domus-unit-kpi-detail tr[data-stat-year="' + CSS.escape(yearToRestore) + '"]');
                        if (row) {
                            row.domusRestoreContext = restoreContext || (() => Domus.Router.restoreContentContext());
                            row.querySelector('[data-stat-year-open]')?.click();
                        }
                    }
                    if (restoreContext) restoreContext();
                    else Domus.Router.restoreContentContext();
                })
                .catch(err => {
                    if (!view.isCurrent()) return;
                    document.querySelector('.domus-unit-workspace')?.removeAttribute('aria-busy');
                    if (refreshing) Domus.UI.showNotification(err.message, 'error');
                    else Domus.UI.showError(err.message);
                });
        }

        function bindDetailActions(id, unit) {
            document.getElementById('domus-unit-history-remove')?.addEventListener('click', () => {
                openFinancialHistoryModal({unitId: Number(id)}, () => refreshDetail(id));
            });
            const detailsBtn = document.getElementById('domus-unit-masterdata');
            const deleteBtn = document.getElementById('domus-unit-delete');
            const exportBtn = document.getElementById('domus-unit-export');
            document.getElementById('domus-unit-move')?.addEventListener('click', () => openMoveModal(unit));
            const partnersToggleBtn = document.getElementById('domus-unit-toggle-partners');
            const partnersPanel = document.getElementById('domus-unit-partners-panel');
            const refreshCurrentSection = () => refreshDetail(id);

            document.querySelectorAll('[data-current-tenancy-id]').forEach(link => {
                link.addEventListener('click', event => {
                    event.preventDefault();
                    Domus.Router.navigate('tenancyDetail', [link.dataset.currentTenancyId]);
                });
            });
            document.getElementById('domus-unit-direct-booking')?.addEventListener('click', () => {
                Domus.Bookings.openCreateModal({propertyId: unit?.propertyId, unitId: id}, refreshCurrentSection, {
                    assignmentPreview: true,
                    accountFilter: nr => String(nr).startsWith('2'),
                    hidePropertyField: Domus.Role.getCurrentRole() === 'landlord'
                });
            });
            document.getElementById('domus-unit-direct-document')?.addEventListener('click', () => {
                Domus.Documents.openLinkModal('unit', id, refreshCurrentSection, 'link', {
                    propertyId: unit?.propertyId
                });
            });
            document.getElementById('domus-unit-direct-activity')?.addEventListener('click', () => {
                Domus.ActionLog.openCreateModal({
                    entityType: 'unit',
                    entityId: id,
                    entityLabel: unit?.label || '',
                    onSaved: refreshCurrentSection
                });
            });

            detailsBtn?.addEventListener('click', (event) => {
                event.preventDefault();
                openUnitModal(id, 'view');
            });
            document.getElementById('domus-unit-image-edit')?.addEventListener('click', () => {
                openUnitImageModal(unit);
            });
            document.getElementById('domus-unit-document-location')?.addEventListener('click', () => {
                openDocumentLocationModal(unit);
            });
            deleteBtn?.addEventListener('click', () => {
                Domus.Api.getUnitDeletionSummary(id)
                    .then(summary => openUnitDeleteModal(unit, summary, () => {
                        Domus.Api.deleteUnit(id)
                            .then(() => {
                                Domus.UI.showNotification(t('domus', '{entity} deleted.', {entity: t('domus', 'Unit')}), 'success');
                                Domus.Router.back('units');
                            })
                            .catch(err => Domus.UI.showNotification(err.message, 'error'));
                    }))
                    .catch(err => Domus.UI.showNotification(err.message, 'error'));
            });
            exportBtn?.addEventListener('click', () => openExportModal(id));
            partnersToggleBtn?.addEventListener('click', () => {
                if (!partnersPanel) {
                    return;
                }
                partnersPanel.classList.toggle('domus-hidden');
                if (!partnersPanel.classList.contains('domus-hidden')) {
                    partnersPanel.scrollIntoView({behavior: 'smooth', block: 'start'});
                }
            });

            document.getElementById('domus-add-tenancy')?.addEventListener('click', () => {
                Domus.Tenancies.openCreateModal({unitId: id}, () => refreshDetail(id));
            });
            document.getElementById('domus-add-tenancy-inline')?.addEventListener('click', () => {
                Domus.Tenancies.openCreateModal({unitId: id}, () => refreshDetail(id));
            });
            document.getElementById('domus-add-unit-booking')?.addEventListener('click', () => {
                Domus.Bookings.openCreateModal({propertyId: unit?.propertyId, unitId: id}, () => refreshDetail(id), {
                    assignmentPreview: true,
                    accountFilter: (nr) => String(nr).startsWith('2'),
                    hidePropertyField: Domus.Role.getCurrentRole() === 'landlord'
                });
            });
            document.getElementById('domus-add-unit-booking-inline')?.addEventListener('click', () => {
                Domus.Bookings.openCreateModal(getYearBookingDefaults(unit, id), () => refreshDetail(id), {
                    assignmentPreview: true,
                    accountFilter: (nr) => String(nr).startsWith('2'),
                    hidePropertyField: Domus.Role.getCurrentRole() === 'landlord'
                });
            });
            document.getElementById('domus-unit-statistics-booking-create')?.addEventListener('click', () => {
                Domus.Bookings.openCreateModal(getYearBookingDefaults(unit, id), () => refreshDetail(id), {
                    assignmentPreview: true,
                    accountFilter: (nr) => String(nr).startsWith('2'),
                    hidePropertyField: Domus.Role.getCurrentRole() === 'landlord'
                });
            });
            document.getElementById('domus-add-unit-buying-price')?.addEventListener('click', () => {
                Domus.Bookings.openCreateModal({propertyId: unit?.propertyId, unitId: id}, () => refreshDetail(id), {
                    accountFilter: (nr) => String(nr).startsWith('3'),
                    title: t('domus', 'Add {entity}', {entity: t('domus', 'Buying price')}),
                    hidePropertyField: Domus.Role.getCurrentRole() === 'landlord'
                });
            });
            document.querySelectorAll('[data-unit-document-create="1"]').forEach(button => {
                button.addEventListener('click', () => {
                    Domus.Documents.openLinkModal('unit', id, () => refreshDetail(id), 'link', {
                        propertyId: unit?.propertyId
                    });
                });
            });
            document.getElementById('domus-unit-service-charge')?.addEventListener('click', () => {
                Domus.UnitSettlements.openModal(id, () => refreshDetail(id));
            });
            Domus.ActionLog.bindCreateButtons(['domus-unit-action-log-create'], {
                entityType: 'unit',
                entityId: id,
                entityLabel: unit?.label || '',
                onSaved: () => refreshDetail(id)
            });
            document.getElementById('domus-add-unit-distribution')?.addEventListener('click', () => {
                Domus.Distributions.openCreateUnitValueModal(unit, () => refreshDetail(id));
            });
            document.getElementById('domus-add-unit-distribution-inline')?.addEventListener('click', () => {
                Domus.Distributions.openCreateUnitValueModal(unit, () => refreshDetail(id));
            });
            document.getElementById('domus-unit-distribution-report')?.addEventListener('click', () => {
                Domus.AllocationReports.openModal({
                    propertyId: unit?.propertyId,
                    unitId: id,
                    year: Domus.state.currentYear
                });
            });
        }

        function openDocumentLocationModal(unit) {
            if (!Domus.Access.require('managePortfolio')) return;
            Domus.UI.openDocumentLocationModal({
                currentPath: unit.documentPath || '',
                formIdPrefix: 'domus-unit-document-location',
                save: value => Domus.Api.updateUnit(unit.id, { documentPath: value }),
                onSaved: () => refreshDetail(unit.id)
            });
        }

        function openUnitModal(id, mode = 'edit') {
            if (!Domus.Access.can('managePortfolio')) mode = 'view';
            Promise.all([
                Domus.Api.get('/units/' + id),
                Domus.Api.getProperties()
            ])
                .then(([unit, properties]) => {
                    const propertyOptions = [{
                        value: '',
                        label: t('domus', 'Select property')
                    }].concat((properties || []).map(p => ({
                        value: p.id,
                        label: p.name || `${t('domus', 'Property')} #${p.id}`
                    })));
                    const availableProperties = propertyOptions.slice(1);
                    const hidePropertyField = Domus.Permission.shouldHidePropertyField(unit || {});
                    const showPropertySelect = !hidePropertyField
                        && (Domus.Role.isBuildingMgmtView() || availableProperties.length > 1);
                    const requireProperty = Domus.Permission.shouldRequireProperty();
                    const defaultPropertyId = unit.propertyId || (showPropertySelect ? availableProperties[0]?.value : null);

                    let modal;
                    const headerActions = [];
                    if (mode === 'view' && !Domus.Role.isTenantView()) {
                        if (Domus.Access.can('managePortfolio')) headerActions.push(Domus.UI.buildModalAction(t('domus', 'Edit'), () => {
                            modal?.close();
                            openUnitModal(id, 'edit');
                        }));
                    }

                    modal = Domus.UI.openModal({
                        title: mode === 'view' ? t('domus', 'Unit details') : t('domus', 'Edit unit'),
                        content: buildUnitForm(propertyOptions, unit, {
                            showPropertySelect,
                            requireProperty,
                            defaultPropertyId,
                            mode
                        }),
                        headerActions
                    });
                    bindUnitForm(modal, data => Domus.Api.updateUnit(id, data)
                            .then(() => {
                                Domus.UI.showNotification(t('domus', '{entity} updated.', {entity: t('domus', 'Unit')}), 'success');
                                modal.close();
                                if (Domus.state.currentView === 'units') renderList();
                                else refreshDetail(id);
                            })
                            .catch(err => Domus.UI.showNotification(err.message, 'error')),
                        {requireProperty, mode, hidePropertyField});
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        async function openMoveModal(unit) {
            if (!Domus.Access.require('managePortfolio')) return;
            const content = document.createElement('div');
            const explanation = document.createElement('p');
            explanation.textContent = t('domus', 'Move this unit and its related data to a Team. The complete folder tree and linked files will be copied. Original files are retained. Team members will gain access.');
            content.appendChild(explanation);
            const label = document.createElement('label');
            label.htmlFor = 'domus-move-team';
            label.textContent = t('domus', 'Destination Team');
            const select = document.createElement('select');
            select.id = 'domus-move-team';
            select.disabled = true;
            content.append(label, select);
            const status = document.createElement('p');
            status.setAttribute('role', 'status');
            status.setAttribute('aria-live', 'polite');
            status.textContent = t('domus', 'Loading…');
            const summary = document.createElement('ul');
            const missingOptions = document.createElement('div');
            missingOptions.hidden = true;
            const missingList = document.createElement('ul');
            const missingHeading = document.createElement('p');
            missingHeading.textContent = t('domus', 'These documents are missing or unreadable:');
            const ignoreLabel = document.createElement('label');
            const ignoreMissing = document.createElement('input');
            ignoreMissing.type = 'checkbox';
            ignoreLabel.append(ignoreMissing, document.createTextNode(t('domus', 'Continue without these document files')));
            const removeLabel = document.createElement('label');
            const removeMissing = document.createElement('input');
            removeMissing.type = 'checkbox';
            removeLabel.append(removeMissing, document.createTextNode(t('domus', 'Remove their document links when the move completes')));
            const keepHint = document.createElement('p');
            keepHint.textContent = t('domus', 'Unless removal is selected, the links are kept in the Team. No files are deleted. Cancelling keeps all links.');
            missingOptions.append(missingHeading, missingList, ignoreLabel, document.createElement('br'), removeLabel, keepHint);
            const hint = document.createElement('p');
            hint.textContent = t('domus', 'While copying, your Domus changes are paused. You can close this dialog and resume from the unit menu. Cancel keeps any copies already created.');
            const footer = document.createElement('div');
            footer.className = 'domus-modal-footer';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.textContent = t('domus', 'Cancel move');
            cancel.hidden = true;
            const action = document.createElement('button');
            action.type = 'button';
            action.className = 'primary';
            action.textContent = t('domus', 'Review move');
            action.disabled = true;
            footer.append(cancel, action);
            content.append(status, summary, missingOptions, hint, footer);
            let closed = false;
            let busy = false;
            let preview = null;
            let job = null;
            const modal = Domus.UI.openModal({title: t('domus', 'Move to Team…'), content, onClose: () => { closed = true; }});
            const base = '/units/' + unit.id + '/move';
            const render = () => {
                if (closed) return;
                const started = job?.status === 'copying';
                const complete = job?.status === 'complete';
                select.disabled = busy || started || complete || !select.options.length;
                action.disabled = busy || (!started && !complete && (!select.value || (preview?.missingDocuments?.length > 0 && !ignoreMissing.checked)));
                missingOptions.hidden = !preview?.missingDocuments?.length || started || complete;
                ignoreMissing.disabled = busy || started || complete;
                removeMissing.disabled = busy || started || complete || !ignoreMissing.checked;
                cancel.hidden = !started;
                cancel.disabled = busy;
                action.textContent = complete ? t('domus', 'Open in Team') : started ? t('domus', 'Resume move') : preview ? t('domus', 'Move unit') : t('domus', 'Review move');
                if (job?.destination && !preview) {
                    const item = document.createElement('li');
                    item.textContent = t('domus', 'Destination: {folder}', {folder: job.destination});
                    summary.replaceChildren(item);
                }
                if (started) status.textContent = t('domus', 'Copied {copied} of {total} entries; verified {verified}.', job);
                if (complete) status.textContent = t('domus', 'Unit moved. Original files retained.');
            };
            ignoreMissing.addEventListener('change', () => { if (!ignoreMissing.checked) removeMissing.checked = false; render(); });
            select.addEventListener('change', () => { preview = null; summary.replaceChildren(); status.textContent = ''; render(); });
            action.addEventListener('click', async () => {
                if (busy) return;
                busy = true;
                render();
                try {
                    if (job?.status === 'complete') {
                        await Domus.Api.post('/teams/' + encodeURIComponent(job.teamId) + '/activate');
                        window.history.replaceState(null, '', Domus.Router.url('unitDetail', [unit.id]));
                        window.location.reload();
                        return;
                    }
                    if (!job || job.status === 'cancelled') {
                        if (!preview) {
                            preview = await Domus.Api.post(base + '/preview', {teamId: select.value});
                            if (closed) return;
                            summary.replaceChildren();
                            ignoreMissing.checked = false;
                            removeMissing.checked = false;
                            missingList.replaceChildren();
                            (preview.missingDocuments || []).forEach(document => {
                                const item = window.document.createElement('li');
                                item.textContent = t('domus', 'File ID {fileId}: {references}', document);
                                missingList.appendChild(item);
                            });
                            const details = [
                                t('domus', 'Destination: {folder}', {folder: preview.destination}),
                                t('domus', '{files} files and {folders} folders ({bytes} bytes).', preview),
                                t('domus', '{tenancies} tenancies, {bookings} bookings and {contacts} contacts.', preview),
                                t('domus', 'Standalone tasks: {tasks}. Processes: {workflowRuns}. Process steps: {taskSteps}.', preview),
                                t('domus', 'Activities: {activities}.', preview)
                            ];
                            if (preview.sourceFolderMissing) details.push(t('domus', 'The configured source folder was not found. Check the document location before continuing. A new unit folder will be created and accessible linked files will be copied.'));
                            details.forEach(text => { const li = document.createElement('li'); li.textContent = text; summary.appendChild(li); });
                            status.textContent = t('domus', 'Ready to move.');
                            return;
                        }
                        job = await Domus.Api.post(base + '/start', {teamId: select.value, token: preview.token, ignoreMissingDocuments: ignoreMissing.checked, removeMissingLinks: ignoreMissing.checked && removeMissing.checked});
                    }
                    while (!closed && job.status === 'copying') {
                        render();
                        job = await Domus.Api.post(base + '/advance');
                    }
                } catch (error) {
                    // A start/advance response may be lost after the server saved its progress.
                    try { const saved = await Domus.Api.get(base); if (saved.status !== 'new') job = saved; } catch (_) { /* Keep retry controls available. */ }
                    render();
                    status.textContent = error.message;
                    preview = null;
                } finally {
                    busy = false;
                    // Keep an actionable error visible instead of replacing it with progress.
                    const message = status.textContent;
                    render();
                    if (job?.status !== 'complete' && message) status.textContent = message;
                }
            });
            cancel.addEventListener('click', async () => {
                if (busy) return;
                busy = true;
                render();
                try {
                    job = await Domus.Api.post(base + '/cancel');
                    preview = null;
                    status.textContent = t('domus', 'Move cancelled. Original files and any destination copies are retained.');
                    summary.replaceChildren();
                } catch (error) { status.textContent = error.message; }
                finally { busy = false; render(); }
            });
            try {
                const [teams, saved] = await Promise.all([Domus.Api.get('/teams'), Domus.Api.get(base)]);
                if (closed) return;
                (teams?.teams || []).filter(team => team.role === 'admin').forEach(team => select.add(new Option(team.displayName, team.teamId)));
                job = saved.status === 'new' ? null : saved;
                if (job && job.status !== 'cancelled') select.value = job.teamId;
                status.textContent = select.options.length ? '' : t('domus', 'No Teams are available.');
                render();
            } catch (error) { if (!closed) status.textContent = error.message; }
        }

        function openExportModal(unitId) {
            Domus.Api.exportUnitDataset(unitId)
                .then(payload => {
                    const json = JSON.stringify(payload, null, 2);
                    const exportDate = payload?.exportedAt
                        ? new Date(payload.exportedAt * 1000)
                        : new Date();
                    const dateLabel = Number.isNaN(exportDate.getTime())
                        ? new Date().toISOString().slice(0, 10)
                        : exportDate.toISOString().slice(0, 10);
                    const unitLabel = (payload?.unit?.label || '').toString().toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-+|-+$)/g, '');
                    const filename = 'domus-unit-' + (unitLabel || String(unitId)) + '-' + dateLabel + '.json';

                    const blob = new Blob([json], {type: 'application/json;charset=utf-8;'});
                    const downloadUrl = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = downloadUrl;
                    link.download = filename;
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(downloadUrl);
                    Domus.UI.showNotification(t('domus', 'Documents are not included.'), 'info');
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function openUnitDeleteModal(unit, summary, onConfirm) {
            const expectedTitle = unit?.label || '';
            const content = document.createElement('div');
            const warning = document.createElement('p');
            warning.className = 'domus-modal-message';
            warning.textContent = `${t('domus', 'Deleting this unit will remove the linked data listed below.')} ${t('domus', 'This action cannot be undone.')}`;
            content.appendChild(warning);

            const summaryTitle = document.createElement('h4');
            summaryTitle.textContent = t('domus', 'Linked objects');
            content.appendChild(summaryTitle);

            const summaryList = document.createElement('ul');
            summaryList.className = 'domus-delete-summary';
            const summaryItems = [
                {label: t('domus', 'Tasks'), value: summary?.tasks},
                {label: t('domus', 'Task steps'), value: summary?.taskSteps},
                {label: t('domus', 'Workflow runs'), value: summary?.workflowRuns},
                {label: t('domus', 'Tenancies'), value: summary?.tenancies},
                {label: t('domus', 'Bookings'), value: summary?.bookings},
                {label: t('domus', 'Distribution values'), value: summary?.distributions},
                {label: t('domus', 'Partner relations'), value: summary?.partnerRelations},
                {label: t('domus', 'Action log entries'), value: summary?.actionLogs},
                {label: t('domus', 'Document links'), value: summary?.documentLinks},
                {label: t('domus', 'Year status'), value: summary?.yearStatus}
            ];
            summaryItems.forEach(item => {
                const listItem = document.createElement('li');
                const label = document.createElement('span');
                label.className = 'domus-delete-summary-label';
                label.textContent = item.label;
                const value = document.createElement('span');
                value.className = 'domus-delete-summary-value';
                value.textContent = String(item.value || 0);
                listItem.appendChild(label);
                listItem.appendChild(value);
                summaryList.appendChild(listItem);
            });
            content.appendChild(summaryList);

            const exportHint = document.createElement('p');
            exportHint.className = 'domus-modal-message domus-delete-export';
            const exportActionLabel = t('domus', 'Export');
            const exportHintText = t('domus', '{action} a backup before deleting this unit.', {action: exportActionLabel});
            const exportTextParts = exportHintText.split(exportActionLabel);
            const exportLink = document.createElement('button');
            exportLink.type = 'button';
            exportLink.id = 'domus-unit-delete-export';
            exportLink.className = 'domus-link domus-link-underline';
            exportLink.textContent = exportActionLabel;
            exportLink.addEventListener('click', () => openExportModal(unit?.id));
            if (exportTextParts.length === 2) {
                exportHint.appendChild(document.createTextNode(exportTextParts[0]));
                exportHint.appendChild(exportLink);
                exportHint.appendChild(document.createTextNode(exportTextParts[1]));
            } else {
                exportHint.textContent = exportHintText;
                exportHint.appendChild(document.createTextNode(' '));
                exportHint.appendChild(exportLink);
            }
            content.appendChild(exportHint);

            const form = document.createElement('form');
            form.className = 'domus-form';
            form.addEventListener('submit', event => event.preventDefault());

            const inputId = 'domus-unit-delete-confirm-title';
            const row = document.createElement('div');
            row.className = 'domus-form-row domus-form-row-full';
            const labelWrap = document.createElement('div');
            labelWrap.className = 'domus-form-label';
            labelWrap.classList.add('domus-delete-confirm-field');
            const label = document.createElement('label');
            label.setAttribute('for', inputId);
            label.textContent = t('domus', 'Type the unit title to confirm.');
            const help = document.createElement('div');
            help.className = 'domus-form-help';
            help.textContent = t('domus', 'Expected title: {title}', {title: expectedTitle});
            labelWrap.appendChild(label);
            labelWrap.appendChild(help);
            const valueWrap = document.createElement('div');
            valueWrap.className = 'domus-form-value';
            valueWrap.classList.add('domus-delete-confirm-field');
            const input = document.createElement('input');
            input.type = 'text';
            input.id = inputId;
            input.required = true;
            input.autocomplete = 'off';
            valueWrap.appendChild(input);
            row.appendChild(labelWrap);
            row.appendChild(valueWrap);
            form.appendChild(row);
            content.appendChild(form);

            const footer = document.createElement('div');
            footer.className = 'domus-modal-footer';
            const cancelButton = document.createElement('button');
            cancelButton.type = 'button';
            cancelButton.textContent = t('domus', 'Cancel');
            const confirmButton = document.createElement('button');
            confirmButton.type = 'button';
            confirmButton.textContent = t('domus', 'Delete');
            confirmButton.className = 'primary';
            confirmButton.disabled = true;
            footer.appendChild(cancelButton);
            footer.appendChild(confirmButton);
            content.appendChild(footer);

            let modal;
            const closeModal = () => modal?.close();

            const checkInput = () => {
                const value = input.value.trim();
                confirmButton.disabled = value !== expectedTitle.trim();
            };
            input.addEventListener('input', checkInput);
            checkInput();

            modal = Domus.UI.openModal({
                title: t('domus', 'Delete {entity}?', {entity: t('domus', 'Unit')}),
                content
            });
            cancelButton.addEventListener('click', closeModal);
            confirmButton.addEventListener('click', () => {
                closeModal();
                if (typeof onConfirm === 'function') {
                    onConfirm();
                }
            });
        }

        function openImportModal() {
            if (!Domus.Access.require('managePortfolio')) return;
            const isBuildingManagement = Domus.Permission.isBuildingManagement();
            const propertyPromise = isBuildingManagement ? Domus.Api.getProperties().catch(() => []) : Promise.resolve([]);
            propertyPromise.then(properties => {
                const propertyOptions = (properties || []).map(property => (
                    '<option value="' + Domus.Utils.escapeHtml(String(property.id)) + '">' +
                    Domus.Utils.escapeHtml(property.name || property.id) +
                    '</option>'
                ));
                const propertySelect = isBuildingManagement
                    ? '<div class="domus-form-row">' +
                    '<label for="domus-unit-import-property">' + Domus.Utils.escapeHtml(t('domus', 'Select property')) + '</label>' +
                    '<select id="domus-unit-import-property" required>' +
                    '<option value="">' + Domus.Utils.escapeHtml(t('domus', 'Select property')) + '</option>' +
                    propertyOptions.join('') +
                    '</select>' +
                    '</div>'
                    : '';
                const content = '<form id="domus-unit-import-form">' +
                    propertySelect +
                    '<div class="domus-form-row">' +
                    '<label for="domus-unit-import-file">' + Domus.Utils.escapeHtml(t('domus', 'Select file')) + '</label>' +
                    '<input id="domus-unit-import-file" type="file" accept=".json,application/json" required />' +
                    '</div>' +
                    '<div class="domus-form-actions">' +
                    '<button type="button" id="domus-unit-import-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                    '<button type="submit" class="primary" id="domus-unit-import-submit">' + Domus.Utils.escapeHtml(t('domus', 'Import')) + '</button>' +
                    '</div>' +
                    '</form>';
                const modalContext = Domus.UI.openModal({
                    title: t('domus', 'Import unit data'),
                    content,
                    size: 'large'
                });
                const form = modalContext.modalEl.querySelector('#domus-unit-import-form');
                const cancelBtn = modalContext.modalEl.querySelector('#domus-unit-import-cancel');
                const submitBtn = modalContext.modalEl.querySelector('#domus-unit-import-submit');
                const fileInput = modalContext.modalEl.querySelector('#domus-unit-import-file');
                const propertySelectEl = modalContext.modalEl.querySelector('#domus-unit-import-property');
                cancelBtn?.addEventListener('click', () => modalContext.close());
                form?.addEventListener('submit', async (event) => {
                    event.preventDefault();
                    if (submitBtn) submitBtn.disabled = true;

                    const selectedFile = fileInput?.files && fileInput.files.length > 0
                        ? fileInput.files[0]
                        : null;
                    if (!selectedFile) {
                        if (submitBtn) submitBtn.disabled = false;
                        Domus.UI.showNotification(t('domus', 'No file selected'), 'error');
                        return;
                    }

                    let data;
                    try {
                        const fileContent = await selectedFile.text();
                        data = JSON.parse(fileContent);
                    } catch (error) {
                        if (submitBtn) submitBtn.disabled = false;
                        Domus.UI.showNotification(t('domus', 'Import data must be valid JSON.'), 'error');
                        return;
                    }

                    const selectedPropertyId = propertySelectEl ? propertySelectEl.value : '';
                    if (isBuildingManagement && !selectedPropertyId) {
                        if (submitBtn) submitBtn.disabled = false;
                        Domus.UI.showNotification(t('domus', 'Property is required.'), 'error');
                        return;
                    }

                    Domus.Api.importUnitDataset(data, selectedPropertyId || null)
                        .then(response => {
                            modalContext.close();
                            Domus.UI.showNotification(t('domus', 'Import completed.'), 'success');
                            (response?.warnings || []).forEach(message => {
                                Domus.UI.showNotification(message, 'info');
                            });
                            if (response?.unitId) {
                                Domus.Router.navigate('unitDetail', [response.unitId]);
                            } else {
                                renderList();
                            }
                        })
                        .catch(err => {
                            Domus.UI.showNotification(err.message, 'error');
                            if (submitBtn) submitBtn.disabled = false;
                        });
                });
            });
        }

        function bindUnitForm(modalContext, onSubmit, options = {}) {
            const form = modalContext.modalEl.querySelector('#domus-unit-form');
            const mode = options.mode || 'edit';
            const cancel = modalContext.modalEl.querySelector('#domus-unit-cancel');
            const closeBtn = modalContext.modalEl.querySelector('#domus-unit-close');

            if (mode === 'view') {
                closeBtn?.addEventListener('click', modalContext.close);
                form?.addEventListener('submit', function (e) {
                    e.preventDefault();
                    modalContext.close();
                });
                return;
            }

            modalContext.protectChanges();
            cancel?.addEventListener('click', modalContext.requestClose);
            form?.addEventListener('submit', function (e) {
                e.preventDefault();
                const data = {};
                Array.prototype.forEach.call(form.elements, el => {
                    if (el.name) data[el.name] = el.value;
                });
                if (options.requireProperty && !data.propertyId) {
                    Domus.UI.showNotification(t('domus', 'Property is required.'), 'error');
                    return;
                }
                if (!data.label) {
                    Domus.UI.showNotification(t('domus', 'Label is required.'), 'error');
                    return;
                }
                if (data.iban) {
                    const normalizedIban = Domus.Utils.normalizeIban(data.iban);
                    if (!Domus.Utils.isValidIban(normalizedIban)) {
                        Domus.UI.showNotification(t('domus', 'IBAN is invalid.'), 'error');
                        return;
                    }
                    data.iban = normalizedIban;
                }
                if (options.hidePropertyField) {
                    data.propertyId = null;
                }
                onSubmit?.(data);
            });
        }


        function buildUnitForm(propertyOptions, unit, options = {}) {
            const mode = options.mode || 'edit';
            const isView = mode === 'view';
            const selectedPropertyId = unit?.propertyId
                ? String(unit.propertyId)
                : (options.defaultPropertyId ? String(options.defaultPropertyId) : '');
            const showPropertySelect = options.showPropertySelect !== false && propertyOptions.length;
            const includeManagementExcludedFields = !Domus.Role.isBuildingMgmtView();
            const hiddenFields = [];

            const propertyMap = propertyOptions.reduce((map, opt) => {
                if (opt && opt.value !== undefined) {
                    map[String(opt.value)] = opt.label;
                }
                return map;
            }, {});

            function displayValue(value, formatter) {
                if (value === undefined || value === null || value === '') {
                    return '';
                }
                const resolved = typeof formatter === 'function' ? formatter(value) : value;
                return resolved === undefined || resolved === null ? '' : resolved;
            }

            function renderDisplay(value, formatter) {
                const resolved = displayValue(value, formatter);
                const text = typeof resolved === 'string' ? resolved : (resolved || resolved === 0 ? String(resolved) : '');
                const escaped = Domus.Utils.escapeHtml(text).replace(/\n/g, '<br>');
                return '<div class="domus-form-value-text">' + escaped + '</div>';
            }

            function inputField(name, label, value, options = {}) {
                const id = `domus-unit-${name}`;
                const required = options.required && !isView;
                const attrs = [
                    `name="${Domus.Utils.escapeHtml(name)}"`,
                    `id="${Domus.Utils.escapeHtml(id)}"`
                ];
                if (options.type) attrs.push(`type="${Domus.Utils.escapeHtml(options.type)}"`);
                if (options.min) attrs.push('min="' + options.min + '"');
                if (options.max) attrs.push('max="' + options.max + '"');
                if (options.step) attrs.push(`step="${Domus.Utils.escapeHtml(options.step)}"`);
                if (required) attrs.push('required');
                if (isView) attrs.push('disabled');
                const escapedValue = value || value === 0 ? Domus.Utils.escapeHtml(String(value)) : '';
                const content = options.isTextarea
                    ? `<textarea ${attrs.join(' ')}>${escapedValue}</textarea>`
                    : `<input ${attrs.join(' ')} value="${escapedValue}">`;

                const viewContent = renderDisplay(value, options.viewFormatter);
                return Domus.UI.buildFormRow({
                    label,
                    required: required,
                    content: isView ? viewContent : content
                });
            }

            const rows = [];

            if (showPropertySelect) {
                const propertyLabel = propertyMap[selectedPropertyId] || unit?.propertyName || selectedPropertyId;
                const content = isView
                    ? renderDisplay(propertyLabel)
                    : '<select name="propertyId" id="domus-unit-property"' + (options.requireProperty ? ' required' : '') + (isView ? ' disabled' : '') + '>' +
                    propertyOptions.map(opt => '<option value="' + Domus.Utils.escapeHtml(opt.value) + '"' + (String(opt.value) === selectedPropertyId ? ' selected' : '') + '>' + Domus.Utils.escapeHtml(opt.label) + '</option>').join('') +
                    '</select>';
                rows.push(Domus.UI.buildFormRow({
                    label: t('domus', 'Property'),
                    required: options.requireProperty && !isView,
                    content
                }));
            } else if (selectedPropertyId) {
                hiddenFields.push('<input type="hidden" name="propertyId" value="' + Domus.Utils.escapeHtml(selectedPropertyId) + '">');
            }

            rows.push(
                inputField('label', t('domus', 'Label'), unit?.label || '', {required: true}),
                inputField('unitNumber', t('domus', 'Unit number'), unit?.unitNumber || ''),
                inputField('unitType', t('domus', 'Unit type'), unit?.unitType || '')
            );

            if (includeManagementExcludedFields) {
                rows.push(
                    inputField('street', t('domus', 'Street'), unit?.street || ''),
                    inputField('zip', t('domus', 'ZIP'), unit?.zip || ''),
                    inputField('city', t('domus', 'City'), unit?.city || ''),
                    inputField('country', t('domus', 'Country'), unit?.country || ''),
                    inputField('landRegister', t('domus', 'Land register'), unit?.landRegister || '')
                );
            }

            rows.push(
                inputField('constructionYear', t('domus', 'Construction year'), unit?.constructionYear ?? '', {
                    type: 'number', step: '1', min: '1', max: '9999'
                }),
                inputField('livingArea', t('domus', 'Living area'), unit?.livingArea || '', {
                    type: 'number',
                    step: '0.01',
                    viewFormatter: (val) => `${Domus.Utils.formatAmount(val)} m²`
                })
            );

            rows.push(
                inputField('notes', t('domus', 'Description'), unit?.notes || '', {
                    isTextarea: true
                }),
                inputField('additionalNotes', t('domus', 'Notes'), unit?.additionalNotes || '', {
                    isTextarea: true
                })
            );

            if (includeManagementExcludedFields) {
                rows.push(
                    inputField('buyDate', t('domus', 'Buy date'), unit?.buyDate || '', {
                        type: 'date',
                        viewFormatter: Domus.Utils.formatDate
                    }),
                    inputField('totalCosts', t('domus', 'Total costs'), unit?.totalCosts || '', {
                        type: 'number',
                        step: '0.01',
                        viewFormatter: Domus.Utils.formatCurrency
                    }),
                    inputField('taxId', t('domus', 'Tax ID'), unit?.taxId || ''),
                    inputField('iban', t('domus', 'IBAN'), unit?.iban || ''),
                    inputField('bic', t('domus', 'BIC'), unit?.bic || '')
                );
            }

            const actions = isView
                ? '<div class="domus-form-actions"><button type="button" id="domus-unit-close">' + Domus.Utils.escapeHtml(t('domus', 'Close')) + '</button></div>'
                : '<div class="domus-form-actions">' +
                '<button type="button" id="domus-unit-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button>' +
                '</div>';

            return '<div class="domus-form">' +
                '<form id="domus-unit-form" data-mode="' + Domus.Utils.escapeHtml(mode) + '">' +
                hiddenFields.join('') +
                Domus.UI.buildFormTable(rows) +
                actions +
                '</form>' +
                '</div>';
        }

        function openUnitImageModal(unit) {
            if (!Domus.Access.require('managePortfolio')) return;
            Domus.UI.openEntityImageModal('unit', unit, () => refreshDetail(unit.id));
        }

        return {
            renderList,
            renderDetail,
            refreshDetail,
            renderListInline,
            openCreateModal,
            openYearStatusModal,
            openFinancialHistoryModal
        };
    })();
    Domus.UnitSettlements = (function () {
        function openModal(unitId, onComplete) {
            const defaultYear = (new Date()).getFullYear() - 1;
            let selectedYear = defaultYear;
            let selectedGroup = null;
            let settlements = [];
            let provisionalMap = {};
            let availableYears = [];
            let isLoadingYears = false;
            let createdReportDocument = null;
            let templateStatus = null;
            let isCreating = false;
            const steps = [
                { label: t('domus', 'Select year') },
                { label: t('domus', 'Tenancy') },
                { label: t('domus', 'Preview') },
                { label: t('domus', 'Review') }
            ];
            let currentStep = 0;

            const container = document.createElement('div');

            const modal = Domus.UI.openModal({
                title: t('domus', 'Create utility report') + ' – ' + selectedYear,
                content: container,
                size: 'large'
            });

            function updateTitle() {
                modal.modalEl.querySelector('.domus-modal-header h3').textContent =
                    t('domus', 'Create utility report') + ' – ' + selectedYear;
            }

            function buildYearOptions(defaultYear, statistics) {
                const years = Domus.Utils.collectStatisticsYears(statistics);
                if (!years.includes(defaultYear)) {
                    years.push(defaultYear);
                }
                return years.sort((a, b) => b - a);
            }

            function renderYearOptions(years, provisionalMap, yearSelect) {
                yearSelect.innerHTML = years.map(year => {
                    const isProvisional = provisionalMap[year] !== undefined ? provisionalMap[year] : true;
                    const label = isProvisional
                        ? `${year} (${t('domus', 'provisional')})`
                        : String(year);
                    return '<option value="' + Domus.Utils.escapeHtml(String(year)) + '">' + Domus.Utils.escapeHtml(label) + '</option>';
                }).join('');
                if (!years.includes(selectedYear)) {
                    selectedYear = years[0];
                }
                yearSelect.value = String(selectedYear);
                updateTitle();
            }

            function ensureYearOptions(yearSelect) {
                if (availableYears.length) {
                    renderYearOptions(availableYears, provisionalMap, yearSelect);
                    return;
                }
                if (isLoadingYears) {
                    return;
                }
                isLoadingYears = true;
                yearSelect.innerHTML = '<option>' + Domus.Utils.escapeHtml(t('domus', 'Loading…')) + '</option>';
                Domus.Api.getUnitStatistics(unitId)
                    .then(statistics => {
                        provisionalMap = Domus.Utils.collectProvisionalMap(statistics);
                        availableYears = buildYearOptions(defaultYear, statistics);
                    })
                    .catch(() => {
                        availableYears = buildYearOptions(defaultYear);
                    })
                    .finally(() => {
                        isLoadingYears = false;
                        renderYearOptions(availableYears, provisionalMap, yearSelect);
                    });
            }

            function maintenanceItems(entry) {
                return entry.houseFeeItems?.length ? entry.houseFeeItems : [
                    {label: t('domus', 'Maintenance fee'), amount: entry.houseFee}
                ];
            }

            function renderTable(tableContainer) {
                if (!settlements.length) {
                    tableContainer.innerHTML = '<div>' + Domus.Utils.escapeHtml(t('domus', 'No settlements for the selected year.')) + '</div>';
                    return;
                }

                const rows = settlements.map((entry, idx) => {
                    const radio = '<input type="radio" name="domus-settlement-select" value="' + Domus.Utils.escapeHtml(entry.groupId) + '" ' + (selectedGroup === entry.groupId || (!selectedGroup && idx === 0) ? 'checked' : '') + '>';
                    const periods = (entry.periods || []).map(period =>
                        Domus.Utils.escapeHtml(Domus.Utils.formatDate(period.startDate) + ' – ' +
                            (period.endDate ? Domus.Utils.formatDate(period.endDate) : t('domus', 'open')))
                    ).join('<br>');
                    return [
                        '<label class="domus-settlement-choice">' + radio + '<span>' + Domus.Utils.escapeHtml(entry.partnerName || '') + '</span></label>',
                        periods || '—'
                    ];
                });

                tableContainer.innerHTML = Domus.UI.buildTable([
                    t('domus', 'Name'),
                    t('domus', 'Period')
                ], rows, { wrapPanel: false });

                const radios = tableContainer.querySelectorAll('input[name="domus-settlement-select"]');
                radios.forEach(radio => {
                    radio.addEventListener('change', () => {
                        selectedGroup = radio.value;
                    });
                });
                if (!selectedGroup && settlements[0]) {
                    selectedGroup = settlements[0].groupId;
                }
            }

            function loadSettlements(tableContainer) {
                tableContainer.innerHTML = '<div>' + Domus.Utils.escapeHtml(t('domus', 'Loading…')) + '</div>';
                Domus.Api.getUnitSettlements(unitId, selectedYear)
                    .then(data => {
                        settlements = (data || []).map(item => Object.assign({groupId: item.groupId || String(item.partnerId)}, item));
                        selectedGroup = settlements[0]?.groupId || null;
                        renderTable(tableContainer);
                    })
                    .catch(err => {
                        tableContainer.innerHTML = '<div class="domus-error">' + Domus.Utils.escapeHtml(err.message || t('domus', 'An error occurred')) + '</div>';
                    });
            }

            function getSelectedSettlement() {
                return settlements.find(item => item.groupId === selectedGroup);
            }

            function renderYearStep() {
                return '<div class="domus-form">' +
                    '<label>' + Domus.Utils.escapeHtml(t('domus', 'Year')) + ' ' +
                    '<select id="domus-settlement-year"></select>' +
                    '</label>' +
                    '</div>' +
                    '<div class="domus-modal-footer">' +
                    '<button id="domus-settlement-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                    '<button id="domus-settlement-continue" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Continue')) + '</button>' +
                    '</div>';
            }

            function renderTenancyStep() {
                return '<div id="domus-settlement-table"></div>' +
                    '<div class="domus-modal-footer">' +
                    '<button id="domus-settlement-back">' + Domus.Utils.escapeHtml(t('domus', 'Back')) + '</button>' +
                    '<button id="domus-settlement-next" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Continue')) + '</button>' +
                    '</div>';
            }

            function renderPreviewStep() {
                const selected = getSelectedSettlement();
                if (!selected) {
                    return '<div class="domus-empty-state">' +
                        Domus.Utils.escapeHtml(t('domus', 'Select a tenant first.')) +
                        '</div>' +
                        '<div class="domus-modal-footer">' +
                        '<button id="domus-settlement-back">' + Domus.Utils.escapeHtml(t('domus', 'Back')) + '</button>' +
                        '</div>';
                }

                let saldoText = t('domus', 'Credit');

                if (selected.saldo < 0) {
                    saldoText = t('domus', 'Pay back');
                }

                const previewRows = [
                    { label: t('domus', 'Tenant'), value: selected.partnerName || '' },
                    { label: t('domus', 'Prepayment'), value: Domus.Utils.formatCurrency(selected.serviceCharge) },
                    ...maintenanceItems(selected).map(item => ({label: item.label, value: Domus.Utils.formatCurrency(item.amount)})),
                    { label: t('domus', 'Property tax'), value: Domus.Utils.formatCurrency(selected.propertyTax) },
                    { label: saldoText, value: Domus.Utils.formatCurrency(selected.saldo) }
                ];
                const info = '<table class="domus-settlement-preview"><tbody>' +
                    previewRows.map(item => '<tr><th scope="row">' + Domus.Utils.escapeHtml(item.label) +
                        '</th><td>' + Domus.Utils.escapeHtml(item.value) + '</td></tr>').join('') +
                    '</tbody></table>';
                const templateMessage = templateStatus === null ? t('domus', 'Loading…') :
                    (templateStatus.ready
                        ? t('domus', 'Template used: {name}', {name: templateStatus.name})
                        : t('domus', 'No template is used. The default Markdown file will be created.'));
                const templateControls = '<p class="domus-settlement-template-note" role="status">' +
                    Domus.Utils.escapeHtml(templateMessage) + '</p>';
                return '<div class="domus-form">' + info + templateControls + '</div>' +
                    '<div class="domus-modal-footer">' +
                    '<button id="domus-settlement-back">' + Domus.Utils.escapeHtml(t('domus', 'Back')) + '</button>' +
                    '<button id="domus-create-settlement" class="primary"' + (templateStatus === null ? ' disabled' : '') + '>' + Domus.Utils.escapeHtml(t('domus', 'Create report')) + '</button>' +
                    '</div>';
            }

            function renderResultStep() {
                const reportUrl = createdReportDocument?.fileUrl || '';
                const reportLabel = createdReportDocument?.fileName || t('domus', 'Utility Bill Statement');
                const openMarkup = '<button type="button" id="domus-settlement-open"' + (reportUrl ? '' : ' disabled') + '>' +
                    Domus.Utils.escapeHtml(t('domus', 'Open document')) + '</button>';

                return '<div class="domus-settlement-review">' +
                    '<div class="domus-settlement-report-row">' +
                    '<span class="domus-settlement-report-title">' + Domus.Utils.escapeHtml(reportLabel) + '</span>' +
                    openMarkup + '</div>' +
                    '<div class="domus-modal-footer">' +
                    '<button id="domus-settlement-close" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Close')) + '</button>' +
                    '</div></div>';
            }

            function renderStep() {
                updateTitle();
                let content = '';
                if (currentStep === 0) {
                    content = renderYearStep();
                } else if (currentStep === 1) {
                    content = renderTenancyStep();
                } else if (currentStep === 2) {
                    content = renderPreviewStep();
                } else {
                    content = renderResultStep();
                }
                container.innerHTML = Domus.UI.buildGuidedWorkflowLayout(steps, currentStep, content);
                modal.refreshFooter();


                if (currentStep === 0) {
                    const yearSelect = modal.modalEl.querySelector('#domus-settlement-year');
                    ensureYearOptions(yearSelect);
                    yearSelect.addEventListener('change', () => {
                        selectedYear = parseInt(yearSelect.value, 10);
                        updateTitle();
                    });
                    modal.modalEl.querySelector('#domus-settlement-cancel')?.addEventListener('click', modal.close);
                    modal.modalEl.querySelector('#domus-settlement-continue')?.addEventListener('click', () => {
                        selectedYear = parseInt(yearSelect.value, 10);
                        currentStep = 1;
                        renderStep();
                    });
                    return;
                }

                if (currentStep === 1) {
                    const tableContainer = modal.modalEl.querySelector('#domus-settlement-table');
                    loadSettlements(tableContainer);
                    modal.modalEl.querySelector('#domus-settlement-back')?.addEventListener('click', () => {
                        currentStep = 0;
                        renderStep();
                    });
                    modal.modalEl.querySelector('#domus-settlement-next')?.addEventListener('click', () => {
                        if (!getSelectedSettlement()) {
                            Domus.UI.showNotification(t('domus', 'Select a partner first.'), 'error');
                            return;
                        }
                        currentStep = 2;
                        renderStep();
                    });
                    return;
                }

                if (currentStep === 3) {
                    modal.modalEl.querySelector('#domus-settlement-open')?.addEventListener('click', () => {
                        const reportUrl = createdReportDocument?.fileUrl;
                        if (reportUrl) window.open(reportUrl, '_blank', 'noopener,noreferrer');
                    });
                    modal.modalEl.querySelector('#domus-settlement-close')?.addEventListener('click', modal.close);
                    return;
                }

                modal.modalEl.querySelector('#domus-settlement-back')?.addEventListener('click', () => {
                    currentStep = 1;
                    renderStep();
                });
                const createBtn = modal.modalEl.querySelector('#domus-create-settlement');
                if (createBtn) {
                    Domus.Access.button(createBtn, 'managePortfolio');
                    createBtn.addEventListener('click', () => {
                        if (isCreating || templateStatus === null) return;
                        const reportFormat = templateStatus.ready ? 'docx' : 'md';
                        const selected = getSelectedSettlement();
                        if (!selected) {
                            Domus.UI.showNotification(t('domus', 'Select a partner first.'), 'error');
                            return;
                        }
                        isCreating = true;
                        modal.modalEl.querySelectorAll('.domus-modal-body button, .domus-modal-body input, .domus-modal-footer button').forEach(control => { control.disabled = true; });
                        Domus.Api.createUnitSettlementReport(unitId, {year: selectedYear, partnerId: selected.partnerId, format: reportFormat})
                            .then(result => {
                                const createdDocuments = Array.isArray(result?.documents) ? result.documents : [];
                                createdReportDocument = createdDocuments.find(document => document?.fileId || document?.fileUrl) || null;
                                Domus.UI.showNotification(t('domus', '{entity} created.', {entity: t('domus', 'Report')}), 'success');
                                onComplete?.();
                                currentStep = 3;
                                renderStep();
                            })
                            .catch(err => {
                                isCreating = false;
                                Domus.UI.showNotification(err.message, 'error');
                                renderStep();
                            })
                            .finally(() => {
                                isCreating = false;
                                createBtn.disabled = false;
                            });
                    });
                }
            }

            renderStep();
            Domus.Api.get('/settings/utility-template')
                .then(status => { templateStatus = status; })
                .catch(error => { templateStatus = {ready: false, error: error.message}; })
                .finally(() => { if (container.isConnected && currentStep === 2 && !isCreating) renderStep(); });
        }

        return {openModal};
    })();

    /**
     * Partners view
     */
})();
