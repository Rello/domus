<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Service;

use OCA\Domus\Accounting\Money;
use OCA\Domus\Exception\ConflictException;
use OCA\Domus\Exception\ResourceNotFoundException;
use OCA\Domus\Db\Booking;
use OCA\Domus\Db\BookingMapper;
use OCA\Domus\Db\DistributionKey;
use OCA\Domus\Db\DistributionKeyMapper;
use OCA\Domus\Db\DistributionKeyUnitMapper;
use OCA\Domus\Db\PropertyMapper;
use OCA\Domus\Db\UnitMapper;
use OCP\DB\Exception as DbException;
use OCP\IDBConnection;
use OCP\IL10N;

class DistributionService {
    public function __construct(
        private BookingMapper $bookingMapper,
        private DistributionKeyMapper $distributionKeyMapper,
        private DistributionKeyUnitMapper $distributionKeyUnitMapper,
        private PropertyMapper $propertyMapper,
        private UnitMapper $unitMapper,
        private AccountService $accountService,
        private IDBConnection $connection,
        private IL10N $l10n,
    ) {
    }

    /** Read-only deterministic calculation; lifecycle writes belong to AllocationService. */
    public function preview(int $bookingId, string $userId): array {
        return $this->buildPreview($this->buildDistributionContext($bookingId, $userId));
    }

    /**
     * @throws DbException
     */
    public function distribute(int $bookingId, string $userId): array {
        $context = $this->buildDistributionContext($bookingId, $userId);
        $booking = $context['booking'];

        if ($booking->getStatus() !== 'draft') {
            throw new ConflictException($this->l10n->t('Only draft bookings can be distributed.'));
        }

        $preview = $this->buildPreview($context);
        $this->postValidatedSnapshot($booking, $preview, $userId);
        $preview['status'] = $booking->getStatus();
        return $preview;
    }

    /** Internal materializer: caller holds financial locks and validated this exact snapshot. */
    public function postValidatedSnapshot(Booking $booking, array $preview, string $userId): void {
        $now = time();

        $this->connection->beginTransaction();
        try {
            foreach ($preview['shares'] as $share) {
                $unitBooking = new Booking();
                $unitBooking->setUserId($userId);
                $unitBooking->setAccount($booking->getAccount());
                $unitBooking->setDate($booking->getDate());
                $unitBooking->setDeliveryDate($booking->getDeliveryDate() ?? $booking->getDate());
                $unitBooking->setAmount(Money::fromCents(Money::toCents((string)$share['amount'])));
                $unitBooking->setYear((int)$booking->getYear());
                $unitBooking->setPropertyId($booking->getPropertyId());
                $unitBooking->setUnitId($share['unitId']);
                $unitBooking->setDescription($booking->getDescription());
                $unitBooking->setDistributionKeyId($booking->getDistributionKeyId());
                $unitBooking->setStatus('locked');
                $unitBooking->setPeriodFrom($preview['period']['from']);
                $unitBooking->setPeriodTo($preview['period']['to']);
                $unitBooking->setSourcePropertyBookingId($booking->getId());
                $unitBooking->setCreatedAt($now);
                $unitBooking->setUpdatedAt($now);
                $this->bookingMapper->insert($unitBooking);
            }

            $booking->setStatus('distributed');
            $booking->setUpdatedAt($now);
            $this->bookingMapper->update($booking);

            $this->connection->commit();
        } catch (\Throwable $e) {
            $this->connection->rollBack();
            throw $e;
        }

    }

