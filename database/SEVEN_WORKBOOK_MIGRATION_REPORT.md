# Seven-workbook MySQL migration report

Report date: 1 December 2026

## Result

- Latest source capture: **completed**, 7 workbooks, 94 tabs, 49970 non-empty source rows.
- Exact-table projection: **99 sheet-named tables**, with **48,275 rows** in populated visible tables.
- Total tables currently in the database: **99**. The 69 portal/runtime and migration support tables were removed at the user's explicit request.

## Special tabs and cell preservation

- `Mail_Usage_Dashboard` is split into five tables, one per header section: rows 4, 12, 29, 32, and 35. Its five section header rows are column names, not data rows.
- `EmailQuotaUsage` is split into `EmailQuotaUsage_A_I` and `EmailQuotaUsage_J_R`. A–I has no headers, so its visible table is empty as requested. J–R has its own header row and 437 rows.
- The 15 tabs reported as headerless remain empty visible tables for you to define later.
- Removing the old archive tables also removed 1,627 `EmailQuotaUsage` A–I rows and 63 non-empty rows from the headerless tabs, because these values were not part of the 99 visible sheet tables. They are no longer stored in MySQL.
- Duplicate header names receive numbered suffixes, for example `Contact Number 1` and `Contact Number 2`. Empty cells remain empty.

## Verification

- Before the archive tables were removed, live-sheet comparison passed: 49,970 rows matched across all 94 tabs; 0 missing rows, 0 extra rows, and 0 value differences.
- The table rebuild checked each copied row and column. Before cleanup, a database check found all 99 expected tables and columns and no row-count mismatches. After cleanup, a fresh count confirmed exactly 99 tables remain.
- The source capture preserved password cells exactly and did not print their values.

## Tables by workbook

### IPCS Learning & Academics

- **`Activities`** — 0 rows; columns: __headers_later__
- **`Aptitude_Questions`** — 53 rows; columns: QID, Category, Question, Option A, Option B, Option C, Option D, Correct Option, Explanation, Status, Level
- **`Aptitude_Results`** — 340 rows; columns: Timestamp, Roll No, Name, Email, Branch, Score, Total, Percentage, Time Taken, Category Breakdown
- **`Assessment_Results`** — 0 rows; columns: __headers_later__
- **`Assessments`** — 0 rows; columns: __headers_later__
- **`Assignments`** — 0 rows; columns: __headers_later__
- **`Attendance`** — 14956 rows; columns: Attendance ID, Session ID, Training ID, Student ID, Student Name, Main Course, Sub Course, Branch, Date, Attendance Status, Marking Method, Verified, Verified By, Remarks
- **`Attendance_Corrections`** — 0 rows; columns: __headers_later__
- **`Audit_Log`** — 0 rows; columns: __headers_later__
- **`Batches`** — 0 rows; columns: __headers_later__
- **`Certificate_Requests`** — 0 rows; columns: __headers_later__
- **`Certificates`** — 0 rows; columns: __headers_later__
- **`Courses`** — 0 rows; columns: __headers_later__
- **`Diary`** — 0 rows; columns: __headers_later__
- **`Sessions`** — 0 rows; columns: __headers_later__
- **`Study_Materials`** — 133 rows; columns: Material ID, Course, Module / Topic, Title, File Type, OneDrive Link, Status
- **`Talentino_Attendance`** — 1182 rows; columns: Attendance ID, Session ID, Training ID, Student ID, Student Name, Main Course, Sub Course, Branch, Date, Attendance Status, Marking Method, Verified, Verified By, Remarks
- **`Talentino_Daily_Report_Log`** — 17 rows; columns: Delivery Key, Report Date, Branch, Recipient, Status, Session Count, Check-in Count, Generated At, Delivery Reference, Last Error
- **`Talentino_Questions`** — 75 rows; columns: Question ID, Test Number, Question, Option A, Option B, Option C, Option D, Correct Option, Explanation, Status
- **`Talentino_Results`** — 142 rows; columns: Timestamp, Roll No, Name, Mail ID, Branch, Test Number Completed, Score, Total Questions, Percentage, Time Taken
- **`Talentino_Schedule`** — 124 rows; columns: Date of Talentino, Conducted By, Conducted in, Session Status, Session ID, Session Title, Session Time, Session Location, Session Description, Attendance Mode
- **`Tech_Questions`** — 475 rows; columns: Question ID, Course, Question, Option A, Option B, Option C, Option D, Correct Option, Explanation, Status
- **`Tech_Results`** — 12 rows; columns: Timestamp, Roll No, Name, Mail ID, Branch, Course, Score, Total Questions, Percentage, Time Taken
- **`Topic_Progress`** — 0 rows; columns: __headers_later__
- **`Topics`** — 0 rows; columns: __headers_later__
- **`Trainer_Remarks`** — 0 rows; columns: __headers_later__
- **`Training`** — 0 rows; columns: Training ID, Student ID, Student Name, Main Course, Sub Course, Branch, Training Type, Batch ID, Trainer ID, Trainer Name, Training Mode, Start Date, Expected End Date, Planned Hours, Completed Hours, Progress %, Training Status, Remarks, Created By, Created At, Updated At
### IPCS Operations & System Logs

