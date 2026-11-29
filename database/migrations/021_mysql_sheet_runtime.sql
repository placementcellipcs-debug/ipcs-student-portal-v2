-- Runtime change history for the MySQL sheet-compatibility store. The source
-- archive remains the base snapshot; this table records later application edits.
CREATE TABLE IF NOT EXISTS mysql_sheet_record_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  source_key VARCHAR(120) NOT NULL,
  tab_name VARCHAR(160) NOT NULL,
  sheet_row_number INT UNSIGNED NOT NULL,
  operation VARCHAR(20) NOT NULL,
  actor_email VARCHAR(254) NULL,
  old_row_data_json JSON NULL,
  new_row_data_json JSON NOT NULL,
  request_id VARCHAR(120) NULL,
  changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY ix_mysql_sheet_history_row (source_key, tab_name, sheet_row_number, changed_at),
  KEY ix_mysql_sheet_history_actor (actor_email, changed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version) VALUES ('021_mysql_sheet_runtime');
