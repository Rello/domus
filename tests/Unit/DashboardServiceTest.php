<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\{Unit, Booking, Tenancy, Partner, Property, Task};
use OCA\Domus\Service\DashboardService;
use PHPUnit\Framework\TestCase;

class DashboardServiceTest extends TestCase {
    /** @dataProvider scopes */
    public function testSummaryUsesCurrentTenanciesAndRoleScope(string $role, bool $empty, int $expectedBookings, float $expectedRentability): void {
        $dependencies = [];
        foreach ((new \ReflectionClass(DashboardService::class))->getConstructor()->getParameters() as $parameter) {
            $dependencies[$parameter->getName()] = $this->createMock($parameter->getType()->getName());
        }
        $dependencies['permissionService']->method('isLandlord')->willReturn($role === 'landlord');
        $dependencies['permissionService']->method('isBuildingManagement')->willReturn($role === 'buildingMgmt');
        $units = [];
        foreach ([1 => null, 2 => 10] as $id => $propertyId) {
            $unit = new Unit(); $unit->setId($id); $unit->setPropertyId($propertyId); $unit->setTotalCosts('100000'); $units[] = $unit;
        }
        $dependencies['unitMapper']->method('findByUser')->willReturn($empty ? [] : $units);
        $property = new Property(); $property->setId(10);
        $dependencies['propertyMapper']->method('findByUser')->willReturn([$property]);
        $tenancies = [];
        foreach ([1, 2] as $unitId) {
            foreach (['active', 'future', 'historical'] as $status) {
                $tenancy = new Tenancy(); $tenancy->setUnitId($unitId); $tenancy->setStatus($status); $tenancy->setBaseRent($unitId === 2 ? '0' : '1000'); $tenancy->setAssignmentType($unitId === 2 ? 'ownership' : 'tenancy');
                $partner = new Partner(); $partner->setPartnerType($unitId === 2 ? 'owner' : 'tenant'); $tenancy->setPartners([$partner]);
                $tenancies[] = $tenancy;
            }
        }
        $dependencies['tenancyService']->method('listTenancies')->willReturn($tenancies);
        $dependencies['tenancyService']->method('sumTenanciesForYear')->willReturn(['1000' => 12000.0]);
        $bookings = [];
        foreach ([[1, null, 1000], [2, 10, 2000], [null, 10, 3000]] as [$unitId, $propertyId, $amount]) {
            $booking = new Booking(); $booking->setUnitId($unitId); $booking->setPropertyId($propertyId); $booking->setAmount($amount); $booking->setAccount('2100'); $bookings[] = $booking;
        }
        $dependencies['bookingMapper']->method('findByUser')->willReturn($bookings);
        $dependencies['accountService']->method('getTopAccountNumberMap')->willReturn([]);
        $dependencies['accountService']->method('resolveTopAccountNumber')->willReturnCallback(fn($number) => $number);
        $reminder = strtotime('+7 days');
        $task = new Task();
        $task->setId(42); $task->setEntityType('unit'); $task->setEntityId(1);
        $task->setDueDate('2020-01-02'); $task->setDeferredUntil($reminder);
        $dependencies['taskService']->method('listOpenTasks')->willReturn([$task]);
        $dependencies['workflowRunService']->method('listOpenStepsForUser')->willReturn([
            ['stepId' => 43, 'dueDate' => date('Y-m-d', $reminder), 'deferredUntil' => $reminder],
        ]);
        $service = new DashboardService(...array_values($dependencies));
        $summary = $service->getSummary('alice', 2026, $role);
        self::assertCount(2, $summary['openTasks']);
        self::assertSame(date('Y-m-d', $reminder), $summary['openTasks'][1]['dueDate']);
        self::assertSame($reminder, $summary['nextTaskReminder']);
        self::assertSame($empty || $role === 'buildingMgmt' ? '0.00' : '1000.00', $summary['monthlyBaseRentSum']);
        self::assertSame($empty ? 0 : 1, $summary['tenancyCount']);
        self::assertSame($expectedBookings, $summary['bookingCount']);
        if ($empty) { self::assertNull($summary['overallRentability']); }
        else { self::assertEqualsWithDelta($expectedRentability, $summary['overallRentability'], 0.00001); }
    }

    public function testManagementTotalsRemainStableAcrossFinalizationAndReversal(): void {
        $deps = [];
        foreach ((new \ReflectionClass(DashboardService::class))->getConstructor()->getParameters() as $parameter) $deps[$parameter->getName()] = $this->createMock($parameter->getType()->getName());
        $deps['permissionService']->method('isBuildingManagement')->willReturn(true);
        $property = new Property(); $property->setId(10);
        $unit = new Unit(); $unit->setId(2); $unit->setPropertyId(10); $unit->setTotalCosts(1000);
        $deps['propertyMapper']->method('findByUser')->willReturn([$property]);
        $deps['unitMapper']->method('findByUser')->willReturn([$unit]);
        $deps['accountService']->method('resolveTopAccountNumber')->willReturnArgument(0);
        $source = new Booking(); $source->setId(1); $source->setPropertyId(10); $source->setAmount(100); $source->setAccount(2100); $source->setStatus('draft');
        $direct = new Booking(); $direct->setId(2); $direct->setPropertyId(10); $direct->setUnitId(2); $direct->setAmount(5); $direct->setAccount(2100);
        $rows = [$source, $direct];
        $deps['bookingMapper']->method('findByUser')->willReturnCallback(static function () use (&$rows) { return $rows; });
        $service = new DashboardService(...array_values($deps));
        $before = $service->getSummary('alice', 2026, 'buildingMgmt');
        self::assertSame('105.00', $before['annualResult']); self::assertSame(2, $before['bookingCount']);
        $generated = clone $source; $generated->setId(3); $generated->setUnitId(2); $generated->setSourcePropertyBookingId(1); $generated->setAmount(20); $generated->setStatus('locked');
        $source->setStatus('distributed'); $rows[] = $generated;
        $finalized = $service->getSummary('alice', 2026, 'buildingMgmt');
        $reversal = clone $generated; $reversal->setId(4); $reversal->setAmount(-20); $rows[] = $reversal; $source->setStatus('locked');
        $reversed = $service->getSummary('alice', 2026, 'buildingMgmt');
        foreach ([$finalized, $reversed] as $summary) {
            foreach (['annualResult', 'bookingCount', 'overallRentability'] as $field) self::assertSame($before[$field], $summary[$field], $field);
        }
        // The input ledger remains intact for unit-specific calculations.
        self::assertSame(20.0, (float)$generated->getAmount()); self::assertSame(-20.0, (float)$reversal->getAmount());
    }

    public static function scopes(): array {
        return [
            ['landlord', false, 1, 0.11],
            ['landlord', true, 0, 0.0],
            ['buildingMgmt', false, 2, 0.07],
            ['buildingMgmt', true, 2, 0.0],
        ];
    }
}
