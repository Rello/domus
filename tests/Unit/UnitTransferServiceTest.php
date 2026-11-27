<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Tests\Unit;

use OCA\Domus\Db\Account;
use OCA\Domus\Db\ActionLog;
use OCA\Domus\Db\Booking;
use OCA\Domus\Db\Partner;
use OCA\Domus\Db\Tenancy;
use OCA\Domus\Db\Unit;
use OCA\Domus\Service\UnitTransferService;
use PHPUnit\Framework\TestCase;

class UnitTransferServiceTest extends TestCase {
    private array $dependencies;
    private array $entries;

    public function testAllocationImportRejectedBeforeFolderOrDatabaseWrites(): void {
        foreach (['allocationSnapshot' => '{}', 'allocationReversal' => '{}', 'sourcePropertyBookingId' => 7] as $field => $value) {
            $service = $this->service();
            $this->dependencies['unitMapper']->expects(self::never())->method('insert');
            $this->dependencies['bookingMapper']->expects(self::never())->method('withFinancialLocks');
            $this->dependencies['connection']->expects(self::never())->method('beginTransaction');
            try {
                $service->importUnitDataset(['unit' => ['label' => 'Imported'], 'bookings' => [[$field => $value]]], 'target', 'landlord');
                self::fail('Unsupported history was accepted');
            } catch (\InvalidArgumentException $error) {
                self::assertSame('Allocation history cannot be imported as independent unit bookings.', $error->getMessage());
            }
        }
    }

    public function testPropertyImportReadsAndWritesOnlyInsideAllocationParentLock(): void {
        $service = $this->service(mapped: true);
        $locked = false;
        $this->dependencies['bookingMapper']->expects(self::once())->method('withFinancialLocks')->with([10], [], 'target', self::isType('callable'))
            ->willReturnCallback(function ($properties, $units, $user, $operation) use (&$locked) {
                $locked = true;
                try { return $operation(); } finally { $locked = false; }
            });
        $property = new \OCA\Domus\Db\Property(); $property->setId(10);
        $this->dependencies['propertyMapper']->method('findForUser')->willReturnCallback(function () use (&$locked, $property) {
            self::assertTrue($locked, 'Target property must be checked after allocation lock acquisition'); return $property;
        });
        $this->dependencies['unitMapper']->expects(self::once())->method('insert')->with(self::callback(function ($unit) use (&$locked) {
            self::assertTrue($locked, 'Import cannot add an allocation unit while another finalization owns the property lock');
            return $unit->getPropertyId() === 10;
        }));
        $result = $service->importUnitDataset(['unit' => ['label' => 'Imported unit']], 'target', 'buildingMgmt', 10);
        self::assertSame(105, $result['unitId']); self::assertFalse($locked);
    }

    public function testUnitMasterDataRoundTrip(): void {
        $service = $this->service();
        $unit = new Unit();
        $unit->setId(5);
        $unit->setLabel('Unit');
        $unit->setConstructionYear(1984);
        $unit->setNotes('Description');
        $unit->setAdditionalNotes("Meter 12345\nBasement");
        $this->dependencies['unitMapper']->method('findForUser')->willReturn($unit);
        $payload = $service->exportUnitDataset(5, 'source');
        self::assertSame(1984, $payload['unit']['constructionYear']);
        self::assertSame("Meter 12345\nBasement", $payload['unit']['additionalNotes']);
        $this->dependencies['unitMapper']->expects(self::once())->method('insert')->with(
            self::callback(fn(Unit $row) => $row->getConstructionYear() === 1984 && $row->getNotes() === 'Description' && $row->getAdditionalNotes() === "Meter 12345\nBasement")
        )->willReturn($unit);
        $service->importUnitDataset($payload, 'target', 'landlord');
    }

