<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Service;

use OCA\Domus\Accounting\StatisticCalculations;
use OCA\Domus\Db\Booking;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Db\PropertyMapper;
use OCA\Domus\Db\Tenancy;
use OCA\Domus\Db\Unit;
use OCA\Domus\Db\UnitMapper;
use OCP\IL10N;

class DashboardService {
    public function __construct(
        private PropertyMapper $propertyMapper,
        private UnitMapper $unitMapper,
        private TenancyService $tenancyService,
        private BookingMapper $bookingMapper,
        private AccountService $accountService,
        private TaskService $taskService,
        private WorkflowRunService $workflowRunService,
        private PermissionService $permissionService,
        private EntityImageService $entityImageService,
        private IL10N $l10n,
        private PortfolioSettingsService $portfolioSettings,
        private RuleService $rules,
    ) {
    }

    public function getSummary(string $userId, int $year, string $role = 'landlord'): array {
        $isBuildingManagement = $this->permissionService->isBuildingManagement($role);
        $isLandlord = $this->permissionService->isLandlord($role);
        $properties = $this->propertyMapper->findByUser($userId);
        $propertyIds = array_map(fn($property) => $property->getId(), $properties);

        $units = $this->unitMapper->findByUser($userId);
        $unitCountsByProperty = [];
        foreach ($units as $unit) {
            $propertyId = $unit->getPropertyId();
            if ($propertyId !== null) {
                $unitCountsByProperty[$propertyId] = ($unitCountsByProperty[$propertyId] ?? 0) + 1;
            }
        }
        $units = array_filter($units, function ($unit) use ($isBuildingManagement) {
            $hasProperty = $unit->getPropertyId() !== null;
            return $isBuildingManagement ? $hasProperty : !$hasProperty;
        });
        $unitIds = array_map(fn($unit) => $unit->getId(), $units);

        $tenancies = $this->tenancyService->listTenancies($userId);
        $partnerType = $isBuildingManagement ? 'owner' : null;
        $tenancies = $this->filterTenanciesForRole($tenancies, $partnerType, $unitIds, !$isBuildingManagement);
        $activeTenancies = array_filter($tenancies, fn(Tenancy $tenancy) => $tenancy->getStatus() === 'active');
        $occupiedUnitIds = [];
        foreach ($tenancies as $tenancy) {
            if ($tenancy->getStatus() === 'active') {
                $occupiedUnitIds[(int)$tenancy->getUnitId()] = true;
            }
        }

        $bookings = $this->bookingMapper->findByUser($userId, ['year' => $year]);
        if ($isBuildingManagement) {
            $bookings = array_filter($bookings, fn(Booking $booking) => $booking->getSourcePropertyBookingId() === null && $this->bookingMatchesManagedScope($booking, $propertyIds, $unitIds));
        } else {
            $bookings = array_filter($bookings, fn(Booking $booking) => in_array($booking->getUnitId(), $unitIds, true));
        }

        $rentSum = 0.0;
        foreach ($activeTenancies as $tenancy) {
            $rentSum += (float)$tenancy->getBaseRent();
        }
        $overallRentability = $this->calculateOverallRentability($userId, $year, $units, $bookings, $tenancies);

        $income = 0.0;
        $expense = 0.0;
        foreach ($bookings as $booking) {
            $amount = (float)$booking->getAmount();
            if ($amount >= 0) {
                $income += $amount;
            } else {
                $expense += abs($amount);
            }
        }

        $propertyOverview = array_map(function ($property) use ($unitCountsByProperty) {
            $this->entityImageService->enrichProperty($property);
            $unitCount = $unitCountsByProperty[$property->getId()] ?? 0;
            return [
                'id' => $property->getId(),
                'name' => $property->getName(),
                'city' => $property->getCity(),
                'unitCount' => $unitCount,
                'resolvedImageUrl' => $property->getResolvedImageUrl(),
            ];
        }, $properties);

        $openTasks = [];
        $nextTaskReminder = null;
        if ($role !== 'tenant') {
            $this->rules->evaluate($userId);
            $tasks = $this->taskService->listOpenTasks($userId, $role, null, null, true);
            foreach ($tasks as $task) {
                $until = $task->getDeferredUntil();
                if ($until !== null && $until > time()) $nextTaskReminder = min($nextTaskReminder ?? $until, $until);
            }
            $entityMap = [];
            if ($isBuildingManagement) {
                foreach ($properties as $property) {
                    $propertyId = $property->getId();
                    if ($propertyId === null) {
                        continue;
                    }
                    $this->entityImageService->enrichProperty($property);
                    $entityMap['property:' . $propertyId] = [
                        'entityType' => 'property',
                        'entityId' => (int)$propertyId,
                        'name' => $property->getName(),
                        'imageUrl' => $property->getResolvedImageUrl(),
                    ];
                }
            }
            foreach ($units as $unit) {
                $this->entityImageService->enrichUnit($unit, null, false);
                $unitId = $unit->getId();
                if ($unitId === null) {
                    continue;
                }
                $entityMap['unit:' . $unitId] = [
                    'entityType' => 'unit',
                    'entityId' => (int)$unitId,
                    'name' => $unit->getLabel(),
                    'imageUrl' => $unit->getResolvedImageUrl(),
                ];
            }
            $steps = $this->workflowRunService->listOpenStepsForUser($userId, $role, true);
            foreach ($steps as $step) {
                $until = $step['deferredUntil'] ?? null;
                if ($until !== null && $until > time()) $nextTaskReminder = min($nextTaskReminder ?? $until, $until);
            }
            $openTasks = array_merge(
                $steps,
                array_map(function ($task) use ($entityMap) {
                    $entityType = (string)$task->getEntityType();
                    $entityId = (int)$task->getEntityId();
                    $entityMeta = $entityMap[$entityType . ':' . $entityId] ?? ['name' => '', 'imageUrl' => null];
                    return [
                        'type' => 'task',
                        'taskId' => $task->getId(),
                        'entityType' => $entityType,
                        'entityId' => $entityId,
                        'entityName' => $entityMeta['name'] ?? '',
                        'entityImageUrl' => $entityMeta['imageUrl'] ?? null,
                        'title' => $task->getTitle(),
                        'description' => $task->getDescription(),
                        'ruleTenancyId' => $task->getRuleTenancyId(),
                        'dueDate' => $task->getEffectiveDueDate(),
                        'deferredUntil' => $task->getDeferredUntil(),
                    ];
                }, $tasks)
            );
        }

        return [
            'propertyCount' => count($properties),
            'unitCount' => count($units),
            'tenancyCount' => count($activeTenancies),
            'bookingCount' => count($bookings),
            'properties' => $propertyOverview,
            'monthlyBaseRentSum' => number_format($rentSum, 2, '.', ''),
            'overallRentability' => $overallRentability === null ? null : round($overallRentability, 4),
            'annualResult' => number_format($income - $expense, 2, '.', ''),
            'openTasks' => $openTasks,
            'nextTaskReminder' => $nextTaskReminder,
            'occupancy' => $isLandlord ? [
                'occupied' => count($occupiedUnitIds),
                'vacant' => max(0, count($units) - count($occupiedUnitIds)),
            ] : null,
        ];
    }

