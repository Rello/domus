<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Tests\Support\{TransferDatabase, TransferQuery};
use PHPUnit\Framework\TestCase;

class FinancialLockTest extends TestCase {
    public function testPropertyAndUnitLocksPrecedeCallbackAndRollbackTogether(): void {
        $db = new class extends TransferDatabase {
            public array $locks = [];
            public function getQueryBuilder(): mixed {
                return new class($this) extends TransferQuery {
                    private string $lockTable = '';
                    public function __construct(private TransferDatabase $database) { parent::__construct($database); }
                    public function update(string $table): self { $this->lockTable = $table; parent::update($table); return $this; }
                    public function set(string $column, mixed $value): self {
                        if ($column === 'id') $this->database->locks[] = [$this->lockTable, $value];
                        parent::set($column, $value); return $this;
                    }
                };
            }
        };
        $db->tables = ['domus_properties' => [['id' => 1, 'user_id' => 'alice'], ['id' => 2, 'user_id' => 'alice']],
            'domus_units' => [['id' => 8, 'property_id' => 1, 'user_id' => 'alice'], ['id' => 3, 'property_id' => 2, 'user_id' => 'alice'],
                ['id' => 99, 'property_id' => 1, 'user_id' => 'bob']]];
        $original = $db->tables;
        $mapper = new BookingMapper($db);
        try {
            $mapper->withFinancialLocks([2, 1, 2], [8, 3], 'alice', function () use ($db) {
                self::assertSame([['domus_properties', 1], ['domus_properties', 2], ['domus_units', 3], ['domus_units', 8]], $db->locks);
                $db->tables['domus_bookings'] = [['id' => 1]];
                throw new \RuntimeException('Late failure');
            }); self::fail();
        } catch (\RuntimeException $e) { self::assertSame('Late failure', $e->getMessage()); }
        self::assertSame($original, $db->tables); self::assertSame(1, $db->rollbacks); self::assertSame(0, $db->commits);
    }

    public function testPropertyTotalsExcludeGeneratedPostingsButUnitTotalsKeepThem(): void {
        $db = new TransferDatabase();
        $db->tables['domus_bookings'] = [
            ['id' => 1, 'user_id' => 'alice', 'year' => 2026, 'property_id' => 1, 'unit_id' => null, 'amount' => 100, 'source_property_booking_id' => null],
            ['id' => 2, 'user_id' => 'alice', 'year' => 2026, 'property_id' => 1, 'unit_id' => 2, 'amount' => 20, 'source_property_booking_id' => 1],
            ['id' => 3, 'user_id' => 'alice', 'year' => 2026, 'property_id' => 1, 'unit_id' => 2, 'amount' => -20, 'source_property_booking_id' => 1],
            ['id' => 4, 'user_id' => 'alice', 'year' => 2026, 'property_id' => 1, 'unit_id' => 2, 'amount' => 5, 'source_property_booking_id' => null],
        ];
        // The query adapter returns contributing rows; assert predicates independently of SQL SUM.
        $mapper = new BookingMapper($db);
        self::assertSame([1, 4], array_column($mapper->sumByAccount('alice', 2026, 1), 'id'));
        self::assertSame([2, 3, 4], array_column($mapper->sumByAccount('alice', 2026, 1, 2), 'id'));
    }
}