    /** @dataProvider archiveVersions */
    public function testEarlyCompletionAtFirstStepRoundTripsAndReopens(bool $legacy): void {
        $transfer = $this->service();
        $d = $this->dependencies;
        $unit = new Unit(); $unit->setId(5); $unit->setLabel('Unit');
        $d['unitMapper']->method('findForUser')->willReturn($unit);
        $run = new \OCA\Domus\Db\WorkflowRun();
        $run->setId(10); $run->setTemplateId(21); $run->setEntityType('unit'); $run->setEntityId(5); $run->setStatus('open');
        $steps = [];
        foreach (['open', 'new'] as $index => $status) {
            $step = new \OCA\Domus\Db\TaskStep();
            $step->setId($index + 1); $step->setWorkflowRunId(10); $step->setEntityType('unit'); $step->setEntityId(5);
            $step->setSortOrder($index + 1); $step->setStatus($status); $step->setAllowEarlyCompletion(1); $step->setDefaultDueDaysOffset(0);
            $steps[] = $step;
        }
        $d['workflowRunMapper']->method('findById')->willReturnCallback(function () use (&$run) { return $run; });
        $d['workflowRunMapper']->method('findByEntity')->willReturnCallback(function () use (&$run) { return [$run]; });
        $d['taskStepMapper']->method('findById')->willReturnCallback(function () use (&$steps) { return $steps[0]; });
        $d['taskStepMapper']->method('findByRun')->willReturnCallback(function () use (&$steps) { return $steps; });
        $workflow = new \OCA\Domus\Service\WorkflowRunService($d['workflowRunMapper'], $d['taskStepMapper'], $d['taskTemplateMapper'], $d['taskTemplateStepMapper'], $d['propertyMapper'], $d['unitMapper'], $this->createMock(\OCA\Domus\Service\EntityImageService::class), $d['connection'], $d['l10n']);
        $workflow->closeEarly(1, 'source');
        self::assertSame('early', $run->getCompletionType());
        self::assertSame(['skipped', 'skipped'], array_map(fn($step) => $step->getStatus(), $steps));
        $template = new \OCA\Domus\Db\TaskTemplate(); $template->setId(21); $template->setKey('custom');
        $d['taskTemplateMapper']->method('findForRun')->willReturn($template);
        $d['taskTemplateMapper']->method('insert')->willReturnCallback(function ($row) { $row->setId(121); return $row; });
        $payload = $transfer->exportUnitDataset(5, 'source');
        if ($legacy) unset($payload['workflowRuns'][0]['completionType']);
        $d['workflowRunMapper']->method('insert')->willReturnCallback(function ($row) use (&$run) { $row->setId(119); $run = $row; return $row; });
        $steps = [];
        $d['taskStepMapper']->method('insert')->willReturnCallback(function ($row) use (&$steps) { $row->setId(count($steps) + 101); $steps[] = $row; return $row; });
        $transfer->importUnitDataset($payload, 'target', 'landlord');
        self::assertSame('early', $run->getCompletionType());
        $workflow->reopenStep(101, 'target');
        self::assertSame('open', $run->getStatus());
        self::assertNull($run->getCompletionType());
        self::assertSame(['open', 'new'], array_map(fn($step) => $step->getStatus(), $steps));
    }

    public static function archiveVersions(): array { return [[false], [true]]; }

    public function testImportRejectsInvalidCompletionTypeAndRollsBack(): void {
        $service = $this->service();
        $template = new \OCA\Domus\Db\TaskTemplate(); $template->setId(21);
        $this->dependencies['taskTemplateMapper']->method('findByKey')->willReturn($template);
        $this->dependencies['connection']->expects(self::once())->method('rollBack');
        $this->dependencies['connection']->expects(self::never())->method('commit');
        $this->expectException(\InvalidArgumentException::class);
        $service->importUnitDataset(['unit' => ['label' => 'Unit'], 'workflowRuns' => [['templateKey' => 'custom', 'completionType' => 'invalid']]], 'target', 'landlord');
    }

