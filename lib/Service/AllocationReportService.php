<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Service;

use OCA\Domus\Db\{BookingMapper, PropertyMapper, UnitMapper};
use OCA\Domus\Exception\{ConflictException, ResourceNotFoundException};
use OCP\{IL10N, IRequest};

class AllocationReportService {
    public function __construct(
        private BookingMapper $bookings,
        private PropertyMapper $properties,
        private UnitMapper $units,
        private TenancyService $tenancies,
        private DistributionService $distributions,
        private AccountService $accounts,
        private DocumentService $documents,
        private ManagementAccessContext $access,
        private PermissionService $permissions,
        private IRequest $request,
        private IL10N $l10n,
    ) {}

    public function preview(int $propertyId, ?int $unitId, int $year, string $userId): array {
        $this->assertAccess();
        $property = $this->assertScope($propertyId, $unitId, $year, $userId);
        $unitRows = $this->units->findByUser($userId, $propertyId);
        usort($unitRows, static fn($a, $b) => $a->getId() <=> $b->getId());
        $unitInfo = [];
        $warnings = [];
        foreach ($unitRows as $unit) {
            if ($unitId !== null && $unit->getId() !== $unitId) continue;
            $owners = [];
            foreach ($this->tenancies->getTenanciesForUnit($unit->getId(), $userId) as $assignment) {
                if ($assignment->getStartDate() > "$year-12-31" || ($assignment->getEndDate() !== null && $assignment->getEndDate() < "$year-01-01")) continue;
                if ($assignment->getAssignmentType() !== 'ownership') continue;
                $contacts = array_map(static fn($partner) => ['id' => $partner->getId(), 'name' => $partner->getName(),
                    'street' => $partner->getStreet(), 'zip' => $partner->getZip(), 'city' => $partner->getCity(), 'country' => $partner->getCountry()], $assignment->getPartners());
                usort($contacts, static fn($a, $b) => $a['id'] <=> $b['id']);
                $owners[] = ['id' => $assignment->getId(), 'startDate' => $assignment->getStartDate(), 'endDate' => $assignment->getEndDate(), 'contacts' => $contacts];
            }
            usort($owners, static fn($a, $b) => $a['id'] <=> $b['id']);
            $unitInfo[] = ['id' => $unit->getId(), 'label' => $unit->getLabel(), 'ownerAssignments' => $owners];
        }
        $rows = [];
        $records = $this->bookings->findByUser($userId, ['propertyId' => $propertyId, 'year' => $year]);
        usort($records, static fn($a, $b) => $a->getId() <=> $b->getId());
        foreach ($records as $booking) {
            // Generated postings are represented exactly once through their source snapshot.
            if ($booking->getSourcePropertyBookingId() !== null) continue;
            if ($booking->getUnitId() !== null) {
                if ($unitId !== null && $booking->getUnitId() !== $unitId) continue;
                $amount = $this->cents($booking->getAmount());
                $rows[] = ['bookingId' => $booking->getId(), 'status' => 'direct', 'source' => $booking->jsonSerialize(),
                    'accountLabel' => $this->accounts->label((string)$booking->getAccount(), $this->l10n),
                    'distributionKey' => null, 'period' => ['from' => $booking->getPeriodFrom() ?? $booking->getDate(), 'to' => $booking->getPeriodTo() ?? $booking->getDate()],
                    'sourceCents' => $amount, 'allocatedCents' => $amount, 'unrepresentedCents' => 0, 'amountCents' => $amount,
                    'shares' => [['unitId' => $booking->getUnitId(), 'amount' => $amount / 100, 'shareValue' => 1, 'shareBase' => 1]], 'snapshot' => null, 'reversal' => null];
                continue;
            }
            $stored = $booking->getAllocationSnapshot();
            if ($stored !== null) {
                $snapshot = json_decode($stored, true, 512, JSON_THROW_ON_ERROR);
                $reversal = $booking->getAllocationReversal() === null ? null : json_decode($booking->getAllocationReversal(), true, 512, JSON_THROW_ON_ERROR);
                if (($snapshot['schemaVersion'] ?? null) !== 1) throw new ConflictException($this->l10n->t('Unsupported allocation snapshot version.'));
                $status = $reversal === null ? 'finalized' : 'reversed';
            } elseif ($booking->getStatus() === 'draft' && $booking->getDistributionKeyId() !== null) {
                $snapshot = $this->distributions->preview($booking->getId(), $userId);
                $reversal = null;
                $status = 'draft';
                $warnings[] = $this->l10n->t('This report includes provisional allocations.');
            } else {
                $snapshot = ['source' => $booking->jsonSerialize(), 'accountLabel' => $this->accounts->label((string)$booking->getAccount(), $this->l10n),
                    'distributionKey' => null, 'period' => ['from' => $booking->getPeriodFrom() ?? $booking->getDate(), 'to' => $booking->getPeriodTo() ?? $booking->getDate()],
                    'sourceTotal' => $booking->getAmount(), 'allocatedTotal' => 0, 'unrepresentedTotal' => $booking->getAmount(), 'shares' => []];
                foreach ($records as $posting) {
                    if ($posting->getSourcePropertyBookingId() === $booking->getId()) $snapshot['shares'][] = ['unitId' => $posting->getUnitId(), 'amount' => $posting->getAmount(), 'shareValue' => null, 'shareBase' => null];
                }
                $snapshot['allocatedTotal'] = array_sum(array_map(fn($share) => $this->cents($share['amount']), $snapshot['shares'])) / 100;
                $snapshot['unrepresentedTotal'] = ($this->cents($snapshot['sourceTotal']) - $this->cents($snapshot['allocatedTotal'])) / 100;
                $status = 'unverified'; $reversal = null;
                $warnings[] = $this->l10n->t('Some property expenses have no allocation snapshot; their original allocation details are unavailable.');
            }
            $shares = $unitId === null ? $snapshot['shares'] : array_values(array_filter($snapshot['shares'], static fn($share) => (int)$share['unitId'] === $unitId));
            $rows[] = ['bookingId' => $booking->getId(), 'status' => $status, 'source' => $snapshot['source'],
                'accountLabel' => $snapshot['accountLabel'], 'distributionKey' => $snapshot['distributionKey'], 'period' => $snapshot['period'],
                'sourceCents' => $reversal === null ? $this->cents($snapshot['sourceTotal']) : 0,
                'allocatedCents' => $reversal === null ? $this->cents($snapshot['allocatedTotal']) : 0,
                'unrepresentedCents' => $reversal === null ? $this->cents($snapshot['unrepresentedTotal']) : 0,
                'amountCents' => $reversal === null ? array_sum(array_map(fn($share) => $this->cents($share['amount']), $shares)) : 0,
                'shares' => $shares, 'snapshot' => $snapshot, 'reversal' => $reversal];
        }
        $totals = ['sourceCents' => 0, 'allocatedCents' => 0, 'unrepresentedCents' => 0, 'amountCents' => 0];
        $subtotals = [];
        foreach ($rows as $row) {
            foreach ($totals as $key => $_) $totals[$key] += $row[$key];
            $account = (string)$row['source']['account'];
            if (!isset($subtotals[$account])) $subtotals[$account] = ['account' => $account, 'accountLabel' => $row['accountLabel'], 'amountCents' => 0];
            $subtotals[$account]['amountCents'] += $row['amountCents'];
        }
        ksort($subtotals);
        $report = ['schemaVersion' => 1, 'propertyId' => $propertyId, 'unitId' => $unitId, 'year' => $year,
            'property' => ['id' => $propertyId, 'name' => $property->getName(), 'street' => $property->getStreet(), 'zip' => $property->getZip(), 'city' => $property->getCity()],
            'units' => $unitInfo, 'rows' => $rows, 'totals' => $totals, 'accountTotals' => array_values($subtotals),
            'provisional' => $warnings !== [], 'warnings' => array_values(array_unique($warnings))];
        $report['previewToken'] = hash('sha256', json_encode([$this->access->activeTeamId(), $userId, $report], JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION));
        return $report;
    }