- **`Auth_Sessions`** — 213 rows; columns: Email, Session Version, Updated At
- **`Branches`** — 34 rows; columns: No., Region / State, Branch, Latitude, Longitude
- **`Contact`** — 8 rows; columns: TPO Name, Contact Number, Mail ID, Sitting Branch, Assigned Branches, Region, Profile Photo, Password, Target of the Month, Emp ID, Linkedin, BirthDay, Position, Descripation, Status
- **`EmailQueue`** — 101 rows; columns: ID, Category, EmailCategory, Payload, Context, Status, Attempts, NextAttemptAt, CreatedAt, UpdatedAt, LastError, Provider, LogName, LogEmail, MailType
- **`EmailQuotaUsage_A_I`** — 0 rows; columns: __headers_later__
- **`EmailQuotaUsage_J_R`** — 437 rows; columns: ID, SenderKey, EmailCategory, SenderEmail, Provider, RecipientCount, TrackedRemaining, AppsScriptRemaining, SentAt
- **`Issues`** — 11 rows; columns: Timestamp, Name, Contact Number, Roll No, Mail ID, Branch, Course, GPS Location, Issue Details, Status, Remarks
- **`Mail`** — 2964 rows; columns: TimeStamp, Reciver Name, Reciver Mail, Mail Type, Subject, Status
- **`Mail_Usage_Dashboard_Row12`** — 15 rows; columns: Metric, Today, This month, This year, All time / current, Column 6, Column 7, Column 8, Column 9, Column 10, Column 11, Column 12, Column 13
- **`Mail_Usage_Dashboard_Row29`** — 1 rows; columns: Sender email, Provider, Messages today, Recipients today, Messages this month, Recipients this month, Messages this year, Recipients this year, Messages all time, Recipients all time, Quota blocks today, Column 12, Column 13
- **`Mail_Usage_Dashboard_Row32`** — 1 rows; columns: Email category, Messages today, Recipients today, Messages this month, Recipients this month, Messages this year, Recipients this year, Messages all time, Recipients all time, Column 10, Column 11, Column 12, Column 13
- **`Mail_Usage_Dashboard_Row35`** — 31 rows; columns: Mail type, Sent today, Queued today, Failed today, Review today, Sent this month, Queued this month, Failed this month, Review this month, Sent this year, Queued this year, Failed this year, Review this year
- **`Mail_Usage_Dashboard_Row4`** — 7 rows; columns: Sender email, Sender key(s), Recipients today, Recipients this month, Recipients this year, Live Apps Script remaining, Quota check (IST), Tracked remaining (rolling 24h), Portal cap (rolling 24h), Quota status, Column 11, Column 12, Column 13
- **`Mail_Usage_History`** — 55 rows; columns: Daily delivered recipients — last 31 calendar days, Column 2, Column 3, Column 4, Column 5, Column 6
- **`MailDeliveryAttempts`** — 1622 rows; columns: AttemptID, DeliveryID, Category, EmailCategory, SenderKey, SenderEmail, Provider, Outcome, RecipientCount, AppsScriptRemaining, AttemptedAt, Subject, Error, MessageID
- **`Pass`** — 74 rows; columns: Name, Email, Password, Role, Sitting_Branch, Assigned_Branches, Assigned_Courses
- **`Password_Reset_Tokens`** — 399 rows; columns: Token Hash, Email, Expires At, Status, Created At
- **`Placement_Audit_Log`** — 827 rows; columns: Event ID, Timestamp, Actor Name, Actor Email, Actor Role, Action, Previous Status, New Status, Student Name, Roll Number, Job ID, Company, Position, Entry Source, Details
- **`Security_Logs`** — 1618 rows; columns: TimeStamp, UserName, Email, Role, Branch, IPAddress, Device, OS, Browser, Status
- **`Student_Edit_Requests`** — 1 rows; columns: Request ID, Status, Requested At, Requested By Name, Requested By Email, Requested By Role, Student Row Number, Student Roll Number, Student Name, Student Branch, Change Summary, Original Data JSON, Proposed Data JSON, Reviewed By Name, Reviewed By Email, Reviewed At, Decision Notes, Execution Message
- **`TPO_Delete_Requests`** — 26 rows; columns: Request ID, Status, Record Type, Requested At, Requested By Name, Requested By Email, Requested By Role, Target ID, Target Row Number, Target Summary, Target Snapshot, Reason, Reviewed By Name, Reviewed By Email, Reviewed At, Decision Notes, Execution Message
- **`Trainer/TL_Log`** — 1 rows; columns: TimeStamp, Branch, TrainerName, Course, Student Count, Currently Present in Lab, Absentees, Any Feedbacks, Staff Resignations, Trainer Vacancy, TUV Registration, Mock Test Conducted
- **`User`** — 67 rows; columns: User_ID, Employee_ID, Name, Email, Contact_Number, Profile_Photo_URL, Password, Department, Role, Level, Reports_To_User_ID, Zone, Region, Territory, Sitting_Branch, Assigned_Branches, Assigned_Courses, Access_Type, Status, Mail_Eligible, Created_At, Updated_At
### IPCS Placements & Recruitment

