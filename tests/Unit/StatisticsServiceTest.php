<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;
use OCA\Domus\Db\{Tenancy, Unit};
use OCA\Domus\Service\StatisticsService;
use PHPUnit\Framework\TestCase;
class StatisticsServiceTest extends TestCase {
    public function testEmptyScopeDoesNotInventAYear(): void {
        $service = $this->service([], ['2000'], 2, 1);
        self::assertSame(['years' => [], 'series' => [], 'breakdown' => []], $service->accountTotalsByYear(['02000', '2000'], 'alice', 2, 1));
    }
    public function testDirectParentAndChildPostingsAreSeparate(): void {
        $service = $this->service([
            ['year' => 2024, 'account' => '2000', 'total' => 10],
            ['year' => 2025, 'account' => '2000', 'total' => 100],
            ['year' => 2025, 'account' => '2001', 'total' => 200],
        ], ['2000', '2001'], 2, 1);
        $result = $service->accountTotalsByYear(['02000', '2000', '2001'], 'alice', 2, 1);
        self::assertSame([2024, 2025], $result['years']);
        self::assertSame([2000 => [10.0, 100.0], 2001 => [0.0, 200.0]], $result['series']);
        self::assertCount(3, $result['breakdown']);
    }
    public function testUnitAndPropertyBreakdownReconcilesIncludingZeroNetActivity(): void {
        $service = $this->service([
            ['year' => 2025, 'account' => '2300', 'unit_id' => 1, 'property_id' => 2, 'total' => 100, 'booking_count' => 1],
            ['year' => 2025, 'account' => '2300', 'unit_id' => 3, 'property_id' => 2, 'total' => -100, 'booking_count' => 1],
            ['year' => 2025, 'account' => '2300', 'unit_id' => 4, 'property_id' => 2, 'total' => 0, 'booking_count' => 2],
            ['year' => 2025, 'account' => '2300', 'unit_id' => null, 'property_id' => 2, 'total' => 50, 'booking_count' => 1],
        ], ['2300'], 2, 1);
        $result = $service->accountTotalsByYear(['2300'], 'alice', 2, 1);
        self::assertSame([2300 => [50.0]], $result['series']);
        self::assertSame([1, 3, 4, null], array_column($result['breakdown'], 'unitId'));
        self::assertSame([100.0, -100.0, 0.0, 50.0], array_column($result['breakdown'], 'total'));
        self::assertSame([1, 1, 2, 1], array_column($result['breakdown'], 'bookingCount'));
    }
    public function testYearClosingStatusIncludesUnitsWithoutBookingsAndBothKindsOfClosure(): void {
        $currentYear = (int)date('Y');
        $units = [];
        foreach ([1 => 9, 2 => 9, 3 => null] as $id => $propertyId) {
            $unit = new Unit();
            $unit->setId($id);
            $unit->setLabel('Unit ' . $id);
            $unit->setPropertyId($propertyId);
            $units[] = $unit;
        }
        $rental = new Tenancy();
        $rental->setStartDate(($currentYear - 4) . '-01-01');
        $rental->setEndDate(($currentYear - 4) . '-12-31');
        $dependencies = $this->dependencies();
        $dependencies['permissionService']->method('isBuildingManagement')->with('buildingMgmt')->willReturn(true);
        $dependencies['unitMapper']->method('findByUser')->with('alice', null, false)->willReturn($units);
        $dependencies['bookingYearService']->expects(self::once())->method('getClosedYearsForUnits')
            ->with([1, 2])->willReturn([1 => [$currentYear - 2 => true]]);
        $dependencies['bookingYearService']->expects(self::once())->method('getClosedYearsForProperties')
            ->with([9])->willReturn([9 => [$currentYear - 1 => true]]);
        $dependencies['tenancyService']->method('listTenanciesByUnit')->with('alice')->willReturn([1 => [$rental]]);
        $dependencies['bookingService']->method('sumByAccountGrouped')->with('alice', null, 'unit')->willReturn([
            ['unit_id' => 1, 'year' => $currentYear - 3, 'total' => 0],
            ['unit_id' => 3, 'year' => $currentYear - 5, 'total' => 1],
            ['unit_id' => 99, 'year' => $currentYear - 6, 'total' => 1],
        ]);

        $report = (new StatisticsService(...array_values($dependencies)))->yearClosingStatus('alice', null, 'buildingMgmt');
        self::assertSame(range($currentYear, $currentYear - 4), $report['years']);
        self::assertSame([
            ['unitId' => 1, 'label' => 'Unit 1', 'propertyId' => 9, 'closedYears' => [$currentYear - 2, $currentYear - 1]],
            ['unitId' => 2, 'label' => 'Unit 2', 'propertyId' => 9, 'closedYears' => [$currentYear - 1]],
        ], $report['units']);
    }

    public function testYearClosingStatusEmptyPropertyDoesNotLoadHistory(): void {
        $dependencies = $this->dependencies();
        $dependencies['permissionService']->method('isBuildingManagement')->with('buildingMgmt')->willReturn(true);
        $dependencies['unitMapper']->method('findByUser')->with('alice', 99, false)->willReturn([]);
        $dependencies['bookingYearService']->expects(self::never())->method('getClosedYearsForUnits');
        $dependencies['bookingService']->expects(self::never())->method('sumByAccountGrouped');

        self::assertSame(['years' => [], 'units' => []],
            (new StatisticsService(...array_values($dependencies)))->yearClosingStatus('alice', 99, 'buildingMgmt'));
    }

    private function service(array $rows, array $accounts, int $propertyId, int $unitId): StatisticsService {
        $dependencies = $this->dependencies();
        $dependencies['bookingService']->expects(self::once())->method('sumByAccountPerYear')->with('alice', $accounts, $propertyId, $unitId)->willReturn($rows);
        return new StatisticsService(...array_values($dependencies));
    }

    private function dependencies(): array {
        $dependencies = [];
        foreach ((new \ReflectionClass(StatisticsService::class))->getConstructor()->getParameters() as $parameter) {
            $dependencies[$parameter->getName()] = $this->createMock($parameter->getType()->getName());
        }
        return $dependencies;
    }
}
