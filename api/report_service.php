<?php
declare(strict_types=1);

function bk_item_category(string $itemId, string $itemName): string
{
    $name = strtolower($itemName);
    if (stripos($name, 'fries') !== false || stripos($name, 'onion ring') !== false ||
        stripos($name, 'nugget') !== false || stripos($name, 'side') !== false ||
        stripos($name, 'candy') !== false || stripos($name, 'cookie') !== false ||
        stripos($name, 'waffle') !== false) {
        return 'Ala Carte & Sides';
    }
    if (stripos($name, 'cola') !== false || stripos($name, 'tea') !== false ||
        stripos($name, 'milkshake') !== false || stripos($name, 'coffee') !== false ||
        stripos($name, 'juice') !== false || stripos($name, 'drink') !== false ||
        stripos($name, 'dessert') !== false || stripos($name, 'cake') !== false ||
        stripos($name, 'sundae') !== false) {
        return 'Drinks & Desserts';
    }
    if (stripos($name, 'shirt') !== false || stripos($name, 'tote') !== false ||
        stripos($name, 'merch') !== false || stripos($name, 'cap') !== false ||
        stripos($name, 'mug') !== false) {
        return 'Merchandise';
    }
    return 'Burger';
}

function bk_report_summary(mysqli $conn, string $startDate, string $endExclusiveDate, string $period = 'custom'): array
{
    [$startUtc, $endUtc] = bk_utc_bounds($startDate, $endExclusiveDate);
    $summary = $conn->prepare(
        'SELECT COUNT(DISTINCT order_id) AS paid_orders, COALESCE(SUM(amount), 0) AS paid_sales
         FROM bk_payments
         WHERE status = "PAID" AND paid_at_utc >= ? AND paid_at_utc < ?'
    );
    $summary->bind_param('ss', $startUtc, $endUtc);
    $summary->execute();
    $totals = $summary->get_result()->fetch_assoc();
    $summary->close();

    $itemsQuery = $conn->prepare(
        'SELECT i.product_id AS item_id, i.product_name AS item_name, SUM(i.quantity) AS quantity,
                ROUND(SUM(i.line_total_cents) / 100, 2) AS item_sales
         FROM bk_order_items i
         INNER JOIN bk_payments p ON p.order_id = i.order_id
         WHERE p.status = "PAID" AND p.paid_at_utc >= ? AND p.paid_at_utc < ?
         GROUP BY i.product_id, i.product_name
         ORDER BY quantity DESC, i.product_name ASC'
    );
    $itemsQuery->bind_param('ss', $startUtc, $endUtc);
    $itemsQuery->execute();
    $itemsResult = $itemsQuery->get_result();
    $items = [];
    $itemsSold = 0;
    while ($row = $itemsResult->fetch_assoc()) {
        $row['quantity'] = (int)$row['quantity'];
        $row['item_sales'] = (float)$row['item_sales'];
        $row['category'] = bk_item_category((string)$row['item_id'], (string)$row['item_name']);
        $row['quantity_share'] = 0.0;
        $itemsSold += $row['quantity'];
        $items[] = $row;
    }
    $itemsQuery->close();
    if ($itemsSold > 0) {
        foreach ($items as &$item) {
            $item['quantity_share'] = round(((int)$item['quantity'] / $itemsSold) * 100, 2);
        }
        unset($item);
    }

    return [
        'startDate' => $startDate,
        'endDate' => (new DateTimeImmutable($endExclusiveDate))->modify('-1 day')->format('Y-m-d'),
        'paidSales' => (float)$totals['paid_sales'],
        'paidOrders' => (int)$totals['paid_orders'],
        'averageOrderValue' => (int)$totals['paid_orders'] > 0
            ? round((float)$totals['paid_sales'] / (int)$totals['paid_orders'], 2)
            : 0.0,
        'itemsSold' => $itemsSold,
        'items' => $items,
        'chart' => bk_sales_chart($conn, $startDate, $endExclusiveDate, $period),
    ];
}

