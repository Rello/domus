<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Service;

use OCA\Domus\Exception\ResourceNotFoundException;
use OCA\Domus\Db\ActionLogMapper;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Db\BookingYearMapper;
use OCA\Domus\Db\DistributionKeyUnitMapper;
use OCA\Domus\Db\DocumentLinkMapper;
use OCA\Domus\Db\PartnerRelMapper;
use OCA\Domus\Db\PropertyMapper;
use OCA\Domus\Db\TaskMapper;
use OCA\Domus\Db\TaskStepMapper;
use OCA\Domus\Db\WorkflowRunMapper;
use OCA\Domus\Db\TenancyMapper;
use OCA\Domus\Db\Unit;
use OCA\Domus\Db\UnitMapper;
use OCA\Domus\Service\TenancyService;
use OCP\IL10N;

class UnitService {
    public function __construct(
        private UnitMapper $unitMapper,
        private PropertyMapper $propertyMapper,
        private TenancyMapper $tenancyMapper,
        private TaskMapper $taskMapper,
        private TaskStepMapper $taskStepMapper,
        private WorkflowRunMapper $workflowRunMapper,
        private BookingMapper $bookingMapper,
        private BookingYearMapper $bookingYearMapper,
        private DistributionKeyUnitMapper $distributionKeyUnitMapper,
        private DocumentLinkMapper $documentLinkMapper,
        private PartnerRelMapper $partnerRelMapper,
        private ActionLogMapper $actionLogMapper,
        private TenancyService $tenancyService,
        private PermissionService $permissionService,
        private DocumentPathService $documentPathService,
        private EntityImageService $entityImageService,
        private IL10N $l10n,
        private ?UnitFolderService $unitFolders = null,
        private ?AuditService $audit = null,
    ) {
    }

    public function listUnitsForUser(string $userId, ?int $propertyId = null, string $role = 'landlord'): array {
        $isBuildingManagement = $this->permissionService->isBuildingManagement($role);
        $propertyFilter = $isBuildingManagement ? $propertyId : null;
        $units = $this->unitMapper->findByUser($userId, $propertyFilter, !$isBuildingManagement);
        if ($isBuildingManagement) $units = array_values(array_filter($units, fn($unit) => $unit->getPropertyId() !== null));
        $propertiesById = [];
        foreach ($this->propertyMapper->findByUser($userId) as $property) {
            $propertiesById[$property->getId()] = $property;
        }
        $tenanciesByUnit = $units === [] ? [] : $this->tenancyService->listTenanciesByUnit($userId);
        foreach ($units as $unit) {
            $this->unitFolders?->refreshPath($unit, $userId);
            $property = $propertiesById[$unit->getPropertyId()] ?? null;
            $this->entityImageService->enrichUnit($unit, $property, $property !== null);
            $this->tenancyService->enrichUnitTenancies($unit, $tenanciesByUnit[$unit->getId()] ?? []);
            $unit->setPropertyName($property?->getName());
        }
        return $units;
    }

    public function getUnitForUser(int $id, string $userId): Unit {
        $unit = $this->unitMapper->findForUser($id, $userId);
        if (!$unit) {
            throw new ResourceNotFoundException($this->l10n->t('Unit not found.'));
        }
        $this->unitFolders?->refreshPath($unit, $userId);
        $this->entityImageService->enrichUnit($unit);
        $this->enrichWithTenancies($unit, $userId);
        $property = $unit->getPropertyId() !== null ? $this->propertyMapper->findForUser((int)$unit->getPropertyId(), $userId) : null;
        $unit->setPropertyName($property?->getName());
        return $unit;
    }

    public function createUnit(array $data, string $userId, string $role): Unit {
        return $this->bookingMapper->withFinancialLocks([$data['propertyId'] ?? null], [], $userId,
            fn() => $this->createUnitLocked($data, $userId, $role));
    }

