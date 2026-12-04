const crypto = require('crypto');
const mysqlPool = require('../config/mysqlPool');
const { hashSheetPassword } = require('../services/sheetPasswordService');

const quote = value => `\`${String(value).replace(/`/g, '``')}\``;
const isBcryptHash = value => /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(String(value || ''))
    || /^\$bcrypt-sha256\$\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(String(value || ''));
const normalizeEmail = value => String(value || '').trim().toLowerCase();
const rowSignature = (headers, row) => crypto.createHash('sha256')
    .update(JSON.stringify(headers.map(header => row[header] ?? null)))
    .digest('hex');

async function hashInBatches(rows, concurrency = 12) {
    const output = new Array(rows.length);
    for (let start = 0; start < rows.length; start += concurrency) {
        const batch = rows.slice(start, start + concurrency);
        const hashes = await Promise.all(batch.map(row => hashSheetPassword(row.password)));
        hashes.forEach((hash, index) => { output[start + index] = hash; });
    }
    return output;
}

async function main() {
    if (String(process.env.MYSQL_SHEET_ARCHIVE_ENABLED || '').trim().toLowerCase() !== 'true') {
        throw new Error('This migration is only for the imported MySQL sheet archive.');
    }
    const apply = process.argv.includes('--apply');
    const pool = mysqlPool.getPool();
    const [columns] = await pool.query('SHOW COLUMNS FROM `Data`');
    const headers = columns.map(column => column.Field);
    const emailColumn = headers[3];
    const passwordColumn = headers[4];
    if (!emailColumn || !passwordColumn) throw new Error('The student archive does not have the expected email and password columns.');

    const [tableStatus] = await pool.query("SHOW TABLE STATUS LIKE 'Data'");
    if (String(tableStatus[0]?.Engine || '').toLowerCase() !== 'innodb') throw new Error('The student archive must use InnoDB for the all-or-nothing migration.');

    const [rows] = await pool.execute(
        'SELECT * FROM `Data` ' +
        `WHERE COALESCE(${quote(passwordColumn)}, '') <> '' ORDER BY ${quote(emailColumn)}`,
    );
    const legacyRows = rows
        .filter(row => !isBcryptHash(row[passwordColumn]))
        .map(row => ({ row, email: row[emailColumn], password: row[passwordColumn], signature: rowSignature(headers, row) }));
    const blankEmailCount = legacyRows.filter(row => !normalizeEmail(row.email)).length;
    const over72Count = legacyRows.filter(row => Buffer.byteLength(String(row.password), 'utf8') > 72).length;
    const emailCounts = new Map();
    for (const row of rows) {
        const email = normalizeEmail(row[emailColumn]);
        if (email) emailCounts.set(email, (emailCounts.get(email) || 0) + 1);
    }
    const duplicateEmailCount = [...emailCounts.values()].filter(count => count > 1).length;
    const summary = {
        mode: apply ? 'apply' : 'preview',
        legacyPasswords: legacyRows.length,
        alreadyHashed: rows.length - legacyRows.length,
        blankPasswords: Number((await pool.execute("SELECT SUM(COALESCE(`Password`, '') = '') AS total FROM `Data`").then(([result]) => result[0]?.total)) || 0),
        legacyPasswordsWithoutEmail: blankEmailCount,
        duplicateEmailGroups: duplicateEmailCount,
        legacyPasswordsOver72Bytes: over72Count,
    };
    if (duplicateEmailCount) {
        throw new Error(`Preflight refused the migration: ${JSON.stringify(summary)}`);
    }
    if (!apply) {
        console.log(JSON.stringify({ ...summary, changed: false, nextStep: 'Run with --apply to migrate these credentials atomically.' }, null, 2));
        return;
    }

    // Hash outside the write transaction to keep row locks short. During the
    // transaction, recheck the selected credentials and roll back on any drift.
    const hashes = await hashInBatches(legacyRows);
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        const [current] = await connection.execute(
            'SELECT * FROM `Data` ' +
            `WHERE COALESCE(${quote(passwordColumn)}, '') <> '' FOR UPDATE`,
        );
        const currentLegacy = current.filter(row => !isBcryptHash(row[passwordColumn]));
        if (currentLegacy.length !== legacyRows.length) throw new Error('Student credentials changed during migration preflight.');
        const currentSignatures = currentLegacy.map(row => rowSignature(headers, row)).sort();
        const expectedSignatures = legacyRows.map(row => row.signature).sort();
        if (currentSignatures.some((signature, index) => signature !== expectedSignatures[index])) {
            throw new Error('Student credentials changed during migration preflight.');
        }

        let changed = 0;
        const hashesBySignature = new Map();
        legacyRows.forEach((row, index) => {
            const entries = hashesBySignature.get(row.signature) || [];
            entries.push(hashes[index]);
            hashesBySignature.set(row.signature, entries);
        });

        const emailRows = legacyRows.filter(row => normalizeEmail(row.email));
        for (let start = 0; start < emailRows.length; start += 100) {
            const batch = emailRows.slice(start, start + 100);
            const cases = batch.map(() => `WHEN LOWER(TRIM(${quote(emailColumn)})) = ? AND ${quote(passwordColumn)} = ? THEN ?`).join(' ');
            const whereEmails = batch.map(() => 'LOWER(TRIM(' + quote(emailColumn) + ')) = ?').join(' OR ');
            const sql = `UPDATE \`Data\` SET ${quote(passwordColumn)} = CASE ${cases} ELSE ${quote(passwordColumn)} END WHERE ${whereEmails}`;
            const values = [];
            for (const row of batch) {
                const hash = hashesBySignature.get(row.signature)?.shift();
                if (!hash) throw new Error('A credential hash was missing; rolling back.');
                values.push(normalizeEmail(row.email), row.password, hash);
            }
            values.push(...batch.map(row => normalizeEmail(row.email)));
            const [result] = await connection.execute(sql, values);
            changed += Number(result.affectedRows || 0);
            if (Number(result.affectedRows || 0) !== batch.length) throw new Error('A student credential did not update exactly once; rolling back.');
        }

        const anonymousRows = legacyRows.filter(row => !normalizeEmail(row.email));
        for (const row of anonymousRows) {
            const hash = hashesBySignature.get(row.signature)?.shift();
            if (!hash) throw new Error('A credential hash was missing; rolling back.');
            const predicates = headers.map(header => `${quote(header)} <=> ?`).join(' AND ');
            const values = [hash, ...headers.map(header => row.row[header] ?? null)];
            const [result] = await connection.execute(
                `UPDATE \`Data\` SET ${quote(passwordColumn)} = ? WHERE ${predicates} LIMIT 1`,
                values,
            );
            changed += Number(result.affectedRows || 0);
            if (Number(result.affectedRows || 0) !== 1) throw new Error('A student record without email did not update exactly once; rolling back.');
        }
        if (changed !== legacyRows.length) throw new Error('The updated credential count did not match preflight; rolling back.');
        await connection.commit();
        console.log(JSON.stringify({ ...summary, status: 'committed', changed }, null, 2));
    } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
    } finally {
        connection.release();
    }
}

main()
    .catch(error => {
        console.error('Credential migration failed: ' + error.message);
        process.exitCode = 1;
    })
    .finally(() => mysqlPool.close().catch(() => {}));