    /**
     * @throws DbException
     */
    public function buildReport(int $propertyId, int $unitId, int $year, string $userId): array {
        $property = $this->propertyMapper->findForUser($propertyId, $userId);
        if (!$property) {
            throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
        }

        $unit = $this->unitMapper->findForUser($unitId, $userId);
        if (!$unit) {
            throw new ResourceNotFoundException($this->l10n->t('Unit not found.'));
        }
        if ((int)$unit->getPropertyId() !== (int)$propertyId) {
            throw new \InvalidArgumentException($this->l10n->t('Unit does not belong to the selected property.'));
        }

        $bookings = $this->bookingMapper->findByUser($userId, ['year' => $year, 'propertyId' => $propertyId]);
        $units = $this->unitMapper->findByUser($userId, $propertyId);
        if (empty($units)) {
            throw new \InvalidArgumentException($this->l10n->t('No units found for this property.'));
        }

        $distributionKeys = $this->distributionKeyMapper->findByProperty($propertyId, $userId);
        $distributionMap = [];
        foreach ($distributionKeys as $distributionKey) {
            $distributionMap[$distributionKey->getId()] = $distributionKey;
        }

        $persistedBySource = [];
        foreach ($bookings as $candidate) {
            if ($candidate->getSourcePropertyBookingId() !== null && (int)$candidate->getUnitId() === $unitId) {
                $sourceId = (int)$candidate->getSourcePropertyBookingId();
                $persistedBySource[$sourceId] = ($persistedBySource[$sourceId] ?? 0.0) + (float)$candidate->getAmount();
            }
        }
        $topAccountMap = $this->accountService->getTopAccountNumberMap();
        $rows = [];
        foreach ($bookings as $booking) {
            $distributionKeyId = $booking->getDistributionKeyId();
            if ($booking->getUnitId() !== null) {
                if ((int)$booking->getUnitId() !== $unitId || $distributionKeyId !== null) {
                    continue;
                }
                $account = $this->accountService->resolveTopAccountNumber((string)$booking->getAccount(), $topAccountMap);
                if (!isset($rows[$account])) {
                    $rows[$account] = [
                        'bookingId' => $booking->getId(),
                        'account' => $account,
                        'accountLabel' => $this->accountService->label($account, $this->l10n),
                        'date' => $booking->getDate(),
                        'distributionKeyId' => null,
                        'distributionKeyName' => $this->l10n->t('Unit allocation'),
                        'distributionKeyType' => 'unit-allocation',
                        'shareValue' => 1,
                        'shareBase' => 1,
                        'weight' => 1,
                        'total' => 0.0,
                        'amount' => 0.0,
                    ];
                }

                $rows[$account]['total'] += (float)$booking->getAmount();
                $rows[$account]['amount'] += (float)$booking->getAmount();
                continue;
            }

            if ($distributionKeyId === null) {
                continue;
            }
            $distributionKey = $distributionMap[$distributionKeyId] ?? null;
            $snapshot = $booking->getAllocationSnapshot() === null ? null : json_decode($booking->getAllocationSnapshot(), true, 512, JSON_THROW_ON_ERROR);
            if ($booking->getStatus() !== 'draft') {
                // Locked postings are authoritative even if the key, values or units changed.
                $shareAmount = $persistedBySource[$booking->getId()] ?? 0.0;
                $shareValue = $shareAmount;
                $shareBase = (float)$booking->getAmount();
                $weight = $shareBase != 0.0 ? $shareAmount / $shareBase : 0.0;
            } else {
                if (!$distributionKey) {
                    throw new \InvalidArgumentException($this->l10n->t('Distribution key not found.'));
                }
                $period = $this->getBookingPeriod($booking);
                $this->assertKeyInPeriod($distributionKey, $period);
                $unitValues = $this->collectUnitValues($distributionKey, $period, $userId, $units);
                $allocation = $this->calculateAllocation($booking, $distributionKey, $units, $unitValues);
                $share = $allocation[$unitId] ?? null;
                if ($share === null) {
                    throw new \InvalidArgumentException($this->l10n->t('Selected unit is not part of the distribution.'));
                }
                $shareValue = $share['shareValue'];
                $shareBase = $share['shareBase'];
                $weight = $share['weight'];
                $shareAmount = $share['amount'];
            }

            $account = $this->accountService->resolveTopAccountNumber((string)$booking->getAccount(), $topAccountMap);
            if (!isset($rows[$account])) {
                $rows[$account] = [
                    'bookingId' => $booking->getId(),
                    'account' => $account,
                    'accountLabel' => $snapshot['accountLabel'] ?? $this->accountService->label($account, $this->l10n),
                    'date' => $booking->getDate(),
                    'distributionKeyId' => $distributionKeyId,
                    'distributionKeyName' => $snapshot['distributionKey']['name'] ?? $distributionKey?->getName() ?? $this->l10n->t('Unit allocation'),
                    'distributionKeyType' => $booking->getStatus() === 'draft' ? $distributionKey->getType() : 'unit-allocation',
                    'shareValue' => $shareValue,
                    'shareBase' => $shareBase,
                    'weight' => $weight,
                    'total' => 0.0,
                    'amount' => 0.0,
                ];
            }

            $rows[$account]['total'] += (float)$booking->getAmount();
            $rows[$account]['amount'] += $shareAmount;
        }

        $rows = array_values($rows);
        usort($rows, fn($a, $b) => strcmp((string)($a['date'] ?? ''), (string)($b['date'] ?? '')));

        return $rows;
    }

