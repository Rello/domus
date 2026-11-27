<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\{Booking, BookingMapper};
use OCA\Domus\Service\{AllocationService, DistributionService, BookingYearService, ManagementAccessContext, PermissionService};
use OCA\Domus\Exception\ConflictException;
use OCP\{IL10N, IRequest};
use PHPUnit\Framework\TestCase;

class AllocationServiceTest extends TestCase {
    private Booking $source;
    private array $postings = [];
    private array $input;
    private int $writes = 0;
    private bool $closed = false;
    private bool $allowed = true;
    private bool $building = true;
    private bool $failSave = false;
    private array $capabilities = [];
    private bool $importBeforeLock = false;

    private function service(): AllocationService {
        $this->source = new Booking();
        $this->source->setId(10); $this->source->setPropertyId(1); $this->source->setYear(2026); $this->source->setStatus('draft');
        $this->input = ['schemaVersion' => 1, 'bookingId' => 10, 'sourceTotal' => 100.0, 'allocatedTotal' => 20.0, 'unrepresentedTotal' => 80.0,
            'shares' => [['unitId' => 2, 'amount' => 20.0]], 'distributionKey' => ['name' => 'Area']];
        $mapper = $this->createMock(BookingMapper::class);
        $mapper->method('findForUser')->willReturnCallback(fn($id, $user) => $user === 'alice' ? clone $this->source : null);
        $mapper->method('findBySourceProperty')->willReturnCallback(fn() => array_map(fn($row) => clone $row, $this->postings));
        $mapper->method('withFinancialLocks')->willReturnCallback(function ($properties, $units, $user, $operation) {
            self::assertSame([1], $properties);
            if ($this->importBeforeLock) {
                $this->input['shares'][] = ['unitId' => 3, 'amount' => 20.0];
                $this->input['allocatedTotal'] = 40.0; $this->input['unrepresentedTotal'] = 60.0;
            }
            $source = clone $this->source; $postings = $this->postings;
            try { return $operation(); }
            catch (\Throwable $e) { $this->source = $source; $this->postings = $postings; throw $e; }
        });
        $mapper->method('update')->willReturnCallback(function ($row) {
            if ($this->failSave) throw new \RuntimeException('Snapshot storage failed');
            $this->source = clone $row; return $row;
        });
        $engine = $this->createMock(DistributionService::class);
        $engine->method('preview')->willReturnCallback(fn() => $this->input);
        $engine->expects(self::never())->method('distribute');
        $engine->method('postValidatedSnapshot')->willReturnCallback(function ($source, $snapshot, $userId) {
            self::assertSame($this->input, $snapshot);
            $this->writes++;
            $row = new Booking(); $row->setId(20); $row->setUnitId(2); $row->setAmount(20); $row->setAccount(2000); $row->setYear(2026);
            $this->postings[] = $row;
        });
        $engine->method('reverse')->willReturnCallback(function () {
            $this->writes++;
            $row = clone $this->postings[0]; $row->setId(21); $row->setAmount(-20); $this->postings[] = $row;
        });
        $years = $this->createMock(BookingYearService::class);
        $years->method('isYearClosedForBookingScope')->willReturnCallback(fn($year, $property, $unit) => $this->closed && $unit === 2);
        $access = $this->createMock(ManagementAccessContext::class);
        $access->method('actorUserId')->willReturn('alice'); $access->method('activeTeamId')->willReturn('team-a');
        $access->method('assertCapability')->willReturnCallback(function ($capability) {
            $this->capabilities[] = $capability;
            if (!$this->allowed) throw new \DomainException('Admin required');
        });
        $permissions = $this->createMock(PermissionService::class);
        $permissions->method('getRoleFromRequest')->willReturn('buildingMgmt');
        $permissions->method('isBuildingManagement')->willReturnCallback(fn() => $this->building);
        $l10n = $this->createMock(IL10N::class); $l10n->method('t')->willReturnArgument(0);
        return new AllocationService($mapper, $engine, $years, $access, $permissions, $this->createMock(IRequest::class), $l10n);
    }

