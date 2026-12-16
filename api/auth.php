<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/smtp.php';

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

    $action = (string)($data['action'] ?? '');
    if (in_array($action, ['requestPasswordResetOtp', 'resetPasswordWithOtp'], true)) {
        $secret = getenv('BK_APP_SECRET');
        if (!is_string($secret) || strlen($secret) < 32) {
            bk_json(['error' => 'Password reset is not configured. Contact support.'], 503);
        }

        $email = strtolower(trim((string)($data['email'] ?? '')));
        if ($email === '' || strlen($email) > 190 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            bk_json(['error' => 'Enter a valid email address.'], 422);
        }
        $emailHash = hash_hmac('sha256', $email, $secret);

        if ($action === 'requestPasswordResetOtp') {
            try {
                $smtpSettings = bk_smtp_settings();
            } catch (RuntimeException $error) {
                error_log('Password reset SMTP configuration is invalid: ' . $error->getMessage());
                bk_json(['error' => $error->getMessage()], 503);
            }

            $requestIp = (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
            $requestIpHash = hash_hmac('sha256', $requestIp, $secret);
            $conn->query(
                'DELETE FROM bk_password_reset_otps
                 WHERE created_at_utc < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 DAY)'
            );

            $ipLimit = $conn->prepare(
                'SELECT COUNT(*) AS request_count FROM bk_password_reset_otps
                 WHERE request_ip_hash = ? AND created_at_utc >= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 1 HOUR)'
            );
            $ipLimit->bind_param('s', $requestIpHash);
            $ipLimit->execute();
            $ipRequestCount = (int)$ipLimit->get_result()->fetch_assoc()['request_count'];
            $ipLimit->close();

            $emailLimit = $conn->prepare(
                'SELECT COUNT(*) AS request_count FROM bk_password_reset_otps
                 WHERE email_hash = ? AND created_at_utc >= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 15 MINUTE)'
            );
            $emailLimit->bind_param('s', $emailHash);
            $emailLimit->execute();
            $emailRequestCount = (int)$emailLimit->get_result()->fetch_assoc()['request_count'];
            $emailLimit->close();
            if ($ipRequestCount >= 10 || $emailRequestCount >= 3) {
                bk_json(['error' => 'Too many code requests. Please wait before requesting another one.'], 429);
            }

            $accountQuery = $conn->prepare(
                'SELECT customer_id, email FROM bk_customer_accounts
                 WHERE email = ? AND active = 1 LIMIT 1'
            );
            $accountQuery->bind_param('s', $email);
            $accountQuery->execute();
            $account = $accountQuery->get_result()->fetch_assoc();
            $accountQuery->close();

            $otp = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
            $otpHash = hash_hmac('sha256', $emailHash . ':' . $otp, $secret);
            $customerId = $account ? (string)$account['customer_id'] : null;
            $conn->begin_transaction();
            try {
                $invalidate = $conn->prepare(
                    'UPDATE bk_password_reset_otps SET consumed_at_utc = UTC_TIMESTAMP(6)
                     WHERE email_hash = ? AND consumed_at_utc IS NULL'
                );
                $invalidate->bind_param('s', $emailHash);
                $invalidate->execute();
                $invalidate->close();

                $insertOtp = $conn->prepare(
                    'INSERT INTO bk_password_reset_otps
                        (email_hash, customer_id, otp_hash, request_ip_hash, created_at_utc, expires_at_utc)
                     VALUES (?, ?, ?, ?, UTC_TIMESTAMP(6), DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 10 MINUTE))'
                );
                $insertOtp->bind_param('ssss', $emailHash, $customerId, $otpHash, $requestIpHash);
                $insertOtp->execute();
                $insertOtp->close();
                $conn->commit();
            } catch (Throwable $error) {
                $conn->rollback();
                throw $error;
            }

            if ($account) {
                try {
                    bk_send_password_reset_otp($smtpSettings, (string)$account['email'], $otp);
                } catch (Throwable $error) {
                    error_log('Password reset OTP email delivery failed: ' . $error->getMessage());
                }
            }
            bk_json([
                'message' => 'If an active customer account matches that email, a one-time code will arrive shortly.',
            ]);
        }

        $otp = trim((string)($data['otp'] ?? ''));
        $newPassword = (string)($data['newPassword'] ?? '');
        $confirmPassword = (string)($data['confirmPassword'] ?? '');
        if (!preg_match('/^\d{6}$/', $otp)) {
            bk_json(['error' => 'Enter the 6-digit one-time code.'], 422);
        }
        if (strlen($newPassword) < 8 || strlen($newPassword) > 64 ||
            !preg_match('/[a-z]/', $newPassword) || !preg_match('/[A-Z]/', $newPassword) || !preg_match('/\d/', $newPassword)) {
            bk_json(['error' => 'New password must be 8–64 characters and contain uppercase, lowercase, and number characters.'], 422);
        }
        if ($newPassword !== $confirmPassword) {
            bk_json(['error' => 'Passwords do not match.'], 422);
        }

        $expectedOtpHash = hash_hmac('sha256', $emailHash . ':' . $otp, $secret);
        $conn->begin_transaction();
        try {
            $selectOtp = $conn->prepare(
                'SELECT id, customer_id, otp_hash, attempt_count
                 FROM bk_password_reset_otps
                 WHERE email_hash = ? AND expires_at_utc > UTC_TIMESTAMP(6) AND consumed_at_utc IS NULL
                 ORDER BY id DESC LIMIT 1 FOR UPDATE'
            );
            $selectOtp->bind_param('s', $emailHash);
            $selectOtp->execute();
            $otpRecord = $selectOtp->get_result()->fetch_assoc();
            $selectOtp->close();
            if (!$otpRecord || (int)$otpRecord['attempt_count'] >= 5) {
                $conn->commit();
                bk_json(['error' => 'The one-time code is invalid or expired. Request a new one and try again.'], 422);
            }

            $validOtp = $otpRecord['customer_id'] !== null &&
                hash_equals((string)$otpRecord['otp_hash'], $expectedOtpHash);
            if (!$validOtp) {
                $recordId = (int)$otpRecord['id'];
                $failedAttempt = $conn->prepare(
                    'UPDATE bk_password_reset_otps
                     SET consumed_at_utc = IF(attempt_count >= 4, UTC_TIMESTAMP(6), consumed_at_utc),
                         attempt_count = attempt_count + 1
                     WHERE id = ?'
                );
                $failedAttempt->bind_param('i', $recordId);
                $failedAttempt->execute();
                $failedAttempt->close();
                $conn->commit();
                bk_json(['error' => 'The one-time code is invalid or expired. Request a new one and try again.'], 422);
            }

            $customerId = (string)$otpRecord['customer_id'];
            $customerQuery = $conn->prepare(
                'SELECT c.customer_id, c.email, c.full_name, c.created_at_utc, COALESCE(u.phone, \'\') AS phone
                 FROM bk_customer_accounts c
                 LEFT JOIN bk_users u ON u.id = c.customer_id
                 WHERE c.customer_id = ? AND c.active = 1 LIMIT 1'
            );
            $customerQuery->bind_param('s', $customerId);
            $customerQuery->execute();
            $customer = $customerQuery->get_result()->fetch_assoc();
            $customerQuery->close();
            if (!$customer) {
                $recordId = (int)$otpRecord['id'];
                $consumeOtp = $conn->prepare(
                    'UPDATE bk_password_reset_otps SET consumed_at_utc = UTC_TIMESTAMP(6) WHERE id = ?'
                );
                $consumeOtp->bind_param('i', $recordId);
                $consumeOtp->execute();
                $consumeOtp->close();
                $conn->commit();
                bk_json(['error' => 'The one-time code is invalid or expired. Request a new one and try again.'], 422);
            }

            $passwordHash = password_hash($newPassword, PASSWORD_DEFAULT);
            $updateCustomer = $conn->prepare(
                'UPDATE bk_customer_accounts SET password_hash = ? WHERE customer_id = ? AND active = 1'
            );
            $updateCustomer->bind_param('ss', $passwordHash, $customerId);
            $updateCustomer->execute();
            $updateCustomer->close();
            $updateLegacy = $conn->prepare(
                "UPDATE bk_users SET password_hash = ? WHERE id = ? AND role = 'customer'"
            );
            $updateLegacy->bind_param('ss', $passwordHash, $customerId);
            $updateLegacy->execute();
            $updateLegacy->close();
            $recordId = (int)$otpRecord['id'];
            $consumeOtp = $conn->prepare(
                'UPDATE bk_password_reset_otps SET consumed_at_utc = UTC_TIMESTAMP(6) WHERE id = ?'
            );
            $consumeOtp->bind_param('i', $recordId);
            $consumeOtp->execute();
            $consumeOtp->close();
            $conn->commit();
        } catch (Throwable $error) {
            $conn->rollback();
            throw $error;
        }

        bk_json([
            'reset' => true,
            'account' => [
                'id' => $customer['customer_id'],
                'name' => $customer['full_name'],
                'email' => $customer['email'],
                'phone' => $customer['phone'],
                'createdAt' => $customer['created_at_utc'],
            ],
        ]);
    }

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
    error_log('Authentication service error: ' . $error->getMessage());
    bk_json(['error' => 'Authentication service is unavailable.'], 500);
}