# IPCS portals MySQL migration status

Full snapshot run on 29 November 2026 (17:05:54–17:14:29 IST); audit-tail catch-up through 17:19:30 IST; Bangalore attendance workbook imported later the same day

## What has been imported

The latest Hostinger source archive contains **10 workbooks, 123 tabs, and 513,981 non-header rows**. A full snapshot was followed by an append-only audit-log catch-up through 17:19:30 IST. The separate Bangalore attendance workbook was then added as 12 more tabs (5,392 rows). The rows are in `source_sheet_manifest` and `source_sheet_records`. Each nonempty row keeps its workbook key, tab name, original sheet row number, ordered cells, and blank positions. Empty tabs are represented in the manifest. Earlier versions of replaced rows are in `source_sheet_record_history` (82,746 archived versions at the time of the original check).

The read-only live comparison found that only `Portal_Audit_Log` had newer rows; all other 110 tabs matched by row number and every comparable non-password cell value. There were no cell-value differences, extra archived rows, skipped whitespace-only rows, or columns outside the capture range; formula-driven dashboard values matched. The audit log continued receiving entries after portal actions were paused. Two append-only catch-ups imported the newer audit rows, bringing the archived tab to 458,694 rows (source rows through sheet row 458,695) and the archive total to 508,589. Because that log kept changing during comparison, the archive is current through the stated catch-up time; it cannot be claimed to match any later live instant without stopping the background audit writer.

### Workbook inventory

| Source | Tabs | Rows captured |
| --- | ---: | ---: |
| Shared Learning | 27 | 17,571 |
| Shared Operations | 18 | 10,111 |
| Shared Placement | 12 | 17,339 |
| Shared Student Data | 3 | 2,893 |
| Student GamePal | 5 | 714 |
| TPO Academic and Bangalore attendance | 28 | 5,392 |
| TPO Asset | 23 | 851 |
| TPO Design | 6 | 416 |
| TPO Portal Audit | 1 | 458,694 |
| **Total** | **123** | **513,981** |

The original TPO Academic workbook has 16 empty tabs. Its archive group now also includes the separate Bangalore attendance workbook: 12 tabs, verified against the source across 95,031 non-password cells with zero mismatches. The active TPO V3 asset workbook was captured. The legacy/mirrored asset workbook was not configured as a source.

### Nonempty tabs

