/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

(function() {
    'use strict';

    window.Domus = window.Domus || {};

    Domus.Distributions = (function() {
        const typeOptions = [
            { value: 'area', label: t('domus', 'Area'), systemDefault: true },
            { value: 'mea', label: t('domus', 'MEA') },
            { value: 'unit', label: t('domus', 'Unit'), systemDefault: true },
            { value: 'persons', label: t('domus', 'Persons') },
            { value: 'consumption', label: t('domus', 'Consumption') },
            { value: 'mixed', label: t('domus', 'Mixed') },
            { value: 'manual', label: t('domus', 'Manual') }
        ];
        const baseTypes = ['mea', 'unit', 'area'];
        const systemDefaultTypes = typeOptions.filter(opt => opt.systemDefault).map(opt => opt.value);

        function canManageDistributions() {
            return Domus.Role.isBuildingMgmtView();
        }

        function loadForProperty(propertyId, options = {}) {
            return Domus.Api.getDistributions(propertyId, options);
        }

        function loadForUnit(unitId) {
            return Domus.Api.getUnitDistributions(unitId);
        }

        function getTypeLabel(type) {
            const normalized = (type || '').toString().toLowerCase();
            const match = typeOptions.find(opt => opt.value === normalized);
            return match ? match.label : type;
        }

        function isBaseType(type) {
            return baseTypes.includes((type || '').toString().toLowerCase());
        }

        function parseBaseConfig(configJson) {
            if (!configJson) {
                return '';
            }
            try {
                const parsed = JSON.parse(configJson);
                if (parsed && parsed.base !== undefined && parsed.base !== null && parsed.base !== '') {
                    return parsed.base;
                }
            } catch (e) {
                return '';
            }
            return '';
        }

        function buildBaseConfig(baseValue) {
            if (baseValue === undefined || baseValue === null || baseValue === '') {
                return '';
            }
            const parsed = parseFloat(baseValue);
            if (Number.isNaN(parsed) || parsed <= 0) {
                return '';
            }
            return JSON.stringify({ base: parsed });
        }

        function normalizeBaseValue(baseValue) {
            if (baseValue === undefined || baseValue === null || baseValue === '') {
                return null;
            }
            const parsed = parseFloat(baseValue);
            return Number.isNaN(parsed) ? null : parsed;
        }

        // Mixed keys have one shared per-unit value series. Two value-based
        // components would incorrectly reuse it for different measurements.
        const mixedValueTypes = ['mea', 'persons', 'consumption', 'manual'];
        const mixedTypes = typeOptions.filter(option => option.value !== 'mixed');

        function buildMixedEditor() {
            return '<div class="domus-mixed-editor"><p>' + Domus.Utils.escapeHtml(t('domus', 'Weights combine allocation methods for units; they are not owner percentages.')) +
                '</p><div class="domus-mixed-components"></div><p class="domus-mixed-status" role="status"></p>' +
                '<button type="button" class="domus-mixed-add">' + Domus.Utils.escapeHtml(t('domus', 'Add component')) + '</button></div>';
        }

        function readMixedComponents(root) {
            const components = Array.from(root.querySelectorAll('.domus-mixed-component')).map(row => ({
                type: row.querySelector('select').value,
                weight: Number(row.querySelector('input').value)
            }));
            if (components.length < 2 || components.some(part => !mixedTypes.some(option => option.value === part.type) || !Number.isFinite(part.weight) || part.weight <= 0)
                || !Number.isFinite(components.reduce((sum, part) => sum + part.weight, 0))) {
                throw new Error(t('domus', 'Choose at least two allocation components with positive finite weights.'));
            }
            if (new Set(components.map(part => part.type)).size !== components.length) {
                throw new Error(t('domus', 'Choose each allocation method only once.'));
            }
            if (components.filter(part => mixedValueTypes.includes(part.type)).length > 1) {
                throw new Error(t('domus', 'Only one component can use entered unit values. Combine it with area or unit count.'));
            }
            return components;
        }

        function bindMixedEditor(root, configJson) {
            const editor = root.querySelector('.domus-mixed-editor');
            const list = editor.querySelector('.domus-mixed-components');
            const status = editor.querySelector('.domus-mixed-status');
            list.replaceChildren();
            let sequence = 0;
            const refresh = () => {
                try {
                    const parts = readMixedComponents(editor);
                    status.textContent = parts.map(part => getTypeLabel(part.type) + ': ' + Domus.Utils.formatNumber(part.weight)).join(' · ');
                } catch (error) { status.textContent = error.message; }
            };
            const add = (part = {}) => {
                const index = ++sequence;
                const row = document.createElement('div');
                row.className = 'domus-mixed-component domus-form-table';
                const known = mixedTypes.some(option => option.value === part.type);
                row.innerHTML = Domus.UI.buildFormRow({label: t('domus', 'Allocation method'), content:
                    '<select id="domus-mixed-type-' + index + '" aria-label="' + Domus.Utils.escapeHtml(t('domus', 'Allocation method')) + '" required>' +
                    '<option value="">—</option>' + mixedTypes.map(option => '<option value="' + option.value + '"' + (option.value === part.type ? ' selected' : '') + '>' + Domus.Utils.escapeHtml(option.label) + '</option>').join('') + '</select>'}) +
                    Domus.UI.buildFormRow({label: t('domus', 'Weight'), content: '<input id="domus-mixed-weight-' + index + '" aria-label="' + Domus.Utils.escapeHtml(t('domus', 'Weight')) + '" type="number" step="any" min="0" required value="' + Domus.Utils.escapeHtml(part.weight ?? '') + '">'}) +
                    '<button type="button">' + Domus.Utils.escapeHtml(t('domus', 'Remove component')) + '</button>';
                list.appendChild(row);
                if (!known) row.querySelector('select').value = '';
                row.querySelector('button').onclick = () => { row.remove(); refresh(); editor.querySelector('.domus-mixed-add').focus(); };
                row.addEventListener('input', refresh);
                row.addEventListener('change', refresh);
                return row;
            };
            let parts;
            try {
                parts = configJson ? JSON.parse(configJson) : [{type: 'area', weight: 1}, {type: 'unit', weight: 1}];
                if (!Array.isArray(parts) || !parts.every(part => part && typeof part === 'object')) throw new Error();
            } catch (error) { parts = [{}, {}]; }
            parts.forEach(add);
            editor.querySelector('.domus-mixed-add').onclick = () => { add().querySelector('select').focus(); refresh(); };
            refresh();
        }

        function toggleConfigFields(form, type) {
            const normalized = (type || '').toString().toLowerCase();
            const needsBase = isBaseType(normalized);
            const needsConfig = normalized === 'mixed';
            const baseRow = form.querySelector('.domus-distribution-base-row');
            const configRow = form.querySelector('.domus-distribution-config-row');
            const baseInput = form.querySelector('input[name="baseValue"]');
            const configInputs = form.querySelectorAll('.domus-mixed-editor input, .domus-mixed-editor select, .domus-mixed-editor button');

            if (baseRow) {
                baseRow.style.display = needsBase ? '' : 'none';
            }
            if (configRow) {
                configRow.style.display = needsConfig ? '' : 'none';
            }
            if (baseInput) {
                baseInput.required = needsBase;
                baseInput.disabled = !needsBase;
            }
            configInputs.forEach(input => { input.disabled = !needsConfig; });
        }

        function resolveConfigPayload(type, form) {
            const normalized = (type || '').toString().toLowerCase();
            if (isBaseType(normalized)) {
                const baseValue = form.querySelector('input[name="baseValue"]')?.value;
                return buildBaseConfig(baseValue);
            }
            if (normalized === 'mixed') {
                return JSON.stringify(readMixedComponents(form));
            }
            return '';
        }

        function renderTable(distributions, options = {}) {
            const filtered = filterList(distributions, options);
            const showUnitValue = options.showUnitValue === true;
            const hideConfig = options.hideConfig === true;
            const propertyDetailVariant = options.variant === 'propertyDetail';
            const headers = propertyDetailVariant
                ? [
                    t('domus', 'Name'),
                    t('domus', 'Type'),
                    t('domus', 'Validity')
                ]
                : [
                    t('domus', 'Name'),
                    t('domus', 'Type'),
                ];
            if (showUnitValue) {
                headers.push(t('domus', 'Unit value'));
            }
            if (!propertyDetailVariant) {
                headers.push(t('domus', 'Valid from'), t('domus', 'Valid to'));
            }
            if (!hideConfig && !propertyDetailVariant) {
                headers.push(t('domus', 'Base'));
            }

            const rows = filtered.map(item => {
                const unitValue = item.unitValue || null;
                const cells = [
                    propertyDetailVariant
                        ? '<div class="domus-distribution-name-cell"><button type="button" class="domus-table-action-button domus-distribution-open" ' + (Domus.Access.can('managePortfolio') ? '' : 'disabled') + '>' + Domus.Utils.escapeHtml(item.name || '') + '</button></div>'
                        : '<button type="button" class="domus-table-action-button domus-distribution-open" ' + (Domus.Access.can('managePortfolio') ? '' : 'disabled') + '>' + Domus.Utils.escapeHtml(item.name || '') + '</button>',
                    propertyDetailVariant
                        ? buildTypeBadge(item.type)
                        : Domus.Utils.escapeHtml(getTypeLabel(item.type))
                ];
                if (showUnitValue) {
                    const valueContent = unitValue && unitValue.value !== undefined && unitValue.value !== null
                        ? Domus.Utils.formatAmount(unitValue.value)
                        : '—';
                    cells.push({ content: Domus.Utils.escapeHtml(valueContent), alignRight: true });
                }
                if (propertyDetailVariant) {
                    cells.push('<div class="domus-distribution-validity-cell">' + Domus.Utils.escapeHtml(formatValidity(item.validFrom, item.validTo)) + '</div>');
                } else {
                    cells.push(
                        Domus.Utils.escapeHtml(formatDate(item.validFrom)),
                        Domus.Utils.escapeHtml(formatDate(item.validTo))
                    );
                }
                if (!hideConfig && !propertyDetailVariant) {
                    const baseValue = parseBaseConfig(item.configJson);
                    const baseContent = baseValue === '' || baseValue === null || baseValue === undefined ? '—' : baseValue;
                    cells.push(Domus.Utils.escapeHtml(baseContent));
                }
                return { cells, className: 'domus-distribution-row', dataset: { distid: item.id, disttype: item.type } };
            });

            const tableHtml = Domus.UI.buildTable(headers, rows, {
                wrapPanel: options.wrapPanel !== false,
                showHeader: !propertyDetailVariant
            });
            return propertyDetailVariant
                ? '<div class="domus-property-distribution-table">' + tableHtml + '</div>'
                : tableHtml;
        }

        function filterList(distributions, options = {}) {
            const baseExcludes = (options.excludeTypes || []).map(t => String(t).toLowerCase());
            const excludeDefaults = options.excludeSystemDefaults !== false
                ? systemDefaultTypes.map(t => String(t).toLowerCase())
                : [];
            const excludeTypes = baseExcludes.concat(excludeDefaults);
            return (distributions || []).filter(item => !excludeTypes.includes(String(item.type).toLowerCase()));
        }

        function formatDate(value) {
            if (!value) {
                return '—';
            }
            return Domus.Utils.formatDate(value);
        }

        function formatValidity(validFrom, validTo) {
            const fromLabel = validFrom ? Domus.Utils.formatDate(validFrom) : '';
            const toLabel = validTo ? Domus.Utils.formatDate(validTo) : '';
            if (fromLabel && toLabel) {
                return t('domus', '{from} to {to}', { from: fromLabel, to: toLabel });
            }
            if (fromLabel) {
                return t('domus', 'since {date}', { date: fromLabel });
            }
            if (toLabel) {
                return t('domus', 'Until {date}', { date: toLabel });
            }
            return '—';
        }

        function buildTypeBadge(type) {
            return '<span class="domus-badge domus-badge-muted">' + Domus.Utils.escapeHtml(getTypeLabel(type)) + '</span>';
        }

        function buildTypeSelect(defaultValue = '', { excludeSystemDefaults = false } = {}) {
            const options = excludeSystemDefaults ? typeOptions.filter(opt => !opt.systemDefault) : typeOptions;
            return '<select name="type" required>' + options.map(opt => {
                const selected = String(opt.value) === String(defaultValue) ? ' selected' : '';
                return '<option value="' + Domus.Utils.escapeHtml(opt.value) + '"' + selected + '>' + Domus.Utils.escapeHtml(opt.label) + '</option>';
            }).join('') + '</select>';
        }

        function promptDistributionBaseChangeMode() {
            return new Promise(resolve => {
                const content = document.createElement('div');
                const message = document.createElement('p');
                message.className = 'domus-modal-message';
                message.textContent = t('domus', 'The base value changed. Do you want to update the current distribution or create a new distribution version?');
                content.appendChild(message);

                const footer = document.createElement('div');
                footer.className = 'domus-modal-footer';

                const cancelButton = document.createElement('button');
                cancelButton.type = 'button';
                cancelButton.textContent = t('domus', 'Cancel');

                const updateButton = document.createElement('button');
                updateButton.type = 'button';
                updateButton.textContent = t('domus', 'Change existing');

                const versionButton = document.createElement('button');
                versionButton.type = 'button';
                versionButton.className = 'primary';
                versionButton.textContent = t('domus', 'Create new version');

                footer.appendChild(cancelButton);
                footer.appendChild(updateButton);
                footer.appendChild(versionButton);
                content.appendChild(footer);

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

                modal = Domus.UI.openModal({
                    title: t('domus', 'Base value changed'),
                    content,
                    onClose: () => finish(null)
                });

                cancelButton.addEventListener('click', () => finish(null));
                updateButton.addEventListener('click', () => finish('update'));
                versionButton.addEventListener('click', () => finish('createVersion'));
            });
        }

        function openCreateKeyModal(propertyId, onCreated, options = {}) {
            if (!Domus.Access.require('managePortfolio')) return;
            if (!canManageDistributions()) {
                Domus.UI.showNotification(t('domus', 'This action is only available for building management.'), 'error');
                return;
            }
            const allowMultiple = options.allowMultiple === true;
            const saveLabel = allowMultiple ? t('domus', 'Save and add another') : t('domus', 'Save');
            const today = (new Date()).toISOString().slice(0, 10);
            const rows = [
                Domus.UI.buildFormRow({
                    label: t('domus', 'Name'),
                    required: true,
                    content: '<input type="text" name="name" required>'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Type'),
                    required: true,
                    content: buildTypeSelect('')
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Valid from'),
                    required: true,
                    content: '<input type="date" name="validFrom" value="' + Domus.Utils.escapeHtml(today) + '" required>'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Valid to'),
                    content: '<input type="date" name="validTo">'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Base'),
                    helpText: t('domus', 'Base value used to calculate shares.'),
                    content: '<input type="number" name="baseValue" step="0.01" min="0.01">',
                    className: 'domus-distribution-base-row'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Configuration'),
                    fullWidth: true,
                    content: buildMixedEditor(),
                    className: 'domus-distribution-config-row'
                })
            ];

            const form = '<form id="domus-distribution-form">' +
                Domus.UI.buildFormTable(rows) +
                '<div class="domus-form-actions">' +
                '<button type="button" id="domus-distribution-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                (options.onContinue ? '<button type="button" id="domus-distribution-continue">' + Domus.Utils.escapeHtml(t('domus', 'Continue')) + '</button>' : '') +
                '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(saveLabel) + '</button>' +
                '</div>' +
                '</form>';

            const modal = Domus.UI.openModal({
                title: t('domus', 'Add {entity}', { entity: t('domus', 'Distribution') }),
                content: typeof options.wrapContent === 'function' ? options.wrapContent(form) : form,
                size: options.size
            });

            modal.modalEl.querySelector('#domus-distribution-cancel')?.addEventListener('click', modal.close);
            modal.modalEl.querySelector('#domus-distribution-continue')?.addEventListener('click', () => {
                modal.close();
                options.onContinue?.();
            });
            bindMixedEditor(modal.modalEl);
            const typeSelect = modal.modalEl.querySelector('select[name="type"]');
            if (typeSelect) {
                toggleConfigFields(modal.modalEl, typeSelect.value);
                typeSelect.addEventListener('change', function() {
                    toggleConfigFields(modal.modalEl, this.value);
                });
            }
            modal.modalEl.querySelector('#domus-distribution-form')?.addEventListener('submit', function(e) {
                e.preventDefault();
                const payload = {};
                Array.prototype.forEach.call(this.elements, el => {
                    if (el.name && el.name !== 'baseValue') {
                        payload[el.name] = el.value;
                    }
                });
                if (this.dataset.saving === 'true' || !Domus.Access.require('managePortfolio')) return;
                try { payload.configJson = resolveConfigPayload(payload.type, this); }
                catch (error) { Domus.UI.showNotification(error.message, 'error'); return; }
                this.dataset.saving = 'true';
                const submit = modal.modalEl.querySelector('[type="submit"]');
                submit.disabled = true;
                Domus.Api.createDistribution(propertyId, payload)
                    .then(() => {
                        Domus.UI.showNotification(t('domus', '{entity} created.', { entity: t('domus', 'Distribution') }), 'success');
                        onCreated?.();
                        if (!allowMultiple) {
                            modal.close();
                            return;
                        }
                        this.reset();
                        bindMixedEditor(modal.modalEl);
                        const nextTypeSelect = modal.modalEl.querySelector('select[name="type"]');
                        if (nextTypeSelect) {
                            toggleConfigFields(modal.modalEl, nextTypeSelect.value);
                        }
                    })
                    .catch(err => Domus.UI.showNotification(err.message, 'error'))
                    .finally(() => { this.dataset.saving = 'false'; submit.disabled = false; });
            });
        }

        function openCreateUnitValueModal(unit, onCreated, defaults = {}, options = {}) {
            if (!Domus.Access.require('managePortfolio')) return;
            if (!canManageDistributions()) {
                Domus.UI.showNotification(t('domus', 'This action is only available for building management.'), 'error');
                return;
            }
            if (!unit || !unit.id || !unit.propertyId) {
                Domus.UI.showNotification(t('domus', 'Unit information is incomplete.'), 'error');
                return;
            }

            Domus.Api.getDistributions(unit.propertyId)
                .then(distributions => {
                    if (!distributions || !distributions.length) {
                        Domus.UI.showNotification(t('domus', 'Create a distribution first for this property.'), 'error');
                        return;
                    }
                    const filtered = Domus.Distributions.filterList(distributions, { excludeSystemDefaults: true });
                    if (!filtered.length) {
                        Domus.UI.showNotification(t('domus', 'No applicable distributions available for unit values.'), 'error');
                        return;
                    }
                    const today = (new Date()).toISOString().slice(0, 10);
                    const options = filtered.map(d => '<option value="' + Domus.Utils.escapeHtml(d.id) + '">' +
                        Domus.Utils.escapeHtml(d.name || ('#' + d.id)) + ' (' + Domus.Utils.escapeHtml(getTypeLabel(d.type)) + ')' + '</option>').join('');

                    const rows = [
                        Domus.UI.buildFormRow({
                            label: t('domus', 'Distribution'),
                            required: true,
                            content: '<select name="distributionKeyId" required>' + options + '</select>'
                        }),
                        Domus.UI.buildFormRow({
                            label: t('domus', 'Value'),
                            required: true,
                            content: '<input type="number" name="value" step="0.01" min="0" required>'
                        }),
                        Domus.UI.buildFormRow({
                            label: t('domus', 'Valid from'),
                            required: true,
                            content: '<input type="date" name="validFrom" value="' + Domus.Utils.escapeHtml(today) + '" required>'
                        }),
                        Domus.UI.buildFormRow({
                            label: t('domus', 'Valid to'),
                            content: '<input type="date" name="validTo">'
                        })
                    ];

                    const allowMultiple = options.allowMultiple === true;
                    const saveLabel = allowMultiple ? t('domus', 'Save and add another') : t('domus', 'Save');
                    const form = '<form id="domus-unit-distribution-form">' +
                        Domus.UI.buildFormTable(rows) +
                        '<div class="domus-form-actions">' +
                        '<button type="button" id="domus-unit-distribution-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                        (options.onContinue ? '<button type="button" id="domus-unit-distribution-continue">' + Domus.Utils.escapeHtml(t('domus', 'Continue')) + '</button>' : '') +
                        '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(saveLabel) + '</button>' +
                        '</div>' +
                        '</form>';

                    const modal = Domus.UI.openModal({
                        title: t('domus', 'Add {entity}', { entity: t('domus', 'Distribution value') }),
                        content: typeof options.wrapContent === 'function' ? options.wrapContent(form) : form,
                        size: options.size
                    });

                    modal.modalEl.querySelector('#domus-unit-distribution-cancel')?.addEventListener('click', modal.close);
                    modal.modalEl.querySelector('#domus-unit-distribution-continue')?.addEventListener('click', () => {
                        modal.close();
                        options.onContinue?.();
                    });
                    if (defaults.distributionKeyId) {
                        const select = modal.modalEl.querySelector('select[name="distributionKeyId"]');
                        if (select) {
                            select.value = String(defaults.distributionKeyId);
                        }
                    }
                    modal.modalEl.querySelector('#domus-unit-distribution-form')?.addEventListener('submit', function(e) {
                        e.preventDefault();
                        const payload = {};
                        Array.prototype.forEach.call(this.elements, el => {
                            if (el.name) {
                                payload[el.name] = el.value;
                            }
                        });
                        Domus.Api.createUnitDistribution(unit.id, payload)
                            .then(() => {
                                Domus.UI.showNotification(t('domus', '{entity} created.', { entity: t('domus', 'Distribution value') }), 'success');
                                onCreated?.();
                                if (!allowMultiple) {
                                    modal.close();
                                    return;
                                }
                                this.reset();
                                const distSelect = modal.modalEl.querySelector('select[name="distributionKeyId"]');
                                if (distSelect && defaults.distributionKeyId) {
                                    distSelect.value = String(defaults.distributionKeyId);
                                }
                            })
                            .catch(err => Domus.UI.showNotification(err.message, 'error'));
                    });
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function openEditKeyModal(propertyId, distribution, onSaved) {
            if (!Domus.Access.require('managePortfolio')) return;
            if (!canManageDistributions()) {
                Domus.UI.showNotification(t('domus', 'This action is only available for building management.'), 'error');
                return;
            }
            if (!distribution) {
                Domus.UI.showNotification(t('domus', 'Distribution not found.'), 'error');
                return;
            }

            const baseValue = parseBaseConfig(distribution.configJson);
            const rows = [
                Domus.UI.buildFormRow({
                    label: t('domus', 'Name'),
                    required: true,
                    content: '<input type="text" name="name" value="' + Domus.Utils.escapeHtml(distribution.name || '') + '" required>'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Type'),
                    content: '<input type="text" value="' + Domus.Utils.escapeHtml(getTypeLabel(distribution.type)) + '" disabled>'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Valid from'),
                    required: true,
                    content: '<input type="date" name="validFrom" value="' + Domus.Utils.escapeHtml(distribution.validFrom || '') + '" required>'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Valid to'),
                    content: '<input type="date" name="validTo" value="' + Domus.Utils.escapeHtml(distribution.validTo || '') + '">' 
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Base'),
                    helpText: t('domus', 'Base value used to calculate shares.'),
                    content: '<input type="number" name="baseValue" step="0.01" min="0.01" value="' + Domus.Utils.escapeHtml(baseValue) + '">',
                    className: 'domus-distribution-base-row'
                }),
                Domus.UI.buildFormRow({
                    label: t('domus', 'Configuration'),
                    fullWidth: true,
                    content: buildMixedEditor(),
                    className: 'domus-distribution-config-row'
                })
            ];

            const modal = Domus.UI.openModal({
                title: t('domus', 'Edit {entity}', { entity: t('domus', 'Distribution') }),
                content: '<form id="domus-edit-distribution">' + Domus.UI.buildFormTable(rows) +
                    '<div class="domus-form-actions">' +
                    '<button type="button" id="domus-edit-distribution-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                    '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button>' +
                    '</div></form>'
            });

            modal.modalEl.querySelector('#domus-edit-distribution-cancel')?.addEventListener('click', modal.close);
            bindMixedEditor(modal.modalEl, distribution.configJson);
            toggleConfigFields(modal.modalEl, distribution.type);
            modal.modalEl.querySelector('#domus-edit-distribution')?.addEventListener('submit', async function(e) {
                e.preventDefault();
                const payload = {};
                Array.prototype.forEach.call(this.elements, el => {
                    if (el.name && el.name !== 'baseValue') payload[el.name] = el.value;
                });
                if (this.dataset.saving === 'true' || !Domus.Access.require('managePortfolio')) return;
                try { payload.configJson = resolveConfigPayload(distribution.type, this); }
                catch (error) { Domus.UI.showNotification(error.message, 'error'); return; }
                if (isBaseType(distribution.type)) {
                    const oldBaseValue = normalizeBaseValue(parseBaseConfig(distribution.configJson));
                    const newBaseValue = normalizeBaseValue(this.querySelector('input[name="baseValue"]')?.value);
                    if (oldBaseValue !== newBaseValue) {
                        const editMode = await promptDistributionBaseChangeMode();
                        if (!editMode) {
                            return;
                        }
                        payload.editMode = editMode;
                    }
                }
                this.dataset.saving = 'true';
                const submit = modal.modalEl.querySelector('[type="submit"]');
                submit.disabled = true;
                Domus.Api.updateDistribution(propertyId, distribution.id, payload)
                    .then(() => {
                        Domus.UI.showNotification(t('domus', '{entity} updated.', { entity: t('domus', 'Distribution') }), 'success');
                        modal.close();
                        onSaved?.();
                    })
                    .catch(err => Domus.UI.showNotification(err.message, 'error'))
                    .finally(() => { this.dataset.saving = 'false'; submit.disabled = false; });
            });
        }

        function bindTable(containerId, distributions, options = {}) {
            const container = document.getElementById(containerId);
            if (!container) return;
            container.querySelectorAll('tr.domus-distribution-row').forEach(row => {
                const openDistribution = () => {
                    const distId = row.getAttribute('data-distid');
                    const distribution = distributions.find(d => String(d.id) === String(distId));
                    if (options.mode === 'unit') {
                        options.onUnitEdit?.(distribution);
                    } else {
                        options.onPropertyEdit?.(distribution);
                    }
                };
                row.addEventListener('click', event => {
                    if (event.target.closest('a, button, input, select, textarea')) return;
                    openDistribution();
                });
                row.querySelector('.domus-distribution-open')?.addEventListener('click', openDistribution);
            });
        }

        return {
            canManageDistributions,
            loadForProperty,
            loadForUnit,
            renderTable,
            openCreateKeyModal,
            openCreateUnitValueModal,
            getTypeLabel,
            openEditKeyModal,
            bindTable,
            filterList
        };
    })();
    Domus.Allocations = (function() {
        const pendingRequests = new Map();
        function requestId(key) {
            if (!pendingRequests.has(key)) pendingRequests.set(key, Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, '0')).join(''));
            return pendingRequests.get(key);
        }
        function openModal(propertyId, year = Domus.state.currentYear, bookingId = null) {
            if (!Domus.Role.isBuildingMgmtView()) return;
            const escape = Domus.Utils.escapeHtml;
            const team = Domus.state.managementContext?.activeTeamId;
            let closed = false, sequence = 0, selected = null, busy = false;
            const modal = Domus.UI.openModal({
                title: t('domus', 'Cost allocation'), size: 'large',
                onClose: () => { closed = true; sequence++; },
                content: '<div class="domus-form">' + Domus.UI.buildFormTable([
                    Domus.UI.buildFormRow({label: t('domus', 'Year'), content: '<input id="allocation-year" type="number" min="1" max="9999" required value="' + escape(year) + '">'}),
                    Domus.UI.buildFormRow({label: t('domus', 'Booking'), content: '<select id="allocation-booking"></select>'})
                ]) + '<p id="allocation-status" role="status"></p><button type="button" id="allocation-reload">' + escape(t('domus', 'Refresh preview')) + '</button>' +
                '<div id="allocation-preview"></div><div class="domus-form-actions"><button type="button" id="allocation-close">' + escape(t('domus', 'Close')) + '</button></div></div>'
            });
            const root = modal.modalEl;
            const yearInput = root.querySelector('#allocation-year');
            const bookingSelect = root.querySelector('#allocation-booking');
            const status = root.querySelector('#allocation-status');
            const preview = root.querySelector('#allocation-preview');
            const current = ticket => !closed && root.isConnected && ticket === sequence && Domus.Role.isBuildingMgmtView() && team === Domus.state.managementContext?.activeTeamId;
            const money = value => escape(Domus.Utils.formatCurrency(value));
            const setBusy = value => {
                busy = value;
                root.querySelectorAll('button, input, select, textarea').forEach(control => { control.disabled = value; });
            };
            function render(envelope) {
                selected = envelope;
                const snapshot = envelope.snapshot;
                if (snapshot?.schemaVersion !== 1) throw new Error(t('domus', 'Unsupported allocation snapshot.'));
                const keyConfig = snapshot.distributionKey?.config;
                const configSummary = Array.isArray(keyConfig)
                    ? keyConfig.map(part => Domus.Distributions.getTypeLabel(part.type) + ': ' + Domus.Utils.formatNumber(part.weight)).join(' · ')
                    : keyConfig?.base !== undefined ? t('domus', 'Base') + ': ' + Domus.Utils.formatNumber(keyConfig.base) : '';
                const stateLabel = envelope.status === 'draft' ? t('domus', 'Preview') : envelope.status === 'distributed' ? t('domus', 'Finalized') : t('domus', 'Reversed');
                preview.innerHTML = '<h3>' + escape(stateLabel) + '</h3><p>' + escape(snapshot.source?.description || '') + ' · ' + escape(snapshot.accountLabel || '') + '</p>' +
                    '<p>' + escape(snapshot.distributionKey?.name || '') + ' · ' + escape(Domus.Distributions.getTypeLabel(snapshot.distributionKey?.type)) + '</p>' +
                    (configSummary ? '<p>' + escape(configSummary) + '</p>' : '') +
                    '<p>' + escape(t('domus', 'Valid from')) + ': ' + escape(Domus.Utils.formatDate(snapshot.distributionKey?.validFrom)) +
                        ' · ' + escape(t('domus', 'Valid to')) + ': ' + escape(snapshot.distributionKey?.validTo ? Domus.Utils.formatDate(snapshot.distributionKey.validTo) : t('domus', 'Ongoing')) + '</p>' +
                    '<p>' + escape(Domus.Utils.formatDate(snapshot.period?.from)) + ' – ' + escape(Domus.Utils.formatDate(snapshot.period?.to)) + '</p>' +
                    Domus.UI.buildTable([t('domus', 'Unit'), t('domus', 'Amount')], (snapshot.shares || []).map(share => [escape(share.unitLabel || share.unitId), money(share.amount)]), {wrapPanel: false}) +
                    Domus.UI.buildTable([t('domus', 'Total'), t('domus', 'Amount')], [
                        [escape(t('domus', 'Source amount')), money(snapshot.sourceTotal)],
                        [escape(t('domus', 'Allocated amount')), money(snapshot.allocatedTotal)],
                        [escape(t('domus', 'Unrepresented amount')), money(snapshot.unrepresentedTotal)]
                    ], {wrapPanel: false}) +
                    (snapshot.finalizedAt ? '<p>' + escape(t('domus', 'Finalized')) + ': ' + escape(snapshot.finalizedBy || '') + ' · ' + escape(new Date(snapshot.finalizedAt * 1000).toLocaleString()) + '</p>' : '') +
                    (envelope.reversal ? '<p>' + escape(t('domus', 'Reversal reason')) + ': ' + escape(envelope.reversal.reason) + '</p>' : '') +
                    (envelope.status === 'draft' && Domus.Access.can('finalizeDistributions') ? '<button type="button" id="allocation-finalize" class="primary">' + escape(t('domus', 'Finalize allocation')) + '</button>' : '') +
                    (envelope.status === 'distributed' && Domus.Access.can('reverseDistributions') ? '<form id="allocation-reverse-form">' + Domus.UI.buildFormTable([
                        Domus.UI.buildFormRow({label: t('domus', 'Reversal reason'), content: '<textarea id="allocation-reason" maxlength="2000" required></textarea>'})
                    ]) + '<button type="submit">' + escape(t('domus', 'Reverse allocation')) + '</button></form>' : '');
                preview.querySelector('#allocation-finalize')?.addEventListener('click', () => mutate('finalize'));
                preview.querySelector('#allocation-reverse-form')?.addEventListener('submit', event => { event.preventDefault(); mutate('reverse'); });
            }
            async function loadPreview() {
                if (busy) return;
                const ticket = ++sequence;
                selected = null; preview.replaceChildren();
                if (!bookingSelect.value) { status.textContent = t('domus', 'No property bookings available.'); return; }
                status.textContent = t('domus', 'Loading…');
                try {
                    const result = await Domus.Api.previewAllocation(bookingSelect.value);
                    if (!current(ticket)) return;
                    render(result); status.textContent = '';
                } catch (error) { if (current(ticket)) status.textContent = error.message; }
            }
            async function loadBookings() {
                if (busy || !yearInput.checkValidity()) return;
                const ticket = ++sequence;
                selected = null; preview.replaceChildren(); bookingSelect.replaceChildren();
                status.textContent = t('domus', 'Loading…');
                try {
                    const rows = await Domus.Api.getBookings({propertyId, year: Number(yearInput.value)});
                    if (!current(ticket)) return;
                    const bookings = (rows || []).filter(row => !row.unitId && String(row.propertyId) === String(propertyId) && row.distributionKeyId);
                    bookingSelect.innerHTML = bookings.map(row => '<option value="' + escape(row.id) + '">' + escape(row.description || '#' + row.id) + ' · ' + money(row.amount) + '</option>').join('');
                    if (bookingId && bookings.some(row => String(row.id) === String(bookingId))) bookingSelect.value = String(bookingId);
                    bookingId = null;
                    await loadPreview();
                } catch (error) { if (current(ticket)) status.textContent = error.message; }
            }
            async function mutate(operation) {
                const permission = operation === 'finalize' ? 'finalizeDistributions' : 'reverseDistributions';
                if (busy || !selected || !current(sequence) || !Domus.Access.require(permission)) return;
                const envelope = selected;
                const reason = preview.querySelector('#allocation-reason')?.value.trim() || '';
                if (operation === 'reverse' && !reason) return;
                const key = JSON.stringify([team, propertyId, envelope.bookingId, operation, envelope.previewToken, reason]);
                const payload = operation === 'finalize' ? {previewToken: envelope.previewToken, requestId: requestId(key)} : {reason, requestId: requestId(key)};
                const ticket = sequence;
                setBusy(true); status.textContent = t('domus', 'Saving…');
                try {
                    const result = operation === 'finalize'
                        ? await Domus.Api.finalizeAllocation(envelope.bookingId, payload)
                        : await Domus.Api.reverseAllocation(envelope.bookingId, payload);
                    if (!current(ticket)) return;
                    render(result); status.textContent = '';
                } catch (error) {
                    if (current(ticket)) status.textContent = error.message;
                } finally { if (!closed) setBusy(false); }
            }
            root.querySelector('#allocation-close').onclick = modal.close;
            root.querySelector('#allocation-reload').onclick = () => bookingSelect.value ? loadPreview() : loadBookings();
            yearInput.onchange = loadBookings;
            bookingSelect.onchange = loadPreview;
            loadBookings();
        }
        return {openModal};
    })();

    Domus.AllocationReports = (function() {
        function openModal(defaults = {}) {
            if (!Domus.Role.isBuildingMgmtView()) return;
            const escape = Domus.Utils.escapeHtml;
            const team = Domus.state.managementContext?.activeTeamId;
            let sequence = 0, closed = false, busy = false, selected = null;
            const modal = Domus.UI.openModal({
                title: t('domus', 'Allocation reports'), size: 'large',
                onClose: () => { closed = true; sequence++; },
                content: '<div class="domus-form">' + Domus.UI.buildFormTable([
                    Domus.UI.buildFormRow({label: t('domus', 'Property'), content: '<select id="allocation-report-property"></select>'}),
                    Domus.UI.buildFormRow({label: t('domus', 'Unit'), content: '<select id="allocation-report-unit"></select>'}),
                    Domus.UI.buildFormRow({label: t('domus', 'Year'), content: '<input id="allocation-report-year" type="number" min="1900" max="9999" required value="' + escape(defaults.year || Domus.state.currentYear) + '">'})
                ]) + '<p id="allocation-report-status" role="status"></p><button type="button" id="allocation-report-refresh">' + escape(t('domus', 'Refresh preview')) + '</button>' +
                '<div id="allocation-report-report"></div><div id="allocation-report-actions"></div>' +
                '<div class="domus-form-actions"><button type="button" id="allocation-report-close">' + escape(t('domus', 'Close')) + '</button></div></div>'
            });
            const root = modal.modalEl;
            const property = root.querySelector('#allocation-report-property');
            const unit = root.querySelector('#allocation-report-unit');
            const year = root.querySelector('#allocation-report-year');
            const status = root.querySelector('#allocation-report-status');
            const reportElement = root.querySelector('#allocation-report-report');
            const actions = root.querySelector('#allocation-report-actions');
            const current = ticket => !closed && root.isConnected && ticket === sequence && team === Domus.state.managementContext?.activeTeamId && Domus.Role.isBuildingMgmtView();
            const filters = () => ({propertyId: Number(property.value), unitId: unit.value ? Number(unit.value) : null, year: Number(year.value)});
            const money = cents => escape(Domus.Utils.formatCurrency(cents / 100));
            const option = (value, label) => '<option value="' + escape(value) + '">' + escape(label) + '</option>';
            const setBusy = value => {
                busy = value;
                root.querySelectorAll('button, input, select, textarea').forEach(control => { if (control.id !== 'allocation-report-close') control.disabled = value; });
                if (!value) updateActions();
            };
            const error = err => { status.textContent = err?.message || t('domus', 'An error occurred'); };
            function updateActions() {
                actions.innerHTML = '';
                if (busy || !selected || !current(sequence)) return;
                actions.innerHTML = '<div class="domus-form-actions"><button type="button" data-export="md">' + escape(t('domus', 'Download Markdown')) + '</button>' +
                    '<button type="button" data-export="csv">' + escape(t('domus', 'Download CSV')) + '</button></div>';
                if (!Domus.Access.can('addDocuments')) return;
                actions.innerHTML += '<p>' + escape(t('domus', 'Each save creates another document copy. After an error, check Documents before trying again.')) + '</p>' +
                    '<div class="domus-form-actions"><button type="button" data-save="md">' + escape(t('domus', 'Save Markdown as document')) + '</button>' +
                    '<button type="button" data-save="csv">' + escape(t('domus', 'Save CSV as document')) + '</button></div>';
            }
            function render() {
                reportElement.innerHTML = '';
                if (!selected) { updateActions(); return; }
                const report = selected;
                status.textContent = report.provisional
                    ? t('domus', 'Provisional allocation report') : t('domus', 'Allocation report');
                let html = '<p>' + escape(report.property.name) + ' · ' + escape(report.year) + '</p>';
                (report.warnings || []).forEach(message => { html += '<p class="domus-error">' + escape(message) + '</p>'; });
                (report.units || []).forEach(item => {
                    html += '<p><strong>' + escape(item.label) + '</strong></p>';
                    (item.ownerAssignments || []).forEach(assignment => {
                        html += '<p>' + escape(t('domus', 'Owner contacts')) + ': ' + escape(assignment.contacts.map(contact => contact.name).join(', ')) + ' (' +
                            escape(assignment.startDate) + ' – ' + escape(assignment.endDate || t('domus', 'Ongoing')) + ')</p>';
                    });
                });
                const statusLabels = {draft: t('domus', 'Draft'), finalized: t('domus', 'Finalized'), reversed: t('domus', 'Reversed'), unverified: t('domus', 'Unverified'), direct: t('domus', 'Unit allocation')};
                const rows = [];
                (report.rows || []).forEach(row => {
                    rows.push([escape(row.source.date || ''), escape(row.source.description || ''), escape(row.accountLabel), escape(row.distributionKey?.name || t('domus', 'Unit allocation')),
                        escape(statusLabels[row.status] || row.status), {content: money(row.sourceCents), alignRight: true}, {content: money(row.amountCents), alignRight: true}]);
                    const keyConfig = row.distributionKey?.config;
                    const configSummary = Array.isArray(keyConfig)
                        ? keyConfig.map(part => Domus.Distributions.getTypeLabel(part.type) + ': ' + String(part.weight)).join(' · ')
                        : keyConfig?.base !== undefined ? t('domus', 'Base') + ': ' + String(keyConfig.base) : '';
                    if (row.distributionKey) rows.push(['', escape(Domus.Distributions.getTypeLabel(row.distributionKey.type) || ''), '', escape(configSummary),
                        escape(row.distributionKey.validFrom || '') + ' – ' + escape(row.distributionKey.validTo || t('domus', 'Ongoing')), '', '']);
                    const details = (row.shares || []).map(share => escape(share.unitLabel || String(share.unitId)) + ': ' +
                        (share.shareValue !== null && share.shareValue !== undefined ? escape(String(share.shareValue)) + ' / ' + escape(String(share.shareBase)) + ' · ' : '') +
                        money(row.reversal ? 0 : Math.round(share.amount * 100))).join('<br>');
                    rows.push(['', escape(row.period?.from || '') + ' – ' + escape(row.period?.to || ''), '', details, '', '', '']);
                    if (row.reversal) rows.push(['', escape(t('domus', 'Reversal reason')) + ': ' + escape(row.reversal.reason), '', '', '', '', '']);
                });
                html += '<div class="domus-table">' + Domus.UI.buildTable([t('domus', 'Date'), t('domus', 'Description'), t('domus', 'Account'), t('domus', 'Distribution'), t('domus', 'Status'), t('domus', 'Source amount'), t('domus', 'Amount')], rows) + '</div>';
                const summaries = (report.accountTotals || []).map(item => [escape(item.accountLabel), {content: money(item.amountCents), alignRight: true}]);
                summaries.push([escape(t('domus', 'Total')), {content: money(report.totals.amountCents), alignRight: true}]);
                html += '<div class="domus-table">' + Domus.UI.buildTable([t('domus', 'Account subtotal'), t('domus', 'Amount')], summaries) + '</div>' +
                    '<p>' + escape(t('domus', 'Source amount')) + ': ' + money(report.totals.sourceCents) + ' · ' + escape(t('domus', 'Allocated amount')) + ': ' + money(report.totals.allocatedCents) + ' · ' +
                    escape(t('domus', 'Unrepresented amount')) + ': ' + money(report.totals.unrepresentedCents) + '</p>';
                reportElement.innerHTML = html;
                updateActions();
            }
            async function reload(loadUnits = false, initialUnit = '') {
                const ticket = ++sequence;
                selected = null; reportElement.innerHTML = ''; actions.innerHTML = '';
                status.textContent = t('domus', 'Loading…');
                try {
                    if (loadUnits) {
                        unit.innerHTML = option('', t('domus', 'Property allocation overview'));
                        const list = await Domus.Api.getUnits(property.value);
                        if (!current(ticket)) return;
                        unit.innerHTML += (list || []).map(item => option(item.id, item.label)).join('');
                        if ([...unit.options].some(item => item.value === String(initialUnit))) unit.value = String(initialUnit);
                    }
                    if (!property.value || !year.checkValidity()) { status.textContent = t('domus', 'Select a property and valid year.'); return; }
                    const report = await Domus.Api.getAllocationReport(filters());
                    if (!current(ticket)) return;
                    selected = report;
                    render();
                } catch (err) { if (current(ticket)) error(err); }
            }
            actions.addEventListener('click', async event => {
                const button = event.target.closest('button');
                if (!button || busy || !selected || !current(sequence)) return;
                const ticket = sequence;
                const displayed = selected;
                const selectedFilters = filters();
                if (button.dataset.save && !Domus.Access.require('addDocuments')) return;
                setBusy(true);
                try {
                    if (button.dataset.export) {
                        const format = button.dataset.export;
                        const blob = await Domus.Api.downloadAllocationReport({...selectedFilters, previewToken: displayed.previewToken}, format);
                        if (!current(ticket)) return;
                        const url = URL.createObjectURL(blob); const link = document.createElement('a');
                        link.href = url; link.download = 'Allocation_' + selectedFilters.propertyId + '_' + (selectedFilters.unitId || 'property') + '_' + selectedFilters.year + '.' + format;
                        link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
                    } else if (button.dataset.save) {
                        await Domus.Api.saveAllocationReport({...selectedFilters, format: button.dataset.save, previewToken: displayed.previewToken});
                        if (current(ticket)) status.textContent = t('domus', 'Allocation report saved to Documents.');
                    }
                } catch (err) { if (current(ticket)) error(err); }
                finally { if (current(ticket)) { busy = false; root.querySelectorAll('button, input, select, textarea').forEach(control => { control.disabled = false; }); updateActions(); } }
            });
            root.querySelector('#allocation-report-close').addEventListener('click', modal.close);
            root.querySelector('#allocation-report-refresh').addEventListener('click', () => property.value ? reload() : loadProperties());
            property.addEventListener('change', () => reload(true));
            unit.addEventListener('change', () => reload());
            year.addEventListener('change', () => reload());
            function loadProperties() {
                const ticket = ++sequence;
                status.textContent = t('domus', 'Loading…');
                Domus.Api.getProperties().then(list => {
                    if (!current(ticket)) return;
                    property.innerHTML = (list || []).map(item => option(item.id, item.name)).join('');
                    if ([...property.options].some(item => item.value === String(defaults.propertyId))) property.value = String(defaults.propertyId);
                    if (!property.value) { status.textContent = t('domus', 'No properties available.'); return; }
                    reload(true, defaults.unitId || '');
                }).catch(err => { if (current(ticket)) error(err); });
            }
            loadProperties();
        }
        return {openModal};
    })();

    /**
     * Router mapping view identifiers to renderers
     */
})();
