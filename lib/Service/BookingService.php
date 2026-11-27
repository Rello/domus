<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Service;

use OCA\Domus\Exception\ConflictException;
use OCA\Domus\Exception\ResourceNotFoundException;
use OCA\Domus\Db\ActionLogMapper;
use OCA\Domus\Db\Booking;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Db\DocumentLinkMapper;
use OCA\Domus\Db\DistributionKeyMapper;
use OCA\Domus\Db\PropertyMapper;
use OCA\Domus\Db\UnitMapper;
use OCP\IL10N;

class BookingService {
    public function __construct(
        private BookingMapper $bookingMapper,
        private DocumentLinkMapper $documentLinkMapper,
        private PropertyMapper $propertyMapper,
        private UnitMapper $unitMapper,
        private DistributionKeyMapper $distributionKeyMapper,
        private ActionLogMapper $actionLogMapper,
        private BookingYearService $bookingYearService,
        private AccountService $accountService,
        private IL10N $l10n,
    ) {
    }

    public function listBookings(string $userId, array $filter = []): array {
        $bookings = $this->bookingMapper->findByUser($userId, $filter);
        $bookingIds = array_values(array_filter(array_map(fn(Booking $booking) => $booking->getId(), $bookings)));
        if ($bookingIds === []) {
            return $bookings;
        }

        $documentedIds = $this->documentLinkMapper->findEntityIdsWithDocuments($userId, 'booking', $bookingIds);
        $documentedLookup = array_fill_keys($documentedIds, true);
        foreach ($bookings as $booking) {
            $booking->setHasDocuments(isset($documentedLookup[$booking->getId()]));
        }

        return $bookings;
    }

    public function getBookingForUser(int $id, string $userId): Booking {
        $booking = $this->bookingMapper->findForUser($id, $userId);
        if (!$booking) {
            throw new ResourceNotFoundException($this->l10n->t('Booking not found.'));
        }
        return $booking;
    }

    public function createBooking(array $data, string $userId): Booking {
        if (!empty($data['unitId']) && empty($data['propertyId'])) $data['propertyId'] = $this->unitMapper->findForUser((int)$data['unitId'], $userId)?->getPropertyId();
        return $this->bookingMapper->withFinancialLocks($this->lockProperties([$data['propertyId'] ?? null], [$data['unitId'] ?? null], $userId), [$data['unitId'] ?? null], $userId,
            fn() => $this->createBookingLocked($data, $userId));
    }

    public function previewPreviousYear(int $unitId, int $year, string $userId): array {
        $propertyId = $this->copyDestinationProperty($unitId, $year, $userId);
        $this->assertYearOpen($year, $propertyId, $unitId);
        return array_values($this->previousYearCandidates($unitId, $propertyId, $year, $userId));
    }

    public function copyPreviousYear(int $unitId, int $year, array $selection, string $userId): int {
        if ($selection === []) {
            throw new \InvalidArgumentException($this->l10n->t('Select at least one booking to copy.'));
        }
        $propertyId = $this->copyDestinationProperty($unitId, $year, $userId);
        return $this->bookingMapper->withFinancialLocks([$propertyId], [$unitId], $userId,
            function () use ($unitId, $propertyId, $year, $selection, $userId): int {
                if ($this->copyDestinationProperty($unitId, $year, $userId) !== $propertyId) {
                    throw new ConflictException($this->l10n->t('The bookings changed. Review the selection again.'));
                }
                $this->assertYearOpen($year, $propertyId, $unitId);
                $candidates = $this->previousYearCandidates($unitId, $propertyId, $year, $userId);
                $count = 0;
                foreach ($selection as $id => $fingerprint) {
                    $candidate = $candidates[$id] ?? null;
                    if ($candidate === null || $candidate['fingerprint'] !== $fingerprint) {
                        throw new ConflictException($this->l10n->t('The bookings changed. Review the selection again.'));
                    }
                    if (!$candidate['alreadyExists']) {
                        $this->createBookingLocked($candidate['booking'], $userId);
                        $count++;
                    }
                }
                return $count;
            });
    }

    private function copyDestinationProperty(int $unitId, int $year, string $userId): ?int {
        if ($year < 2 || $year > 9999) {
            throw new \InvalidArgumentException($this->l10n->t('Invalid year.'));
        }
        $unit = $this->unitMapper->findForUser($unitId, $userId);
        if (!$unit) {
            throw new ResourceNotFoundException($this->l10n->t('Unit not found.'));
        }
        return $unit->getPropertyId();
    }