    public function testTenantChangeContactTargetsAreRemappedAndMissingTargetsAreDisabled(): void {
        $service = $this->service();
        $template = new \OCA\Domus\Db\TaskTemplate(); $template->setId(21);
        $this->dependencies['taskTemplateMapper']->method('findByKey')->willReturn($template);
        $this->dependencies['workflowRunMapper']->method('insert')->willReturnCallback(function ($run) { $run->setId(31); return $run; });
        $saved = [];
        $this->dependencies['taskStepMapper']->method('insert')->willReturnCallback(function ($step) use (&$saved) { $saved[] = $step; return $step; });
        $service->importUnitDataset(['unit' => ['label' => 'Unit'],
            'partners' => [['id' => 7, 'name' => 'Departing tenant', 'partnerType' => 'tenant']],
            'workflowRuns' => [['templateKey' => 'tenant_change', 'steps' => [
                ['actionType' => 'editContact', 'actionUrl' => '7'],
                ['actionType' => 'editContact', 'actionUrl' => '999'],
            ]]],
        ], 'target', 'landlord');
        self::assertSame('107', $saved[0]->getActionUrl());
        self::assertSame('editContact', $saved[0]->getActionType());
        self::assertNull($saved[1]->getActionUrl());
        self::assertNull($saved[1]->getActionType());
    }

    public function testImportAuditRunsOnlyAfterCommit(): void {
        $service = $this->service();
        $committed = false;
        $this->dependencies['connection']->method('commit')->willReturnCallback(function () use (&$committed) { $committed = true; });
        $this->dependencies['audit']->expects(self::once())->method('record')->with('unit.imported', self::anything(), 'target', null)
            ->willReturnCallback(function () use (&$committed) { self::assertTrue($committed); });
        $service->importUnitDataset(['unit' => ['label' => 'Unit']], 'target', 'landlord');
    }

    public function testFailedImportDoesNotAuditSuccess(): void {
        $service = $this->service();
        $this->dependencies['connection']->method('commit')->willThrowException(new \RuntimeException('Failed commit'));
        $this->dependencies['connection']->expects(self::once())->method('rollBack');
        $this->dependencies['audit']->expects(self::never())->method('record');
        $this->expectException(\RuntimeException::class);
        $service->importUnitDataset(['unit' => ['label' => 'Unit']], 'target', 'landlord');
    }

    public function testSelectedTeamCanExportWithProvenanceAndAuditScope(): void {
        $service = $this->service(mapped: true);
        $unit = new Unit(); $unit->setId(5); $unit->setTeamId('team-a'); $unit->setLabel('Shared unit');
        $this->dependencies['unitMapper']->expects(self::once())->method('findForUser')->with(5, 'source')->willReturn($unit);
        $this->dependencies['audit']->expects(self::once())->method('record')->with('unit.exported', 5, 'source', 'team-a');
        $payload = $service->exportUnitDataset(5, 'source');
        self::assertSame('team-a', $payload['teamId']);
        self::assertSame('Shared unit', $payload['unit']['label']);
    }

    public function testTeamExportRejectsUnitOutsideSelectedScope(): void {
        $service = $this->service(mapped: true);
        $this->dependencies['unitMapper']->expects(self::once())->method('findForUser')->with(5, 'source')->willReturn(null);
        $this->dependencies['bookingMapper']->expects(self::never())->method('findByUser');
        $this->dependencies['audit']->expects(self::never())->method('record');
        $this->expectException(\OCA\Domus\Exception\ResourceNotFoundException::class);
        $service->exportUnitDataset(5, 'source');
    }

    public function testSelectedTeamCanImportPersonalArchive(): void {
        $service = $this->service(mapped: true);
        $this->dependencies['unitFolders']->expects(self::once())->method('initialize')
            ->with(self::isInstanceOf(Unit::class), 'target')
            ->willReturnCallback(function (Unit $unit) {
                $unit->setDocumentPath('Team files/DomusApp/Imported unit');
                $unit->setDocumentFolderId(42);
            });
        $this->dependencies['unitMapper']->expects(self::once())->method('insert')
            ->with(self::callback(fn(Unit $unit) => $unit->getDocumentFolderId() === 42
                && $unit->getDocumentPath() === 'Team files/DomusApp/Imported unit'));
        $this->dependencies['connection']->expects(self::once())->method('commit');
        $this->dependencies['audit']->expects(self::once())->method('record')
            ->with('unit.imported', 105, 'target', 'team-a');
        $result = $service->importUnitDataset(['unit' => ['label' => 'Imported unit']], 'target', 'landlord');
        self::assertSame(105, $result['unitId']);
    }

