<?php

/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Service;

use OCA\Domus\Exception\ResourceNotFoundException;

use OCA\Domus\Db\AccountMapper;
use OCA\Domus\Db\ActionLog;
use OCA\Domus\Db\ActionLogMapper;
use OCA\Domus\Db\Booking;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Db\BookingYear;
use OCA\Domus\Db\BookingYearMapper;
use OCA\Domus\Db\Partner;
use OCA\Domus\Db\PartnerMapper;
use OCA\Domus\Db\PartnerRel;
use OCA\Domus\Db\PartnerRelMapper;
use OCA\Domus\Db\PropertyMapper;
use OCA\Domus\Db\Task;
use OCA\Domus\Db\TaskMapper;
use OCA\Domus\Db\TaskStep;
use OCA\Domus\Db\TaskStepMapper;
use OCA\Domus\Db\TaskTemplate;
use OCA\Domus\Db\TaskTemplateMapper;
use OCA\Domus\Db\TaskTemplateStep;
use OCA\Domus\Db\TaskTemplateStepMapper;
use OCA\Domus\Db\Tenancy;
use OCA\Domus\Db\TenancyMapper;
use OCA\Domus\Db\Unit;
use OCA\Domus\Db\UnitMapper;
use OCA\Domus\Db\WorkflowRun;
use OCA\Domus\Db\WorkflowRunMapper;
use OCP\IDBConnection;
use OCP\IL10N;

class UnitTransferService {
    public function __construct(
        private UnitMapper $unitMapper,
        private PropertyMapper $propertyMapper,
        private TenancyMapper $tenancyMapper,
        private BookingMapper $bookingMapper,
        private BookingYearMapper $bookingYearMapper,
        private PartnerMapper $partnerMapper,
        private PartnerRelMapper $partnerRelMapper,
        private TaskMapper $taskMapper,
        private WorkflowRunMapper $workflowRunMapper,
        private TaskStepMapper $taskStepMapper,
        private TaskTemplateMapper $taskTemplateMapper,
        private TaskTemplateStepMapper $taskTemplateStepMapper,
        private AccountMapper $accountMapper,
        private PermissionService $permissionService,
        private DocumentPathService $documentPathService,
        private IDBConnection $connection,
        private IL10N $l10n,
        private ActionLogMapper $actionLogMapper,
        private ManagementAccessContext $managementContext,
        private ?AuditService $audit = null,
        private ?UnitFolderService $unitFolders = null,
    ) {
    }

