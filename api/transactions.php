<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';

function bk_money_cents($value): int
{
    if (!is_numeric($value)) {
        throw new InvalidArgumentException('Order totals must be numeric.');
    }
    $number = (float)$value;
    if (!is_finite($number) || $number < 0 || $number > 999999999) {
        throw new InvalidArgumentException('Order totals are outside the allowed range.');
    }
    return (int)round($number * 100);
}

function bk_transaction_response(mysqli $conn, string $key): array
{
    $query = $conn->prepare(
        'SELECT o.id AS order_id, o.order_number, p.id AS payment_id, p.invoice_id, p.amount, p.status
         FROM bk_orders o INNER JOIN bk_payments p ON p.order_id = o.id
         WHERE o.idempotency_key = ? LIMIT 1'
    );
    $query->bind_param('s', $key);
    $query->execute();
    $row = $query->get_result()->fetch_assoc();
    $query->close();
    if (!$row) {
        throw new RuntimeException('The transaction was not found after saving.');
    }
    return [
        'order' => [
            'id' => 'DB-ORD-' . $row['order_id'],
            'clientOrderId' => $row['order_number'],
            'transactionKey' => $key,
        ],
        'payment' => [
            'id' => 'DB-PAY-' . $row['payment_id'],
            'invoiceId' => $row['invoice_id'],
            'amount' => (float)$row['amount'],
            'status' => $row['status'],
        ],
    ];
}

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        $staff = bk_require_staff($conn);
        $action = $_GET['action'] ?? '';
        if ($action !== 'recent') {
            bk_json(['error' => 'Unknown transaction action.'], 400);
        }

        $orders = $conn->query(
            'SELECT o.id, o.idempotency_key, o.order_number, o.customer_name, o.total_cents,
                    o.created_at, p.status AS payment_status, p.amount
             FROM bk_orders o
             INNER JOIN bk_payments p ON p.order_id = o.id
             ORDER BY o.id DESC LIMIT 12'
        )->fetch_all(MYSQLI_ASSOC);
        $itemQuery = $conn->prepare(
            'SELECT product_id, product_name, quantity, unit_price_cents
             FROM bk_order_items WHERE order_id = ? ORDER BY id ASC'
        );
        foreach ($orders as &$order) {
            $orderId = (int)$order['id'];
            $itemQuery->bind_param('i', $orderId);
            $itemQuery->execute();
            $lines = $itemQuery->get_result()->fetch_all(MYSQLI_ASSOC);
            $order['id'] = 'DB-ORD-' . $order['id'];
            $order['databaseId'] = $orderId;
            $order['transactionKey'] = $order['idempotency_key'];
            $order['clientOrderId'] = $order['order_number'];
            $order['createdAt'] = (new DateTimeImmutable($order['created_at'], new DateTimeZone('UTC')))->format(DateTimeInterface::ATOM);
            $order['total'] = (int)$order['total_cents'] / 100;
            $order['paymentStatus'] = $order['payment_status'];
            $order['lines'] = array_map(static function (array $line): array {
                return [
                    'itemId' => $line['product_id'],
                    'name' => $line['product_name'],
                    'qty' => (int)$line['quantity'],
                    'unitPrice' => (int)$line['unit_price_cents'] / 100,
                ];
            }, $lines);
            unset($order['idempotency_key'], $order['order_number'], $order['created_at'], $order['total_cents'], $order['payment_status'], $order['amount']);
        }
        unset($order);
        $itemQuery->close();
        bk_json(['orders' => $orders]);
    }

    if ($method !== 'POST') {
        bk_json(['error' => 'Method not allowed.'], 405);
    }
    $data = bk_request_data();
    $action = (string)($data['action'] ?? '');

    if ($action === 'create') {
        $customer = bk_require_customer($conn, true);
        $key = strtolower(trim((string)($data['transactionKey'] ?? '')));
        $order = $data['order'] ?? null;
        $payment = $data['payment'] ?? null;
        if (!preg_match('/^[a-f0-9-]{36}$/', $key) || !is_array($order) || !is_array($payment)) {
            bk_json(['error' => 'Checkout transaction data is invalid.'], 422);
        }
        if ((string)($order['userId'] ?? '') !== $customer['account_id']) {
            bk_json(['error' => 'This customer session does not match the order.'], 403);
        }
        $clientOrderId = trim((string)($order['id'] ?? ''));
        $orderType = (string)($order['orderType'] ?? '');
        $paymentMethod = (string)($payment['method'] ?? '');
        $lines = $order['lines'] ?? null;
        if ($clientOrderId === '' || !in_array($orderType, ['DINE_IN', 'TAKEAWAY', 'DELIVERY'], true) ||
            !in_array($paymentMethod, ['CARD', 'EWALLET'], true) || !is_array($lines) || count($lines) < 1 || count($lines) > 100) {
            bk_json(['error' => 'Order details are incomplete or invalid.'], 422);
        }
        $tableNumberInput = $order['table'] ?? null;
        if (($orderType === 'DINE_IN' && (!is_numeric($tableNumberInput) || (int)$tableNumberInput < 1 || (int)$tableNumberInput > 30)) ||
            ($orderType !== 'DINE_IN' && $tableNumberInput !== null)) {
            bk_json(['error' => 'Order table details are invalid.'], 422);
        }
        if (($payment['status'] ?? '') !== 'PAID') {
            bk_json(['error' => 'The simulated checkout payment must be completed before saving.'], 422);
        }
        $totalCents = bk_money_cents($order['total'] ?? null);
        if (bk_money_cents($payment['amount'] ?? null) !== $totalCents) {
            bk_json(['error' => 'Payment amount does not match the order total.'], 422);
        }

        $subtotalCents = bk_money_cents($order['subtotal'] ?? $order['total'] ?? null);
        $discountCents = bk_money_cents($order['discount'] ?? 0);
        if ($subtotalCents - $discountCents !== $totalCents) {
            bk_json(['error' => 'Order subtotal, discount, and total do not balance.'], 422);
        }
        $normalizedLines = [];
        foreach ($lines as $line) {
            if (!is_array($line)) {
                bk_json(['error' => 'An order item is invalid.'], 422);
            }
            $itemId = trim((string)($line['itemId'] ?? ''));
            $itemName = trim((string)($line['name'] ?? ''));
            $quantity = filter_var($line['qty'] ?? null, FILTER_VALIDATE_INT);
            if ($itemId === '' || $itemName === '' || strlen($itemId) > 64 || strlen($itemName) > 160 ||
                $quantity === false || $quantity < 1 || $quantity > 999) {
                bk_json(['error' => 'An order item is invalid.'], 422);
            }
            $unitCents = bk_money_cents($line['unitPrice'] ?? 0);
            $addons = $line['addons'] ?? [];
            if (!is_array($addons)) {
                bk_json(['error' => 'Order add-ons are invalid.'], 422);
            }
            $normalizedLines[] = [
                'itemId' => $itemId,
                'name' => $itemName,
                'quantity' => $quantity,
                'unitPriceCents' => $unitCents,
                'lineTotalCents' => $unitCents * $quantity,
                'addons' => json_encode($addons, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            ];
        }

        $requestHash = hash('sha256', json_encode(
            ['order' => $order, 'payment' => $payment],
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR
        ));
        $existing = $conn->prepare('SELECT request_hash FROM bk_orders WHERE idempotency_key = ? LIMIT 1');
        $existing->bind_param('s', $key);
        $existing->execute();
        $existingRow = $existing->get_result()->fetch_assoc();
        $existing->close();
        if ($existingRow) {
            if (!hash_equals($existingRow['request_hash'], $requestHash)) {
                bk_json(['error' => 'This checkout key was already used for a different order.'], 409);
            }
            bk_json(bk_transaction_response($conn, $key));
        }

        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $subtotal = $subtotalCents;
        $discount = $discountCents;
        $total = $totalCents;
        $paymentAmount = number_format($totalCents / 100, 2, '.', '');
        $tableNumber = $orderType === 'DINE_IN' ? (int)$tableNumberInput : null;
        $phone = trim((string)($order['phone'] ?? ''));
        $notes = trim((string)($order['notes'] ?? ''));
        $invoiceId = 'INV-' . strtoupper(substr(str_replace('-', '', $key), 0, 20));
        $paymentStatus = 'PAID';
        $orderStatus = 'PREPARING';
        $pointsAwarded = max(0, (int)($order['pointsEarned'] ?? 0));
        $promoCodesJson = json_encode($order['promoCodes'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $promoIdsJson = json_encode($order['promoIds'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $discountsJson = json_encode($order['discounts'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $voucherIdsJson = json_encode($order['freebies'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $conn->begin_transaction();
        try {
            $insertOrder = $conn->prepare(
                'INSERT INTO bk_orders
                    (order_number, user_id, customer_name, phone, order_type, table_number, notes,
                     subtotal_cents, discount_cents, total_cents, promo_codes_json, promo_ids_json,
                     discounts_json, voucher_ids_json, payment_method, payment_status, payment_reference,
                     order_status, idempotency_key, request_hash, points_awarded, created_at, paid_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $customerName = (string)$customer['full_name'];
            $customerId = (string)$customer['account_id'];
            $insertOrder->bind_param(
                'sssssisiiissssssssssisss',
                $clientOrderId,
                $customerId,
                $customerName,
                $phone,
                $orderType,
                $tableNumber,
                $notes,
                $subtotal,
                $discount,
                $total,
                $promoCodesJson,
                $promoIdsJson,
                $discountsJson,
                $voucherIdsJson,
                $paymentMethod,
                $paymentStatus,
                $invoiceId,
                $orderStatus,
                $key,
                $requestHash,
                $pointsAwarded,
                $now,
                $now,
                $now
            );
            $insertOrder->execute();
            $orderDatabaseId = (int)$conn->insert_id;
            $insertOrder->close();

            $insertItem = $conn->prepare(
                'INSERT INTO bk_order_items
                    (order_id, product_id, product_name, unit_price_cents, quantity, addons_json, line_total_cents)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($normalizedLines as $line) {
                $insertItem->bind_param(
                    'issiisi',
                    $orderDatabaseId,
                    $line['itemId'],
                    $line['name'],
                    $line['unitPriceCents'],
                    $line['quantity'],
                    $line['addons'],
                    $line['lineTotalCents']
                );
                $insertItem->execute();
            }
            $insertItem->close();

            $status = 'PAID';
            $insertPayment = $conn->prepare(
                'INSERT INTO bk_payments
                    (order_id, invoice_id, amount, status, payment_method, paid_at_utc, created_at_utc, updated_at_utc)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
            );
            $insertPayment->bind_param(
                'isssssss',
                $orderDatabaseId,
                $invoiceId,
                $paymentAmount,
                $status,
                $paymentMethod,
                $now,
                $now,
                $now
            );
            $insertPayment->execute();
            $insertPayment->close();
            $conn->commit();
        } catch (Throwable $error) {
            $conn->rollback();
            if ($error instanceof mysqli_sql_exception && (int)$error->getCode() === 1062) {
                bk_json(bk_transaction_response($conn, $key));
            }
            throw $error;
        }
        bk_json(bk_transaction_response($conn, $key), 201);
    }

    if ($action === 'updatePayment') {
        bk_require_staff($conn, true);
        $paymentId = filter_var($data['paymentId'] ?? null, FILTER_VALIDATE_INT);
        $status = (string)($data['status'] ?? '');
        if ($paymentId === false || !in_array($status, ['PENDING', 'PAID', 'REFUNDED', 'VOID'], true)) {
            bk_json(['error' => 'Payment update is invalid.'], 422);
        }
        $select = $conn->prepare('SELECT status, paid_at_utc FROM bk_payments WHERE id = ? FOR UPDATE');
        $select->bind_param('i', $paymentId);
        $conn->begin_transaction();
        $select->execute();
        $current = $select->get_result()->fetch_assoc();
        $select->close();
        if (!$current) {
            $conn->rollback();
            bk_json(['error' => 'Payment was not found.'], 404);
        }
        if ($current['status'] === 'VOID' || ($status === 'VOID' && in_array($current['status'], ['PAID', 'REFUNDED'], true))) {
            $conn->rollback();
            bk_json(['error' => 'This payment cannot be changed to the selected status.'], 409);
        }
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $paidAt = $status === 'PAID' && $current['status'] !== 'PAID'
            ? $now
            : $current['paid_at_utc'];
        $update = $conn->prepare(
            'UPDATE bk_payments SET status = ?, updated_at_utc = ?, paid_at_utc = ? WHERE id = ?'
        );
        $update->bind_param('sssi', $status, $now, $paidAt, $paymentId);
        $update->execute();
        $update->close();
        $conn->commit();
        bk_json(['updated' => true, 'status' => $status]);
    }

    bk_json(['error' => 'Unknown transaction action.'], 400);
} catch (InvalidArgumentException $error) {
    bk_json(['error' => $error->getMessage()], 422);
} catch (Throwable $error) {
    error_log('Transaction API error: ' . $error->getMessage());
    bk_json(['error' => 'Transaction service is unavailable.'], 500);
}