    /** @dataProvider importPortfolios */
    public function testImportUsesDestinationAndRemapsSourceReferences(?string $sourceTeam, bool $targetTeam): void {
        $service = $this->service(mapped: $targetTeam);
        $source = ['teamId' => $sourceTeam, 'team_id' => $sourceTeam, 'userId' => 'old-owner', 'scopeKey' => 'team:foreign'];
        $payload = $source + [
            'unit' => $source + ['id' => 5, 'label' => 'Imported', 'propertyId' => 999, 'documentFolderId' => 888, 'imageFileId' => 777],
            'partners' => [$source + ['id' => 7, 'name' => 'Tenant', 'partnerType' => 'tenant', 'ncUserId' => 'old-renter']],
            'tenancies' => [$source + ['id' => 9, 'unitId' => 5, 'startDate' => '2026-01-01', 'baseRent' => '750.00']],
            'partnerRelations' => [$source + ['type' => 'tenancy', 'relationId' => 9, 'partnerId' => 7]],
            'bookings' => [$source + ['id' => 11, 'unitId' => 5, 'propertyId' => 999, 'account' => 1000, 'date' => '2026-01-01', 'amount' => '750.00']],
            'taskTemplates' => [$source + ['id' => 13, 'key' => 'imported', 'name' => 'Imported process']],
        ];
        // Mappers receive fresh entities without any imported owner scope. Their
        // destination stamping is separately exercised by TeamScopedMapperTest.
        foreach (['unitMapper', 'partnerMapper', 'tenancyMapper', 'bookingMapper', 'partnerRelMapper', 'taskTemplateMapper'] as $name) {
            $this->dependencies[$name]->expects(self::once())->method('insert')->with(self::callback(function ($entity) use ($name) {
                self::assertNull($entity->getTeamId());
                if ($name === 'taskTemplateMapper') {
                    self::assertNull($entity->getScopeKey());
                } else {
                    self::assertSame('target', $entity->getUserId());
                }
                if ($name === 'unitMapper') {
                    self::assertNull($entity->getPropertyId());
                    self::assertNull($entity->getDocumentFolderId());
                    self::assertNull($entity->getImageFileId());
                } elseif ($name === 'partnerMapper') {
                    self::assertNull($entity->getNcUserId());
                } elseif ($name === 'tenancyMapper' || $name === 'bookingMapper') {
                    self::assertSame(105, $entity->getUnitId());
                } elseif ($name === 'partnerRelMapper') {
                    self::assertSame(109, $entity->getRelationId());
                    self::assertSame(107, $entity->getPartnerId());
                }
                return true;
            }));
        }
        $this->dependencies['audit']->expects(self::once())->method('record')
            ->with('unit.imported', 105, 'target', $targetTeam ? 'team-a' : null);
        $result = $service->importUnitDataset($payload, 'target', 'landlord');
        self::assertSame(105, $result['unitId']);
        self::assertSame([], $result['warnings']);
    }

    public static function importPortfolios(): array {
        return [
            'Personal to Personal' => [null, false],
            'Personal to Team' => [null, true],
            'Team to Personal' => ['team-b', false],
            'Team to another Team' => ['team-b', true],
            'Team to same Team' => ['team-a', true],
        ];
    }

    public function testPartnerImportDoesNotRestoreAccountAccess(): void {
        $service = $this->service();
        $this->dependencies['partnerMapper']->expects($this->once())->method('insert')
            ->with($this->callback(fn ($partner) => $partner->getNcUserId() === null));
        $service->importUnitDataset(['unit' => ['label' => 'Unit'],
            'partners' => [['id' => 1, 'name' => 'Tenant', 'ncUserId' => 'renter']]], 'target', 'landlord');
    }