    private function createUnitLocked(array $data, string $userId, string $role): Unit {
        $propertyId = $data['propertyId'] ?? null;
        $propertyName = null;
        $this->permissionService->assertPropertyRequirement($role, $propertyId ? (int)$propertyId : null);
        if ($propertyId !== null) {
            $property = $this->propertyMapper->findForUser((int)$propertyId, $userId);
            if (!$property) {
                throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
            }
            $propertyName = $property->getName();
        }
        $now = time();
        $unit = new Unit();
        $unit->setUserId($userId);
        $unit->setPropertyId($propertyId !== null ? (int)$propertyId : null);
        $unit->setLabel($data['label'] ?? '');
        $unit->setStreet($data['street'] ?? null);
        $unit->setZip($data['zip'] ?? null);
        $unit->setCity($data['city'] ?? null);
        $unit->setCountry($data['country'] ?? null);
        $unit->setUnitNumber($data['unitNumber'] ?? null);
        $unit->setLandRegister($data['landRegister'] ?? null);
        $unit->setLivingArea($data['livingArea'] ?? null);
        $unit->setConstructionYear($this->validateConstructionYear($data['constructionYear'] ?? null));
        $unit->setUnitType($data['unitType'] ?? null);
        $unit->setBuyDate($data['buyDate'] ?? null);
        $unit->setTotalCosts($data['totalCosts'] ?? null);
        $unit->setTaxId($data['taxId'] ?? null);
        $unit->setIban($data['iban'] ?? null);
        $unit->setBic($data['bic'] ?? null);
        $unit->setNotes($data['notes'] ?? null);
        $unit->setAdditionalNotes($data['additionalNotes'] ?? null);
        $unit->setDocumentPath($this->documentPathService->buildUnitPath($unit->getLabel(), $unit->getUnitNumber(), $propertyName));
        $this->unitFolders?->initialize($unit, $userId);
        $unit->setCreatedAt($now);
        $unit->setUpdatedAt($now);

        return $this->unitMapper->insert($unit);
    }

    public function updateUnit(int $id, array $data, string $userId, string $role): Unit {
        $before = $this->getUnitForUser($id, $userId);
        return $this->bookingMapper->withFinancialLocks([$before->getPropertyId(), $data['propertyId'] ?? null], [$id], $userId,
            function () use ($id, $data, $userId, $role, $before) {
                $current = $this->getUnitForUser($id, $userId);
                if ($current->getPropertyId() !== $before->getPropertyId()) throw new \OCA\Domus\Exception\ConflictException($this->l10n->t('Booking scope changed. Reload and try again.'));
                if (isset($data['propertyId']) && (int)$data['propertyId'] !== (int)$current->getPropertyId()) $this->assertNoAllocationHistory($id, $userId);
                return $this->updateUnitLocked($id, $data, $userId, $role);
            });
    }

    private function updateUnitLocked(int $id, array $data, string $userId, string $role): Unit {
        $unit = $this->getUnitForUser($id, $userId);
        if (array_key_exists('constructionYear', $data)) {
            $unit->setConstructionYear($this->validateConstructionYear($data['constructionYear']));
        }
        if ($this->permissionService->isBuildingManagement($role) && $unit->getPropertyId() === null && !isset($data['propertyId'])) {
            throw new \InvalidArgumentException($this->l10n->t('Property is required for building management.'));
        }
        if (array_key_exists('documentPath', $data)) {
            $documentPath = trim((string)$data['documentPath']);
            if ($documentPath === '') {
                throw new \InvalidArgumentException($this->l10n->t('Document location is required.'));
            }
            $unit->setDocumentPath($documentPath);
            $unit->setDocumentFolderId($unit->getTeamId() !== null && $this->unitFolders !== null
                ? $this->unitFolders->selectedFolderId($userId, $documentPath) : null);
        }
        $fields = ['label', 'street', 'zip', 'city', 'country', 'unitNumber', 'landRegister', 'livingArea', 'unitType', 'buyDate', 'totalCosts', 'taxId', 'iban', 'bic', 'notes', 'additionalNotes'];
        foreach ($fields as $field) {
            if (array_key_exists($field, $data)) {
                $setter = 'set' . ucfirst($field);
                $unit->$setter($data[$field] !== '' ? $data[$field] : null);
            }
        }
        if (isset($data['propertyId'])) {
            $this->permissionService->assertPropertyRequirement($role, (int)$data['propertyId']);
            $property = $this->propertyMapper->findForUser((int)$data['propertyId'], $userId);
            if (!$property) {
                throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
            }
            $unit->setPropertyId((int)$data['propertyId']);
        }
        $unit->setUpdatedAt(time());

        return $this->unitMapper->update($unit);
    }

    public function deleteUnit(int $id, string $userId): void {
        $before = $this->getUnitForUser($id, $userId);
        $this->bookingMapper->withFinancialLocks([$before->getPropertyId()], [$id], $userId,
            function () use ($id, $userId, $before) {
                if ($this->getUnitForUser($id, $userId)->getPropertyId() !== $before->getPropertyId()) throw new \OCA\Domus\Exception\ConflictException($this->l10n->t('Booking scope changed. Reload and try again.'));
                $this->assertNoAllocationHistory($id, $userId);
                $this->deleteUnitLocked($id, $userId);
            });
    }

