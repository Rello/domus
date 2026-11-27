<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Migration;

use Closure;
use OCP\DB\ISchemaWrapper;
use OCP\Migration\IOutput;
use OCP\Migration\SimpleMigrationStep;

/** One consolidated, retry-safe migration for the assignment/allocation release. */
class Version1004Date20261115000000 extends SimpleMigrationStep {
    public function changeSchema(IOutput $output, Closure $schemaClosure, array $options): ?ISchemaWrapper {
        $schema = $schemaClosure();
        $table = $schema->getTable('domus_tenancies');
        if (!$table->hasColumn('assignment_type')) {
            $table->addColumn('assignment_type', 'string', ['length' => 32, 'notnull' => true, 'default' => 'tenancy']);
        }
        $bookings = $schema->getTable('domus_bookings');
        foreach (['allocation_snapshot', 'allocation_reversal'] as $column) {
            if (!$bookings->hasColumn($column)) $bookings->addColumn($column, 'text', ['notnull' => false]);
        }
        return $schema;
    }

}