    public function testRoundTripPreservesActivityAndRemapsAllIncludedObjects(): void {
        $service = $this->service();
        $unit = new Unit();
        $unit->setId(5);
        $unit->setLabel('Unit');
        $this->dependencies['unitMapper']->method('findForUser')->willReturn($unit);
        $partner = new Partner();
        $partner->setId(7);
        $partner->setName('Partner');
        $partner->setPartnerType('tenant');
        $this->dependencies['partnerMapper']->method('findForUserByIds')->willReturn([$partner]);
        $tenancy = new Tenancy();
        $tenancy->setId(9);
        $tenancy->setStartDate('2026-01-01');
        $this->dependencies['tenancyMapper']->method('findByUser')->willReturn([$tenancy]);
        $booking = new Booking();
        $booking->setId(11);
        $booking->setAccount(0);
        $booking->setDate('2026-01-01');
        $booking->setAmount('-12.34');
        $this->dependencies['bookingMapper']->expects($this->once())->method('insert')->with($this->callback(fn($imported) => $imported->getAmount() === '-12.34'));
        $this->dependencies['bookingMapper']->method('findByUser')->willReturn([$booking]);
        $logs = [];
        foreach (['unit' => 5, 'partner' => 7, 'tenancy' => 9, 'booking' => 11] as $type => $id) {
            $entry = $this->entry($type, $id);
            $logs[] = $entry;
        }
        $this->dependencies['actionLogMapper']->expects($this->once())->method('findByEntity')->with('source', 'unit', 5)->willReturn($logs);
        $payload = $service->exportUnitDataset(5, 'source');
        $this->assertCount(4, $payload['actionLogs']);
        $result = $service->importUnitDataset($payload, 'target', 'landlord');
        $this->assertSame(105, $result['unitId']);
        $this->assertSame([], $result['warnings']);
        $expected = ['unit' => 105, 'partner' => 107, 'tenancy' => 109, 'booking' => 111];
        foreach ($this->entries as $entry) {
            $this->assertSame('target', $entry->getUserId());
            $this->assertSame('target', $entry->getCreatedBy());
            $this->assertSame('unit', $entry->getEntityType());
            $this->assertSame(105, $entry->getEntityId());
            $this->assertSame($expected[$entry->getLinkedEntityType()], $entry->getLinkedEntityId());
            $this->assertSame('History', $entry->getData());
            $this->assertSame(123, $entry->getCreatedAt());
            $this->assertSame(124, $entry->getUpdatedAt());
            $this->assertSame('system', $entry->getSource());
        }
    }

    public function testMissingLinksPreserveHistoryAndLabelsAndProduceOneWarning(): void {
        $service = $this->service();
        $logs = [$this->entry('document', 13)->jsonSerialize(), $this->entry('property', 15)->jsonSerialize(), $this->entry('unit', 99)->jsonSerialize()];
        $result = $service->importUnitDataset(['unit' => ['id' => 5, 'label' => 'Unit'], 'actionLogs' => $logs], 'target', 'landlord');
        $this->assertCount(3, $this->entries);
        $this->assertCount(1, $result['warnings']);
        foreach ($this->entries as $entry) {
            $this->assertNull($entry->getLinkedEntityType());
            $this->assertNull($entry->getLinkedEntityId());
            $this->assertSame('Original label', $entry->getLinkedLabel());
            $this->assertSame('History', $entry->getData());
        }
    }

    public function testLegacyPayloadWithoutActivityStillImports(): void {
        $service = $this->service();
        $result = $service->importUnitDataset(['unit' => ['id' => 5, 'label' => 'Unit']], 'target', 'landlord');
        $this->assertSame(105, $result['unitId']);
        $this->assertSame([], $result['warnings']);
        $this->assertSame([], $this->entries);
    }

    public function testActivityInsertFailureRollsBackWholeImport(): void {
        $service = $this->service(false);
        $this->dependencies['connection']->expects($this->once())->method('rollBack');
        $this->dependencies['connection']->expects($this->never())->method('commit');
        $this->dependencies['actionLogMapper']->method('insert')->willThrowException(new \RuntimeException('Insert failed'));
        $this->expectExceptionMessage('Insert failed');
        $service->importUnitDataset(['unit' => ['id' => 5, 'label' => 'Unit'], 'actionLogs' => [$this->entry(null, null)->jsonSerialize()]], 'target', 'landlord');
    }