    /**
     * @throws DbException
     */
    public function reverse(int $bookingId, string $userId): void {
        $booking = $this->bookingMapper->findForUser($bookingId, $userId);
        if (!$booking) {
            throw new ResourceNotFoundException($this->l10n->t('Booking not found.'));
        }
        if ($booking->getStatus() !== 'distributed') {
            throw new ConflictException($this->l10n->t('Only distributed bookings can be reversed.'));
        }

        $unitBookings = $this->bookingMapper->findBySourceProperty($bookingId, $userId);
        if (empty($unitBookings)) {
            throw new ConflictException($this->l10n->t('No unit bookings found for reversal.'));
        }

        $now = time();
        $this->connection->beginTransaction();
        try {
            foreach ($unitBookings as $unitBooking) {
                $reversal = new Booking();
                $reversal->setUserId($userId);
                $reversal->setAccount($unitBooking->getAccount());
                $reversal->setDate($unitBooking->getDate());
                $reversal->setDeliveryDate($unitBooking->getDeliveryDate() ?? $unitBooking->getDate());
                $reversal->setAmount(Money::negate((string)$unitBooking->getAmount()));
                $reversal->setYear((int)$unitBooking->getYear());
                $reversal->setPropertyId($unitBooking->getPropertyId());
                $reversal->setUnitId($unitBooking->getUnitId());
                $reversal->setDescription($unitBooking->getDescription());
                $reversal->setDistributionKeyId($unitBooking->getDistributionKeyId());
                $reversal->setStatus('locked');
                $reversal->setPeriodFrom($unitBooking->getPeriodFrom());
                $reversal->setPeriodTo($unitBooking->getPeriodTo());
                $reversal->setSourcePropertyBookingId($booking->getId());
                $reversal->setCreatedAt($now);
                $reversal->setUpdatedAt($now);
                $this->bookingMapper->insert($reversal);
            }

            $booking->setStatus('locked');
            $booking->setUpdatedAt($now);
            $this->bookingMapper->update($booking);

            $this->connection->commit();
        } catch (\Throwable $e) {
            $this->connection->rollBack();
            throw $e;
        }
    }

    /**
     * @throws DbException
     */
    private function buildDistributionContext(int $bookingId, string $userId): array {
        $booking = $this->bookingMapper->findForUser($bookingId, $userId);
        if (!$booking) {
            throw new ResourceNotFoundException($this->l10n->t('Booking not found.'));
        }
        if ($booking->getPropertyId() === null || $booking->getUnitId() !== null || $booking->getSourcePropertyBookingId() !== null) {
            throw new \InvalidArgumentException($this->l10n->t('Distribution is only available for property bookings.'));
        }

        $property = $this->propertyMapper->findForUser((int)$booking->getPropertyId(), $userId);
        if (!$property) {
            throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
        }

        $distributionKeyId = $booking->getDistributionKeyId();
        if ($distributionKeyId === null) {
            throw new \InvalidArgumentException($this->l10n->t('No distribution key selected.'));
        }
        $distributionKey = $this->distributionKeyMapper->findForUser((int)$distributionKeyId, $userId);
        if (!$distributionKey || (int)$distributionKey->getPropertyId() !== (int)$booking->getPropertyId()) {
            throw new ResourceNotFoundException($this->l10n->t('Distribution key not found for this property.'));
        }

        InputValidation::assertMoney($booking->getAmount(), $this->l10n->t('Invalid booking amount.'), true);
        $period = $this->getBookingPeriod($booking);
        $this->assertKeyInPeriod($distributionKey, $period);

        $units = $this->unitMapper->findByUser($userId, (int)$booking->getPropertyId());
        if (empty($units)) {
            throw new \InvalidArgumentException($this->l10n->t('No units found for this property.'));
        }

        usort($units, static fn($a, $b) => $a->getId() <=> $b->getId());
        $unitValues = $this->collectUnitValues($distributionKey, $period, $userId, $units);
        $shares = $this->calculateAllocation($booking, $distributionKey, $units, $unitValues);

        return [
            'booking' => $booking,
            'distributionKey' => $distributionKey,
            'period' => $period,
            'shares' => $shares,
            'unitInputs' => array_map(static fn($unit) => ['unitId' => $unit->getId(), 'unitLabel' => $unit->getLabel(), 'livingArea' => $unit->getLivingArea(), 'value' => $unitValues[$unit->getId()] ?? null], $units),
            'datedValues' => array_map(static fn($value) => $value->jsonSerialize(), $this->distributionKeyUnitMapper->findValidForKey((int)$distributionKey->getId(), $userId, $period['from'], $period['to'])),
        ];
    }

