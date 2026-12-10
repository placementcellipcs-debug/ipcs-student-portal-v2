const fs = require('fs');
const path = require('path');
const DatabaseService = require('./dbService');
const mysqlPool = require('../config/mysqlPool');
const { createEmailTransport, getEmailFrom } = require('./emailTransport');

const normalize = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const parseJson = value => {
    if (value && typeof value === 'object') return value;
    try { return JSON.parse(value || '{}'); } catch { return {}; }
};
const filePath = (...parts) => path.resolve(__dirname, '../../frontend/src/assets', ...parts);

function parseAssignments(value) {
    let source = value;
    if (typeof source === 'string') {
        const trimmed = source.trim();
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) source = parsed;
            } catch { /* Accept the legacy comma-separated format below. */ }
        }
        if (typeof source === 'string') source = source.split(/[,;|]/);
    }
    if (!Array.isArray(source)) source = [];
    return source.map(item => normalize(item)).filter(Boolean);
}

function matchesBranch(record, branch) {
    const wanted = normalize(branch);
    if (!wanted) return false;
    const assigned = parseAssignments(record.assignedBranches);
    return normalize(record.sittingBranch) === wanted || assigned.includes(wanted) || assigned.includes('all branches');
}

function emailsForRecords(records, branch, type) {
    const found = new Set();
    for (const record of records) {
        const role = normalize(record.role);
        const source = normalize(record.source);
        const isMatch = type === 'manager'
            ? (role.includes('manager') || role.includes('branch head') || role.includes('branch incharge'))
            : (role.includes('tpo') || source.endsWith(':contact'));
        const email = String(record.email || '').trim().toLowerCase();
        if (isMatch && validEmail(email) && matchesBranch(record, branch)) found.add(email);
    }
    return [...found];
}

async function resolveWelcomeCc(branch) {
    if (mysqlPool.isEnabled()) {
        const branchKey = normalize(branch);
        const [branchRows] = await mysqlPool.query('SELECT id FROM branches WHERE normalized_name = ? LIMIT 1', [branchKey]);
        const branchId = branchRows[0]?.id;
        if (!branchId) return { managerEmails: [], tpoEmails: [] };
        const [rows] = await mysqlPool.query(
            `SELECT u.email, u.role, u.position_title, u.sitting_branch_id, u.metadata,
                    EXISTS (SELECT 1 FROM user_branch_assignments uba WHERE uba.user_id = u.id AND uba.branch_id = ?) AS assigned_to_branch
             FROM users u
             WHERE u.status = 'active' AND u.email IS NOT NULL
               AND (u.sitting_branch_id = ? OR EXISTS (
                    SELECT 1 FROM user_branch_assignments uba WHERE uba.user_id = u.id AND uba.branch_id = ?
               ))`,
            [branchId, branchId, branchId],
        );
        const records = rows.map(row => {
            const metadata = parseJson(row.metadata);
            return {
                email: row.email,
                role: `${row.role || ''} ${row.position_title || ''} ${metadata.fields?.Role || ''}`,
                source: metadata.source || '',
                sittingBranch: row.sitting_branch_id === branchId ? branch : '',
                assignedBranches: Number(row.assigned_to_branch) ? [branch] : [],
            };
        });
        return {
            managerEmails: emailsForRecords(records.filter(row => normalize(row.source).endsWith(':user')), branch, 'manager'),
            tpoEmails: emailsForRecords(records.filter(row => normalize(row.source).endsWith(':contact')), branch, 'tpo'),
        };
    }

    const [userResult, contactResult] = await Promise.allSettled([
        DatabaseService.getSheetData('User!A:W', 0),
        DatabaseService.getSheetData('Contact!A:O', 0),
    ]);
    const toRecords = result => {
        if (result.status !== 'fulfilled' || !Array.isArray(result.value) || result.value.length < 2) return [];
        const headers = result.value[0].map(header => normalize(header));
        return result.value.slice(1).map(cells => {
            const fields = Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? '']));
            return {
                email: fields.email || fields['mail id'],
                role: fields.role || '',
                source: result === contactResult ? 'shared_operations:contact' : 'shared_operations:user',
                sittingBranch: fields.sitting_branch || fields['sitting branch'] || '',
                assignedBranches: fields.assigned_branches || fields['assigned branches'] || '',
            };
        });
    };
    return {
        managerEmails: emailsForRecords(toRecords(userResult), branch, 'manager'),
        tpoEmails: emailsForRecords(toRecords(contactResult), branch, 'tpo'),
    };
}

