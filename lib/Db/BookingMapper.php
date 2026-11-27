<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Db;

use OCA\Domus\Service\ManagementAccessContext;
use OCP\DB\Exception;
use OCP\IDBConnection;

class BookingMapper extends TeamScopedMapper {
    public function __construct(IDBConnection $db, ?ManagementAccessContext $access = null) {
        parent::__construct($db, 'domus_bookings', Booking::class, $access);
    }

    /**
     * @throws Exception
     */
    public function findByUser(string $userId, array $filter = []): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId));

        // Map external filter keys (camelCase) to database column names (snake_case)
        $fields = [
            'year' => 'year',
            'propertyId' => 'property_id',
            'unitId' => 'unit_id',
            'account' => 'account',
        ];
        foreach ($fields as $key => $column) {
            if (array_key_exists($key, $filter) && $filter[$key] !== null) {
                $qb->andWhere($qb->expr()->eq(
                    $column,
                    $qb->createNamedParameter($filter[$key], $qb::PARAM_INT)
                ));
            }
        }

        $qb->orderBy('date', 'DESC')
            ->addOrderBy('id', 'DESC');

        return $this->findEntities($qb);
    }

    /**
     * @throws Exception
     */
    public function findForUser(int $id, string $userId): ?Booking {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, $qb::PARAM_INT)))
            ->andWhere($this->ownerExpression($qb, $userId));

        return $this->findEntity($qb);
    }

    /**
     * @throws Exception
     */
    public function findBySourceProperty(int $bookingId, string $userId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('source_property_booking_id', $qb->createNamedParameter($bookingId, $qb::PARAM_INT)))
            ->andWhere($this->ownerExpression($qb, $userId));

        return $this->findEntities($qb);
    }

    /**
     * @throws Exception
     */
    public function sumByAccount(string $userId, int $year, ?int $propertyId = null, ?int $unitId = null): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('account')
            ->selectAlias($this->sumAmount($qb), 'total')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->andWhere($qb->expr()->eq('year', $qb->createNamedParameter($year, $qb::PARAM_INT)));

        if ($propertyId !== null) {
            $qb->andWhere($qb->expr()->eq('property_id', $qb->createNamedParameter($propertyId, $qb::PARAM_INT)));
        }

        if ($unitId !== null) {
            $qb->andWhere($qb->expr()->eq('unit_id', $qb->createNamedParameter($unitId, $qb::PARAM_INT)));
        }

        if ($unitId === null) $qb->andWhere($qb->expr()->isNull('source_property_booking_id'));
        return $qb->executeQuery()->fetchAll();
    }

    /**
     * @throws Exception
     */
    public function sumByAccountGrouped(string $userId, ?int $year, string $groupBy, ?int $groupId = null): array {
        $groupColumn = $groupBy === 'unit' ? 'unit_id' : 'property_id';
        $qb = $this->db->getQueryBuilder();
        $qb->select('year')
            ->addSelect($groupColumn)
            ->addSelect('account')
            ->selectAlias($this->sumAmount($qb), 'total')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->groupBy('year')
            ->addGroupBy($groupColumn)
            ->addGroupBy('account')
            ->orderBy('year', 'DESC');

        if ($year !== null) {
            $qb->andWhere($qb->expr()->eq('year', $qb->createNamedParameter($year, $qb::PARAM_INT)));
        }

        if ($groupId !== null) {
            $qb->andWhere($qb->expr()->eq($groupColumn, $qb->createNamedParameter($groupId, $qb::PARAM_INT)));
        }

        if ($groupBy !== 'unit') $qb->andWhere($qb->expr()->isNull('source_property_booking_id'));
        return $qb->executeQuery()->fetchAll();
    }

    /**
     * @param string[] $accounts
     *
     * @throws Exception
     */
    public function sumByAccountPerYear(string $userId, array $accounts, ?int $propertyId = null, ?int $unitId = null): array {
        $accounts = array_values(array_unique(array_map('intval', $accounts)));
        if ($accounts === []) {
            return [];
        }

        $qb = $this->db->getQueryBuilder();
        $qb->select('year')
            ->addSelect('account', 'unit_id', 'property_id')
            ->selectAlias($qb->createFunction('COUNT(*)'), 'booking_count')
            ->selectAlias($this->sumAmount($qb), 'total')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->andWhere($qb->expr()->in('account', $qb->createNamedParameter($accounts, $qb::PARAM_INT_ARRAY)))
            ->groupBy('year')
            ->addGroupBy('account')
            ->addGroupBy('unit_id')
            ->addGroupBy('property_id')
            ->orderBy('year', 'ASC');

        if ($propertyId !== null) {
            $qb->andWhere($qb->expr()->eq('property_id', $qb->createNamedParameter($propertyId, $qb::PARAM_INT)));
        }
        if ($unitId !== null) {
            $qb->andWhere($qb->expr()->eq('unit_id', $qb->createNamedParameter($unitId, $qb::PARAM_INT)));
        }

        if ($unitId === null) $qb->andWhere($qb->expr()->isNull('source_property_booking_id'));
        return $qb->executeQuery()->fetchAll();
    }

    /**
     * @throws Exception
     */
    public function countByAccount(string $userId, string $accountNumber): int {
        $qb = $this->db->getQueryBuilder();
        $qb->selectAlias($qb->createFunction('COUNT(*)'), 'amount')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->andWhere($qb->expr()->eq('account', $qb->createNamedParameter((int)$accountNumber, $qb::PARAM_INT)));

        return (int)$qb->executeQuery()->fetchOne();
    }

    /**
     * @throws Exception
     */
    public function countByUnit(string $userId, int $unitId): int {
        $qb = $this->db->getQueryBuilder();
        $qb->selectAlias($qb->createFunction('COUNT(*)'), 'amount')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->andWhere($qb->expr()->eq('unit_id', $qb->createNamedParameter($unitId, $qb::PARAM_INT)));

        return (int)$qb->executeQuery()->fetchOne();
    }

    /**
     * @throws Exception
     */
    public function deleteByUnit(string $userId, int $unitId): void {
        $qb = $this->db->getQueryBuilder();
        $qb->delete($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->andWhere($qb->expr()->eq('unit_id', $qb->createNamedParameter($unitId, $qb::PARAM_INT)));

        $qb->executeStatement();
    }

    /**
     * @throws Exception
     */
    public function findAccountUsage(string $userId): array {
        $qb = $this->db->getQueryBuilder();
        $qb->select('account')
            ->selectAlias($qb->createFunction('COUNT(*)'), 'usage_count')
            ->from($this->getTableName())
            ->where($this->ownerExpression($qb, $userId))
            ->groupBy('account');

        return $qb->executeQuery()->fetchAll();
    }

    /**
     * Amounts are stored as strings; PostgreSQL cannot SUM a character column, so cast explicitly.
     * The generous scale avoids rounding stored values before they are summed.
     */
    private function sumAmount($qb): mixed {
        return $qb->createFunction('SUM(CAST(' . $qb->getColumnName('amount') . ' AS DECIMAL(30,10)))');
    }
}
