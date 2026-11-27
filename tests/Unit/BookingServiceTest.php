<?php

/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

declare(strict_types=1);

namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\ActionLogMapper;
use OCA\Domus\Db\Booking;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Db\DistributionKeyMapper;
use OCA\Domus\Db\DocumentLinkMapper;
use OCA\Domus\Db\Property;
use OCA\Domus\Db\PropertyMapper;
use OCA\Domus\Db\Unit;
use OCA\Domus\Db\UnitMapper;
use OCA\Domus\Exception\ConflictException;
use OCA\Domus\Service\AccountService;
use OCA\Domus\Service\BookingService;
use OCA\Domus\Service\BookingYearService;
use OCP\IL10N;
use PHPUnit\Framework\TestCase;

class BookingServiceTest extends TestCase {
    public function testCopiesOnlySelectedDirectBookingsAndSkipsMatchingBookingsOnRetry(): void {
        $source = $this->createDraftBooking();
        $source->setUnitId(4);
        $source->setDate('2024-02-29');
        $source->setDeliveryDate('2024-03-12');
        $source->setPeriodFrom('2023-12-01');
        $source->setPeriodTo('2024-02-29');
        $source->setDescription('Regular charge');
        $source->setHasDocuments(true);
        $other = clone $source;
        $other->setId(8);
        $other->setDescription('One-off charge');
        $allocation = clone $source;
        $allocation->setId(9);
        $allocation->setSourcePropertyBookingId(50);

        $destination = [];
        $mapper = $this->createMock(BookingMapper::class);
        $mapper->method('findByUser')->willReturnCallback(function (string $user, array $filter) use ($source, $other, $allocation, &$destination): array {
            self::assertSame('user1', $user);
            self::assertSame(4, $filter['unitId']);
            return match ($filter['year']) {
                2024 => [$source, $other, $allocation],
                2025 => $destination,
            };
        });
        $mapper->expects($this->once())->method('insert')->willReturnCallback(function (Booking $booking) use (&$destination): Booking {
            self::assertSame(2025, $booking->getYear());
            self::assertSame('2025-02-28', $booking->getDate());
            self::assertSame('2025-03-12', $booking->getDeliveryDate());
            self::assertSame('2024-12-01', $booking->getPeriodFrom());
            self::assertSame('2025-02-28', $booking->getPeriodTo());
            self::assertSame('Regular charge', $booking->getDescription());
            self::assertSame(120.50, $booking->getAmount());
            self::assertSame(9, $booking->getPropertyId());
            self::assertSame('draft', $booking->getStatus());
            self::assertFalse($booking->getHasDocuments());
            self::assertNull($booking->getSourcePropertyBookingId());
            $destination[] = $booking;
            return $booking;
        });
        $service = $this->createService(bookingMapper: $mapper);
        $preview = $service->previewPreviousYear(4, 2025, 'user1');
        self::assertSame([7, 8], array_column($preview, 'id'));
        $selection = [7 => $preview[0]['fingerprint']];
        self::assertSame(1, $service->copyPreviousYear(4, 2025, $selection, 'user1'));
        self::assertSame(0, $service->copyPreviousYear(4, 2025, $selection, 'user1'));
        self::assertTrue($service->previewPreviousYear(4, 2025, 'user1')[0]['alreadyExists']);
    }

    public function testCopyChecksDestinationLockBeforeReadingOrInsertingCandidates(): void {
        $mapper = $this->createMock(BookingMapper::class);
        $mapper->expects($this->never())->method('findByUser');
        $mapper->expects($this->never())->method('insert');
        $years = $this->createMock(BookingYearService::class);
        $years->expects($this->once())->method('isYearClosedForBookingScope')->with(2025, 9, 4)->willReturn(true);
        $service = $this->createService(bookingMapper: $mapper, bookingYearService: $years);

        $this->expectExceptionMessage('Bookings cannot be changed in a closed year.');
        $service->copyPreviousYear(4, 2025, [7 => 'fingerprint'], 'user1');
    }

