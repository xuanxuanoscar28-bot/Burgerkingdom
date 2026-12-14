<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $action = $_GET['action'] ?? '';

    if ($method === 'GET' && $action === 'csrf') {
        if (empty($_SESSION['csrf_token'])) {
            $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        }
        bk_json(['csrfToken' => $_SESSION['csrf_token']]);
    }

    if ($method === 'GET' && $action === 'session') {
        $account = bk_current_account($conn);
        bk_json([
            'authenticated' => $account !== null,
            'account' => $account ? [
                'id' => $account['account_id'],
                'name' => $account['full_name'],
                'email' => $account['email'],
                'role' => $account['role'],
            ] : null,
            'csrfToken' => $_SESSION['csrf_token'] ?? null,
        ]);
    }

    if ($method !== 'POST') {
        bk_json(['error' => 'Method not allowed.'], 405);
    }

    $data = bk_request_data();
    bk_require_csrf();

    if (($data['action'] ?? '') === 'registerCustomer') {
        $customerId = trim((string)($data['customerId'] ?? ''));
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $name = trim((string)($data['name'] ?? ''));
        $password = (string)($data['password'] ?? '');
        if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $customerId) ||
            !filter_var($email, FILTER_VALIDATE_EMAIL) ||
            strlen($name) < 2 || strlen($name) > 120 ||
            strlen($password) < 8 || strlen($password) > 64 ||
            !preg_match('/[a-z]/', $password) || !preg_match('/[A-Z]/', $password) || !preg_match('/\d/', $password)) {
            bk_json(['error' => 'Customer details are invalid.'], 422);
        }
        try {
            $createdAt = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
            $hash = password_hash($password, PASSWORD_DEFAULT);
            $phone = trim((string)($data['phone'] ?? ''));
            $conn->begin_transaction();
            $insert = $conn->prepare(
                'INSERT INTO bk_customer_accounts (customer_id, email, full_name, password_hash, active, created_at_utc)
                 VALUES (?, ?, ?, ?, 1, ?)'
            );
            $insert->bind_param('sssss', $customerId, $email, $name, $hash, $createdAt);
            $insert->execute();
            $insert->close();
            $legacyInsert = $conn->prepare(
                "INSERT INTO bk_users (id, name, email, phone, password_hash, role, active, created_at)
                 VALUES (?, ?, ?, ?, ?, 'customer', 1, ?)"
            );
            $legacyInsert->bind_param('ssssss', $customerId, $name, $email, $phone, $hash, $createdAt);
            $legacyInsert->execute();
            $legacyInsert->close();
            $conn->commit();
        } catch (mysqli_sql_exception $error) {
            $conn->rollback();
            if ((int)$error->getCode() === 1062) {
                bk_json(['error' => 'This customer account is already registered on the server. Please log in.'], 409);
            }
            throw $error;
        } catch (Throwable $error) {
            $conn->rollback();
            throw $error;
        }
        session_regenerate_id(true);
        $_SESSION['account_type'] = 'customer';
        $_SESSION['account_id'] = $customerId;
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        bk_json([
            'authenticated' => true,
            'account' => ['id' => $customerId, 'name' => $name, 'email' => $email, 'role' => 'customer'],
            'csrfToken' => $_SESSION['csrf_token'],
        ], 201);
    }

    if (($data['action'] ?? '') === 'login') {
        $email = strtolower(trim((string)($data['email'] ?? '')));
        $password = (string)($data['password'] ?? '');
        $role = (string)($data['role'] ?? '');
        if ($email === '' || $password === '') {
            bk_json(['error' => 'Email and password are required.'], 422);
        }

        if (in_array($role, ['staff', 'admin'], true)) {
            $statement = $conn->prepare(
                'SELECT staff_id AS account_id, email, full_name, password_hash, role, active
                 FROM bk_staff_accounts WHERE email = ? LIMIT 1'
            );
            $accountType = 'staff';
        } elseif ($role === 'customer') {
            $statement = $conn->prepare(
                'SELECT customer_id AS account_id, email, full_name, password_hash, "customer" AS role, active
                 FROM bk_customer_accounts WHERE email = ? LIMIT 1'
            );
            $accountType = 'customer';
        } else {
            bk_json(['error' => 'Account role is invalid.'], 422);
        }
        $statement->bind_param('s', $email);
        $statement->execute();
        $account = $statement->get_result()->fetch_assoc();
        $statement->close();
        if (!$account || (int)$account['active'] !== 1 || !password_verify($password, $account['password_hash'])) {
            bk_json(['error' => 'Incorrect email or password, or this account is inactive.'], 401);
        }

        session_regenerate_id(true);
        $_SESSION['account_type'] = $accountType;
        $_SESSION['account_id'] = $account['account_id'];
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        if ($accountType === 'staff') {
            $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
            $update = $conn->prepare('UPDATE bk_staff_accounts SET last_login_at_utc = ? WHERE staff_id = ?');
            $update->bind_param('ss', $now, $account['account_id']);
            $update->execute();
            $update->close();
        }
        bk_json([
            'authenticated' => true,
            'account' => [
                'id' => $account['account_id'],
                'name' => $account['full_name'],
                'email' => $account['email'],
                'role' => $account['role'],
            ],
            'csrfToken' => $_SESSION['csrf_token'],
        ]);
    }

    if (($data['action'] ?? '') === 'logout') {
        bk_require_csrf();
        $_SESSION = [];
        if (ini_get('session.use_cookies')) {
            $params = session_get_cookie_params();
            setcookie(session_name(), '', [
                'expires' => time() - 42000,
                'path' => $params['path'],
                'domain' => $params['domain'],
                'secure' => $params['secure'],
                'httponly' => $params['httponly'],
                'samesite' => 'Lax',
            ]);
        }
        session_destroy();
        bk_json(['authenticated' => false]);
    }

    if (($data['action'] ?? '') === 'changePassword') {
        bk_require_csrf();
        $account = bk_current_account($conn);
        $currentPassword = (string)($data['currentPassword'] ?? '');
        $newPassword = (string)($data['newPassword'] ?? '');
        if (!$account) {
            bk_json(['error' => 'A signed-in account is required.'], 401);
        }
        if (strlen($newPassword) < 8 || strlen($newPassword) > 64 ||
            !preg_match('/[a-z]/', $newPassword) || !preg_match('/[A-Z]/', $newPassword) || !preg_match('/\d/', $newPassword)) {
            bk_json(['error' => 'New password must be 8–64 characters and contain uppercase, lowercase, and number characters.'], 422);
        }
        $isStaff = ($_SESSION['account_type'] ?? '') === 'staff';
        $table = $isStaff ? 'bk_staff_accounts' : 'bk_customer_accounts';
        $idColumn = $isStaff ? 'staff_id' : 'customer_id';
        $select = $conn->prepare("SELECT password_hash FROM $table WHERE $idColumn = ? LIMIT 1");
        $accountId = (string)$account['account_id'];
        $select->bind_param('s', $accountId);
        $select->execute();
        $stored = $select->get_result()->fetch_assoc();
        $select->close();
        if (!$stored || !password_verify($currentPassword, $stored['password_hash'])) {
            bk_json(['error' => 'Current password is incorrect.'], 403);
        }
        $hash = password_hash($newPassword, PASSWORD_DEFAULT);
        $update = $conn->prepare("UPDATE $table SET password_hash = ? WHERE $idColumn = ?");
        $update->bind_param('ss', $hash, $accountId);
        $update->execute();
        $update->close();
        bk_json(['updated' => true]);
    }

    bk_json(['error' => 'Unknown authentication action.'], 400);
} catch (Throwable $error) {
    error_log('Staff authentication error: ' . $error->getMessage());
    bk_json(['error' => 'Authentication service is unavailable.'], 500);
}