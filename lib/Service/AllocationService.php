<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Service;

use OCA\Domus\Db\Booking;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Exception\ConflictException;
use OCA\Domus\Exception\ResourceNotFoundException;
use OCP\IL10N;
use OCP\IRequest;

/** Atomic, one-shot allocation and compensating reversal of a property booking. */
class AllocationService {
    public function __construct(
        private BookingMapper $bookingMapper,
        private DistributionService $distributionService,
        private BookingYearService $bookingYearService,
        private ManagementAccessContext $access,
        private PermissionService $permissionService,
        private IRequest $request,
        private IL10N $l10n,
    ) {}

    public function preview(int $id, string $userId): array {
        $this->assertAccess();
        $booking = $this->booking($id, $userId);
        if ($booking->getAllocationSnapshot() !== null) return $this->stored($booking);
        if ($booking->getStatus() !== 'draft') throw new ConflictException($this->l10n->t('Only draft bookings can be distributed.'));
        $snapshot = $this->distributionService->preview($id, $userId);
        $this->assertYearsOpen($booking, $snapshot['shares']);
        return ['bookingId' => $id, 'status' => 'draft', 'previewToken' => $this->token($snapshot), 'snapshot' => $snapshot, 'reversal' => null];
    }

    public function finalize(int $id, string $previewToken, string $requestId, string $userId): array {
        $this->assertAccess('finalizeDistributions');
        $this->assertRequestId($requestId);
        $before = $this->booking($id, $userId);
        return $this->bookingMapper->withFinancialLocks([$before->getPropertyId()], [], $userId, function () use ($id, $previewToken, $requestId, $userId, $before) {
            $booking = $this->booking($id, $userId);
            $this->assertSameScope($before, $booking);
            if ($booking->getAllocationSnapshot() !== null) {
                $stored = $this->stored($booking);
                if ($stored['snapshot']['requestId'] === $requestId && $stored['snapshot']['previewToken'] === $previewToken) return $stored;
                throw new ConflictException($this->l10n->t('This booking has already been finalized.'));
            }
            $preview = $this->preview($id, $userId);
            if (!hash_equals($preview['previewToken'], $previewToken)) throw new ConflictException($this->l10n->t('Allocation inputs changed. Review a new preview.'));
            if ($this->bookingMapper->findBySourceProperty($id, $userId) !== []) throw new ConflictException($this->l10n->t('Allocation history already exists for this booking.'));
            $snapshot = $preview['snapshot'];
            $this->distributionService->postValidatedSnapshot($booking, $snapshot, $userId);
            $snapshot['requestId'] = $requestId;
            $snapshot['previewToken'] = $previewToken;
            $snapshot['finalizedAt'] = time();
            $snapshot['finalizedBy'] = $this->access->actorUserId();
            $snapshot['teamId'] = $this->access->activeTeamId();
            $postings = $this->bookingMapper->findBySourceProperty($id, $userId);
            $snapshot['postingIds'] = array_map(static fn($row) => $row->getId(), $postings);
            $snapshot['postings'] = array_map(static fn($row) => ['id' => $row->getId(), 'unitId' => $row->getUnitId(), 'amount' => $row->getAmount(), 'account' => $row->getAccount(), 'year' => $row->getYear()], $postings);
            $booking->setAllocationSnapshot(json_encode($snapshot, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION));
            $booking->setStatus('distributed');
            $booking->setUpdatedAt(time());
            $this->bookingMapper->update($booking);
            return $this->stored($booking);
        });
    }

