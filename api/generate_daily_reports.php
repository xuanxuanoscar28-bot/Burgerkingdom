<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/report_service.php';

try {
    $dates = bk_generate_missing_daily_reports($conn);
    if (!$dates) {
        fwrite(STDOUT, "No missing completed business dates. Today is " . bk_business_date() . " (Asia/Kuala_Lumpur).\n");
    } else {
        fwrite(STDOUT, "Created " . count($dates) . " daily report(s): " . implode(', ', $dates) . "\n");
    }
    $conn->close();
} catch (Throwable $error) {
    fwrite(STDERR, "Daily report generation failed: " . $error->getMessage() . "\n");
    error_log('Daily report worker error: ' . $error->getMessage());
    exit(1);
}