    public function testCopyRejectsSourceBookingThatChangedAfterReview(): void {
        $source = $this->createDraftBooking();
        $source->setUnitId(4);
        $mapper = $this->createMock(BookingMapper::class);
        $mapper->method('findByUser')->willReturnCallback(fn(string $user, array $filter) => $filter['year'] === 2024 ? [$source] : []);
        $mapper->expects($this->never())->method('insert');
        $service = $this->createService(bookingMapper: $mapper);
        $preview = $service->previewPreviousYear(4, 2025, 'user1');
        $source->setAmount(150);

        $this->expectException(ConflictException::class);
        $service->copyPreviousYear(4, 2025, [7 => $preview[0]['fingerprint']], 'user1');
    }

    public function testBookingClosureStateUsesTheExistingBookingScope(): void {
        foreach ([false, true] as $closed) {
            $booking = $this->createDraftBooking();
            $booking->setYear(2025);
            $booking->setPropertyId(9);
            $booking->setUnitId(34);
            $years = $this->createMock(BookingYearService::class);
            $years->expects($this->once())->method('isYearClosedForBookingScope')->with(2025, 9, 34)->willReturn($closed);
            $service = $this->createService(bookingYearService: $years);
            self::assertSame($closed, $service->isBookingYearClosed($booking));
        }
    }

    public function testCreateBookingRejectsClosedPropertyYear(): void {
        $bookingMapper = $this->createMock(BookingMapper::class);
        $bookingMapper->expects($this->never())->method('insert');

        $bookingYearService = $this->createConfiguredMock(BookingYearService::class, [
            'isYearClosedForBookingScope' => true,
        ]);

        $service = $this->createService(
            bookingMapper: $bookingMapper,
            bookingYearService: $bookingYearService,
        );

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Bookings cannot be changed in a closed year.');

        $service->createBooking([
            'account' => 2100,
            'date' => '2025-03-15',
            'deliveryDate' => '2025-03-15',
            'amount' => '125.00',
            'propertyId' => 9,
        ], 'user1');
    }

    public function testUpdateBookingRejectsExistingClosedYear(): void {
        $booking = $this->createDraftBooking();
        $booking->setYear(2025);
        $booking->setPropertyId(9);

        $bookingMapper = $this->createMock(BookingMapper::class);
        $bookingMapper->method('findForUser')->with(7, 'user1')->willReturn($booking);
        $bookingMapper->expects($this->never())->method('update');

        $bookingYearService = $this->createMock(BookingYearService::class);
        $bookingYearService->expects($this->atLeastOnce())
            ->method('isYearClosedForBookingScope')
            ->with(2025, 9, null)
            ->willReturn(true);

        $service = $this->createService(
            bookingMapper: $bookingMapper,
            bookingYearService: $bookingYearService,
        );

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Bookings cannot be changed in a closed year.');

        $service->updateBooking(7, ['description' => 'Updated'], 'user1');
    }

    public function testUpdateBookingRejectsTargetClosedUnitYear(): void {
        $booking = $this->createDraftBooking();
        $booking->setYear(2024);
        $booking->setUnitId(4);

        $bookingMapper = $this->createMock(BookingMapper::class);
        $bookingMapper->method('findForUser')->with(7, 'user1')->willReturn($booking);
        $bookingMapper->expects($this->never())->method('update');

        $bookingYearService = $this->createMock(BookingYearService::class);
        $bookingYearService->method('isYearClosedForBookingScope')
            ->willReturnCallback(static fn(int $year, ?int $propertyId, ?int $unitId): bool => $year === 2025 && $unitId === 4);

        $service = $this->createService(
            bookingMapper: $bookingMapper,
            bookingYearService: $bookingYearService,
        );

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Bookings cannot be changed in a closed year.');

        $service->updateBooking(7, ['date' => '2025-01-10'], 'user1');
    }

    public function testDeleteBookingRejectsClosedYear(): void {
        $booking = $this->createDraftBooking();
        $booking->setYear(2025);
        $booking->setUnitId(4);

        $bookingMapper = $this->createMock(BookingMapper::class);
        $bookingMapper->method('findForUser')->with(7, 'user1')->willReturn($booking);
        $bookingMapper->expects($this->never())->method('delete');

        $bookingYearService = $this->createConfiguredMock(BookingYearService::class, [
            'isYearClosedForBookingScope' => true,
        ]);

        $service = $this->createService(
            bookingMapper: $bookingMapper,
            bookingYearService: $bookingYearService,
        );

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('Bookings cannot be changed in a closed year.');

        $service->deleteBooking(7, 'user1');
    }

