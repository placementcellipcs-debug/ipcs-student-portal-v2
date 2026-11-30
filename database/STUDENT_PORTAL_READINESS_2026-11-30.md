# Student Portal Readiness Review

Checked: 30/11/2026  
Scope: read-only review of the live Student Data, Learning & Academics, and Placements & Recruitment sheets, plus the checked-in migration notes and portal code.

No student names, email addresses, phone numbers, roll numbers, or row contents are included here. No spreadsheet or database records were changed.

## Current live-sheet findings

| Area | Current source result | Portal handling |
| --- | --- | --- |
| Student Data | 2,896 profile rows; 2,893 distinct nonblank emails; 2,817 distinct nonblank roll values, with 67 duplicate roll occurrences and 12 blank rolls | Only unique identifiers are safe for automatic account linking. |
| Academic Attendance | 14,956 rows; 22 exact unique-roll matches and 1,371 additional exact name-and-branch candidates with unique student identifiers | Keep the 1,393 safe candidates linkable; leave 13,563 unmatched rows for review. |
| Talentino Attendance history | 1,182 rows; no source Student ID matched a current unique roll, and no exact name-and-branch pair matched a current student profile | Leave all 1,182 unlinked. Do not guess based on partial names. |
| Drive registrations | 646 rows; all 646 Drive IDs match a unique current Event ID alias; 642 emails match a unique Student Data email and 4 emails are absent from Student Data | The importer can now recover formula-generated Drive IDs. The four unknown emails also have no exact name-and-branch match, so leave those student links for staff review. |
| Event audience | 25 placement drives; 15 have a blank Course. The other 69 events have a Branch value. | Blank-course drives remain hidden. Branch events require the student’s branch or an explicit “All Branches” audience. |

The live workbook metadata and source ranges were rechecked on 30/11/2026. The 1,371 attendance fallback count is a source-level candidate count using the same conservative exact-name-and-branch rule. A fresh database preview is still needed to confirm how many of those profiles exist in the imported MySQL student table.

## Database and deployment status

The checked-in migration notes say the production portal has not been switched to MySQL. They also describe the November 29 snapshot as having 14,934 unmatched academic attendance rows and no matched current drive-registration IDs. That does not agree with today’s live-sheet check for drive IDs, where all 646 IDs match current Event aliases.

A fresh read-only MySQL quality check could not connect from this workspace: the configured Hostinger hostname returned `ENOTFOUND`. Therefore the current MySQL import cannot be refreshed or reconciled here, and the old snapshot counts must not be treated as current live-source counts.

## Code changes and verification

- Attendance import and quality checks now use exact unique roll matches first, then only unambiguous exact name-and-branch matches. Unresolved rows stay unlinked.
- Drive import now derives the Event sheet’s formula-generated Drive ID from the original sheet row and matches unique Event ID aliases.
- Branch-scoped events now require an explicit matching branch or an explicit all-branches audience; a blank Branch no longer broadcasts an event.
- MySQL drive audience checks now use the same canonical course aliases as the sheet-backed portal. A blank Course stays hidden, while an explicit all-course audience remains visible. The MySQL feed also preserves a blank Branch as unknown rather than turning it into “All.”
- MySQL sign-in, job lists, and job applications now fail closed when an email resolves to multiple student profiles or to a non-active account.
- MySQL session checks, GamePal writes, and password-reset token creation now also require one active student identity. GamePal uses the signed-in token email and cannot accept a different email from the request body.
- Study-material link comparison ignores changing SharePoint share tokens, preserves case-sensitive Google Drive IDs, and flags reused files across multiple modules for staff review.
- Student-facing dates and times use the portal’s `DD/MM/YYYY`, `HH:MM:SS`, and combined timestamp formats; dashboard event and Talentino times now pass through the shared formatter.
- The Jobs page uses the API’s access decision so restricted access is not shown as “No openings yet.”
- Offline attendance now uses one location helper: Android/iOS request native foreground location permission through Capacitor; browsers and the Windows desktop webview use browser geolocation. Permission denial, disabled location services, timeouts, and unsupported location now have clear messages. Online Talentino check-ins remain GPS-free.
- Student writes for job applications, drive responses, help requests, attendance, dashboard refreshes, and profile updates now send only the action fields. The backend derives the student identity from the authenticated session.
- The signed-in header shows which API host is connected, so students can distinguish the Render test backend from the Hostinger production API.
- Events and Talentino loading indicators now announce their state to assistive technology; the Events empty state explains that visibility is based on course or branch.

Checks passed: frontend lint, frontend production build, frontend native-mode asset build, 6 frontend tests (date/time formatting and location error handling), and all 36 backend unit tests. Added mocked coverage for duplicate identities in session checks, GamePal lookups, and password resets.

These checks do not prove that the live Hostinger portal is deployed with these changes or that the database snapshot is current. Capacitor registered the geolocation plugin for Android and iOS. Its normal asset-copy step hit a Windows `EPERM` while clearing the existing OneDrive-synced native asset folders; the newly built native web assets were then copied into both folders and their `index.html` and GPS bundle were verified. This workstation has no Java/Android SDK or Rust/Cargo toolchain, so Android and Windows installers could not be built here. iOS package builds require macOS/Xcode, and no package has been exercised on a physical device. The code remains in the local working copy and has not been pushed or deployed.

## Required data follow-up

1. Restore MySQL hostname resolution, then run the source and importer previews against the current snapshot.
2. Re-run the drive importer preview; expect current Event aliases to resolve, while the four student-email exceptions remain unlinked.
3. Review the 13,563 unmatched academic rows and 1,182 Talentino rows through their source identities. Only apply manually confirmed links.
4. Refresh and verify the import before enabling MySQL-backed portal features or declaring a cutover.