- **`Clients`** — 2246 rows; columns: Placement Officer, Company Name, Company Website, Company Location, Company Contact, Company Mail ID, Company Contact Person, Company Logo, Mail Status, Document Status, MOU, MOU Signing Token Hash, MOU Signing Expires At
- **`Corporate Training Inquiries`** — 1 rows; columns: Inquiry ID, Submitted At, Name, Company, Email, Phone, Location, Training Area, Team Size, Message, Status, Assigned Branch, Assigned Branch Email, Assigned At, Assigned By, Notification Status, Notification Sent At, Internal Email Status
- **`Drive_Registration`** — 646 rows; columns: Drive ID, Name, Contact, Mail ID, Course, Branch, Resume, Qualification, Status, Registed Date & Time, Student Status, Remarks, Student Remarks, Interview Date, Interview Time, Interview Venue, Status History, International Placement, Joining Status
- **`Event`** — 94 rows; columns: Date of the Event, TPO, Branch, Event, Title, Descripation, Time of the Event, Event Happening in, Poster Link, Drive ID, Event_ID, Created_At, Created_By, Mail_Status, Mail_Sent_At, Status, Status_Updated_At, Status_Updated_By, Status_Reason, Mail_Error, Course, Attendance Mode
- **`Hiring Inquiries`** — 1 rows; columns: Inquiry ID, Submitted At, Company, Website, Contact Person, Email, Phone, Location, Position, Course / Skills, Opening Count, Work Mode, Last Date, Qualification, Experience, Salary, Gender Preference, Job Description, Notes, Status, Assigned TPO, Assigned TPO Email, Assigned At, Assigned By, Notification Status, Notification Sent At, Internal Email Status
- **`NewsLetter`** — 589 rows; columns: Timestamp, Date, Company Name, Company Website, Course, Position, State, Opening AT ( Location ), Work Mode, No. OF Openings, Qualification, Job Description, Experience, Salary, Gender Preference, Interview Date, Last Date, Placement Officer, Company Contact, JOBID, Company Mail ID, Company Contact Person, Company Logo, Status
- **`Opening_Applied`** — 2625 rows; columns: TimeStamp, Student Name, Contact, Mail ID, Roll Number, Course, Branch, Qualification, Resume, Job ID, Company Name, Position, Placement Officer, Status, Remarks, DATE PLACED, PACKAGE (LPA), Offer Letter, Joining Status, Interview Date, Interview Time, Interview Venue, Status History, Entry Source, Placement Location, International Placement, Dual Placement, Multiple Placement
- **`Placed_Students`** — 2397 rows; columns: Record Key, Student Name, Contact, Mail ID, Roll Number, Course, Branch, Qualification, Resume, Job ID, Company Name, Position, Placement Officer, Status, Remarks, DATE PLACED, PACKAGE (LPA), Joining Status, Offer Letter, Source Sheet, Source Row, Updated At, International Placement, Dual Placement, Multiple Placement
- **`Placed_Students_Backup`** — 2317 rows; columns: Record Key, Student Name, Contact, Mail ID, Roll Number, Course, Branch, Qualification, Resume, Job ID, Company Name, Position, Placement Officer, Status, Remarks, DATE PLACED, PACKAGE (LPA), Joining Status, Offer Letter, Source Sheet, Source Row, Updated At, International Placement, Dual Placement, Multiple Placement
- **`Talentino_Online_Attendance`** — 0 rows; columns: Attendance Request ID, Session ID, Session Title, Session Date, Student Email, Student Name, Roll Number, Branch, Course, Marked At, Status, Reviewed By, Reviewed At, Reviewer Notes
- **`TPO_Log`** — 6427 rows; columns: TimeStamp, Student Name, Contact, Mail ID, Roll Number, Course, Branch, Qualification, Resume, Job ID, Company Name, Position, Placement Officer, Status, Interview Date, Intervew Time, Interview Venue, Remarks, DATE PLACED, PACKAGE (LPA), Offer Letter Status, Interview Time, Status History, TPO Action Log, Action Type, Action Details, Entry Source, Joining Status, Placement Location, International Placement, Dual Placement, Multiple Placement
- **`TPO_Stats`** — 14 rows; columns: TimeStamp, USER, Monthly Target, Companies Visited, Branch Videos, Branch Posters, Report Month, Company Names Visited, Poster Links, Video Links, LinkedIn Links, Instagram Links, Activity Items
### IPCS Students