    public function testDeleteBookingRemovesLinkedDocumentsAndActionLogs(): void {
        $booking = $this->createDraftBooking();

        $bookingMapper = $this->createMock(BookingMapper::class);
        $bookingMapper->method('findForUser')->with(7, 'user1')->willReturn($booking);
        $bookingMapper->expects($this->once())->method('delete')->with($booking);

        $documentLinkMapper = $this->createMock(DocumentLinkMapper::class);
        $documentLinkMapper->expects($this->once())
            ->method('deleteForEntity')
            ->with('user1', 'booking', 7);

        $actionLogMapper = $this->createMock(ActionLogMapper::class);
        $actionLogMapper->expects($this->once())
            ->method('deleteForEntity')
            ->with('user1', 'booking', 7);
        $actionLogMapper->expects($this->once())
            ->method('deleteForLinkedEntity')
            ->with('user1', 'booking', 7);

        $service = $this->createService(
            bookingMapper: $bookingMapper,
            documentLinkMapper: $documentLinkMapper,
            actionLogMapper: $actionLogMapper,
        );

        $service->deleteBooking(7, 'user1');
    }

    public function testSwitchingAllocationClearsPreviousIdentifier(): void {
        foreach ([true, false] as $toUnit) {
            $booking = $this->createDraftBooking();
            $booking->setPropertyId(9);
            $booking->setUnitId($toUnit ? null : 4);
            $booking->setDistributionKeyId($toUnit ? 2 : null);
            $mapper = $this->createMock(BookingMapper::class);
            $mapper->method('findForUser')->willReturn($booking);
            $mapper->expects($this->once())->method('update')->willReturnArgument(0);
            $service = $this->createService(bookingMapper: $mapper);
            $updated = $service->updateBooking(7, [
                'unitId' => $toUnit ? 4 : null,
                'distributionKeyId' => $toUnit ? null : 2,
            ], 'user1');
            self::assertSame($toUnit ? 4 : null, $updated->getUnitId());
            self::assertSame($toUnit ? null : 2, $updated->getDistributionKeyId());
            // A later partial edit must retain the chosen allocation.
            $mapper = $this->createMock(BookingMapper::class);
            $mapper->method('findForUser')->willReturn($updated);
            $mapper->method('update')->willReturnArgument(0);
            $updated = $this->createService(bookingMapper: $mapper)->updateBooking(7, ['description' => 'Edited'], 'user1');
            self::assertSame($toUnit ? 4 : null, $updated->getUnitId());
            self::assertSame($toUnit ? null : 2, $updated->getDistributionKeyId());
        }
    }

    public function testUpdateRejectsSwitchWithoutClearingPreviousAllocation(): void {
        foreach ([true, false] as $toUnit) {
            $booking = $this->createDraftBooking();
            $booking->setPropertyId(9);
            $booking->setUnitId($toUnit ? null : 4);
            $booking->setDistributionKeyId($toUnit ? 2 : null);
            $mapper = $this->createMock(BookingMapper::class);
            $mapper->method('findForUser')->willReturn($booking);
            $mapper->expects($this->never())->method('update');
            try {
                $this->createService(bookingMapper: $mapper)->updateBooking(7, $toUnit ? ['unitId' => 4] : ['distributionKeyId' => 2], 'user1');
                self::fail('Expected incompatible allocation rejection');
            } catch (\InvalidArgumentException $exception) {
                self::assertSame('Choose either a unit or a distribution key.', $exception->getMessage());
            }
        }
    }

    public function testCreateRejectsBothAllocations(): void {
        $mapper = $this->createMock(BookingMapper::class);
        $mapper->expects($this->never())->method('insert');
        $this->expectExceptionMessage('Choose either a unit or a distribution key.');
        $this->createService(bookingMapper: $mapper)->createBooking([
            'account' => 2100, 'date' => '2024-04-10', 'amount' => '10.00',
            'propertyId' => 9, 'unitId' => 4, 'distributionKeyId' => 2,
        ], 'user1');
    }

