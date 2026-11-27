<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
namespace OCA\Domus\Service;

use OCP\IL10N;

/** Both export formats use the exact server report, including its saved precision. */
class AllocationReportRenderer {
    public function __construct(private IL10N $l10n) {}

    public function render(array $report, string $format): array {
        $metadata = [
            [$this->l10n->t('Allocation report'), $report['provisional'] ? $this->l10n->t('Provisional') : $this->l10n->t('Calculated')],
            [$this->l10n->t('Property'), $report['property']['name']],
            [$this->l10n->t('Year'), (string)$report['year']],
        ];
        foreach ($report['warnings'] as $warning) $metadata[] = [$warning];
        foreach ($report['units'] as $unit) {
            $metadata[] = [$this->l10n->t('Unit'), $unit['label']];
            foreach ($unit['ownerAssignments'] as $assignment) {
                $metadata[] = [$this->l10n->t('Owner contacts'), implode(', ', array_column($assignment['contacts'], 'name')), $assignment['startDate'], $assignment['endDate'] ?? ''];
            }
        }
        $headers = [$this->l10n->t('Booking'), $this->l10n->t('Date'), $this->l10n->t('Description'), $this->l10n->t('Account'),
            $this->l10n->t('Distribution'), $this->l10n->t('Period'), $this->l10n->t('Status'), $this->l10n->t('Source amount'),
            $this->l10n->t('Allocated amount'), $this->l10n->t('Unrepresented amount'), $this->l10n->t('Amount')];
        $rows = [];
        foreach ($report['rows'] as $row) {
            $rows[] = [(string)$row['bookingId'], $row['source']['date'] ?? '', $row['source']['description'] ?? '',
                $row['accountLabel'], $row['distributionKey']['name'] ?? $this->l10n->t('Unit allocation'),
                ($row['period']['from'] ?? '') . ' – ' . ($row['period']['to'] ?? ''), $this->statusLabel($row['status']),
                $this->money($row['sourceCents']), $this->money($row['allocatedCents']), $this->money($row['unrepresentedCents']), $this->money($row['amountCents'])];
            if ($row['distributionKey'] !== null) {
                $key = $row['distributionKey'];
                $config = is_array($key['config'] ?? null) ? $key['config'] : [];
                $details = isset($config['base']) ? $this->l10n->t('Base') . ': ' . $config['base'] : '';
                if (array_is_list($config)) $details = implode(' · ', array_map(fn($part) => $this->keyType($part['type']) . ': ' . $part['weight'], $config));
                $rows[] = ['', '', $this->keyType($key['type'] ?? ''), '', $details, ($key['validFrom'] ?? '') . ' – ' . ($key['validTo'] ?? $this->l10n->t('Ongoing'))];
            }
            foreach ($row['shares'] as $share) {
                // A separate share line avoids inventing one key ratio for an account subtotal.
                $rows[] = ['', '', $this->l10n->t('Unit') . ' ' . ($share['unitLabel'] ?? $share['unitId']), '',
                    isset($share['shareValue'], $share['shareBase']) ? $share['shareValue'] . ' / ' . $share['shareBase'] : '', '', '', '', '', '',
                    $this->money($row['reversal'] === null ? (int)round($share['amount'] * 100) : 0)];
            }
            if ($row['reversal'] !== null) $rows[] = ['', '', $this->l10n->t('Reversal reason') . ': ' . $row['reversal']['reason']];
        }
        foreach ($report['accountTotals'] as $account) $rows[] = ['', '', $this->l10n->t('Account subtotal'), $account['accountLabel'], '', '', '', '', '', '', $this->money($account['amountCents'])];
        $rows[] = ['', '', $this->l10n->t('Total'), '', '', '', '', $this->money($report['totals']['sourceCents']), $this->money($report['totals']['allocatedCents']), $this->money($report['totals']['unrepresentedCents']), $this->money($report['totals']['amountCents'])];
        if ($format === 'csv') {
            $stream = fopen('php://temp', 'r+');
            try {
                foreach (array_merge($metadata, [[]], [$headers], $rows) as $row) {
                    $safe = array_map(static function ($cell) {
                        $cell = (string)$cell;
                        // All cells are quoted by fputcsv when needed; formula prefixes also
                        // need neutralizing, including after invisible whitespace/control bytes.
                        return preg_match('/^[\s\p{Z}\x{FEFF}\x00-\x1F]*[=+@-]/u', $cell) ? "'" . $cell : $cell;
                    }, $row);
                    fputcsv($stream, $safe, ',', '"', '');
                }
                rewind($stream); $content = stream_get_contents($stream);
            } finally { fclose($stream); }
        } else {
            $escape = static fn($value) => str_replace(["\r", "\n", '|'], [' ', ' ', '\\|'], htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'));
            $content = '# ' . $this->l10n->t('Allocation report') . "\n\n";
            foreach ($metadata as $row) $content .= implode(' — ', array_map($escape, $row)) . "\n\n";
            $content .= '| ' . implode(' | ', array_map($escape, $headers)) . " |\n| " . implode(' | ', array_fill(0, count($headers), '---')) . " |\n";
            foreach ($rows as $row) $content .= '| ' . implode(' | ', array_map($escape, array_pad($row, count($headers), ''))) . " |\n";
        }
        return ['fileName' => 'Allocation_' . $report['propertyId'] . '_' . ($report['unitId'] ?? 'property') . '_' . $report['year'] . '_' . ($report['provisional'] ? 'provisional' : 'report') . '.' . $format,
            'contentType' => $format === 'csv' ? 'text/csv; charset=utf-8' : 'text/markdown; charset=utf-8', 'content' => $content];
    }

    private function keyType(string $type): string {
        return match ($type) {
            'area' => $this->l10n->t('Area'), 'mea' => $this->l10n->t('MEA'), 'unit' => $this->l10n->t('Unit'),
            'persons' => $this->l10n->t('Persons'), 'consumption' => $this->l10n->t('Consumption'),
            'mixed' => $this->l10n->t('Mixed'), 'manual' => $this->l10n->t('Manual'), default => '',
        };
    }

    private function money(int $cents): string { return number_format($cents / 100, 2, '.', ''); }

    private function statusLabel(string $status): string {
        return match ($status) {
            'finalized' => $this->l10n->t('Finalized'), 'reversed' => $this->l10n->t('Reversed'),
            'direct' => $this->l10n->t('Unit allocation'), 'unverified' => $this->l10n->t('Unverified'),
            default => $this->l10n->t('Provisional'),
        };
    }
}
