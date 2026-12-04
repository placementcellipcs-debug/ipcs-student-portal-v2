# IPCS Student Portal Security and Reliability Review

**Review date:** 4 December 2026  
**Scope:** Student portal source and dependencies, public website/API smoke checks, live MySQL archive health and credential storage, and non-destructive workflow checks.

## Findings and code changes

- Added security response headers, disabled Express version disclosure, tightened request body limits, and returned clear client errors for oversized or malformed requests.
- Added login, registration, password-reset, and reset-completion throttles.
- Student login now fails closed when an email matches multiple profile records. A successfully verified legacy password is upgraded to bcrypt; passwords over bcrypt's 72-byte input limit are SHA-256 prehashed before bcrypt to preserve compatibility. In MySQL archive mode the update is transactional and matches the exact student email and previous credential.
- Migrated **1,334** legacy plaintext credentials in the live MySQL `Data` archive to bcrypt without changing users’ passwords. The update was all-or-nothing; all rows matched the preflight, and the transaction committed. Three legacy rows had no email and were matched against all imported columns. No credential values were logged.
- Student profile uploads now enforce an 8 MB limit and validate file signatures for PDF, JPEG, PNG, and WebP files.
- Protected the aptitude leaderboard behind the normal student session check.
- Added regression coverage for authentication throttling, password upgrades, protected dashboard routes, and the signed download-link exception.
- Updated vulnerable backend and frontend dependencies. `npm audit` reported zero advisories in both projects at the end of the review.

## Checks completed

- Backend tests: **49 passed**.
- Frontend tests: **6 passed**.
- Frontend lint: passed.
- Web build: passed.
- Desktop Electron package build: passed. Launch was blocked by Windows Application Control; Android/iOS builds were not verified in this review.
- Backend and frontend dependency audits: **0 vulnerabilities**.
- Live MySQL post-migration verification: **2,897 bcrypt hashes, 0 plaintext credentials, 1 blank password, 0 duplicate email groups**; table remains InnoDB.
- Live MySQL health check: passed.
- A later read-only MySQL archive recheck could not resolve `srv1836.hstgr.io`; the earlier verified aggregate remains 2,897 bcrypt hashes, zero plaintext passwords, one blank password, and zero duplicate email groups.
- Live public website and API health endpoints returned HTTP 200.
- Live unauthenticated request to the app downloads endpoint returned HTTP 401.

## Production items still requiring follow-up

- The live API returned the aptitude leaderboard without a sign-in token, including student-identifying leaderboard data. The route is protected in the source and a regression test now covers it, but the production API must be redeployed before the live exposure is closed.
- The live API still advertises the Express server header. The source now disables this header; the live deployment must be updated to apply the change.
- The normalized student-auth integration check could not run because this deployment uses the sheet-shaped archive and the normalized `courses` table is absent. The active archive was checked directly; the credential migration succeeded and its aggregate results were verified.
- An authenticated end-to-end student flow was not run because a safe test account was not available in this session. No real student credentials were used.
- The source edits could not be committed because the workspace grants read-only access to `.git`. They remain in the working tree for review and deployment.

## Recurring maintenance

A weekly Codex maintenance check is scheduled for **Mondays at 9:00 a.m. Asia/Kolkata**. It writes dated reports under `maintenance-reports/`, updates the maintenance log, reports findings in the current thread, and does not deploy or modify production data.
