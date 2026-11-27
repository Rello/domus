<?php

/**
 * SPDX-FileCopyrightText: 2025 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Domus\Db;

use JsonSerializable;
use OCP\AppFramework\Db\Entity;

class Booking extends Entity implements JsonSerializable {
    protected $teamId;
    protected $userId;
    protected $account;
    protected $date;
    protected $deliveryDate;
    protected $amount;
    protected $year;
    protected $propertyId;
    protected $unitId;
    protected $distributionKeyId;
    protected $status;
    protected $periodFrom;
    protected $periodTo;
    protected $sourcePropertyBookingId;
    protected $description;
    protected $createdAt;
    protected $updatedAt;
    protected $allocationSnapshot;
    protected $allocationReversal;
    protected $hasDocuments = false;

    public function getBookingType(): ?string {
        // Legacy compatibility: bookingType was removed but older code paths may still call the getter.
        // Return null to avoid runtime errors while keeping the simplified account-based model intact.
        return null;
    }

    public function __construct() {
        $this->addType('id', 'int');
        $this->addType('account', 'int');
        $this->addType('year', 'int');
        $this->addType('propertyId', 'int');
        $this->addType('unitId', 'int');
        $this->addType('distributionKeyId', 'int');
        $this->addType('sourcePropertyBookingId', 'int');
        $this->addType('amount', 'float');
        $this->addType('createdAt', 'int');
        $this->addType('updatedAt', 'int');
    }

    public function jsonSerialize(): array {
        return [
            'id' => $this->id,
            'userId' => $this->userId,
            'account' => $this->account,
            'date' => $this->date,
            'deliveryDate' => $this->deliveryDate,
            'amount' => $this->amount,
            'year' => $this->year,
            'propertyId' => $this->propertyId,
            'unitId' => $this->unitId,
            'distributionKeyId' => $this->distributionKeyId,
            'status' => $this->status,
            'periodFrom' => $this->periodFrom,
            'periodTo' => $this->periodTo,
            'sourcePropertyBookingId' => $this->sourcePropertyBookingId,
            'description' => $this->description,
            'createdAt' => $this->createdAt,
            'updatedAt' => $this->updatedAt,
            'allocationSnapshot' => $this->allocationSnapshot === null ? null : json_decode($this->allocationSnapshot, true),
            'allocationReversal' => $this->allocationReversal === null ? null : json_decode($this->allocationReversal, true),
            'hasDocuments' => $this->hasDocuments,
        ];
    }
}