function buildWelcomeEmail({ student, createdAt, signedDocumentPdf }) {
    const name = escapeHtml(student.name || 'Student');
    const rollNumber = escapeHtml(student.rollNo || 'Not provided');
    const branch = escapeHtml(student.branch || 'Not provided');
    const course = escapeHtml(student.course || 'Not provided');
    const place = escapeHtml(student.place || 'Not provided');
    const date = escapeHtml(createdAt || 'Today');
    const logo = fs.existsSync(filePath('ipcs-global-logo.png'));
    const talenzoLogo = fs.existsSync(filePath('talenzo-brand-mark.png'));
    const brand = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center"><tr>${logo ? '<td style="padding:0 12px"><img src="cid:ipcs-global-logo" width="122" alt="IPCS Global" style="display:block;width:122px;height:auto;border:0"></td>' : '<td style="padding:0 12px;font-weight:bold;color:#fff">IPCS GLOBAL</td>'}${talenzoLogo ? '<td style="padding:0 12px"><img src="cid:talenzo-brand-mark" width="104" alt="Talenzo" style="display:block;width:104px;height:auto;border:0"></td>' : ''}</tr></table>`;
    const text = `Welcome to IPCS Global and Talenzo, ${student.name || 'Student'}!\n\nYour student portal account has been created.\nName: ${student.name}\nRoll number: ${student.rollNo}\nCourse: ${student.course}\nBranch: ${student.branch}\nPlace: ${student.place}\nAccount created: ${createdAt}\n\nYour signed IPCS Placement Rule Set is attached as a static PDF for your records. Sign in at https://ipcstalenzo.com to continue.\n\nIPCS Global | Talenzo Student Portal`;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head><body style="margin:0;padding:28px 12px;background:#edf3f8;font-family:Arial,Helvetica,sans-serif;color:#122033"><div style="display:none;max-height:0;overflow:hidden;opacity:0">Your IPCS Global student portal account is ready. Your signed placement rules are attached.</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center"><table role="presentation" width="620" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:620px;background:#fff;border:1px solid #dbe5ef;border-radius:18px;overflow:hidden"><tr><td align="center" style="padding:24px 20px;background:#0a1930">${brand}<div style="margin-top:17px;color:#72d4fa;font-size:10px;font-weight:bold;letter-spacing:2px">STUDENT PLACEMENT PORTAL</div></td></tr><tr><td style="padding:32px 36px 6px"><div style="font-size:12px;font-weight:bold;letter-spacing:1px;color:#0784b9;text-transform:uppercase">A new chapter starts here</div><h1 style="margin:9px 0 12px;font-size:27px;line-height:1.22;color:#10243b">Welcome, ${name}!</h1><p style="margin:0;color:#54677d;font-size:15px;line-height:1.7">Your student account is ready. Use the IPCS Global and Talenzo portal to follow placement opportunities, events, learning updates, and your progress.</p></td></tr><tr><td style="padding:22px 36px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f4f8fc;border:1px solid #e1eaf2;border-radius:12px"><tr><td colspan="2" style="padding:15px 18px 8px;color:#0784b9;font-size:11px;font-weight:bold;letter-spacing:1px">YOUR REGISTRATION</td></tr><tr><td style="padding:7px 18px;color:#687b8f;font-size:13px">Student</td><td align="right" style="padding:7px 18px;color:#14283f;font-size:13px;font-weight:bold">${name}</td></tr><tr><td style="padding:7px 18px;color:#687b8f;font-size:13px">Roll number</td><td align="right" style="padding:7px 18px;color:#14283f;font-size:13px;font-weight:bold">${rollNumber}</td></tr><tr><td style="padding:7px 18px;color:#687b8f;font-size:13px">Course</td><td align="right" style="padding:7px 18px;color:#14283f;font-size:13px;font-weight:bold">${course}</td></tr><tr><td style="padding:7px 18px;color:#687b8f;font-size:13px">Branch</td><td align="right" style="padding:7px 18px;color:#14283f;font-size:13px;font-weight:bold">${branch}</td></tr><tr><td style="padding:7px 18px 15px;color:#687b8f;font-size:13px">Place and account date</td><td align="right" style="padding:7px 18px 15px;color:#14283f;font-size:13px;font-weight:bold">${place} · ${date}</td></tr></table></td></tr><tr><td style="padding:22px 36px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#eaf8ff;border-left:4px solid #1ba8dc;border-radius:8px"><tr><td style="padding:15px 17px"><div style="color:#143651;font-size:14px;font-weight:bold">Your signed rule set is attached</div><div style="padding-top:5px;color:#526c80;font-size:12px;line-height:1.6">The attachment includes the official IPCS Placement Rule Set and a static acceptance page with the details and signature you submitted.</div><div style="padding-top:8px;color:#143651;font-size:12px;font-weight:bold">${escapeHtml(signedDocumentPdf.filename)}</div></td></tr></table></td></tr><tr><td align="center" style="padding:24px 36px 0"><a href="https://ipcstalenzo.com" style="display:inline-block;padding:13px 23px;background:#087eae;border-radius:9px;color:#fff;text-decoration:none;font-size:14px;font-weight:bold">Open Student Portal&nbsp; &#8594;</a></td></tr><tr><td style="padding:25px 36px 28px"><p style="margin:0;color:#6d7f91;font-size:12px;line-height:1.65">We’re glad to have you with us. Keep your account details secure, and contact your branch placement team if you need help.</p><div style="margin-top:18px;padding-top:15px;border-top:1px solid #e5ecf2;color:#8291a0;font-size:11px;line-height:1.6;text-align:center">IPCS Global · Talenzo Student Portal<br>This is an automated account welcome email.</div></td></tr></table></td></tr></table></body></html>`;
    const attachments = [{ filename: signedDocumentPdf.filename, content: signedDocumentPdf.content, contentType: 'application/pdf' }];
    if (logo) attachments.push({ filename: 'ipcs-global-logo.png', path: filePath('ipcs-global-logo.png'), cid: 'ipcs-global-logo' });
    if (talenzoLogo) attachments.push({ filename: 'talenzo-brand-mark.png', path: filePath('talenzo-brand-mark.png'), cid: 'talenzo-brand-mark' });
    return { subject: 'Welcome to IPCS Global and Talenzo', text, html, attachments };
}

