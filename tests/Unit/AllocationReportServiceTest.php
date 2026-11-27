<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\{Booking, Partner, Property, Tenancy, Unit};
use OCA\Domus\Service\AllocationReportService;
use OCA\Domus\Exception\ConflictException;
use PHPUnit\Framework\TestCase;

class AllocationReportServiceTest extends TestCase {
    private array $deps;
    private array $records = [];
    private AllocationReportService $service;

    protected function setUp(): void {
        foreach ((new \ReflectionClass(AllocationReportService::class))->getConstructor()->getParameters() as $parameter) {
            $this->deps[$parameter->getName()] = $this->createMock($parameter->getType()->getName());
        }
        $this->deps['l10n']->method('t')->willReturnArgument(0);
        $this->deps['permissions']->method('isBuildingManagement')->willReturn(true);
        $this->deps['permissions']->method('getRoleFromRequest')->willReturn('buildingMgmt');
        $property = new Property(); $property->setId(1); $property->setName('House');
        $unit = new Unit(); $unit->setId(2); $unit->setPropertyId(1); $unit->setLabel('Flat');
        $this->deps['properties']->method('findForUser')->willReturn($property);
        $this->deps['units']->method('findForUser')->willReturn($unit);
        $this->deps['units']->method('findByUser')->willReturn([$unit]);
        $this->deps['bookings']->method('findByUser')->willReturnCallback(fn() => $this->records);
        $this->deps['bookings']->method('withFinancialLocks')->willReturnCallback(static fn($p, $u, $user, $operation) => $operation());
        $this->deps['accounts']->method('label')->willReturn('Expense');
        $this->deps['access']->method('actorUserId')->willReturn('alice');
        $this->service = new AllocationReportService(...array_values($this->deps));
    }

    private function source(int $id = 10, float $amount = 100): Booking {
        $booking = new Booking(); $booking->setId($id); $booking->setPropertyId(1); $booking->setAccount(2000);
        $booking->setAmount($amount); $booking->setYear(2026); $booking->setDate('2026-01-01'); $booking->setStatus('distributed');
        $booking->setDistributionKeyId(4);
        $snapshot = ['schemaVersion' => 1, 'source' => $booking->jsonSerialize(), 'accountLabel' => 'Original expense',
            'distributionKey' => ['id' => 4, 'name' => 'Original area', 'config' => ['base' => 100]],
            'period' => ['from' => '2026-01-01', 'to' => '2026-12-31'], 'sourceTotal' => $amount,
            'allocatedTotal' => round($amount * 0.625, 2), 'unrepresentedTotal' => round($amount * 0.375, 2),
            'shares' => [['unitId' => 2, 'unitLabel' => 'Flat', 'amount' => round($amount * 0.625, 2), 'shareValue' => 62.5, 'shareBase' => 100]]];
        $booking->setAllocationSnapshot(json_encode($snapshot));
        return $booking;
    }

    private function preview(): array { return $this->service->preview(1, 2, 2026, 'alice'); }
    public function testSnapshotsRemainAuthoritativeAndGeneratedPostingsAreNotCountedTwice(): void {
        $source = $this->source(); $source->setAmount(999); $source->setDescription('Changed');
        $posting = new Booking(); $posting->setId(11); $posting->setSourcePropertyBookingId(10); $posting->setAmount(62.5); $posting->setUnitId(2);
        $this->records = [$source, $posting, $this->source(20, 0.10)];
        $report = $this->preview();
        self::assertCount(2, $report['rows']);
        self::assertSame(6256, $report['totals']['amountCents']);
        self::assertSame(10010, $report['totals']['sourceCents']);
        self::assertSame(62.5, $report['rows'][0]['shares'][0]['shareValue']);
        self::assertCount(1, $report['accountTotals']);
        self::assertSame('Original area', $report['rows'][0]['distributionKey']['name']);
    }

    public function testReversalRetainsEvidenceButContributesZero(): void {
        $booking = $this->source(); $booking->setAllocationReversal(json_encode(['reason' => 'Correction', 'reversedAt' => 1]));
        $this->records = [$booking]; $report = $this->preview();
        self::assertSame('reversed', $report['rows'][0]['status']);
        self::assertSame(0, $report['totals']['amountCents']);
        self::assertSame(100, $report['rows'][0]['snapshot']['sourceTotal']);
    }

    public function testDirectExpenseAndNegativeAllocationUseCents(): void {
        $direct = new Booking(); $direct->setId(12); $direct->setUnitId(2); $direct->setAmount(0.1); $direct->setAccount(2000);
        $this->records = [$this->source(10, -100), $direct];
        self::assertSame(-6240, $this->preview()['totals']['amountCents']);
    }

    public function testOwnerContactsStayTogetherWithoutFinancialShares(): void {
        $assignment = new Tenancy(); $assignment->setId(5); $assignment->setAssignmentType('ownership'); $assignment->setStartDate('2026-06-01');
        $contacts = [];
        foreach ([3 => 'First', 4 => 'Second'] as $id => $name) { $partner = new Partner(); $partner->setId($id); $partner->setName($name); $contacts[] = $partner; }
        $assignment->setPartners($contacts);
        $this->deps['tenancies']->method('getTenanciesForUnit')->willReturn([$assignment]);
        $report = $this->preview();
        self::assertCount(2, $report['units'][0]['ownerAssignments'][0]['contacts']);
        self::assertArrayNotHasKey('amount', $report['units'][0]['ownerAssignments'][0]);
    }

