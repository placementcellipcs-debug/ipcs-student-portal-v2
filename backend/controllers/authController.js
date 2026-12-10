const DatabaseService = require('../services/dbService');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const axios = require('axios');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const AuthSessionService = require('../services/authSessionService');
const { createEmailTransport, getEmailFrom } = require('../services/emailTransport');
const { verifySheetPassword } = require('../services/sheetPasswordService');
const { formatDateTimeIndia, formatDateInputIndia, parsePortalDateTime } = require('../utils/portalDateTime');
const MysqlStudentAuth = require('../services/mysqlStudentAuthService');
const { isMysqlFeatureEnabled, usesSheetTables } = require('../services/mysqlFeatureFlags');
const mysqlPool = require('../config/mysqlPool');
const { MysqlSheetArchiveService } = require('../services/mysqlSheetArchiveService');
const PlacementRuleService = require('../services/placementRuleService');
const MysqlPlacementRuleAcceptance = require('../services/mysqlPlacementRuleAcceptanceService');
const { sendStudentWelcomeEmail } = require('../services/studentWelcomeEmailService');

const usesMysqlStudentAuth = () => isMysqlFeatureEnabled('MYSQL_STUDENT_AUTH_ENABLED');

const RESET_TOKEN_TTL_MS = 5 * 60 * 1000;
const RESET_SHEET = 'Password_Reset_Tokens';
const RESET_HEADERS = ['Token Hash', 'Email', 'Expires At', 'Status', 'Created At'];
const activeResetTokens = new Set();
let resetSheetSetupPromise = null;

const ensureResetSheet = async () => {
    if (!resetSheetSetupPromise) {
        resetSheetSetupPromise = DatabaseService.ensureWorksheetWithHeaders(RESET_SHEET, RESET_HEADERS)
            .catch((error) => {
                resetSheetSetupPromise = null;
                throw error;
            });
    }
    return resetSheetSetupPromise;
};

const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

const getIndiaRegistrationTimestamp = (date = new Date()) => formatDateTimeIndia(date);

const findStudentByEmail = (rows, email) => {
    const wanted = String(email || '').trim().toLowerCase();
    for (let index = (rows || []).length - 1; index >= 1; index--) {
        const row = rows[index] || [];
        if (String(row[2] || '').trim().toLowerCase() === wanted) {
            return { email: String(row[2]).trim(), name: String(row[0] || 'Student').trim(), rowNumber: index + 1 };
        }
    }
    return null;
};

