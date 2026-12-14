<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';

const BK_TASK_CATEGORIES = ['General Operations', 'Customer Feedback', 'Billing & Payment', 'Promotions & Offers', 'Sales Reports', 'Inventory', 'Others'];
const BK_TASK_PRIORITIES = ['Low', 'Medium', 'High'];
const BK_TASK_STATUSES = ['Pending', 'In Progress', 'Completed'];
const BK_DELETION_REASONS = ['Duplicate Task', 'Incorrect Task Information', 'Test Task', 'Cancelled Task', 'Task No Longer Required'];

function bk_task_now(): DateTimeImmutable
{
    return new DateTimeImmutable('now', new DateTimeZone('Asia/Kuala_Lumpur'));
}

function bk_task_datetime(string $date, ?string $time): DateTimeImmutable
{
    $time = $time && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time) ? $time . ':00' : '23:59:59';
    return new DateTimeImmutable($date . ' ' . $time, new DateTimeZone('Asia/Kuala_Lumpur'));
}

function bk_task_valid_date(string $value): bool
{
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) return false;
    $parsed = DateTimeImmutable::createFromFormat('!Y-m-d', $value);
    return $parsed !== false && $parsed->format('Y-m-d') === $value;
}

function bk_task_validate(array $data, bool $creating): array
{
    $errors = [];
    $title = trim((string)($data['taskTitle'] ?? ''));
    $description = trim((string)($data['description'] ?? ''));
    $category = (string)($data['category'] ?? '');
    $priority = (string)($data['priority'] ?? '');
    $status = (string)($data['status'] ?? 'Pending');
    $dueDate = (string)($data['dueDate'] ?? '');
    $dueTime = trim((string)($data['dueTime'] ?? ''));

    if ($title === '') $errors['taskTitle'] = 'Task title cannot be empty.';
    elseif (strlen($title) > 100) $errors['taskTitle'] = 'Task title must not exceed 100 characters.';
    if (strlen($description) > 500) $errors['description'] = 'Description must not exceed 500 characters.';
    if (!in_array($category, BK_TASK_CATEGORIES, true)) $errors['category'] = 'Please select a category.';
    if (!in_array($priority, BK_TASK_PRIORITIES, true)) $errors['priority'] = 'Please select a priority.';
    if (!in_array($status, BK_TASK_STATUSES, true)) $errors['status'] = 'Please select a valid status.';
    if (!bk_task_valid_date($dueDate)) $errors['dueDate'] = 'Due date is required.';
    if ($dueTime !== '' && !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $dueTime)) $errors['dueTime'] = 'Due time is invalid.';
    if (!$errors && $creating) {
        $now = bk_task_now();
        $today = $now->format('Y-m-d');
        if ($dueDate < $today) {
            $errors['dueDate'] = 'Please select a valid due date.';
        } elseif ($dueDate === $today && $dueTime !== '') {
            $due = bk_task_datetime($dueDate, $dueTime);
            if ($due <= $now) $errors['dueTime'] = 'Please select a deadline that is in the future.';
        }
    }
    return [
        'errors' => $errors,
        'clean' => [
            'taskTitle' => $title,
            'description' => $description,
            'category' => $category,
            'priority' => $priority,
            'status' => $status,
            'dueDate' => $dueDate,
            'dueTime' => $dueTime !== '' ? $dueTime : null,
        ],
    ];
}