- **`Data`** — 2897 rows; columns: Timestamp, Name, Phone No., Mail ID, Password, IPCS Roll Number, Joining Date, Course, Branch, Profile Photo, Your Home Town, Qualification, Stream, Status (Fresher / Experienced), LinkedIn Profile Link, Instagram ID, Any Specific Requirement For Placement, Name (Friend 1), Contact Number, Name (Friend 2), Contact Number 2, Resume, Parent name, Parent Contact, Course Status, IPCS Course Completed Date, Age, Gender, Certificate, Vacancy Open, Study Material Access, Placement Statsu, Technial Exam, Course Percentage, Placed Status, Placement Status
- **`Leave_Applications`** — 1 rows; columns: Timestamp, Email, Name, Roll No, Branch, Course, Start Date, End Date, Type, Reason, Status
- **`Student_Diary`** — 0 rows; columns: Timestamp, Email, Name, Roll No, Branch, Course, Date, Record Type, Status, Topic, Syllabus Completed (%), Remarks, Latitude, Longitude, Distance (m)
### IPCS GamePal

- **`GamePal_Challenges`** — 1 rows; columns: Challenge ID, Created At, Updated At, Game ID, Game Name, Creator Email, Creator Name, Opponent Email, Opponent Name, Creator Score, Creator Accuracy, Opponent Score, Opponent Accuracy, Status
- **`GamePal_Logs`** — 573 rows; columns: Timestamp, RollNo, Name, Email, GameName, Category, Score, Accuracy, TimeSeconds
- **`GamePal_Room_Members`** — 33 rows; columns: Room Code, Student Email, Student Name, Joined At, Score, Accuracy
- **`GamePal_Rooms`** — 15 rows; columns: Room Code, Created At, Join Deadline, Started At, Finished At, Game ID, Game Name, Creator Email, Creator Name, Status, Max Players
- **`GamePal_Stats`** — 103 rows; columns: Email, Name, RollNo, Branch, OverallBrainScore, Memory, Attention, Language, ProblemSolving, Math, Flexibility, Speed, CurrentStreak, LastPlayedDate
### IPCS Asset Management

