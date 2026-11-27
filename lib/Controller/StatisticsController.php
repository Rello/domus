<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Controller;

use OCA\Domus\Service\ManagementAccessContext;
use OCA\Domus\AppInfo\Application;
use OCA\Domus\Service\StatisticsService;
use OCA\Domus\Service\PermissionService;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\DataResponse;
use OCP\IRequest;

class StatisticsController extends Controller {
    public function __construct(
        IRequest $request,
        private ManagementAccessContext $managementContext,
        private StatisticsService $statisticsService,
        private PermissionService $permissionService,
    ) {
        parent::__construct(Application::APP_ID, $request);
    }

    #[NoAdminRequired]
    public function unit(int $unitId): DataResponse {
        $stats = $this->statisticsService->unitStatsAllYears($unitId, $this->getUserId());

        return new DataResponse($stats);
    }

    #[NoAdminRequired]
    public function unitPerYear(int $unitId, int $year): DataResponse {
        $stats = $this->statisticsService->unitStatPerYear($unitId, $this->getUserId(), $year);

        return new DataResponse($stats);
    }

    #[NoAdminRequired]
    public function unitsOverview(?int $year = null, ?int $propertyId = null): DataResponse {
        $year = $year ?? (int)date('Y');
        $stats = $this->statisticsService->unitOverview($year, $this->getUserId(), $propertyId, $this->getRole());

        return new DataResponse($stats);
    }

    #[NoAdminRequired]
    public function accountTotals(): DataResponse {
        $accounts = $this->request->getParam('accounts', []);
        if (is_string($accounts)) {
            $accounts = array_filter(array_map('trim', explode(',', $accounts)));
        }
        if (!is_array($accounts)) {
            $accounts = [];
        }
        $propertyIdRaw = $this->request->getParam('propertyId');
        $unitIdRaw = $this->request->getParam('unitId');
        $propertyId = $propertyIdRaw !== null && $propertyIdRaw !== '' ? (int)$propertyIdRaw : null;
        $unitId = $unitIdRaw !== null && $unitIdRaw !== '' ? (int)$unitIdRaw : null;

        return new DataResponse($this->statisticsService->accountTotalsByYear(
            $accounts,
            $this->getUserId(),
            $propertyId,
            $unitId,
        ));
    }

    #[NoAdminRequired]
    public function portfolioPerformance(?int $propertyId = null, ?int $unitId = null): DataResponse {
        return new DataResponse($this->statisticsService->portfolioPerformance(
            $this->getUserId(), $propertyId, $unitId, $this->getRole(),
        ));
    }

    #[NoAdminRequired]
    public function yearClosingStatus(?int $propertyId = null): DataResponse {
        return new DataResponse($this->statisticsService->yearClosingStatus(
            $this->getUserId(), $propertyId, $this->getRole(),
        ));
    }

    private function getUserId(): string {
        return $this->managementContext->managementUserId();
    }

    private function getRole(): string {
        return $this->permissionService->getRoleFromRequest($this->request);
    }
}