    public function reverse(int $id, string $requestId, string $reason, string $userId): array {
        $this->assertAccess('reverseDistributions');
        $this->assertRequestId($requestId);
        $reason = trim($reason);
        if ($reason === '' || mb_strlen($reason) > 2000) throw new \InvalidArgumentException($this->l10n->t('A reversal reason of up to 2000 characters is required.'));
        $before = $this->booking($id, $userId);
        return $this->bookingMapper->withFinancialLocks([$before->getPropertyId()], [], $userId, function () use ($id, $requestId, $reason, $userId, $before) {
            $booking = $this->booking($id, $userId);
            $this->assertSameScope($before, $booking);
            if ($booking->getAllocationSnapshot() === null) throw new ConflictException($this->l10n->t('This booking has no finalized allocation snapshot.'));
            $stored = $this->stored($booking);
            if ($stored['reversal'] !== null) {
                if ($stored['reversal']['requestId'] === $requestId && $stored['reversal']['reason'] === $reason) return $stored;
                throw new ConflictException($this->l10n->t('This allocation has already been reversed.'));
            }
            $this->assertYearsOpen($booking, $stored['snapshot']['shares']);
            $original = $this->bookingMapper->findBySourceProperty($id, $userId);
            $originalIds = array_map(static fn($row) => $row->getId(), $original);
            $expected = $stored['snapshot']['postingIds']; sort($originalIds); sort($expected);
            if ($originalIds !== $expected) throw new ConflictException($this->l10n->t('Allocation postings changed. Reversal is blocked.'));
            $byId = [];
            foreach ($original as $row) $byId[$row->getId()] = $row;
            foreach ($stored['snapshot']['postings'] as $expectedRow) {
                $row = $byId[$expectedRow['id']];
                if ($row->getUnitId() !== $expectedRow['unitId'] || (float)$row->getAmount() !== (float)$expectedRow['amount'] || $row->getAccount() !== $expectedRow['account'] || $row->getYear() !== $expectedRow['year']) {
                    throw new ConflictException($this->l10n->t('Allocation postings changed. Reversal is blocked.'));
                }
            }
            $this->distributionService->reverse($id, $userId);
            $reversal = ['schemaVersion' => 1, 'requestId' => $requestId, 'reason' => $reason,
                'reversedAt' => time(), 'reversedBy' => $this->access->actorUserId(), 'sourceBookingId' => $id,
                'originalPostingIds' => $originalIds,
                'postingIds' => array_values(array_diff(array_map(static fn($row) => $row->getId(), $this->bookingMapper->findBySourceProperty($id, $userId)), $originalIds))];
            $booking->setAllocationReversal(json_encode($reversal, JSON_THROW_ON_ERROR));
            $booking->setStatus('locked');
            $booking->setUpdatedAt(time());
            $this->bookingMapper->update($booking);
            return $this->stored($booking);
        });
    }

    private function assertAccess(?string $capability = null): void {
        if (!$this->permissionService->isBuildingManagement($this->permissionService->getRoleFromRequest($this->request))) {
            throw new \DomainException($this->l10n->t('Allocation is only available in Building Mgmt.'));
        }
        if ($capability !== null) $this->access->assertCapability($capability);
    }

    private function booking(int $id, string $userId): Booking {
        $booking = $this->bookingMapper->findForUser($id, $userId);
        if (!$booking) throw new ResourceNotFoundException($this->l10n->t('Booking not found.'));
        if ($booking->getPropertyId() === null || $booking->getUnitId() !== null || $booking->getSourcePropertyBookingId() !== null) {
            throw new \InvalidArgumentException($this->l10n->t('Distribution is only available for property bookings.'));
        }
        return $booking;
    }

    private function assertSameScope(Booking $before, Booking $current): void {
        if ($before->getPropertyId() !== $current->getPropertyId()) throw new ConflictException($this->l10n->t('Booking scope changed. Reload and try again.'));
    }

    private function assertYearsOpen(Booking $booking, array $shares): void {
        foreach (array_merge([null], array_column($shares, 'unitId')) as $unitId) {
            if ($this->bookingYearService->isYearClosedForBookingScope((int)$booking->getYear(), $booking->getPropertyId(), $unitId)) {
                throw new ConflictException($this->l10n->t('Reopen the property and affected unit years before changing allocations.'));
            }
        }
    }

    private function assertRequestId(string $requestId): void {
        if (!preg_match('/^[A-Za-z0-9_-]{16,100}$/D', $requestId)) throw new \InvalidArgumentException($this->l10n->t('A request ID of 16 to 100 letters, digits, hyphens or underscores is required.'));
    }

    private function token(array $snapshot): string {
        return hash('sha256', json_encode($snapshot, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION));
    }

    private function stored(Booking $booking): array {
        $snapshot = json_decode($booking->getAllocationSnapshot(), true, 512, JSON_THROW_ON_ERROR);
        $reversal = $booking->getAllocationReversal() === null ? null : json_decode($booking->getAllocationReversal(), true, 512, JSON_THROW_ON_ERROR);
        return ['bookingId' => $booking->getId(), 'status' => $reversal === null ? 'distributed' : 'reversed',
            'previewToken' => $snapshot['previewToken'], 'snapshot' => $snapshot, 'reversal' => $reversal];
    }
}
