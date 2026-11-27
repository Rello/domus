<?php
/**
 * SPDX-FileCopyrightText: 2026 Marcel Scherello
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

// Requires a NEW disposable MariaDB container; never accepts installation DB settings.
// Bootstrap supplies real framework classes only. Every SQL write uses the explicit connection below.
define('OC_CONSOLE', true);
require '/var/www/html/lib/base.php';
set_exception_handler(static function (Throwable $error): void {
    fwrite(STDERR, (string)$error . "\n");
    exit(1);
});
$connect = static fn () => OCP\Server::get(OC\DB\ConnectionFactory::class)->getConnection('mysql', [
    'host' => 'domus-final-acceptance-db', 'port' => 3306, 'dbname' => 'domus_acceptance',
    'user' => 'root', 'password' => '', 'tablePrefix' => 'oc_', 'unix_socket' => null,
]);
$db = $connect();
$assert = static function (bool $ok, string $message): void {
    if (!$ok) throw new RuntimeException($message);
};
$assert($db->executeQuery('SELECT DATABASE()')->fetchOne() === 'domus_acceptance', 'Wrong disposable database');
$assert($db->executeQuery('SHOW TABLES')->fetchAll() === [], 'Use a new empty disposable database');
$output = new class implements OCP\Migration\IOutput {
    public function debug(string $message): void {}
    public function info($message) {}
    public function warning($message) {}
    public function startProgress($max = 0) {}
    public function advance($step = 1, $description = '') {}
    public function finishProgress() {}
};
$schema = new Doctrine\DBAL\Schema\Schema();
$wrapper = new OC\DB\SchemaWrapper($db, $schema);
$historical = glob(dirname(__DIR__) . '/lib/Migration/Version000[1-5]*.php');
$historical[] = dirname(__DIR__) . '/lib/Migration/Version1003Date20261112000000.php';
$historical[] = dirname(__DIR__) . '/lib/Migration/Version1003Date20261116000000.php';
sort($historical);
foreach ($historical as $file) {
    $class = 'OCA\\Domus\\Migration\\' . basename($file, '.php');
    (new ReflectionClass($class))->newInstanceWithoutConstructor()->changeSchema($output, static fn () => $wrapper, []);
}
foreach ($schema->toSql($db->getDatabasePlatform()) as $sql) $db->executeStatement($sql);
$db->executeStatement('CREATE TABLE oc_migrations (app VARCHAR(255) NOT NULL, version VARCHAR(255) NOT NULL, PRIMARY KEY (app, version))');
foreach ($historical as $file) $db->insert('oc_migrations', ['app' => 'domus', 'version' => substr(basename($file, '.php'), 7)]);
foreach ([1 => 'tenant', 2 => 'tenant', 3 => 'tenant'] as $id => $type) {
    $db->insert('oc_domus_tenancies', ['id' => $id, 'user_id' => 'fixture', 'unit_id' => 10,
        'start_date' => '2026-01-01', 'base_rent' => $id === 3 ? '123.45' : '0', 'created_at' => 1, 'updated_at' => 1]);
    $db->insert('oc_domus_partners', ['id' => $id, 'user_id' => 'fixture', 'name' => 'Fixture', 'partner_type' => $type, 'created_at' => 1, 'updated_at' => 1]);
    $db->insert('oc_domus_partner_rel', ['id' => $id, 'user_id' => 'fixture', 'type' => 'tenancy', 'relation_id' => $id, 'partner_id' => $id]);
}
$migration = new OCA\Domus\Migration\Version1004Date20261115000000();
$runner = new class('domus', $db, $output) extends OC\DB\MigrationService {
    public OCA\Domus\Migration\Version1004Date20261115000000 $step;
    public function createInstance($version): OCP\Migration\IMigrationStep {
        if ($version !== '1004Date20261115000000') throw new RuntimeException('Unexpected migration: ' . $version);
        return $this->step;
    }
};
$runner->step = $migration;
$runner->migrate();
$rows = $db->executeQuery('SELECT * FROM oc_domus_tenancies ORDER BY id')->fetchAll();
foreach ($rows as $row) $assert($row['assignment_type'] === 'tenancy', 'Existing rental default missing');
$assert($rows[2]['base_rent'] === '123.45', 'Rental financial preservation');
$assert(in_array('1004Date20261115000000', $runner->getMigratedVersions(), true), 'Migration version missing');
$assert(!$db->createSchemaManager()->tablesExist(['oc_domus_alloc_statements']), 'Unexpected statement history table');
$runner->migrate();
$assert($rows === $db->executeQuery('SELECT * FROM oc_domus_tenancies ORDER BY id')->fetchAll(), 'Retry changed data');
echo "PASS real Nextcloud migration runner/MariaDB: schema, rental defaults, retained amounts, version recording and retries\n";

// New owners use an explicit type; rental amounts and relations stay untouched.
$db->insert('oc_domus_tenancies', ['id' => 4, 'user_id' => 'fixture', 'unit_id' => 10,
    'assignment_type' => 'ownership', 'start_date' => '2026-01-01', 'base_rent' => '0', 'created_at' => 1, 'updated_at' => 1]);
$assert($db->executeQuery('SELECT assignment_type FROM oc_domus_tenancies WHERE id = 4')->fetchOne() === 'ownership', 'Explicit owner type missing');
$db->beginTransaction();
$db->executeStatement("UPDATE oc_domus_tenancies SET assignment_type = 'tenancy' WHERE id = 4");
$db->rollBack();
$assert($db->executeQuery('SELECT assignment_type FROM oc_domus_tenancies WHERE id = 4')->fetchOne() === 'ownership', 'Assignment rollback failed');
echo "PASS explicit owner assignment and transaction rollback\n";

$db->insert('oc_domus_properties', ['id' => 1, 'user_id' => 'fixture', 'name' => 'Lock fixture', 'created_at' => 1, 'updated_at' => 1]);
$db->insert('oc_domus_units', ['id' => 10, 'user_id' => 'fixture', 'property_id' => 1, 'label' => 'Unit', 'created_at' => 1, 'updated_at' => 1]);
$second = $connect();
$second->executeStatement('SET SESSION innodb_lock_wait_timeout = 1');
$firstMapper = new OCA\Domus\Db\BookingMapper(new OC\DB\ConnectionAdapter($db));
$secondMapper = new OCA\Domus\Db\BookingMapper(new OC\DB\ConnectionAdapter($second));
$blocked = false;
$firstMapper->withFinancialLocks([1], [], 'fixture', function () use ($secondMapper, &$blocked, $assert) {
    try {
        $secondMapper->withFinancialLocks([1], [], 'fixture', static function () { throw new RuntimeException('Entered competing callback'); });
    } catch (Throwable $error) {
        $assert(str_contains(strtolower($error->getMessage()), 'lock wait timeout'), 'Unexpected lock result: ' . $error->getMessage());
        $blocked = true;
    }
});
$assert($blocked, 'Competing financial mutation was not blocked');
$entered = false;
$secondMapper->withFinancialLocks([1], [], 'fixture', function () use (&$entered) { $entered = true; });
$assert($entered, 'Lock was not released');
echo "PASS actual financial mapper lock contention on separate MariaDB connections and release\n";
echo "LIMIT: synthetic database only; this does not exercise live HTTP, Team membership or file permissions\n";