    private function assertNoAllocationHistory(int $id, string $userId): void {
        foreach ($this->bookingMapper->findByUser($userId, ['unitId' => $id]) as $booking) {
            if ($booking->getSourcePropertyBookingId() !== null || $booking->getAllocationSnapshot() !== null) {
                throw new \OCA\Domus\Exception\ConflictException($this->l10n->t('Allocation history cannot be edited or deleted.'));
            }
        }
    }

    private function deleteUnitLocked(int $id, string $userId): void {
        $unit = $this->getUnitForUser($id, $userId);
        $counts = $this->audit !== null ? $this->getDeletionSummary($id, $userId) : [];
        $tenancies = $this->tenancyMapper->findByUser($userId, $unit->getId());
        $bookings = $this->bookingMapper->findByUser($userId, ['unitId' => $unit->getId()]);
        $tenancyIds = array_map(fn($tenancy) => $tenancy->getId(), $tenancies);
        $bookingIds = array_map(fn($booking) => $booking->getId(), $bookings);

        $this->documentLinkMapper->deleteForEntity($userId, 'unit', $unit->getId());
        $this->documentLinkMapper->deleteForEntities($userId, 'tenancy', $tenancyIds);
        $this->documentLinkMapper->deleteForEntities($userId, 'booking', $bookingIds);
        $this->bookingMapper->deleteByUnit($userId, $unit->getId());
        $this->distributionKeyUnitMapper->deleteByUnit($userId, $unit->getId());
        foreach ($tenancies as $tenancy) {
            $this->tenancyService->deleteTenancy($tenancy->getId(), $userId);
        }
        $workflowRuns = $this->workflowRunMapper->findByEntity('unit', $unit->getId());
        foreach ($workflowRuns as $run) {
            foreach ($this->taskStepMapper->findByRun($run->getId()) as $step) {
                $this->taskStepMapper->delete($step);
            }
            $this->workflowRunMapper->delete($run);
        }
        $this->taskMapper->deleteByEntity('unit', $unit->getId());
        $this->bookingYearMapper->deleteByUnit($unit->getId());
        $this->partnerRelMapper->deleteForRelation('unit', $unit->getId(), $userId);
        $this->actionLogMapper->deleteForEntity($userId, 'unit', $unit->getId());
        $this->actionLogMapper->deleteForLinkedEntity($userId, 'unit', $unit->getId());
        $this->unitMapper->delete($unit);
        $this->audit?->record('unit.deleted', $id, $userId, $unit->getTeamId(), $counts);
    }

    public function getDeletionSummary(int $id, string $userId): array {
        $unit = $this->getUnitForUser($id, $userId);
        $tenancies = $this->tenancyMapper->findByUser($userId, $unit->getId());
        $bookings = $this->bookingMapper->findByUser($userId, ['unitId' => $unit->getId()]);
        $tenancyIds = array_map(fn($tenancy) => $tenancy->getId(), $tenancies);
        $bookingIds = array_map(fn($booking) => $booking->getId(), $bookings);
        $documentLinks = $this->documentLinkMapper->countForEntity($userId, 'unit', $unit->getId())
            + $this->documentLinkMapper->countForEntities($userId, 'tenancy', $tenancyIds)
            + $this->documentLinkMapper->countForEntities($userId, 'booking', $bookingIds);

        return [
            'tasks' => $this->taskMapper->countByEntity('unit', $unit->getId()),
            'taskSteps' => $this->taskStepMapper->countByEntity('unit', $unit->getId()),
            'workflowRuns' => count($this->workflowRunMapper->findByEntity('unit', $unit->getId())),
            'tenancies' => count($tenancies),
            'bookings' => count($bookings),
            'distributions' => $this->distributionKeyUnitMapper->countByUnit($userId, $unit->getId()),
            'partnerRelations' => count($this->partnerRelMapper->findForUnit($unit->getId(), $userId)),
            'actionLogs' => $this->actionLogMapper->countAffectedByEntity($userId, 'unit', $unit->getId()),
            'documentLinks' => $documentLinks,
            'yearStatus' => $this->bookingYearMapper->countByUnit($unit->getId()),
        ];
    }

    private function enrichWithTenancies(Unit $unit, string $userId): void {
        $tenancies = $this->tenancyService->listTenancies($userId, $unit->getId());
        $this->tenancyService->enrichUnitTenancies($unit, $tenancies);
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