    private function previousYearCandidates(int $unitId, ?int $propertyId, int $year, string $userId): array {
        $existing = [];
        foreach ($this->bookingMapper->findByUser($userId, ['unitId' => $unitId, 'year' => $year]) as $booking) {
            if ($booking->getSourcePropertyBookingId() === null) {
                $existing[$this->copyFingerprint($this->copyBookingValues($booking, 0))] = true;
            }
        }

        $candidates = [];
        $accountErrors = [];
        foreach ($this->bookingMapper->findByUser($userId, ['unitId' => $unitId, 'year' => $year - 1]) as $source) {
            if ($source->getSourcePropertyBookingId() !== null || (int)substr((string)$source->getDate(), 0, 4) !== $year - 1) {
                continue;
            }
            $booking = $this->copyBookingValues($source, 1);
            $booking['propertyId'] = $propertyId;
            $fingerprint = $this->copyFingerprint($booking);
            $account = $booking['account'];
            if (!array_key_exists($account, $accountErrors)) {
                try {
                    $this->accountService->assertAccountActive((string)$account);
                    $accountErrors[$account] = null;
                } catch (\InvalidArgumentException $error) {
                    $accountErrors[$account] = $error->getMessage();
                }
            }
            $candidates[$source->getId()] = [
                'id' => $source->getId(),
                'booking' => $booking,
                'fingerprint' => $fingerprint,
                'alreadyExists' => isset($existing[$fingerprint]),
                'unavailableReason' => $accountErrors[$account],
            ];
        }
        return $candidates;
    }

    private function copyBookingValues(Booking $booking, int $years): array {
        $date = $booking->getDate();
        return [
            'unitId' => $booking->getUnitId(),
            'propertyId' => $booking->getPropertyId(),
            'account' => $booking->getAccount(),
            'description' => $booking->getDescription(),
            'amount' => $booking->getAmount(),
            'date' => $this->shiftBookingDate($date, $years),
            'deliveryDate' => $this->shiftBookingDate($booking->getDeliveryDate() ?? $date, $years),
            'periodFrom' => $this->shiftBookingDate($booking->getPeriodFrom() ?? $date, $years),
            'periodTo' => $this->shiftBookingDate($booking->getPeriodTo() ?? $date, $years),
        ];
    }

    private function copyFingerprint(array $booking): string {
        return hash('sha256', serialize($booking));
    }

    private function shiftBookingDate(string $date, int $years): string {
        $year = (int)substr($date, 0, 4) + $years;
        $monthDay = substr($date, 5);
        if ($monthDay === '02-29' && !checkdate(2, 29, $year)) {
            $monthDay = '02-28';
        }
        return sprintf('%04d-%s', $year, $monthDay);
    }

    private function createBookingLocked(array $data, string $userId): Booking {
        $data['deliveryDate'] = $data['deliveryDate'] ?? $data['date'] ?? null;
        $this->assertBookingInput($data, $userId);
        $this->assertYearOpenForData($data);
        $now = time();
        $booking = new Booking();
        $booking->setUserId($userId);
        $booking->setAccount((int)$data['account']);
        $booking->setDate($data['date']);
        $booking->setDeliveryDate($data['deliveryDate']);
        $booking->setAmount($data['amount']);
        $booking->setYear((int)substr($data['date'], 0, 4));
        $booking->setPropertyId($data['propertyId'] ?? null);
        $booking->setUnitId($data['unitId'] ?? null);
        $booking->setDistributionKeyId($data['distributionKeyId'] ?? null);
        $booking->setStatus('draft');
        $booking->setPeriodFrom($data['periodFrom'] ?? $data['date']);
        $booking->setPeriodTo($data['periodTo'] ?? $data['date']);
        $booking->setDescription($data['description'] ?? null);
        $booking->setCreatedAt($now);
        $booking->setUpdatedAt($now);
        return $this->bookingMapper->insert($booking);
    }