    private function buildPreview(array $context): array {
        $booking = $context['booking'];
        $distributionKey = $context['distributionKey'];
        $period = $context['period'];
        $amount = (float)$booking->getAmount();
        $shares = $context['shares'];
        usort($context['datedValues'], static fn($a, $b) => ($a['unitId'] <=> $b['unitId']) ?: ($a['id'] <=> $b['id']));

        return [
            'schemaVersion' => 1,
            'calculationVersion' => 1,
            'precision' => ['moneyDecimals' => 2, 'fractionalCentDecimals' => 8],
            'rounding' => 'largest-remainder-cents-smaller-share-then-descending-unit-id-ties',
            'source' => array_diff_key($booking->jsonSerialize(), array_flip(['allocationSnapshot', 'allocationReversal', 'hasDocuments'])),
            'accountLabel' => $this->accountService->label((string)$booking->getAccount(), $this->l10n),
            'bookingId' => $booking->getId(),
            'status' => $booking->getStatus(),
            'distributionKey' => [
                'id' => $distributionKey->getId(),
                'type' => $distributionKey->getType(),
                'name' => $distributionKey->getName(),
                'config' => json_decode($distributionKey->getConfigJson() ?? 'null', true),
                'validFrom' => $distributionKey->getValidFrom(),
                'validTo' => $distributionKey->getValidTo(),
            ],
            'period' => $period,
            'unitInputs' => $context['unitInputs'],
            'datedValues' => $context['datedValues'],
            'total' => $amount,
            'sourceTotal' => $amount,
            'allocatedTotal' => round(array_sum(array_column($shares, 'amount')), 2),
            'unrepresentedTotal' => round($amount - array_sum(array_column($shares, 'amount')), 2),
            'shares' => array_values($shares),
        ];
    }

    private function allocateShares(array $units, array $values, float $base, string $amount): array {
        if (abs((float)$amount) > 9000000000000) {
            throw new \InvalidArgumentException($this->l10n->t('Invalid booking amount.'));
        }
        $representedValue = array_sum($values);
        if ($representedValue / $base > 1.0000000001) {
            throw new \InvalidArgumentException($this->l10n->t('Represented allocation values exceed the property base.'));
        }
        $base = max($base, $representedValue);
        $sourceCents = Money::toCents($amount);
        // Reconcile only the represented portion. Using the raw values and base
        // preserves exact half cents, and the largest remainders avoid negative shares.
        $target = Money::share(abs($sourceCents), $representedValue, $base);
        $cents = [];
        $fractions = [];
        foreach ($units as $unit) {
            $unitId = $unit->getId();
            if (!array_key_exists($unitId, $values)) {
                throw new \InvalidArgumentException($this->l10n->t('Missing distribution weight for unit %s.', [$unit->getLabel()]));
            }
            $raw = round(abs($sourceCents) * $values[$unitId] / $base, 8);
            $cents[$unitId] = (int)floor($raw);
            $fractions[$unitId] = $raw - $cents[$unitId];
        }
        $order = array_keys($fractions);
        // For equal fractions, rounding up the smaller share avoids a larger
        // relative shortfall. Equal shares use descending unit IDs.
        usort($order, static fn($a, $b) => ($fractions[$b] <=> $fractions[$a])
            ?: ($values[$a] <=> $values[$b]) ?: ($b <=> $a));
        $remainder = $target - array_sum($cents);
        foreach ($order as $unitId) {
            if ($remainder <= 0) {
                break;
            }
            $cents[$unitId]++;
            $remainder--;
        }

        $sign = $sourceCents < 0 ? -1 : 1;
        $result = [];
        foreach ($units as $unit) {
            $unitId = $unit->getId();
            $result[$unitId] = [
                'unitId' => $unitId,
                'unitLabel' => $unit->getLabel(),
                'amount' => $sign * $cents[$unitId] / 100.0,
                'weight' => $values[$unitId] / $base,
            ];
        }

        return $result;
    }