    /** Recompute once and verify the reviewed data before rendering or saving. */
    public function export(int $propertyId, ?int $unitId, int $year, string $format, string $previewToken, string $userId): array {
        $report = $this->preview($propertyId, $unitId, $year, $userId);
        if ($previewToken === '' || !hash_equals($report['previewToken'], $previewToken)) throw new ConflictException($this->l10n->t('Report inputs changed. Refresh the report before exporting.'));
        if (!in_array($format, ['md', 'csv'], true)) throw new \InvalidArgumentException($this->l10n->t('Invalid report format.'));
        return (new AllocationReportRenderer($this->l10n))->render($report, $format);
    }

    public function documents(int $propertyId, ?int $unitId, int $year, string $format, string $previewToken, string $userId): array {
        $this->assertAccess('addDocuments');
        $export = $this->export($propertyId, $unitId, $year, $format, $previewToken, $userId);
        $targets = [['entityType' => 'property', 'entityId' => $propertyId]];
        if ($unitId !== null) array_unshift($targets, ['entityType' => 'unit', 'entityId' => $unitId]);
        return $this->documents->createContentForTargets($userId, $targets, $export['fileName'], $export['content'], $year, $this->l10n->t('Allocation report'));
    }

    private function assertAccess(?string $capability = null): void {
        if (!$this->permissions->isBuildingManagement($this->permissions->getRoleFromRequest($this->request))) throw new \DomainException($this->l10n->t('Allocation is only available in Building Mgmt.'));
        if ($capability !== null) $this->access->assertCapability($capability);
    }

    private function assertScope(int $propertyId, ?int $unitId, int $year, string $userId): \OCA\Domus\Db\Property {
        if ($year < 1900 || $year > 9999) throw new \InvalidArgumentException($this->l10n->t('Invalid year.'));
        $property = $this->properties->findForUser($propertyId, $userId);
        if ($property === null) throw new ResourceNotFoundException($this->l10n->t('Property not found.'));
        if ($unitId !== null) {
            $unit = $this->units->findForUser($unitId, $userId);
            if ($unit === null || $unit->getPropertyId() !== $propertyId) throw new ResourceNotFoundException($this->l10n->t('Unit not found.'));
        }
        return $property;
    }

    private function cents(mixed $amount): int {
        $value = (float)$amount;
        if (!is_numeric($amount) || !is_finite($value) || abs($value) > PHP_INT_MAX / 10000) throw new \InvalidArgumentException($this->l10n->t('Invalid monetary amount.'));
        return (int)round($value * 100, 0, PHP_ROUND_HALF_UP);
    }
}