- **Shared Learning (12):** `Aptitude_Questions` 53; `Aptitude_Results` 340; `Attendance` 14,956; `Courses` 62; `Study_Materials` 133; `Talentino_Attendance` 1,182; `Talentino_Daily_Report_Log` 17; `Talentino_Questions` 75; `Talentino_Results` 142; `Talentino_Schedule` 124; `Tech_Questions` 475; `Tech_Results` 12. The other 15 tabs are empty: `Activities`, `Assessment_Results`, `Assessments`, `Assignments`, `Attendance_Corrections`, `Audit_Log`, `Batches`, `Certificate_Requests`, `Certificates`, `Diary`, `Sessions`, `Topic_Progress`, `Topics`, `Trainer_Remarks`, `Training`.
- **Shared Operations (18):** `Auth_Sessions` 213; `Branches` 34; `Contact` 8; `EmailQueue` 101; `EmailQuotaUsage` 2,055; `Issues` 11; `Mail` 2,955; `Mail_Usage_Dashboard` 59; `Mail_Usage_History` 55; `MailDeliveryAttempts` 1,613; `Pass` 74; `Password_Reset_Tokens` 397; `Placement_Audit_Log` 824; `Security_Logs` 1,617; `Student_Edit_Requests` 1; `TPO_Delete_Requests` 26; `Trainer/TL_Log` 1; `User` 67.
- **Shared Placement (11 nonempty; `Talentino_Online_Attendance` is empty):** `Clients` 2,246; `Corporate Training Inquiries` 1; `Drive_Registration` 646; `Event` 94; `Hiring Inquiries` 1; `NewsLetter` 589; `Opening_Applied` 2,618; `Placed_Students` 2,396; `Placed_Students_Backup` 2,317; `TPO_Log` 6,417; `TPO_Stats` 14.
- **Shared Student Data:** `Data` 2,892; `Leave_Applications` 1; `Student_Diary` empty.
- **Student GamePal:** `GamePal_Challenges` 1; `GamePal_Logs` 563; `GamePal_Room_Members` 33; `GamePal_Rooms` 15; `GamePal_Stats` 102.
- **TPO Asset (10 nonempty):** `Asset_Activity_Log_V3` 54; `Asset_Category_Master_V3` 12; `Asset_Documents_V3` 1; `Asset_History_V3` 48; `Asset_Locations_V3` 6; `Asset_Migration_Log` 53; `Asset_QR_Registry_V3` 43; `Asset_Register_V3` 52; `Asset_Subcategory_Master_V3` 99; `Asset_Type_Master_V3` 483. The other 13 V3 tabs are empty: `Asset_Approvals_V3`, `Asset_Assignments_V3`, `Asset_Audit_Items_V3`, `Asset_Audits_V3`, `Asset_Custom_Data_V3`, `Asset_Disposals_V3`, `Asset_Inventory_Transactions_V3`, `Asset_Inventory_V3`, `Asset_Maintenance_V3`, `Asset_Notification_Log_V3`, `Asset_Transfer_Items_V3`, `Asset_Transfers_V3`, `Asset_Vendors_V3`.
- **TPO Design:** `Design_Activity_Log` 138; `Design_Categories` 23; `Design_Files` 5; `Design_Tasks` 250. `Design_Settings` and `Design_Social_Media` are empty.
- **TPO Portal Audit:** `Portal_Audit_Log` 458,694.
- **TPO Academic:** all 16 captured tabs are empty: `Activities`, `Assessment_Results`, `Assessments`, `Assignments`, `Attendance`, `Attendance_Corrections`, `Audit_Log`, `Batches`, `Certificate_Requests`, `Certificates`, `Diary`, `Sessions`, `Topic_Progress`, `Topics`, `Trainer_Remarks`, `Training`.

## Structured MySQL tables loaded

These are current table totals after applying the source importers. Some tables already contained non-sheet or historical rows, so totals can exceed the current source row count.

| Area | MySQL rows |
| --- | ---: |
| Branches / courses | 34 / 123 |
| Users / student profiles | 2,844 / 2,772 |
| Vacancies / companies | 579 / 2,190 |
| Job applications / status history | 2,336 / 3,340 |
| Placement tracker events / placement outcomes / monthly targets | 9,035 / 2,396 / 13 |
| Events / drive registrations | 94 / 362 |
| Academic attendance / assessment rows | 14,956 / 1,097 |
| Support issues / student leave / Student Diary | 11 / 1 / 0 |
| GamePal sessions / stats / rooms / room members / challenges | 563 / 102 / 15 / 33 / 1 |
| Mail logs / delivery attempts / quota rows / queue history | 2,955 / 1,613 / 2,056 / 101 |
| Asset classifications / assets / locations / activity / QR labels | 594 / 52 / 6 / 54 / 43 |
| Portal inquiries / TPO delete requests | 2 / 26 |

Import details and safe-linking rules:

- 2,771 student rows have unique roll numbers and were normalized. 118 missing or repeated-roll rows remain in the raw archive without being assigned to a possibly incorrect student.
- All 9,035 tracker events and 2,394 placement outcome rows were retained. Repeated tracker events remain separate. Unmatched student/job/TPO identities and invalid source dates remain in the archive and are not guessed.
- The current `Opening_Applied` source yields 2,335 canonical applications; repeated rows are consolidated into current applications and status history. Source rows remain in the archive.
- The 94 events were loaded. The 646 current drive-registration rows have email addresses that match active student accounts, but their Drive IDs match none of the current event IDs. No new registrations were linked. The previous 362 normalized registrations remain; all 646 current rows are preserved in the archive for ID reconciliation.
- The 14,956 academic attendance rows are loaded; 14,934 student identifiers did not match a unique student profile and remain unlinked. The separate 1,182-row Talentino attendance tab does not match student roll/email keys, so it remains in the archive rather than being forced into the online-attendance table.
- The 2,394 placed-student rows are loaded. Some package/date/owner fields could not be parsed or linked reliably; their raw source cells remain archived.
- All 594 asset classifications retain distinct source-row identities despite repeated source classification codes. Asset history, activity, documents, and QR rows were loaded. The 40-row `Asset_Migration_Log` remains in the raw archive.
- Historical mail queue entries were stored as non-sendable queue history; they were not placed into the active outbox and will not be resent by the importer. Password fields in the source archive are one-way hashed and are excluded from literal cell comparisons.
- The 416 Design Studio rows, 2,317 `Placed_Students_Backup` rows, security/session/audit logs, and other operational sheets remain fully in the raw archive. They do not yet have dedicated normalized module tables.