    public function exportUnitDataset(int $unitId, string $userId): array {
        $unit = $this->unitMapper->findForUser($unitId, $userId);
        if (!$unit) {
            throw new ResourceNotFoundException($this->l10n->t('Unit not found.'));
        }


        $tenancies = $this->tenancyMapper->findByUser($userId, $unitId);
        $bookings = $this->bookingMapper->findByUser($userId, ['unitId' => $unitId]);
        $bookingYears = $this->bookingYearMapper->findByUnit($unitId);
        $tasks = $this->taskMapper->findByEntity('unit', $unitId);

        $partnerRelations = $this->partnerRelMapper->findForUnit($unitId, $userId);
        foreach ($tenancies as $tenancy) {
            $partnerRelations = array_merge($partnerRelations, $this->partnerRelMapper->findForTenancy($tenancy->getId(), $userId));
        }
        $partnerIds = array_values(array_unique(array_map(
            fn(PartnerRel $relation) => (int)$relation->getPartnerId(),
            $partnerRelations
        )));
        $partners = $this->partnerMapper->findForUserByIds($partnerIds, $userId);

        $templateMap = [];
        $taskTemplates = [];
        $workflowRunsPayload = [];
        $workflowRuns = $this->workflowRunMapper->findByEntity('unit', $unitId);
        foreach ($workflowRuns as $run) {
            $steps = $this->taskStepMapper->findByRun($run->getId());
            $runData = $run->jsonSerialize();
            $runData['steps'] = array_map(fn(TaskStep $step) => $step->jsonSerialize(), $steps);

            $templateId = (int)$run->getTemplateId();
            if (!isset($templateMap[$templateId])) {
                $template = $this->taskTemplateMapper->findForRun($run);
                if ($template) {
                    $template->setSteps($this->taskTemplateStepMapper->findForRun($run));
                    $templateMap[$templateId] = $template;
                    $taskTemplates[] = $template;
                }
            }

            $template = $templateMap[$templateId] ?? null;
            if ($template) {
                $runData['templateKey'] = $template->getKey();
            }

            $workflowRunsPayload[] = $runData;
        }

        $unitPayload = $unit->jsonSerialize();
        $unitPayload['street'] = $this->normalizeOptionalText($unitPayload['street'] ?? null);
        $unitPayload['zip'] = $this->normalizeOptionalText($unitPayload['zip'] ?? null);
        $unitPayload['city'] = $this->normalizeOptionalText($unitPayload['city'] ?? null);
        $unitPayload['country'] = $this->normalizeOptionalText($unitPayload['country'] ?? null);

        $payload = [
            'version' => 1,
            'exportedAt' => time(),
            'unit' => $unitPayload,
            'tenancies' => array_map(fn(Tenancy $tenancy) => $tenancy->jsonSerialize(), $tenancies),
            'partners' => array_map(fn(Partner $partner) => $partner->jsonSerialize(), $partners),
            'partnerRelations' => array_map(fn(PartnerRel $relation) => $relation->jsonSerialize(), $partnerRelations),
            'bookings' => array_map(fn(Booking $booking) => $booking->jsonSerialize(), $bookings),
            'bookingYears' => array_map(fn(BookingYear $bookingYear) => $bookingYear->jsonSerialize(), $bookingYears),
            'tasks' => array_map(fn(Task $task) => $task->jsonSerialize(), $tasks),
            'actionLogs' => array_map(fn(ActionLog $entry) => $entry->jsonSerialize(), $this->actionLogMapper->findByEntity($userId, 'unit', $unitId)),
            'workflowRuns' => $workflowRunsPayload,
            'taskTemplates' => array_map(fn(TaskTemplate $template) => $template->jsonSerialize(), $taskTemplates),
        ];
        $teamId = $this->managementContext->activeTeamId();
        if ($teamId !== null) {
            // Source provenance only; unit imports always use the selected destination.
            $payload['teamId'] = $teamId;
        } else {
            PersonalArchiveValidation::assertPersonal($payload);
        }
        $this->audit?->record('unit.exported', $unitId, $userId, $teamId);
        return $payload;
    }

    public function importUnitDataset(array $payload, string $userId, string $role, ?int $propertyId = null): array {
        // Reject unsupported accounting history before folder initialization or any writes.
        foreach ($this->normalizeRecords($payload['bookings'] ?? []) as $booking) {
            if (!empty($booking['allocationSnapshot']) || !empty($booking['allocationReversal']) || !empty($booking['sourcePropertyBookingId'])) {
                throw new \InvalidArgumentException($this->l10n->t('Allocation history cannot be imported as independent unit bookings.'));
            }
        }
        if ($propertyId) {
            return $this->bookingMapper->withFinancialLocks([$propertyId], [], $userId,
                fn() => $this->importUnitDatasetLocked($payload, $userId, $role, $propertyId));
        }
        return $this->importUnitDatasetLocked($payload, $userId, $role, $propertyId);
    }

