ALTER TABLE bk_custom_reports
    ADD COLUMN IF NOT EXISTS status ENUM('Draft','Finalised','Archived') NOT NULL DEFAULT 'Draft',
    ADD COLUMN IF NOT EXISTS deleted_at DATETIME(6) NULL,
    ADD COLUMN IF NOT EXISTS deleted_by_staff_id VARCHAR(32) NULL,
    ADD COLUMN IF NOT EXISTS deletion_reason VARCHAR(100) NULL;