async function sendStudentWelcomeEmail({ student, createdAt, signedDocumentPdf }) {
    let contacts = { managerEmails: [], tpoEmails: [] };
    try {
        contacts = await resolveWelcomeCc(student.branch);
    } catch (error) {
        console.error('[auth/register] Could not resolve branch welcome-email CC recipients:', error.message);
    }
    try {
        const cc = [...new Set([...contacts.managerEmails, ...contacts.tpoEmails])]
            .filter(email => email !== String(student.email || '').trim().toLowerCase());
        if (!contacts.managerEmails.length) console.warn(`[auth/register] No branch manager email matched branch "${student.branch}".`);
        if (!contacts.tpoEmails.length) console.warn(`[auth/register] No assigned TPO email matched branch "${student.branch}".`);
        const message = buildWelcomeEmail({ student, createdAt, signedDocumentPdf });
        await createEmailTransport().sendMail({
            from: getEmailFrom(),
            to: student.email,
            cc: cc.length ? cc : undefined,
            subject: message.subject,
            text: message.text,
            html: message.html,
            attachments: message.attachments,
        });
        return {
            sent: true,
            ccCount: cc.length,
            branchManagerMatched: contacts.managerEmails.length > 0,
            assignedTpoMatched: contacts.tpoEmails.length > 0,
        };
    } catch (error) {
        console.error('[auth/register] Welcome email could not be sent:', {
            code: error.code || null,
            responseCode: error.responseCode || null,
            message: error.message || 'Unknown email failure',
        });
        return { sent: false, ccCount: 0, branchManagerMatched: false, assignedTpoMatched: false };
    }
}

module.exports = { buildWelcomeEmail, emailsForRecords, matchesBranch, resolveWelcomeCc, sendStudentWelcomeEmail };