function bk_task_format(mysqli $conn, array $row): array
{
    $creator = $conn->prepare('SELECT full_name FROM bk_staff_accounts WHERE staff_id = ? LIMIT 1');
    $creatorId = (string)$row['created_by'];
    $creator->bind_param('s', $creatorId);
    $creator->execute();
    $creatorRow = $creator->get_result()->fetch_assoc();
    $creator->close();
    $creatorName = $creatorRow['full_name'] ?? $creatorId;
    $utc = new DateTimeZone('UTC');
    $formatUtc = static function (?string $value) use ($utc): ?string {
        if (!$value) return null;
        return (new DateTimeImmutable($value, $utc))->setTimezone(new DateTimeZone('Asia/Kuala_Lumpur'))->format(DateTimeInterface::ATOM);
    };
    return [
        'taskId' => (int)$row['task_id'],
        'taskTitle' => $row['task_title'],
        'description' => $row['description'],
        'category' => $row['category'],
        'priority' => $row['priority'],
        'status' => $row['status'],
        'dueDate' => $row['due_date'],
        'dueTime' => $row['due_time'] ? substr($row['due_time'], 0, 5) : '',
        'createdBy' => $creatorName,
        'createdById' => $row['created_by'],
        'createdAt' => $formatUtc($row['created_at']),
        'updatedAt' => $formatUtc($row['updated_at']),
        'completedAt' => $formatUtc($row['completed_at']),
    ];
}

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $staff = bk_require_staff($conn);

    if ($method === 'GET') {
        $action = (string)($_GET['action'] ?? 'list');
        if ($action === 'summary') {
            [$todayStartUtc, $tomorrowStartUtc] = bk_utc_bounds(bk_business_date(), (new DateTimeImmutable(bk_business_date()))->modify('+1 day')->format('Y-m-d'));
            $summary = [];
            $taskRows = $conn->query(
                "SELECT status, priority, due_date, due_time
                 FROM bk_staff_tasks
                 WHERE deleted_at IS NULL"
            )->fetch_all(MYSQLI_ASSOC);
            $now = bk_task_now();
            $pendingTasks = 0;
            $overdueTasks = 0;
            $highPriorityIncomplete = 0;
            foreach ($taskRows as $task) {
                if ($task['status'] === 'Completed') continue;
                $pendingTasks++;
                $dueTime = $task['due_time'] ? substr($task['due_time'], 0, 5) : null;
                if (bk_task_datetime($task['due_date'], $dueTime) < $now) $overdueTasks++;
                if ($task['priority'] === 'High') $highPriorityIncomplete++;
            }
            $summary['pendingTasks'] = $pendingTasks;
            $summary['overdueTasks'] = $overdueTasks;
            $summary['highPriorityIncomplete'] = $highPriorityIncomplete;

            $paid = $conn->prepare(
                'SELECT COALESCE(SUM(CASE WHEN status = "PAID" THEN amount WHEN status = "REFUNDED" THEN -amount ELSE 0 END),0) AS sales,
                        COUNT(CASE WHEN status = "PAID" THEN 1 ELSE NULL END) AS orders
                 FROM bk_payments
                 WHERE paid_at_utc >= ? AND paid_at_utc < ?'
            );
            $paid->bind_param('ss', $todayStartUtc, $tomorrowStartUtc);
            $paid->execute();
            $paidRow = $paid->get_result()->fetch_assoc();
            $paid->close();
            $summary['paidSalesToday'] = (float)$paidRow['sales'];
            $summary['paidOrdersToday'] = (int)$paidRow['orders'];

            $ordersToday = $conn->prepare(
                'SELECT COUNT(*) AS orders FROM bk_orders WHERE created_at >= ? AND created_at < ?'
            );
            $ordersToday->bind_param('ss', $todayStartUtc, $tomorrowStartUtc);
            $ordersToday->execute();
            $ordersRow = $ordersToday->get_result()->fetch_assoc();
            $ordersToday->close();
            $summary['ordersToday'] = (int)$ordersRow['orders'];

            $summary['awaitingPayment'] = (int)$conn->query(
                'SELECT COUNT(*) AS count FROM bk_payments WHERE status = "PENDING"'
            )->fetch_assoc()['count'];
            bk_json(['summary' => $summary]);
        }

        if ($action === 'view') {
            $id = filter_var($_GET['id'] ?? null, FILTER_VALIDATE_INT);
            if ($id === false || $id < 1) bk_json(['error' => 'Staff task not found.'], 404);
            $statement = $conn->prepare(
                'SELECT * FROM bk_staff_tasks WHERE task_id = ? AND deleted_at IS NULL LIMIT 1'
            );
            $statement->bind_param('i', $id);
            $statement->execute();
            $row = $statement->get_result()->fetch_assoc();
            $statement->close();
            if (!$row) bk_json(['error' => 'Staff task not found.'], 404);
            bk_json(['task' => bk_task_format($conn, $row)]);
        }

        if ($action !== 'list') bk_json(['error' => 'Unknown staff task action.'], 400);
        $search = trim((string)($_GET['search'] ?? ''));
        $category = trim((string)($_GET['category'] ?? ''));
        $priority = trim((string)($_GET['priority'] ?? ''));
        $status = trim((string)($_GET['status'] ?? ''));
        $sort = (string)($_GET['sort'] ?? 'dueEarliest');
        $page = max(1, (int)($_GET['page'] ?? 1));
        $pageSize = min(50, max(1, (int)($_GET['pageSize'] ?? 8)));
        $where = ['deleted_at IS NULL'];
        $types = '';
        $params = [];
        if ($search !== '') {
            $where[] = '(task_title LIKE ? OR CAST(task_id AS CHAR) LIKE ?)';
            $types .= 'ss';
            $params[] = '%' . $search . '%';
            $params[] = '%' . $search . '%';
        }
        if ($category !== '') { $where[] = 'category = ?'; $types .= 's'; $params[] = $category; }
        if ($priority !== '') { $where[] = 'priority = ?'; $types .= 's'; $params[] = $priority; }
        if ($status !== '') { $where[] = 'status = ?'; $types .= 's'; $params[] = $status; }
        $orderBy = match ($sort) {
            'dueLatest' => "due_date DESC, FIELD(status, 'Pending', 'In Progress', 'Completed'), FIELD(priority, 'High', 'Medium', 'Low'), due_time DESC",
            'newest' => 'created_at DESC',
            'oldest' => 'created_at ASC',
            'priorityHigh' => "FIELD(priority, 'High', 'Medium', 'Low'), due_date ASC, due_time ASC",
            'priorityLow' => "FIELD(priority, 'Low', 'Medium', 'High'), due_date ASC, due_time ASC",
            default => "due_date ASC, due_time ASC, FIELD(status, 'Pending', 'In Progress', 'Completed'), FIELD(priority, 'High', 'Medium', 'Low')",
        };
        $countStatement = $conn->prepare('SELECT COUNT(*) AS count FROM bk_staff_tasks WHERE deleted_at IS NULL');
        $countStatement->execute();
        $total = (int)$countStatement->get_result()->fetch_assoc()['count'];
        $countStatement->close();
        $filteredCountStatement = $conn->prepare('SELECT COUNT(*) AS count FROM bk_staff_tasks WHERE ' . implode(' AND ', $where));
        if ($types !== '') {
            $filteredCountStatement->bind_param($types, ...$params);
        }
        $filteredCountStatement->execute();
        $filteredCount = (int)$filteredCountStatement->get_result()->fetch_assoc()['count'];
        $filteredCountStatement->close();
        $countRows = $conn->query(
            "SELECT status, COUNT(*) AS count FROM bk_staff_tasks
             WHERE deleted_at IS NULL GROUP BY status"
        )->fetch_all(MYSQLI_ASSOC);
        $counts = ['', 'Pending', 'In Progress', 'Completed'];
        $statusCounts = ['' => $total, 'Pending' => 0, 'In Progress' => 0, 'Completed' => 0];
        foreach ($countRows as $countRow) {
            $statusCounts[$countRow['status']] = (int)$countRow['count'];
        }
        $pages = max(1, (int)ceil($filteredCount / $pageSize));
        $page = min($page, $pages);
        $offset = ($page - 1) * $pageSize;
        $sql = 'SELECT * FROM bk_staff_tasks WHERE ' . implode(' AND ', $where) . ' ORDER BY ' . $orderBy . ' LIMIT ? OFFSET ?';
        $limitTypes = $types . 'ii';
        $limitParams = $params;
        $limitParams[] = $pageSize;
        $limitParams[] = $offset;
        $statement = $conn->prepare($sql);
        $statement->bind_param($limitTypes, ...$limitParams);
        $statement->execute();
        $rows = $statement->get_result()->fetch_all(MYSQLI_ASSOC);
        $statement->close();
        $tasks = array_map(static function (array $row) use ($conn): array {
            return bk_task_format($conn, $row);
        }, $rows);
        bk_json([
            'tasks' => $tasks,
            'total' => $filteredCount,
            'allTotal' => $total,
            'counts' => $statusCounts,
            'page' => $page,
            'pages' => $pages
        ]);
    }

    if ($method !== 'POST') bk_json(['error' => 'Method not allowed.'], 405);
    $data = bk_request_data();
    bk_require_csrf();
    $action = (string)($data['action'] ?? '');

    if ($action === 'create') {
        $validated = bk_task_validate($data, true);
        if ($validated['errors']) bk_json(['error' => 'Task validation failed.', 'errors' => $validated['errors']], 422);
        $clean = $validated['clean'];
        $clean['status'] = 'Pending';
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $createdBy = (string)$staff['staff_id'];
        $duplicate = $conn->prepare(
            'SELECT task_id FROM bk_staff_tasks
             WHERE deleted_at IS NULL AND created_by = ? AND task_title = ? AND description = ?
               AND category = ? AND priority = ? AND due_date = ? AND due_time <=> ?
               AND created_at >= DATE_SUB(UTC_TIMESTAMP(6), INTERVAL 10 SECOND)
             ORDER BY task_id DESC LIMIT 1'
        );
        $duplicate->bind_param(
            'sssssss',
            $createdBy,
            $clean['taskTitle'],
            $clean['description'],
            $clean['category'],
            $clean['priority'],
            $clean['dueDate'],
            $clean['dueTime']
        );
        $duplicate->execute();
        $existingDuplicate = $duplicate->get_result()->fetch_assoc();
        $duplicate->close();
        if ($existingDuplicate) {
            $id = (int)$existingDuplicate['task_id'];
            $select = $conn->prepare('SELECT * FROM bk_staff_tasks WHERE task_id = ? LIMIT 1');
            $select->bind_param('i', $id);
            $select->execute();
            $row = $select->get_result()->fetch_assoc();
            $select->close();
            bk_json(['task' => bk_task_format($conn, $row), 'duplicatePrevented' => true]);
        }
        $statement = $conn->prepare(
            'INSERT INTO bk_staff_tasks
             (task_title, description, category, priority, status, due_date, due_time, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $statement->bind_param(
            'ssssssssss',
            $clean['taskTitle'], $clean['description'], $clean['category'], $clean['priority'], $clean['status'],
            $clean['dueDate'], $clean['dueTime'], $createdBy, $now, $now
        );
        $statement->execute();
        $id = $statement->insert_id;
        $statement->close();
        $select = $conn->prepare('SELECT * FROM bk_staff_tasks WHERE task_id = ? LIMIT 1');
        $select->bind_param('i', $id);
        $select->execute();
        $row = $select->get_result()->fetch_assoc();
        $select->close();
        bk_json(['task' => bk_task_format($conn, $row)], 201);
    }

    if ($action === 'update') {
        $id = filter_var($data['taskId'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 1) bk_json(['error' => 'Staff task not found.'], 404);
        $validated = bk_task_validate($data, false);
        if ($validated['errors']) bk_json(['error' => 'Task validation failed.', 'errors' => $validated['errors']], 422);
        $existing = $conn->prepare('SELECT * FROM bk_staff_tasks WHERE task_id = ? AND deleted_at IS NULL LIMIT 1');
        $existing->bind_param('i', $id);
        $existing->execute();
        $row = $existing->get_result()->fetch_assoc();
        $existing->close();
        if (!$row) bk_json(['error' => 'Staff task not found.'], 404);
        $clean = $validated['clean'];
        $oldStatus = (string)$row['status'];
        $newStatus = $clean['status'];
        $allowedTransitions = [
            'Pending' => ['Pending', 'In Progress', 'Completed'],
            'In Progress' => ['In Progress', 'Pending', 'Completed'],
            'Completed' => ['Completed', 'Pending'],
        ];
        if (!in_array($newStatus, $allowedTransitions[$oldStatus] ?? [], true)) {
            bk_json(['error' => 'This task status transition is not allowed.'], 422);
        }
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $completedAt = $clean['status'] === 'Completed'
            ? ($row['completed_at'] ?: $now)
            : null;
        $update = $conn->prepare(
            'UPDATE bk_staff_tasks
             SET task_title = ?, description = ?, category = ?, priority = ?, status = ?, due_date = ?, due_time = ?,
                 updated_at = ?, completed_at = ?
             WHERE task_id = ? AND deleted_at IS NULL'
        );
        $update->bind_param(
            'sssssssssi',
            $clean['taskTitle'], $clean['description'], $clean['category'], $clean['priority'], $clean['status'],
            $clean['dueDate'], $clean['dueTime'], $now, $completedAt, $id
        );
        $update->execute();
        $affected = $update->affected_rows;
        $update->close();
        if ($affected < 1) bk_json(['error' => 'Staff task not found.'], 404);
        $select = $conn->prepare('SELECT * FROM bk_staff_tasks WHERE task_id = ? LIMIT 1');
        $select->bind_param('i', $id);
        $select->execute();
        $updated = $select->get_result()->fetch_assoc();
        $select->close();
        bk_json(['task' => bk_task_format($conn, $updated)]);
    }

    if ($action === 'delete') {
        $id = filter_var($data['taskId'] ?? null, FILTER_VALIDATE_INT);
        $reason = trim((string)($data['reason'] ?? ''));
        if ($id === false || $id < 1) bk_json(['error' => 'Staff task not found.'], 404);
        if (!in_array($reason, BK_DELETION_REASONS, true)) bk_json(['error' => 'Please select a deletion reason.'], 422);
        $existing = $conn->prepare('SELECT task_id FROM bk_staff_tasks WHERE task_id = ? AND deleted_at IS NULL LIMIT 1');
        $existing->bind_param('i', $id);
        $existing->execute();
        $row = $existing->get_result()->fetch_assoc();
        $existing->close();
        if (!$row) bk_json(['error' => 'Staff task not found.'], 404);
        $now = (new DateTimeImmutable('now', new DateTimeZone('UTC')))->format('Y-m-d H:i:s.u');
        $deletedBy = (string)$staff['staff_id'];
        $update = $conn->prepare(
            'UPDATE bk_staff_tasks SET deleted_at = ?, deleted_by = ?, deletion_reason = ?, updated_at = ? WHERE task_id = ? AND deleted_at IS NULL'
        );
        $update->bind_param('ssssi', $now, $deletedBy, $reason, $now, $id);
        $update->execute();
        $update->close();
        bk_json(['deleted' => true, 'taskId' => $id]);
    }

    bk_json(['error' => 'Unknown staff task action.'], 400);
} catch (Throwable $error) {
    error_log('Staff tasks error: ' . $error->getMessage());
    bk_json(['error' => 'Staff task service is unavailable.'], 500);
}