- **`Asset_Activity_Log_V3`** — 57 rows; columns: Event_ID, Timestamp, Actor_ID, Actor_Name, Actor_Email, Actor_Role, Branch, Action, Entity_Type, Entity_ID, Before_JSON, After_JSON, Source, Request_ID, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Approvals_V3`** — 0 rows; columns: Approval_ID, Request_ID, Request_Type, Asset_ID, Branch, Requested_By, Requested_At, Decision, Decided_By, Decided_At, Reason, Requested_By_Email, Reviewed_By_Email, Payload_JSON, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Assignments_V3`** — 0 rows; columns: Assignment_ID, Asset_ID, Employee_ID, Employee_Name, Branch_ID, Assigned_By, Assigned_Date, Returned_Date, Condition_On_Issue, Condition_On_Return, Accessories, Remarks, Status, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Audit_Items_V3`** — 0 rows; columns: Audit_Item_ID, Audit_ID, Asset_ID, Expected_Status, Counted_Status, Counted_By, Counted_At, Remarks, Legacy_Source, Legacy_Row_Number
- **`Asset_Audits_V3`** — 0 rows; columns: Audit_ID, Audit_Name, Branch, Created_By, Created_At, Status, Legacy_Source, Legacy_Row_Number
- **`Asset_Category_Master_V3`** — 12 rows; columns: Category_ID, Category_Code, Category_Name, Type, Status
- **`Asset_Custom_Data_V3`** — 0 rows; columns: Field_ID, Asset_ID, Field_Name, Field_Value, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Disposals_V3`** — 0 rows; columns: Disposal_ID, Asset_ID, Reason, Disposal_Method, Disposal_Value, Requested_By, Approved_By, Disposed_Date, Remarks, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Documents_V3`** — 1 rows; columns: Document_ID, Asset_ID, Document_Type, File_Name, Drive_URL, Uploaded_By, Uploaded_At, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_History_V3`** — 51 rows; columns: History_ID, Asset_ID, Action, Old_Value, New_Value, Performed_By, Branch, Timestamp, Remarks, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Inventory_Transactions_V3`** — 0 rows; columns: Transaction_ID, Item_ID, Type, Quantity, Previous, New, Performed_By, Date, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Inventory_V3`** — 0 rows; columns: Item_ID, Record_Type, Item_Name, Category_ID, Category, Subcategory_ID, Subcategory, Asset_Type_ID, Asset_Type, Branch, Quantity, Minimum_Quantity, Status, Created_By, Updated_At, Legacy_Source, Legacy_Row_Number, Legacy_Category, Legacy_Subcategory, Legacy_Item_Type, Legacy_Data_JSON
- **`Asset_Locations_V3`** — 6 rows; columns: Location_ID, Branch_ID, Branch, Building, Floor, Room, Area, Location_Name, Status, Created_At, Legacy_Source, Legacy_Row_Number
- **`Asset_Maintenance_V3`** — 0 rows; columns: Maintenance_ID, Asset_ID, Issue, Reported_By, Status, Reported_Date, Previous_Status, Cost, Remarks, Completed_Date, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Migration_Log`** — 40 rows; columns: Migration_Key, Source_Sheet, Target_Sheet, Rows_Copied, Rows_Skipped, Completed_At, Status, Details
- **`Asset_Notification_Log_V3`** — 0 rows; columns: Notification_ID, Event_Type, Recipient, Subject, Delivery_Status, Provider, Queue_ID, Attempt_Count, Created_At, Last_Error, Related_Entity_ID, Branch, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_QR_Registry_V3`** — 46 rows; columns: QR_ID, Asset_ID, QR_Value, QR_Version, Created_By, Created_At, Status, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Register_V3`** — 55 rows; columns: Asset_ID, Record_Type, Asset_Name, Category_ID, Category, Subcategory_ID, Subcategory, Asset_Type_ID, Asset_Type, Branch, Location, Tracking_Mode, Quantity, Minimum_Quantity, Status, Condition, Brand, Model, Serial_Number, Purchase_Date, Purchase_Cost, Vendor, Invoice_Number, Warranty_End, Created_By, Timestamp, Updated_By, Updated_At, Legacy_Source, Legacy_Row_Number, Legacy_Category, Legacy_Subcategory, Legacy_Item_Type, Legacy_Data_JSON
- **`Asset_Subcategory_Master_V3`** — 99 rows; columns: Subcategory_ID, Category_ID, Category_Name, Subcategory_Name, Type, Status
- **`Asset_Transfer_Items_V3`** — 0 rows; columns: Transfer_ID, Asset_ID, Item_Name, Quantity, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Transfers_V3`** — 0 rows; columns: Transfer_ID, Asset_ID, From_Branch, To_Branch, Requested_By, Requested_At, Status, Approved_By, Approved_At, Received_By, Received_At, Remarks, Rejected_By, Rejected_At, Rejection_Reason, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
- **`Asset_Type_Master_V3`** — 484 rows; columns: Asset_Type_ID, Category_ID, Category_Name, Subcategory_ID, Subcategory_Name, Asset_Type_Name, Type, Status
- **`Asset_Vendors_V3`** — 0 rows; columns: Vendor_ID, Vendor_Name, Contact_Person, Phone, Email, Address, GST_Number, Status, Created_At, Legacy_Source, Legacy_Row_Number, Legacy_Data_JSON
### IPCS Design & Creative Management