    public function testProcessImportPreservesCompletionPermissionsAndUsers(): void {
        $service = $this->service();
        $this->dependencies['taskTemplateMapper']->method('insert')->willReturnCallback(function ($template) { $template->setId(121); return $template; });
        $this->dependencies['taskTemplateStepMapper']->expects($this->once())->method('insert')->with($this->callback(fn($step) => $step->getAllowEarlyCompletion() === 1 && $step->getTemplateId() === 121))->willReturnArgument(0);
        $this->dependencies['workflowRunMapper']->method('insert')->willReturnCallback(function ($run) {
            $this->assertSame('target', $run->getClosedBy());
            $this->assertSame(121, $run->getTemplateId());
            $run->setId(119);
            return $run;
        });
        $this->dependencies['taskStepMapper']->expects($this->once())->method('insert')->with($this->callback(fn($step) => $step->getAllowEarlyCompletion() === 1 && $step->getWorkflowRunId() === 119))->willReturnArgument(0);
        $service->importUnitDataset([
            'unit' => ['id' => 5, 'label' => 'Unit'],
            'taskTemplates' => [['id' => 21, 'key' => 'custom', 'steps' => [['title' => 'Step', 'allowEarlyCompletion' => true]]]],
            'workflowRuns' => [['templateId' => 21, 'closedBy' => 'source', 'steps' => [['title' => 'Step', 'allowEarlyCompletion' => true]]]],
        ], 'target', 'landlord');
    }

    public function testImportRejectsMalformedAmountAndRollsBack(): void {
        $service = $this->service();
        $this->dependencies['bookingMapper']->expects($this->never())->method('insert');
        $this->dependencies['connection']->expects($this->once())->method('rollBack');
        $this->expectException(\InvalidArgumentException::class);
        $service->importUnitDataset([
            'unit' => ['label' => 'Unit'],
            'bookings' => [['date' => '2026-01-01', 'account' => 0, 'amount' => 'abc']],
        ], 'target', 'landlord');
    }

    private function entry(?string $type, ?int $id): ActionLog {
        $entry = new ActionLog();
        $entry->setUserId('source');
        $entry->setCreatedBy('source');
        $entry->setEntityType('unit');
        $entry->setEntityId(5);
        $entry->setType('note');
        $entry->setTitle('Event');
        $entry->setData('History');
        $entry->setSource('system');
        $entry->setLinkedEntityType($type);
        $entry->setLinkedEntityId($id);
        $entry->setLinkedLabel('Original label');
        $entry->setCreatedAt(123);
        $entry->setUpdatedAt(124);
        return $entry;
    }

    private function service(bool $captureEntries = true, bool $mapped = false): UnitTransferService {
        $this->dependencies = [];
        $this->entries = [];
        foreach ((new \ReflectionClass(UnitTransferService::class))->getConstructor()->getParameters() as $parameter) {
            $this->dependencies[$parameter->getName()] = $this->createMock($parameter->getType()->getName());
        }
        foreach (['unitMapper' => 105, 'partnerMapper' => 107, 'tenancyMapper' => 109, 'bookingMapper' => 111] as $name => $id) {
            $this->dependencies[$name]->method('insert')->willReturnCallback(function ($entity) use ($id) { $entity->setId($id); return $entity; });
        }
        $this->dependencies['l10n']->method('t')->willReturnCallback(fn($message) => $message);
        $this->dependencies['managementContext']->method('activeTeamId')->willReturn($mapped ? 'team-a' : null);
        $this->dependencies['accountMapper']->method('findByNumber')->willReturn(new Account());
        if ($captureEntries) {
            $this->dependencies['actionLogMapper']->method('insert')->willReturnCallback(function ($entry) { $this->entries[] = $entry; return $entry; });
        }
        return new UnitTransferService(...array_values($this->dependencies));
    }
}
