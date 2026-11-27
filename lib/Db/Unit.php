<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Db;

use JsonSerializable;
use OCP\AppFramework\Db\Entity;

class Unit extends Entity implements JsonSerializable {
    protected $teamId;
    protected $userId;
    protected $propertyId;
    protected $label;
    protected $street;
    protected $zip;
    protected $city;
    protected $country;
    protected $unitNumber;
    protected $landRegister;
    protected $livingArea;
    protected $constructionYear;
    protected $unitType;
    protected $buyDate;
    protected $totalCosts;
    protected $taxId;
    protected $iban;
    protected $bic;
    protected $notes;
    protected $additionalNotes;
    protected $documentPath;
    protected $documentFolderId;
    protected $imageFileId;
    protected $imageFileName;
    protected $createdAt;
    protected $updatedAt;

    private array $ownerAssignments = [];
    public function setOwnerAssignments(array $rows): void { $this->ownerAssignments = $rows; }
    private array $activeTenancies = [];
    private array $futureTenancies = [];
    private ?Tenancy $currentTenancy = null;
    private array $historicTenancies = [];
    private ?string $rentPerSquareMeter = null;
    private ?string $propertyName = null;
    private ?string $imageUrl = null;
    private ?string $resolvedImageUrl = null;

    public function __construct() {
        $this->addType('id', 'int');
        $this->addType('propertyId', 'int');
        $this->addType('constructionYear', 'int');
        $this->addType('imageFileId', 'int');
        $this->addType('documentFolderId', 'int');
        $this->addType('createdAt', 'int');
        $this->addType('updatedAt', 'int');
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->id,
            'userId' => $this->userId,
            'propertyId' => $this->propertyId,
            'label' => $this->label,
            'street' => $this->street,
            'zip' => $this->zip,
            'city' => $this->city,
            'country' => $this->country,
            'unitNumber' => $this->unitNumber,
            'landRegister' => $this->landRegister,
            'livingArea' => $this->livingArea,
            'constructionYear' => $this->constructionYear,
            'unitType' => $this->unitType,
            'buyDate' => $this->buyDate,
            'totalCosts' => $this->totalCosts,
            'taxId' => $this->taxId,
            'iban' => $this->iban,
            'bic' => $this->bic,
            'notes' => $this->notes,
            'additionalNotes' => $this->additionalNotes,
            'documentPath' => $this->documentPath,
            'imageFileId' => $this->imageFileId,
            'imageFileName' => $this->imageFileName,
            'imageUrl' => $this->imageUrl,
            'resolvedImageUrl' => $this->resolvedImageUrl,
            'createdAt' => $this->createdAt,
            'updatedAt' => $this->updatedAt,
            'ownerAssignments' => $this->ownerAssignments,
            'activeTenancies' => $this->activeTenancies,
            'futureTenancies' => $this->futureTenancies,
            'currentTenancy' => $this->currentTenancy,
            'historicTenancies' => $this->historicTenancies,
            'rentPerSquareMeter' => $this->rentPerSquareMeter,
            'propertyName' => $this->propertyName,
        ];
    }

    public function getActiveTenancies(): array {
        return $this->activeTenancies;
    }

    public function setActiveTenancies(array $activeTenancies): void {
        $this->activeTenancies = $activeTenancies;
    }

    public function setFutureTenancies(array $tenancies): void {
        $this->futureTenancies = $tenancies;
    }

    public function setCurrentTenancy(?Tenancy $tenancy): void {
        $this->currentTenancy = $tenancy;
    }

    public function setHistoricTenancies(array $historicTenancies): void {
        $this->historicTenancies = $historicTenancies;
    }

    public function setRentPerSquareMeter(?string $rentPerSquareMeter): void {
        $this->rentPerSquareMeter = $rentPerSquareMeter;
    }

    public function setPropertyName(?string $propertyName): void {
        $this->propertyName = $propertyName;
    }

    public function setImageUrl(?string $imageUrl): void {
        $this->imageUrl = $imageUrl;
    }

    public function getImageUrl(): ?string {
        return $this->imageUrl;
    }

    public function setResolvedImageUrl(?string $resolvedImageUrl): void {
        $this->resolvedImageUrl = $resolvedImageUrl;
    }

    public function getResolvedImageUrl(): ?string {
        return $this->resolvedImageUrl;
    }
}
