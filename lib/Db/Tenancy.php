<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Db;

use JsonSerializable;
use OCP\AppFramework\Db\Entity;

class Tenancy extends Entity implements JsonSerializable {
    protected $assignmentType;
    protected $teamId;
    protected $userId;
    protected $unitId;
    protected $startDate;
    protected $endDate;
    protected $baseRent;
    protected $serviceCharge;
    protected $deposit;
    protected $conditions;
    protected $createdAt;
    protected $updatedAt;

    protected ?string $status = null;
    protected array $partnerIds = [];
    protected array $partners = [];
    protected ?string $unitLabel = null;
    protected ?string $unitStreet = null;
    protected ?string $unitCity = null;
    protected ?string $unitLivingArea = null;
    protected ?string $period = null;
    protected ?string $partnerName = null;
    protected array $bookings = [];

    public function __construct() {
        $this->addType('id', 'int');
        $this->addType('unitId', 'int');
        $this->addType('createdAt', 'int');
        $this->addType('updatedAt', 'int');
    }

    public function getAssignmentType(): string {
        // Older development schemas could store NULL for rental assignments.
        return $this->assignmentType ?? 'tenancy';
    }

    public function isRental(): bool {
        return $this->getAssignmentType() === 'tenancy';
    }

    public function jsonSerialize(): array {
        return [
            'assignmentType' => $this->getAssignmentType(),
            'id' => $this->id,
            'userId' => $this->userId,
            'unitId' => $this->unitId,
            'startDate' => $this->startDate,
            'endDate' => $this->endDate,
            'baseRent' => $this->baseRent,
            'serviceCharge' => $this->serviceCharge,
            'deposit' => $this->deposit,
            'conditions' => $this->conditions,
            'createdAt' => $this->createdAt,
            'updatedAt' => $this->updatedAt,
            'status' => $this->status,
            'partnerIds' => $this->partnerIds,
            'partners' => $this->partners,
            'unitLabel' => $this->unitLabel,
            'unitStreet' => $this->unitStreet,
            'unitCity' => $this->unitCity,
            'unitLivingArea' => $this->unitLivingArea,
            'period' => $this->period,
            'partnerName' => $this->partnerName,
            'bookings' => $this->bookings,
        ];
    }

    public function setStatus(?string $status): void {
        $this->status = $status;
    }

    public function getStatus(): ?string {
        return $this->status;
    }

    public function setPartnerIds(array $partnerIds): void {
        $this->partnerIds = $partnerIds;
    }

    public function getPartnerIds(): array {
        return $this->partnerIds;
    }

    public function setPartners(array $partners): void {
        $this->partners = $partners;
    }

    public function getPartners(): array {
        return $this->partners;
    }

    public function setUnitLabel(?string $unitLabel): void {
        $this->unitLabel = $unitLabel;
    }

    public function getUnitLabel(): ?string {
        return $this->unitLabel;
    }

    public function setUnitStreet(?string $unitStreet): void {
        $this->unitStreet = $unitStreet;
    }

    public function setUnitCity(?string $unitCity): void {
        $this->unitCity = $unitCity;
    }

    public function setUnitLivingArea(?string $unitLivingArea): void {
        $this->unitLivingArea = $unitLivingArea;
    }

    public function getUnitLivingArea(): ?string {
        return $this->unitLivingArea;
    }

    public function setPeriod(?string $period): void {
        $this->period = $period;
    }

    public function getPeriod(): ?string {
        return $this->period;
    }

    public function setPartnerName(?string $partnerName): void {
        $this->partnerName = $partnerName;
    }

    public function getPartnerName(): ?string {
        return $this->partnerName;
    }

    public function setBookings(array $bookings): void {
        $this->bookings = $bookings;
    }

    public function getBookings(): array {
        return $this->bookings;
    }

}