## Current portal connection status

The student signup rule-acceptance change adds migration `023_student_placement_rule_acceptance`. It has been added to the repository but has not been applied to Hostinger in this work session. Run `npm run db:migrate` from `backend` using the production database environment before deploying/enabling this signup path. Signup stores the exact rule-set version and a static signed PDF with the student's account. Do not enable the feature against MySQL until the migration is confirmed in `schema_migrations`.

Hostinger has the database schema and imported data. Schema migrations 001–021 are recorded as applied; migration 021 adds `mysql_sheet_record_history` for runtime edits. Archive row totals equal the manifest totals for every source group. The latest branch attendance import completed with 12 tabs and 5,392 rows.

**Production is not switched to MySQL yet.** Both local `.env` files now enable `MYSQL_SHEET_ARCHIVE_ENABLED=true` and `MYSQL_SHEETS_WRITE_DISABLED=true`. Student range calls and TPO row-object/direct Sheets API calls therefore use the imported MySQL archive locally, and any missed Google Sheets write path fails closed. The checked-in examples keep the feature off by default. Render/Vercel settings were not changed; production reads and writes may still use Google Sheets until the code and flags are deployed there.

### Verification performed 29 November 2026

- Student unit tests: 3 passed. Student MySQL connectivity, archive reads, archive append/update round-trip, and the registration/login/password-reset workflow passed. The auth workflow and temporary archive row were rolled back/removed.
- TPO unit tests: 21 passed. TPO MySQL connectivity, archive reads, archive append/update/delete round-trip, and the asset-management workflow passed. The asset workflow covered register/detail reads, assignment, damage, edit, archive, transfer, approvals, inventory, and audit history; simulated writes were rolled back.
- The TPO asset check exposed and verified a fix for a Hostinger collation mismatch in actor lookup.
- Archive integrity after verification: 123 tabs, 513,981 manifest rows, and zero tabs where stored record counts disagree with manifest counts.
- These are local-code and direct database checks. They do not mean the Render/Vercel production portal is deployed to MySQL or that every portal route has completed browser-based end-to-end testing.

The compatibility path preserves each tab’s original headers and row numbers, records appended/updated/deleted row snapshots in `mysql_sheet_record_history`, and routes formatting requests without sending sheet API calls. It is a transition layer over the raw archive; it does not mean every feature has a dedicated normalized MySQL table. Google Drive remains the file store, with its authentication separated from the Sheets connection so MySQL mode does not require a Sheets login.

## Remaining steps

1. Run a full local end-to-end regression against the MySQL archive while the existing production portal remains available.
2. Resolve drive ID links for the 646 response rows and confirm student identity mappings for attendance history.
3. Normalize the operational tabs that are still archive-only, including Design Studio, security/session logs, placement audit, Talentino schedule/report logs, and backup/history tabs where those features need structured access.
4. Run the approved local end-to-end checks against MySQL, fix any feature gaps found, then set `MYSQL_SHEET_ARCHIVE_ENABLED=true` on both Render backends and deploy them together. Verify MySQL writes and Google Sheets request counts before declaring Sheets retired.

Source import scripts read Sheets only for this migration. The portal cutover has not been deployed, so do not delete the source workbooks yet.
