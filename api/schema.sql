CREATE TABLE IF NOT EXISTS bk_staff_accounts (
    staff_id VARCHAR(32) NOT NULL PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('staff', 'admin') NOT NULL DEFAULT 'staff',
    active TINYINT(1) NOT NULL DEFAULT 1,
    created_at_utc DATETIME(6) NOT NULL,
    last_login_at_utc DATETIME(6) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_customer_accounts (
    customer_id VARCHAR(64) NOT NULL PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    created_at_utc DATETIME(6) NOT NULL,
    KEY ix_bk_customers_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_users (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NOT NULL UNIQUE,
    phone VARCHAR(32) NOT NULL DEFAULT '',
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'customer',
    active TINYINT(1) NOT NULL DEFAULT 1,
    last_login_at DATETIME(6) NULL,
    created_at DATETIME(6) NOT NULL,
    KEY ix_bk_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_password_reset_otps (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    email_hash CHAR(64) NOT NULL,
    customer_id VARCHAR(64) NULL,
    otp_hash CHAR(64) NOT NULL,
    request_ip_hash CHAR(64) NOT NULL,
    attempt_count TINYINT UNSIGNED NOT NULL DEFAULT 0,
    created_at_utc DATETIME(6) NOT NULL,
    expires_at_utc DATETIME(6) NOT NULL,
    consumed_at_utc DATETIME(6) NULL,
    KEY ix_bk_reset_email_created (email_hash, created_at_utc),
    KEY ix_bk_reset_ip_created (request_ip_hash, created_at_utc),
    KEY ix_bk_reset_created (created_at_utc)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_orders (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    order_number VARCHAR(64) NOT NULL UNIQUE,
    user_id VARCHAR(64) NOT NULL,
    customer_name VARCHAR(120) NOT NULL,
    phone VARCHAR(32) NOT NULL,
    order_type ENUM('DINE_IN', 'TAKEAWAY', 'DELIVERY') NOT NULL,
    table_number SMALLINT UNSIGNED NULL,
    notes VARCHAR(150) NOT NULL DEFAULT '',
    subtotal_cents INT UNSIGNED NOT NULL,
    discount_cents INT UNSIGNED NOT NULL DEFAULT 0,
    total_cents INT UNSIGNED NOT NULL,
    promo_codes_json LONGTEXT NOT NULL,
    promo_ids_json LONGTEXT NOT NULL,
    discounts_json LONGTEXT NOT NULL,
    voucher_ids_json LONGTEXT NOT NULL,
    payment_method VARCHAR(32) NULL,
    payment_status VARCHAR(32) NOT NULL DEFAULT 'UNPAID',
    payment_reference VARCHAR(80) NULL,
    order_status VARCHAR(32) NOT NULL DEFAULT 'AWAITING_PAYMENT',
    idempotency_key CHAR(36) NOT NULL UNIQUE,
    request_hash CHAR(64) NOT NULL,
    points_awarded INT UNSIGNED NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL,
    paid_at DATETIME(6) NULL,
    updated_at DATETIME(6) NOT NULL,
    completed_at DATETIME(6) NULL,
    KEY ix_bk_orders_created (created_at),
    KEY ix_bk_orders_paid (payment_status, paid_at),
    CONSTRAINT fk_bk_orders_user FOREIGN KEY (user_id) REFERENCES bk_users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_order_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT UNSIGNED NOT NULL,
    product_id VARCHAR(64) NOT NULL,
    product_name VARCHAR(160) NOT NULL,
    unit_price_cents INT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    addons_json LONGTEXT NOT NULL,
    line_total_cents INT UNSIGNED NOT NULL,
    KEY ix_bk_order_items_order (order_id),
    KEY ix_bk_order_items_item (product_id),
    CONSTRAINT fk_bk_order_items_order FOREIGN KEY (order_id) REFERENCES bk_orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_payments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    order_id BIGINT UNSIGNED NOT NULL UNIQUE,
    invoice_id VARCHAR(80) NOT NULL UNIQUE,
    amount DECIMAL(12,2) NOT NULL,
    status ENUM('PENDING', 'PAID', 'REFUNDED', 'VOID') NOT NULL,
    payment_method VARCHAR(32) NOT NULL,
    paid_at_utc DATETIME(6) NULL,
    created_at_utc DATETIME(6) NOT NULL,
    updated_at_utc DATETIME(6) NOT NULL,
    KEY ix_bk_payments_paid_at (status, paid_at_utc),
    CONSTRAINT fk_bk_payments_order FOREIGN KEY (order_id) REFERENCES bk_orders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_daily_reports (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    business_date DATE NOT NULL UNIQUE,
    report_name VARCHAR(120) NOT NULL,
    paid_sales DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    paid_orders INT UNSIGNED NOT NULL DEFAULT 0,
    items_sold INT UNSIGNED NOT NULL DEFAULT 0,
    generated_at_utc DATETIME(6) NOT NULL,
    KEY ix_bk_daily_reports_date (business_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_daily_report_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    daily_report_id BIGINT UNSIGNED NOT NULL,
    item_id VARCHAR(64) NOT NULL,
    item_name VARCHAR(160) NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    item_sales DECIMAL(14,2) NOT NULL DEFAULT 0.00,
    KEY ix_bk_daily_items_report (daily_report_id),
    CONSTRAINT fk_bk_daily_items_report FOREIGN KEY (daily_report_id) REFERENCES bk_daily_reports(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_custom_reports (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    report_name VARCHAR(120) NOT NULL,
    note VARCHAR(1000) NOT NULL DEFAULT '',
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    paid_sales DECIMAL(14,2) NOT NULL,
    paid_orders INT UNSIGNED NOT NULL,
    items_sold INT UNSIGNED NOT NULL,
    best_selling_items_json LONGTEXT NOT NULL,
    created_by_staff_id VARCHAR(32) NOT NULL,
    created_at_utc DATETIME(6) NOT NULL,
    updated_at_utc DATETIME(6) NOT NULL,
    status ENUM('Draft','Finalised','Archived') NOT NULL DEFAULT 'Draft',
    deleted_at DATETIME(6) NULL,
    deleted_by_staff_id VARCHAR(32) NULL,
    deletion_reason VARCHAR(100) NULL,
    KEY ix_bk_custom_reports_saved (created_at_utc),
    CONSTRAINT fk_bk_custom_reports_staff FOREIGN KEY (created_by_staff_id) REFERENCES bk_staff_accounts(staff_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_daily_report_state (
    singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    first_business_date DATE NOT NULL,
    last_generated_date DATE NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_staff_tasks (
    task_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    task_title VARCHAR(100) NOT NULL,
    description VARCHAR(500) NOT NULL DEFAULT '',
    category ENUM('General Operations', 'Customer Feedback', 'Billing & Payment', 'Promotions & Offers', 'Sales Reports', 'Inventory', 'Others') NOT NULL,
    priority ENUM('Low', 'Medium', 'High') NOT NULL,
    status ENUM('Pending', 'In Progress', 'Completed') NOT NULL DEFAULT 'Pending',
    due_date DATE NOT NULL,
    due_time TIME NULL,
    created_by VARCHAR(32) NOT NULL,
    created_at DATETIME(6) NOT NULL,
    updated_at DATETIME(6) NOT NULL,
    completed_at DATETIME(6) NULL,
    deleted_at DATETIME(6) NULL,
    deleted_by VARCHAR(32) NULL,
    deletion_reason VARCHAR(100) NULL,
    KEY ix_bk_staff_tasks_active_status (deleted_at, status),
    KEY ix_bk_staff_tasks_due (deleted_at, due_date, due_time),
    KEY ix_bk_staff_tasks_created (created_at),
    CONSTRAINT fk_bk_staff_tasks_creator FOREIGN KEY (created_by) REFERENCES bk_staff_accounts(staff_id),
    CONSTRAINT fk_bk_staff_tasks_deleted_by FOREIGN KEY (deleted_by) REFERENCES bk_staff_accounts(staff_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS products (
    product_id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    product_name VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    price DECIMAL(10,2) NOT NULL,
    category VARCHAR(40) NOT NULL,
    image VARCHAR(500) NOT NULL DEFAULT '',
    stock INT UNSIGNED NOT NULL DEFAULT 100,
    is_available TINYINT(1) NOT NULL DEFAULT 1,
    KEY ix_products_category (category),
    KEY ix_products_name (product_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bk_top_selling_products (
    product_id INT UNSIGNED NOT NULL PRIMARY KEY,
    sort_order INT UNSIGNED NOT NULL DEFAULT 0,
    created_at_utc DATETIME(6) NOT NULL,
    is_visible TINYINT(1) NOT NULL DEFAULT 1,
    is_pinned TINYINT(1) NOT NULL DEFAULT 0,
    KEY ix_bk_top_selling_order (sort_order, product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;