    public function updateBooking(int $id, array $data, string $userId): Booking {
        $before = $this->getBookingForUser($id, $userId);
        return $this->bookingMapper->withFinancialLocks($this->lockProperties([$before->getPropertyId(), $data['propertyId'] ?? null], [$before->getUnitId(), $data['unitId'] ?? null], $userId), [$before->getUnitId(), $data['unitId'] ?? null], $userId,
            function () use ($id, $data, $userId, $before) {
                $current = $this->getBookingForUser($id, $userId);
                if ($current->getPropertyId() !== $before->getPropertyId() || $current->getUnitId() !== $before->getUnitId()) {
                    throw new ConflictException($this->l10n->t('Booking scope changed. Reload and try again.'));
                }
                return $this->updateBookingLocked($id, $data, $userId);
            });
    }

    private function updateBookingLocked(int $id, array $data, string $userId): Booking {
        $booking = $this->getBookingForUser($id, $userId);
        if ($booking->getSourcePropertyBookingId() !== null || $booking->getAllocationSnapshot() !== null) {
            throw new ConflictException($this->l10n->t('Allocation history cannot be edited or deleted.'));
        }
        if ($booking->getStatus() !== null && $booking->getStatus() !== 'draft') {
            throw new ConflictException($this->l10n->t('Only draft bookings can be updated.'));
        }
        $this->assertYearOpenForBooking($booking);
        $merged = array_merge($booking->jsonSerialize(), $data);
        if ((empty($merged['deliveryDate']) || !isset($merged['deliveryDate'])) && !empty($merged['date'])) {
            $merged['deliveryDate'] = $merged['date'];
        }
        $this->assertBookingInput($merged, $userId);
        $this->assertYearOpenForData($merged);

        $setters = [
            'account' => 'setAccount',
            'date' => 'setDate',
            'deliveryDate' => 'setDeliveryDate',
            'amount' => 'setAmount',
            'propertyId' => 'setPropertyId',
            'unitId' => 'setUnitId',
            'distributionKeyId' => 'setDistributionKeyId',
            'periodFrom' => 'setPeriodFrom',
            'periodTo' => 'setPeriodTo',
            'description' => 'setDescription',
        ];

        foreach ($setters as $field => $setter) {
            if (array_key_exists($field, $data)) {
                $value = $field === 'account' ? (int)$data[$field] : $data[$field];
                $booking->$setter($value);
            }
        }
        if (isset($data['date'])) {
            $booking->setYear((int)substr($booking->getDate(), 0, 4));
        }
        if (!isset($data['deliveryDate']) && $booking->getDeliveryDate() === null) {
            $booking->setDeliveryDate($booking->getDate());
        }
        $booking->setUpdatedAt(time());
        return $this->bookingMapper->update($booking);
    }

    public function deleteBooking(int $id, string $userId): void {
        $before = $this->getBookingForUser($id, $userId);
        $this->bookingMapper->withFinancialLocks($this->lockProperties([$before->getPropertyId()], [$before->getUnitId()], $userId), [$before->getUnitId()], $userId,
            function () use ($id, $userId, $before) {
                $current = $this->getBookingForUser($id, $userId);
                if ($current->getPropertyId() !== $before->getPropertyId() || $current->getUnitId() !== $before->getUnitId()) {
                    throw new ConflictException($this->l10n->t('Booking scope changed. Reload and try again.'));
                }
                $this->deleteBookingLocked($id, $userId);
            });
    }

    private function deleteBookingLocked(int $id, string $userId): void {
        $booking = $this->getBookingForUser($id, $userId);
        $this->assertYearOpenForBooking($booking);
        if (!in_array($booking->getStatus(), [null, 'draft'], true) || $booking->getSourcePropertyBookingId() !== null
            || $booking->getAllocationSnapshot() !== null || $this->bookingMapper->findBySourceProperty($id, $userId) !== []) {
            throw new ConflictException($this->l10n->t('Allocation history cannot be edited or deleted.'));
        }
        $this->documentLinkMapper->deleteForEntity($userId, 'booking', $booking->getId());
        $this->actionLogMapper->deleteForEntity($userId, 'booking', $booking->getId());
        $this->actionLogMapper->deleteForLinkedEntity($userId, 'booking', $booking->getId());
        $this->bookingMapper->delete($booking);
    }

    private function lockProperties(array $propertyIds, array $unitIds, string $userId): array {
        foreach (array_filter($unitIds) as $unitId) $propertyIds[] = $this->unitMapper->findForUser((int)$unitId, $userId)?->getPropertyId();
        return $propertyIds;
    }

    public function isBookingYearClosed(Booking $booking): bool {
        return $this->bookingYearService->isYearClosedForBookingScope((int)$booking->getYear(), $booking->getPropertyId(), $booking->getUnitId());
    }

