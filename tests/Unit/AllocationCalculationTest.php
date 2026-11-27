<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\{Booking, Property, Unit, DistributionKey, DistributionKeyUnit};
use OCA\Domus\Service\DistributionService;
use PHPUnit\Framework\TestCase;

class AllocationCalculationTest extends TestCase {
    private array $dependencies;
    private Booking $source;
    private function fixture(array $entries = [], string $validTo = '2026-12-31', string $amount = '0.02', string $base = '4'): DistributionService {
        $deps = [];
        foreach ((new \ReflectionClass(DistributionService::class))->getConstructor()->getParameters() as $parameter) $deps[$parameter->getName()] = $this->createMock($parameter->getType()->getName());
        $deps['l10n']->method('t')->willReturnArgument(0);
        $booking = new Booking(); $booking->setId(10); $booking->setPropertyId(1); $booking->setDistributionKeyId(2); $booking->setStatus('draft');
        $booking->setAmount($amount); $booking->setAccount(2000); $booking->setDate('2026-01-01'); $booking->setPeriodFrom('2026-01-01'); $booking->setPeriodTo('2026-12-31');
        $key = new DistributionKey(); $key->setId(2); $key->setPropertyId(1); $key->setType('unit'); $key->setName('Units');
        $key->setConfigJson('{"base":' . $base . '}'); $key->setValidFrom('2020-01-01'); $key->setValidTo($validTo);
        $property = new Property(); $property->setId(1);
        $units = [];
        foreach ([4, 1, 3, 2] as $id) { $unit = new Unit(); $unit->setId($id); $unit->setLabel('Unit ' . $id); $units[] = $unit; }
        $values = [];
        foreach ($entries as $i => $dates) {
            $value = new DistributionKeyUnit(); $value->setId($i + 1); $value->setUnitId(1); $value->setValue(1); $value->setValidFrom($dates[0]); $value->setValidTo($dates[1]); $values[] = $value;
        }
        $deps['bookingMapper']->method('findForUser')->willReturn($booking);
        $deps['propertyMapper']->method('findForUser')->willReturn($property);
        $deps['unitMapper']->method('findByUser')->willReturn($units);
        $deps['distributionKeyMapper']->method('findForUser')->willReturn($key);
        $deps['distributionKeyUnitMapper']->method('findValidForKey')->willReturn($values);
        $this->dependencies = $deps; $this->source = $booking;
        return new DistributionService(...array_values($deps));
    }

    public function testPostingUsesValidatedSharesWithoutReadingChangedUnitSet(): void {
        $engine = $this->fixture(); $snapshot = $engine->preview(10, 'alice');
        // Simulate a different unit inventory becoming visible after validation. The
        // materializer must not query it or recalculate, even at READ COMMITTED.
        $units = $this->createMock(\OCA\Domus\Db\UnitMapper::class);
        $units->expects(self::never())->method('findByUser');
        $keys = $this->createMock(\OCA\Domus\Db\DistributionKeyMapper::class);
        $keys->expects(self::never())->method('findForUser');
        $this->dependencies['unitMapper'] = $units; $this->dependencies['distributionKeyMapper'] = $keys;
        $posted = [];
        $this->dependencies['bookingMapper']->method('insert')->willReturnCallback(function ($booking) use (&$posted) {
            $posted[] = ['unitId' => $booking->getUnitId(), 'amount' => (float)$booking->getAmount(), 'periodFrom' => $booking->getPeriodFrom(), 'periodTo' => $booking->getPeriodTo()]; return $booking;
        });
        $engine = new DistributionService(...array_values($this->dependencies));
        $engine->postValidatedSnapshot($this->source, $snapshot, 'alice');
        self::assertSame(array_column($snapshot['shares'], 'unitId'), array_column($posted, 'unitId'));
        self::assertSame(array_column($snapshot['shares'], 'amount'), array_column($posted, 'amount'));
        foreach ($posted as $row) { self::assertSame($snapshot['period']['from'], $row['periodFrom']); self::assertSame($snapshot['period']['to'], $row['periodTo']); }
    }

    public function testTinySharesNeverTurnNegativeAndOrderIsDeterministic(): void {
        $result = $this->fixture()->preview(10, 'alice');
        self::assertSame([1, 2, 3, 4], array_column($result['shares'], 'unitId'));
        self::assertSame([0.0, 0.0, 0.01, 0.01], array_column($result['shares'], 'amount'));
        self::assertSame(0.02, $result['allocatedTotal']); self::assertSame(0.0, $result['unrepresentedTotal']);
        self::assertSame(1, $result['schemaVersion']); self::assertCount(4, $result['unitInputs']);
    }

    public function testPartialNegativeAmountReconcilesWithoutAssigningOutsideShare(): void {
        $result = $this->fixture([], '2026-12-31', '-1.01', '8')->preview(10, 'alice');
        self::assertSame(-0.51, $result['allocatedTotal']); self::assertSame(-0.5, $result['unrepresentedTotal']);
        self::assertSame(-1.01, round($result['allocatedTotal'] + $result['unrepresentedTotal'], 2));
    }

    public function testOverrepresentedBaseRejected(): void {
        $this->expectException(\InvalidArgumentException::class); $this->fixture([], '2026-12-31', '100', '3')->preview(10, 'alice');
    }

    public function testPartialKeyCoverageRejected(): void {
        $this->expectException(\InvalidArgumentException::class); $this->fixture([], '2026-06-30')->preview(10, 'alice');
    }

    /** @dataProvider ambiguousDates */
    public function testChangedOverlappingOrPartialValuesRejected(array $entries): void {
        $this->expectException(\InvalidArgumentException::class); $this->fixture($entries)->preview(10, 'alice');
    }
    public static function ambiguousDates(): array {
        return [ [[['2026-01-01', '2026-06-30'], ['2026-07-01', null]]],
            [[['2025-01-01', null], ['2026-01-01', null]]], [[['2026-02-01', null]]], [[['2025-01-01', '2026-11-30']]] ];
    }

    public function testCoveringDatedInputIsCapturedInSnapshot(): void {
        $result = $this->fixture([['2025-01-01', null]])->preview(10, 'alice');
        self::assertSame('2025-01-01', $result['datedValues'][0]['validFrom']);
        self::assertSame(1.0, $result['unitInputs'][0]['value']);
    }
}
