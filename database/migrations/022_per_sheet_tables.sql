-- Add a readable, one-table-per-source-tab projection alongside the existing
-- archive. The archive and normalized portal tables are deliberately retained
-- until the projection is fully imported and reconciled.
CREATE TABLE IF NOT EXISTS source_sheet_table_registry (
  source_key VARCHAR(120) NOT NULL,
  tab_name VARCHAR(160) NOT NULL,
  table_name VARCHAR(64) NOT NULL,
  workbook_sources JSON NOT NULL,
  headers_json JSON NOT NULL,
  column_map_json JSON NOT NULL,
  imported_record_count INT UNSIGNED NOT NULL DEFAULT 0,
  rebuilt_run_id CHAR(36) NULL,
  rebuilt_at TIMESTAMP NULL,
  PRIMARY KEY (source_key, tab_name),
  UNIQUE KEY uq_sheet_table_name (table_name),
  KEY ix_sheet_table_run (rebuilt_run_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version) VALUES ('022_per_sheet_tables');