function bk_sales_chart(mysqli $conn, string $startDate, string $endExclusiveDate, string $period): array
{
    [$startUtc, $endUtc] = bk_utc_bounds($startDate, $endExclusiveDate);
    $start = new DateTimeImmutable($startDate, new DateTimeZone('Asia/Kuala_Lumpur'));
    $end = (new DateTimeImmutable($endExclusiveDate, new DateTimeZone('Asia/Kuala_Lumpur')))->modify('-1 day');
    $spanDays = (int)$start->diff($end)->format('%a') + 1;

    if ($period === 'today') {
        $buckets = [];
        for ($hour = 0; $hour < 24; $hour++) {
            $buckets[sprintf('%02d:00', $hour)] = 0.0;
        }
        $query = $conn->prepare(
            'SELECT HOUR(CONVERT_TZ(paid_at_utc, "+00:00", "+08:00")) AS bucket,
                    COALESCE(SUM(amount), 0) AS sales
             FROM bk_payments
             WHERE status = "PAID" AND paid_at_utc >= ? AND paid_at_utc < ?
             GROUP BY bucket'
        );
        $query->bind_param('ss', $startUtc, $endUtc);
        $query->execute();
        $rows = $query->get_result();
        while ($row = $rows->fetch_assoc()) {
            $key = sprintf('%02d:00', (int)$row['bucket']);
            $buckets[$key] = (float)$row['sales'];
        }
        $query->close();
        return array_map(static fn(string $label, float $sales): array => ['label' => $label, 'sales' => $sales], array_keys($buckets), array_values($buckets));
    }

    if ($period === 'all' || $spanDays > 92) {
        $buckets = [];
        $cursor = $start->modify('first day of this month');
        while ($cursor <= $end) {
            $buckets[$cursor->format('Y-m')] = 0.0;
            $cursor = $cursor->modify('+1 month');
        }
        $query = $conn->prepare(
            'SELECT DATE_FORMAT(CONVERT_TZ(paid_at_utc, "+00:00", "+08:00"), "%Y-%m") AS bucket,
                    COALESCE(SUM(amount), 0) AS sales
             FROM bk_payments
             WHERE status = "PAID" AND paid_at_utc >= ? AND paid_at_utc < ?
             GROUP BY bucket'
        );
        $query->bind_param('ss', $startUtc, $endUtc);
        $query->execute();
        $rows = $query->get_result();
        while ($row = $rows->fetch_assoc()) $buckets[$row['bucket']] = (float)$row['sales'];
        $query->close();
        return array_map(static fn(string $label, float $sales): array => ['label' => $label, 'sales' => $sales], array_keys($buckets), array_values($buckets));
    }

    $buckets = [];
    $cursor = $start;
    while ($cursor <= $end) {
        $buckets[$cursor->format('Y-m-d')] = 0.0;
        $cursor = $cursor->modify('+1 day');
    }
    $query = $conn->prepare(
        'SELECT DATE(CONVERT_TZ(paid_at_utc, "+00:00", "+08:00")) AS bucket,
                COALESCE(SUM(amount), 0) AS sales
         FROM bk_payments
         WHERE status = "PAID" AND paid_at_utc >= ? AND paid_at_utc < ?
         GROUP BY bucket'
    );
    $query->bind_param('ss', $startUtc, $endUtc);
    $query->execute();
    $rows = $query->get_result();
    while ($row = $rows->fetch_assoc()) $buckets[$row['bucket']] = (float)$row['sales'];
    $query->close();
    return array_map(static fn(string $label, float $sales): array => ['label' => $label, 'sales' => $sales], array_keys($buckets), array_values($buckets));
}

function bk_valid_date(string $value): bool
{
    $date = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    return $date !== false && $date->format('Y-m-d') === $value;
}

function bk_generate_missing_daily_reports(mysqli $conn): array
{
    $lock = $conn->query("SELECT GET_LOCK('burger_kingdom_daily_reports', 10) AS acquired")->fetch_assoc();
    if (!$lock || (int)$lock['acquired'] !== 1) {
        throw new RuntimeException('Could not acquire the daily report generation lock.');
    }

    $generated = [];
    try {
        $conn->begin_transaction();
        $state = $conn->query(
            'SELECT first_business_date, last_generated_date
             FROM bk_daily_report_state WHERE singleton_id = 1 FOR UPDATE'
        )->fetch_assoc();
        if (!$state) {
            throw new RuntimeException('Daily report state is missing. Run api/setup.php first.');
        }

        $timezone = new DateTimeZone('Asia/Kuala_Lumpur');
        $firstDate = new DateTimeImmutable($state['first_business_date'], $timezone);
        $nextDate = (new DateTimeImmutable($state['last_generated_date'], $timezone))->modify('+1 day');
        $yesterday = (new DateTimeImmutable('today', $timezone))->modify('-1 day');
        if ($nextDate < $firstDate) {
            $nextDate = $firstDate;
        }

        $insertReport = $conn->prepare(
            'INSERT INTO bk_daily_reports
                (business_date, report_name, paid_sales, paid_orders, items_sold, generated_at_utc)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id)'
        );
        $insertItem = $conn->prepare(
            'INSERT INTO bk_daily_report_items
                (daily_report_id, item_id, item_name, quantity, item_sales)
             VALUES (?, ?, ?, ?, ?)'
        );
        $updateState = $conn->prepare(
            'UPDATE bk_daily_report_state SET last_generated_date = ? WHERE singleton_id = 1'
        );

        while ($nextDate <= $yesterday) {
            $date = $nextDate->format('Y-m-d');
            $endExclusive = $nextDate->modify('+1 day')->format('Y-m-d');
            $snapshot = bk_report_summary($conn, $date, $endExclusive);
            $name = 'Daily Sales Report – ' . $nextDate->format('d M Y');
            $generatedAt = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
            $paidSales = number_format($snapshot['paidSales'], 2, '.', '');
            $paidOrders = $snapshot['paidOrders'];
            $itemsSold = $snapshot['itemsSold'];
            $insertReport->bind_param('sssiis', $date, $name, $paidSales, $paidOrders, $itemsSold, $generatedAt);
            $insertReport->execute();
            $dailyReportId = (int)$conn->insert_id;
            if ($conn->affected_rows === 1 && $dailyReportId > 0) {
                foreach ($snapshot['items'] as $item) {
                    $itemId = (string)$item['item_id'];
                    $itemName = (string)$item['item_name'];
                    $quantity = (int)$item['quantity'];
                    $itemSales = number_format((float)$item['item_sales'], 2, '.', '');
                    $insertItem->bind_param('issis', $dailyReportId, $itemId, $itemName, $quantity, $itemSales);
                    $insertItem->execute();
                }
            }
            $updateState->bind_param('s', $date);
            $updateState->execute();
            $generated[] = $date;
            $nextDate = $nextDate->modify('+1 day');
        }

        $insertReport->close();
        $insertItem->close();
        $updateState->close();
        $conn->commit();
    } catch (Throwable $error) {
        $conn->rollback();
        throw $error;
    } finally {
        $conn->query("SELECT RELEASE_LOCK('burger_kingdom_daily_reports')");
    }
    return $generated;
}