const buildResetEmail = ({ name, resetLink, includeLogo }) => {
    const safeName = escapeHtml(name || 'Student');
    const logo = includeLogo
        ? '<img src="cid:ipcs-global-logo" width="138" alt="IPCS Global" style="display:block;width:138px;max-width:100%;height:auto;border:0;margin:0 auto 22px">'
        : '<div style="font-size:17px;letter-spacing:5px;font-weight:800;color:#f3f7ff;text-align:center;margin:0 0 22px">IPCS <span style="color:#35bdf2">GLOBAL</span></div>';

    return {
        subject: 'Your secure Talenzo password reset link',
        text: `Hello ${name || 'Student'},\n\nWe received a request to reset your IPCS Global student portal password. Use this one-time link within 5 minutes:\n${resetLink}\n\nFor your security, the link works once and resetting your password signs out other active sessions. If you did not request this, ignore this email; your password will not change.`,
        html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"></head><body style="margin:0;padding:32px 12px;background:#07111f;font-family:Arial,Helvetica,sans-serif;color:#f3f7ff">
          <div style="display:none;max-height:0;overflow:hidden;opacity:0">Your one-time IPCS Global password reset link expires in 5 minutes.</div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center">
            <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background:#101b2b;border:1px solid #26384d;border-radius:20px;overflow:hidden">
              <tr><td style="padding:30px 38px 8px;text-align:center">${logo}<div style="display:inline-block;padding:7px 12px;border:1px solid #16445a;border-radius:99px;background:#102638;color:#54cafa;font-size:10px;font-weight:bold;letter-spacing:1.5px">STUDENT PORTAL SECURITY</div></td></tr>
              <tr><td style="padding:18px 38px 0"><div style="height:2px;background:#1e3247;font-size:0;line-height:0"><div style="width:34%;height:2px;background:#28b8ed;font-size:0;line-height:0">&nbsp;</div></div></td></tr>
              <tr><td style="padding:30px 38px 0"><div style="font-size:12px;font-weight:bold;letter-spacing:1.4px;color:#3ac5f4;text-transform:uppercase">Account recovery</div><h1 style="margin:10px 0 12px;font-size:28px;line-height:1.2;color:#f6f9ff">Reset your password</h1><p style="margin:0;color:#b2c0d2;font-size:15px;line-height:1.7">Hello ${safeName}, we received a request to reset the password for your IPCS Global student account.</p></td></tr>
              <tr><td style="padding:24px 38px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#0b1523;border:1px solid #26384d;border-radius:14px"><tr><td style="padding:18px 20px"><div style="font-size:13px;line-height:1.65;color:#c0ccda">Use this secure, one-time link to choose a new password. It expires in <strong style="color:#f3f7ff">5 minutes</strong>.</div><div style="margin-top:18px"><a href="${resetLink}" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#079b73;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px">Reset my password&nbsp; &#8594;</a></div><div style="margin-top:14px;color:#8293a8;font-size:11px;line-height:1.5">For your protection, this link can only be used once.</div></td></tr></table></td></tr>
              <tr><td style="padding:22px 38px 0"><p style="margin:0 0 8px;color:#8293a8;font-size:12px;line-height:1.6">If the button does not open, copy this link into your browser:</p><p style="margin:0;padding:12px;background:#0b1523;border:1px solid #26384d;border-radius:9px;color:#55c9f5;font-size:11px;line-height:1.6;word-break:break-all"><a href="${resetLink}" style="color:#55c9f5;text-decoration:none">${resetLink}</a></p></td></tr>
              <tr><td style="padding:20px 38px 0"><p style="margin:0;color:#9cabc0;font-size:12px;line-height:1.7"><strong style="color:#d9e2ef">Wasn’t you?</strong> Ignore this email. Your password will stay unchanged. After a successful reset, active sessions on your other devices will be signed out.</p></td></tr>
              <tr><td style="padding:28px 38px 30px"><div style="height:1px;background:#26384d;font-size:0;line-height:0">&nbsp;</div><p style="margin:16px 0 0;color:#74869c;font-size:11px;line-height:1.6;text-align:center">IPCS Global · Talenzo Student Portal<br>This is an automated account security email.</p></td></tr>
            </table>
          </td></tr></table>
        </body></html>`,
    };
};

const uploadRegistrationPhoto = async (formData) => {
    if (!formData?.photoBase64 || !process.env.APPS_SCRIPT_PHOTO_URL) return '';
    try {
        const response = await axios.post(process.env.APPS_SCRIPT_PHOTO_URL, {
            action: 'uploadOnly',
            base64: String(formData.photoBase64).replace(/^data:image\/\w+;base64,/, ''),
            filename: `${formData.rollNo || 'Profile'}_Profile.jpg`,
            folderName: 'Profile Photo',
            mimeType: 'image/jpeg',
            folderId: process.env.DRIVE_FOLDER_ID,
            parentFolderId: process.env.DRIVE_FOLDER_ID,
        }, { timeout: 30000 });
        return response.data?.success ? String(response.data.url || '') : '';
    } catch (error) {
        console.error('Photo upload error:', error.message);
        return '';
    }
};

const uploadRegistrationAsset = async ({ base64, filename, folderName, mimeType }) => {
    if (!base64 || !process.env.APPS_SCRIPT_PHOTO_URL) return '';
    try {
        const content = Buffer.isBuffer(base64) ? base64.toString('base64') : String(base64).replace(/^data:[^;]+;base64,/i, '');
        const response = await axios.post(process.env.APPS_SCRIPT_PHOTO_URL, {
            action: 'uploadOnly',
            base64: content,
            filename,
            folderName,
            mimeType,
            folderId: process.env.DRIVE_FOLDER_ID,
            parentFolderId: process.env.DRIVE_FOLDER_ID,
        }, { timeout: 30000 });
        return response.data?.success ? String(response.data.url || '') : '';
    } catch (error) {
        console.error(`[auth/register] Could not upload ${folderName}:`, error.message);
        return '';
    }
};

const ensurePlacementAcceptanceSheet = async () => {
    const headers = [
        'Accepted At', 'Student Email', 'Student Name', 'Roll Number', 'Branch', 'Place',
        'Rule Set SHA-256', 'Signature Image URL', 'Signed Rule Set PDF URL', 'Signature SHA-256', 'Signed PDF SHA-256',
    ];
    await DatabaseService.ensureWorksheetWithHeaders('Placement_Rule_Acceptances', headers);
};

const safeFilePart = value => String(value || '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48) || 'Student';

const sendResetEmailThroughNodemailer = async ({ recipient, emailContent }) => {
    const transporter = createEmailTransport();
    await transporter.sendMail({
        from: getEmailFrom(),
        to: recipient,
        subject: emailContent.subject,
        text: emailContent.text,
        html: emailContent.html,
        attachments: emailContent.logoPath ? [{
            filename: 'ipcs-global-logo.png',
            path: emailContent.logoPath,
            cid: 'ipcs-global-logo',
        }] : [],
    });
};

const deliverPasswordResetEmail = async ({ recipient, emailContent }) => {
    try {
        await sendResetEmailThroughNodemailer({ recipient, emailContent });
        console.info('Password reset email delivered with Hostinger SMTP.');
    } catch (error) {
        console.error('Hostinger SMTP reset-email delivery failed:', {
            code: error.code,
            command: error.command,
            responseCode: error.responseCode,
            message: error.message,
        });
        throw new Error(`Hostinger SMTP delivery failed: ${error.message}`);
    }
};

const requestPasswordReset = async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: 'Enter a valid student email address.' });
        }

        if (usesMysqlStudentAuth()) {
            const hasSmtpSettings = Boolean(String(process.env.EMAIL_USER || '').trim() && String(process.env.EMAIL_PASS || '').trim());
            if (!hasSmtpSettings) {
                return res.status(503).json({ success: false, message: 'Hostinger email is not configured. Please contact your portal administrator.' });
            }
            const token = crypto.randomBytes(32).toString('hex');
            const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
            const createdAt = new Date();
            const expiresAt = new Date(createdAt.getTime() + RESET_TOKEN_TTL_MS);
            const student = await MysqlStudentAuth.createPasswordReset({ email, tokenHash, expiresAt });
            if (!student) return res.status(200).json({ success: true, message: 'If an account exists for that email, a reset link will be sent. The link expires in 5 minutes.' });
            const baseUrl = String(process.env.RESET_PASSWORD_BASE_URL || 'https://ipcstalenzo.com')
                .split(',')[0].trim().replace(/\/+$/, '');
            const resetLink = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
            const logoPath = path.resolve(__dirname, '../../frontend/src/assets/ipcs-global-logo.png');
            const includeLogo = fs.existsSync(logoPath);
            const emailContent = { ...buildResetEmail({ name: student.name, resetLink, includeLogo }), logoPath: includeLogo ? logoPath : '' };
            try {
                await deliverPasswordResetEmail({ recipient: student.email, emailContent });
            } catch (mailError) {
                console.error('Password reset email failed through all configured providers:', mailError.message);
                await MysqlStudentAuth.failPasswordResetEmail(tokenHash).catch(statusError => {
                    console.error('Could not mark failed MySQL password reset email:', statusError.message);
                });
                return res.status(503).json({ success: false, message: 'The reset email could not be sent right now. Please try again later.' });
            }
            return res.status(200).json({ success: true, message: 'A password reset link has been sent to your registered email. It expires in 5 minutes.' });
        }

        const studentRows = await DatabaseService.getSheetData('Data!B:D', 0);
        const student = findStudentByEmail(studentRows, email);
        if (!student) return res.status(200).json({ success: true, message: 'If an account exists for that email, a reset link will be sent. The link expires in 5 minutes.' });
        const hasSmtpSettings = Boolean(String(process.env.EMAIL_USER || '').trim() && String(process.env.EMAIL_PASS || '').trim());
        if (!hasSmtpSettings) {
            return res.status(503).json({ success: false, message: 'Hostinger email is not configured. Please contact your portal administrator.' });
        }

        // Session tracking is only required when the password actually changes.
        // Avoid its extra Sheets reads/appends during the account lookup request.
        await ensureResetSheet();
        const token = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const createdAt = new Date();
        const expiresAt = new Date(createdAt.getTime() + RESET_TOKEN_TTL_MS);
        const tokenAppendRange = await DatabaseService.appendRowRaw(`${RESET_SHEET}!A:E`, [tokenHash, email, formatDateTimeIndia(expiresAt), 'PENDING', formatDateTimeIndia(createdAt)]);
        const tokenRowNumber = Number(String(tokenAppendRange).match(/!A(\d+):E\d+$/)?.[1]);

        const baseUrl = String(process.env.RESET_PASSWORD_BASE_URL || 'https://ipcstalenzo.com')
            .split(',')[0].trim().replace(/\/+$/, '');
        const resetLink = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;
        const logoPath = path.resolve(__dirname, '../../frontend/src/assets/ipcs-global-logo.png');
        const includeLogo = fs.existsSync(logoPath);
        const emailContent = { ...buildResetEmail({ name: student.name, resetLink, includeLogo }), logoPath: includeLogo ? logoPath : '' };

        try {
            await deliverPasswordResetEmail({ recipient: student.email, emailContent });
        } catch (mailError) {
            console.error('Password reset email failed through all configured providers:', mailError.message);
            try {
                if (Number.isInteger(tokenRowNumber) && tokenRowNumber > 1) {
                    await DatabaseService.updateRow(`${RESET_SHEET}!D${tokenRowNumber}`, ['FAILED']);
                }
            } catch (statusError) {
                console.error('Could not mark failed password reset email:', statusError.message);
            }
            return res.status(503).json({ success: false, message: 'The reset email could not be sent right now. Please try again later.' });
        }

        return res.status(200).json({ success: true, message: 'A password reset link has been sent to your registered email. It expires in 5 minutes.' });
    } catch (error) {
        console.error('Password reset request failed:', { code: error.code, message: error.message });
        return res.status(503).json({ success: false, message: 'We could not start the password reset. Please try again shortly.' });
    }
};

const resetPassword = async (req, res) => {
    const token = String(req.body?.token || '').trim().toLowerCase();
    const newPassword = String(req.body?.newPassword || '');
    if (!/^[a-f0-9]{64}$/i.test(token)) return res.status(400).json({ success: false, message: 'This password reset link is invalid or has expired.' });
    if (newPassword.length < 8 || Buffer.byteLength(newPassword, 'utf8') > 72) {
        return res.status(400).json({ success: false, message: 'Choose a password that is at least 8 characters and no more than 72 bytes.' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    if (activeResetTokens.has(tokenHash)) return res.status(409).json({ success: false, message: 'This reset link is already being used. Please wait a moment.' });
    activeResetTokens.add(tokenHash);
    try {
        if (usesMysqlStudentAuth()) {
            const salt = await bcrypt.genSalt(10);
            const passwordHash = await bcrypt.hash(newPassword, salt);
            const reset = await MysqlStudentAuth.completePasswordReset({ tokenHash, passwordHash });
            if (!reset) return res.status(400).json({ success: false, message: 'This password reset link is invalid or has expired. Request a new link and try again.' });
            return res.status(200).json({ success: true, message: 'Password updated. Please sign in again; active sessions on your other devices have been signed out.' });
        }
        await ensureResetSheet();
        const resetRows = await DatabaseService.getSheetData(`${RESET_SHEET}!A:E`, 0);
        let latestRecord = null;
        for (let index = resetRows.length - 1; index >= 1; index--) {
            const row = resetRows[index] || [];
            if (String(row[0] || '') === tokenHash) {
                latestRecord = { row, rowNumber: index + 1 };
                break;
            }
        }
        if (!latestRecord) return res.status(400).json({ success: false, message: 'This password reset link is invalid or has expired.' });
        const email = String(latestRecord.row[1] || '').trim().toLowerCase();
        let latestForEmailRowNumber = -1;
        for (let index = resetRows.length - 1; index >= 1; index--) {
            if (String(resetRows[index]?.[1] || '').trim().toLowerCase() === email) {
                latestForEmailRowNumber = index + 1;
                break;
            }
        }
        const expiresAt = parsePortalDateTime(latestRecord.row[2]);
        if (latestForEmailRowNumber !== latestRecord.rowNumber || String(latestRecord.row[3] || '').toUpperCase() !== 'PENDING' || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
            return res.status(400).json({ success: false, message: 'This password reset link is invalid or has expired. Request a new link and try again.' });
        }

        const studentRows = await DatabaseService.getSheetData('Data!B:D', 0);
        const student = findStudentByEmail(studentRows, email);
        if (!student) return res.status(404).json({ success: false, code: 'ACCOUNT_NOT_FOUND', message: 'Student account not found.' });

        const session = await AuthSessionService.ensureSessionRecord(email);
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);
        const nextSessionVersion = crypto.randomBytes(16).toString('hex');
        const now = formatDateTimeIndia();
        const tokenStatusUpdates = resetRows.reduce((updates, row, index) => {
            if (index > 0 && String(row?.[1] || '').trim().toLowerCase() === email && String(row?.[3] || '').toUpperCase() === 'PENDING') {
                updates.push({ range: `${RESET_SHEET}!D${index + 1}`, values: [['USED']] });
            }
            return updates;
        }, []);

        await DatabaseService.updateRanges([
            { range: `Data!E${student.rowNumber}`, values: [[hashedPassword]] },
            { range: `Auth_Sessions!B${session.rowIndex}:C${session.rowIndex}`, values: [[nextSessionVersion, now]] },
            ...tokenStatusUpdates,
        ]);
        return res.status(200).json({ success: true, message: 'Password updated. Please sign in again; active sessions on your other devices have been signed out.' });
    } catch (error) {
        console.error('Password reset failed:', error.message);
        return res.status(503).json({ success: false, message: 'We could not reset the password right now. Request a new link or try again shortly.' });
    } finally {
        activeResetTokens.delete(tokenHash);
    }
};

const loginUser = async (req, res) => {
    try {
        const email = String(req.body?.email || '').trim().toLowerCase();
        const password = String(req.body?.password || '');
        if (!email || !password) return res.status(400).json({ success: false, message: "Email and password are required." });
        if (usesMysqlStudentAuth()) {
            if (!process.env.JWT_SECRET) return res.status(503).json({ success: false, message: 'Student login is temporarily unavailable. Please contact IPCS support.' });
            const result = await MysqlStudentAuth.loginStudent({ email, password });
            const token = jwt.sign(
                { email: result.user.email, rollNo: result.user.rollNo, branch: result.user.branch, sv: result.sessionVersion },
                process.env.JWT_SECRET,
                { expiresIn: '7d' },
            );
            return res.status(200).json({ success: true, message: 'Login successful!', token, user: result.user });
        }
        const studentDataSourceAvailable = DatabaseService.hasSpreadsheetId('Data!A:AG');
        const jwtSecretConfigured = Boolean(process.env.JWT_SECRET);
        if (!studentDataSourceAvailable || !jwtSecretConfigured) {
            console.error('[auth/login] Student login configuration is incomplete:', { studentDataSourceAvailable, jwtSecretConfigured });
            return res.status(503).json({ success: false, message: 'Student login is temporarily unavailable. Please contact IPCS support.' });
        }

        // Keep the login scan narrow: name, phone, email, and password are enough
        // to locate and authenticate a record. Fetch the full profile only after
        // a matching credential is found.
        const rows = await DatabaseService.getSheetData('Data!A:E', 0);
        let userObj = null;

        const matchingRows = [];
        for (let i = 1; i < rows.length; i++) {
            const credentialRow = rows[i] || [];
            if (String(credentialRow[3] || '').trim().toLowerCase() === email) matchingRows.push({ credentialRow, rowNumber: i + 1 });
        }

        // Never pick an arbitrary profile when an email is duplicated in the
        // imported student table. Staff can resolve the duplicate safely.
        if (matchingRows.length === 1) {
                const { credentialRow, rowNumber } = matchingRows[0];
                const credential = await verifySheetPassword(password, credentialRow[4]);
                if (credential.matches) {
                    const fullRows = await DatabaseService.getSheetData(`Data!A${rowNumber}:AG${rowNumber}`, 0);
                    const row = fullRows[0] || [];
                    // A sheet row may be sorted or edited between the two reads.
                    // Never issue a session using a different student's profile.
                    if (String(row[3] || '').trim().toLowerCase() !== email) {
                        return res.status(503).json({ success: false, code: 'STUDENT_RECORD_CHANGED', message: 'Your student record changed while signing in. Please retry.' });
                    }
                    if (String(row[4] || '') !== String(credentialRow[4] || '')) {
                        return res.status(503).json({ success: false, code: 'STUDENT_CREDENTIAL_CHANGED', message: 'Your account credentials changed while signing in. Please retry.' });
                    }
                    if (credential.upgradeHash) {
                        try {
                            if (usesSheetTables()) {
                                const upgraded = await MysqlSheetArchiveService.upgradeStudentPassword(email, credentialRow[4], credential.upgradeHash);
                                if (!upgraded) throw new Error('The credential row was duplicated or changed before it could be upgraded.');
                                DatabaseService.flushCache();
                            } else {
                                await DatabaseService.updateRanges([
                                    { range: `Data!E${rowNumber}`, values: [[credential.upgradeHash]] },
                                ]);
                            }
                        } catch (upgradeError) {
                            console.error('[auth/login] Could not securely upgrade a legacy password:', upgradeError.message);
                            return res.status(503).json({ success: false, code: 'PASSWORD_UPGRADE_UNAVAILABLE', message: 'We could not securely update your sign-in details right now. Please try again shortly.' });
                        }
                    }
                    userObj = {
                        name: row[1] || "Student", phone: row[2] || "N/A", email: row[3], rollNo: row[5] || "N/A",
                        joiningDate: row[6] || "N/A", course: row[7] || "N/A", branch: row[8] || "Bangalore",
                        photo: row[9] || "", homeTown: row[10] || "N/A", qualification: row[11] || "N/A",
                        stream: row[12] || "N/A", fresherStatus: row[13] || "N/A", linkedin: row[14] || "N/A",
                        instagram: row[15] || "N/A", placementReq: row[16] || "N/A", friend1Name: row[17] || "N/A",
                        friend1Phone: row[18] || "N/A", friend2Name: row[19] || "N/A", friend2Phone: row[20] || "N/A",
                        resume: row[21] || "N/A", parentName: row[22] || "N/A", parentContact: row[23] || "N/A",
                        studyStatus: row[24] || "Currently Studying", completedDate: row[25] || "N/A", age: row[26] || "N/A",
                        gender: row[27] || "N/A", certificate: row[28] || "N/A", vacancyOpen: row[29] || "", techExamAccess: row[32] || "No"
                    };
                }
        }

        if (!userObj) {
            return res.status(401).json({
                success: false,
                code: 'INVALID_CREDENTIALS',
                message: 'The email or password is incorrect.',
            });
        }
        
        const sessionVersion = await AuthSessionService.getSessionVersion(userObj.email, 0);
        const token = jwt.sign(
            { email: userObj.email, rollNo: userObj.rollNo, branch: userObj.branch, sv: sessionVersion },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );
        return res.status(200).json({ success: true, message: "Login successful!", token, user: userObj });
    } catch (error) {
        if (error?.status) return res.status(error.status).json({ success: false, code: error.code || 'STUDENT_LOGIN_FAILED', message: error.message });
        console.error('[auth/login] Login request failed:', {
            code: error?.code || null,
            status: error?.response?.status || null,
            message: error?.message || 'Unknown login error',
        });
        return res.status(503).json({ success: false, code: 'STUDENT_RECORDS_UNAVAILABLE', message: 'We could not reach the student records right now. Please try again shortly.' }); 
    }
};

const registerUser = async (req, res) => {
    try {
        const formData = req.body || {};
        const cleanEmail = String(formData.email || '').trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !formData.password) {
            return res.status(400).json({ success: false, message: 'Enter a valid email address and password.' });
        }
        if (Buffer.byteLength(String(formData.password), 'utf8') > 72) {
            return res.status(400).json({ success: false, message: 'Choose a password that is no more than 72 bytes.' });
        }
        const signature = PlacementRuleService.decodeSignatureImage(formData.placementRuleSignatureBase64);
        const submittedRollNo = String(formData.rollNo || '').trim();
        const finalRollNo = /^IPCS\s*-/i.test(submittedRollNo) ? submittedRollNo : `IPCS - ${submittedRollNo}`;
        const acceptedAt = new Date();
        const createdAt = getIndiaRegistrationTimestamp(acceptedAt);
        const place = String(formData.homeTown || '').trim() || String(formData.branch || '').trim();
        const { pdf: signedPdf, rulesHash, signedPdfHash } = PlacementRuleService.createSignedPlacementRulePdf({
            studentName: formData.name || 'Student',
            rollNumber: finalRollNo,
            branch: formData.branch || '',
            place,
            createdAt,
            signatureImage: signature.image,
            signatureDimensions: signature.dimensions,
        });
        const signedDocumentPdf = {
            filename: `IPCS_Placement_Rules_Signed_${safeFilePart(finalRollNo)}.pdf`,
            content: signedPdf,
        };
        const acceptanceRecord = {
            place,
            acceptedAt,
            rulesHash,
            signedPdfHash,
            signatureHash: signature.sha256,
            signatureImage: signature.image,
            signedPdf,
        };

        if (usesMysqlStudentAuth()) {
            if (!process.env.JWT_SECRET) return res.status(503).json({ success: false, message: 'Registration is temporarily unavailable. Please contact IPCS support.' });
            const photoUrl = await uploadRegistrationPhoto(formData);
            const result = await MysqlStudentAuth.registerStudent({ input: formData, email: cleanEmail, photoUrl, placementRuleAcceptance: acceptanceRecord });
            const token = jwt.sign(
                { email: result.user.email, rollNo: result.user.rollNo, branch: result.user.branch, sv: result.sessionVersion },
                process.env.JWT_SECRET,
                { expiresIn: '7d' },
            );
            const mail = await sendStudentWelcomeEmail({
                student: { ...result.user, place, email: result.user.email },
                createdAt,
                signedDocumentPdf,
            });
            return res.status(201).json({
                success: true,
                emailSent: mail.sent,
                message: mail.sent
                    ? 'Account created. Your IPCS and Talenzo welcome email and signed rule set are on the way.'
                    : 'Account created, but the welcome email could not be sent. Please contact your branch placement team.',
                token,
                userObj: result.user,
            });
        }
        const studentDataSourceAvailable = DatabaseService.hasSpreadsheetId('Data!A:AG');
        const jwtSecretConfigured = Boolean(process.env.JWT_SECRET);
        if (!studentDataSourceAvailable || !jwtSecretConfigured) {
            console.error('[auth/register] Student registration configuration is incomplete:', { studentDataSourceAvailable, jwtSecretConfigured });
            return res.status(503).json({ success: false, message: 'Registration is temporarily unavailable. Please contact IPCS support.' });
        }

        // Read only the email column for duplicate detection; avoid loading the
        // entire student database for every signup request.
        const emailRows = await DatabaseService.getSheetData('Data!D:D', 0);

        // Check if user already exists
        for (let i = emailRows.length - 1; i >= 1; i--) {
            const existingEmail = String(emailRows[i]?.[0] || '').trim().toLowerCase();
            if (existingEmail === cleanEmail) {
                return res.status(400).json({ success: false, message: "An account with this email already exists." });
            }
        }

        let signatureUrl = '';
        let signedPdfUrl = '';
        if (mysqlPool.isEnabled()) {
            // Verify that the acceptance store is ready before appending a student row.
            await MysqlPlacementRuleAcceptance.assertReady();
        } else {
            if (!process.env.APPS_SCRIPT_PHOTO_URL) {
                return res.status(503).json({ success: false, code: 'SIGNATURE_STORAGE_UNAVAILABLE', message: 'Signature storage is not configured. Please contact IPCS support before creating an account.' });
            }
            await ensurePlacementAcceptanceSheet();
            const filenameBase = `${safeFilePart(formData.name)}_${safeFilePart(finalRollNo)}`;
            [signatureUrl, signedPdfUrl] = await Promise.all([
                uploadRegistrationAsset({ base64: signature.image, filename: `${filenameBase}_placement_signature.jpg`, folderName: 'Student Placement Rule Signatures', mimeType: 'image/jpeg' }),
                uploadRegistrationAsset({ base64: signedPdf, filename: signedDocumentPdf.filename, folderName: 'Student Placement Rule Agreements', mimeType: 'application/pdf' }),
            ]);
            if (!signatureUrl || !signedPdfUrl) {
                return res.status(503).json({ success: false, code: 'SIGNATURE_STORAGE_FAILED', message: 'We could not save the signed placement rule set. Please try again shortly.' });
            }
        }

        let photoUrl = "";
        // Isolate Apps Script photo upload
        if (formData.photoBase64) {
             try {
                 const response = await axios.post(process.env.APPS_SCRIPT_PHOTO_URL, {
                     action: "uploadOnly", 
                     base64: formData.photoBase64.replace(/^data:image\/\w+;base64,/, ""), 
                     filename: `${formData.rollNo || 'Profile'}_Profile.jpg`, 
                     folderName: "Profile Photo", 
                     mimeType: "image/jpeg",
                     folderId: process.env.DRIVE_FOLDER_ID,
                     parentFolderId: process.env.DRIVE_FOLDER_ID
                 }, { timeout: 30000 });
                 
                 if (response.data && response.data.success) {
                     photoUrl = response.data.url;
                 }
             } catch(e) {
                 console.error("Photo upload error:", e.message);
             }
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(formData.password, salt);

        const token = jwt.sign({ email: cleanEmail, rollNo: finalRollNo || "N/A", branch: formData.branch || "Bangalore", sv: '0' }, process.env.JWT_SECRET, { expiresIn: '7d' });
        const newRow = [
            getIndiaRegistrationTimestamp(), String(formData.name || "N/A"), String(formData.phone || "N/A"), cleanEmail,           
            String(hashedPassword), String(formData.rollNo || "N/A"), formatDateInputIndia(formData.joiningDate) || "N/A", String(formData.course || "N/A"),
            String(formData.branch || "Bangalore"), String(photoUrl || ""), String(formData.homeTown || "N/A"), String(formData.qualification || "N/A"),       
            String(formData.stream || "N/A"), String(formData.fresherStatus || "N/A"), String(formData.linkedin || "N/A"), String(formData.instagram || "N/A"),           
            String(formData.placementReq || "N/A"), String(formData.friend1Name || "N/A"), String(formData.friend1Phone || "N/A"), String(formData.friend2Name || "N/A"),         
            String(formData.friend2Phone || "N/A"), "N/A", String(formData.parentName || "N/A"), String(formData.parentContact || "N/A"),       
            "Currently Studying", "N/A", String(formData.age || "N/A"), String(formData.gender || "N/A"), "N/A", "", "", "Pending"                                          
        ];

        // Append to Database
        const updatedRange = await DatabaseService.appendRowRaw('Data!A:AG', newRow);
        const appendedRowNumber = Number(String(updatedRange).match(/!A(\d+):/i)?.[1]);
        if (!Number.isInteger(appendedRowNumber) || appendedRowNumber < 2) {
            throw new Error(`Google Sheets returned an unexpected registration range: ${updatedRange}`);
        }
        const savedRows = await DatabaseService.getSheetData(`Data!A${appendedRowNumber}:AG${appendedRowNumber}`, 0);
        const savedRow = savedRows[0] || [];
        if (String(savedRow[3] || '').trim().toLowerCase() !== cleanEmail || !String(savedRow[4] || '').startsWith('$2')) {
            throw new Error(`Registration row verification failed at ${updatedRange}.`);
        }

        if (mysqlPool.isEnabled()) {
            await MysqlPlacementRuleAcceptance.insert({
                email: cleanEmail,
                name: formData.name || 'Student',
                rollNumber: finalRollNo,
                branch: formData.branch || '',
                place,
                ...acceptanceRecord,
            });
        } else {
            await DatabaseService.appendRowRaw('Placement_Rule_Acceptances!A:K', [[
                createdAt, cleanEmail, String(formData.name || 'Student'), finalRollNo,
                String(formData.branch || ''), place, rulesHash, signatureUrl, signedPdfUrl,
                signature.sha256, signedPdfHash,
            ]]);
        }

        const userObj = { name: formData.name || "Student", email: cleanEmail, rollNo: finalRollNo || "N/A", branch: formData.branch || "Bangalore", course: formData.course || "N/A", photo: photoUrl || "", vacancyOpen: "" };

        const mail = await sendStudentWelcomeEmail({ student: { ...userObj, place }, createdAt, signedDocumentPdf });
        return res.status(201).json({
            success: true,
            emailSent: mail.sent,
            message: mail.sent
                ? 'Account created. Your IPCS and Talenzo welcome email and signed rule set are on the way.'
                : 'Account created, but the welcome email could not be sent. Please contact your branch placement team.',
            token,
            userObj,
        });
    } catch (error) { 
        if (error?.status) return res.status(error.status).json({ success: false, code: error.code || 'REGISTRATION_FAILED', message: error.message });
        console.error('[auth/register] Registration failed:', {
            code: error?.code || null,
            status: error?.response?.status || null,
            message: error?.message || 'Unknown registration error',
        });
        return res.status(503).json({ success: false, code: 'REGISTRATION_SAVE_FAILED', message: 'We could not confirm that the account was saved. Please contact IPCS support before trying again.' }); 
    }
};

const getCourses = async (req, res) => {
    try {
        if (usesMysqlStudentAuth()) {
            const groupedCourses = await MysqlStudentAuth.getCourses();
            return res.status(200).json({ success: true, groupedCourses });
        }
        const rows = await DatabaseService.getSheetData("Courses!A:B");
        let groupedCourses = [];
        let currentCategory = "General";
        
        for (let i = 0; i < rows.length; i++) {
            const colA = rows[i][0] ? rows[i][0].toString().trim() : "";
            const colB = rows[i][1] ? rows[i][1].toString().trim() : "";
            if (colA !== "") {
                currentCategory = colA.replace(/^\d+\.\s*/, '').trim();
                groupedCourses.push({ category: currentCategory, courses: [] });
            } else if (colB !== "" && groupedCourses.length > 0) {
                groupedCourses[groupedCourses.length - 1].courses.push(colB);
            }
        }
        return res.status(200).json({ success: true, groupedCourses });
    } catch (error) { 
        console.error("🔍 ERROR FETCHING COURSES:", error.message); // <--- ADD THIS
        return res.status(500).json({ success: false, message: "Server error fetching courses." }); 
    }
};

const getBranches = async (req, res) => {
    try {
        if (usesMysqlStudentAuth()) {
            const groupedBranches = await MysqlStudentAuth.getBranches();
            return res.status(200).json({ success: true, groupedBranches });
        }
        const rows = await DatabaseService.getSheetData("Branches!B:C");
        let groupedBranches = [];
        
        for (let i = 1; i < rows.length; i++) {
            const region = rows[i][0] ? rows[i][0].toString().trim() : "";
            const branchName = rows[i][1] ? rows[i][1].toString().trim() : "";
            if (region !== "") {
                let regionObj = groupedBranches.find(g => g.region === region);
                if (!regionObj) {
                    regionObj = { region: region, branches: [] };
                    groupedBranches.push(regionObj);
                }
                if (branchName !== "") regionObj.branches.push(branchName);
            }
        }
        return res.status(200).json({ success: true, groupedBranches });
    } catch (error) { 
        console.error("🔍 ERROR FETCHING BRANCHES:", error.message); // <--- ADD THIS
        return res.status(500).json({ success: false, message: "Server error fetching branches." }); 
    }
};

module.exports = { loginUser, registerUser, requestPasswordReset, resetPassword, getCourses, getBranches };
