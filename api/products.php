<?php
declare(strict_types=1);

require_once __DIR__ . '/http.php';
require_once __DIR__ . '/db.php';

header('Cache-Control: no-store');

function bk_catalogue_photo(int $productId): string
{
    // The original 100 products have photos bundled with the site.
    $namedPhotos = [
        1 => 'royal-classic.png',
        2 => 'golden-crown.png',
        4 => 'crown-chicken.png',
        9 => 'smoky-bbq-bacon-stack.png',
        10 => 'crispy-pepper-jack-chicken.png',
        11 => 'spicy-jalapeno-crown.png',
    ];
    if (isset($namedPhotos[$productId])) {
        return 'assets/' . $namedPhotos[$productId];
    }
    if ($productId < 1 || $productId > 100) {
        return '';
    }

    foreach (['photo', 'drink', 'dessert'] as $prefix) {
        $path = sprintf('assets/menu/%s-%03d.png', $prefix, $productId);
        if (is_file(dirname(__DIR__) . '/' . $path)) {
            return $path;
        }
    }
    return '';
}

function bk_product_rows(mysqli_result $result): array
{
    $products = [];
    while ($row = $result->fetch_assoc()) {
        $row['product_id'] = (int)$row['product_id'];
        $row['price'] = (float)$row['price'];
        $row['stock'] = (int)$row['stock'];
        if (isset($row['is_available'])) $row['is_available'] = (bool)$row['is_available'];
        if (isset($row['has_purchases'])) $row['has_purchases'] = (bool)$row['has_purchases'];
        if ($row['image'] === '') {
            $row['image'] = bk_catalogue_photo($row['product_id']);
        }
        if (isset($row['sort_order'])) $row['sort_order'] = (int)$row['sort_order'];
        if (isset($row['sold_quantity'])) $row['sold_quantity'] = (int)$row['sold_quantity'];
        if (isset($row['is_visible'])) $row['is_visible'] = (bool)$row['is_visible'];
        if (isset($row['is_pinned'])) $row['is_pinned'] = (bool)$row['is_pinned'];
        if (isset($row['has_settings'])) $row['has_settings'] = (bool)$row['has_settings'];
        $products[] = $row;
    }
    return $products;
}

function bk_product_clean(array $data): array
{
    $name = trim((string)($data['product_name'] ?? ''));
    $description = trim((string)($data['description'] ?? ''));
    $category = trim((string)($data['category'] ?? ''));
    $priceValue = $data['price'] ?? null;
    $priceText = is_string($priceValue) || is_numeric($priceValue) ? trim((string)$priceValue) : '';
    $errors = [];

    if ($name === '' || strlen($name) > 160) $errors['product_name'] = 'Product name is required and must be 160 characters or fewer.';
    if (strlen($description) > 2000) $errors['description'] = 'Description must be 2000 characters or fewer.';
    if (!in_array($category, ['Burger', 'Side', 'Drink', 'Dessert'], true)) $errors['category'] = 'Choose a valid menu category.';
    if (!preg_match('/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/D', $priceText) ||
        !is_finite((float)$priceText) || (float)$priceText <= 0 || (float)$priceText > 999999.99) {
        $errors['price'] = 'Enter a price greater than 0 and no more than 999999.99, with up to 2 decimal places.';
    }
    if ($errors) bk_json(['error' => 'Product validation failed.', 'errors' => $errors], 422);

    return [
        'name' => $name,
        'description' => $description,
        'price' => round((float)$priceValue, 2),
        'category' => $category,
    ];
}

final class BkProductImageStorageException extends RuntimeException
{
}