    private function importUnitDatasetLocked(array $payload, string $userId, string $role, ?int $propertyId): array {
        // Recreate records from explicitly allowed fields below. Source ownership,
        // catalogue scope and access links never select the destination portfolio;
        // TeamScopedMapper assigns the authenticated request scope on insertion.
        if (!isset($payload['unit']) || !is_array($payload['unit'])) {
            throw new \InvalidArgumentException($this->l10n->t('Import data is missing.'));
        }

        $propertyId = $propertyId ?: null;
        $propertyName = null;
        if ($propertyId !== null) {
            $property = $this->propertyMapper->findForUser($propertyId, $userId);
            if (!$property) {
                throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
            }
            $propertyName = $property->getName();
        }
        $this->permissionService->assertPropertyRequirement($role, $propertyId);

        $unitData = $payload['unit'];
        $label = trim((string)($unitData['label'] ?? ''));
        if ($label === '') {
            throw new \InvalidArgumentException($this->l10n->t('Label is required.'));
        }

        $bookings = $this->normalizeRecords($payload['bookings'] ?? []);
        $this->assertAccountsAvailable($bookings);

        $warnings = [];
        $now = time();

        $this->connection->beginTransaction();
        try {
            $unit = new Unit();
            $unit->setUserId($userId);
            $unit->setPropertyId($propertyId);
            $unit->setLabel($label);
            $unit->setStreet($this->normalizeOptionalText($unitData['street'] ?? null));
            $unit->setZip($this->normalizeOptionalText($unitData['zip'] ?? null));
            $unit->setCity($this->normalizeOptionalText($unitData['city'] ?? null));
            $unit->setCountry($this->normalizeOptionalText($unitData['country'] ?? null));
            $unit->setUnitNumber($unitData['unitNumber'] ?? null);
            $unit->setLandRegister($unitData['landRegister'] ?? null);
            $unit->setLivingArea($unitData['livingArea'] ?? null);
            $unit->setConstructionYear($this->validateConstructionYear($unitData['constructionYear'] ?? null));
            $unit->setUnitType($unitData['unitType'] ?? null);
            $unit->setBuyDate($unitData['buyDate'] ?? null);
            $unit->setTotalCosts($unitData['totalCosts'] ?? null);
            $unit->setTaxId($unitData['taxId'] ?? null);
            $unit->setIban($unitData['iban'] ?? null);
            $unit->setBic($unitData['bic'] ?? null);
            $unit->setNotes($unitData['notes'] ?? null);
            $unit->setAdditionalNotes($unitData['additionalNotes'] ?? null);
            $unit->setDocumentPath($this->documentPathService->buildUnitPath($unit->getLabel(), $unit->getUnitNumber(), $propertyName));
            $this->unitFolders?->initialize($unit, $userId);
            $unit->setCreatedAt($this->normalizeTimestamp($unitData['createdAt'] ?? null, $now));
            $unit->setUpdatedAt($this->normalizeTimestamp($unitData['updatedAt'] ?? null, $now));
            $unit = $this->unitMapper->insert($unit);

            $partnerMap = $this->importPartners($this->normalizeRecords($payload['partners'] ?? []), $userId, $now);
            $tenancyMap = $this->importTenancies($this->normalizeRecords($payload['tenancies'] ?? []), $unit, $userId, $role, $now, $warnings, $payload);
            $this->importPartnerRelations($this->normalizeRecords($payload['partnerRelations'] ?? []), $partnerMap, $tenancyMap, $unit->getId(), $userId, $warnings);
            $this->importBookingYears($this->normalizeRecords($payload['bookingYears'] ?? []), $unit->getId(), $now);
            $bookingMap = $this->importBookings($bookings, $unit->getId(), $propertyId, $userId, $warnings, $now);
            $this->importActionLogs($this->normalizeRecords($payload['actionLogs'] ?? []), $unit->getId(), $userId, [
                'unit' => [(int)($unitData['id'] ?? 0) => $unit->getId()],
                'partner' => $partnerMap,
                'tenancy' => $tenancyMap,
                'booking' => $bookingMap,
            ], $warnings, $now);
            $this->importTasks($this->normalizeRecords($payload['tasks'] ?? []), $unit->getId(), $userId, $now);

            $templateMap = $this->importTemplates($this->normalizeRecords($payload['taskTemplates'] ?? []), $now);
            $this->importWorkflowRuns($this->normalizeRecords($payload['workflowRuns'] ?? []), $templateMap, $unit->getId(), $userId, $warnings, $now, $partnerMap);

            $this->connection->commit();
        } catch (\Throwable $e) {
            $this->connection->rollBack();
            throw $e;
        }

        $this->audit?->record('unit.imported', $unit->getId(), $userId, $this->managementContext->activeTeamId());
        return [
            'unitId' => $unit->getId(),
            'warnings' => $warnings,
        ];
    }

    private function normalizeRecords(mixed $records): array {
        return is_array($records) ? $records : [];
    }

