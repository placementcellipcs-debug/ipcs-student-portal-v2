-- Preserve the exact placement-rule version and the student's uploaded signature
-- as part of the account-creation record. The signed document is flattened and
-- stored with the student record for audit and email delivery.
CREATE TABLE IF NOT EXISTS student_placement_rule_acceptances (
  id CHAR(36) NOT NULL PRIMARY KEY,
  student_id CHAR(36) NULL,
  student_email VARCHAR(254) NOT NULL,
  student_name VARCHAR(200) NOT NULL,
  roll_number VARCHAR(100) NOT NULL,
  branch_name VARCHAR(160) NOT NULL,
  place_name VARCHAR(200) NOT NULL,
  accepted_at DATETIME(6) NOT NULL,
  rules_pdf_sha256 CHAR(64) NOT NULL,
  signed_pdf_sha256 CHAR(64) NOT NULL,
  signature_sha256 CHAR(64) NOT NULL,
  signature_image MEDIUMBLOB NOT NULL,
  signed_document_pdf LONGBLOB NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_placement_acceptance_email_rules (student_email, rules_pdf_sha256),
  KEY ix_placement_acceptance_student_time (student_id, accepted_at),
  KEY ix_placement_acceptance_email_time (student_email, accepted_at),
  CONSTRAINT fk_placement_acceptance_student FOREIGN KEY (student_id)
    REFERENCES student_profiles(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO schema_migrations (version) VALUES ('023_student_placement_rule_acceptance');
