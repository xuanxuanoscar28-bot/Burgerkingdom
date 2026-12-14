<?php
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if (session_status() !== PHP_SESSION_ACTIVE) {
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

function bk_json(array $data, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function bk_request_data(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        bk_json(['error' => 'Request body must be valid JSON.'], 400);
    }
    return $data;
}

function bk_require_csrf(): void
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    $expected = $_SESSION['csrf_token'] ?? '';
    if (!is_string($token) || $expected === '' || !hash_equals($expected, $token)) {
        bk_json(['error' => 'The request security token is missing or expired. Refresh and retry.'], 403);
    }
}

function bk_current_account(mysqli $conn): ?array
{
    $accountType = $_SESSION['account_type'] ?? '';
    $accountId = $_SESSION['account_id'] ?? '';
    if (!is_string($accountId) || $accountId === '') {
        return null;
    }
    if ($accountType === 'staff') {
        $statement = $conn->prepare(
            'SELECT staff_id AS account_id, email, full_name, role, active
             FROM bk_staff_accounts WHERE staff_id = ? LIMIT 1'
        );
    } elseif ($accountType === 'customer') {
        $statement = $conn->prepare(
            'SELECT customer_id AS account_id, email, full_name, "customer" AS role, active
             FROM bk_customer_accounts WHERE customer_id = ? LIMIT 1'
        );
    } else {
        return null;
    }
    $statement->bind_param('s', $accountId);
    $statement->execute();
    $account = $statement->get_result()->fetch_assoc();
    $statement->close();
    if (!$account || (int)$account['active'] !== 1) {
        $_SESSION = [];
        session_regenerate_id(true);
        return null;
    }
    return $account;
}

function bk_current_staff(mysqli $conn): ?array
{
    $account = bk_current_account($conn);
    if (!$account || !in_array($account['role'], ['staff', 'admin'], true)) {
        return null;
    }
    $account['staff_id'] = $account['account_id'];
    return $account;
}

function bk_require_customer(mysqli $conn, bool $csrf = false): array
{
    $account = bk_current_account($conn);
    if (!$account || $account['role'] !== 'customer') {
        bk_json(['error' => 'A signed-in customer session is required.'], 401);
    }
    if ($csrf) {
        bk_require_csrf();
    }
    $account['customer_id'] = $account['account_id'];
    return $account;
}

function bk_require_staff(mysqli $conn, bool $csrf = false): array
{
    $staff = bk_current_staff($conn);
    if (!$staff) {
        bk_json(['error' => 'A signed-in staff session is required.'], 401);
    }
    if ($csrf) {
        bk_require_csrf();
    }
    return $staff;
}

function bk_business_date(): string
{
    return (new DateTimeImmutable('now', new DateTimeZone('Asia/Kuala_Lumpur')))->format('Y-m-d');
}

function bk_utc_bounds(string $startDate, string $endExclusiveDate): array
{
    $timezone = new DateTimeZone('Asia/Kuala_Lumpur');
    $utc = new DateTimeZone('UTC');
    $start = (new DateTimeImmutable($startDate . ' 00:00:00', $timezone))->setTimezone($utc);
    $end = (new DateTimeImmutable($endExclusiveDate . ' 00:00:00', $timezone))->setTimezone($utc);
    return [$start->format('Y-m-d H:i:s.u'), $end->format('Y-m-d H:i:s.u')];
}