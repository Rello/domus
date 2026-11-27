<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Controller;

use OCA\Domus\AppInfo\Application;
use OCA\Domus\Service\{AllocationReportService, ManagementAccessContext};
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\{DataResponse, DataDownloadResponse};
use OCP\IRequest;

class AllocationReportController extends Controller {
    public function __construct(IRequest $request, private AllocationReportService $service, private ManagementAccessContext $access) {
        parent::__construct(Application::APP_ID, $request);
    }
    #[NoAdminRequired]
    public function show(int $propertyId, int $year, ?int $unitId = null): DataResponse {
        return new DataResponse($this->service->preview($propertyId, $unitId, $year, $this->access->managementUserId()));
    }
    #[NoAdminRequired]
    public function export(int $propertyId, int $year, string $previewToken, ?int $unitId = null, string $format = 'md'): DataDownloadResponse {
        $export = $this->service->export($propertyId, $unitId, $year, $format, $previewToken, $this->access->managementUserId());
        return new DataDownloadResponse($export['content'], $export['fileName'], $export['contentType']);
    }
    #[NoAdminRequired]
    public function documents(int $propertyId, int $year, string $previewToken, ?int $unitId = null, string $format = 'md'): DataResponse {
        return new DataResponse($this->service->documents($propertyId, $unitId, $year, $format, $previewToken, $this->access->managementUserId()));
    }
}
