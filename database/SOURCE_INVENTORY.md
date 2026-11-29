# Google Sheets source inventory

The current captured inventory is documented in [MIGRATION_STATUS.md](MIGRATION_STATUS.md). That report lists every configured workbook, all 111 tabs (including empty tabs), and row counts from the latest completed Hostinger snapshot on 29 November 2026.

## Configured sources

| Portal | Workbook setting | Captured source key |
| --- | --- | --- |
| Student and TPO | `STUDENT_DATA_SPREADSHEET_ID` | `shared_student_data` |
| Student and TPO | `PLACEMENT_SPREADSHEET_ID` | `shared_placement` |
| Student and TPO | `LEARNING_SPREADSHEET_ID` | `shared_learning` |
| Student and TPO | `OPERATIONS_SPREADSHEET_ID` | `shared_operations` |
| Student | `GAMEPAL_SPREADSHEET_ID` | `student_gamepal` |
| TPO | `ACADEMIC_SPREADSHEET_ID` | `tpo_academic` |
| TPO | `DESIGN_SPREADSHEET_ID` | `tpo_design` |
| TPO | `PORTAL_AUDIT_SPREADSHEET_ID` | `tpo_portal_audit` |
| TPO | `ASSET_SPREADSHEET_ID` | `tpo_asset` |

Workbook IDs and Google credentials are read from each backend's protected local or deployment environment. They are intentionally not listed in this file.

## Archive behavior

- Each captured tab has a row in `source_sheet_manifest`, even if the tab is empty.
- Nonempty source rows are stored with their original tab and row number in `source_sheet_records`; cell order and blank cells inside the row are retained.
- Sheets API values are captured as displayed text. Formula expressions are not stored; the displayed result is. Formula-driven values can change between captures.
- Earlier captured versions are retained in `source_sheet_record_history`.
- Password fields are one-way hashed before storage, so their original cleartext values are not retained.
- The database is the migration destination, but the live portals still have Sheet-backed routes. See the status report before removing or editing source workbooks.