    private function filterTenanciesForRole(array $tenancies, ?string $expectedPartnerType, array $unitIds, bool $allowPartnerless): array {
        $unitScope = array_map('intval', $unitIds);

        return array_values(array_filter($tenancies, function (Tenancy $tenancy) use ($expectedPartnerType, $unitScope, $allowPartnerless) {
            if (!in_array((int)$tenancy->getUnitId(), $unitScope, true)) {
                return false;
            }

            if ($tenancy->getAssignmentType() !== ($expectedPartnerType === 'owner' ? 'ownership' : 'tenancy')) return false;
            $partners = $tenancy->getPartners();
            if ($expectedPartnerType === null) {
                return true;
            }

            if (empty($partners)) {
                return $allowPartnerless;
            }

            foreach ($partners as $partner) {
                if ($partner->getPartnerType() === $expectedPartnerType) {
                    return true;
                }
            }

            return false;
        }));
    }

    private function bookingMatchesManagedScope(Booking $booking, array $propertyIds, array $unitIds): bool {
        $propertyId = $booking->getPropertyId();
        $unitId = $booking->getUnitId();

        if ($propertyId !== null && in_array($propertyId, $propertyIds, true)) {
            return true;
        }

        if ($unitId !== null && in_array($unitId, $unitIds, true)) {
            return true;
        }

        return false;
    }

    /**
     * Aggregate the same net rentability inputs used for unit statistics across the visible units.
     */
    private function calculateOverallRentability(string $userId, int $year, array $units, array $bookings, array $tenancies): ?float {
        if ($units === []) {
            return null;
        }

        $topAccountMap = $this->accountService->getTopAccountNumberMap();
        $sums = [];
        $totalCosts = 0.0;

        foreach ($units as $unit) {
            if (!$unit instanceof Unit) {
                continue;
            }

            $unitId = $unit->getId();
            if ($unitId === null) {
                continue;
            }

            $totalCosts += (float)($unit->getTotalCosts() ?? 0.0);
        }
        foreach ($this->tenancyService->sumTenanciesForYear($tenancies, $year) as $account => $value) {
            $topAccount = $this->accountService->resolveTopAccountNumber((string)$account, $topAccountMap);
            $sums[$topAccount] = ($sums[$topAccount] ?? 0.0) + (float)$value;
        }

        foreach ($bookings as $booking) {
            $account = $this->accountService->resolveTopAccountNumber((string)$booking->getAccount(), $topAccountMap);
            $sums[$account] = ($sums[$account] ?? 0.0) + (float)$booking->getAmount();
        }

        if ($totalCosts <= 0.0) {
            return null;
        }

        $sums['3000'] = $totalCosts;
        $sums['taxRate'] = $this->getTaxRateSetting($userId);
        return StatisticCalculations::calculateValues(StatisticCalculations::unitRevenue(), $sums, $topAccountMap)['netRentability'];
    }

    private function getTaxRateSetting(string $userId): float {
        $value = $this->portfolioSettings->getValue($userId, 'taxRate', '0');
        return is_numeric($value) ? (float)$value : 0.0;
    }
}