- **`Design_Activity_Log`** — 141 rows; columns: Log ID, Date/Time, User, Design ID, Action, Remarks
- **`Design_Categories`** — 23 rows; columns: Category, Design Type
- **`Design_Files`** — 5 rows; columns: File ID, Design ID, Session, File Name, File Type, Drive Link, Uploaded By, Uploaded Date, Version, Status
- **`Design_Settings`** — 0 rows; columns: Design Drive Folder, Poster Folder, Video Folder, Other Files Folder, Max Upload Size, Auto Create Placement Task, Auto Create Joining Task
- **`Design_Social_Media`** — 0 rows; columns: Social ID, Design ID, Platform, Post Type, Post Link, Status, Scheduled Date, Published Date, Posted By, Remarks
- **`Design_Tasks`** — 253 rows; columns: Design ID, Created Date, Source, Roll Number, Student Name, Course, Branch, Profile Photo, Job ID, Company, Position, Package, Date Placed, Joining Status, Design Category, Design Type, Assigned To, Status, Due Date, Remarks, Completed Date, Session 1 Status, Session 1 File, Session 1 Date, Session 2 Status, Session 2 File, Session 2 Date

## Portal connection status — 1 December 2026

- Both portal backends now have a sheet-compatible MySQL adapter that reads and writes the existing sheet-named tables directly. It does not create tables or call the removed source archive/registry tables.
- MySQL feature flags for the old normalized runtime services are suppressed when `MYSQL_SHEET_ARCHIVE_ENABLED=true`, so those routes continue through the sheet-style adapter instead of querying the removed 69 tables.
- The TPO portal audit log writes to the existing `Placement_Audit_Log` table. Referral delivery review records use the existing `EmailQueue` table; no physical table was added.
- Both local backend `.env` files have `MYSQL_ENABLED=true`, `MYSQL_SHEET_ARCHIVE_ENABLED=true`, and `MYSQL_SHEETS_WRITE_DISABLED=true`.
- JavaScript syntax checks passed for the changed adapter, feature flags, TPO config, controllers, email service, and server.
- A live local MySQL smoke check could not complete because this environment could not resolve `srv1836.hstgr.io` (`ENOTFOUND`). This did not verify the live database connection or read/write behavior.
- The changes are local and have not been pushed or deployed to Render/Vercel. Keep the production portals paused until these changes are deployed and checked against the live database.

## Remaining limitations to verify at cutover

- The 69 old runtime/support tables and raw source archive were removed by request. The import archive is not available for recovery inside MySQL; source spreadsheets still contain the original values, except for the rows described above that were not represented in the exact 99-table layout.
- The sheet tables intentionally have no extra primary-key/source-row columns. Reads use MySQL row order, and edits/deletes identify a row by its current cell values. Exact duplicate rows cannot be uniquely distinguished for an edit or delete. Verify duplicate-sensitive workflows before reopening the portal.
- The 15 headerless tabs remain empty until their headers are supplied; writing to them is blocked rather than guessing column names.
- The branch-specific legacy attendance import workbook is not among the seven approved workbooks, so that legacy import endpoint is disabled in MySQL sheet-table mode. Current academic records use the approved `Training` and `Attendance` tables.
- Scheduled report emails remain paused until their report builder is adapted to the 99-table layout. Monthly referral mail remains administrator-reviewed/manual unless its deployment setting is explicitly enabled.