    /**
     * @throws DbException
     */
    private function collectUnitValues(DistributionKey $distributionKey, array $period, string $userId, array $units): array {
        $values = [];
        $entries = $this->distributionKeyUnitMapper->findValidForKey((int)$distributionKey->getId(), $userId, $period['from'], $period['to']);
        foreach ($entries as $entry) {
            $unitId = $entry->getUnitId();
            if (isset($values[$unitId]) || $entry->getValidFrom() > $period['from'] || ($entry->getValidTo() !== null && $entry->getValidTo() < $period['to'])) {
                throw new \InvalidArgumentException($this->l10n->t('Allocation values change or overlap during this period. Split the booking period or correct the values.'));
            }
            $values[$unitId] = ['value' => (float)$entry->getValue(), 'validFrom' => $entry->getValidFrom()];
        }

        $type = strtolower($distributionKey->getType());

        if ($type === 'unit') {
            foreach ($units as $unit) {
                $unitId = $unit->getId();
                if (!array_key_exists($unitId, $values)) {
                    $values[$unitId] = ['value' => 1];
                }
            }
        }

        if ($type === 'area') {
            foreach ($units as $unit) {
                $unitId = $unit->getId();
                if (array_key_exists($unitId, $values)) {
                    continue;
                }
                $livingArea = $unit->getLivingArea();
                if ($livingArea === null || $livingArea === '') {
                    throw new \InvalidArgumentException($this->l10n->t('Living area is missing for unit %s.', [$unit->getLabel()]));
                }
                $values[$unitId] = ['value' => (float)$livingArea];
            }
        }

        return array_map(fn($entry) => $entry['value'], $values);
    }

    private function calculateAllocation(Booking $booking, DistributionKey $key, array $units, array $unitValues): array {
        $details = $this->calculateShareDetails($key, $units, $unitValues);
        foreach ($details['shares'] as $value) {
            if (!is_finite((float)$value) || $value < 0) {
                throw new \InvalidArgumentException($this->l10n->t('Invalid distribution value.'));
            }
        }
        $shares = $this->allocateShares($units, $details['shares'], (float)$details['base'], (string)$booking->getAmount());
        foreach ($shares as $unitId => &$share) {
            $share['shareValue'] = $details['shares'][$unitId];
            $share['shareBase'] = $details['base'];
        }
        return $shares;
    }

    private function calculateShareDetails(DistributionKey $distributionKey, array $units, array $unitValues): array {
        $type = strtolower($distributionKey->getType());
        if ($type === 'mixed') {
            return $this->calculateMixedShareDetails($distributionKey, $units, $unitValues);
        }
        if (in_array($type, ['area', 'mea', 'unit'], true)) {
            $shares = [];
            foreach ($units as $unit) {
                $unitId = $unit->getId();
                if (!isset($unitValues[$unitId]) || !is_finite((float)$unitValues[$unitId]) || $unitValues[$unitId] < 0) {
                    throw new \InvalidArgumentException($this->l10n->t('Invalid distribution value.'));
                }
                $shares[$unitId] = (float)$unitValues[$unitId];
            }
            $base = $this->getDistributionBase($distributionKey);
            return ['shares' => $shares, 'base' => $base];
        }
        if (in_array($type, ['persons', 'consumption', 'manual'], true)) {
            $shares = $this->calculateRawValuesByType($type, $units, $unitValues);
            $base = array_sum($shares);
            if (!is_finite($base) || $base <= 0) {
                throw new \InvalidArgumentException($this->l10n->t('Distribution values must be greater than zero.'));
            }
            return ['shares' => $shares, 'base' => $base];
        }

        throw new \InvalidArgumentException($this->l10n->t('Unsupported distribution type.'));
    }

    public static function assertMixedConfiguration(array $parts): void {
        $seen = []; $entered = 0;
        foreach ($parts as $part) {
            $type = is_array($part) ? ($part['type'] ?? '') : '';
            $weight = is_array($part) ? ($part['weight'] ?? null) : null;
            if (!in_array($type, ['area', 'unit', 'mea', 'persons', 'consumption', 'manual'], true)
                || isset($seen[$type]) || !is_numeric($weight) || !is_finite((float)$weight) || (float)$weight <= 0) {
                throw new \InvalidArgumentException('Mixed allocation requires distinct supported methods and positive finite weights.');
            }
            $seen[$type] = true;
            if (!in_array($type, ['area', 'unit'], true)) $entered++;
        }
        if (count($parts) < 2 || $entered > 1 || !is_finite(array_sum(array_column($parts, 'weight')))) throw new \InvalidArgumentException('Mixed allocation supports at most one entered-value method.');
    }

