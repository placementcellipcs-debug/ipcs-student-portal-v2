const bcrypt = require('bcryptjs');
const mysqlPool = require('../config/mysqlPool');
const { formatDateTimeIndia } = require('../utils/portalDateTime');

const normalizeEmail = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase('en-US');
const quote = value => `\`${String(value).replace(/`/g, '``')}\``;

const PROFILE_FIELDS = new Map([
    ['homeTown', 'Your Home Town'],
    ['qualification', 'Qualification'],
    ['stream', 'Stream'],
    ['fresherStatus', 'Status (Fresher / Experienced)'],
    ['linkedin', 'LinkedIn Profile Link'],
    ['instagram', 'Instagram ID'],
    ['placementReq', 'Any Specific Requirement For Placement'],
    ['parentName', 'Parent name'],
    ['parentContact', 'Parent Contact'],
    ['studyStatus', 'Course Status'],
    ['completedDate', 'IPCS Course Completed Date'],
    ['age', 'Age'],
    ['gender', 'Gender'],
]);

const DOCUMENT_FIELDS = new Map([
    ['Photo', 'Profile Photo'],
    ['Resume', 'Resume'],
    ['Certificate', 'Certificate'],
]);

async function findStudentRow(connection, email, { forUpdate = false } = {}) {
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
    const [rows] = await connection.execute(
        `SELECT \`Mail ID\`, \`Password\` FROM \`Data\`
         WHERE LOWER(TRIM(\`Mail ID\`)) = ? LIMIT 2${forUpdate ? ' FOR UPDATE' : ''}`,
        [normalizedEmail],
    );
    if (!rows.length) throw Object.assign(new Error('Student profile was not found.'), { status: 404 });
    if (rows.length > 1) throw Object.assign(new Error('More than one student row uses this email. Please ask your Placement Officer to correct the duplicate before saving.'), { status: 409 });
    return rows[0];
}

async function updateStudentFields(email, values, fields) {
    const normalizedEmail = normalizeEmail(email);
    const pool = mysqlPool.getPool();
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        await findStudentRow(connection, normalizedEmail, { forUpdate: true });
        const assignments = [...fields.entries()];
        const setSql = assignments.map(([, column]) => `${quote(column)} = ?`).join(', ');
        const params = assignments.map(([key]) => String(values[key] ?? ''));
        await connection.execute(
            `UPDATE \`Data\` SET ${setSql} WHERE LOWER(TRIM(\`Mail ID\`)) = ? LIMIT 1`,
            [...params, normalizedEmail],
        );
        await connection.commit();
        return true;
    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}

async function updateProfile({ email, values }) {
    const normalizedValues = Object.fromEntries([...PROFILE_FIELDS.keys()].map(key => [key, String(values?.[key] ?? '').trim() || 'N/A']));
    await updateStudentFields(email, normalizedValues, PROFILE_FIELDS);
    return { updated: true };
}

async function saveDocument({ email, docType, url }) {
    const column = DOCUMENT_FIELDS.get(String(docType || ''));
    if (!column) throw Object.assign(new Error('Choose a valid profile document.'), { status: 400 });
    let fileUrl;
    try { fileUrl = new URL(String(url || '').trim()); } catch { throw Object.assign(new Error('The uploaded file link is invalid.'), { status: 400 }); }
    if (fileUrl.protocol !== 'https:') throw Object.assign(new Error('The uploaded file link must use HTTPS.'), { status: 400 });
    await updateStudentFields(email, { url: fileUrl.toString() }, new Map([['url', column]]));
    return { url: fileUrl.toString() };
}

async function changePassword({ email, currentPassword, newPassword }) {
    const normalizedEmail = normalizeEmail(email);
    const next = String(newPassword || '');
    if (!normalizedEmail) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
    if (Buffer.byteLength(next, 'utf8') < 8 || Buffer.byteLength(next, 'utf8') > 72) {
        throw Object.assign(new Error('Choose a password between 8 and 72 bytes.'), { status: 400 });
    }

    const connection = await mysqlPool.getPool().getConnection();
    try {
        await connection.beginTransaction();
        const student = await findStudentRow(connection, normalizedEmail, { forUpdate: true });
        let matches = String(student.Password || '') === String(currentPassword || '');
        if (!matches) {
            try { matches = await bcrypt.compare(String(currentPassword || ''), String(student.Password || '')); } catch { /* Invalid legacy password hash. */ }
        }
        if (!matches) throw Object.assign(new Error('Incorrect current password.'), { status: 400 });

        const passwordHash = await bcrypt.hash(next, await bcrypt.genSalt(10));
        const [updated] = await connection.execute(
            'UPDATE `Data` SET `Password` = ? WHERE LOWER(TRIM(`Mail ID`)) = ? LIMIT 1',
            [passwordHash, normalizedEmail],
        );
        if (!Number(updated.affectedRows)) throw new Error('MySQL did not update the student password.');

        const [sessions] = await connection.execute(
            `SELECT \`Email\`, \`Session Version\` FROM \`Auth_Sessions\`
             WHERE LOWER(TRIM(\`Email\`)) = ? LIMIT 2 FOR UPDATE`,
            [normalizedEmail],
        );
        if (sessions.length > 1) throw Object.assign(new Error('More than one session record exists for this email. Please contact IPCS support.'), { status: 409 });
        const nextVersion = String(Number(sessions[0]?.['Session Version'] || '0') + 1);
        const updatedAt = formatDateTimeIndia();
        if (sessions.length) {
            await connection.execute(
                'UPDATE `Auth_Sessions` SET `Session Version` = ?, `Updated At` = ? WHERE LOWER(TRIM(`Email`)) = ? LIMIT 1',
                [nextVersion, updatedAt, normalizedEmail],
            );
        } else {
            await connection.execute(
                'INSERT INTO `Auth_Sessions` (`Email`, `Session Version`, `Updated At`) VALUES (?, ?, ?)',
                [normalizedEmail, nextVersion, updatedAt],
            );
        }
        await connection.commit();
        return { changed: true };
    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}

module.exports = { changePassword, saveDocument, updateProfile };
