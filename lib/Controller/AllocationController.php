<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Controller;

use OCA\Domus\AppInfo\Application;
use OCA\Domus\Service\AllocationService;
use OCA\Domus\Service\ManagementAccessContext;
use OCP\AppFramework\Controller;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\DataResponse;
use OCP\IRequest;

class AllocationController extends Controller {
    public function __construct(IRequest $request, private AllocationService $service, private ManagementAccessContext $access) {
        parent::__construct(Application::APP_ID, $request);
    }
    #[NoAdminRequired]
    public function preview(int $id): DataResponse {
        return new DataResponse($this->service->preview($id, $this->access->managementUserId()));
    }
    #[NoAdminRequired]
    public function finalize(int $id, string $previewToken, string $requestId): DataResponse {
        return new DataResponse($this->service->finalize($id, $previewToken, $requestId, $this->access->managementUserId()));
    }
    #[NoAdminRequired]
    public function reverse(int $id, string $requestId, string $reason): DataResponse {
        return new DataResponse($this->service->reverse($id, $requestId, $reason, $this->access->managementUserId()));
    }
}