    public function testUpdateRejectsUnitOutsideProperty(): void {
        $booking = $this->createDraftBooking();
        $booking->setPropertyId(10);
        $mapper = $this->createMock(BookingMapper::class);
        $mapper->method('findForUser')->willReturn($booking);
        $mapper->expects($this->never())->method('update');
        $this->expectExceptionMessage('Unit does not belong to the property.');
        $this->createService(bookingMapper: $mapper)->updateBooking(7, ['unitId' => 4], 'user1');
    }

    public function testFinalizedSourcesAndGeneratedPostingsCannotBeDeletedOrEdited(): void {
        foreach (['distributed', 'locked', 'snapshot', 'child'] as $kind) {
            foreach (['update', 'delete'] as $action) {
                $booking = $this->createDraftBooking();
                if ($kind === 'snapshot') $booking->setAllocationSnapshot('{}');
                elseif ($kind === 'child') $booking->setSourcePropertyBookingId(99);
                else $booking->setStatus($kind);
                $mapper = $this->createMock(BookingMapper::class);
                $mapper->method('findForUser')->willReturn($booking);
                $mapper->expects(self::never())->method('update');
                $mapper->expects(self::never())->method('delete');
                $service = $this->createService(bookingMapper: $mapper);
                try {
                    if ($action === 'update') $service->updateBooking(7, ['description' => 'Changed'], 'user1');
                    else $service->deleteBooking(7, 'user1');
                    self::fail('Allocation history must remain immutable');
                } catch (\OCA\Domus\Exception\ConflictException) { self::assertTrue(true); }
            }
        }
    }

    private function createService(
        ?BookingMapper $bookingMapper = null,
        ?DocumentLinkMapper $documentLinkMapper = null,
        ?ActionLogMapper $actionLogMapper = null,
        ?BookingYearService $bookingYearService = null,
    ): BookingService {
        $property = new Property();
        $property->setId(9);
        $propertyMapper = $this->createMock(PropertyMapper::class);
        $propertyMapper->method('findForUser')->willReturn($property);

        $unit = new Unit();
        $unit->setId(4);
        $unit->setPropertyId(9);
        $unitMapper = $this->createMock(UnitMapper::class);
        $unitMapper->method('findForUser')->willReturn($unit);

        $accountService = $this->createMock(AccountService::class);
        $accountService->method('assertAccountNumber');
        $accountService->method('assertAccountActive');

        $l10n = $this->createMock(IL10N::class);
        $l10n->method('t')->willReturnCallback(fn(string $message) => $message);

        $key = new \OCA\Domus\Db\DistributionKey();
        $key->setId(2);
        $key->setPropertyId(9);
        $key->setValidFrom('2024-01-01');
        $keyMapper = $this->createMock(DistributionKeyMapper::class);
        $keyMapper->method('findForUser')->willReturn($key);

        $bookingMapper ??= $this->createMock(BookingMapper::class);
        $bookingMapper->method('withFinancialLocks')->willReturnCallback(static fn($properties, $units, $user, $operation) => $operation());
        return new BookingService(
            $bookingMapper ?? $this->createMock(BookingMapper::class),
            $documentLinkMapper ?? $this->createMock(DocumentLinkMapper::class),
            $propertyMapper,
            $unitMapper,
            $keyMapper,
            $actionLogMapper ?? $this->createMock(ActionLogMapper::class),
            $bookingYearService ?? $this->createConfiguredMock(BookingYearService::class, [
                'isYearClosedForBookingScope' => false,
            ]),
            $accountService,
            $l10n,
        );
    }

    private function createDraftBooking(): Booking {
        $booking = new Booking();
        $booking->setId(7);
        $booking->setUserId('user1');
        $booking->setAccount(2100);
        $booking->setDate('2024-04-10');
        $booking->setDeliveryDate('2024-04-10');
        $booking->setAmount(120.50);
        $booking->setStatus('draft');
        $booking->setPeriodFrom('2024-04-01');
        $booking->setPeriodTo('2024-04-30');

        return $booking;
    }
}
