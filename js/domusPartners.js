/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

(function() {
    'use strict';

    window.Domus = window.Domus || {};

    Domus.Partners = (function() {
        const listState = { partners: [], type: '', query: '' };

        function updateNavSearch() {
            Domus.Navigation.setPrimarySearch({
                views: ['partners'],
                label: t('domus', 'Search contacts'),
                placeholder: t('domus', 'Search contacts, addresses or email'),
                value: listState.query,
                onInput: value => {
                    listState.query = value || '';
                    renderPartnersTable();
                }
            });
        }

        function getPartnerTypeOptions() {
            return [
                { value: 'tenant', label: t('domus', 'Tenant') },
                { value: 'owner', label: t('domus', 'Owner') },
                { value: 'buildingManagement', label: t('domus', 'Building Management') },
                { value: 'contractor', label: t('domus', 'Contractor') },
                { value: 'facilities', label: t('domus', 'Facilities') }
            ];
        }

        function getPartnerTypeLabel(type) {
            const match = getPartnerTypeOptions().find(option => option.value === type);
            return match?.label || type || t('domus', 'Contact');
        }

        function renderPartnerTypeBadge(type) {
            return '<span class="domus-badge domus-badge-muted">' +
                Domus.Utils.escapeHtml(getPartnerTypeLabel(type)) +
                '</span>';
        }

        function getPartnerMasterdataStatus(partner) {
            let total = 0;
            let completed = 0;

            const addField = (value) => {
                total += 1;
                if (Domus.Utils.isValueFilled(value)) {
                    completed += 1;
                }
            };

            addField(partner?.name);
            addField(partner?.partnerType);
            addField(partner?.street);
            addField(partner?.zip);
            addField(partner?.city);
            addField(partner?.country);
            addField(partner?.email);
            addField(partner?.phone);

            return { completed, total };
        }

        function normalizePartnerList(partners, fallbackName) {
            const normalized = (partners || [])
                .filter(partner => partner && (partner.name || partner.email || partner.phone))
                .map(partner => partner);
            if (normalized.length) {
                return normalized;
            }
            return fallbackName ? [{ name: fallbackName }] : [];
        }

        function renderPartnerContact(partner, options = {}) {
            const name = Domus.Utils.escapeHtml(partner?.name || options.fallbackName || '');
            if (!name && !options.hideName) {
                return '';
            }
            const email = partner?.email || '';
            const phone = partner?.phone || '';
            const actions = [];
            if (email) {
                const mailto = 'mailto:' + encodeURIComponent(email);
                const label = t('domus', 'Email');
                actions.push(
                    '<a class="domus-partner-action domus-icon-only-button" href="' + Domus.Utils.escapeHtml(mailto) + '"' +
                    ' aria-label="' + Domus.Utils.escapeHtml(label) + '" title="' + Domus.Utils.escapeHtml(label) + '">' +
                    '<span class="domus-icon domus-icon-mail" aria-hidden="true"></span>' +
                    '<span class="domus-visually-hidden">' + Domus.Utils.escapeHtml(label) + '</span>' +
                    '</a>'
                );
            }
            if (phone) {
                const label = t('domus', 'Show phone number');
                actions.push(
                    '<button type="button" class="domus-partner-action domus-icon-only-button domus-partner-phone-button"' +
                    ' aria-expanded="false"' +
                    ' aria-label="' + Domus.Utils.escapeHtml(label) + '" title="' + Domus.Utils.escapeHtml(label) + '">' +
                    '<span class="domus-icon domus-icon-call" aria-hidden="true"></span>' +
                    '<span class="domus-visually-hidden">' + Domus.Utils.escapeHtml(label) + '</span>' +
                    '</button>'
                );
            }
            const phoneLabel = phone
                ? '<span class="domus-partner-phone" aria-live="polite">' + Domus.Utils.escapeHtml(phone) + '</span>'
                : '';
            const actionsHtml = actions.length ? '<span class="domus-partner-actions">' + actions.join('') + '</span>' : '';
            const partnerId = partner?.id;
            const nameHtml = (options.linkNameToDetail && partnerId)
                ? '<a class="domus-link domus-partner-name domus-partner-name-link" href="' + Domus.Utils.escapeHtml(Domus.Router.url('partnerDetail', [partnerId])) + '" data-partner-id="' + Domus.Utils.escapeHtml(String(partnerId)) + '">' + name + '</a>'
                : '<span class="domus-partner-name">' + name + '</span>';
            if (options.hideName && !actions.length) return '';
            const className = options.className ? ' ' + Domus.Utils.escapeHtml(options.className) : '';
            return '<span class="domus-partner-contact' + className + '">' +
                (options.hideName ? '' : nameHtml) +
                actionsHtml +
                phoneLabel +
                '</span>';
        }

        function renderPartnerContactList(partners, options = {}) {
            const normalized = normalizePartnerList(partners, options.fallbackName);
            if (!normalized.length) {
                return options.emptyLabel ? Domus.Utils.escapeHtml(options.emptyLabel) : '';
            }
            return '<span class="domus-partner-list">' +
                normalized.map(partner => renderPartnerContact(partner)).join('') +
                '</span>';
        }

        function normalizePhoneHref(phone) {
            const rawValue = String(phone || '').trim();
            const sanitizedValue = rawValue.replace(/[^\d+]/g, '');
            return sanitizedValue || rawValue;
        }

        function buildHeroContactAction(iconClass, label, href, value) {
            if (!value) {
                return '';
            }
            return '<a class="domus-hero-meta-action" href="' + Domus.Utils.escapeHtml(href) + '"' +
                ' aria-label="' + Domus.Utils.escapeHtml(label) + '"' +
                ' title="' + Domus.Utils.escapeHtml(label) + '">' +
                '<span class="domus-icon ' + Domus.Utils.escapeHtml(iconClass) + '" aria-hidden="true"></span>' +
                '<span>' + Domus.Utils.escapeHtml(value) + '</span>' +
                '</a>';
        }

        function buildPartnerHeroMeta(partner) {
            const contactActions = [
                partner?.phone ? buildHeroContactAction('domus-icon-call', t('domus', 'Phone'), 'tel:' + normalizePhoneHref(partner.phone), partner.phone) : '',
                partner?.email ? buildHeroContactAction('domus-icon-mail', t('domus', 'Email'), 'mailto:' + encodeURIComponent(partner.email), partner.email) : ''
            ].filter(Boolean);

            if (!contactActions.length) {
                return '';
            }

            return contactActions.map(action => '<div class="domus-hero-meta-line">' + action + '</div>').join('');
        }

        function bindContactActions(container = document) {
            container.querySelectorAll('.domus-partner-phone-button').forEach(button => {
                if (button.dataset.domusBound === 'true') {
                    return;
                }
                button.dataset.domusBound = 'true';
                button.addEventListener('click', () => {
                    const wrapper = button.closest('.domus-partner-contact');
                    const phoneLabel = wrapper?.querySelector('.domus-partner-phone');
                    if (!phoneLabel) {
                        return;
                    }
                    phoneLabel.classList.toggle('is-visible');
                    const expanded = phoneLabel.classList.contains('is-visible');
                    button.setAttribute('aria-expanded', expanded ? 'true' : 'false');
                });
            });
            container.querySelectorAll('.domus-partner-name-link').forEach(button => {
                if (button.dataset.domusBound === 'true') {
                    return;
                }
                button.dataset.domusBound = 'true';
                button.addEventListener('click', event => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
                        return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    const partnerId = button.getAttribute('data-partner-id');
                    if (!partnerId) {
                        return;
                    }
                    Domus.Router.navigate('partnerDetail', [partnerId]);
                });
            });
        }

        function renderInline(partners, options = {}) {
            const includeTypeColumn = options.includeTypeColumn !== false;
            const includeEmailColumn = options.includeEmailColumn !== false;
            const headers = [t('domus', 'Name')];
            if (includeTypeColumn) {
                headers.push(t('domus', 'Type'));
            }
            if (includeEmailColumn) {
                headers.push(t('domus', 'Email'));
            }
            const rows = (partners || []).map(partner => {
                const cells = [renderPartnerContact(partner, { linkNameToDetail: options.linkNameToDetail === true })];
                if (includeTypeColumn) {
                    cells.push(Domus.Utils.escapeHtml(getPartnerTypeLabel(partner.partnerType)));
                }
                if (includeEmailColumn) {
                    cells.push(Domus.Utils.escapeHtml(partner.email || ''));
                }
                return cells;
            });
            return Domus.UI.buildTable(headers, rows, {
                wrapPanel: false,
                showHeader: options.showHeader !== false
            });
        }

        function renderList() {
            const view = Domus.Router.beginView();
            updateNavSearch();
            Domus.UI.showLoading(t('domus', 'Loading {entity}…', { entity: t('domus', 'Contacts') }));
            const typeOptions = [{ value: '', label: t('domus', 'All types') }].concat(getPartnerTypeOptions());
            Domus.Api.getPartners(listState.type)
                .then(partners => {
                    if (!view.isCurrent()) return;
                    listState.partners = partners || [];
                    const toolbar = '<div class="domus-toolbar">' +
                        Domus.UI.buildScopeAddButton('domus-icon-partner', t('domus', 'Add contact'), {
                            id: 'domus-partner-create',
                            className: 'primary'
                        }) +
                        '</div>' +
                        '<div class="domus-toolbar">' +
                        '<label class="domus-inline-label">' + Domus.Utils.escapeHtml(t('domus', 'Type')) + ' <select id="domus-partner-filter">' +
                        typeOptions.map(option => '<option value="' + Domus.Utils.escapeHtml(option.value) + '">' + Domus.Utils.escapeHtml(option.label) + '</option>').join('') +
                        '</select></label>' +
                        '</div>';
                    Domus.UI.renderContent(toolbar + '<div id="domus-partners-results"></div>');
                    document.getElementById('domus-partner-filter').value = listState.type;
                    bindList(view);
                    renderPartnersTable();
                })
                .catch(err => { if (view.isCurrent()) Domus.UI.showError(err.message); });
        }

        function bindList(view) {
            let filterRequest = 0;
            document.getElementById('domus-partner-create')?.addEventListener('click', openCreateModal);
            bindEmptyCreateAction();
            document.getElementById('domus-partner-filter')?.addEventListener('change', function() {
                const request = ++filterRequest;
                listState.type = this.value;
                Domus.Api.getPartners(listState.type)
                    .then(partners => {
                        if (!view.isCurrent() || request !== filterRequest) return;
                        listState.partners = partners || [];
                        renderPartnersTable();
                    })
                    .catch(err => { if (view.isCurrent() && request === filterRequest) Domus.UI.showError(err.message); });
            });
            Domus.UI.bindRowNavigation();
        }

        function bindEmptyCreateAction() {
            document.getElementById('domus-partners-empty-create')?.addEventListener('click', openCreateModal);
        }

        function renderPartnersTable() {
            const query = Domus.Utils.normalizeSearchValue(listState.query);
            const partners = listState.partners.filter(partner => {
                if (listState.type && partner.partnerType !== listState.type) {
                    return false;
                }
                const searchText = Domus.Utils.normalizeSearchValue([
                    partner.name, partner.email, partner.phone, partner.street,
                    partner.zip, partner.city, partner.country, partner.customerRef, partner.notes
                ].filter(Boolean).join(' '));
                return !query || searchText.includes(query);
            });
            const rows = partners.map(p => ({
                cells: [
                    renderPartnerContact(p, { linkNameToDetail: true }),
                    Domus.Utils.escapeHtml(getPartnerTypeLabel(p.partnerType)),
                    Domus.Utils.escapeHtml(p.email || '')
                ],
                dataset: { navigate: 'partnerDetail', args: p.id }
            }));
            const hasRows = rows.length > 0;
            const table = Domus.UI.buildTable([
                t('domus', 'Name'), t('domus', 'Type'), t('domus', 'Email')
            ], rows);
            const emptyState = Domus.UI.buildEmptyStateAction(
                t('domus', 'There is no {entity} yet. Create the first one', {
                    entity: t('domus', 'Contacts')
                }),
                {
                    iconClass: 'domus-icon-partner',
                    actionId: 'domus-partners-empty-create'
                }
            );
            const results = document.getElementById('domus-partners-results');
            if (results) {
                results.innerHTML = hasRows ? table : (query || listState.type)
                    ? Domus.UI.buildOverviewList([], {
                        emptyMessage: t('domus', 'No matching {entity} found.', { entity: t('domus', 'Contacts') })
                    })
                    : emptyState;
            }
            Domus.UI.bindRowNavigation();
            bindEmptyCreateAction();
            bindContactActions();
        }

        function openCreateModal(defaults = {}, onCreated, options = {}) {
            const title = options.title || t('domus', 'Add contact');
            const successMessage = options.successMessage || t('domus', '{entity} created.', { entity: t('domus', 'Contact') });
            const content = buildPartnerForm(defaults, {
                partnerTypeConfig: options.partnerTypeConfig,
                partnerTypeOptions: options.partnerTypeOptions
            });
            const wrappedContent = typeof options.wrapContent === 'function' ? options.wrapContent(content) : content;
            const modal = Domus.UI.openModal({
                title,
                content: wrappedContent,
                size: options.size
            });
            bindPartnerForm(modal, data => Domus.Api.createPartner(data)
                .then(created => {
                    Domus.UI.showNotification(successMessage, 'success');
                    modal.close();
                    if (typeof onCreated === 'function') {
                        onCreated(created);
                    } else {
                        renderList();
                    }
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error')));
        }

        function renderDetail(id) {
            const view = Domus.Router.beginView();
            Domus.Navigation.clearPrimarySearch();
            Domus.UI.showLoading(t('domus', 'Loading {entity}…', { entity: t('domus', 'Contact') }));
            Domus.Api.get('/partners/' + id)
                .then(partner => {
                    if (!view.isCurrent()) return;
                    const tenancies = Domus.Tenancies.filterForView(partner.tenancies || []);
                    const tenancyLabels = Domus.Role.getTenancyLabels();
                    const documentActionsEnabled = Domus.Role.hasCapability('manageDocuments');
                    const supportsTenancyRelations = ['owner', 'tenant'].includes(String(partner.partnerType || '').toLowerCase());
                    const masterdataStatus = getPartnerMasterdataStatus(partner);
                    const masterdataIndicator = Domus.UI.buildCompletionIndicator(t('domus', 'Contact details'), masterdataStatus.completed, masterdataStatus.total, {
                        id: 'domus-partner-masterdata'
                    });
                    const partnerTypeLabel = getPartnerTypeLabel(partner.partnerType);
                    const menuActions = [
                        Domus.UI.buildIconLabelButton('domus-icon-delete', t('domus', 'Delete'), {permission: 'deleteRecords',
                            id: 'domus-partner-delete',
                            className: 'domus-action-menu-item'
                        })
                    ];
                    const actionMenu = Domus.UI.buildActionMenu(menuActions, {
                        label: t('domus', 'More actions'),
                        ariaLabel: t('domus', 'More actions')
                    });
                    const contactMeta = buildPartnerHeroMeta(partner);
                    const renterAccessBadge = partner.partnerType === 'tenant' && Domus.state.managementContext?.mode === 'team'
                        ? '<span id="domus-partner-renter-access-badge" class="domus-badge domus-badge-warning">' +
                            Domus.Utils.escapeHtml(t('domus', 'Renter Access pending')) + '</span>'
                        : '';
                    const hero = Domus.UI.buildDetailHero({
                        indicator: '<div class="domus-hero-indicator domus-partner-hero-indicator">' +
                            '<span class="domus-icon domus-icon-partner" aria-hidden="true"></span></div>',
                        title: partner.name,
                        badges: (partnerTypeLabel ? '<span class="domus-badge">' + Domus.Utils.escapeHtml(partnerTypeLabel) + '</span>' : '') + renterAccessBadge,
                        meta: contactMeta,
                        actions: actionMenu,
                        status: masterdataIndicator
                    });

                    const tenanciesHeader = Domus.UI.buildSectionHeader(tenancyLabels.plural);
                    const documentsHeader = Domus.UI.buildSectionHeader(t('domus', 'Documents'), documentActionsEnabled ? {
                        id: 'domus-partner-document-create',
                        title: t('domus', 'Add {entity}', { entity: t('domus', 'Document') }),
                        iconClass: 'domus-icon-add'
                    } : null);
                    const infoList = Domus.UI.buildInfoList([
                        { label: t('domus', 'Street'), value: partner.street },
                        { label: t('domus', 'ZIP'), value: partner.zip },
                        { label: t('domus', 'City'), value: partner.city },
                        { label: t('domus', 'Country'), value: partner.country },
                        { label: t('domus', 'Email'), value: partner.email },
                        { label: t('domus', 'Phone'), value: partner.phone }
                    ], {
                        className: 'domus-info-list-compact'
                    });
                    const tenancyPanel = supportsTenancyRelations
                        ? '<div class="domus-panel">' + tenanciesHeader + '<div class="domus-panel-body">' +
                            Domus.Tenancies.renderInline(tenancies, {
                                hidePartnersColumn: true,
                                statusAsBadge: true
                            }) + '</div></div>'
                        : '';
                    const documentsPanel = '<div class="domus-panel domus-panel-half">' + documentsHeader + '<div class="domus-panel-body">' +
                        Domus.Documents.renderLatestList('partner', id, {
                            pageSize: 10,
                            containerId: `domus-partner-documents-${id}`,
                            emptyActionId: 'domus-partner-documents-empty-create',
                            onEmptyAction: () => {
                                Domus.Documents.openLinkModal('partner', id, () => renderDetail(id));
                            }
                        }) + '</div></div>';

                    const content = '<div class="domus-detail domus-dashboard">' +
                        Domus.UI.buildBackButton('partners') +
                        hero +
                        '<div class="domus-panel-row">' +
                        '<div class="domus-panel domus-panel-half">' + '<div class="domus-panel-header"><h3>' + Domus.Utils.escapeHtml(t('domus', 'Contact details')) + '</h3></div>' +
                        '<div class="domus-panel-body">' + infoList + '</div></div>' +
                        documentsPanel +
                        '</div>' +
                        tenancyPanel +
                        (partner.partnerType === 'tenant' && Domus.state.managementContext?.mode === 'team'
                            ? '<section class="domus-panel"><div class="domus-panel-header"><h3>' + Domus.Utils.escapeHtml(t('domus', 'Pending review')) + '</h3></div><div class="domus-panel-body" id="domus-partner-corrections" role="status"></div></section>'
                            : '') +
                        '<section class="domus-panel">' + Domus.UI.buildSectionHeader(t('domus', 'Activity'), {
                            id: 'domus-partner-activity-create', title: t('domus', 'Add {entity}', { entity: t('domus', 'Action log entry') }), iconClass: 'domus-icon-add'
                        }) + '<div class="domus-panel-body">' + Domus.ActionLog.renderList('partner', id, {
                            entityLabel: partner.name, emptyActionId: 'domus-partner-activity-empty-create'
                        }) + '</div></section>' +
                        '</div>';
                    Domus.UI.renderContent(content);
                    Domus.UI.bindBackButtons();
                    Domus.UI.bindActionMenus();
                    bindDetailActions(id);
                    Domus.ActionLog.bindCreateButtons(['domus-partner-activity-create'], {
                        entityType: 'partner', entityId: id, entityLabel: partner.name, onSaved: () => renderDetail(id)
                    });
                    const accessBadge = document.getElementById('domus-partner-renter-access-badge');
                    if (accessBadge) renderRenterAccessBadge(partner, accessBadge, Domus.state.managementContext.activeTeamId);
                    const correctionPanel = document.getElementById('domus-partner-corrections');
                    if (correctionPanel) Domus.Tenancies.renderCorrectionReview(id, correctionPanel, Domus.state.managementContext.activeTeamId);
                })
                .catch(err => { if (view.isCurrent()) Domus.UI.showError(err.message); });
        }

        async function renderRenterAccessBadge(partner, badge, teamId) {
            if (!badge?.isConnected) return;
            const path = `/teams/${encodeURIComponent(teamId)}/partners/${partner.id}/account`;
            try {
                const account = await Domus.Api.get(path);
                if (!badge.isConnected) return;
                const linked = Boolean(account.ncUserId);
                const available = linked && account.accountEnabled === true;
                const label = linked
                    ? (available ? t('domus', 'Renter Access available') : t('domus', 'Renter Access pending'))
                    : t('domus', 'No account linked');
                const badgeClass = available ? 'domus-badge-success' : 'domus-badge-warning';
                const href = linked ? OC.generateUrl('/settings/users') : '#';
                const attributes = linked
                    ? ' target="_blank" rel="noopener" title="' + Domus.Utils.escapeHtml(t('domus', 'Linked account: {userId}', { userId: account.ncUserId })) + '"'
                    : ' aria-haspopup="dialog"';
                badge.outerHTML = '<a id="domus-partner-renter-access-badge" class="domus-badge ' + badgeClass + '" href="' +
                    Domus.Utils.escapeHtml(href) + '"' + attributes + '>' + Domus.Utils.escapeHtml(label) + '</a>';
                if (linked) return;
                if (!Domus.Access.can('manageRenterAccess')) {
                    document.getElementById('domus-partner-renter-access-badge')?.removeAttribute('href');
                    return;
                }
                document.getElementById('domus-partner-renter-access-badge')?.addEventListener('click', event => {
                    event.preventDefault();
                    const modal = Domus.UI.openModal({
                        title: t('domus', 'Online access'),
                        size: 'online-access',
                        content: '<div class="domus-online-access-modal-body" role="status"></div>'
                    });
                    const panel = modal.modalEl.querySelector('.domus-online-access-modal-body');
                    renderOnlineAccess(partner, panel, teamId, '', () => renderRenterAccessBadge(partner,
                        document.getElementById('domus-partner-renter-access-badge'), teamId));
                });
            } catch (error) {
                if (badge.isConnected) {
                    badge.textContent = t('domus', 'Renter Access pending');
                    badge.className = 'domus-badge domus-badge-warning';
                    badge.title = error.message;
                }
            }
        }

        async function renderOnlineAccess(partner, panel, teamId, notice = '', onChanged = () => {}) {
            const path = `/teams/${encodeURIComponent(teamId)}/partners/${partner.id}/account`;
            const escape = Domus.Utils.escapeHtml;
            try {
                const account = await Domus.Api.get(path);
                if (!panel.isConnected) return;
                if (account.ncUserId) {
                    const status = account.accountEnabled === null ? t('domus', 'Account unavailable')
                        : account.accountEnabled ? t('domus', 'Account enabled') : t('domus', 'Account disabled');
                    panel.innerHTML = '<div class="domus-online-access-section"><h4>' + escape(t('domus', 'Linked account')) +
                        '</h4><p class="domus-online-account">' + escape(account.ncUserId) + '</p><p>' + escape(status) + '</p></div>';
                    return;
                }
                panel.innerHTML = '<div class="domus-online-access-intro"><span class="domus-badge domus-badge-warning">' + escape(t('domus', 'No account linked')) + '</span>' +
                    '<p>' + escape(t('domus', 'A linked account can access this contact and all linked tenancies.')) + '</p></div>' +
                    '<section class="domus-online-access-section"><h4>' + escape(t('domus', 'Email')) + '</h4>' +
                    '<p class="domus-online-account' + (!partner.email ? ' domus-online-access-hint' : '') + '">' + escape(partner.email || t('domus', 'Add an email address to this contact first.')) + '</p>' +
                    '<button type="button" class="primary" data-account-create' + (!partner.email ? ' disabled' : '') + '>' + escape(t('domus', 'Create or link account by email')) + '</button></section>' +
                    '<details class="domus-online-access-existing"><summary>' + escape(t('domus', 'Link an existing account by user ID')) + '</summary><form data-account-form>' +
                    '<label>' + escape(t('domus', 'Nextcloud user ID')) + '<input name="ncUserId" required maxlength="255" autocomplete="off"></label>' +
                    '<div class="domus-online-access-actions"><button type="submit">' + escape(t('domus', 'Link account')) + '</button></div></form></details>' +
                    '<p data-account-notice role="status">' + escape(notice) + '</p>';
                const link = async data => {
                    panel.querySelectorAll('button').forEach(button => { button.disabled = true; });
                    let message = '';
                    try {
                        const result = await Domus.Api.post(path, data);
                        if (result.needsGuest) {
                            const ncUserId = await Domus.Api.createGuestAccount(teamId, result);
                            await Domus.Api.post(path, { ncUserId });
                        }
                    } catch (error) {
                        message = error.message;
                    }
                    if (panel.isConnected) await renderOnlineAccess(partner, panel, teamId, message, onChanged);
                    if (!message) onChanged();
                };
                panel.querySelector('[data-account-create]').addEventListener('click', () => link({}));
                panel.querySelector('[data-account-form]').addEventListener('submit', event => {
                    event.preventDefault();
                    const ncUserId = event.currentTarget.elements.ncUserId.value.trim();
                    if (ncUserId) link({ ncUserId });
                });
            } catch (error) {
                if (panel.isConnected) panel.textContent = error.message;
            }
        }

        function bindDetailActions(id) {
            const detailsBtn = document.getElementById('domus-partner-masterdata');
            const deleteBtn = document.getElementById('domus-partner-delete');

            detailsBtn?.addEventListener('click', (event) => {
                event.preventDefault();
                openPartnerModal(id, 'view');
            });
            deleteBtn?.addEventListener('click', async () => {
                deleteBtn.disabled = true;
                try {
                    const summary = await Domus.Api.getPartnerDeletionSummary(id);
                    if (summary.relationCount > 0 && !summary.tenancy) {
                        Domus.UI.showNotification(t('domus', 'Partner is linked and cannot be deleted.'), 'error');
                        return;
                    }
                    const tenancy = summary.tenancy;
                    const confirmed = await Domus.UI.confirmAction({
                        message: tenancy
                            ? t('domus', 'This renter is only linked to tenancy {tenancy}. Delete the renter and this tenancy? Other contacts will remain, but their links to this tenancy will be removed. This cannot be undone.', {
                                tenancy: [tenancy.unitLabel, tenancy.startDate].filter(Boolean).join(' · ') || String(tenancy.id)
                            })
                            : t('domus', 'Delete {entity}?', { entity: t('domus', 'Contact') }),
                        confirmLabel: tenancy ? t('domus', 'Delete renter and tenancy') : t('domus', 'Delete')
                    });
                    if (!confirmed) return;
                    await Domus.Api.deletePartner(id, tenancy?.id);
                    Domus.UI.showNotification(tenancy
                        ? t('domus', 'Renter and tenancy deleted.')
                        : t('domus', '{entity} deleted.', { entity: t('domus', 'Contact') }), 'success');
                    Domus.Router.back('partners');
                } catch (error) {
                    Domus.UI.showNotification(error.message, 'error');
                } finally {
                    deleteBtn.disabled = false;
                }
            });

            document.getElementById('domus-partner-document-create')?.addEventListener('click', () => {
                Domus.Documents.openLinkModal('partner', id, () => renderDetail(id));
            });
        }

        function openPartnerModal(id, mode = 'edit', onSaved) {
            Domus.Api.get('/partners/' + id)
                .then(partner => {
                    let modal;
                    const headerActions = [];
                    if (mode === 'view') {
                        headerActions.push(Domus.UI.buildModalAction(t('domus', 'Edit'), () => {
                            modal?.close();
                            openPartnerModal(id, 'edit');
                        }));
                    }

                    modal = Domus.UI.openModal({
                        title: mode === 'view' ? t('domus', 'Contact details') : t('domus', 'Edit contact'),
                        content: buildPartnerForm(partner, { mode }),
                        headerActions
                    });
                    bindPartnerForm(modal, data => Domus.Api.updatePartner(id, data)
                        .then(() => {
                            Domus.UI.showNotification(t('domus', '{entity} updated.', { entity: t('domus', 'Contact') }), 'success');
                            modal.close();
                            if (onSaved) onSaved();
                            else renderDetail(id);
                        })
                        .catch(err => Domus.UI.showNotification(err.message, 'error')),
                    { mode });
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function bindPartnerForm(modalContext, onSubmit, options = {}) {
            const form = modalContext.modalEl.querySelector('#domus-partner-form');
            const mode = options.mode || 'edit';
            const cancel = modalContext.modalEl.querySelector('#domus-partner-cancel');
            const closeBtn = modalContext.modalEl.querySelector('#domus-partner-close');

            if (mode === 'view') {
                closeBtn?.addEventListener('click', modalContext.close);
                form?.addEventListener('submit', function(e) {
                    e.preventDefault();
                    modalContext.close();
                });
                return;
            }

            modalContext.protectChanges();
            cancel?.addEventListener('click', modalContext.requestClose);
            form?.addEventListener('submit', function(e) {
                e.preventDefault();
                const data = {};
                Array.prototype.forEach.call(form.elements, el => { if (el.name) data[el.name] = el.value; });
                if (!data.name) {
                    Domus.UI.showNotification(t('domus', 'Name is required.'), 'error');
                    return;
                }
                if (!data.partnerType) {
                    Domus.UI.showNotification(t('domus', 'Partner type is required.'), 'error');
                    return;
                }
                onSubmit(data);
            });
        }

        function renderDisplay(value) {
            const safeValue = value || value === 0 ? String(value) : '';
            return '<div class="domus-form-value-text">' + Domus.Utils.escapeHtml(safeValue) + '</div>';
        }

        function inputField(name, label, value, opts = {}) {
            const isView = opts.isView;
            const required = opts.required && !isView;
            const attrs = [`name="${Domus.Utils.escapeHtml(name)}"`];
            if (opts.type) attrs.push(`type="${Domus.Utils.escapeHtml(opts.type)}"`);
            if (required) attrs.push('required');
            if (isView) attrs.push('disabled');
            const content = opts.isTextarea
                ? `<textarea ${attrs.join(' ')}>${value ? Domus.Utils.escapeHtml(String(value)) : ''}</textarea>`
                : `<input ${attrs.join(' ')} value="${value ? Domus.Utils.escapeHtml(String(value)) : ''}">`;
            return Domus.UI.buildFormRow({
                label,
                required,
                content: isView ? renderDisplay(value) : content,
                className: opts.className
            });
        }

        function selectField(name, label, options, selected, opts = {}) {
            const isView = opts.isView;
            const current = selected || options[0]?.value;
            const attrs = ['name="' + Domus.Utils.escapeHtml(name) + '"'];
            if (opts.disabled) {
                attrs.push('disabled');
            }
            if (opts.required && !isView) {
                attrs.push('required');
            }
            const content = isView
                ? renderDisplay(options.find(opt => opt.value === current)?.label || current)
                : '<select ' + attrs.join(' ') + '>' +
                options.map(opt => '<option value="' + Domus.Utils.escapeHtml(opt.value) + '"' + (opt.value === current ? ' selected' : '') + '>' + Domus.Utils.escapeHtml(opt.label) + '</option>').join('') +
                '</select>';
            return Domus.UI.buildFormRow({
                label,
                required: opts.required && !isView,
                content,
                className: opts.className
            });
        }

        function buildPartnerFields(partner, options = {}) {
            const mode = options.mode || 'edit';
            const isView = mode === 'view';
            const rowClassName = options.rowClassName;
            const partnerTypeConfig = options.partnerTypeConfig || Domus.Permission.getPartnerTypeConfig();
            const partnerTypeOptions = options.partnerTypeOptions || getPartnerTypeOptions();
            const defaultPartnerType = partner?.partnerType || partnerTypeConfig.defaultType;
            const hiddenFields = [];

            if (partnerTypeConfig.hideField && defaultPartnerType) {
                hiddenFields.push('<input type="hidden" name="partnerType" value="' + Domus.Utils.escapeHtml(defaultPartnerType) + '">');
            }

            const rows = [
                inputField('name', t('domus', 'Name'), partner?.name || '', { required: true, isView, className: rowClassName }),
                ...(partnerTypeConfig.hideField ? [] : [selectField('partnerType', t('domus', 'Type'), partnerTypeOptions, defaultPartnerType, {
                    disabled: partnerTypeConfig.disabled || (partner?.ncUserId && !Domus.Access.can('manageRenterAccess')),
                    required: true,
                    isView,
                    className: rowClassName
                })]),
                inputField('street', t('domus', 'Street'), partner?.street || '', { isView, className: rowClassName }),
                inputField('zip', t('domus', 'ZIP'), partner?.zip || '', { isView, className: rowClassName }),
                inputField('city', t('domus', 'City'), partner?.city || '', { isView, className: rowClassName }),
                inputField('country', t('domus', 'Country'), partner?.country || '', { isView, className: rowClassName }),
                inputField('email', t('domus', 'Email'), partner?.email || '', { type: 'email', isView, className: rowClassName }),
                inputField('phone', t('domus', 'Phone'), partner?.phone || '', { isView, className: rowClassName })
            ];

            return { rows, hiddenFields };
        }

        function buildPartnerForm(partner, options = {}) {
            const mode = options.mode || 'edit';
            const isView = mode === 'view';
            const fields = buildPartnerFields(partner, {
                mode,
                partnerTypeConfig: options.partnerTypeConfig,
                partnerTypeOptions: options.partnerTypeOptions
            });

            const actions = isView
                ? '<div class="domus-form-actions"><button type="button" id="domus-partner-close">' + Domus.Utils.escapeHtml(t('domus', 'Close')) + '</button></div>'
                : '<div class="domus-form-actions">' +
                '<button type="button" id="domus-partner-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button>' +
                '</div>';

            return '<div class="domus-form">' +
                '<form id="domus-partner-form" data-mode="' + Domus.Utils.escapeHtml(mode) + '">' +
                fields.hiddenFields.join('') +
                Domus.UI.buildFormTable(fields.rows) +
                actions +
                '</form>' +
                '</div>';
        }

        return {
            renderList,
            renderDetail,
            renderInline,
            renderPartnerContact,
            renderPartnerContactList,
            renderPartnerTypeBadge,
            bindContactActions,
            getPartnerTypeOptions,
            getPartnerTypeLabel,
            buildPartnerFields,
            openCreateModal,
            openPartnerModal
        };
    })();

    /**
     * Partner relations
     */
    Domus.PartnerRelations = (function() {
        function renderSection(partners, options = {}) {
            const entityType = options.entityType || 'unit';
            const addId = `domus-${entityType}-add-partner`;
            const emptyAddId = `domus-${entityType}-add-partner-empty`;
            const sectionTitle = options.sectionTitle || (entityType === 'property'
                ? t('domus', 'Property contacts') : t('domus', 'Unit contacts'));
            const header = Domus.UI.buildSectionHeader(sectionTitle, {
                permission: 'managePortfolio', id: addId,
                title: t('domus', 'Add contact'),
                iconClass: 'domus-icon-add'
            });
            const rows = (partners || []).map(partner => {
                const contact = [partner.email, partner.phone].filter(Boolean).join(' • ');
                return {
                    cells: [
                        Domus.Partners.renderPartnerContact(partner, { linkNameToDetail: true }),
                        Domus.Partners.renderPartnerTypeBadge(partner.partnerType),
                        Domus.Utils.escapeHtml(contact || '—')
                    ],
                    dataset: { navigate: 'partnerDetail', args: partner.id }
                };
            });
            const body = rows.length
                ? Domus.UI.buildTable([t('domus', 'Name'), t('domus', 'Type'), t('domus', 'Contact')], rows, { wrapPanel: false })
                : Domus.UI.buildEmptyStateAction('', { permission: 'managePortfolio', actionId: emptyAddId });

            return '<div class="domus-panel">' + header + '<div class="domus-panel-body">' + body + '</div></div>';
        }

        function bindSection(options = {}) {
            const entityType = options.entityType || 'unit';
            const entityId = options.entityId;
            const onRefresh = options.onRefresh;
            const addBtn = document.getElementById(`domus-${entityType}-add-partner`);
            const emptyBtn = document.getElementById(`domus-${entityType}-add-partner-empty`);
            const openModal = () => openAddModal(entityType, entityId, onRefresh);
            addBtn?.addEventListener('click', openModal);
            emptyBtn?.addEventListener('click', openModal);
            Domus.Partners.bindContactActions();
        }

        function openAddModal(entityType, entityId, onRefresh) {
            if (!Domus.Access.require('managePortfolio')) return;
            Domus.Api.getPartners()
                .then(partners => {
                    const existingPartners = (partners || []).filter(partner => !['tenant', 'owner'].includes(partner.partnerType));
                    const partnerOptions = [{ value: '', label: t('domus', 'Create new contact') }].concat(existingPartners.map(partner => ({
                        value: partner.id,
                        label: partner.name || `${t('domus', 'Contact')} #${partner.id}`,
                        partnerType: partner.partnerType
                    })));
                    const existingSelect = '<select name="partnerId">' +
                        partnerOptions.map(option => '<option value="' + Domus.Utils.escapeHtml(option.value) + '">' + Domus.Utils.escapeHtml(option.label) + '</option>').join('') +
                        '</select>';
                    const existingRow = Domus.UI.buildFormRow({
                        label: t('domus', 'Existing contact'),
                        content: existingSelect
                    });
                    const partnerTypeOptions = (entityType === 'unit' || entityType === 'property')
                        ? Domus.Partners.getPartnerTypeOptions().filter(option => !['tenant', 'owner'].includes(option.value))
                        : Domus.Partners.getPartnerTypeOptions();
                    const fields = Domus.Partners.buildPartnerFields({}, {
                        mode: 'edit',
                        rowClassName: 'domus-partner-new-field',
                        partnerTypeOptions
                    });
                    const content = '<div class="domus-form">' +
                        '<form id="domus-partner-relation-form">' +
                        fields.hiddenFields.join('') +
                        Domus.UI.buildFormTable([existingRow].concat(fields.rows)) +
                        '<div class="domus-form-actions">' +
                        '<button type="button" id="domus-partner-relation-cancel">' + Domus.Utils.escapeHtml(t('domus', 'Cancel')) + '</button>' +
                        '<button type="submit" class="primary">' + Domus.Utils.escapeHtml(t('domus', 'Save')) + '</button>' +
                        '</div>' +
                        '</form>' +
                        '</div>';

                    const modal = Domus.UI.openModal({
                        title: t('domus', 'Add contact'),
                        content
                    });
                    bindRelationForm(modal, { entityType, entityId, onRefresh, partnerOptions });
                })
                .catch(err => Domus.UI.showNotification(err.message, 'error'));
        }

        function bindRelationForm(modalContext, options) {
            const form = modalContext.modalEl.querySelector('#domus-partner-relation-form');
            const cancel = modalContext.modalEl.querySelector('#domus-partner-relation-cancel');
            const existingSelect = form?.querySelector('select[name="partnerId"]');
            const newRows = form?.querySelectorAll('.domus-partner-new-field') || [];
            const newInputs = form?.querySelectorAll('.domus-partner-new-field input, .domus-partner-new-field select, .domus-partner-new-field textarea') || [];

            function toggleNewFields() {
                const hasExisting = Boolean(existingSelect?.value);
                newRows.forEach(row => row.classList.toggle('domus-hidden', hasExisting));
                newInputs.forEach(input => {
                    if (hasExisting) {
                        input.setAttribute('disabled', 'disabled');
                    } else {
                        input.removeAttribute('disabled');
                    }
                });
            }

            existingSelect?.addEventListener('change', toggleNewFields);
            toggleNewFields();
            modalContext.protectChanges();
            cancel?.addEventListener('click', modalContext.requestClose);

            form?.addEventListener('submit', function(e) {
                e.preventDefault();
                const data = {};
                const selectedPartner = existingSelect?.value;
                if (selectedPartner) {
                    data.partnerId = selectedPartner;
                } else {
                    Array.prototype.forEach.call(form.elements, el => {
                        if (!el.name || el.disabled || el.name === 'partnerId') {
                            return;
                        }
                        data[el.name] = el.value;
                    });
                    if (!data.name) {
                        Domus.UI.showNotification(t('domus', 'Name is required.'), 'error');
                        return;
                    }
                    if (!data.partnerType) {
                        Domus.UI.showNotification(t('domus', 'Partner type is required.'), 'error');
                        return;
                    }
                }

                const request = options.entityType === 'property'
                    ? Domus.Api.createPropertyPartner(options.entityId, data)
                    : Domus.Api.createUnitPartner(options.entityId, data);

                request
                    .then(() => {
                        Domus.UI.showNotification(t('domus', 'Partner linked.'), 'success');
                        modalContext.close();
                        options.onRefresh?.();
                    })
                    .catch(err => Domus.UI.showNotification(err.message, 'error'));
            });
        }

        return { renderSection, bindSection };
    })();

    /**
     * Tenancies view
     */
})();