function bk_product_validate_image(array $file): array
{
    if (!isset($file['error']) || !is_scalar($file['error'])) {
        bk_json(['error' => 'The photo upload was invalid. Please choose the image again.'], 422);
    }
    $error = (int)$file['error'];
    if ($error !== UPLOAD_ERR_OK) {
        if ($error === UPLOAD_ERR_INI_SIZE || $error === UPLOAD_ERR_FORM_SIZE) {
            bk_json(['error' => 'Choose a photo no larger than 5 MB.'], 422);
        }
        bk_json(['error' => 'The photo upload did not complete. Please try again.'], 422);
    }

    $temporaryPath = $file['tmp_name'] ?? '';
    $sizeValue = $file['size'] ?? null;
    if (!is_string($temporaryPath) || !is_scalar($sizeValue) ||
        !is_uploaded_file($temporaryPath) || (int)$sizeValue < 1 || (int)$sizeValue > 5 * 1024 * 1024) {
        bk_json(['error' => 'Choose a valid photo no larger than 5 MB.'], 422);
    }

    $image = @getimagesize($temporaryPath);
    $extensions = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
    ];
    $mime = is_array($image) ? ($image['mime'] ?? '') : '';
    if (!isset($extensions[$mime])) {
        bk_json(['error' => 'Only JPG, PNG and WebP photos are supported.'], 422);
    }
    $width = (int)($image[0] ?? 0);
    $height = (int)($image[1] ?? 0);
    if ($width < 1 || $height < 1 || $width > 8000 || $height > 8000 || $width * $height > 40000000) {
        bk_json(['error' => 'The photo dimensions are too large. Choose an image up to 8000 by 8000 pixels.'], 422);
    }

    return ['tmp_name' => $temporaryPath, 'extension' => $extensions[$mime]];
}

