<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\{Tenancy, TenancyMapper, Partner, PartnerMapper, PartnerRelMapper, Unit, UnitMapper};
use OCA\Domus\Service\{TenancyService, PermissionService, TenantChangeService};
use OCP\{IL10N, IDBConnection};
use PHPUnit\Framework\TestCase;

class OwnerAssignmentTest extends TestCase {
    private function fixture(): array {
        $rental = new Tenancy(); $rental->setId(1); $rental->setUnitId(7); $rental->setStartDate('2026-01-01'); $rental->setBaseRent('500');
        $owner = new Tenancy(); $owner->setId(2); $owner->setUnitId(7); $owner->setStartDate('2026-01-01'); $owner->setAssignmentType('ownership');
        $mapper = $this->createMock(TenancyMapper::class);
        $mapper->method('findByUser')->willReturn([$rental, $owner]);
        $mapper->method('findForUser')->willReturn($owner);
        $mapper->method('insert')->willReturnCallback(function($row) { $row->setId(3); return $row; });
        $mapper->method('update')->willReturnArgument(0);
        $unit = new Unit(); $unit->setId(7); $unit->setPropertyId(10);
        $units = $this->createMock(UnitMapper::class); $units->method('findForUser')->willReturn($unit);
        $partner = new Partner(); $partner->setId(9); $partner->setPartnerType('owner');
        $partners = $this->createMock(PartnerMapper::class); $partners->method('findForUser')->willReturn($partner);
        $partners->method('findForUserByIds')->willReturn([$partner]);
        $relations = $this->createMock(PartnerRelMapper::class); $relations->method('insert')->willReturnArgument(0);
        $l10n = $this->createMock(IL10N::class); $l10n->method('t')->willReturnArgument(0);
        $permission = new PermissionService($l10n, $this->createMock(\OCP\IGroupManager::class), $this->createMock(\OCP\IUserSession::class));
        $hook = $this->createMock(TenantChangeService::class); $hook->expects(self::never())->method('created');
        $service = new TenancyService($mapper, $units, $partners, $relations, $permission, $l10n, $this->createMock(IDBConnection::class), null, $hook);
        return [$service, $mapper, $rental, $owner, $unit, $partner];
    }

    public function testOwnerReplacementDoesNotEndRentalOrStartTenantChange(): void {
        [$service, $mapper, $rental, $owner] = $this->fixture();
        $mapper->expects(self::once())->method('update')->with($owner);
        $new = $service->createTenancy(['unitId' => 7, 'startDate' => '2026-06-01', 'partnerIds' => [9]], 'alice', 'buildingMgmt');
        self::assertSame('ownership', $new->getAssignmentType());
        self::assertSame('2026-05-31', $owner->getEndDate());
        self::assertNull($rental->getEndDate());
        self::assertSame(['1000' => 6000.0, '1001' => 0.0], $service->sumTenanciesForYear([$rental, $new], 2026));
    }

    public function testTypedEnrichmentKeepsOwnershipOutsideRentalOccupancy(): void {
        [$service, , $rental, $owner, $unit] = $this->fixture();
        $service->enrichUnitTenancies($unit, [$rental, $owner]);
        $data = $unit->jsonSerialize();
        self::assertSame([$rental], $data['activeTenancies']);
        self::assertSame([$owner], $data['ownerAssignments']);
    }

    public function testOwnerFinancialFieldsAreRejected(): void {
        [$service] = $this->fixture();
        $this->expectException(\InvalidArgumentException::class);
        $service->createTenancy(['unitId' => 7, 'startDate' => '2026-06-01', 'baseRent' => '10', 'partnerIds' => [9]], 'alice', 'buildingMgmt');
    }

    public function testCrossTeamContactIsRejected(): void {
        [$service, , , , , $partner] = $this->fixture(); $partner->setTeamId('foreign');
        $this->expectException(\InvalidArgumentException::class);
        $service->createTenancy(['unitId' => 7, 'startDate' => '2026-06-01', 'partnerIds' => [9]], 'alice', 'buildingMgmt');
    }

    public function testRenterAccessExcludesOwnerRowsEvenWithTenantContactLinks(): void {
        $db = new \OCA\Domus\Tests\Support\TransferDatabase();
        $db->tables = ['domus_tenancies' => [], 'domus_partner_rel' => [],
            'domus_units' => [['id' => 7, 'team_id' => 'team', 'label' => 'Unit']]];
        foreach ([1 => 'tenancy', 2 => 'ownership'] as $id => $type) {
            $db->tables['domus_tenancies'][] = ['id' => $id, 'team_id' => 'team', 'unit_id' => 7,
                'assignment_type' => $type,
                'start_date' => '2026-01-01', 'end_date' => null];
            $db->tables['domus_partner_rel'][] = ['team_id' => 'team', 'type' => 'tenancy', 'partner_id' => 9, 'relation_id' => $id];
        }
        $mapper = new \OCA\Domus\Db\RenterAccessMapper($db, $this->createMock(IL10N::class));
        self::assertSame([1], array_column($mapper->linkedTenancies('team', 9), 'id'));
    }

    public function testResolvedTypeIsImmutable(): void {
        [$service] = $this->fixture();
        $this->expectException(\InvalidArgumentException::class);
        $service->updateTenancy(2, ['assignmentType' => 'tenancy'], 'alice', 'buildingMgmt');
    }
}