    public function assertYearOpenForBooking(Booking $booking): void {
        $this->assertYearOpen(
            (int)$booking->getYear(),
            $booking->getPropertyId(),
            $booking->getUnitId(),
        );
    }

    private function assertYearOpenForData(array $data): void {
        if (!isset($data['date']) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)$data['date'])) {
            return;
        }

        $this->assertYearOpen(
            (int)substr((string)$data['date'], 0, 4),
            isset($data['propertyId']) && $data['propertyId'] !== '' ? (int)$data['propertyId'] : null,
            isset($data['unitId']) && $data['unitId'] !== '' ? (int)$data['unitId'] : null,
        );
    }

    private function assertYearOpen(int $year, ?int $propertyId, ?int $unitId): void {
        if (!$this->bookingYearService->isYearClosedForBookingScope($year, $propertyId, $unitId)) {
            return;
        }

        throw new \InvalidArgumentException($this->l10n->t('Bookings cannot be changed in a closed year.'));
    }

    private function assertBookingInput(array $data, string $userId): void {
        InputValidation::assertDate($data['date'] ?? null, $this->l10n->t('Invoice date is required.'));
        InputValidation::assertDate($data['deliveryDate'] ?? null, $this->l10n->t('Delivery date is required.'));
        InputValidation::assertMoney($data['amount'] ?? null, $this->l10n->t('Amount must be a non-negative monetary value.'));
        if (!isset($data['account'])) {
            throw new \InvalidArgumentException($this->l10n->t('Account is required.'));
        }
        $this->accountService->assertAccountNumber((string)$data['account']);
        $this->accountService->assertAccountActive((string)$data['account']);
        if (!isset($data['propertyId']) && !isset($data['unitId'])) {
            throw new \InvalidArgumentException($this->l10n->t('At least one relation is required.'));
        }
        if (isset($data['propertyId']) && !$this->propertyMapper->findForUser((int)$data['propertyId'], $userId)) {
            throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
        }
        if (isset($data['unitId'], $data['distributionKeyId'])) {
            throw new \InvalidArgumentException($this->l10n->t('Choose either a unit or a distribution key.'));
        }
        if (isset($data['unitId'])) {
            $unit = $this->unitMapper->findForUser((int)$data['unitId'], $userId);
            if (!$unit) {
                throw new ResourceNotFoundException($this->l10n->t('Unit not found.'));
            }
            if (isset($data['propertyId']) && (int)$unit->getPropertyId() !== (int)$data['propertyId']) {
                throw new \InvalidArgumentException($this->l10n->t('Unit does not belong to the property.'));
            }
        }
        $periodFrom = $data['periodFrom'] ?? $data['date'];
        $periodTo = $data['periodTo'] ?? $data['date'];
        InputValidation::assertPeriod($periodFrom, $periodTo, $this->l10n->t('Invalid period definition.'));
        if (isset($data['distributionKeyId'])) {
            if (!isset($data['propertyId'])) {
                throw new \InvalidArgumentException($this->l10n->t('Distribution keys require a property.'));
            }
            $distributionKey = $this->distributionKeyMapper->findForUser((int)$data['distributionKeyId'], $userId);
            if (!$distributionKey) {
                throw new ResourceNotFoundException($this->l10n->t('Distribution key not found.'));
            }
            if ((int)$distributionKey->getPropertyId() !== (int)$data['propertyId']) {
                throw new \InvalidArgumentException($this->l10n->t('Distribution key does not belong to the property.'));
            }
            $isKeyValid = $distributionKey->getValidFrom() <= $periodTo && ($distributionKey->getValidTo() === null || $distributionKey->getValidTo() >= $periodFrom);
            if (!$isKeyValid) {
                throw new \InvalidArgumentException($this->l10n->t('Distribution key is not valid for the selected period.'));
            }
        }
    }

    public function sumByAccountGrouped(string $userId, ?int $year, string $groupBy, ?int $groupId = null): array {
        return $this->bookingMapper->sumByAccountGrouped($userId, $year, $groupBy, $groupId);
    }

    /**
     * @param string[] $accounts
     */
    public function sumByAccountPerYear(string $userId, array $accounts, ?int $propertyId = null, ?int $unitId = null): array {
        return $this->bookingMapper->sumByAccountPerYear($userId, $accounts, $propertyId, $unitId);
    }
}