    public function testFinalizeRetryAndReversalPreserveSnapshotAndPostOnlyOnce(): void {
        $service = $this->service();
        $preview = $service->preview(10, 'alice'); self::assertSame(0, $this->writes);
        $final = $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice');
        self::assertSame([20], $final['snapshot']['postingIds']);
        self::assertSame('team-a', $final['snapshot']['teamId']);
        $this->input['sourceTotal'] = 999.0;
        self::assertSame($final, $service->preview(10, 'alice'));
        self::assertSame($final, $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice'));
        self::assertSame(1, $this->writes);
        $reversed = $service->reverse(10, 'reverse-request-1', 'Wrong invoice', 'alice');
        self::assertSame('reversed', $reversed['status']);
        self::assertSame($final['snapshot'], $reversed['snapshot']);
        self::assertSame([21], $reversed['reversal']['postingIds']);
        self::assertSame($reversed, $service->reverse(10, 'reverse-request-1', 'Wrong invoice', 'alice'));
        self::assertSame(2, $this->writes);
        self::assertContains('finalizeDistributions', $this->capabilities);
        self::assertContains('reverseDistributions', $this->capabilities);
    }

    public function testImportWinningParentLockInvalidatesPreviouslyReviewedPreview(): void {
        $service = $this->service(); $preview = $service->preview(10, 'alice');
        // An import commits a new unit before this finalization acquires the shared parent lock.
        $this->importBeforeLock = true;
        try { $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice'); self::fail(); }
        catch (ConflictException) { self::assertSame(0, $this->writes); self::assertSame([], $this->postings); }
    }

    public function testStalePreviewCannotWrite(): void {
        $service = $this->service(); $preview = $service->preview(10, 'alice'); $this->input['shares'][0]['amount'] = 21;
        try { $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice'); self::fail(); }
        catch (ConflictException) { self::assertSame([], $this->postings); }
    }

    public function testClosedAffectedUnitBlocksFinalizeAndReversal(): void {
        $service = $this->service(); $preview = $service->preview(10, 'alice'); $this->closed = true;
        try { $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice'); self::fail(); }
        catch (ConflictException) { self::assertSame(0, $this->writes); }
        $this->closed = false; $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice'); $this->closed = true;
        $this->expectException(ConflictException::class);
        $service->reverse(10, 'reverse-request-1', 'Correction', 'alice');
    }

    public function testSnapshotFailureRollsBackPostings(): void {
        $service = $this->service(); $preview = $service->preview(10, 'alice'); $this->failSave = true;
        try { $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice'); self::fail(); }
        catch (\RuntimeException $e) { self::assertSame('Snapshot storage failed', $e->getMessage()); }
        self::assertSame([], $this->postings); self::assertNull($this->source->getAllocationSnapshot()); self::assertSame('draft', $this->source->getStatus());
    }

    public function testDifferentRetryPayloadAndChangedPostingsAreBlocked(): void {
        $service = $this->service(); $preview = $service->preview(10, 'alice'); $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice');
        try { $service->finalize(10, 'different', 'finalize-request-1', 'alice'); self::fail(); } catch (ConflictException) {}
        $this->postings[0]->setAmount(99);
        $this->expectException(ConflictException::class);
        $service->reverse(10, 'reverse-request-1', 'Correction', 'alice');
    }

    public function testScopeAndViewAndAdminAreIndependent(): void {
        $service = $this->service();
        try { $service->preview(10, 'bob'); self::fail(); } catch (\OCA\Domus\Exception\ResourceNotFoundException) {}
        $this->building = false;
        try { $service->preview(10, 'alice'); self::fail(); } catch (\DomainException) {}
        $this->building = true; $preview = $service->preview(10, 'alice'); $this->allowed = false;
        $this->expectException(\DomainException::class);
        $service->finalize(10, $preview['previewToken'], 'finalize-request-1', 'alice');
    }

    /** @dataProvider invalidMixed */
    public function testAmbiguousMixedConfigurationIsRejected(array $parts): void {
        $this->expectException(\InvalidArgumentException::class); DistributionService::assertMixedConfiguration($parts);
    }
    public static function invalidMixed(): array {
        return [ [[['type' => 'persons', 'weight' => 1], ['type' => 'consumption', 'weight' => 2]]],
            [[['type' => 'area', 'weight' => 1], ['type' => 'area', 'weight' => 2]]],
            [[['type' => 'area', 'weight' => 0], ['type' => 'unit', 'weight' => 1]]],
            [[['type' => 'mixed', 'weight' => 1], ['type' => 'unit', 'weight' => 1]]],
            [[['type' => 'area', 'weight' => INF], ['type' => 'unit', 'weight' => 1]]],
            [[['type' => 'area', 'weight' => 1]]]];
    }
}
