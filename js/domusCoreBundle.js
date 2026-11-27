/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

(function() {
    'use strict';

    window.Domus = window.Domus || {};

    /**
     * Global state
     */
    Domus.state = {
        role: 'landlord',
        currentRoleView: 'landlord',
        availableRoles: [],
        currentView: null,
        currentViewArgs: [],
        navigationHistory: [],
        currentYear: (new Date()).getFullYear(),
        selectedPropertyId: null,
        selectedUnitId: null,
        selectedPartnerId: null,
        selectedTenancyId: null,
        unitDetailTarget: '',
        primaryNavSearch: null,
        managementContext: null
    };

    /**
     * Utility helpers
     */
    Domus.Utils = (function() {
        function escapeHtml(value) {
            const str = value === undefined || value === null ? '' : String(value);
            return str.replace(/[&<>"']/g, ch => ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#039;'
            }[ch]));
        }

        function formatNumber(value, options = {}) {
            if (value === undefined || value === null) return '';
            const numeric = Number(value);
            if (!Number.isNaN(numeric)) {
                const {
                    minimumFractionDigits = 2,
                    maximumFractionDigits = 2,
                    useGrouping = true
                } = options;
                return numeric.toLocaleString(undefined, { minimumFractionDigits, maximumFractionDigits, useGrouping });
            }
            return String(value);
        }

        function formatCurrency(amount) {
            const formatted = formatNumber(amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return formatted ? `€ ${formatted}` : '';
        }

        function formatPercentage(value) {
            if (value === undefined || value === null) return '';
            const numeric = Number(value);
            if (Number.isNaN(numeric)) return String(value);
            return `${formatNumber(numeric * 100, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false })} %`;
        }

        function formatYear(value) {
            if (value === undefined || value === null) return '';
            const numeric = Number(value);
            if (Number.isNaN(numeric)) return String(value);
            return Math.trunc(numeric).toString();
        }

        function formatDate(value) {
            if (!value) return '';
            const date = new Date(value);
            if (Number.isNaN(date.getTime())) {
                return String(value);
            }
            return date.toLocaleDateString();
        }

        function normalizeSearchValue(value) {
            return String(value || '').trim().toLowerCase();
        }

        function formatStepDueOffset(value) {
            const offset = Number(value) || 0;
            if (offset === 0) return t('domus', 'Due on opening day');
            return offset > 0
                ? n('domus', 'Due %n day after opening', 'Due %n days after opening', offset)
                : n('domus', 'Due %n day before opening', 'Due %n days before opening', -offset);
        }

        function isValueFilled(value) {
            return value !== undefined && value !== null && value !== '';
        }

        function collectStatisticsYears(statistics) {
            const years = new Set();
            ['revenue', 'cost'].forEach(key => {
                const rows = statistics?.[key]?.rows || [];
                rows.forEach(row => {
                    const year = Number(row?.year);
                    if (!Number.isNaN(year) && year) {
                        years.add(year);
                    }
                });
            });
            if (years.size === 0) {
                years.add(Domus.state.currentYear);
            }
            return Array.from(years).sort((a, b) => b - a);
        }

        function collectProvisionalMap(statistics) {
            const map = {};
            ['revenue', 'cost'].forEach(key => {
                const rows = statistics?.[key]?.rows || [];
                rows.forEach(row => {
                    const year = Number(row?.year);
                    if (!Number.isNaN(year) && year && map[year] === undefined) {
                        map[year] = !!row?.isProvisional;
                    }
                });
            });
            return map;
        }

        function buildFilesFolderUrl(path) {
            if (!path || typeof OC === 'undefined' || typeof OC.generateUrl !== 'function') {
                return '';
            }
            const normalizedPath = path.startsWith('/') ? path : `/${path}`;
            return OC.generateUrl('/apps/files/?dir=' + encodeURIComponent(normalizedPath));
        }

        function formatAmount(amount, options = {}) {
            if (amount === undefined || amount === null) return '';
            const numeric = Number(amount);
            if (!Number.isNaN(numeric)) {
                return formatNumber(numeric, options);
            }
            return String(amount);
        }

        function getInitialState(key) {
            const app = 'domus';
            const elem = document.querySelector('#initial-state-' + app + '-' + key);
            if (elem === null) {
                return false;
            }
            if (typeof elem.value !== 'string' || elem.value === '') {
                return false;
            }
            try {
                return JSON.parse(atob(elem.value));
            } catch (error) {
                console.warn('Failed to parse domus initial state for key:', key, error);
                return false;
            }
        }

        const ibanLengths = {
            AD: 24,
            AE: 23,
            AL: 28,
            AO: 25,
            AT: 20,
            AZ: 28,
            BA: 20,
            BE: 16,
            BF: 27,
            BG: 22,
            BH: 22,
            BI: 16,
            BJ: 28,
            BR: 29,
            CH: 21,
            CI: 28,
            CM: 27,
            CR: 22,
            CV: 25,
            CY: 28,
            CZ: 24,
            DE: 22,
            DK: 18,
            DO: 28,
            DZ: 24,
            EE: 20,
            ES: 24,
            FI: 18,
            FO: 18,
            FR: 27,
            GB: 22,
            GE: 22,
            GI: 23,
            GL: 18,
            GR: 27,
            GT: 28,
            HR: 21,
            HU: 28,
            IE: 22,
            IL: 23,
            IR: 26,
            IS: 26,
            IT: 27,
            JO: 30,
            KW: 30,
            KZ: 20,
            LB: 28,
            LI: 21,
            LT: 20,
            LU: 20,
            LV: 21,
            MC: 27,
            MD: 24,
            ME: 22,
            MG: 27,
            MK: 19,
            ML: 28,
            MR: 27,
            MT: 31,
            MU: 30,
            MZ: 25,
            NL: 18,
            NO: 15,
            PK: 24,
            PL: 28,
            PS: 29,
            PT: 25,
            QA: 29,
            RO: 24,
            RS: 22,
            SA: 24,
            SE: 24,
            SI: 19,
            SK: 24,
            SM: 27,
            SN: 28,
            TN: 24,
            TR: 26,
            UA: 29,
            VG: 24
        };

        function normalizeIban(value) {
            if (value === undefined || value === null) return '';
            return String(value).replace(/\s+/g, '').toUpperCase();
        }

        function isValidIban(value) {
            const iban = normalizeIban(value);
            if (!iban) return true;
            if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
            const expectedLength = ibanLengths[iban.slice(0, 2)];
            if (!expectedLength || iban.length !== expectedLength) return false;
            const rearranged = iban.slice(4) + iban.slice(0, 4);
            let remainder = 0;
            for (let i = 0; i < rearranged.length; i++) {
                const ch = rearranged[i];
                const chunk = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
                for (let j = 0; j < chunk.length; j++) {
                    remainder = (remainder * 10 + Number(chunk[j])) % 97;
                }
            }
            return remainder === 1;
        }

        return {
            escapeHtml,
            formatAmount,
            formatNumber,
            formatCurrency,
            formatPercentage,
            formatYear,
            formatDate,
            normalizeSearchValue,
            formatStepDueOffset,
            isValueFilled,
            collectStatisticsYears,
            collectProvisionalMap,
            buildFilesFolderUrl,
            getInitialState,
            normalizeIban,
            isValidIban
        };
    })();

    /**
     * Simple Pub/Sub to share events between modules
     */
    Domus.Events = (function() {
        const listeners = {};

        function on(event, cb) {
            listeners[event] = listeners[event] || [];
            listeners[event].push(cb);
        }

        function emit(event, payload) {
            (listeners[event] || []).forEach(cb => cb(payload));
        }

        return { on, emit };
    })();

    /**
     * API helper for AJAX requests with Nextcloud headers
     */
    Domus.Api = (function() {
        const baseUrl = OC.generateUrl('/apps/domus/api');
        const baseJsonHeaders = {
            'Content-Type': 'application/json',
            'OCS-APIREQUEST': 'true',
            requesttoken: OC.requestToken
        };

        function buildUrl(path, searchParams) {
            if (!searchParams || searchParams.toString() === '') {
                return path;
            }
            return `${path}?${searchParams.toString()}`;
        }

        function withYear(params = new URLSearchParams()) {
            const next = new URLSearchParams(params);
            next.set('year', Domus.state.currentYear);
            return next;
        }

        function appendFilters(params, filters = {}) {
            const next = new URLSearchParams(params);
            Object.entries(filters).forEach(([key, value]) => {
                if (value !== undefined && value !== null && value !== '') {
                    next.append(key, value);
                }
            });
            return next;
        }

        // The visible tab owns its scope; another tab may change the saved preference.
        function scopedHeaders(headers, teamScope = Domus.state.managementContext?.activeTeamId || 'Personal') {
            return Object.assign({}, headers, {
                'X-Domus-Team': teamScope
            });
        }

        function request(method, path, data, teamScope) {
            const opts = {
                method,
                headers: scopedHeaders(Object.assign({}, baseJsonHeaders, { 'X-Domus-Role': Domus.Role?.getCurrentRole?.() || Domus.state.role }), teamScope)
            };

            if (data) {
                opts.body = JSON.stringify(data);
            }

            return fetch(baseUrl + path, opts).then(handleResponse);
        }

        function handleResponse(response) {
            if (!response.ok) {
                return response.text().then(msg => {
                    let errorMessage = msg || response.statusText;
                    if (msg) {
                        try {
                            const parsed = JSON.parse(msg);
                            if (parsed && typeof parsed.message === 'string' && parsed.message.trim() !== '') {
                                errorMessage = parsed.message;
                            }
                        } catch (error) {
                            if (/^\s*</.test(msg) || (response.headers.get('Content-Type') || '').includes('text/html')) {
                                errorMessage = t('domus', 'Server request failed ({status}). Reload the page and try again.', {status: response.status});
                            }
                        }
                    }
                    throw new Error(errorMessage);
                });
            }
            const contentType = response.headers.get('Content-Type') || '';
            if (contentType.indexOf('application/json') !== -1) {
                return response.json();
            }
            return response.text();
        }

        async function createGuestAccount(teamId, details) {
            const encodedTeamId = encodeURIComponent(teamId);
            const readiness = await request('GET', `/teams/${encodedTeamId}/guest-creation`);
            if (!readiness.canCreate) {
                throw new Error(readiness.message || t('domus', 'Guest invitations are unavailable.'));
            }

            const response = await fetch(`${OC.webroot || ''}/ocs/v2.php/apps/guests/api/v1/users?format=json`, {
                method: 'PUT',
                credentials: 'same-origin',
                headers: baseJsonHeaders,
                body: JSON.stringify({
                    email: details.email,
                    displayName: details.displayName || '',
                    language: details.language || '',
                    groups: [],
                    sendInvite: true
                })
            });
            const result = await response.json();
            const username = result?.ocs?.data?.username;
            if (response.status !== 201 || typeof username !== 'string' || username === '') {
                const errors = result?.ocs?.data?.errorMessages;
                const message = errors && typeof errors === 'object'
                    ? Object.values(errors).flat().join(' ')
                    : result?.ocs?.meta?.message;
                throw new Error(message || t('domus', 'Unable to create guest account.'));
            }

            return username;
        }

        function buildYearUrl(path, params = new URLSearchParams()) {
            return buildUrl(path, withYear(params));
        }

        return {
            get: path => request('GET', path),
            getDocumentPdf: async (id, signal, renterDocument = false) => {
                const response = await fetch(baseUrl + (renterDocument ? '/renter/documents/' : '/documents/') + encodeURIComponent(id) + '/content', {
                    signal,
                    headers: scopedHeaders({ requesttoken: OC.requestToken, 'X-Domus-Role': Domus.Role?.getCurrentRole?.() || Domus.state.role })
                });
                if (!response.ok || response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/pdf') {
                    throw new Error(t('domus', 'PDF could not be loaded. Please try again.'));
                }
                return response.blob();
            },
            post: (path, data) => request('POST', path, data),
            put: (path, data) => request('PUT', path, data),
            delete: path => request('DELETE', path),
            // Scope switches resolve capabilities for the destination, even if old access was revoked.
            selectTeam: teamId => request('POST', teamId ? '/teams/' + encodeURIComponent(teamId) + '/activate' : '/teams/deactivate', undefined, teamId || 'Personal'),
            getDashboardSummary: () => request('GET', '/dashboard/summary'),
            getSettings: () => request('GET', '/settings'),
            getGuestCreationContext: teamId => request('GET', `/teams/${encodeURIComponent(teamId)}/guest-creation`),
            createGuestAccount,
            updateSettings: data => request('PUT', '/settings', data),
            createDemoContent: data => request('POST', '/settings/demo-content', data),
            getProperties: () => request('GET', buildYearUrl('/properties')),
            createProperty: data => request('POST', '/properties', data),
            updateProperty: (id, data) => request('PUT', `/properties/${id}`, data),
            deleteProperty: id => request('DELETE', `/properties/${id}`),
            getPropertyDeletionSummary: id => request('GET', `/properties/${id}/deletion-summary`),
            getProperty: id => request('GET', `/properties/${id}`),
            getTaskTemplates: (activeOnly = true, appliesTo) => request('GET', buildUrl('/task-templates', appendFilters(new URLSearchParams(), {
                activeOnly: activeOnly ? 1 : 0,
                appliesTo
            }))),
            customizeTaskTemplate: id => request('POST', `/task-templates/${id}/customize`),
            resetTaskTemplate: id => request('POST', `/task-templates/${id}/reset`),
            getTaskTemplate: id => request('GET', `/task-templates/${id}`),
            createTaskTemplate: data => request('POST', '/task-templates', data),
            updateTaskTemplate: (id, data) => request('PUT', `/task-templates/${id}`, data),
            deleteTaskTemplate: id => request('DELETE', `/task-templates/${id}`),
            reorderTaskTemplateSteps: (id, orderedStepIds) => request('POST', `/task-templates/${id}/reorder-steps`, { orderedStepIds }),
            addTaskTemplateStep: (id, data) => request('POST', `/task-templates/${id}/steps`, data),
            updateTaskTemplateStep: (stepId, data) => request('PUT', `/task-template-steps/${stepId}`, data),
            deleteTaskTemplateStep: stepId => request('DELETE', `/task-template-steps/${stepId}`),
            startWorkflowRun: (entityType, entityId, data) => request('POST', `/workflow-runs/${entityType}/${entityId}`, data),
            getWorkflowRunsByEntity: (entityType, entityId) => request('GET', `/workflow-runs/${entityType}/${entityId}`),
            getWorkflowRun: runId => request('GET', `/workflow-runs/${runId}`),
            closeWorkflowRunEarly: stepId => request('POST', `/task-steps/${stepId}/close-early`),
            deleteWorkflowRun: runId => request('DELETE', `/workflow-runs/${runId}`),
            closeTaskStep: stepId => request('POST', `/task-steps/${stepId}/close`),
            reopenTaskStep: stepId => request('POST', `/task-steps/${stepId}/reopen`),
            createTask: (entityType, entityId, data) => request('POST', `/tasks/${entityType}/${entityId}`, data),
            getTasksByEntity: (entityType, entityId, status) => request('GET', buildUrl(`/tasks/${entityType}/${entityId}`, appendFilters(new URLSearchParams(), { status }))),
            getOpenTasks: (status, entityType, entityId) => request('GET', buildUrl('/tasks', appendFilters(new URLSearchParams(), { status, entityType, entityId }))),
            updateTask: (taskId, data) => request('PUT', `/tasks/${taskId}`, data),
            closeTask: taskId => request('POST', `/tasks/${taskId}/close`),
            reopenTask: taskId => request('POST', `/tasks/${taskId}/reopen`),
            deleteTask: taskId => request('DELETE', `/tasks/${taskId}`),
            getUnits: (propertyId) => {
                const path = propertyId ? `/properties/${propertyId}/units` : '/units';
                return request('GET', buildYearUrl(path));
            },
            getUnitSettlements: (unitId, year) => {
                const params = new URLSearchParams();
                if (year !== undefined && year !== null) {
                    params.set('year', year);
                }
                return request('GET', buildUrl(`/units/${unitId}/settlements`, params));
            },
            createUnitSettlementReport: (unitId, payload) => request('POST', `/units/${unitId}/settlements`, payload),
            getUnitStatistics: (unitId) => request('GET', `/statistics/units/${unitId}`),
            getUnitsStatisticsOverview: (propertyId) => {
                const params = propertyId ? appendFilters(new URLSearchParams(), { propertyId }) : new URLSearchParams();
                return request('GET', buildYearUrl('/statistics/units-overview', params));
            },
            closeBookingYear: (year, data) => request('POST', `/booking-years/${year}/close`, data),
            reopenBookingYear: (year, data) => request('POST', `/booking-years/${year}/reopen`, data),
            previewFinancialHistory: data => request('POST', '/financial-history/preview', data),
            removeFinancialHistory: data => request('POST', '/financial-history/remove', data),
            createUnit: data => request('POST', '/units', data),
            updateUnit: (id, data) => request('PUT', `/units/${id}`, data),
            deleteUnit: id => request('DELETE', `/units/${id}`),
            getUnitDeletionSummary: unitId => request('GET', `/units/${unitId}/deletion-summary`),
            exportUnitDataset: unitId => request('GET', `/units/${unitId}/export`),
            importUnitDataset: (payload, propertyId) => request('POST', '/units/import', { payload, propertyId }),
            getDistributions: (propertyId, options = {}) => {
                const params = appendFilters(new URLSearchParams(), { unitId: options.unitId });
                return request('GET', buildUrl(`/properties/${propertyId}/distributions`, params));
            },
            previewAllocation: id => request('GET', `/bookings/${id}/distribution/preview`),
            finalizeAllocation: (id, data) => request('POST', `/bookings/${id}/distribution/finalize`, data),
            reverseAllocation: (id, data) => request('POST', `/bookings/${id}/distribution/reverse`, data),
            getUnitDistributions: (unitId) => request('GET', `/units/${unitId}/distributions`),
            getDistributionReport: (propertyId, unitId, year) => {
                const params = appendFilters(new URLSearchParams(), { propertyId, unitId, year });
                return request('GET', buildUrl('/distribution-report', params));
            },
            getAllocationReport: filters => request('GET', buildUrl('/allocation-reports', appendFilters(new URLSearchParams(), filters))),
            saveAllocationReport: data => request('POST', '/allocation-reports/documents', data),
            downloadAllocationReport: async (filters, format) => {
                const params = appendFilters(new URLSearchParams(), Object.assign({}, filters, {format}));
                const response = await fetch(baseUrl + buildUrl('/allocation-reports/export', params), {
                    headers: scopedHeaders({requesttoken: OC.requestToken, 'X-Domus-Role': Domus.Role?.getCurrentRole?.() || Domus.state.role})
                });
                if (!response.ok) return handleResponse(response);
                return response.blob();
            },
            createDistribution: (propertyId, data) => request('POST', `/properties/${propertyId}/distributions`, data),
            updateDistribution: (propertyId, distributionId, data) => request('PUT', `/properties/${propertyId}/distributions/${distributionId}`, data),
            createUnitDistribution: (unitId, data) => request('POST', `/units/${unitId}/distributions`, data),
            getPartners: (type) => {
                const resolvedType = type && String(type).trim() !== ''
                    ? type
                    : null;
                const params = resolvedType ? appendFilters(new URLSearchParams(), { type: resolvedType }) : null;
                return request('GET', buildUrl('/partners', params));
            },
            getUnitPartners: unitId => request('GET', `/units/${unitId}/partners`),
            getPropertyPartners: propertyId => request('GET', `/properties/${propertyId}/partners`),
            createUnitPartner: (unitId, data) => request('POST', `/units/${unitId}/partners`, data),
            createPropertyPartner: (propertyId, data) => request('POST', `/properties/${propertyId}/partners`, data),
            createPartner: data => request('POST', '/partners', data),
            updatePartner: (id, data) => request('PUT', `/partners/${id}`, data),
            getPartnerDeletionSummary: id => request('GET', `/partners/${id}/deletion-summary`),
            deletePartner: (id, tenancyId) => request('DELETE', `/partners/${id}` + (tenancyId ? `?tenancyId=${encodeURIComponent(tenancyId)}` : '')),
            getTenancies: filters => {
                const params = appendFilters(withYear(), filters || {});
                return request('GET', buildUrl('/tenancies', params));
            },
            createTenancy: data => request('POST', '/tenancies', data),
            changeTenancyConditions: (id, data) => request('POST', `/tenancies/${id}/change-conditions`, data),
            updateTenancy: (id, data) => request('PUT', `/tenancies/${id}`, data),
            deleteTenancy: id => request('DELETE', `/tenancies/${id}`),
            getBookings: filters => {
                const sanitizedFilters = Object.assign({}, filters || {});
                const includeAll = sanitizedFilters.includeAll === true;
                delete sanitizedFilters.includeAll;
                const params = includeAll ? new URLSearchParams() : withYear();
                if (sanitizedFilters.year !== undefined && sanitizedFilters.year !== null && sanitizedFilters.year !== '') {
                    params.set('year', sanitizedFilters.year);
                    delete sanitizedFilters.year;
                }
                return request('GET', buildUrl('/bookings', appendFilters(params, sanitizedFilters)));
            },
            createBooking: data => request('POST', '/bookings', data),
            previewPreviousYearBookings: (unitId, year) => request('GET', `/units/${unitId}/booking-copy/${year}`),
            copyPreviousYearBookings: (unitId, year, selection) => request('POST', `/units/${unitId}/booking-copy/${year}`, {selection}),
            updateBooking: (id, data) => request('PUT', `/bookings/${id}`, data),
            deleteBooking: id => request('DELETE', `/bookings/${id}`),
            getAccounts: () => request('GET', '/accounts'),
            createAccount: data => request('POST', '/accounts', data),
            updateAccount: (id, data) => request('PUT', `/accounts/${id}`, data),
            disableAccount: id => request('POST', `/accounts/${id}/disable`),
            enableAccount: id => request('POST', `/accounts/${id}/enable`),
            deleteAccount: id => request('DELETE', `/accounts/${id}`),
            getPortfolioPerformance: (filters = {}) => {
                const params = new URLSearchParams();
                ['propertyId', 'unitId'].forEach(key => {
                    if (filters[key]) params.set(key, filters[key]);
                });
                return request('GET', buildUrl('/statistics/portfolio-performance', params));
            },
            getYearClosingStatus: propertyId => request('GET', buildUrl('/statistics/year-closing-status',
                appendFilters(new URLSearchParams(), {propertyId}))),
            getAccountTotals: (accounts = [], filters = {}) => {
                const params = new URLSearchParams();
                const list = (accounts || []).filter(account => account !== undefined && account !== null && account !== '');
                if (list.length) {
                    params.set('accounts', list.join(','));
                }
                if (filters.propertyId) {
                    params.set('propertyId', filters.propertyId);
                }
                if (filters.unitId) {
                    params.set('unitId', filters.unitId);
                }
                return request('GET', buildUrl('/statistics/accounts', params));
            },
            getActionLogs: (entityType, entityId) => request('GET', `/action-logs/${entityType}/${entityId}`),
            getActionLogEntry: id => request('GET', `/action-logs/entry/${id}`),
            createActionLog: (entityType, entityId, data) => request('POST', `/action-logs/${entityType}/${entityId}`, data),
            updateActionLog: (id, data) => request('PUT', `/action-logs/entry/${id}`, data),
            deleteActionLog: id => request('DELETE', `/action-logs/entry/${id}`),
            getDocuments: (entityType, entityId) => request('GET', `/documents/${entityType}/${entityId}`),
            getDocumentDetail: (id) => request('GET', `/documents/${id}`),
            linkDocument: (entityType, entityId, data) => request('POST', `/documents/${entityType}/${entityId}`, data),
            attachDocumentToTargets: (payload) => {
                const formData = new FormData();
                formData.append('targets', JSON.stringify(payload.targets || []));
                if (payload.documentDate) formData.append('documentDate', payload.documentDate);
                if (payload.year !== undefined) {
                    formData.append('year', payload.year);
                }
                if (payload.title) {
                    formData.append('title', payload.title);
                }
                if (payload.note) {
                    formData.append('note', payload.note);
                }
                if (payload.type === 'upload' && payload.file) {
                    formData.append('file', payload.file);
                }
                if (payload.type === 'link' && payload.filePath) {
                    formData.append('filePath', payload.filePath);
                }
                if (payload.type === 'link' && payload.sourceLinkId) {
                    formData.append('sourceLinkId', payload.sourceLinkId);
                }
                const opts = {
                    method: 'POST',
                    headers: scopedHeaders({
                        'OCS-APIREQUEST': 'true',
                        requesttoken: OC.requestToken
                    }),
                    body: formData
                };
                return fetch(baseUrl + '/documents/attach', opts).then(handleResponse);
            },
            uploadDocument: (entityType, entityId, file, year, title, note) => {
                const formData = new FormData();
                formData.append('file', file);
                if (year !== undefined && year !== null) {
                    formData.append('year', year);
                }
                if (title) {
                    formData.append('title', title);
                }
                if (note) {
                    formData.append('note', note);
                }
                const opts = {
                    method: 'POST',
                    headers: scopedHeaders({
                        'OCS-APIREQUEST': 'true',
                        requesttoken: OC.requestToken
                    }),
                    body: formData
                };
                return fetch(baseUrl + `/documents/${entityType}/${entityId}/upload`, opts).then(handleResponse);
            },
            uploadPropertyImage: (id, file) => {
                const formData = new FormData();
                formData.append('image', file);
                return fetch(baseUrl + `/properties/${id}/image`, {
                    method: 'POST',
                    headers: scopedHeaders({
                        'OCS-APIREQUEST': 'true',
                        requesttoken: OC.requestToken,
                        'X-Domus-Role': Domus.Role?.getCurrentRole?.() || Domus.state.role
                    }),
                    body: formData
                }).then(handleResponse);
            },
            removePropertyImage: id => request('DELETE', `/properties/${id}/image`),
            uploadUnitImage: (id, file) => {
                const formData = new FormData();
                formData.append('image', file);
                return fetch(baseUrl + `/units/${id}/image`, {
                    method: 'POST',
                    headers: scopedHeaders({
                        'OCS-APIREQUEST': 'true',
                        requesttoken: OC.requestToken,
                        'X-Domus-Role': Domus.Role?.getCurrentRole?.() || Domus.state.role
                    }),
                    body: formData
                }).then(handleResponse);
            },
            removeUnitImage: id => request('DELETE', `/units/${id}/image`),
            unlinkDocument: id => request('DELETE', `/documents/${id}`)
        };
    })();
    Domus.UI = (function() {
        let actionMenuHandlersBound = false;
        const modalStack = [];
        // Capture the existing workspace before a refresh replaces its nodes.
        function captureContentContext() {
            const root = document.getElementById('app-content');
            const windowScroll = {top: window.scrollY, left: window.scrollX};
            const active = document.activeElement;
            const focusSelector = active instanceof Element && root?.contains(active)
                ? (active.id ? '#' + CSS.escape(active.id)
                    : active.closest('[data-booking-id]') ? '[data-booking-id="' + CSS.escape(active.closest('[data-booking-id]').getAttribute('data-booking-id')) + '"] [data-domus-booking-edit]'
                    : active.closest('[data-process-sequence]') ? '[data-process-sequence="' + CSS.escape(active.closest('[data-process-sequence]').getAttribute('data-process-sequence')) + '"]'
                    : active.closest('[data-task-detail]')?.getAttribute('data-task-run-id') ? '[data-task-detail][data-task-run-id="' + CSS.escape(active.closest('[data-task-detail]').getAttribute('data-task-run-id')) + '"]'
                    : active.closest('[data-task-detail]')?.getAttribute('data-task-id') ? '[data-task-detail][data-task-id="' + CSS.escape(active.closest('[data-task-detail]').getAttribute('data-task-id')) + '"]'
                    : active.getAttribute('data-unit-section') ? '[data-unit-section="' + CSS.escape(active.getAttribute('data-unit-section')) + '"]'
                    : active.getAttribute('name') ? '[name="' + CSS.escape(active.getAttribute('name')) + '"]' : null)
                : null;
            const scrolls = Array.from(document.querySelectorAll('#app-content, #app-content [id]'))
                .filter(el => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
                .map(el => ({id: el.id, top: el.scrollTop, left: el.scrollLeft}));
            return () => {
                const replacement = focusSelector ? document.querySelector(focusSelector) : null;
                const fallback = document.querySelector('.domus-unit-sections [aria-current="page"], #domus-booking-create, .domus-task-overview-card, #domus-dashboard-task-create');
                if (replacement || fallback) (replacement || fallback).focus({preventScroll: true});
                window.scrollTo(windowScroll.left, windowScroll.top);
                scrolls.forEach(position => {
                    const el = document.getElementById(position.id);
                    if (el) { el.scrollTop = position.top; el.scrollLeft = position.left; }
                });
            };
        }

        const contentDisposers = new Set();

        // Register resources that outlive detached DOM nodes (charts, observers,
        // document listeners). Each replacement or navigation releases them once.
        function onContentDispose(dispose) {
            contentDisposers.add(dispose);
            return () => contentDisposers.delete(dispose);
        }

        function disposeContent() {
            const disposers = Array.from(contentDisposers);
            contentDisposers.clear();
            disposers.forEach(dispose => {
                try { dispose(); } catch (error) { console.error('Could not dispose view resource', error); }
            });
        }

        function renderContent(html) {
            disposeContent();
            const appContent = document.getElementById('app-content');
            if (appContent) {
                appContent.classList.add('app-domus');
                const contentTarget = document.getElementById('domus-content') || appContent;
                contentTarget.innerHTML = html;
                relocateToolbar(contentTarget);
                fitKpiValues(contentTarget);
            }
        }

        function relocateToolbar(contentTarget) {
            const toolbarHost = document.getElementById('domus-top-nav-secondary');
            if (!toolbarHost) {
                return;
            }
            toolbarHost.innerHTML = '';
            if (!contentTarget) {
                return;
            }
            const toolbar = contentTarget.querySelector('.domus-toolbar');
            if (toolbar) {
                toolbarHost.appendChild(toolbar);
            }
            const backButton = contentTarget.querySelector('.domus-back-button');
            if (backButton && !backButton.closest('.domus-detail')) {
                toolbarHost.appendChild(backButton);
            }
        }

        function renderSidebar(html) {
            const el = document.getElementById('app-sidebar');
            if (el) {
                el.innerHTML = html || '';
                el.classList.toggle('domus-sidebar-hidden', !html);
            }
        }

        function showLoading(message) {
            renderContent('<div class="domus-loading">' + Domus.Utils.escapeHtml(message || t('domus', 'Loading…')) + '</div>');
        }

        function showError(message) {
            renderContent('<div class="domus-error">' + Domus.Utils.escapeHtml(message || t('domus', 'An error occurred')) + '</div>');
        }

        function showNotification(message, type) {
            if (window.OC && OC.Toast) {
                const normalizedType = type || 'info';
                if (typeof OC.Toast[normalizedType] === 'function') {
                    OC.Toast[normalizedType](message);
                    return;
                }
                if (typeof OC.Toast.message === 'function') {
                    OC.Toast.message(message);
                    return;
                }
            }

            const container = document.createElement('div');
            container.className = 'domus-notification domus-notification-' + (type || 'info');
            container.textContent = message;
            document.body.appendChild(container);
            setTimeout(() => container.remove(), 4000);
        }

        // Compare values, not input events. Include disabled/hidden values so temporarily
        // hiding a section cannot erase its draft, and ignore presentation-only controls.
        function getFormState(root, excludeSelector = '') {
            return Array.from(root.querySelectorAll('input, select, textarea'))
                .filter(control => !['button', 'submit', 'reset'].includes(control.type)
                    && (!excludeSelector || !control.matches(excludeSelector)))
                .map(control => {
                    let value = control.value.replace(/\r\n/g, '\n');
                    if (control.type === 'checkbox' || control.type === 'radio') {
                        value = control.checked;
                    } else if (control.type === 'file') {
                        value = Array.from(control.files || []).map(file => [file.name, file.size, file.type, file.lastModified]);
                    } else if (control.multiple) {
                        value = Array.from(control.selectedOptions).map(option => option.value).sort();
                    } else if (control.type === 'number' && value !== '' && Number.isFinite(Number(value))) {
                        value = Number(value);
                    }
                    return [control.name || control.id || control.type, value, control.validity.badInput];
                });
        }

        function updateModalStack() {
            modalStack.forEach((entry, index) => {
                const active = index === modalStack.length - 1;
                entry.modal.inert = !active;
                entry.modal.setAttribute('aria-modal', String(active));
            });
        }

        function openModal(options) {
            const { title, content, size, headerActions = [], onClose } = options || {};
            const previousActiveElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const backdrop = document.createElement('div');
            backdrop.className = 'domus-modal-backdrop';
            backdrop.setAttribute('role', 'presentation');

            const modal = document.createElement('div');
            modal.className = 'domus-modal';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            if (size) {
                modal.classList.add(`domus-modal-${size}`);
            }

            const header = document.createElement('div');
            header.className = 'domus-modal-header';
            const heading = document.createElement('h3');
            heading.textContent = title || '';
            const headingId = 'domus-modal-title-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            heading.id = headingId;
            modal.setAttribute('aria-labelledby', headingId);
            const actionsEl = document.createElement('div');
            actionsEl.className = 'domus-modal-header-actions';
            (headerActions || []).forEach(action => {
                if (!action) return;
                if (typeof action === 'string') {
                    const wrapper = document.createElement('div');
                    wrapper.innerHTML = action;
                    actionsEl.appendChild(wrapper);
                    return;
                }
                if (action instanceof Node) {
                    actionsEl.appendChild(action);
                }
            });
            const closeBtn = document.createElement('button');
            closeBtn.type = 'button';
            closeBtn.className = 'domus-modal-close domus-icon-only-button';
            closeBtn.setAttribute('aria-label', t('domus', 'Close modal'));
            closeBtn.innerHTML = '&times;';
            if (options.description) {
                const titleGroup = document.createElement('div');
                titleGroup.className = 'domus-modal-title-group';
                const description = document.createElement('p');
                description.id = headingId + '-description';
                description.textContent = options.description;
                modal.setAttribute('aria-describedby', description.id);
                titleGroup.append(heading, description);
                header.appendChild(titleGroup);
            } else {
                header.appendChild(heading);
            }
            header.appendChild(actionsEl);
            header.appendChild(closeBtn);

            const body = document.createElement('div');
            body.className = 'domus-modal-body';
            if (typeof content === 'string') {
                body.innerHTML = content;
            } else if (content instanceof Node) {
                body.appendChild(content);
            }

            modal.appendChild(header);
            modal.appendChild(body);
            const footer = document.createElement('div');
            footer.className = 'domus-modal-footer';
            modal.appendChild(footer);

            // Preserve native submission/validation after moving actions out of a form.
            // Dynamic workflows call this after replacing their body content.
            function refreshFooter() {
                const actions = body.querySelector('.domus-modal-footer, .domus-form-actions');
                footer.replaceChildren();
                if (actions) {
                    actions.querySelectorAll('button, input, select, textarea').forEach(control => {
                        const form = control.form;
                        if (form && !control.hasAttribute('form')) {
                            if (!form.id) form.id = headingId + '-form';
                            control.setAttribute('form', form.id);
                        }
                    });
                    actions.classList.remove('domus-modal-footer', 'domus-form-actions');
                    actions.classList.add('domus-modal-actions');
                    footer.appendChild(actions);
                } else {
                    const closeButton = document.createElement('button');
                    closeButton.type = 'button';
                    closeButton.textContent = t('domus', 'Close');
                    closeButton.addEventListener('click', requestClose);
                    footer.appendChild(closeButton);
                }
            }
            refreshFooter();
            backdrop.appendChild(modal);
            document.body.appendChild(backdrop);

            let closed = false;
            let readState = null;
            let initialState;
            let discardPending = false;
            let discardModal = null;
            const stackEntry = { modal };
            modalStack.push(stackEntry);
            updateModalStack();

            // Call after applying defaults and mounting widgets. Custom readers cover
            // values held outside native controls and normalize dynamic form rows.
            function protectChanges(getState = () => getFormState(modal)) {
                readState = getState;
                initialState = JSON.stringify(readState());
            }

            function requestClose(reason) {
                const closeReason = typeof reason === 'string' ? reason : 'close';
                if (closed || discardPending || modalStack[modalStack.length - 1] !== stackEntry) {
                    return;
                }
                if (!readState || JSON.stringify(readState()) === initialState) {
                    closeModal(closeReason);
                    return;
                }
                discardPending = true;
                confirmAction({
                    title: t('domus', 'Discard changes?'),
                    message: t('domus', 'Your unsaved changes will be lost.'),
                    confirmLabel: t('domus', 'Discard changes'),
                    cancelLabel: t('domus', 'Keep editing'),
                    onOpen: confirmation => { discardModal = confirmation; }
                }).then(discard => {
                    discardPending = false;
                    discardModal = null;
                    if (discard) {
                        closeModal(closeReason);
                    }
                });
            }

            // Completion path for successful saves, deletes and workflow transitions.
            // User dismissal must use requestClose instead.
            function closeModal(reason = 'close') {
                if (closed) {
                    return;
                }
                closed = true;
                // A save may finish while its discard confirmation is open.
                discardModal?.close();
                const wasTopModal = modalStack[modalStack.length - 1] === stackEntry;
                modalStack.splice(modalStack.indexOf(stackEntry), 1);
                updateModalStack();
                document.removeEventListener('keydown', onKeyDown);
                backdrop.remove();
                if (wasTopModal) {
                    if (previousActiveElement && document.body.contains(previousActiveElement) && !previousActiveElement.closest('[inert]')) {
                        previousActiveElement.focus({preventScroll: true});
                    } else {
                        modalStack[modalStack.length - 1]?.modal.focus();
                    }
                }
                if (typeof onClose === 'function') {
                    onClose(typeof reason === 'string' ? reason : 'close');
                }
            }

            function getFocusableElements(root = modal) {
                const selector = [
                    'a[href]',
                    'button:not([disabled])',
                    'textarea:not([disabled])',
                    'input:not([type="hidden"]):not([disabled])',
                    'select:not([disabled])',
                    '[tabindex]:not([tabindex="-1"])'
                ].join(',');
                return Array.from(root.querySelectorAll(selector)).filter(el =>
                    el instanceof HTMLElement &&
                    !el.hasAttribute('disabled') &&
                    el.getAttribute('aria-hidden') !== 'true' &&
                    (el.offsetWidth > 0 || el.offsetHeight > 0 || el === document.activeElement)
                );
            }

            function onKeyDown(event) {
                if (event.defaultPrevented || modalStack[modalStack.length - 1] !== stackEntry) {
                    return;
                }
                // Let a Nextcloud picker above this modal own its keyboard events.
                const activeDialog = event.target instanceof Element ? event.target.closest('[role="dialog"]') : null;
                if (activeDialog && activeDialog !== modal) {
                    return;
                }
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    requestClose('escape');
                    return;
                }
                if (event.key !== 'Tab') {
                    return;
                }
                const focusableElements = getFocusableElements();
                if (!focusableElements.length) {
                    event.preventDefault();
                    modal.focus();
                    return;
                }
                const first = focusableElements[0];
                const last = focusableElements[focusableElements.length - 1];
                const active = document.activeElement;
                if (!modal.contains(active)) {
                    event.preventDefault();
                    (event.shiftKey ? last : first).focus();
                    return;
                }
                if (event.shiftKey && active === first) {
                    event.preventDefault();
                    last.focus();
                    return;
                }
                if (!event.shiftKey && active === last) {
                    event.preventDefault();
                    first.focus();
                }
            }

            document.addEventListener('keydown', onKeyDown);
            closeBtn.addEventListener('click', requestClose);
            let backdropPress = false;
            let backdropRelease = false;
            backdrop.addEventListener('pointerdown', event => {
                backdropPress = event.target === backdrop && event.button === 0;
                backdropRelease = false;
            });
            backdrop.addEventListener('pointerup', event => {
                backdropRelease = backdropPress && event.target === backdrop;
            });
            backdrop.addEventListener('pointercancel', () => {
                backdropPress = false;
                backdropRelease = false;
            });
            backdrop.addEventListener('click', function(e) {
                // A selection dragged out of the dialog also produces a backdrop click.
                const dismiss = backdropPress && backdropRelease && e.target === backdrop;
                backdropPress = false;
                backdropRelease = false;
                if (dismiss) {
                    requestClose('backdrop');
                }
            });

            modal.setAttribute('tabindex', '-1');
            const bodyFocusableElements = [...getFocusableElements(body), ...getFocusableElements(footer)];
            if (bodyFocusableElements.length) {
                const autofocusTarget = bodyFocusableElements.find(el => el.hasAttribute('autofocus'));
                (autofocusTarget || bodyFocusableElements[0]).focus();
            } else {
                modal.focus();
            }

            return { modalEl: modal, close: closeModal, requestClose, protectChanges, refreshFooter };
        }

        function confirmAction(options = {}) {
            const title = options.title || t('domus', 'Please confirm');
            const message = options.message || '';
            const confirmLabel = options.confirmLabel || t('domus', 'Yes');
            const cancelLabel = options.cancelLabel || t('domus', 'Cancel');
            const confirmClassName = options.confirmClassName || 'primary';
            const content = document.createElement('div');
            if (message) {
                const paragraph = document.createElement('p');
                paragraph.className = 'domus-modal-message';
                paragraph.textContent = message;
                content.appendChild(paragraph);
            }

            const footer = document.createElement('div');
            footer.className = 'domus-modal-footer';
            const cancelButton = document.createElement('button');
            cancelButton.type = 'button';
            cancelButton.textContent = cancelLabel;
            const confirmButton = document.createElement('button');
            confirmButton.type = 'button';
            confirmButton.textContent = confirmLabel;
            if (confirmClassName) {
                confirmButton.className = confirmClassName;
            }
            footer.appendChild(cancelButton);
            footer.appendChild(confirmButton);
            content.appendChild(footer);

            return new Promise(resolve => {
                let resolved = false;
                let modal;
                const finish = result => {
                    if (resolved) {
                        return;
                    }
                    resolved = true;
                    modal?.close();
                    resolve(result);
                };
                modal = openModal({
                    title,
                    content,
                    onClose: () => finish(false)
                });
                options.onOpen?.(modal);
                cancelButton.addEventListener('click', () => finish(false));
                confirmButton.addEventListener('click', () => finish(true));
            });
        }

        function buildHeroMetaLine(iconClass, value) {
            const normalizedValue = value === undefined || value === null || value === '' ? '—' : String(value);
            return '<div class="domus-hero-meta-line">' +
                '<span class="domus-icon ' + Domus.Utils.escapeHtml(iconClass) + '" aria-hidden="true"></span>' +
                '<span>' + Domus.Utils.escapeHtml(normalizedValue) + '</span>' +
                '</div>';
        }

        function buildDetailHero({ indicator, title, kicker = '', badges = '', meta = '', actions = '', status = '' }) {
            return '<div class="domus-detail-hero"><div class="domus-hero-content">' +
                indicator + '<div class="domus-hero-main">' +
                (kicker ? '<div class="domus-hero-kicker">' + Domus.Utils.escapeHtml(kicker) + '</div>' : '') +
                '<div class="domus-hero-main-top"><div class="domus-hero-heading-group">' +
                '<div class="domus-hero-heading-row"><h2>' + Domus.Utils.escapeHtml(title || '') + '</h2>' + badges + '</div>' +
                (meta ? '<div class="domus-hero-meta-stack">' + meta + '</div>' : '') +
                '</div><div class="domus-hero-actions">' +
                (actions ? '<div class="domus-hero-actions-row domus-hero-actions-standard">' + actions + '</div>' : '') +
                (status ? '<div class="domus-hero-actions-status">' + status + '</div>' : '') +
                '</div></div></div></div></div>';
        }

        function createIconSpan(iconClass) {
            const icon = document.createElement('span');
            icon.className = ['domus-icon', iconClass].filter(Boolean).join(' ');
            icon.setAttribute('aria-hidden', 'true');
            return icon;
        }

        function createIconButton(iconClass, label, options = {}) {
            const btn = document.createElement('button');
            const classes = ['domus-icon-only-button'];
            if (options.className) {
                classes.push(options.className);
            }
            btn.className = classes.join(' ');
            btn.type = options.type || 'button';
            if (options.id) {
                btn.id = options.id;
            }
            if (label) {
                btn.setAttribute('aria-label', label);
                btn.title = options.title || label;
            }
            if (options.dataset) {
                Object.entries(options.dataset).forEach(([key, value]) => {
                    if (value !== undefined && value !== null) {
                        btn.dataset[key] = value;
                    }
                });
            }

            btn.appendChild(createIconSpan(iconClass));

            const hiddenLabel = document.createElement('span');
            hiddenLabel.className = 'domus-visually-hidden';
            hiddenLabel.textContent = label || '';
            btn.appendChild(hiddenLabel);

            if (typeof options.onClick === 'function') {
                btn.addEventListener('click', options.onClick);
            }

            Domus.Access?.button(btn, options.permission);
            return btn;
        }

        function createIconLabelButton(iconClass, label, options = {}) {
            const btn = document.createElement('button');
            const classes = [];
            if (options.className) {
                classes.push(options.className);
            }
            btn.className = classes.join(' ');
            btn.type = options.type || 'button';
            if (options.id) {
                btn.id = options.id;
            }
            if (label) {
                btn.setAttribute('aria-label', label);
                btn.title = options.title || label;
            }
            if (options.dataset) {
                Object.entries(options.dataset).forEach(([key, value]) => {
                    if (value !== undefined && value !== null) {
                        btn.dataset[key] = value;
                    }
                });
            }

            btn.appendChild(createIconSpan(iconClass));
            const text = document.createElement('span');
            text.className = 'domus-button-label';
            text.textContent = label || '';
            btn.appendChild(text);

            if (typeof options.onClick === 'function') {
                btn.addEventListener('click', options.onClick);
            }

            Domus.Access?.button(btn, options.permission);
            return btn;
        }

        function buildIconButton(iconClass, label, options = {}) {
            return createIconButton(iconClass, label, options).outerHTML;
        }

        function buildIconLabelButton(iconClass, label, options = {}) {
            return createIconLabelButton(iconClass, label, options).outerHTML;
        }

        function buildQuickActionCard(action) {
            const disabled = action.disabled === true || (action.permission && !Domus.Access.can(action.permission));
            const prominent = action.prominent === true;
            const cardClassName = 'domus-dashboard-quick-card' +
                (disabled ? ' domus-dashboard-quick-card-disabled' : '') +
                (prominent ? ' domus-dashboard-quick-card-prominent' : '') +
                (action.compact ? ' domus-quick-action-card-compact' : '') +
                (action.className ? ' ' + action.className : '');
            const disabledAttr = disabled ? ' disabled' : '';
            const datasetAttrs = Object.entries(action.dataset || {}).map(([key, value]) =>
                ' data-' + Domus.Utils.escapeHtml(key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())) + '="' + Domus.Utils.escapeHtml(String(value)) + '"'
            ).join('');

            return '<button type="button" class="' + Domus.Utils.escapeHtml(cardClassName) + '" id="' + Domus.Utils.escapeHtml(action.id) + '"' + disabledAttr + datasetAttrs + ' aria-label="' + Domus.Utils.escapeHtml(action.title) + '">' +
                '<span class="domus-dashboard-quick-card-main">' +
                '<span class="domus-dashboard-quick-card-icon-wrap">' +
                '<span class="domus-icon ' + Domus.Utils.escapeHtml(action.iconClass) + ' domus-dashboard-quick-card-icon" aria-hidden="true"></span>' +
                '</span>' +
                '<span class="domus-dashboard-quick-card-copy">' +
                '<span class="domus-dashboard-quick-card-title">' + Domus.Utils.escapeHtml(action.title) + '</span>' +
                (!action.compact && action.copy ? '<span class="domus-dashboard-quick-card-subtitle">' + Domus.Utils.escapeHtml(action.copy) + '</span>' : '') +
                '</span>' +
                '</span>' +
                '</button>';
        }

        function buildActionMenu(actions, options = {}) {
            actions = (actions || []).filter(action => typeof action === 'string' && action.trim() !== '');
            if (actions.length === 0) {
                return '';
            }
            if (actions.length === 1) {
                const template = document.createElement('template');
                template.innerHTML = actions[0];
                template.content.querySelectorAll('.domus-action-menu-item').forEach(action => {
                    action.classList.remove('domus-action-menu-item');
                    action.classList.add('domus-icon-only-link');
                    action.querySelectorAll('.domus-button-label').forEach(label => label.remove());
                });
                return template.innerHTML;
            }
            const label = options.label || t('domus', 'More actions');
            const ariaLabel = options.ariaLabel || t('domus', 'More actions');
            const buttonLabel = options.buttonLabel || `${label}`;
            const menuId = options.id || ('domus-action-menu-' + Math.random().toString(36).slice(2));
            const panelId = menuId + '-panel';
            return '<div class="domus-action-menu" id="' + Domus.Utils.escapeHtml(menuId) + '">' +
                '<button type="button" class="domus-action-menu-toggle" aria-controls="' + Domus.Utils.escapeHtml(panelId) + '" aria-expanded="false" aria-label="' + Domus.Utils.escapeHtml(ariaLabel) + '">' +
                Domus.Utils.escapeHtml(buttonLabel) +
                '</button>' +
                '<div class="domus-action-menu-panel" id="' + Domus.Utils.escapeHtml(panelId) + '">' + actions.join('') + '</div>' +
                '</div>';
        }

        function buildCompletionIndicator(label, completed, total, options = {}) {
            const container = document.createElement('div');
            const classes = ['domus-completion-indicator'];
            if (options.className) {
                classes.push(options.className);
            }
            container.className = classes.join(' ');

            const safeTotal = Number.isFinite(Number(total)) ? Number(total) : 0;
            const safeCompleted = Number.isFinite(Number(completed)) ? Number(completed) : 0;
            const clampedCompleted = safeTotal > 0 ? Math.max(0, Math.min(safeCompleted, safeTotal)) : Math.max(0, safeCompleted);
            const progress = safeTotal > 0 ? Math.round((clampedCompleted / safeTotal) * 100) : 0;
            const showLabel = options.showLabel !== false;
            const showCount = options.showCount !== false;
            const labelText = label || '';
            const labelTitle = options.title || (labelText ? t('domus', '{label} ({completed}/{total})', {
                label: labelText,
                completed: clampedCompleted,
                total: safeTotal
            }) : '');

            if (showLabel) {
                const labelBtn = document.createElement('a');
                labelBtn.href = '#';
                labelBtn.setAttribute('role', 'button');
                labelBtn.className = 'domus-completion-label';
                if (options.id) {
                    labelBtn.id = options.id;
                }
                labelBtn.textContent = labelText;
                if (labelTitle) {
                    labelBtn.setAttribute('aria-label', labelTitle);
                    labelBtn.title = labelTitle;
                }
                container.appendChild(labelBtn);
            }

            const circle = document.createElement('div');
            circle.className = 'domus-completion-circle';
            circle.style.setProperty('--domus-completion-progress', `${progress}%`);
            if (labelTitle) {
                circle.setAttribute('aria-label', labelTitle);
                circle.title = labelTitle;
            }

            if (showCount) {
                const count = document.createElement('span');
                count.className = 'domus-completion-count';
                count.textContent = String(clampedCompleted);
                circle.appendChild(count);
            }
            container.appendChild(circle);

            return container.outerHTML;
        }

        function getDefaultEmptyStateMessage() {
            return t('domus', 'No entries available.');
        }

        function buildEmptyStateAction(message, options = {}) {
            const resolvedMessage = message || getDefaultEmptyStateMessage();
            const iconClass = options.iconClass || 'domus-icon-info';
            const hasAction = Boolean(options.actionId) && (!options.permission || Domus.Access.can(options.permission));
            const element = document.createElement('div');
            const classes = ['domus-empty-state-action'];
            if (options.className) {
                classes.push(options.className);
            }
            if (!hasAction) {
                classes.push('domus-empty-state-static');
            }
            element.className = classes.join(' ');
            if (hasAction) {
                element.id = options.actionId;
                element.setAttribute('role', 'button');
                element.setAttribute('tabindex', '0');
            }
            element.setAttribute('aria-label', resolvedMessage);
            element.title = resolvedMessage;

            element.appendChild(createIconSpan(iconClass));
            const text = document.createElement('span');
            text.className = 'domus-empty-state-text';
            const headSpan = document.createElement('span');
            headSpan.className = 'domus-empty-state-head';
            headSpan.textContent = resolvedMessage;
            text.appendChild(headSpan);
            element.appendChild(text);

            return '<div class="domus-empty-state">' + element.outerHTML + '</div>';
        }

        function buildScopeAddButton(iconClass, label, options = {}) {
            const btn = document.createElement('button');
            const classes = ['domus-scope-add-button'];
            if (options.className) {
                classes.push(options.className);
            }
            btn.className = classes.join(' ');
            btn.type = options.type || 'button';
            if (options.id) {
                btn.id = options.id;
            }
            if (label) {
                btn.setAttribute('aria-label', label);
                btn.title = options.title || label;
            }
            if (options.dataset) {
                Object.entries(options.dataset).forEach(([key, value]) => {
                    if (value !== undefined && value !== null) {
                        btn.dataset[key] = value;
                    }
                });
            }

            btn.appendChild(createIconSpan(iconClass));
            btn.appendChild(createIconSpan('domus-icon-add'));

            const hiddenLabel = document.createElement('span');
            hiddenLabel.className = 'domus-visually-hidden';
            hiddenLabel.textContent = label || '';
            btn.appendChild(hiddenLabel);

            if (typeof options.onClick === 'function') {
                btn.addEventListener('click', options.onClick);
            }

            Domus.Access?.button(btn, options.permission);
            return btn.outerHTML;
        }

        function buildModalAction(label, onClick, iconClass = 'domus-icon-edit') {
            const btn = createIconButton(iconClass, label, { className: 'domus-modal-action' });
            if (typeof onClick === 'function') {
                btn.addEventListener('click', onClick);
            }
            return btn;
        }

        function getEntityImageUrl(entityType, entity = {}) {
            const defaultFile = entityType === 'property' ? 'property-default-cover.svg' : 'unit-default-cover.svg';
            return entity.resolvedImageUrl
                || entity.imageUrl
                || (typeof OC !== 'undefined' && typeof OC.imagePath === 'function' ? OC.imagePath('domus', defaultFile) : '');
        }

        // Capture image errors for dynamically rendered entity lists and detail panels.
        document.addEventListener('error', event => {
            const image = event.target;
            if (image instanceof HTMLImageElement && image.parentElement?.classList.contains('domus-entity-image')) {
                image.hidden = true;
                image.parentElement.classList.add('domus-entity-image-missing');
                image.parentElement.setAttribute('role', 'img');
                image.parentElement.setAttribute('aria-label', image.alt || t('domus', 'Image unavailable'));
            }
        }, true);

        function buildEntityImage(entityType, entity = {}, options = {}) {
            const variant = options.variant || 'table';
            const alt = options.alt !== undefined
                ? options.alt
                : (entity.name || entity.label || entity.unitName || t('domus', 'Image'));
            const classes = ['domus-entity-image', `domus-entity-image-${variant}`];
            if (options.rounded) {
                classes.push('is-rounded');
            }
            if (options.className) {
                classes.push(options.className);
            }

            return '<span class="' + Domus.Utils.escapeHtml(classes.join(' ')) + '">' +
                '<img src="' + Domus.Utils.escapeHtml(options.url || getEntityImageUrl(entityType, entity)) + '" alt="' + Domus.Utils.escapeHtml(alt) + '">' +
                '</span>';
        }

        function buildOverviewList(items, options = {}) {
            const wrapPanel = options.wrapPanel === true;
            const safeItems = items || [];
            let html = '<div class="domus-overview-list">';

            if (!safeItems.length) {
                html += buildEmptyStateAction(options.emptyMessage, {});
            } else {
                safeItems.forEach(item => {
                    const classes = ['domus-overview-card'];
                    if (item.className) {
                        classes.push(item.className);
                    }

                    let dataAttrs = '';
                    if (item.dataset) {
                        Object.keys(item.dataset).forEach(key => {
                            const value = item.dataset[key];
                            if (value === undefined || value === null) {
                                return;
                            }
                            dataAttrs += ' data-' + Domus.Utils.escapeHtml(key) + '="' + Domus.Utils.escapeHtml(String(value)) + '"';
                        });
                    }

                    const isInteractive = Boolean(item.dataset?.navigate || item.dataset?.bookingId);
                    const interactiveAttrs = isInteractive ? ' tabindex="0" role="button"' : '';
                    const imageHtml = item.imageHtml
                        ? '<div class="domus-overview-media">' + item.imageHtml + '</div>'
                        : '';
                    const kickerHtml = item.kicker ? '<div class="domus-overview-kicker">' + item.kicker + '</div>' : '';
                    const titleHtml = '<h3 class="domus-overview-title">' + (item.title || '') + '</h3>';
                    const subtitleHtml = item.subtitle ? '<div class="domus-overview-subtitle">' + item.subtitle + '</div>' : '';
                    const identityHtml = '<div class="domus-overview-identity">' +
                        kickerHtml +
                        titleHtml +
                        subtitleHtml +
                        (item.footerHtml ? '<div class="domus-overview-footer">' + item.footerHtml + '</div>' : '') +
                        '</div>';
                    const metaTitleHtml = item.metaTitle ? '<div class="domus-overview-meta-label">' + Domus.Utils.escapeHtml(item.metaTitle) + '</div>' : '';
                    const metaBodyHtml = item.metaHtml ? '<div class="domus-overview-meta-value">' + item.metaHtml + '</div>' : '';
                    const metaHtml = (metaTitleHtml || metaBodyHtml || item.statusHtml || item.badgesHtml)
                        ? '<div class="domus-overview-meta">' +
                            metaTitleHtml +
                            metaBodyHtml +
                            (item.statusHtml ? '<div class="domus-overview-status">' + item.statusHtml + '</div>' : '') +
                            (item.badgesHtml ? '<div class="domus-overview-badges">' + item.badgesHtml + '</div>' : '') +
                            '</div>'
                        : '';
                    const statsHtml = (item.stats || []).length
                        ? '<div class="domus-overview-stats">' + (item.stats || []).map(stat =>
                            '<div class="domus-overview-column domus-overview-column-stat">' +
                            '<div class="domus-overview-stat-label">' + Domus.Utils.escapeHtml(stat.label || '') + '</div>' +
                            '<div class="domus-overview-stat-value">' + (stat.value || '') + '</div>' +
                            '</div>'
                        ).join('') + '</div>'
                        : '';
                    const navHtml = isInteractive
                        ? '<div class="domus-overview-nav" aria-hidden="true"><span class="domus-icon domus-icon-arrow-right domus-overview-nav-icon"></span></div>'
                        : '';

                    html += '<article class="' + Domus.Utils.escapeHtml(classes.join(' ')) + '"' + dataAttrs + interactiveAttrs + '>' +
                        imageHtml +
                        identityHtml +
                        metaHtml +
                        statsHtml +
                        navHtml +
                        '</article>';
                });
            }

            html += '</div>';
            if (!wrapPanel) {
                return html;
            }
            return '<div class="domus-panel domus-panel-overview">' + html + '</div>';
        }

        function normalizeCell(cell) {
            if (cell && typeof cell === 'object' && !Array.isArray(cell)) {
                const content = cell.content !== undefined ? cell.content : (cell.value !== undefined ? cell.value : '');
                const classes = [];
                if (cell.className) classes.push(cell.className);
                if (cell.alignRight) classes.push('domus-cell-number');
                return {
                    content,
                    classAttr: classes.length ? ' class="' + Domus.Utils.escapeHtml(classes.join(' ')) + '"' : ''
                };
            }

            return { content: cell, classAttr: '' };
        }

        function normalizeHeader(header) {
            if (header && typeof header === 'object' && !Array.isArray(header)) {
                const label = header.label !== undefined ? header.label : (header.content !== undefined ? header.content : '');
                const classes = [];
                if (header.className) classes.push(header.className);
                if (header.alignRight) classes.push('domus-cell-number');
                let dataAttrs = '';
                if (header.dataset) {
                    Object.keys(header.dataset).forEach(key => {
                        const value = header.dataset[key];
                        if (value === undefined || value === null) {
                            return;
                        }
                        dataAttrs += ' data-' + Domus.Utils.escapeHtml(key) + '="' + Domus.Utils.escapeHtml(String(value)) + '"';
                    });
                }
                return {
                    label,
                    isHtml: header.isHtml === true,
                    classAttr: classes.length ? ' class="' + Domus.Utils.escapeHtml(classes.join(' ')) + '"' : '',
                    dataAttrs,
                    titleAttr: header.title ? ' title="' + Domus.Utils.escapeHtml(header.title) + '"' : ''
                };
            }

            return { label: header, isHtml: false, classAttr: '', dataAttrs: '', titleAttr: '' };
        }

        function paginateArray(items, page, pageSize) {
            const safeItems = items || [];
            const safePageSize = Math.max(1, parseInt(pageSize, 10) || 20);
            const total = safeItems.length;
            const totalPages = Math.max(1, Math.ceil(total / safePageSize));
            const safePage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);
            const startIndex = (safePage - 1) * safePageSize;
            const endIndex = Math.min(startIndex + safePageSize, total);
            return {
                items: safeItems.slice(startIndex, endIndex),
                page: safePage,
                total,
                totalPages,
                startIndex,
                endIndex,
                pageSize: safePageSize
            };
        }

        function buildPagination(pageInfo, options = {}) {
            if (!pageInfo) {
                return '';
            }
            const pageSize = pageInfo.pageSize || options.pageSize || 20;
            if (!options.force && pageInfo.total <= pageSize) {
                return '';
            }
            const from = pageInfo.total === 0 ? 0 : pageInfo.startIndex + 1;
            const to = pageInfo.endIndex;
            const infoLabel = t('domus', 'Showing {from} - {to} of {total}', {
                from,
                to,
                total: pageInfo.total
            });
            const prevLabel = t('domus', 'Previous');
            const nextLabel = t('domus', 'Next');
            const prevDisabled = pageInfo.page <= 1 ? ' disabled' : '';
            const nextDisabled = pageInfo.page >= pageInfo.totalPages ? ' disabled' : '';
            const wrapperId = options.id ? ' id="' + Domus.Utils.escapeHtml(options.id) + '"' : '';
            const wrapperClass = options.className ? ' ' + Domus.Utils.escapeHtml(options.className) : '';
            return '<div class="domus-pagination' + wrapperClass + '"' + wrapperId + '>' +
                '<div class="domus-pagination-info">' + Domus.Utils.escapeHtml(infoLabel) + '</div>' +
                '<div class="domus-pagination-actions">' +
                '<button type="button" class="domus-ghost" data-domus-page="prev"' + prevDisabled + '>' +
                Domus.Utils.escapeHtml(prevLabel) +
                '</button>' +
                '<button type="button" class="domus-ghost" data-domus-page="next"' + nextDisabled + '>' +
                Domus.Utils.escapeHtml(nextLabel) +
                '</button>' +
                '</div>' +
                '</div>';
        }

        function bindPagination(root, options = {}) {
            const container = root || document;
            const currentPage = parseInt(options.currentPage, 10) || 1;
            const onPageChange = options.onPageChange;
            container.querySelectorAll('[data-domus-page]').forEach(button => {
                if (button.dataset.domusBound) {
                    return;
                }
                button.dataset.domusBound = 'true';
                button.addEventListener('click', () => {
                    if (button.disabled) {
                        return;
                    }
                    const action = button.getAttribute('data-domus-page');
                    let nextPage = currentPage;
                    if (action === 'prev') {
                        nextPage -= 1;
                    } else if (action === 'next') {
                        nextPage += 1;
                    } else {
                        const parsed = parseInt(action, 10);
                        if (!Number.isNaN(parsed)) {
                            nextPage = parsed;
                        }
                    }
                    if (typeof onPageChange === 'function') {
                        onPageChange(nextPage, action);
                    }
                });
            });
        }

        function buildTable(headers, rows, options = {}) {
            const wrapPanel = options.wrapPanel !== false;
            const showHeader = options.showHeader !== false;
            let html = '<table class="domus-table">';
            if (options.caption) {
                html += '<caption>' + Domus.Utils.escapeHtml(options.caption) + '</caption>';
            }
            if (showHeader) {
                html += '<thead><tr>' + headers.map(h => {
                    const { label, isHtml, classAttr, dataAttrs, titleAttr } = normalizeHeader(h);
                    return '<th scope="col"' + classAttr + dataAttrs + titleAttr + '>' + (isHtml ? label : Domus.Utils.escapeHtml(label)) + '</th>';
                }).join('') + '</tr></thead>';
            }
            html += '<tbody>';
            if (!rows || rows.length === 0) {
                if (options.emptyState !== false) {
                    html += '<tr><td colspan="' + headers.length + '">' + buildEmptyStateAction() + '</td></tr>';
                }
            } else {
                rows.forEach(row => {
                    const rowData = Array.isArray(row) ? { cells: row } : (row || {});
                    const cells = (rowData.cells || []).slice();
                    const destination = rowData.dataset?.navigate;
                    const args = rowData.dataset?.args;
                    if (destination && args !== undefined && args !== null && cells.length) {
                        const first = cells[0];
                        const content = typeof first === 'string' ? first : first?.content;
                        if (typeof content === 'string') {
                            const href = Domus.Router.url(destination, String(args).split(','));
                            let linkedContent = content;
                            const template = document.createElement('template');
                            template.innerHTML = content;
                            const name = template.content.querySelector('span.domus-partner-name');
                            if (name) {
                                const link = document.createElement('a');
                                link.className = 'domus-link domus-partner-name domus-table-action-link';
                                link.setAttribute('data-domus-row-link', '');
                                link.href = href;
                                link.innerHTML = name.innerHTML;
                                name.replaceWith(link);
                                linkedContent = template.innerHTML;
                            } else if (!/<(?:a|button|input|select|textarea)\b/i.test(content)) {
                                linkedContent = '<a class="domus-table-action-link" data-domus-row-link href="' +
                                    Domus.Utils.escapeHtml(href) + '">' + content + '</a>';
                            }
                            cells[0] = typeof first === 'string' ? linkedContent : { ...first, content: linkedContent };
                        }
                    }
                    const interactiveRow = rowData.dataset && ['navigate', 'booking-id', 'actionLogId', 'action-log-id', 'task-detail', 'distid', 'stat-year']
                        .some(key => rowData.dataset[key] !== undefined && rowData.dataset[key] !== null);
                    let dataAttrs = '';
                    if (rowData.dataset) {
                        Object.keys(rowData.dataset).forEach(key => {
                            const value = rowData.dataset[key];
                            if (value === undefined || value === null) return;
                            dataAttrs += ' data-' + Domus.Utils.escapeHtml(key) + '="' + Domus.Utils.escapeHtml(String(value)) + '"';
                        });
                    }
                    let primaryActionFound = false;
                    const renderedCells = cells.map(cell => {
                        const { content, classAttr } = normalizeCell(cell);
                        const tag = cell && typeof cell === 'object' && cell.rowHeader ? 'th scope="row"' : 'td';
                        let cellContent = content;
                        if (!primaryActionFound && typeof cellContent === 'string' && /<(?:a|button)\b/i.test(cellContent)) {
                            const template = document.createElement('template');
                            template.innerHTML = cellContent;
                            const action = template.content.querySelector('a:not(.domus-icon-only-button), button:not(.domus-icon-only-button)');
                            if (action) {
                                action.classList.add('domus-table-primary-action');
                                cellContent = template.innerHTML;
                                primaryActionFound = true;
                            }
                        }
                        return '<' + tag + classAttr + '>' + cellContent + '</' + (tag.startsWith('th') ? 'th' : 'td') + '>';
                    }).join('');
                    const rowClasses = [rowData.className, interactiveRow || primaryActionFound ? 'domus-table-row-action' : ''].filter(Boolean);
                    const classes = rowClasses.length ? ' class="' + Domus.Utils.escapeHtml(rowClasses.join(' ')) + '"' : '';
                    html += '<tr' + classes + dataAttrs + '>' + renderedCells + '</tr>';
                });
            }
            html += '</tbody>';
            if (options.footer) {
                html += '<tfoot><tr>' + options.footer.map(cell => {
                    const { content, classAttr } = normalizeCell(cell);
                    const tag = cell && typeof cell === 'object' && cell.rowHeader ? 'th scope="row"' : 'td';
                    return '<' + tag + classAttr + '>' + content + '</' + (tag.startsWith('th') ? 'th' : 'td') + '>';
                }).join('') + '</tr></tfoot>';
            }
            html += '</table>';
            if (!wrapPanel) {
                return html;
            }
            return '<div class="domus-panel domus-panel-table">' + html + '</div>';
        }

        function bindRowNavigation() {
            document.querySelectorAll('table.domus-table tr[data-navigate], table.domus-table tr[data-booking-id], table.domus-table tr[data-action-log-id], table.domus-table tr[data-actionLogId], .domus-overview-card[data-navigate], .domus-overview-card[data-booking-id]').forEach(row => {
                if (row.dataset.domusNavigationBound) {
                    return;
                }
                row.dataset.domusNavigationBound = 'true';

                const handleActivate = (e) => {
                    const actionLogId = row.dataset.actionLogId || row.getAttribute('data-action-log-id') || row.getAttribute('data-actionLogId');
                    const bookingId = row.getAttribute('data-booking-id');
                    const target = row.getAttribute('data-navigate');
                    const argsRaw = row.getAttribute('data-args') || '';
                    if (!actionLogId && !bookingId && !target) {
                        return;
                    }
                    if (e && (e.target.closest('a') || e.target.closest('button') || e.target.closest('input') || e.target.closest('select') || e.target.closest('textarea'))) {
                        return;
                    }
                    if (actionLogId) {
                        Domus.ActionLog?.openEntryModal?.(actionLogId);
                        return;
                    }
                    if (bookingId) {
                        Domus.Bookings.openEditModal(bookingId, {
                            refreshView: row.getAttribute('data-refresh-view'),
                            refreshId: row.getAttribute('data-refresh-id')
                        });
                        return;
                    }
                    const args = argsRaw ? argsRaw.split(',').filter(Boolean) : [];
                    Domus.Router.navigate(target, args);
                };

                row.addEventListener('click', handleActivate);
                row.querySelectorAll('a[data-domus-row-link], button[data-domus-row-action="booking"]').forEach(control => {
                    control.addEventListener('click', event => {
                        if (control.matches('a[data-domus-row-link]')) {
                            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                                return;
                            }
                            event.preventDefault();
                            const args = (row.getAttribute('data-args') || '').split(',').filter(Boolean);
                            Domus.Router.navigate(row.getAttribute('data-navigate'), args);
                        } else {
                            Domus.Bookings.openEditModal(row.getAttribute('data-booking-id'), {
                                refreshView: row.getAttribute('data-refresh-view'),
                                refreshId: row.getAttribute('data-refresh-id')
                            });
                        }
                    });
                });
                if (!row.matches('tr')) {
                    row.addEventListener('keydown', function(e) {
                        if ((e.key !== 'Enter' && e.key !== ' ') || e.target !== row) {
                            return;
                        }
                        e.preventDefault();
                        handleActivate(e);
                    });
                }
            });
        }

        function closeActionMenus(restoreFocus = false) {
            document.querySelectorAll('.domus-action-menu.is-open').forEach(menu => {
                const containsFocus = menu.contains(document.activeElement);
                menu.classList.remove('is-open');
                const toggle = menu.querySelector('.domus-action-menu-toggle');
                if (toggle) {
                    toggle.setAttribute('aria-expanded', 'false');
                    if (restoreFocus && containsFocus) {
                        toggle.focus();
                    }
                }
            });
        }

        function bindActionMenus() {
            document.querySelectorAll('.domus-action-menu').forEach(menu => {
                const toggle = menu.querySelector('.domus-action-menu-toggle');
                if (toggle && !toggle.dataset.domusBound) {
                    toggle.dataset.domusBound = 'true';
                    toggle.addEventListener('click', event => {
                        event.preventDefault();
                        event.stopPropagation();
                        const isOpen = menu.classList.contains('is-open');
                        closeActionMenus();
                        if (!isOpen) {
                            menu.classList.add('is-open');
                            toggle.setAttribute('aria-expanded', 'true');
                        }
                    });
                }
                menu.querySelectorAll('.domus-action-menu-item').forEach(item => {
                    if (!item.dataset.domusBound) {
                        item.dataset.domusBound = 'true';
                        item.addEventListener('click', () => {
                            closeActionMenus();
                        });
                    }
                });
            });

            if (!actionMenuHandlersBound) {
                document.addEventListener('click', event => {
                    if (!event.target.closest('.domus-action-menu')) {
                        closeActionMenus();
                    }
                });
                document.addEventListener('keydown', event => {
                    if (event.key === 'Escape') {
                        closeActionMenus(true);
                    }
                });
                actionMenuHandlersBound = true;
            }
        }

        function buildCollapsible(content, options = {}) {
            const collapsed = options.collapsed !== false;
            const showLabel = options.showLabel || t('domus', 'Show');
            const hideLabel = options.hideLabel || t('domus', 'Hide');
            const id = options.id || ('domus-collapsible-' + Math.random().toString(36).slice(2));

            return '<div class="domus-collapsible" data-collapsible id="' + Domus.Utils.escapeHtml(id) + '">' +
                '<button type="button" class="domus-collapsible-toggle" data-target="' + Domus.Utils.escapeHtml(id) + '" data-show-label="' + Domus.Utils.escapeHtml(showLabel) + '" data-hide-label="' + Domus.Utils.escapeHtml(hideLabel) + '" aria-expanded="' + (!collapsed) + '">' + Domus.Utils.escapeHtml(collapsed ? showLabel : hideLabel) + '</button>' +
                '<div class="domus-collapsible-body"' + (collapsed ? ' hidden' : '') + '>' + content + '</div>' +
                '</div>';
        }

        function createFileDropZone(options = {}) {
            const container = document.createElement('div');
            container.className = 'domus-dropzone';
            container.tabIndex = 0;
            container.setAttribute('role', 'button');
            container.setAttribute('aria-label', options.label || t('domus', 'Select a file'));

            const input = document.createElement('input');
            input.type = 'file';
            input.name = options.name || 'file';
            input.required = options.required === true;
            input.accept = options.accept || '';
            input.className = 'domus-dropzone-input';

            const area = document.createElement('div');
            area.className = 'domus-dropzone-area';
            area.setAttribute('role', 'button');
            area.setAttribute('tabindex', '0');
            area.innerHTML = '<strong>' + Domus.Utils.escapeHtml(options.label || t('domus', 'Drop a file here or click to select one')) + '</strong>';

            const fileName = document.createElement('div');
            fileName.className = 'domus-dropzone-filename muted';
            fileName.textContent = options.placeholder || t('domus', 'No file selected');

            const inputId = 'domus-dropzone-input-' + Math.random().toString(36).slice(2);
            input.id = inputId;

            const label = document.createElement('label');
            label.className = 'domus-dropzone-label';
            label.setAttribute('for', inputId);
            label.appendChild(area);
            label.appendChild(fileName);

            container.appendChild(input);
            if (options.action) {
                const content = document.createElement('div');
                content.className = 'domus-dropzone-content';
                const icon = document.createElement('span');
                icon.className = 'domus-icon domus-icon-upload domus-dropzone-icon';
                const heading = document.createElement('strong');
                heading.textContent = options.label;
                content.append(icon, heading, options.action, fileName);
                container.appendChild(content);
            } else {
                container.appendChild(label);
            }

            function updateFileName(file) {
                fileName.textContent = file ? file.name : (options.placeholder || t('domus', 'No file selected'));
            }

            function handleFiles(files) {
                if (!files || !files.length) {
                    input.value = '';
                    updateFileName(null);
                    if (typeof options.onFileSelected === 'function') {
                        options.onFileSelected(null);
                    }
                    return;
                }
                const dt = new DataTransfer();
                dt.items.add(files[0]);
                input.files = dt.files;
                updateFileName(files[0]);
                if (typeof options.onFileSelected === 'function') {
                    options.onFileSelected(files[0]);
                }
            }

            let isChoosing = false;
            const triggerSelect = (e) => {
                if (input.disabled || (e?.target !== container && e?.target.closest('button, input, select, textarea, a'))) return;
                if (e?.type === 'keydown') {
                    e.preventDefault();
                }
                if (isChoosing) return;
                isChoosing = true;
                try {
                    if (typeof input.showPicker === 'function') {
                        input.showPicker();
                    } else {
                        input.click();
                    }
                } catch (error) {
                    console.warn('[Domus] Dropzone input click failed', error);
                }
                setTimeout(() => { isChoosing = false; }, 300);
            };
            container.addEventListener('click', triggerSelect);
            area.addEventListener('click', triggerSelect);
            fileName.addEventListener('click', triggerSelect);
            container.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    triggerSelect(e);
                }
            });

            const preventAndHighlight = (e) => {
                e.preventDefault();
                e.stopPropagation();
                container.classList.add('domus-dropzone-hover');
            };
            const clearHighlight = (e) => {
                e.preventDefault();
                e.stopPropagation();
                container.classList.remove('domus-dropzone-hover');
            };

            ['dragover', 'dragenter'].forEach(evt => {
                area.addEventListener(evt, preventAndHighlight);
                container.addEventListener(evt, preventAndHighlight);
            });
            ['dragleave', 'dragend'].forEach(evt => {
                area.addEventListener(evt, clearHighlight);
                container.addEventListener(evt, clearHighlight);
            });
            ['drop'].forEach(evt => {
                area.addEventListener(evt, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    container.classList.remove('domus-dropzone-hover');
                    handleFiles(e.dataTransfer.files);
                });
                container.addEventListener(evt, (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    container.classList.remove('domus-dropzone-hover');
                    handleFiles(e.dataTransfer.files);
                });
            });
            input.addEventListener('change', () => handleFiles(input.files));

            return {
                element: container,
                input,
                setFileName: name => { fileName.textContent = name || options.placeholder || t('domus', 'No file selected'); },
                setFile: handleFiles,
                reset: () => handleFiles(null),
                focus: () => container.focus && container.focus(),
            };
        }

        function bindCollapsibles() {
            document.querySelectorAll('[data-collapsible] .domus-collapsible-toggle').forEach(btn => {
                btn.addEventListener('click', function() {
                    const targetId = this.getAttribute('data-target');
                    const body = targetId ? document.querySelector('#' + CSS.escape(targetId) + ' .domus-collapsible-body') : null;
                    if (!body) return;
                    const showLabel = this.getAttribute('data-show-label') || t('domus', 'Show');
                    const hideLabel = this.getAttribute('data-hide-label') || t('domus', 'Hide');
                    const isHidden = body.hasAttribute('hidden');
                    if (isHidden) {
                        body.removeAttribute('hidden');
                        this.textContent = hideLabel;
                        this.setAttribute('aria-expanded', 'true');
                    } else {
                        body.setAttribute('hidden', '');
                        this.textContent = showLabel;
                        this.setAttribute('aria-expanded', 'false');
                    }
                });
            });
        }

        function buildBackButton(targetView, args) {
            const serializedArgs = (args || []).join(',');
            const link = document.createElement('a');
            link.className = 'domus-back-button';
            link.href = Domus.Router.url(targetView, args);
            link.dataset.back = targetView;
            link.dataset.backArgs = serializedArgs;
            link.textContent = '← ' + t('domus', 'Back');
            return link.outerHTML;
        }

        function buildSectionHeader(title, action) {
            const actions = (Array.isArray(action) ? action : [action]).filter(Boolean);
            const renderAction = (item) => {
                if (item.permission && !Domus.Access.can(item.permission)) return '';
                if (item.href) {
                    let attrs = ' href="' + Domus.Utils.escapeHtml(item.href) + '"';
                    if (item.id) {
                        attrs += ' id="' + Domus.Utils.escapeHtml(item.id) + '"';
                    }
                    if (item.target) {
                        attrs += ' target="' + Domus.Utils.escapeHtml(item.target) + '"';
                    }
                    if (item.rel) {
                        attrs += ' rel="' + Domus.Utils.escapeHtml(item.rel) + '"';
                    }
                    if (item.dataset) {
                        Object.keys(item.dataset).forEach(key => {
                            const value = item.dataset[key];
                            if (value === undefined || value === null || value === '') {
                                return;
                            }
                            attrs += ' data-' + Domus.Utils.escapeHtml(key) + '="' + Domus.Utils.escapeHtml(String(value)) + '"';
                        });
                    }
                    const className = item.className || 'domus-link domus-section-action-link';
                    const label = item.label || item.title || '';
                    const titleAttr = item.title || label;
                    return '<a class="' + Domus.Utils.escapeHtml(className) + '"' + attrs + ' title="' + Domus.Utils.escapeHtml(titleAttr) + '">' + Domus.Utils.escapeHtml(label) + '</a>';
                }

                if (item.iconClass) {
                    const label = item.label || item.title || t('domus', 'Add');
                    const button = createIconButton(item.iconClass, label, {
                        id: item.id,
                        dataset: item.dataset,
                        className: 'domus-section-action',
                        title: item.title || label
                    });
                    return button.outerHTML;
                }

                let attrs = '';
                if (item.id) {
                    attrs += ' id="' + Domus.Utils.escapeHtml(item.id) + '"';
                }
                if (item.dataset) {
                    Object.keys(item.dataset).forEach(key => {
                        const value = item.dataset[key];
                        if (value === undefined || value === null || value === '') {
                            return;
                        }
                        attrs += ' data-' + Domus.Utils.escapeHtml(key) + '="' + Domus.Utils.escapeHtml(String(value)) + '"';
                    });
                }
                const label = item.label || '+';
                    const titleAttr = item.title || t('domus', 'Add');
                    return '<button class="domus-section-action"' + attrs + ' title="' + Domus.Utils.escapeHtml(titleAttr) + '">' + Domus.Utils.escapeHtml(label) + '</button>';
            };
            const leftActionHtml = actions
                .filter(item => item.align === 'left')
                .map(renderAction)
                .join('');
            const rightActionHtml = actions
                .filter(item => item.align !== 'left')
                .map(renderAction)
                .join('');
            const leftActionWrapHtml = leftActionHtml
                ? '<div class="domus-section-header-leading-actions">' + leftActionHtml + '</div>'
                : '';
            const actionWrapHtml = rightActionHtml
                ? '<div class="domus-section-header-actions">' + rightActionHtml + '</div>'
                : '';

            return '<div class="domus-section-header"><h3>' + Domus.Utils.escapeHtml(title) + '</h3>' + leftActionWrapHtml + actionWrapHtml + '</div>';
        }

        function buildStatCards(cards) {
            if (!cards || !cards.length) {
                return '';
            }

            const items = cards.map(card => {
                const value = card.value === undefined || card.value === null
                    ? '—'
                    : (card.formatValue === false ? card.value : Domus.Utils.formatAmount(card.value));
                const hint = card.hint ? '<div class="domus-stat-hint">' + Domus.Utils.escapeHtml(card.hint) + '</div>' : '';
                const valueClass = card.valueClassName ? ' ' + Domus.Utils.escapeHtml(card.valueClassName) : '';
                return '<div class="domus-stat-card">' +
                    '<div class="domus-stat-label">' + Domus.Utils.escapeHtml(card.label || '') + '</div>' +
                    '<div class="domus-stat-value' + valueClass + '">' + Domus.Utils.escapeHtml(String(value)) + '</div>' +
                    hint +
                    '</div>';
            }).join('');

            return '<div class="domus-stat-grid">' + items + '</div>';
        }

        const kpiTypes = {
            money: { format: value => Domus.Utils.formatCurrency(value) },
            percentage: { format: value => Domus.Utils.formatPercentage(value) },
            count: { format: value => Domus.Utils.formatNumber(value, {minimumFractionDigits: 0, maximumFractionDigits: 0}) },
            contact: { showChart: false, buildValue: buildContactKpiValue },
            documents: { showChart: false, buildValue: buildDocumentsKpiValue }
        };

        function buildContactKpiValue(options) {
            if (options.contactNameHtml === undefined) return undefined;
            return '<div class="domus-unit-tenancy-kpi-value">' +
                '<div class="domus-unit-tenancy-kpi-name"><span class="domus-partner-name">' +
                (options.contactNameHtml || '—') + '</span></div>' +
                (options.caption ? '<div class="domus-unit-tenancy-kpi-caption">' + Domus.Utils.escapeHtml(options.caption) + '</div>' : '') +
                Domus.Partners.renderPartnerContact(options.contactPartner, {hideName: true, className: 'domus-unit-tenancy-kpi-actions'}) +
                '</div>';
        }

        function buildDocumentsKpiValue(options) {
            if (options.folderPath === undefined) return undefined;
            const url = options.folderPath ? Domus.Utils.buildFilesFolderUrl(options.folderPath) : '';
            const label = Domus.Utils.escapeHtml(t('domus', 'Open all documents'));
            const tag = url ? 'a' : 'div';
            const link = url ? ' target="_blank" rel="noopener" href="' + Domus.Utils.escapeHtml(url) + '"' : '';
            return '<div class="domus-kpi-documents"><div class="domus-kpi-documents-row">' +
                '<' + tag + ' class="domus-kpi-documents-open"' + link + ' title="' + label + '">' +
                '<span class="domus-icon domus-icon-folder" aria-hidden="true"></span>' +
                '<span class="domus-visually-hidden">' + label + '</span></' + tag + '></div></div>';
        }

        function renderKpiTrendChart(canvasId, labels, values, options = {}) {
            const canvas = document.getElementById(canvasId);
            if (!canvas || !window.Chart) {
                return;
            }

            const ctx = canvas.getContext('2d');
            if (!ctx) {
                return;
            }

            const rootStyles = getComputedStyle(document.documentElement);
            const lineColor = options.color
                || rootStyles.getPropertyValue('--domus-theme').trim()
                || '#12426E';
            const gradientFill = ctx.createLinearGradient(0, 0, 0, canvas.height || 120);
            gradientFill.addColorStop(0, 'rgba(18, 66, 110, 0.28)');
            gradientFill.addColorStop(1, 'rgba(18, 66, 110, 0)');

            const chart = new Chart(ctx, {
                type: 'line',
                data: {
                    labels,
                    datasets: [
                        {
                            data: values,
                            borderColor: lineColor,
                            backgroundColor: gradientFill,
                            borderWidth: 2,
                            tension: 0.3,
                            fill: 'origin',
                            pointRadius: 0,
                            pointHoverRadius: 0
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {display: false},
                        tooltip: {enabled: false}
                    },
                    scales: {
                        x: {display: false, grid: {display: false}},
                        y: {
                            display: true,
                            ticks: {display: false},
                            border: {display: false},
                            grid: {
                                drawTicks: false,
                                color: (context) => (context.tick?.value === 0 ? 'rgba(0, 0, 0, 0.2)' : 'transparent')
                            },
                        }
                    }
                }
            });

            return chart;
        }

        function buildTypedKpiTile(type, options = {}) {
            const definition = kpiTypes[type];
            if (!definition) throw new Error('Unknown KPI type: ' + type);
            const {format, buildValue, ...defaults} = definition;
            const value = options.value;
            const missing = value === undefined || value === null || value === ''
                || (format && !Number.isFinite(Number(value)));
            return buildKpiTile({
                linkIconClass: 'domus-icon-arrow-right',
                ...defaults,
                ...options,
                compactValue: !missing && format ? (type === 'money' ? '€ ' : '') +
                    Domus.Utils.formatNumber(Number(value) * (type === 'percentage' ? 100 : 1), {
                        minimumFractionDigits: 0, maximumFractionDigits: 0, useGrouping: type !== 'percentage'
                    }) + (type === 'percentage' ? ' %' : '') : undefined,
                valueHtml: buildValue ? buildValue(options) ?? options.valueHtml : options.valueHtml,
                value: missing ? null : (format ? format(value) : value)
            });
        }

        // Keep the precise value available while adapting only the tile display.
        function fitKpiValues(root) {
            const values = root.querySelectorAll('.domus-kpi-value[data-compact-value]');
            if (!values.length) return;
            const widths = new WeakMap();
            const fit = element => {
                if (!element.clientWidth) return;
                element.style.fontSize = '';
                element.classList.remove('domus-kpi-value-wrap');
                element.textContent = element.title;
                if (element.scrollWidth <= element.clientWidth) return;
                element.textContent = element.dataset.compactValue;
                let size = parseFloat(getComputedStyle(element).fontSize);
                while (element.scrollWidth > element.clientWidth && size > 16) {
                    size = Math.max(16, size - 1);
                    element.style.fontSize = size + 'px';
                }
                element.classList.toggle('domus-kpi-value-wrap', element.scrollWidth > element.clientWidth);
            };
            const observer = new ResizeObserver(entries => {
                entries.forEach(({target, contentRect}) => {
                    if (widths.get(target) === contentRect.width) return;
                    widths.set(target, contentRect.width);
                    fit(target);
                });
            });
            values.forEach(element => {
                fit(element);
                observer.observe(element);
            });
            let active = true;
            document.fonts.ready.then(() => {
                if (active) values.forEach(fit);
            });
            onContentDispose(() => {
                active = false;
                observer.disconnect();
            });
        }

        function openEntityImageModal(entityType, entity, onSaved) {
            const view = Domus.Router.captureView();
            const imageApis = {
                unit: {upload: Domus.Api.uploadUnitImage, remove: Domus.Api.removeUnitImage},
                property: {upload: Domus.Api.uploadPropertyImage, remove: Domus.Api.removePropertyImage}
            };
            const api = imageApis[entityType];
            if (!api) throw new Error('Unsupported image entity: ' + entityType);
            const formId = 'domus-' + entityType + '-image-form';
            const cancelId = 'domus-' + entityType + '-image-cancel';
            const modal = openModal({
                title: t('domus', 'Edit picture'),
                content: '<div class="domus-form"><form id="' + formId + '">' +
                    buildFormTable([buildFormRow({
                        label: t('domus', 'Preview'),
                        content: '<div class="domus-image-field"><div class="domus-image-field-preview">' +
                            buildEntityImage(entityType, entity, {variant: 'form', alt: entity.label || entity.name || ''}) +
                            '</div><div class="domus-image-field-actions">' +
                            '<input type="hidden" name="imageAction" value="keep">' +
                            '<input type="file" name="imageFile" accept="image/*">' +
                            '<button type="button" class="domus-ghost" data-image-remove>' +
                            Domus.Utils.escapeHtml(t('domus', 'Use default image')) + '</button></div></div>'
                    })]) + '<div class="domus-form-actions"><button type="button" id="' + cancelId + '">' +
                    Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button><button type="submit" class="primary">' +
                    Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button></div></form></div>'
            });
            const form = modal.modalEl.querySelector('form');
            const fileInput = form.elements.imageFile;
            const actionInput = form.elements.imageAction;
            const preview = form.querySelector('.domus-image-field-preview img');
            const currentUrl = preview.getAttribute('src');
            let previewGeneration = 0;
            let saving = false;
            fileInput.addEventListener('change', () => {
                const generation = ++previewGeneration;
                const file = fileInput.files[0];
                actionInput.value = file ? 'upload' : 'keep';
                if (!file) {
                    preview.src = currentUrl;
                    return;
                }
                const reader = new FileReader();
                reader.onload = event => {
                    if (generation === previewGeneration && preview.isConnected) preview.src = event.target.result;
                };
                reader.readAsDataURL(file);
            });
            form.querySelector('[data-image-remove]').addEventListener('click', () => {
                ++previewGeneration;
                fileInput.value = '';
                actionInput.value = 'remove';
                preview.src = getEntityImageUrl(entityType, {});
            });
            modal.protectChanges();
            modal.modalEl.querySelector('#' + cancelId).addEventListener('click', modal.requestClose);
            form.addEventListener('submit', async event => {
                event.preventDefault();
                if (saving) return;
                saving = true;
                const submit = modal.modalEl.querySelector('[type="submit"]');
                submit.disabled = true;
                try {
                    if (actionInput.value === 'remove') await api.remove(entity.id);
                    else if (actionInput.value === 'upload' && fileInput.files[0]) await api.upload(entity.id, fileInput.files[0]);
                    modal.close();
                    if (onSaved && view.isCurrent()) onSaved();
                } catch (error) {
                    showNotification(error.message, 'error');
                } finally {
                    saving = false;
                    submit.disabled = false;
                }
            });
            return modal;
        }

        function buildKpiTile(options = {}) {
            if (!options.headline && options.headline !== 0) {
                return '';
            }

            const headline = Domus.Utils.escapeHtml(String(options.headline));
            const customValue = options.valueHtml;
            const numericAttributes = customValue === undefined && options.compactValue !== undefined
                ? ' data-compact-value="' + Domus.Utils.escapeHtml(options.compactValue) +
                    '" title="' + Domus.Utils.escapeHtml(String(options.value)) +
                    '" aria-label="' + Domus.Utils.escapeHtml(String(options.value)) + '"'
                : '';
            const value = customValue !== undefined
                ? ((customValue === null || customValue === '') ? '—' : customValue)
                : (options.value === undefined || options.value === null || options.value === '' ? '—' : Domus.Utils.escapeHtml(String(options.value)));
            const subline = options.subline ? '<div class="domus-kpi-subline">' + Domus.Utils.escapeHtml(String(options.subline)) + '</div>' : '';
            const linkLabel = Domus.Utils.escapeHtml(options.linkLabel || t('domus', 'More'));
            const linkHref = options.linkHref ? Domus.Utils.escapeHtml(options.linkHref) : '#';
            const detailTarget = options.detailTarget ? ' data-kpi-target="' + Domus.Utils.escapeHtml(options.detailTarget) + '"' : '';
            const linkIconClass = options.linkIconClass ? Domus.Utils.escapeHtml(options.linkIconClass) : '';
            const chartId = options.chartId ? Domus.Utils.escapeHtml(options.chartId) : '';
            const tileClassName = options.tileClassName ? ' ' + Domus.Utils.escapeHtml(options.tileClassName) : '';
            const valueClassName = options.valueClassName ? ' ' + Domus.Utils.escapeHtml(options.valueClassName) : '';
            const chartClassName = options.chartClassName ? ' ' + Domus.Utils.escapeHtml(options.chartClassName) : '';
            const chartAriaLabel = options.chartAriaLabel ? ' aria-label="' + Domus.Utils.escapeHtml(options.chartAriaLabel) + '"' : '';
            const chartRole = options.chartRole ? ' role="' + Domus.Utils.escapeHtml(options.chartRole) + '"' : '';
            const hasAction = Boolean(options.detailTarget || options.linkHref);
            const chartCenterLabel = options.chartCenterLabel ? '<div class="domus-kpi-chart-center-label">' + Domus.Utils.escapeHtml(String(options.chartCenterLabel)) + '</div>' : '';
            const chart = options.showChart && chartId
                ? '<div class="domus-kpi-chart' + chartClassName + '"><div class="domus-kpi-chart-inner"><canvas id="' + chartId + '" class="domus-kpi-chart-canvas"' + chartAriaLabel + chartRole + '></canvas>' + chartCenterLabel + '</div></div>'
                : '';
            const linkClassName = linkIconClass ? 'domus-kpi-more domus-kpi-more-icon domus-icon-only-link' : 'domus-kpi-more';
            const linkContent = linkIconClass
                ? '<span class="domus-icon ' + linkIconClass + '" aria-hidden="true"></span>' +
                '<span class="domus-visually-hidden">' + linkLabel + '</span>'
                : linkLabel;
            const linkHtml = hasAction
                ? '<a href="' + linkHref + '" class="' + linkClassName + '"' + detailTarget + ' aria-label="' + linkLabel + '" title="' + linkLabel + '">' + linkContent + '</a>'
                : '';
            const headlineHtml = hasAction
                ? '<a class="domus-kpi-headline-link" href="' + linkHref + '"' + detailTarget + '>' + headline + '</a>'
                : headline;
            const bodyClassName = chart ? 'domus-kpi-body domus-kpi-body-split' : 'domus-kpi-body';

            return '<div class="domus-kpi-tile' + tileClassName + '">' +
                '<div class="domus-kpi-header-row">' +
                '<div class="domus-kpi-headline">' + headlineHtml + '</div>' +
                linkHtml +
                '</div>' +
                '<div class="' + bodyClassName + '">' +
                '<div class="domus-kpi-main">' +
                '<div class="domus-kpi-value-block">' +
                '<div class="domus-kpi-value' + valueClassName + '"' + numericAttributes + '>' + value + '</div>' +
                subline +
                '</div>' +
                '</div>' +
                chart +
                '</div>' +
                '</div>';
        }

        function buildInfoList(items, options = {}) {
            if (!items || !items.length) {
                return '';
            }

            const rows = items
                .filter(item => item && item.label)
                .map(item => {
                    const value = item.value === undefined || item.value === null || item.value === '' ? '—' : item.value;
                    return '<div class="domus-info-row">' +
                        '<dt>' + Domus.Utils.escapeHtml(item.label) + '</dt>' +
                        '<dd>' + Domus.Utils.escapeHtml(String(value)) + '</dd>' +
                        '</div>';
                }).join('');
            const className = ['domus-info-list', options.className || ''].filter(Boolean).join(' ');

            return '<dl class="' + Domus.Utils.escapeHtml(className) + '">' + rows + '</dl>';
        }

        function buildFormSection(title) {
            if (!title) {
                return '';
            }
            return '<div class="domus-form-section">' + Domus.Utils.escapeHtml(title) + '</div>';
        }

        let formRowSequence = 0;

        function buildFormRow(row) {
            if (!row) {
                return '';
            }

            const labelText = row.label ? Domus.Utils.escapeHtml(row.label) + (row.required ? ' *' : '') : '';
            const helpText = row.helpText ? '<div class="domus-form-help">' + Domus.Utils.escapeHtml(row.helpText) + '</div>' : '';
            const labelId = 'domus-form-label-' + (++formRowSequence);
            const valueElement = document.createElement('div');
            valueElement.className = 'domus-form-value';
            valueElement.innerHTML = row.content || '';
            const controls = Array.from(valueElement.querySelectorAll('input:not([type="hidden"]), select, textarea'));
            const controlId = controls[0]?.id || labelId;
            const shouldAssociate = controls.length === 1 && labelText && !controls[0].closest('label') &&
                !controls[0].hasAttribute('aria-label') && !controls[0].hasAttribute('aria-labelledby');
            const label = shouldAssociate
                ? '<div class="domus-form-label"><label for="' + Domus.Utils.escapeHtml(controlId) + '">' + labelText + '</label>' + helpText + '</div>'
                : '<div class="domus-form-label" id="' + labelId + '">' + labelText + helpText + '</div>';
            if (labelText) {
                controls.forEach(control => {
                    if (shouldAssociate) {
                        if (!control.id) control.id = controlId;
                    } else if (controls.length > 1 && !control.closest('label') && !control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby')) {
                        control.setAttribute('aria-labelledby', labelId);
                    }
                });
            }
            const value = valueElement.outerHTML;
            const classes = ['domus-form-row'];
            if (row.fullWidth) {
                classes.push('domus-form-row-full');
            }
            if (row.className) {
                if (Array.isArray(row.className)) {
                    classes.push(...row.className.filter(Boolean));
                } else {
                    classes.push(row.className);
                }
            }

            return '<div class="' + classes.join(' ') + '">' + label + value + '</div>';
        }

        function buildFormTable(rows) {
            const content = (rows || []).filter(Boolean).join('');
            if (!content) {
                return '';
            }
            return '<div class="domus-form-table">' + content + '</div>';
        }

        function openDocumentLocationModal(options = {}) {
            const currentPath = options.currentPath || '';
            const formIdPrefix = options.formIdPrefix || 'domus-document-location';
            const formId = formIdPrefix + '-form';
            const cancelId = formIdPrefix + '-cancel';
            const pickerId = formIdPrefix + '-picker';
            const displayId = formIdPrefix + '-display';
            const rows = [
                buildFormRow({
                    label: t('domus', 'Current location'),
                    content: '<div class="domus-form-value-text">' + Domus.Utils.escapeHtml(currentPath || '—') + '</div>'
                }),
                buildFormRow({
                    label: t('domus', 'Folder path'),
                    required: true,
                    content: '<div class="domus-doc-picker-row">' +
                        '<button type="button" class="domus-ghost" id="' + Domus.Utils.escapeHtml(pickerId) + '">' + Domus.Utils.escapeHtml(t('domus', 'Select folder')) + '</button>' +
                        '<div class="domus-doc-picker-display muted" id="' + Domus.Utils.escapeHtml(displayId) + '">' + Domus.Utils.escapeHtml(currentPath || t('domus', 'No folder selected')) + '</div>' +
                        '<input type="hidden" name="documentPath" value="' + Domus.Utils.escapeHtml(currentPath) + '" required>' +
                        '</div>'
                })
            ];
            const modal = openModal({
                title: options.title || t('domus', 'Change document location'),
                content: '<div class="domus-form">' +
                    '<form id="' + Domus.Utils.escapeHtml(formId) + '">' +
                    buildFormTable(rows) +
                    '<div class="domus-form-actions">' +
                    '<button type="button" id="' + Domus.Utils.escapeHtml(cancelId) + '">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                    '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button>' +
                    '</div>' +
                    '</form>' +
                    '</div>'
            });

            const form = modal.modalEl.querySelector('#' + formId);
            modal.protectChanges();
            const documentPathInput = form?.querySelector('input[name="documentPath"]');
            const pickerButton = modal.modalEl.querySelector('#' + pickerId);
            const pickerDisplay = modal.modalEl.querySelector('#' + displayId);
            if (pickerButton && typeof OC !== 'undefined' && OC.dialogs?.filepicker) {
                pickerButton.addEventListener('click', function (event) {
                    event.preventDefault();
                    OC.dialogs.filepicker(t('domus', 'Select folder'), function (path) {
                        if (documentPathInput) {
                            documentPathInput.value = path || '';
                        }
                        if (pickerDisplay) {
                            pickerDisplay.textContent = path || t('domus', 'No folder selected');
                        }
                    }, false, 'httpd/unix-directory', true, 1);
                });
            }

            form?.addEventListener('submit', function (event) {
                event.preventDefault();
                const value = documentPathInput?.value?.trim() || '';
                if (!value) {
                    showNotification(t('domus', 'Document location is required.'), 'error');
                    return;
                }
                Promise.resolve(typeof options.save === 'function' ? options.save(value) : undefined)
                    .then(() => {
                        showNotification(t('domus', 'Document location updated.'), 'success');
                        modal.close();
                        if (typeof options.onSaved === 'function') {
                            options.onSaved(value);
                        }
                    })
                    .catch(err => showNotification(err.message, 'error'));
            });
            modal.modalEl.querySelector('#' + cancelId)?.addEventListener('click', modal.requestClose);

            return modal;
        }

        function buildGuidedSteps(steps = [], currentIndex = 0) {
            const items = (steps || []).map((step, index) => {
                const label = step?.label || '';
                let statusClass = 'is-upcoming';
                if (index < currentIndex) {
                    statusClass = 'is-complete';
                } else if (index === currentIndex) {
                    statusClass = 'is-current';
                }
                const ariaCurrent = index === currentIndex ? ' aria-current="step"' : '';
                return '<li class="domus-guided-step ' + Domus.Utils.escapeHtml(statusClass) + '"' + ariaCurrent + '>' +
                    '<span class="domus-guided-step-bullet" aria-hidden="true"></span>' +
                    '<span class="domus-guided-step-label">' + Domus.Utils.escapeHtml(label) + '</span>' +
                    '</li>';
            }).join('');

            return '<ol class="domus-guided-steps">' + items + '</ol>';
        }

        function buildGuidedWorkflowLayout(steps, currentIndex, content) {
            return '<div class="domus-guided-workflow">' +
                '<div class="domus-guided-steps-wrapper">' + buildGuidedSteps(steps, currentIndex) + '</div>' +
                '<div class="domus-guided-content">' + (content || '') + '</div>' +
                '</div>';
        }

        function bindBackButtons() {
            document.querySelectorAll('[data-back]').forEach(btn => {
                btn.addEventListener('click', function(event) {
                    event.preventDefault();
                    const target = this.getAttribute('data-back');
                    const argsRaw = this.getAttribute('data-back-args') || '';
                    const args = argsRaw ? argsRaw.split(',').filter(Boolean) : [];
                    Domus.Router.back(target, args);
                });
            });
        }

        return {
            renderContent,
            onContentDispose,
            disposeContent,
            captureContentContext,
            renderSidebar,
            showLoading,
            showError,
            showNotification,
            buildTable,
            buildOverviewList,
            paginateArray,
            buildPagination,
            bindPagination,
            buildBackButton,
            buildSectionHeader,
            bindBackButtons,
            bindRowNavigation,
            bindActionMenus,
            buildCollapsible,
            bindCollapsibles,
            buildStatCards,
            buildKpiTile,
            buildTypedKpiTile,
            renderKpiTrendChart,
            openEntityImageModal,
            buildInfoList,
            buildHeroMetaLine,
            buildDetailHero,
            buildFormSection,
            buildFormRow,
            buildFormTable,
            openDocumentLocationModal,
            buildGuidedSteps,
            buildGuidedWorkflowLayout,
            openModal,
            getFormState,
            confirmAction,
            buildIconButton,
            buildIconLabelButton,
            buildQuickActionCard,
            buildActionMenu,
            buildCompletionIndicator,
            buildEmptyStateAction,
            buildScopeAddButton,
            createIconButton,
            buildModalAction,
            createFileDropZone,
            getEntityImageUrl,
            buildEntityImage
        };
    })();

    /**
     * Role helper
     */
    Domus.Router = (function() {
        const routes = {};
        let viewGeneration = 0;
        let contentGeneration = 0;
        let contentRequests = new Map();

        // A key identifies an embedded content slot. Reopening or refreshing
        // that slot invalidates its previous request without replacing the view.
        function captureView(requestKey) {
            const generation = contentGeneration;
            const role = Domus.Role.getCurrentRole();
            const requests = contentRequests;
            const request = {};
            if (requestKey !== undefined) requests.set(requestKey, request);
            return { isCurrent: () => generation === contentGeneration && role === Domus.Role.getCurrentRole()
                && (requestKey === undefined || requests.get(requestKey) === request) };
        }

        // Also called by render entry points: refreshing the same route must
        // invalidate pending responses just like navigating to another route.
        // In-place refreshes retain working content until a successful commit.
        // Commit before building replacement HTML: embedded loaders capture its
        // lifetime while that HTML is being assembled.
        function beginView({ preserveContent = false } = {}) {
            const generation = ++viewGeneration;
            const role = Domus.Role.getCurrentRole();
            const isCurrent = () => generation === viewGeneration && role === Domus.Role.getCurrentRole();
            const commit = () => {
                if (!isCurrent() || contentGeneration === generation) return;
                contentGeneration = generation;
                contentRequests = new Map();
                Domus.UI.disposeContent();
            };
            if (!preserveContent) commit();
            return { isCurrent, commit };
        }
        const maxHistoryEntries = 50;
        const contentContexts = new Map();
        const contextKey = (name, args) => JSON.stringify([Domus.Role.getCurrentRole(), name, normalizeArgs(args)]);

        function rememberContentContext() {
            const key = contextKey(Domus.state.currentView, getCurrentArgsSnapshot());
            contentContexts.delete(key);
            contentContexts.set(key, Domus.UI.captureContentContext());
            if (contentContexts.size > maxHistoryEntries) contentContexts.delete(contentContexts.keys().next().value);
        }

        function restoreContentContext() {
            contentContexts.get(contextKey(Domus.state.currentView, getCurrentArgsSnapshot()))?.();
        }

        function normalizeArgs(args) {
            return (args || [])
                .filter(arg => arg !== undefined && arg !== null)
                .map(arg => String(arg));
        }

        function areArgsEqual(first = [], second = []) {
            if (first.length !== second.length) {
                return false;
            }
            for (let i = 0; i < first.length; i += 1) {
                if (String(first[i]) !== String(second[i])) {
                    return false;
                }
            }
            return true;
        }

        function getCurrentArgsSnapshot() {
            const activeView = Domus.state.currentView;
            if (activeView === 'unitDetail') {
                const unitId = Domus.state.selectedUnitId || Domus.state.currentViewArgs?.[0];
                if (!unitId) {
                    return [];
                }
                const args = [String(unitId)];
                if (Domus.state.unitDetailTarget) {
                    args.push(String(Domus.state.unitDetailTarget));
                }
                return args;
            }
            return normalizeArgs(Domus.state.currentViewArgs);
        }

        function pushHistoryEntry(name, args) {
            if (!name) {
                return;
            }
            const entry = { name, args: normalizeArgs(args) };
            const history = Domus.state.navigationHistory || [];
            const lastEntry = history[history.length - 1];
            if (lastEntry && lastEntry.name === entry.name && areArgsEqual(lastEntry.args, entry.args)) {
                return;
            }
            history.push(entry);
            if (history.length > maxHistoryEntries) {
                history.shift();
            }
            Domus.state.navigationHistory = history;
        }

        function updateCurrentRouteState(name, args) {
            beginView();
            Domus.state.currentView = name;
            Domus.state.currentViewArgs = normalizeArgs(args);
        }

        function register(name, handler) {
            routes[name] = handler;
        }

        function navigate(name, args, options = {}) {
            if (['external'].includes(Domus.state.managementContext?.mode) && name !== 'renter') {
                name = 'renter';
                args = [];
            }
            if (Domus.state.managementContext?.mode === 'unavailable' && !['settings', 'renter'].includes(name)) {
                name = 'settings';
                args = [];
            }
            const normalizedArgs = normalizeArgs(args);
            const currentView = Domus.state.currentView;
            const currentArgs = getCurrentArgsSnapshot();
            const isSameRoute = currentView === name && areArgsEqual(currentArgs, normalizedArgs);
            if (!options.skipHistory && currentView && !isSameRoute) {
                pushHistoryEntry(currentView, currentArgs);
            }
            rememberContentContext();
            updateCurrentRouteState(name, normalizedArgs);
            if (routes[name]) {
                routes[name].apply(null, normalizedArgs);
            }
            updateUrl(name, normalizedArgs, options.replaceUrl === true);
            Domus.Navigation.render();
        }

        function url(name, args = []) {
            const base = OC.generateUrl('/apps/domus/');
            return base + [name, ...normalizeArgs(args)].map(encodeURIComponent).join('/');
        }

        function updateUrl(name, args, replace = false) {
            const destination = url(name, args) + window.location.search;
            if (window.location.pathname + window.location.search + window.location.hash !== destination) {
                window.history[replace ? 'replaceState' : 'pushState'](null, '', destination);
            }
        }

        function parseUrl(location = window.location) {
            const base = OC.generateUrl('/apps/domus/');
            const path = location.pathname.startsWith(base) ? location.pathname.slice(base.length) : '';
            if (!path) return null;
            try {
                const parts = path.split('/').map(decodeURIComponent);
                return { name: parts[0], args: parts.slice(1) };
            } catch (error) {
                return null;
            }
        }

        document.addEventListener('click', event => {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const link = event.target.closest('a[href]');
            if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
            const destination = new URL(link.href, window.location.href);
            if (destination.origin !== window.location.origin || destination.hash
                || !destination.pathname.startsWith(OC.generateUrl('/apps/domus/'))
                || destination.search !== window.location.search) return;
            const parsed = parseUrl(destination);
            if (!parsed || !routes[parsed.name]) return;
            event.preventDefault();
            navigate(parsed.name, parsed.args);
        });

        window.addEventListener('popstate', function() {
            const parsed = parseUrl() || {name: Domus.state.managementContext?.mode === 'external' ? 'renter' : 'dashboard', args: []};
            if (parsed && parsed.name === Domus.state.currentView
                && areArgsEqual(normalizeArgs(parsed.args), normalizeArgs(Domus.state.currentViewArgs))) return;
            if (parsed && routes[parsed.name] && !(['external'].includes(Domus.state.managementContext?.mode) && parsed.name !== 'renter')) {
                const parsedArgs = normalizeArgs(parsed.args);
                const history = Domus.state.navigationHistory || [];
                const previousEntry = history[history.length - 1];
                if (parsed.name !== 'renter' && previousEntry?.name === parsed.name && areArgsEqual(previousEntry.args, parsedArgs)) {
                    history.pop();
                    Domus.state.navigationHistory = history;
                }
                rememberContentContext();
                updateCurrentRouteState(parsed.name, parsedArgs);
                routes[parsed.name].apply(null, parsedArgs);
                Domus.Navigation.render();
            }
        });

        function back(fallbackName, fallbackArgs = []) {
            const history = Domus.state.navigationHistory || [];
            const previousEntry = history.pop();
            Domus.state.navigationHistory = history;
            if (previousEntry?.name && routes[previousEntry.name]) {
                navigate(previousEntry.name, previousEntry.args, { skipHistory: true, replaceUrl: true });
                return true;
            }
            if (fallbackName && routes[fallbackName]) {
                navigate(fallbackName, fallbackArgs, { skipHistory: true, replaceUrl: true });
                return true;
            }
            return false;
        }

        function setCurrentArgs(args, options = {}) {
            if (!Domus.state.currentView) {
                return;
            }
            const normalizedArgs = normalizeArgs(args);
            const previousArgs = normalizeArgs(Domus.state.currentViewArgs);
            if (options.pushHistory && !areArgsEqual(previousArgs, normalizedArgs)) {
                pushHistoryEntry(Domus.state.currentView, previousArgs);
            }
            if (options.pushHistory) rememberContentContext();
            Domus.state.currentViewArgs = normalizedArgs;
            updateUrl(Domus.state.currentView, normalizedArgs, options.replaceUrl === true);
        }

        function navigateFromUrl() {
            const parsed = parseUrl();
            if (parsed && routes[parsed.name] && !(['external'].includes(Domus.state.managementContext?.mode) && parsed.name !== 'renter')) {
                const parsedArgs = normalizeArgs(parsed.args);
                updateUrl(parsed.name, parsedArgs, true);
                updateCurrentRouteState(parsed.name, parsedArgs);
                routes[parsed.name].apply(null, parsedArgs);
                Domus.Navigation.render();
                return true;
            }
            return false;
        }

        return { url, register, navigate, navigateFromUrl, back, setCurrentArgs, restoreContentContext, beginView, captureView };
    })();

    /**
     * Navigation builder
     */
    /** App-wide data scope, independent of the content navigation. */
    Domus.Teams = (function() {
        function mountSelector() {
            if (['renter', 'renterPreview'].includes(Domus.state.currentView) || Domus.state.managementContext?.mode === 'external') {
                document.querySelector('.domus-context-selector')?.remove();
                return;
            }
            const header = document.querySelector('#header .header-start, #header .header-left');
            if (!header || document.getElementById('domus-context-select')) return;
            const wrapper = document.createElement('div');
            wrapper.className = 'domus-context-selector domus-context-selector--header';
            const select = document.createElement('select');
            select.id = 'domus-context-select';
            select.setAttribute('aria-label', t('domus', 'Data context'));
            if (Domus.state.managementContext?.allowPersonal !== false) {
                select.add(new Option(t('domus', 'Personal'), ''));
            } else {
                const placeholder = new Option(t('domus', 'Select a Team.'), '');
                placeholder.disabled = true;
                select.add(placeholder);
            }
            select.disabled = true;
            wrapper.appendChild(select);
            header.appendChild(wrapper);
            Domus.Api.get('/teams').then(result => {
                const teams = Array.isArray(result?.teams) ? result.teams : [];
                if (result.allowPersonal === false && select.options[0]?.textContent === t('domus', 'Personal')) {
                    select.options[0].textContent = t('domus', 'Select a Team.');
                    select.options[0].disabled = true;
                }
                teams.forEach(team => select.add(new Option(team.displayName, team.teamId)));
                select.value = Domus.state.managementContext?.activeTeamId || '';
                select.title = t('domus', 'Data context') + ': ' + (select.selectedOptions[0]?.textContent || '');
                select.disabled = false;
            }).catch(error => {
                select.title = error.message || t('domus', 'Unable to update Team selection.');
            });
            select.addEventListener('change', async () => {
                select.disabled = true;
                try {
                    await Domus.Api.selectTeam(select.value);
                    window.history.replaceState(null, '', Domus.Router.url('dashboard'));
                    window.location.reload();
                } catch (error) {
                    select.disabled = false;
                    select.value = Domus.state.managementContext?.activeTeamId || '';
                    OC.Notification.showTemporary(error.message || t('domus', 'Unable to update Team selection.'));
                }
            });
        }
        return { mountSelector };
    })();

    Domus.Navigation = (function() {
        function setPrimarySearch(config) {
            Domus.state.primaryNavSearch = config || null;
            render();
        }

        function clearPrimarySearch() {
            if (!Domus.state.primaryNavSearch) {
                return;
            }
            Domus.state.primaryNavSearch = null;
            render();
        }

        function render() {
            const container = document.getElementById('app-navigation');
            const topNavContainer = document.getElementById('domus-top-nav-primary');
            const bottomNavPrimary = document.getElementById('domus-bottom-nav-primary');
            const bottomNavSecondary = document.getElementById('domus-bottom-nav-secondary');
            if (!container && !topNavContainer) return;

            Domus.Teams.mountSelector();
            const activeView = getActiveView();

            let usedContainerForPrimary = false;
            if (topNavContainer) {
                topNavContainer.innerHTML = '';
                const topNavList = buildNavList(getMenuItems(), activeView);
                topNavList.classList.add('domus-nav-top');
                topNavContainer.appendChild(topNavList);
                const primarySearch = buildPrimarySearch(activeView);
                if (primarySearch) {
                    topNavContainer.appendChild(primarySearch);
                }
            } else if (container) {
                container.innerHTML = '';
                container.appendChild(buildNavList(getMenuItems(), activeView));
                usedContainerForPrimary = true;
            }

            if (container) {
                if (!usedContainerForPrimary) {
                    container.innerHTML = '';
                }
            }

            if (bottomNavPrimary) {
                bottomNavPrimary.innerHTML = '';
            }

            if (bottomNavSecondary) {
                bottomNavSecondary.innerHTML = '';
            }

            const roleOptions = Domus.Role.getRoleOptions();
            if (roleOptions.length > 1 && !['renterPreview', 'renter'].includes(Domus.state.currentView) && !['external'].includes(Domus.state.managementContext?.mode)) {
                const roleSwitcher = document.createElement('div');
                roleSwitcher.className = 'domus-role-switcher domus-role-switcher-bottom';
                const label = document.createElement('label');
                label.textContent = t('domus', 'View as');
                const select = document.createElement('select');
                select.innerHTML = roleOptions.map(opt => '<option value="' + Domus.Utils.escapeHtml(opt.value) + '">' + Domus.Utils.escapeHtml(opt.label) + '</option>').join('');
                select.value = Domus.state.currentRoleView;
                select.addEventListener('change', function() {
                    Domus.Role.setCurrentRoleView(this.value);
                    render();
                    Domus.Router.navigate('dashboard');
                });
                roleSwitcher.appendChild(label);
                roleSwitcher.appendChild(select);
                if (bottomNavSecondary) {
                    bottomNavSecondary.appendChild(roleSwitcher);
                } else if (container) {
                    container.appendChild(roleSwitcher);
                }
            }

            const renter = Domus.state.currentView === 'renter';
            if (renter && Domus.state.managementContext?.canManage) {
                (bottomNavPrimary || container || topNavContainer)?.appendChild(buildNavList([
                    { view: 'dashboard', label: t('domus', 'Management'), icon: 'domus-icon-dashboard' }
                ], activeView));
            } else if (!renter && Domus.state.renterIdentity?.partners?.length) {
                (bottomNavPrimary || container || topNavContainer)?.appendChild(buildNavList([
                    { view: 'renter', label: t('domus', 'My tenancies'), icon: 'domus-icon-tenancy' }
                ], activeView));
            }
            const settingsList = buildNavList(getSettingsItems(), activeView);
            settingsList.classList.add('domus-nav-settings');
            (topNavContainer || container)?.appendChild(settingsList);
        }

        function buildNavList(items, activeView) {
            const ul = document.createElement('ul');
            ul.className = 'domus-nav';

            items.forEach(item => {
                const li = document.createElement('li');
                li.className = activeView === item.view ? 'active' : '';
                const link = document.createElement('a');
                link.href = Domus.Router.url(item.view, item.args || []);
                const icon = document.createElement('span');
                icon.className = ['domus-icon', 'domus-nav-icon', item.icon].filter(Boolean).join(' ');
                icon.setAttribute('aria-hidden', 'true');
                const label = document.createElement('span');
                label.textContent = item.label;
                link.appendChild(icon);
                link.appendChild(label);
                link.addEventListener('click', function(e) {
                    e.preventDefault();
                    Domus.Router.navigate(item.view, item.args || []);
                });
                li.appendChild(link);
                ul.appendChild(li);
            });

            return ul;
        }

        function buildPrimarySearch(activeView) {
            const config = Domus.state.primaryNavSearch;
            if (!config) {
                return null;
            }
            if (Array.isArray(config.views) && config.views.length && !config.views.includes(activeView)) {
                return null;
            }

            const wrapper = document.createElement('div');
            wrapper.className = 'domus-nav-search';

            const icon = document.createElement('span');
            icon.className = 'domus-icon domus-nav-search-icon domus-icon-search';
            icon.setAttribute('aria-hidden', 'true');
            wrapper.appendChild(icon);

            const input = document.createElement('input');
            input.type = 'search';
            input.className = 'domus-nav-search-input';
            input.id = 'domus-primary-nav-search';
            input.placeholder = config.placeholder || '';
            input.value = config.value || '';
            input.setAttribute('aria-label', config.label || config.placeholder || t('domus', 'Search'));
            input.autocomplete = 'off';
            input.spellcheck = false;
            input.addEventListener('input', function() {
                if (typeof config.onInput === 'function') {
                    config.onInput(this.value);
                }
            });
            wrapper.appendChild(input);

            return wrapper;
        }

        function getMenuItems() {
            if (Domus.state.currentView === 'renter' || ['external'].includes(Domus.state.managementContext?.mode)) {
                return [{ view: 'renter', label: t('domus', 'My tenancies'), icon: 'domus-icon-tenancy' }];
            }
            if (Domus.state.currentView === 'renterPreview') {
                return [{ view: 'renterPreview', label: t('domus', 'My tenancies'), icon: 'domus-icon-tenancy', args: Domus.state.currentViewArgs }];
            }
            if (Domus.state.managementContext?.mode === 'unavailable') return [];
            return Domus.Role.getNavigationItems();
        }

        function getSettingsItems() {
            if (['renterPreview', 'renter'].includes(Domus.state.currentView) || ['external'].includes(Domus.state.managementContext?.mode)) return [];
            return [
                { view: 'settings', label: t('domus', 'Settings'), icon: 'domus-icon-settings' }
            ];
        }

        function getActiveView() {
            const viewMap = {
                propertyDetail: 'properties',
                unitDetail: 'units',
                partnerDetail: 'partners',
                tenancyDetail: 'tenancies'
            };

            return viewMap[Domus.state.currentView] || Domus.state.currentView;
        }

        return {
            render,
            setPrimarySearch,
            clearPrimarySearch
        };
    })();

    /**
     * Tasks
     */
    // Portfolio authorization is independent of the Landlord/Building management view.
    Domus.Access = {
        can(capability) {
            const context = Domus.state.managementContext;
            if (context?.permissions) return context.permissions[capability] === true;
            return !context?.activeTeamId && context?.canManage !== false;
        },
        require(capability) {
            if (this.can(capability)) return true;
            Domus.UI.showNotification(t('domus', 'This action requires a Team administrator.'), 'error');
            return false;
        },
        button(button, capability) {
            if (capability && !this.can(capability)) {
                button.disabled = true;
                button.title = t('domus', 'This action requires a Team administrator.');
            }
        }
    };

    Domus.Role = (function() {
        const roleConfigs = {
            landlord: {
                label: t('domus', 'Landlord'),
                navigation: [
                    { view: 'dashboard', label: t('domus', 'Dashboard'), icon: 'domus-icon-dashboard' },
                    { view: 'units', label: t('domus', 'Units'), icon: 'domus-icon-unit' },
                    { view: 'partners', label: t('domus', 'Contacts'), icon: 'domus-icon-partner' },
                    { view: 'bookings', label: t('domus', 'Bookings'), icon: 'domus-icon-booking' },
                    { view: 'analytics', label: t('domus', 'Analytics'), icon: 'domus-icon-analytics' }
                ],
                tenancyLabels: { singular: t('domus', 'Tenancy'), plural: t('domus', 'Tenancies'), action: t('domus', 'Add {entity}', { entity: t('domus', 'Tenancy') }) },
                capabilities: { manageTenancies: true, manageBookings: true, manageDocuments: true },
                unitDetail: { showBookings: true, showTenancyActions: true }
            },
            buildingMgmt: {
                label: t('domus', 'Building Mgmt'),
                navigation: [
                    { view: 'dashboard', label: t('domus', 'Dashboard'), icon: 'domus-icon-dashboard' },
                    { view: 'properties', label: t('domus', 'Properties'), icon: 'domus-icon-property' },
                    { view: 'partners', label: t('domus', 'Contacts'), icon: 'domus-icon-partner' },
                    { view: 'bookings', label: t('domus', 'Bookings'), icon: 'domus-icon-booking' },
                    { view: 'analytics', label: t('domus', 'Analytics'), icon: 'domus-icon-analytics' }
                ],
                tenancyLabels: { singular: t('domus', 'Owner assignment'), plural: t('domus', 'Owner assignments'), action: t('domus', 'Add {entity}', { entity: t('domus', 'Owner assignment') }) },
                capabilities: { manageTenancies: true, manageBookings: true, manageDocuments: true },
                unitDetail: { showBookings: true, showTenancyActions: true }
            },
            tenant: {
                label: t('domus', 'Tenant'),
                navigation: [
                    { view: 'dashboard', label: t('domus', 'Dashboard'), icon: 'domus-icon-dashboard' },
                    { view: 'tenancies', label: t('domus', 'My tenancies'), icon: 'domus-icon-tenancy' },
                    { view: 'analytics', label: t('domus', 'Analytics'), icon: 'domus-icon-analytics' }
                ],
                tenancyLabels: { singular: t('domus', 'Tenancy'), plural: t('domus', 'My tenancies'), action: null },
                capabilities: { manageTenancies: false, manageBookings: false, manageDocuments: false },
                unitDetail: { showBookings: false, showTenancyActions: false }
            }
        };

        const defaultRole = 'landlord';

        function setRoleInfo(info) {
            const providedRoles = Array.isArray(info.availableRoles)
                ? info.availableRoles.filter(role => roleConfigs[role])
                : [];
            Domus.state.availableRoles = providedRoles.length ? providedRoles : [defaultRole];
            const requestedRole = info.currentRole && roleConfigs[info.currentRole] ? info.currentRole : Domus.state.availableRoles[0];
            Domus.state.role = requestedRole;
            Domus.state.currentRoleView = requestedRole;
        }

        function setCurrentRoleView(role) {
            if (roleConfigs[role]) {
                Domus.state.currentRoleView = role;
                Domus.state.role = role;
            }
        }

        function getCurrentRole() {
            return Domus.state.currentRoleView;
        }

        function getAvailableRoles() {
            return Domus.state.availableRoles;
        }

        function getRoleConfig(role = getCurrentRole()) {
            return roleConfigs[role] || roleConfigs[defaultRole];
        }

        function getNavigationItems() {
            return (getRoleConfig().navigation || []).map(item => ({
                view: item.view,
                label: typeof item.label === 'function' ? item.label() : item.label,
                args: item.args,
                icon: item.icon
            }));
        }

        function getTenancyLabels(record) {
            const defaults = {
                singular: t('domus', 'Tenancy'),
                plural: t('domus', 'Tenancies'),
                action: t('domus', 'Add {entity}', { entity: t('domus', 'Tenancy') })
            };
            const labels = (record ? roleConfigs[record.assignmentType === 'ownership' ? 'buildingMgmt' : 'landlord'] : getRoleConfig()).tenancyLabels || {};
            return {
                singular: labels.singular || defaults.singular,
                plural: labels.plural || defaults.plural,
                action: labels.action !== undefined ? labels.action : defaults.action
            };
        }

        function getUnitDetailConfig() {
            const defaults = { showBookings: true, showTenancyActions: true };
            return Object.assign({}, defaults, getRoleConfig().unitDetail || {});
        }

        function getRoleOptions() {
            return getAvailableRoles().map(role => ({
                value: role,
                label: getRoleConfig(role).label || role
            }));
        }

        function hasCapability(capability) {
            return !!getRoleConfig().capabilities?.[capability] && (capability !== 'manageTenancies' || Domus.Access.can('manageTenancies'));
        }

        function isTenantView() {
            return getCurrentRole() === 'tenant';
        }

        function isBuildingMgmtView() {
            return getCurrentRole() === 'buildingMgmt';
        }

        return {
            setRoleInfo,
            setCurrentRoleView,
            getNavigationItems,
            getTenancyLabels,
            getUnitDetailConfig,
            hasCapability,
            isTenantView,
            isBuildingMgmtView,
            getCurrentRole,
            getAvailableRoles,
            getRoleOptions
        };
    })();

    /**
     * Permission helper
     */
    Domus.Permission = (function() {
        function getRole() {
            return Domus.Role.getCurrentRole();
        }

        function isBuildingManagement() {
            return Domus.Role.isBuildingMgmtView();
        }

        function getPartnerTypeForCreation() {
            return isBuildingManagement() ? 'owner' : 'tenant';
        }

        function getPartnerTypeConfig() {
            return {
                defaultType: getPartnerTypeForCreation(),
                hideField: false,
                disabled: false
            };
        }

        function shouldRequireProperty() {
            return isBuildingManagement();
        }

        function shouldHidePropertyField(defaults = {}) {
            if (isBuildingManagement()) {
                return Boolean(defaults.lockProperty);
            }
            return true;
        }

        function getTenancyPartnerFilter() {
            return isBuildingManagement() ? 'owner' : 'tenant';
        }

        function hideTenancyFinancialFields() {
            return isBuildingManagement();
        }

        function getPartnerListFilter() {
            return null;
        }

        return {
            getRole,
            isBuildingManagement,
            getPartnerTypeConfig,
            getPartnerTypeForCreation,
            shouldRequireProperty,
            shouldHidePropertyField,
            getTenancyPartnerFilter,
            hideTenancyFinancialFields,
            getPartnerListFilter
        };
    })();

    Domus.App = (function() {
        function readRoleInfoFromBootstrap() {
            const appContent = document.getElementById('app-content');
            const fallback = { currentRole: 'landlord', availableRoles: ['landlord'] };
            const encoded = appContent?.dataset?.roleInfo;
            if (!encoded) {
                return fallback;
            }

            try {
                const parsed = JSON.parse(encoded);
                if (!parsed || typeof parsed !== 'object') {
                    return fallback;
                }
                return {
                    currentRole: parsed.currentRole || 'landlord',
                    availableRoles: Array.isArray(parsed.availableRoles) ? parsed.availableRoles : ['landlord']
                };
            } catch (error) {
                return fallback;
            }
        }

        function init() {
            Domus.state.managementContext = Domus.Utils.getInitialState('managementContext') || { mode: 'personal' };
            Domus.state.renterIdentity = Domus.Utils.getInitialState('renterIdentity') || null;
            Domus.Role.setRoleInfo(readRoleInfoFromBootstrap());

            registerRoutes();
            if (!Domus.Router.navigateFromUrl()) {
                Domus.Router.navigate(Domus.Utils.getInitialState('renterEntry') || Domus.state.managementContext.mode === 'external' ? 'renter' : 'dashboard');
            }
        }

        function registerRoutes() {
            Domus.Router.register('dashboard', Domus.Dashboard.render);
            Domus.Router.register('analytics', Domus.Analytics.render);
            Domus.Router.register('properties', Domus.Properties.renderList);
            Domus.Router.register('propertyDetail', Domus.Properties.renderDetail);
            Domus.Router.register('units', Domus.Units.renderList);
            Domus.Router.register('unitDetail', Domus.Units.renderDetail);
            Domus.Router.register('partners', Domus.Partners.renderList);
            Domus.Router.register('partnerDetail', Domus.Partners.renderDetail);
            Domus.Router.register('tenancies', Domus.Tenancies.renderList);
            Domus.Router.register('tenancyDetail', Domus.Tenancies.renderDetail);
            Domus.Router.register('renter', Domus.Tenancies.renderRenter);
            Domus.Router.register('renterPreview', Domus.Tenancies.renderRenterPreview);
            Domus.Router.register('bookings', Domus.Bookings.renderList);
            Domus.Router.register('accounts', Domus.Accounts.renderList);
            Domus.Router.register('settings', Domus.Settings.render);
        }

        return { init };
    })();

    document.addEventListener('DOMContentLoaded', function() {
        Domus.App.init();
    });
})();