    private function assertAccountsAvailable(array $bookings): void {
        $missing = [];
        foreach ($bookings as $booking) {
            $account = $booking['account'] ?? null;
            if ($account === null || $account === '') {
                continue;
            }
            if (!$this->accountMapper->findByNumber((string)$account)) {
                $missing[] = (string)$account;
            }
        }
        $missing = array_values(array_unique($missing));
        if ($missing !== []) {
            throw new \InvalidArgumentException($this->l10n->t('Missing accounts for import: {accounts}', [
                'accounts' => implode(', ', $missing),
            ]));
        }
    }

    private function importPartners(array $partners, string $userId, int $now): array {
        $partnerMap = [];
        foreach ($partners as $partnerData) {
            $partnerType = $partnerData['partnerType'] ?? '';
            $this->permissionService->assertPartnerTypeAllowed((string)$partnerType);
            $name = trim((string)($partnerData['name'] ?? ''));
            if ($name === '') {
                throw new \InvalidArgumentException($this->l10n->t('Partner name is required.'));
            }
            $partner = new Partner();
            $partner->setUserId($userId);
            $partner->setPartnerType($partnerType);
            $partner->setName($name);
            $partner->setStreet($partnerData['street'] ?? null);
            $partner->setZip($partnerData['zip'] ?? null);
            $partner->setCity($partnerData['city'] ?? null);
            $partner->setCountry($partnerData['country'] ?? null);
            $partner->setEmail($partnerData['email'] ?? null);
            $partner->setPhone($partnerData['phone'] ?? null);
            $partner->setCustomerRef($partnerData['customerRef'] ?? null);
            $partner->setNotes($partnerData['notes'] ?? null);
            $partner->setNcUserId(null);
            $partner->setCreatedAt($this->normalizeTimestamp($partnerData['createdAt'] ?? null, $now));
            $partner->setUpdatedAt($this->normalizeTimestamp($partnerData['updatedAt'] ?? null, $now));

            $inserted = $this->partnerMapper->insert($partner);
            if (isset($partnerData['id'])) {
                $partnerMap[(int)$partnerData['id']] = $inserted->getId();
            }
        }
        return $partnerMap;
    }

    private function importTenancies(array $tenancies, Unit $unit, string $userId, string $role, int $now, array &$warnings, array $payload): array {
        $tenancyMap = [];
        foreach ($tenancies as $tenancyData) {
            $startDate = $tenancyData['startDate'] ?? null;
            InputValidation::assertDate($startDate, $this->l10n->t('Start date is required.'));
            if (isset($tenancyData['endDate']) && $tenancyData['endDate'] !== '') {
                InputValidation::assertPeriod($startDate, $tenancyData['endDate'], $this->l10n->t('Invalid period definition.'));
            }

            // Preserve financial history regardless of the currently selected view.
            $financialPayload = [
                'baseRent' => $tenancyData['baseRent'] ?? null,
                'serviceCharge' => $tenancyData['serviceCharge'] ?? null,
                'deposit' => $tenancyData['deposit'] ?? null,
            ];
            foreach ($financialPayload as $amount) {
                if ($amount !== null && $amount !== '') {
                    InputValidation::assertMoney($amount, $this->l10n->t('Invalid tenancy amount.'));
                }
            }

            $type = $tenancyData['assignmentType'] ?? 'tenancy';
            if (!in_array($type, ['tenancy', 'ownership'], true)) throw new \InvalidArgumentException($this->l10n->t('Invalid assignment type.'));
            $types = []; $invalid = false;
            $contacts = array_column($payload['partners'] ?? [], null, 'id');
            foreach ($payload['partnerRelations'] ?? [] as $relation) {
                if (($relation['type'] ?? '') !== 'tenancy' || (int)($relation['relationId'] ?? 0) !== (int)($tenancyData['id'] ?? -1)) continue;
                $contact = $contacts[$relation['partnerId'] ?? 0] ?? null;
                if (!$contact) { $invalid = true; continue; }
                $types[] = $contact['partnerType'] ?? '';
            }
            if (isset($tenancyData['assignmentType']) && ($invalid || array_diff($types, [$type === 'ownership' ? 'owner' : 'tenant']) !== [] || ($type === 'ownership' && $types === []))) {
                throw new \InvalidArgumentException($this->l10n->t('Partner type does not match the current role.'));
            }
            if ($type === 'ownership') {
                $financialPayload = $this->permissionService->guardTenancyFinancialFields('buildingMgmt', $financialPayload);
            }
            $tenancy = new Tenancy();
            $tenancy->setAssignmentType($type);
            $tenancy->setUserId($userId);
            $tenancy->setUnitId($unit->getId());
            $tenancy->setStartDate($startDate);
            $tenancy->setEndDate($tenancyData['endDate'] ?? null);
            $tenancy->setBaseRent($financialPayload['baseRent'] ?? null);
            $tenancy->setServiceCharge($financialPayload['serviceCharge'] ?? null);
            $tenancy->setDeposit($financialPayload['deposit'] ?? null);
            $tenancy->setConditions($tenancyData['conditions'] ?? null);
            $tenancy->setCreatedAt($this->normalizeTimestamp($tenancyData['createdAt'] ?? null, $now));
            $tenancy->setUpdatedAt($this->normalizeTimestamp($tenancyData['updatedAt'] ?? null, $now));

            $inserted = $this->tenancyMapper->insert($tenancy);
            if (isset($tenancyData['id'])) {
                $tenancyMap[(int)$tenancyData['id']] = $inserted->getId();
            }
        }
        return $tenancyMap;
    }

