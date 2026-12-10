# Student Portal Security and Maintenance Log

## Baseline review — 2026-12-04

Scope: repository security review, automated checks, dependency audits, public site/API checks, Windows Electron package build, and the live MySQL sheet archive. A narrowly scoped production credential hardening migration re-encoded stored credentials; students' actual passwords and other profile data were not changed.

### Fixes made

- Repaired the Electron startup flow and disabled Node integration in the remote portal window. Context isolation, sandboxing, HTTPS-only portal navigation, and safe external-link handling are enabled.
- Added IP and normalized-email throttles for login, registration, password reset requests, and reset-token submissions. The proxy-hop setting is documented as `TRUST_PROXY_HOPS`.
- Added Helmet response headers, reduced request body limits, and added an 8 MB server-side profile document limit with PDF signature validation.
- Protected the aptitude leaderboard with student authentication and made unknown-email login responses generic.
- Changed the legacy sheet login path to replace a matching plaintext password with a bcrypt hash before it issues a session. Passwords over bcrypt's 72-byte limit are SHA-256 prehashed before bcrypt. A failed upgrade blocks sign-in and asks the student to retry.
- Moved Capacitor platform/CLI tools to development dependencies and pinned patched transitive `tar`, `minimatch`, and `glob` releases.
- Fixed the backend test helper so it disables sheet-archive mode while testing the MySQL session path. The test suite no longer falls through to the configured external database.
- Migrated 1,334 legacy plaintext passwords in the live MySQL `Data` archive to bcrypt without changing the students’ passwords. The transaction verified every row against the preflight before committing. Three rows without an email were matched by all imported column values. Aggregate verification afterwards showed 2,897 bcrypt hashes, zero plaintext passwords, one blank password, and no duplicate email groups.

### Verification

- Frontend tests: 6 passed.
- Backend tests: 49 passed.
- Frontend lint: passed.
- Frontend production build: passed.
- Windows Electron unpacked package build: passed. Windows Application Control blocked launching the unsigned executable, so this audit did not bypass that policy.
- Refreshed backend and frontend `npm audit --audit-level=moderate`: zero reported vulnerabilities in both dependency trees.
- Live public website and API health endpoints returned HTTP 200. The app-download endpoint returned HTTP 401 without a token.
- The production API returned the aptitude leaderboard without authentication during a read-only check. Source protection and a regression test are in place; the API still needs redeployment.
- Live MySQL health check passed and the post-migration credential counts were verified without exposing credentials.
- A later read-only MySQL archive recheck failed with `ENOTFOUND srv1836.hstgr.io`. The earlier verified aggregate remains 2,897 bcrypt hashes, zero plaintext passwords, one blank password, and zero duplicate email groups; recheck when the database host resolves.

### Follow-up still required

- End-to-end sign-in, password-reset email, job application, attendance, and other write flows need a dedicated staging account and disposable staging data. They were not submitted against live student records.
- Password-reset email delivery depends on the correct protected SMTP settings in the specific host. The repository cannot confirm Hostinger or Render environment values; review the corresponding service logs after a staging reset request.
- The normalized student-auth integration check cannot run on this archive-only deployment because the normalized `courses` table is absent. The active sheet-shaped archive path was used for the successful credential migration.
- Production source changes are still in the local working tree; the Hostinger connector was not available in this session, so the API security-header and leaderboard fixes have not been deployed.
- Run the built desktop application on a machine where the Windows Application Control policy allows this project’s signed build. iOS packaging also requires a macOS/Xcode environment.
- Authentication throttles currently use process memory. If the API is scaled to multiple instances, move these counters to a shared store so all instances enforce the same limits.

The active weekly Codex check runs every Monday at 9:00 a.m. Asia/Kolkata. It writes a dated report under `maintenance-reports/`, updates this log, and reports the result in the current Codex thread. It does not deploy, modify production data, submit student transactions, or change dependencies automatically.

## Weekly check — 2026-12-07

- Backend tests **49/49**, frontend tests **6/6**, frontend lint, and production web build passed.
- Backend dependency audit: **0** findings. Frontend audit: **10 moderate `glob` findings** in the Electron build-tool dependency tree; `npm audit --force` proposes a potentially breaking `electron-builder` downgrade, so no dependency changes were made.
- The current main branch (`765ff5d`) matches `origin/main`. Render's test branch (`feature/talenzo-apple-builds`, `a513004`) is two commits divergent and lacks main's login/register rate limits, protected aptitude leaderboard, and lower API body limits. Reconcile the branches and deploy the Render test backend to bring its fixes up to date.
- No source, dependency, production data, or deployment changes were made during this check. Full findings are in `maintenance-reports/2026-12-07.md`.

## Password-reset cooldown — 2026-12-08

- Forgot-password requests are now limited to one per normalized student email every five minutes, across IP addresses. The API returns HTTP 429 with `Retry-After` and a clear wait message during the cooldown; the existing per-IP limit remains in place.
- The cooldown is enforced by the existing process-local limiter, so it applies across devices while requests reach the same running backend process. If the API is scaled to multiple instances, use a shared rate-limit store.
- Backend tests: **50 passed, 0 failed**, including a five-minute boundary check. No reset emails or live student requests were submitted.

## Student placement-rule signup — 2026-12-10

- Replaced the shortened signup terms with the complete official IPCS rule-set PDF. The bundled PDF is byte-for-byte identical to the supplied source document.
- Signup now requires a raster signature image selected from the device or captured with its camera. It is cropped/re-encoded, validated server-side, linked to the new student, and included in a static, non-fillable signed PDF with the account date, student name, roll number, home place, and branch.
- After the account is saved, the portal sends a branded welcome email to the student with the signed PDF attached and the matching branch manager (`User`) and assigned TPO (`Contact`) copied. Email delivery failure is reported without undoing a successfully saved account.
- Added MySQL migration `023_student_placement_rule_acceptance`; it is in source but **has not been applied to Hostinger**. Deploying the MySQL signup path requires applying it first. No live account or email was used in verification.
- Backend tests: **54 passed, 0 failed**. Frontend tests: **6 passed, 0 failed**. Frontend lint and production build passed. Generated frontend assets include the official PDF and its in-page preview.
- This was a targeted signup-feature verification, not a new full-portal security audit. The recurring weekly Codex maintenance check remains scheduled for Mondays at 9:00 a.m. Asia/Kolkata.