function bk_product_store_image(array $image): array
{
    $directory = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'menu-products';
    if (!is_dir($directory) && !mkdir($directory, 0755, true) && !is_dir($directory)) {
        throw new BkProductImageStorageException('The photo folder could not be created. Check server permissions and try again.');
    }

    $filename = bin2hex(random_bytes(16)) . '.' . $image['extension'];
    $absolutePath = $directory . DIRECTORY_SEPARATOR . $filename;
    if (!move_uploaded_file($image['tmp_name'], $absolutePath)) {
        throw new BkProductImageStorageException('The photo could not be saved. Check server permissions and try again.');
    }

    return ['image' => 'assets/menu-products/' . $filename, 'absolute_path' => $absolutePath];
}

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        $view = (string)($_GET['view'] ?? '');
        if ($view === 'top-sellings' || $view === 'top-selling-management' || $view === 'management') {
            if ($view === 'top-selling-management' || $view === 'management') {
                $staff = bk_require_staff($conn);
                if ($staff['role'] !== 'admin') bk_json(['error' => 'Administrator access is required.'], 403);
            }
            $source = '
                FROM products p
                LEFT JOIN (
                    SELECT CAST(i.product_id AS UNSIGNED) AS product_id, SUM(i.quantity) AS sold_quantity
                    FROM bk_order_items i
                    INNER JOIN bk_payments payment ON payment.order_id = i.order_id
                    WHERE payment.status = "PAID"
                    GROUP BY i.product_id
                ) sales ON sales.product_id = p.product_id
                LEFT JOIN bk_top_selling_products settings ON settings.product_id = p.product_id';
            $projection = '
                SELECT p.product_id, p.product_name, p.description, p.price, p.category, p.image, p.stock,
                       p.is_available,
                       EXISTS(
                           SELECT 1 FROM bk_order_items purchased
                           WHERE purchased.product_id = CAST(p.product_id AS CHAR) COLLATE utf8mb4_unicode_ci
                       ) AS has_purchases,
                       COALESCE(sales.sold_quantity, 0) AS sold_quantity,
                       COALESCE(settings.sort_order, 0) AS sort_order,
                       COALESCE(settings.is_visible, 1) AS is_visible,
                       COALESCE(settings.is_pinned, 0) AS is_pinned,
                       (settings.product_id IS NOT NULL) AS has_settings';
            if ($view === 'management') {
                $result = $conn->query($projection . $source . ' ORDER BY p.product_id ASC');
            } elseif ($view === 'top-selling-management') {
                $result = $conn->query(
                    $projection . $source . '
                    ORDER BY is_visible DESC, is_pinned DESC,
                             CASE WHEN settings.is_pinned = 1 THEN settings.sort_order END ASC,
                             sold_quantity DESC, p.product_id ASC'
                );
            } else {
                $result = $conn->query(
                    $projection . $source . '
                        WHERE p.is_available = 1 AND COALESCE(settings.is_visible, 1) = 1
                              AND COALESCE(sales.sold_quantity, 0) > 0
                    ORDER BY COALESCE(settings.is_pinned, 0) DESC,
                             CASE WHEN settings.is_pinned = 1 THEN settings.sort_order END ASC,
                             sales.sold_quantity DESC, p.product_id ASC
                    LIMIT 3'
                );
            }
        } else {
            $result = $conn->query(
                'SELECT product_id, product_name, description, price, category, image, stock, is_available
                 FROM products ORDER BY product_id ASC'
            );
        }
        bk_json(bk_product_rows($result));
    }

    if ($method !== 'POST') bk_json(['error' => 'Method not allowed.'], 405);
    $contentType = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
    $data = strpos($contentType, 'multipart/form-data') === 0 ? $_POST : bk_request_data();
    $staff = bk_require_staff($conn, true);
    if ($staff['role'] !== 'admin') bk_json(['error' => 'Administrator access is required.'], 403);
    $action = (string)($data['action'] ?? '');

    if ($action === 'create' || $action === 'update') {
        $product = bk_product_clean($data);
        if ($action === 'create') {
            $uploadedImage = null;
            if (isset($_FILES['product_image']) &&
                (int)($_FILES['product_image']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
                $uploadedImage = bk_product_validate_image($_FILES['product_image']);
            }

            $storedImage = null;
            $transactionActive = false;
            try {
                $conn->begin_transaction();
                $transactionActive = true;
                $insert = $conn->prepare(
                    "INSERT INTO products (product_name, description, price, category, image, stock)
                     VALUES (?, ?, ?, ?, '', 100)"
                );
                $insert->bind_param('ssds', $product['name'], $product['description'], $product['price'], $product['category']);
                $insert->execute();
                $id = (int)$insert->insert_id;
                $insert->close();

                if ($uploadedImage) {
                    $storedImage = bk_product_store_image($uploadedImage);
                    $updateImage = $conn->prepare('UPDATE products SET image = ? WHERE product_id = ?');
                    $updateImage->bind_param('si', $storedImage['image'], $id);
                    $updateImage->execute();
                    $updateImage->close();
                }
                $conn->commit();
                $transactionActive = false;
            } catch (BkProductImageStorageException $error) {
                if ($transactionActive) $conn->rollback();
                if ($storedImage && is_file($storedImage['absolute_path']) && !unlink($storedImage['absolute_path'])) {
                    error_log('Unable to remove a product image after a failed product creation.');
                }
                bk_json(['error' => $error->getMessage()], 500);
            } catch (Throwable $error) {
                if ($transactionActive) $conn->rollback();
                if ($storedImage && is_file($storedImage['absolute_path']) && !unlink($storedImage['absolute_path'])) {
                    error_log('Unable to remove a product image after a failed product creation.');
                }
                throw $error;
            }
            bk_json(['productId' => $id], 201);
        }

        if (isset($_FILES['product_image']) &&
            (int)($_FILES['product_image']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
            bk_json(['error' => 'Photos can only be uploaded for new menu items. Existing photos are left unchanged.'], 422);
        }
        $id = filter_var($data['product_id'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 1) bk_json(['error' => 'Product not found.'], 404);
        $update = $conn->prepare(
            'UPDATE products SET product_name = ?, description = ?, price = ?, category = ?
             WHERE product_id = ?'
        );
        $update->bind_param('ssdsi', $product['name'], $product['description'], $product['price'], $product['category'], $id);
        $update->execute();
        $found = $update->affected_rows > 0;
        $update->close();
        if (!$found) {
            $check = $conn->prepare('SELECT product_id FROM products WHERE product_id = ? LIMIT 1');
            $check->bind_param('i', $id);
            $check->execute();
            $found = (bool)$check->get_result()->fetch_assoc();
            $check->close();
        }
        if (!$found) bk_json(['error' => 'Product not found.'], 404);
        bk_json(['productId' => (int)$id]);
    }

    if ($action === 'availability-update') {
        $id = filter_var($data['product_id'] ?? null, FILTER_VALIDATE_INT);
        $available = filter_var($data['is_available'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if ($id === false || $id < 1 || $available === null) {
            bk_json(['error' => 'Product availability is invalid.'], 422);
        }
        $availableValue = $available ? 1 : 0;
        $update = $conn->prepare('UPDATE products SET is_available = ? WHERE product_id = ?');
        $update->bind_param('ii', $availableValue, $id);
        $update->execute();
        $found = $update->affected_rows > 0;
        $update->close();
        if (!$found) {
            $check = $conn->prepare('SELECT product_id FROM products WHERE product_id = ? LIMIT 1');
            $check->bind_param('i', $id);
            $check->execute();
            $found = (bool)$check->get_result()->fetch_assoc();
            $check->close();
        }
        if (!$found) bk_json(['error' => 'Product not found.'], 404);
        bk_json(['productId' => (int)$id, 'isAvailable' => (bool)$availableValue]);
    }

    if ($action === 'delete') {
        $id = filter_var($data['product_id'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 1) bk_json(['error' => 'Product not found.'], 404);
        $conn->begin_transaction();
        $productLock = $conn->prepare('SELECT product_id FROM products WHERE product_id = ? FOR UPDATE');
        $productLock->bind_param('i', $id);
        $productLock->execute();
        $productExists = (bool)$productLock->get_result()->fetch_assoc();
        $productLock->close();
        if (!$productExists) {
            $conn->rollback();
            bk_json(['error' => 'Product not found.'], 404);
        }
        $purchases = $conn->prepare('SELECT 1 FROM bk_order_items WHERE product_id = ? LIMIT 1');
        $productIdText = (string)$id;
        $purchases->bind_param('s', $productIdText);
        $purchases->execute();
        $hasPurchases = (bool)$purchases->get_result()->fetch_assoc();
        $purchases->close();
        if ($hasPurchases) {
            $conn->rollback();
            bk_json(['error' => 'This item has customer orders and cannot be deleted. Mark it unavailable instead.'], 409);
        }
        $featured = $conn->prepare('DELETE FROM bk_top_selling_products WHERE product_id = ?');
        $featured->bind_param('i', $id);
        $featured->execute();
        $featured->close();
        $delete = $conn->prepare('DELETE FROM products WHERE product_id = ?');
        $delete->bind_param('i', $id);
        $delete->execute();
        $deleted = $delete->affected_rows > 0;
        $delete->close();
        if (!$deleted) {
            $conn->rollback();
            bk_json(['error' => 'Product not found.'], 404);
        }
        $conn->commit();
        bk_json(['deleted' => true, 'productId' => (int)$id]);
    }

    if ($action === 'top-selling-create') {
        $id = filter_var($data['product_id'] ?? null, FILTER_VALIDATE_INT);
        $position = filter_var($data['sort_order'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 1 || $position === false || $position < 0 || $position > 2147483647) {
            bk_json(['error' => 'Choose a product and a valid pin order.'], 422);
        }
        $exists = $conn->prepare('SELECT product_id FROM products WHERE product_id = ? LIMIT 1');
        $exists->bind_param('i', $id);
        $exists->execute();
        $productExists = (bool)$exists->get_result()->fetch_assoc();
        $exists->close();
        if (!$productExists) bk_json(['error' => 'Product not found.'], 404);
        $insert = $conn->prepare(
            'INSERT INTO bk_top_selling_products (product_id, sort_order, created_at_utc, is_visible, is_pinned)
             VALUES (?, ?, UTC_TIMESTAMP(6), 1, 1)
             ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order), is_visible = 1, is_pinned = 1'
        );
        $insert->bind_param('ii', $id, $position);
        $insert->execute();
        $insert->close();
        bk_json(['productId' => (int)$id, 'sortOrder' => $position], 201);
    }

    if ($action === 'top-selling-update') {
        $id = filter_var($data['product_id'] ?? null, FILTER_VALIDATE_INT);
        $positionValue = $data['sort_order'] ?? null;
        $position = $positionValue === null ? 0 : filter_var($positionValue, FILTER_VALIDATE_INT);
        $visible = filter_var($data['is_visible'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        $pinned = filter_var($data['is_pinned'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        $available = filter_var($data['is_available'] ?? null, FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
        if ($id === false || $id < 1 || $position === false || $position < 0 || $position > 2147483647 ||
            $visible === null || $pinned === null || $available === null) {
            bk_json(['error' => 'Availability, visibility, and pin settings are invalid.'], 422);
        }
        $exists = $conn->prepare('SELECT product_id FROM products WHERE product_id = ? LIMIT 1');
        $exists->bind_param('i', $id);
        $exists->execute();
        $productExists = (bool)$exists->get_result()->fetch_assoc();
        $exists->close();
        if (!$productExists) bk_json(['error' => 'Product not found.'], 404);
        $position = $pinned ? (int)$position : 0;
        $visibleValue = $visible ? 1 : 0;
        $pinnedValue = $pinned ? 1 : 0;
        $availableValue = $available ? 1 : 0;
        $conn->begin_transaction();
        $availabilityUpdate = $conn->prepare('UPDATE products SET is_available = ? WHERE product_id = ?');
        $availabilityUpdate->bind_param('ii', $availableValue, $id);
        $availabilityUpdate->execute();
        $availabilityUpdate->close();
        $update = $conn->prepare(
            'INSERT INTO bk_top_selling_products (product_id, sort_order, created_at_utc, is_visible, is_pinned)
             VALUES (?, ?, UTC_TIMESTAMP(6), ?, ?)
             ON DUPLICATE KEY UPDATE sort_order = VALUES(sort_order),
                 is_visible = VALUES(is_visible), is_pinned = VALUES(is_pinned)'
        );
        $update->bind_param('iiii', $id, $position, $visibleValue, $pinnedValue);
        $update->execute();
        $update->close();
        $conn->commit();
        bk_json([
            'productId' => (int)$id,
            'sortOrder' => $position,
            'isVisible' => (bool)$visibleValue,
            'isPinned' => (bool)$pinnedValue,
            'isAvailable' => (bool)$availableValue,
        ]);
    }

    if ($action === 'top-selling-reset') {
        $id = filter_var($data['product_id'] ?? null, FILTER_VALIDATE_INT);
        if ($id === false || $id < 1) bk_json(['error' => 'Top-selling settings were not found.'], 404);
        $delete = $conn->prepare('DELETE FROM bk_top_selling_products WHERE product_id = ?');
        $delete->bind_param('i', $id);
        $delete->execute();
        $deleted = $delete->affected_rows > 0;
        $delete->close();
        if (!$deleted) bk_json(['error' => 'This item has no Top Selling overrides to reset.'], 404);
        bk_json(['reset' => true, 'productId' => (int)$id]);
    }

    bk_json(['error' => 'Unknown product action.'], 400);
} catch (mysqli_sql_exception $error) {
    error_log('Product service error: ' . $error->getMessage());
    if ((int)$error->getCode() === 1062) bk_json(['error' => 'This product is already in the top-selling list.'], 409);
    bk_json(['error' => 'Product service is unavailable.'], 500);
} catch (Throwable $error) {
    error_log('Product service error: ' . $error->getMessage());
    bk_json(['error' => 'Product service is unavailable.'], 500);
}