    private function calculateMixedShareDetails(DistributionKey $distributionKey, array $units, array $unitValues): array {
        $config = $distributionKey->getConfigJson();
        $parts = [];
        if ($config !== null) {
            $decoded = json_decode((string)$config, true);
            if (is_array($decoded)) {
                $parts = $decoded;
            }
        }

        if (empty($parts)) {
            throw new \InvalidArgumentException($this->l10n->t('Mixed distribution requires configuration.'));
        }

        try { self::assertMixedConfiguration($parts); }
        catch (\InvalidArgumentException $e) { throw new \InvalidArgumentException($this->l10n->t($e->getMessage())); }
        $aggregated = [];
        foreach ($parts as $part) {
            if (!is_array($part) || !isset($part['type'], $part['weight'])) {
                continue;
            }
            $partWeight = (float)$part['weight'];
            if ($partWeight <= 0) {
                continue;
            }
            if ($part['type'] === 'mixed') {
                throw new \InvalidArgumentException($this->l10n->t('Nested mixed distribution is not supported.'));
            }

            $rawValues = $this->calculateRawValuesByType($part['type'], $units, $unitValues);
            $partBase = array_sum($rawValues);
            if ($partBase <= 0) {
                throw new \InvalidArgumentException($this->l10n->t('Distribution values must be greater than zero.'));
            }
            foreach ($units as $unit) {
                $unitId = $unit->getId();
                $partValue = ($rawValues[$unitId] ?? 0) / $partBase;
                $aggregated[$unitId] = ($aggregated[$unitId] ?? 0) + ($partValue * $partWeight);
            }
        }

        if (empty($aggregated)) {
            throw new \InvalidArgumentException($this->l10n->t('Mixed distribution configuration is invalid.'));
        }

        $base = array_sum($aggregated);
        if (!is_finite($base) || $base <= 0) {
            throw new \InvalidArgumentException($this->l10n->t('Distribution values must be greater than zero.'));
        }

        return ['shares' => $aggregated, 'base' => $base];
    }

    private function calculateRawValuesByType(string $type, array $units, array $unitValues): array {
        $type = strtolower($type);
        if ($type === 'unit') {
            $values = [];
            foreach ($units as $unit) {
                $values[$unit->getId()] = 1;
            }
            return $values;
        }

        if ($type === 'area') {
            $values = [];
            foreach ($units as $unit) {
                $unitId = $unit->getId();
                $livingArea = $unit->getLivingArea();
                if ($livingArea === null || $livingArea === '') {
                    throw new \InvalidArgumentException($this->l10n->t('Living area is missing for unit %s.', [$unit->getLabel()]));
                }
                $values[$unitId] = (float)$livingArea;
            }
            return $values;
        }

        if (in_array($type, ['mea', 'persons', 'consumption', 'manual'], true)) {
            $values = [];
            foreach ($units as $unit) {
                $unitId = $unit->getId();
                if (!array_key_exists($unitId, $unitValues)) {
                    throw new \InvalidArgumentException($this->l10n->t('Missing distribution value for unit %s.', [$unit->getLabel()]));
                }
                $values[$unitId] = (float)$unitValues[$unitId];
            }
            return $values;
        }

        throw new \InvalidArgumentException($this->l10n->t('Unsupported distribution type.'));
    }

    private function getDistributionBase(DistributionKey $distributionKey): float {
        $config = $distributionKey->getConfigJson();
        if ($config === null || trim((string)$config) === '') {
            throw new \InvalidArgumentException($this->l10n->t('Distribution base is missing.'));
        }
        $decoded = json_decode((string)$config, true);
        $base = is_array($decoded) && isset($decoded['base']) ? (float)$decoded['base'] : 0.0;
        if (!is_finite($base) || $base <= 0) {
            throw new \InvalidArgumentException($this->l10n->t('Distribution base must be greater than zero.'));
        }

        return $base;
    }

    private function assertKeyInPeriod(DistributionKey $distributionKey, array $period): void {
        if ($distributionKey->getValidFrom() > $period['from']) {
            throw new \InvalidArgumentException($this->l10n->t('Distribution key is not valid for the booking period.'));
        }
        if ($distributionKey->getValidTo() !== null && $distributionKey->getValidTo() < $period['to']) {
            throw new \InvalidArgumentException($this->l10n->t('Distribution key is not valid for the booking period.'));
        }
    }

    private function getBookingPeriod(Booking $booking): array {
        $from = $booking->getPeriodFrom() ?? $booking->getDate();
        $to = $booking->getPeriodTo() ?? $from;

        InputValidation::assertPeriod($from, $to, $this->l10n->t('Booking period is invalid.'));

        return ['from' => $from, 'to' => $to];
    }
}
