<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

$config = bk_db_config();
$conn = new mysqli($config['host'], $config['user'], $config['password'], $config['database'], $config['port']);
$conn->set_charset('utf8mb4');