    private function importPartnerRelations(array $relations, array $partnerMap, array $tenancyMap, int $unitId, string $userId, array &$warnings): void {
        foreach ($relations as $relationData) {
            $type = $relationData['type'] ?? null;
            if (!in_array($type, ['unit', 'tenancy'], true)) {
                continue;
            }
            $oldPartnerId = (int)($relationData['partnerId'] ?? 0);
            $partnerId = $partnerMap[$oldPartnerId] ?? null;
            if (!$partnerId) {
                $this->addWarning($warnings, $this->l10n->t('Some partner relations were skipped during import.'));
                continue;
            }
            $relationId = null;
            if ($type === 'unit') {
                $relationId = $unitId;
            } elseif ($type === 'tenancy') {
                $relationId = $tenancyMap[(int)($relationData['relationId'] ?? 0)] ?? null;
            }
            if (!$relationId) {
                $this->addWarning($warnings, $this->l10n->t('Some partner relations were skipped during import.'));
                continue;
            }

            $relation = new PartnerRel();
            $relation->setUserId($userId);
            $relation->setType($type);
            $relation->setRelationId($relationId);
            $relation->setPartnerId($partnerId);
            $this->partnerRelMapper->insert($relation);
        }
    }

    private function importBookingYears(array $bookingYears, int $unitId, int $now): void {
        foreach ($bookingYears as $bookingYearData) {
            if (!isset($bookingYearData['year'])) {
                continue;
            }
            $bookingYear = new BookingYear();
            $bookingYear->setPropertyId(null);
            $bookingYear->setUnitId($unitId);
            $bookingYear->setYear((int)$bookingYearData['year']);
            $bookingYear->setClosedAt($this->normalizeTimestamp($bookingYearData['closedAt'] ?? null, $now));
            $this->bookingYearMapper->insert($bookingYear);
        }
    }

