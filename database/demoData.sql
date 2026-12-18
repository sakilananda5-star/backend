-- Sakila inventory backend demo schema and fixture data.
-- Target: MySQL 8.0.16+ (CHECK constraints are enforced from this version).
-- Run only against an empty development/demo database. All contact and stock
-- values below are frontend fixtures, not operational data.
SET NAMES utf8mb4;
SET time_zone = '+07:00';

CREATE TABLE IF NOT EXISTS users (
    user_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NOT NULL,
    phone VARCHAR(32) NULL,
    password_hash VARCHAR(255) NULL,
    role_name ENUM('Owner', 'Admin Gudang') NOT NULL,
    account_status ENUM('pending_setup', 'active', 'inactive') NOT NULL DEFAULT 'pending_setup',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS revoked_tokens (
    revoked_token_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    token_identifier_hash CHAR(64) NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (revoked_token_id),
    UNIQUE KEY uq_revoked_tokens_identifier_hash (token_identifier_hash),
    KEY idx_revoked_tokens_expires_at (expires_at),
    CONSTRAINT fk_revoked_tokens_user FOREIGN KEY (user_id) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS categories (
    category_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    category_name VARCHAR(100) NOT NULL,
    description VARCHAR(500) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (category_id),
    UNIQUE KEY uq_categories_name (category_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS suppliers (
    supplier_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    supplier_name VARCHAR(160) NOT NULL,
    phone VARCHAR(32) NULL,
    email VARCHAR(190) NULL,
    address VARCHAR(500) NULL,
    supplier_status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (supplier_id),
    UNIQUE KEY uq_suppliers_name (supplier_name),
    KEY idx_suppliers_status_name (supplier_status, supplier_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS supplier_categories (
    supplier_id BIGINT UNSIGNED NOT NULL,
    category_label VARCHAR(100) NOT NULL,
    PRIMARY KEY (supplier_id, category_label),
    CONSTRAINT fk_supplier_categories_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (supplier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS products (
    product_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    product_name VARCHAR(160) NOT NULL,
    description VARCHAR(500) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (product_id),
    KEY idx_products_name (product_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS product_variants (
    variant_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    product_id BIGINT UNSIGNED NOT NULL,
    category_id BIGINT UNSIGNED NOT NULL,
    preferred_supplier_id BIGINT UNSIGNED NULL,
    sku VARCHAR(64) NOT NULL,
    barcode VARCHAR(128) NULL,
    material_name VARCHAR(100) NOT NULL,
    model_name VARCHAR(100) NOT NULL,
    color_or_motif VARCHAR(100) NOT NULL,
    size_label VARCHAR(80) NOT NULL,
    stock_on_hand INT UNSIGNED NOT NULL DEFAULT 0,
    safety_stock INT UNSIGNED NOT NULL DEFAULT 0,
    unit_price DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    display_tone CHAR(7) NULL,
    variant_status ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (variant_id),
    UNIQUE KEY uq_product_variants_sku (sku),
    UNIQUE KEY uq_product_variants_barcode (barcode),
    KEY idx_product_variants_product (product_id),
    KEY idx_product_variants_category (category_id),
    KEY idx_product_variants_supplier (preferred_supplier_id),
    KEY idx_product_variants_stock (stock_on_hand, safety_stock),
    CONSTRAINT chk_product_variants_price CHECK (unit_price >= 0),
    CONSTRAINT fk_product_variants_product FOREIGN KEY (product_id) REFERENCES products (product_id),
    CONSTRAINT fk_product_variants_category FOREIGN KEY (category_id) REFERENCES categories (category_id),
    CONSTRAINT fk_product_variants_supplier FOREIGN KEY (preferred_supplier_id) REFERENCES suppliers (supplier_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stock_transactions (
    transaction_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    transaction_type ENUM('stock_in', 'stock_out', 'stock_adjustment') NOT NULL,
    reference_code VARCHAR(80) NOT NULL,
    supplier_id BIGINT UNSIGNED NULL,
    performed_by BIGINT UNSIGNED NOT NULL,
    transaction_status ENUM('draft', 'confirmed', 'cancelled') NOT NULL DEFAULT 'draft',
    occurred_at DATETIME NOT NULL,
    notes VARCHAR(1000) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (transaction_id),
    UNIQUE KEY uq_stock_transactions_reference (reference_code),
    KEY idx_stock_transactions_time (occurred_at, transaction_id),
    KEY idx_stock_transactions_type_status (transaction_type, transaction_status),
    CONSTRAINT fk_stock_transactions_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (supplier_id),
    CONSTRAINT fk_stock_transactions_user FOREIGN KEY (performed_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stock_transaction_items (
    transaction_item_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    transaction_id BIGINT UNSIGNED NOT NULL,
    variant_id BIGINT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL,
    unit_price DECIMAL(12,2) NULL,
    stock_before INT UNSIGNED NULL,
    stock_after INT UNSIGNED NULL,
    item_note VARCHAR(500) NULL,
    PRIMARY KEY (transaction_item_id),
    UNIQUE KEY uq_stock_transaction_variant (transaction_id, variant_id),
    KEY idx_stock_transaction_items_variant (variant_id),
    CONSTRAINT chk_stock_transaction_items_quantity CHECK (quantity > 0),
    CONSTRAINT fk_stock_transaction_items_transaction FOREIGN KEY (transaction_id) REFERENCES stock_transactions (transaction_id),
    CONSTRAINT fk_stock_transaction_items_variant FOREIGN KEY (variant_id) REFERENCES product_variants (variant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stock_opnames (
    opname_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    reference_code VARCHAR(80) NOT NULL,
    performed_by BIGINT UNSIGNED NOT NULL,
    opname_status ENUM('draft', 'confirmed', 'cancelled') NOT NULL DEFAULT 'draft',
    occurred_at DATETIME NOT NULL,
    notes VARCHAR(1000) NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (opname_id),
    UNIQUE KEY uq_stock_opnames_reference (reference_code),
    CONSTRAINT fk_stock_opnames_user FOREIGN KEY (performed_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS stock_opname_items (
    opname_item_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    opname_id BIGINT UNSIGNED NOT NULL,
    variant_id BIGINT UNSIGNED NOT NULL,
    adjustment_transaction_item_id BIGINT UNSIGNED NULL,
    system_quantity INT UNSIGNED NOT NULL,
    physical_quantity INT UNSIGNED NOT NULL,
    difference_value INT NOT NULL,
    reason VARCHAR(500) NULL,
    PRIMARY KEY (opname_item_id),
    UNIQUE KEY uq_stock_opname_variant (opname_id, variant_id),
    CONSTRAINT chk_stock_opname_difference CHECK (difference_value = physical_quantity - system_quantity),
    CONSTRAINT fk_stock_opname_items_opname FOREIGN KEY (opname_id) REFERENCES stock_opnames (opname_id),
    CONSTRAINT fk_stock_opname_items_variant FOREIGN KEY (variant_id) REFERENCES product_variants (variant_id),
    CONSTRAINT fk_stock_opname_items_adjustment FOREIGN KEY (adjustment_transaction_item_id) REFERENCES stock_transaction_items (transaction_item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS restock_requests (
    restock_request_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    variant_id BIGINT UNSIGNED NOT NULL,
    supplier_id BIGINT UNSIGNED NULL,
    recommended_quantity INT UNSIGNED NOT NULL,
    request_status ENUM('suggested', 'approved', 'ordered', 'received', 'rejected', 'cancelled') NOT NULL DEFAULT 'suggested',
    requested_by BIGINT UNSIGNED NULL,
    approved_by BIGINT UNSIGNED NULL,
    cancel_reason VARCHAR(500) NULL,
    requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    approved_at DATETIME NULL,
    ordered_at DATETIME NULL,
    received_at DATETIME NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (restock_request_id),
    KEY idx_restock_requests_status_time (request_status, requested_at),
    KEY idx_restock_requests_variant_status (variant_id, request_status),
    CONSTRAINT chk_restock_requests_quantity CHECK (recommended_quantity > 0),
    CONSTRAINT fk_restock_requests_variant FOREIGN KEY (variant_id) REFERENCES product_variants (variant_id),
    CONSTRAINT fk_restock_requests_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (supplier_id),
    CONSTRAINT fk_restock_requests_requester FOREIGN KEY (requested_by) REFERENCES users (user_id),
    CONSTRAINT fk_restock_requests_approver FOREIGN KEY (approved_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS restock_request_history (
    restock_history_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    restock_request_id BIGINT UNSIGNED NOT NULL,
    previous_status ENUM('suggested', 'approved', 'ordered', 'received', 'rejected', 'cancelled') NULL,
    next_status ENUM('suggested', 'approved', 'ordered', 'received', 'rejected', 'cancelled') NOT NULL,
    changed_by BIGINT UNSIGNED NOT NULL,
    change_note VARCHAR(500) NULL,
    changed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (restock_history_id),
    KEY idx_restock_history_request_time (restock_request_id, changed_at),
    CONSTRAINT fk_restock_history_request FOREIGN KEY (restock_request_id) REFERENCES restock_requests (restock_request_id),
    CONSTRAINT fk_restock_history_user FOREIGN KEY (changed_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS notifications (
    notification_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    variant_id BIGINT UNSIGNED NULL,
    notification_channel ENUM('in_app', 'email', 'whatsapp') NOT NULL DEFAULT 'in_app',
    notification_title VARCHAR(160) NOT NULL,
    notification_message VARCHAR(1000) NOT NULL,
    delivery_status ENUM('pending', 'sent', 'failed', 'read') NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at DATETIME NULL,
    PRIMARY KEY (notification_id),
    KEY idx_notifications_user_status_time (user_id, delivery_status, created_at),
    CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users (user_id),
    CONSTRAINT fk_notifications_variant FOREIGN KEY (variant_id) REFERENCES product_variants (variant_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS app_settings (
    setting_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    setting_name VARCHAR(120) NOT NULL,
    setting_value TEXT NOT NULL,
    value_format ENUM('text', 'number', 'boolean', 'json') NOT NULL DEFAULT 'text',
    updated_by BIGINT UNSIGNED NULL,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (setting_id),
    UNIQUE KEY uq_app_settings_name (setting_name),
    CONSTRAINT fk_app_settings_user FOREIGN KEY (updated_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- These rows preserve the frontend's chart fixtures. They are not an
-- authoritative ledger and must not be added to stock_transactions.
CREATE TABLE IF NOT EXISTS demo_movement_metrics (
    metric_id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    metric_group ENUM('dashboard_daily', 'report_monthly', 'report_weekly') NOT NULL,
    period_start DATE NOT NULL,
    period_label VARCHAR(24) NOT NULL,
    rank_position SMALLINT UNSIGNED NOT NULL,
    inbound_quantity INT UNSIGNED NOT NULL DEFAULT 0,
    outbound_quantity INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (metric_id),
    UNIQUE KEY uq_demo_movement_period (metric_group, period_start),
    UNIQUE KEY uq_demo_movement_rank (metric_group, rank_position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO users
    (user_id, full_name, email, phone, password_hash, role_name, account_status, created_at)
VALUES
    (1, 'Sakila Putri', 'sakila@hijabsakila.id', '0812-8877-6655', NULL, 'Owner', 'pending_setup', '2026-10-23 00:00:00');

INSERT INTO categories (category_id, category_name, description) VALUES
    (1, 'Daily Wear', 'Kategori produk kerudung untuk pemakaian harian.'),
    (2, 'Premium', 'Kategori produk kerudung premium.'),
    (3, 'Instant', 'Kategori kerudung instan.');

INSERT INTO suppliers (supplier_id, supplier_name, phone, email, address, supplier_status) VALUES
    (1, 'CV Berkah Textile', '0812-8800-1221', 'supplier@berkahtextile.id', 'Jl. Raya Tajur No. 45, Bogor Timur', 'active'),
    (2, 'Hijab Supply Bogor', '0813-9912-4550', 'halo@hijabsupply.id', 'Kawasan Industri Sentul Blok B3, Bogor', 'active'),
    (3, 'Sakura Hijab', '0857-2100-3210', 'sakura@supplier.id', 'Jl. Pajajaran No. 112, Bogor Tengah', 'active');

INSERT INTO supplier_categories (supplier_id, category_label) VALUES
    (1, 'Voal'), (1, 'Jersey'),
    (2, 'Ceruty'), (2, 'Voal Premium'),
    (3, 'Paris'), (3, 'Ceruty');

INSERT INTO products (product_id, product_name, description, is_active) VALUES
    (1, 'Voal Premium', NULL, 1),
    (2, 'Ceruty Babydoll', NULL, 1),
    (3, 'Jersey Premium', NULL, 1),
    (4, 'Paris Japan', NULL, 1),
    (5, 'Voal Ultrafine', NULL, 1);

INSERT INTO product_variants
    (variant_id, product_id, category_id, preferred_supplier_id, sku, barcode, material_name, model_name, color_or_motif, size_label, stock_on_hand, safety_stock, unit_price, display_tone, variant_status)
VALUES
    (1, 1, 1, 1, 'SKL-VL-SQ-CRM', NULL, 'Voal', 'Segi empat', 'Cream', '115 × 115 cm', 42, 20, 28000.00, '#e8d7bd', 'active'),
    (2, 2, 2, 2, 'SKL-CT-PM-BLK', NULL, 'Ceruty', 'Pashmina', 'Hitam', '180 × 75 cm', 8, 15, 32000.00, '#343b3c', 'active'),
    (3, 3, 3, 1, 'SKL-JR-IN-OLV', NULL, 'Jersey', 'Instan', 'Olive', 'All size', 6, 12, 35000.00, '#8b9275', 'active'),
    (4, 4, 1, 3, 'SKL-PR-SQ-WHT', NULL, 'Paris', 'Segi empat', 'Putih', '110 × 110 cm', 56, 20, 18000.00, '#f2f0e8', 'active'),
    (5, 5, 2, 2, 'SKL-VL-PM-MOC', NULL, 'Voal', 'Pashmina', 'Mocca', '180 × 75 cm', 14, 15, 30000.00, '#a98770', 'active'),
    (6, 2, 1, 3, 'SKL-CT-SQ-LIL', NULL, 'Ceruty', 'Segi empat', 'Lilac', '115 × 115 cm', 27, 12, 32000.00, '#b7a6c8', 'active');

INSERT INTO stock_transactions
    (transaction_id, transaction_type, reference_code, supplier_id, performed_by, transaction_status, occurred_at, notes)
VALUES
    (1, 'stock_in', 'INV-1024', 1, 1, 'confirmed', '2026-10-23 14:32:00', 'Penerimaan stok harian'),
    (2, 'stock_out', 'TRX-2810', NULL, 1, 'confirmed', '2026-10-23 13:10:00', 'Penjualan toko offline'),
    (3, 'stock_adjustment', 'SO-009', NULL, 1, 'confirmed', '2026-10-22 16:45:00', 'Selisih hitung fisik berkurang'),
    (4, 'stock_out', 'TRX-2801', NULL, 1, 'confirmed', '2026-10-22 11:22:00', 'Penjualan online marketplace'),
    (5, 'stock_in', 'INV-1021', 2, 1, 'confirmed', '2026-10-21 09:14:00', 'Restock reguler pemasok');

-- Historical frontend samples do not contain a complete stock ledger.
-- Stock snapshots are intentionally NULL except for the opname fixture.
INSERT INTO stock_transaction_items
    (transaction_item_id, transaction_id, variant_id, quantity, unit_price, stock_before, stock_after, item_note)
VALUES
    (1, 1, 1, 24, 28000.00, NULL, NULL, 'Penerimaan stok harian'),
    (2, 2, 2, 5, 32000.00, NULL, NULL, 'Penjualan toko offline'),
    (3, 3, 3, 2, NULL, 8, 6, 'Penyesuaian stok opname (-2 unit)'),
    (4, 4, 4, 8, 18000.00, NULL, NULL, 'Penjualan online marketplace'),
    (5, 5, 5, 30, 30000.00, NULL, NULL, 'Restock reguler pemasok');

INSERT INTO stock_opnames
    (opname_id, reference_code, performed_by, opname_status, occurred_at, notes)
VALUES
    (1, 'SO-009', 1, 'confirmed', '2026-10-22 16:45:00', 'Selisih hitung fisik berkurang');

INSERT INTO stock_opname_items
    (opname_item_id, opname_id, variant_id, adjustment_transaction_item_id, system_quantity, physical_quantity, difference_value, reason)
VALUES
    (1, 1, 3, 3, 8, 6, -2, 'Selisih hitung fisik berkurang');

INSERT INTO app_settings (setting_id, setting_name, setting_value, value_format, updated_by) VALUES
    (1, 'store.name', 'Toko Hijab Sakila Kab. Bogor', 'text', 1),
    (2, 'inventory.low_stock_operator', '<=', 'text', 1),
    (3, 'inventory.restock_formula', 'max(2 * safety_stock - stock_on_hand, safety_stock)', 'text', 1),
    (4, 'inventory.timezone', 'Asia/Jakarta', 'text', 1);

INSERT INTO demo_movement_metrics
    (metric_group, period_start, period_label, rank_position, inbound_quantity, outbound_quantity)
VALUES
    ('dashboard_daily', '2026-10-19', 'Sen', 1, 42, 28),
    ('dashboard_daily', '2026-10-20', 'Sel', 2, 35, 41),
    ('dashboard_daily', '2026-10-21', 'Rab', 3, 58, 34),
    ('dashboard_daily', '2026-10-22', 'Kam', 4, 30, 47),
    ('dashboard_daily', '2026-10-23', 'Jum', 5, 66, 39),
    ('dashboard_daily', '2026-10-24', 'Sab', 6, 48, 55),
    ('dashboard_daily', '2026-10-25', 'Min', 7, 72, 31),
    ('report_monthly', '2026-05-01', 'Mei', 1, 220, 180),
    ('report_monthly', '2026-06-01', 'Jun', 2, 280, 210),
    ('report_monthly', '2026-07-01', 'Jul', 3, 250, 240),
    ('report_monthly', '2026-08-01', 'Agu', 4, 330, 260),
    ('report_monthly', '2026-09-01', 'Sep', 5, 290, 310),
    ('report_monthly', '2026-10-01', 'Okt', 6, 360, 275),
    ('report_weekly', '2026-10-01', 'Mgg 1', 1, 85, 65),
    ('report_weekly', '2026-10-08', 'Mgg 2', 2, 95, 70),
    ('report_weekly', '2026-10-15', 'Mgg 3', 3, 80, 60),
    ('report_weekly', '2026-10-22', 'Mgg 4', 4, 100, 80);
