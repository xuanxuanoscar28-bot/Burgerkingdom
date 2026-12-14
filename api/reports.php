<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/report_service.php';

function bk_report_date_range(string $startDate, string $endDate): string
{
    if (!bk_valid_date($startDate) || !bk_valid_date($endDate) || $startDate > $endDate) {
        bk_json(['error' => 'Choose a valid date range with the start on or before the end.'], 422);
    }
    if ($startDate > bk_business_date() || $endDate > bk_business_date()) {
        bk_json(['error' => 'Future dates cannot be used for historical sales reports.'], 422);
    }
    return (new DateTimeImmutable($endDate))->modify('+1 day')->format('Y-m-d');
}

function bk_average_order_value(float $paidSales, int $paidOrders): float
{
    return $paidOrders > 0 ? round($paidSales / $paidOrders, 2) : 0.0;
}

function bk_report_items(mysqli $conn, string $type, int $id): array
{
    if ($type === 'daily') {
        $statement = $conn->prepare(
            'SELECT item_id, item_name, quantity, item_sales
             FROM bk_daily_report_items WHERE daily_report_id = ? ORDER BY quantity DESC, item_name ASC'
        );
    } else {
        throw new InvalidArgumentException('Unsupported report type.');
    }
    $statement->bind_param('i', $id);
    $statement->execute();
    $result = $statement->get_result();
    $items = [];
    while ($row = $result->fetch_assoc()) {
        $items[] = [
            'itemId' => $row['item_id'],
            'name' => $row['item_name'],
            'quantity' => (int)$row['quantity'],
            'sales' => (float)$row['item_sales'],
        ];
    }
    $statement->close();
    return $items;
}

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        $staff = bk_require_staff($conn);
        $action = (string)($_GET['action'] ?? '');
        $generatedDates = bk_generate_missing_daily_reports($conn);

        if ($action === 'today') {
            $today = bk_business_date();
            $tomorrow = (new DateTimeImmutable($today))->modify('+1 day')->format('Y-m-d');
            $summary = bk_report_summary($conn, $today, $tomorrow, 'today');
            bk_json(['today' => $today, 'summary' => $summary, 'generatedDates' => $generatedDates]);
        }

        if ($action === 'summary') {
            $startDate = (string)($_GET['startDate'] ?? '');
            $endDate = (string)($_GET['endDate'] ?? '');
            $period = (string)($_GET['period'] ?? 'custom');
            $endExclusive = bk_report_date_range($startDate, $endDate);
            bk_json(['summary' => bk_report_summary($conn, $startDate, $endExclusive, $period)]);
        }

        if ($action === 'history') {
            $reports = [];
            $daily = $conn->query(
                'SELECT id, business_date, report_name, paid_sales, paid_orders, items_sold, generated_at_utc
                 FROM bk_daily_reports ORDER BY business_date DESC'
            );
            while ($row = $daily->fetch_assoc()) {
                $reports[] = [
                    'id' => (int)$row['id'],
                    'type' => 'daily',
                    'name' => $row['report_name'],
                    'startDate' => $row['business_date'],
                    'endDate' => $row['business_date'],
                    'savedAt' => (new DateTimeImmutable($row['generated_at_utc'], new DateTimeZone('UTC')))->format(DateTimeInterface::ATOM),
                    'paidSales' => (float)$row['paid_sales'],
                    'paidOrders' => (int)$row['paid_orders'],
                    'averageOrderValue' => bk_average_order_value((float)$row['paid_sales'], (int)$row['paid_orders']),
                    'itemsSold' => (int)$row['items_sold'],
                    'readOnly' => true,
                ];
            }
            $custom = $conn->query(
                'SELECT id, report_name, note, start_date, end_date, paid_sales, paid_orders, items_sold, created_at_utc,
                        status
                 FROM bk_custom_reports WHERE deleted_at IS NULL ORDER BY created_at_utc DESC'
            );
            while ($row = $custom->fetch_assoc()) {
                $reports[] = [
                    'id' => (int)$row['id'],
                    'type' => 'custom',
                    'name' => $row['report_name'],
                    'note' => $row['note'],
                    'startDate' => $row['start_date'],
                    'endDate' => $row['end_date'],
                    'savedAt' => (new DateTimeImmutable($row['created_at_utc'], new DateTimeZone('UTC')))->format(DateTimeInterface::ATOM),
                    'paidSales' => (float)$row['paid_sales'],
                    'paidOrders' => (int)$row['paid_orders'],
                    'averageOrderValue' => bk_average_order_value((float)$row['paid_sales'], (int)$row['paid_orders']),
                    'itemsSold' => (int)$row['items_sold'],
                    'status' => $row['status'] ?? 'Draft',
                    'readOnly' => false,
                ];
            }
            usort($reports, static function (array $a, array $b): int {
                return strcmp($b['startDate'] . $b['savedAt'], $a['startDate'] . $a['savedAt']);
            });
            bk_json(['reports' => $reports, 'generatedDates' => $generatedDates]);
        }

        if ($action === 'view') {
            $type = (string)($_GET['type'] ?? '');
            $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
            if ($id === false || $id < 1 || !in_array($type, ['daily', 'custom'], true)) {
                bk_json(['error' => 'Saved report was not found.'], 404);
            }
            if ($type === 'daily') {
                $statement = $conn->prepare(
                    'SELECT id, report_name, business_date, paid_sales, paid_orders, items_sold, generated_at_utc
                     FROM bk_daily_reports WHERE id = ? LIMIT 1'
                );
            } else {
                $statement = $conn->prepare(
                    'SELECT id, report_name, note, start_date, end_date, paid_sales, paid_orders, items_sold,
                            best_selling_items_json, created_at_utc, status
                     FROM bk_custom_reports WHERE id = ? AND deleted_at IS NULL LIMIT 1'
                );
            }
            $statement->bind_param('i', $id);
            $statement->execute();
            $row = $statement->get_result()->fetch_assoc();
            $statement->close();
            if (!$row) {
                bk_json(['error' => 'Saved report was not found.'], 404);
            }
            if ($type === 'daily') {
                $startDate = $row['business_date'];
                $endDate = $row['business_date'];
                $savedAt = (new DateTimeImmutable($row['generated_at_utc'], new DateTimeZone('UTC')))->format(DateTimeInterface::ATOM);
                $items = bk_report_items($conn, 'daily', $id);
                $note = '';
            } else {
                $startDate = $row['start_date'];
                $endDate = $row['end_date'];
                $savedAt = (new DateTimeImmutable($row['created_at_utc'], new DateTimeZone('UTC')))->format(DateTimeInterface::ATOM);
                $items = json_decode($row['best_selling_items_json'], true);
                if (!is_array($items)) {
                    throw new RuntimeException('Saved report item data is invalid.');
                }
                $note = $row['note'];
            }
            bk_json(['report' => [
                'id' => (int)$row['id'],
                'type' => $type,
                'name' => $row['report_name'],
                'note' => $note,
                'startDate' => $startDate,
                'endDate' => $endDate,
                'savedAt' => $savedAt,
                'paidSales' => (float)$row['paid_sales'],
                'paidOrders' => (int)$row['paid_orders'],
                'averageOrderValue' => bk_average_order_value((float)$row['paid_sales'], (int)$row['paid_orders']),
                'itemsSold' => (int)$row['items_sold'],
                'items' => $items,
                'status' => $row['status'] ?? 'Draft',
                'readOnly' => $type === 'daily',
            ]]);
        }
        bk_json(['error' => 'Unknown report action.'], 400);
    }

    if ($method !== 'POST') {
        bk_json(['error' => 'Method not allowed.'], 405);
    }
    $data = bk_request_data();
    $action = (string)($data['action'] ?? '');
    $staff = bk_require_staff($conn, true);

    if ($action === 'create') {
        $name = trim((string)($data['name'] ?? ''));
        $note = trim((string)($data['note'] ?? ''));
        $startDate = (string)($data['startDate'] ?? '');
        $endDate = (string)($data['endDate'] ?? '');
        if ($name === '' || mb_strlen($name) > 120 || mb_strlen($note) > 1000) {
            bk_json(['error' => 'Enter a report name of up to 120 characters and a note of up to 1,000 characters.'], 422);
        }
        $endExclusive = bk_report_date_range($startDate, $endDate);
        $snapshot = bk_report_summary($conn, $startDate, $endExclusive);
        $itemsJson = json_encode($snapshot['items'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $paidSales = number_format($snapshot['paidSales'], 2, '.', '');
        $paidOrders = $snapshot['paidOrders'];
        $itemsSold = $snapshot['itemsSold'];
        $staffId = (string)$staff['staff_id'];
        $insert = $conn->prepare(
            'INSERT INTO bk_custom_reports
                (report_name, note, start_date, end_date, paid_sales, paid_orders, items_sold,
                 best_selling_items_json, created_by_staff_id, created_at_utc, updated_at_utc)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $insert->bind_param(
            'ssssdiissss',
            $name,
            $note,
            $startDate,
            $endDate,
            $paidSales,
            $paidOrders,
            $itemsSold,
            $itemsJson,
            $staffId,
            $now,
            $now
        );
        $insert->execute();
        $id = (int)$conn->insert_id;
        $insert->close();
        bk_json(['id' => $id, 'created' => true], 201);
    }

    if ($action === 'update') {
        if (($data['type'] ?? '') !== 'custom') {
            bk_json(['error' => 'Only custom reports can be edited.'], 403);
        }
        $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT);
        $name = trim((string)($data['name'] ?? ''));
        $note = trim((string)($data['note'] ?? ''));
        $requestedStatus = (string)($data['status'] ?? '');
        $startDateUpdate = (string)($data['startDate'] ?? '');
        $endDateUpdate = (string)($data['endDate'] ?? '');
        if ($id === false || $id < 1 || $name === '' || mb_strlen($name) > 120 || mb_strlen($note) > 1000) {
            bk_json(['error' => 'Report details are invalid.'], 422);
        }
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $existing = $conn->prepare('SELECT status, deleted_at FROM bk_custom_reports WHERE id = ? LIMIT 1');
        $existing->bind_param('i', $id);
        $existing->execute();
        $existingRow = $existing->get_result()->fetch_assoc();
        $existing->close();
        if (!$existingRow || $existingRow['deleted_at'] !== null) {
            bk_json(['error' => 'Custom report was not found.'], 404);
        }
        $currentStatus = (string)$existingRow['status'];
        $newStatus = $requestedStatus !== '' ? $requestedStatus : $currentStatus;
        if (!in_array($newStatus, ['Draft', 'Finalised', 'Archived'], true)) {
            bk_json(['error' => 'Report status is invalid.'], 422);
        }
        if ($currentStatus === 'Archived') {
            bk_json(['error' => 'Archived reports cannot be modified.'], 403);
        }
        if ($currentStatus === 'Finalised' && $requestedStatus !== 'Archived') {
            bk_json(['error' => 'Finalised reports cannot be modified.'], 403);
        }
        if ($newStatus === 'Archived' && $currentStatus !== 'Finalised') {
            bk_json(['error' => 'Only finalised reports may be archived.'], 422);
        }
        $update = $conn->prepare(
            'UPDATE bk_custom_reports SET report_name = ?, note = ?, status = ?, updated_at_utc = ? WHERE id = ? AND deleted_at IS NULL'
        );
        $update->bind_param('ssssi', $name, $note, $newStatus, $now, $id);
        $update->execute();
        $update->close();
        bk_json(['updated' => true]);
    }

    if ($action === 'delete') {
        if (($data['type'] ?? '') !== 'custom') {
            bk_json(['error' => 'Only custom reports can be deleted.'], 403);
        }
        $id = filter_var($data['id'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 1) {
            bk_json(['error' => 'Custom report id is invalid.'], 422);
        }
        $reason = trim((string)($data['reason'] ?? ''));
        $allowedReasons = ['Duplicate Report', 'Incorrect Date Range', 'Test Report', 'Unnecessary Draft Report'];
        if (!in_array($reason, $allowedReasons, true)) {
            bk_json(['error' => 'Please select a valid deletion reason.'], 422);
        }
        $existing = $conn->prepare('SELECT status, deleted_at FROM bk_custom_reports WHERE id = ? LIMIT 1');
        $existing->bind_param('i', $id);
        $existing->execute();
        $existingRow = $existing->get_result()->fetch_assoc();
        $existing->close();
        if (!$existingRow || $existingRow['deleted_at'] !== null) {
            bk_json(['error' => 'Custom report was not found. Automatic daily reports cannot be deleted.'], 404);
        }
        if (($existingRow['status'] ?? 'Draft') !== 'Draft') {
            bk_json(['error' => 'Finalised and archived reports are protected from deletion.'], 403);
        }
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $staffId = (string)$staff['staff_id'];
        $delete = $conn->prepare(
            'UPDATE bk_custom_reports SET deleted_at = ?, deleted_by_staff_id = ?, deletion_reason = ?, updated_at_utc = ? WHERE id = ? AND deleted_at IS NULL'
        );
        $delete->bind_param('ssssi', $now, $staffId, $reason, $now, $id);
        $delete->execute();
        $delete->close();
        bk_json(['deleted' => true]);
    }

    bk_json(['error' => 'Unknown report action.'], 400);
} catch (InvalidArgumentException $error) {
    bk_json(['error' => $error->getMessage()], 422);
} catch (Throwable $error) {
    error_log('Sales report API error: ' . $error->getMessage());
    bk_json(['error' => 'Sales report service is unavailable.'], 500);
}
