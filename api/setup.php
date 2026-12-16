<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/config.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
$config = bk_db_config();
$database = $config['database'];
if (!preg_match('/^[A-Za-z0-9_]+$/', $database)) {
    fwrite(STDERR, "Database name contains unsupported characters.\n");
    exit(1);
}

try {
    $connection = new mysqli($config['host'], $config['user'], $config['password'], '', $config['port']);
    $connection->set_charset('utf8mb4');
    try {
        $connection->select_db($database);
    } catch (mysqli_sql_exception $error) {
        if ($error->getCode() !== 1049 || getenv('MYSQLDATABASE') !== false) {
            throw $error;
        }
        $connection->query("CREATE DATABASE IF NOT EXISTS `$database` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
        $connection->select_db($database);
    }
    $schema = file_get_contents(__DIR__ . '/schema.sql');
    if ($schema === false) {
        throw new RuntimeException('Unable to read api/schema.sql.');
    }
    if (!$connection->multi_query($schema)) {
        throw new RuntimeException($connection->error);
    }
    do {
        if ($result = $connection->store_result()) {
            $result->free();
        }
    } while ($connection->more_results() && $connection->next_result());

    // Older installations may lack columns already included in schema.sql.
    $upgrades = [
        'products' => [
            'is_available' => 'TINYINT(1) NOT NULL DEFAULT 1',
        ],
        'bk_top_selling_products' => [
            'is_visible' => 'TINYINT(1) NOT NULL DEFAULT 1',
            'is_pinned' => 'TINYINT(1) NOT NULL DEFAULT 0',
        ],
        'bk_custom_reports' => [
            'status' => "ENUM('Draft','Finalised','Archived') NOT NULL DEFAULT 'Draft'",
            'deleted_at' => 'DATETIME(6) NULL',
            'deleted_by_staff_id' => 'VARCHAR(32) NULL',
            'deletion_reason' => 'VARCHAR(100) NULL',
        ],
    ];
    foreach ($upgrades as $table => $columns) {
        $existing = $connection->query("SHOW COLUMNS FROM `$table`")->fetch_all(MYSQLI_ASSOC);
        foreach (array_diff_key($columns, array_column($existing, null, 'Field')) as $column => $definition) {
            $connection->query("ALTER TABLE `$table` ADD COLUMN `$column` $definition");
        }
    }

    $productCount = (int)$connection->query('SELECT COUNT(*) AS count FROM products')->fetch_assoc()['count'];
    if ($productCount === 0) {
        $storePath = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'store.js';
        $storeSource = file_get_contents($storePath);
        $menuStart = $storeSource === false ? false : strpos($storeSource, 'const MENU = [');
        $menuEnd = $menuStart === false ? false : strpos($storeSource, '];', $menuStart);
        if ($menuStart === false || $menuEnd === false) {
            throw new RuntimeException('Unable to read the starter menu from store.js.');
        }
        $menuSource = substr($storeSource, $menuStart, $menuEnd - $menuStart);
        preg_match_all(
            '/\{\s*id:\s*(\d+),\s*name:\s*"((?:\\\\.|[^"])*)",\s*category:\s*"((?:\\\\.|[^"])*)",\s*price:\s*([0-9.]+),\s*emoji:\s*"(?:\\\\.|[^"]*)",\s*description:\s*"((?:\\\\.|[^"])*)"\s*\}/',
            $menuSource,
            $menuRows,
            PREG_SET_ORDER
        );
        if (count($menuRows) < 1) {
            throw new RuntimeException('The starter menu in store.js could not be parsed.');
        }
        $insertProduct = $connection->prepare(
            "INSERT INTO products (product_id, product_name, description, price, category, image, stock)
             VALUES (?, ?, ?, ?, ?, '', 100)"
        );
        foreach ($menuRows as $menuRow) {
            $productId = (int)$menuRow[1];
            $productName = json_decode('"' . $menuRow[2] . '"', true, 512, JSON_THROW_ON_ERROR);
            $productCategory = json_decode('"' . $menuRow[3] . '"', true, 512, JSON_THROW_ON_ERROR);
            $productPrice = (float)$menuRow[4];
            $productDescription = json_decode('"' . $menuRow[5] . '"', true, 512, JSON_THROW_ON_ERROR);
            $insertProduct->bind_param('issds', $productId, $productName, $productDescription, $productPrice, $productCategory);
            $insertProduct->execute();
        }
        $insertProduct->close();
    }

    $connection->query(
        "INSERT IGNORE INTO bk_payments
            (order_id, invoice_id, amount, status, payment_method, paid_at_utc, created_at_utc, updated_at_utc)
         SELECT o.id, CONCAT('LEGACY-ORD-', o.id), o.total_cents / 100, 'PAID',
                COALESCE(NULLIF(o.payment_method, ''), 'CARD'),
                COALESCE(o.paid_at, o.created_at), COALESCE(o.created_at, o.paid_at),
                COALESCE(o.updated_at, o.paid_at, o.created_at)
         FROM bk_orders o
         WHERE o.payment_status = 'PAID'"
    );
    $migratedPayments = $connection->affected_rows;

    $now = new DateTimeImmutable('now', new DateTimeZone('UTC'));
    $today = new DateTimeImmutable('now', new DateTimeZone('Asia/Kuala_Lumpur'));
    $yesterday = $today->modify('-1 day')->format('Y-m-d');
    $staff = [
        ['BK-ST001', 'staff@burgerkingdom.com', 'Kingdom Staff', 'staff', 'Staff@123'],
        ['BK-AD001', 'admin@burgerkingdom.com', 'Royal Admin', 'admin', 'Admin@123'],
    ];
    $insertStaff = $connection->prepare(
        'INSERT IGNORE INTO bk_staff_accounts (staff_id, email, full_name, password_hash, role, active, created_at_utc)
         VALUES (?, ?, ?, ?, ?, 1, ?)'
    );
    foreach ($staff as [$staffId, $email, $name, $role, $password]) {
        $hash = password_hash($password, PASSWORD_DEFAULT);
        $createdAt = $now->format('Y-m-d H:i:s.u');
        $insertStaff->bind_param('ssssss', $staffId, $email, $name, $hash, $role, $createdAt);
        $insertStaff->execute();
    }
    $insertStaff->close();

    $customerId = 'U-003';
    $customerEmail = 'customer@example.com';
    $customerName = 'Customer';
    $customerHash = password_hash('Customer@123', PASSWORD_DEFAULT);
    $customerCreated = $now->format('Y-m-d H:i:s.u');
    $insertCustomer = $connection->prepare(
        'INSERT IGNORE INTO bk_customer_accounts (customer_id, email, full_name, password_hash, active, created_at_utc)
         VALUES (?, ?, ?, ?, 1, ?)'
    );
    $insertCustomer->bind_param('sssss', $customerId, $customerEmail, $customerName, $customerHash, $customerCreated);
    $insertCustomer->execute();
    $insertCustomer->close();

    $customerPhone = '';
    $insertLegacyUser = $connection->prepare(
        "INSERT IGNORE INTO bk_users (id, name, email, phone, password_hash, role, active, created_at)
         VALUES (?, ?, ?, ?, ?, 'customer', 1, ?)"
    );
    $insertLegacyUser->bind_param(
        'ssssss',
        $customerId,
        $customerName,
        $customerEmail,
        $customerPhone,
        $customerHash,
        $customerCreated
    );
    $insertLegacyUser->execute();
    $insertLegacyUser->close();

    $state = $connection->prepare(
        'INSERT IGNORE INTO bk_daily_report_state (singleton_id, first_business_date, last_generated_date) VALUES (1, ?, ?)'
    );
    $firstDate = $today->format('Y-m-d');
    $state->bind_param('ss', $firstDate, $yesterday);
    $state->execute();
    $state->close();

    fwrite(STDOUT, "Database setup complete: `$database`.\n");
    fwrite(STDOUT, "Existing paid database orders imported into the payment ledger: $migratedPayments.\n");
    fwrite(STDOUT, "Existing browser demo records were not imported.\n");
    $connection->close();
} catch (Throwable $error) {
    fwrite(STDERR, "Database setup failed: " . $error->getMessage() . "\n");
    exit(1);
}