    public function testRentalAssignmentIsNotIncludedAsOwner(): void {
        $assignment = new Tenancy(); $assignment->setId(5); $assignment->setStartDate('2020-01-01');
        $this->deps['tenancies']->method('getTenanciesForUnit')->willReturn([$assignment]);
        self::assertSame([], $this->preview()['units'][0]['ownerAssignments']);
    }

    public function testProvisionalReportsCanBeDownloadedAndSaved(): void {
        $booking = $this->source(); $snapshot = json_decode($booking->getAllocationSnapshot(), true);
        $booking->setAllocationSnapshot(null); $booking->setStatus('draft'); $this->records = [$booking];
        $this->deps['distributions']->method('preview')->willReturn($snapshot);
        $report = $this->preview();
        self::assertTrue($report['provisional']);
        self::assertNotEmpty($report['warnings']);
        self::assertArrayNotHasKey('canIssue', $report);
        $csv = $this->service->export(1, 2, 2026, 'csv', $report['previewToken'], 'alice');
        self::assertStringContainsString('Provisional', $csv['content']);
        $this->deps['access']->expects(self::once())->method('assertCapability')->with('addDocuments');
        $this->deps['documents']->expects(self::once())->method('createContentForTargets')->with('alice',
            [['entityType' => 'unit', 'entityId' => 2], ['entityType' => 'property', 'entityId' => 1]],
            self::stringContains('provisional.md'), self::stringContains('Provisional'), 2026, 'Allocation report')
            ->willReturn(['links' => [], 'filePath' => '/fixture/report.md']);
        self::assertSame('/fixture/report.md', $this->service->documents(1, 2, 2026, 'md', $report['previewToken'], 'alice')['filePath']);
    }

    public function testMissingSnapshotIsDisclosedWithoutBlockingExport(): void {
        $booking = $this->source(); $booking->setAllocationSnapshot(null); $this->records = [$booking];
        $report = $this->preview();
        self::assertSame('unverified', $report['rows'][0]['status']);
        self::assertTrue($report['provisional']);
        self::assertStringContainsString('original allocation details', $this->service->export(1, 2, 2026, 'md', $report['previewToken'], 'alice')['content']);
    }

    /** @dataProvider exportActions */
    public function testChangedInputsRejectExportAndSaveBeforeFiles(string $method): void {
        $token = $this->preview()['previewToken']; $this->records = [$this->source()];
        $this->deps['documents']->expects(self::never())->method('createContentForTargets');
        $this->expectException(ConflictException::class);
        $this->service->$method(1, 2, 2026, 'md', $token, 'alice');
    }
    public static function exportActions(): array { return [['export'], ['documents']]; }

    public function testSaveRequiresDocumentCapability(): void {
        $this->deps['access']->expects(self::once())->method('assertCapability')->with('addDocuments')->willThrowException(new \DomainException('Denied'));
        $this->deps['documents']->expects(self::never())->method('createContentForTargets');
        $this->expectException(\DomainException::class);
        $this->service->documents(1, 2, 2026, 'md', 'token', 'alice');
    }

    public function testExportRetainsFinalizedFactsAndEscapesCsvFormula(): void {
        $booking = $this->source(); $snapshot = json_decode($booking->getAllocationSnapshot(), true);
        $snapshot['source']['description'] = "\t=HYPERLINK(\"evil\")";
        $snapshot['distributionKey']['name'] = '<script>|'; $booking->setAllocationSnapshot(json_encode($snapshot));
        $booking->setAmount(900); $this->records = [$booking]; $report = $this->preview();
        self::assertFalse($report['provisional']);
        $csv = $this->service->export(1, 2, 2026, 'csv', $report['previewToken'], 'alice');
        self::assertStringContainsString("'\t=HYPERLINK", $csv['content']);
        self::assertStringContainsString('62.5 / 100', $csv['content']);
        self::assertStringContainsString('_report.csv', $csv['fileName']);
        $md = $this->service->export(1, 2, 2026, 'md', $report['previewToken'], 'alice');
        self::assertStringNotContainsString('<script>', $md['content']);
        self::assertStringContainsString('&lt;script&gt;\\|', $md['content']);
    }

    public function testDocumentSaveRecomputesOnlyOnceAndDoesNotWriteBookings(): void {
        $token = $this->preview()['previewToken'];
        $this->deps['bookings']->expects(self::once())->method('findByUser');
        $this->deps['bookings']->expects(self::never())->method('update');
        $this->deps['bookings']->expects(self::never())->method('insert');
        $this->deps['documents']->method('createContentForTargets')->willReturn(['links' => []]);
        $this->service->documents(1, 2, 2026, 'md', $token, 'alice');
    }

    public function testOtherPropertyUnitAndIneligibleViewAreRejected(): void {
        $foreign = new Unit(); $foreign->setId(2); $foreign->setPropertyId(99);
        $this->deps['units'] = $this->createMock(\OCA\Domus\Db\UnitMapper::class);
        $this->deps['units']->method('findForUser')->willReturn($foreign);
        $service = new AllocationReportService(...array_values($this->deps));
        $this->expectException(\OCA\Domus\Exception\ResourceNotFoundException::class);
        $service->preview(1, 2, 2026, 'alice');
    }

    public function testIneligibleViewCannotReadOrDownload(): void {
        $this->deps['permissions'] = $this->createMock(\OCA\Domus\Service\PermissionService::class);
        $service = new AllocationReportService(...array_values($this->deps));
        $this->expectException(\DomainException::class);
        $service->export(1, 2, 2026, 'md', 'token', 'alice');
    }
}