    private function importBookings(array $bookings, int $unitId, ?int $propertyId, string $userId, array &$warnings, int $now): array {
        $bookingMap = [];
        $hasDistributionKey = false;
        $hasSourceBooking = false;

        foreach ($bookings as $bookingData) {
            if (!empty($bookingData['allocationSnapshot']) || !empty($bookingData['allocationReversal']) || !empty($bookingData['sourcePropertyBookingId'])) {
                throw new \InvalidArgumentException($this->l10n->t('Allocation history cannot be imported as independent unit bookings.'));
            }
            InputValidation::assertDate($bookingData['date'] ?? null, $this->l10n->t('Invoice date is required.'));
            InputValidation::assertDate($bookingData['deliveryDate'] ?? $bookingData['date'], $this->l10n->t('Delivery date is required.'));
            InputValidation::assertPeriod($bookingData['periodFrom'] ?? $bookingData['date'], $bookingData['periodTo'] ?? $bookingData['date'], $this->l10n->t('Invalid period definition.'));
            // Exported ledgers include negative reversal postings.
            InputValidation::assertMoney($bookingData['amount'] ?? null, $this->l10n->t('Invalid booking amount.'), true);
            $booking = new Booking();
            $booking->setUserId($userId);
            $booking->setAccount((int)($bookingData['account'] ?? 0));
            $booking->setDate($bookingData['date'] ?? null);
            $booking->setDeliveryDate($bookingData['deliveryDate'] ?? ($bookingData['date'] ?? null));
            $booking->setAmount($bookingData['amount'] ?? null);
            $booking->setYear((int)($bookingData['year'] ?? ($bookingData['date'] ? substr((string)$bookingData['date'], 0, 4) : 0)));
            $booking->setPropertyId($propertyId ?: null);
            $booking->setUnitId($unitId);
            if (!empty($bookingData['distributionKeyId'])) {
                $hasDistributionKey = true;
            }
            $booking->setDistributionKeyId(null);
            if (!empty($bookingData['sourcePropertyBookingId'])) {
                $hasSourceBooking = true;
            }
            $booking->setSourcePropertyBookingId(null);
            $booking->setStatus($bookingData['status'] ?? 'draft');
            $booking->setPeriodFrom($bookingData['periodFrom'] ?? ($bookingData['date'] ?? null));
            $booking->setPeriodTo($bookingData['periodTo'] ?? ($bookingData['date'] ?? null));
            $booking->setDescription($bookingData['description'] ?? null);
            $booking->setCreatedAt($this->normalizeTimestamp($bookingData['createdAt'] ?? null, $now));
            $booking->setUpdatedAt($this->normalizeTimestamp($bookingData['updatedAt'] ?? null, $now));

            $inserted = $this->bookingMapper->insert($booking);
            if (isset($bookingData['id'])) {
                $bookingMap[(int)$bookingData['id']] = $inserted->getId();
            }
        }

        if ($hasDistributionKey) {
            $this->addWarning($warnings, $this->l10n->t('Distribution keys were not imported. Assign them manually.'));
        }
        if ($hasSourceBooking) {
            $this->addWarning($warnings, $this->l10n->t('Linked source bookings were not imported.'));
        }
        return $bookingMap;
    }

    private function importActionLogs(array $entries, int $unitId, string $userId, array $maps, array &$warnings, int $now): void {
        foreach ($entries as $entryData) {
            $linkedType = $entryData['linkedEntityType'] ?? null;
            $linkedId = $entryData['linkedEntityId'] ?? null;
            $mappedId = $linkedId !== null ? ($maps[$linkedType ?? ''][(int)$linkedId] ?? null) : null;
            if ($linkedId !== null && $mappedId === null) {
                $linkedType = null;
                $this->addWarning($warnings, $this->l10n->t('Some activity links could not be restored because the linked objects were not imported.'));
            }

            $entry = new ActionLog();
            $entry->setUserId($userId);
            $entry->setEntityType('unit');
            $entry->setEntityId($unitId);
            $entry->setType($entryData['type'] ?? 'note');
            $entry->setTitle($entryData['title'] ?? '');
            $entry->setData($entryData['data'] ?? null);
            $entry->setSource($entryData['source'] ?? 'manual');
            $entry->setLinkedEntityType($mappedId !== null ? $linkedType : null);
            $entry->setLinkedEntityId($mappedId);
            $entry->setLinkedLabel($entryData['linkedLabel'] ?? null);
            $entry->setCreatedBy($userId);
            $entry->setCreatedAt($this->normalizeTimestamp($entryData['createdAt'] ?? null, $now));
            $entry->setUpdatedAt($this->normalizeTimestamp($entryData['updatedAt'] ?? null, $now));
            $this->actionLogMapper->insert($entry);
        }
    }

    private function importTasks(array $tasks, int $unitId, string $userId, int $now): void {
        foreach ($tasks as $taskData) {
            $task = new Task();
            $task->setEntityType('unit');
            $task->setEntityId($unitId);
            $task->setTitle($taskData['title'] ?? '');
            $task->setDescription($taskData['description'] ?? null);
            $task->setStatus($taskData['status'] ?? 'open');
            $task->setDueDate($taskData['dueDate'] ?? null);
            $task->setClosedAt($this->normalizeNullableTimestamp($taskData['closedAt'] ?? null));
            $task->setClosedBy($this->normalizeUserReference($taskData['closedBy'] ?? null, $userId));
            $task->setCreatedBy($userId);
            $task->setCreatedAt($this->normalizeTimestamp($taskData['createdAt'] ?? null, $now));
            $task->setUpdatedAt($this->normalizeTimestamp($taskData['updatedAt'] ?? null, $now));
            $this->taskMapper->insert($task);
        }
    }

    private function importTemplates(array $templates, int $now): array {
        $templateMap = [];
        foreach ($templates as $templateData) {
            $key = trim((string)($templateData['key'] ?? ''));
            if ($key === '') {
                continue;
            }
            $existing = $this->taskTemplateMapper->findByKey($key);
            if ($existing) {
                if (isset($templateData['id'])) {
                    $templateMap[(int)$templateData['id']] = $existing->getId();
                }
                continue;
            }

            $template = new TaskTemplate();
            $template->setKey($key);
            $template->setName($templateData['name'] ?? $key);
            $template->setDescription($templateData['description'] ?? null);
            $template->setAppliesTo($templateData['appliesTo'] ?? 'unit');
            $template->setIsActive(!empty($templateData['isActive']) ? 1 : 0);
            $template->setCreatedAt($this->normalizeTimestamp($templateData['createdAt'] ?? null, $now));
            $template->setUpdatedAt($this->normalizeTimestamp($templateData['updatedAt'] ?? null, $now));
            $template = $this->taskTemplateMapper->insert($template);

            if (isset($templateData['id'])) {
                $templateMap[(int)$templateData['id']] = $template->getId();
            }

            $steps = is_array($templateData['steps'] ?? null) ? $templateData['steps'] : [];
            foreach ($steps as $stepData) {
                $step = new TaskTemplateStep();
                $step->setTemplateId($template->getId());
                $step->setSortOrder((int)($stepData['sortOrder'] ?? 0));
                $step->setTitle($stepData['title'] ?? '');
                $step->setDescription($stepData['description'] ?? null);
                $step->setActionType($stepData['actionType'] ?? null);
                $step->setActionUrl($stepData['actionUrl'] ?? null);
                $step->setDefaultDueDaysOffset((int)($stepData['defaultDueDaysOffset'] ?? 0));
                $step->setAllowEarlyCompletion(!empty($stepData['allowEarlyCompletion']) ? 1 : 0);
                $step->setCreatedAt($this->normalizeTimestamp($stepData['createdAt'] ?? null, $now));
                $step->setUpdatedAt($this->normalizeTimestamp($stepData['updatedAt'] ?? null, $now));
                $this->taskTemplateStepMapper->insert($step);
            }
        }

        return $templateMap;
    }

    private function importWorkflowRuns(array $runs, array $templateMap, int $unitId, string $userId, array &$warnings, int $now, array $partnerMap): void {
        foreach ($runs as $runData) {
            $templateId = $runData['templateId'] ?? null;
            $mappedTemplateId = $templateId ? ($templateMap[(int)$templateId] ?? null) : null;
            if (!$mappedTemplateId && isset($runData['templateKey'])) {
                $template = $this->taskTemplateMapper->findByKey((string)$runData['templateKey']);
                $mappedTemplateId = $template?->getId();
            }
            if (!$mappedTemplateId) {
                $this->addWarning($warnings, $this->l10n->t('Some workflow runs were skipped because templates are missing.'));
                continue;
            }

            $run = new WorkflowRun();
            $run->setEntityType('unit');
            $run->setEntityId($unitId);
            $run->setTemplateId($mappedTemplateId);
            $run->setName($runData['name'] ?? '');
            $run->setYear(isset($runData['year']) ? (int)$runData['year'] : null);
            $run->setStatus($runData['status'] ?? 'open');
            $completionType = $runData['completionType'] ?? null;
            if (!in_array($completionType, [null, 'early', 'standard'], true)) {
                throw new \InvalidArgumentException($this->l10n->t('Invalid workflow completion type.'));
            }
            // Legacy archives predate the marker: skipped steps on a closed run
            // identify early completion, including completion at the first step.
            if (!array_key_exists('completionType', $runData) && $run->getStatus() === 'closed') {
                $statuses = array_column($runData['steps'] ?? [], 'status');
                $completionType = in_array('skipped', $statuses, true) ? 'early' : 'standard';
            }
            $run->setCompletionType($completionType);
            $run->setStartedAt($this->normalizeTimestamp($runData['startedAt'] ?? null, $now));
            $run->setClosedAt($this->normalizeNullableTimestamp($runData['closedAt'] ?? null));
            $run->setCreatedBy($userId);
            $run->setClosedBy($this->normalizeUserReference($runData['closedBy'] ?? null, $userId));
            $run->setCreatedAt($this->normalizeTimestamp($runData['createdAt'] ?? null, $now));
            $run->setUpdatedAt($this->normalizeTimestamp($runData['updatedAt'] ?? null, $now));
            $run = $this->workflowRunMapper->insert($run);

            $steps = is_array($runData['steps'] ?? null) ? $runData['steps'] : [];
            foreach ($steps as $stepData) {
                $step = new TaskStep();
                $step->setWorkflowRunId($run->getId());
                $step->setEntityType('unit');
                $step->setEntityId($unitId);
                $step->setSortOrder((int)($stepData['sortOrder'] ?? 0));
                $step->setTitle($stepData['title'] ?? '');
                $step->setDescription($stepData['description'] ?? null);
                $step->setStatus($stepData['status'] ?? 'new');
                $offset = $stepData['defaultDueDaysOffset'] ?? null;
                if ($offset === null) {
                    $sourceStep = $this->taskTemplateStepMapper->findByTemplateAndSortOrder($mappedTemplateId, (int)($stepData['sortOrder'] ?? 0));
                    $offset = $sourceStep ? $sourceStep->getDefaultDueDaysOffset() : 0;
                }
                $step->setDefaultDueDaysOffset((int)$offset);
                $step->setAllowEarlyCompletion(!empty($stepData['allowEarlyCompletion']) ? 1 : 0);
                $step->setDueDate($stepData['dueDate'] ?? null);
                $step->setOpenedAt($this->normalizeNullableTimestamp($stepData['openedAt'] ?? null));
                $step->setClosedAt($this->normalizeNullableTimestamp($stepData['closedAt'] ?? null));
                $step->setClosedBy($this->normalizeUserReference($stepData['closedBy'] ?? null, $userId));
                $step->setActionType($stepData['actionType'] ?? null);
                $actionUrl = $stepData['actionUrl'] ?? null;
                if ($step->getActionType() === 'editContact') {
                    $contactId = $partnerMap[(int)$actionUrl] ?? null;
                    $actionUrl = $contactId === null ? null : (string)$contactId;
                    if ($contactId === null) $step->setActionType(null);
                }
                $step->setActionUrl($actionUrl);
                $step->setCreatedAt($this->normalizeTimestamp($stepData['createdAt'] ?? null, $now));
                $step->setUpdatedAt($this->normalizeTimestamp($stepData['updatedAt'] ?? null, $now));
                $this->taskStepMapper->insert($step);
            }
        }
    }

    private function normalizeTimestamp(mixed $value, int $fallback): int {
        if ($value === null || $value === '') {
            return $fallback;
        }
        if (is_numeric($value)) {
            return (int)$value;
        }
        return $fallback;
    }

    private function normalizeNullableTimestamp(mixed $value): ?int {
        if ($value === null || $value === '') {
            return null;
        }
        if (is_numeric($value)) {
            return (int)$value;
        }
        return null;
    }

    private function normalizeUserReference(mixed $value, string $fallback): ?string {
        if ($value === null || $value === '') {
            return null;
        }
        return $fallback;
    }

    private function addWarning(array &$warnings, string $message): void {
        if (!in_array($message, $warnings, true)) {
            $warnings[] = $message;
        }
    }

    private function normalizeOptionalText(mixed $value): ?string {
        if ($value === null) {
            return null;
        }
        $text = trim((string)$value);
        return $text === '' ? null : $text;
    }

    private function validateConstructionYear(mixed $value): ?int {
        if ($value === null || $value === '') {
            return null;
        }
        if ((!is_int($value) && !is_string($value))
            || !preg_match('/^[0-9]{1,4}$/D', (string)$value)
            || (int)$value < 1) {
            throw new \InvalidArgumentException($this->l10n->t('Construction year must be a whole number between 1 and 9999.'));
        }
        return (int)$value;
    }

}
