const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '../..');
const studentBackend = path.join(projectRoot, 'backend');
const tpoBackend = path.resolve(projectRoot, '../IPCS TPO Portal/backend');
const requireFromStudentBackend = name => require(require.resolve(name, { paths: [studentBackend] }));
const { google } = requireFromStudentBackend('googleapis');
const dotenv = requireFromStudentBackend('dotenv');
dotenv.config({ path: path.join(studentBackend, '.env') });
const poolManager = require(path.join(studentBackend, 'config/mysqlPool'));

const studentEnv = dotenv.parse(fs.readFileSync(path.join(studentBackend, '.env')));
const tpoEnv = dotenv.parse(fs.readFileSync(path.join(tpoBackend, '.env')));
const auth = new google.auth.JWT({
    email: tpoEnv.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: String(tpoEnv.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
});
const spreadsheetId = tpoEnv.PORTAL_AUDIT_SPREADSHEET_ID || '11FH7p5rYIc0EmKvT6fd0PIIoc2ns8Vj-EjksX1BLZ-w';
const sourceKey = 'tpo_portal_audit';
const tabName = 'Portal_Audit_Log';

function columnLabel(number) {
    let n = Math.max(1, Number(number) || 1);
    let label = '';
    while (n > 0) {
        n -= 1;
        label = String.fromCharCode(65 + (n % 26)) + label;
        n = Math.floor(n / 26);
    }
    return label;
}

function nonempty(row) {
    return (row || []).some(value => String(value ?? '') !== '');
}

function normalizeHeader(value) {
    return String(value || '').normalize('NFKC').trim().toLowerCase()
        .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function makeFields(headers, cells) {
    const fields = {};
    for (let index = 0; index < headers.length; index += 1) {
        const base = String(headers[index] || '').trim();
        if (!base) continue;
        let name = base;
        let suffix = 2;
        while (Object.prototype.hasOwnProperty.call(fields, name)) name = `${base}#${suffix++}`;
        fields[name] = cells[index] ?? '';
    }
    return fields;
}

function fingerprint(headers, cells) {
    const safeCells = cells.map((value, index) => (
        ['password', 'password_hash'].includes(normalizeHeader(headers[index]))
            ? (value ? '[password-hash-present]' : '')
            : value
    ));
    return crypto.createHash('sha256').update(JSON.stringify({ headers, cells: safeCells })).digest('hex');
}

async function main() {
    if (!process.argv.includes('--apply')) {
        throw new Error('This catch-up writes to MySQL. Re-run with --apply after reviewing the operation.');
    }

    const pool = poolManager.getPool();
    try {
        const [[latestRun]] = await pool.execute(
            "SELECT id, status, record_count FROM source_import_runs ORDER BY started_at DESC LIMIT 1",
        );
        if (!latestRun || latestRun.status !== 'completed') throw new Error('A completed full source snapshot is required before audit catch-up.');
        const [[manifest]] = await pool.execute(
            'SELECT headers_json, imported_record_count FROM source_sheet_manifest WHERE source_key = ? AND tab_name = ? LIMIT 1',
            [sourceKey, tabName],
        );
        if (!manifest) throw new Error('The Portal_Audit_Log tab is not present in the full source snapshot.');
        const headers = typeof manifest.headers_json === 'string' ? JSON.parse(manifest.headers_json) : manifest.headers_json;
        const [[lastRecord]] = await pool.execute(
            'SELECT MAX(sheet_row_number) AS max_row FROM source_sheet_records WHERE source_key = ? AND tab_name = ?',
            [sourceKey, tabName],
        );
        const nextRow = Number(lastRecord.max_row || 1) + 1;
        const sheets = google.sheets({ version: 'v4', auth });
        const metadata = await sheets.spreadsheets.get({
            spreadsheetId,
            fields: 'sheets(properties(title,gridProperties(columnCount)))',
        });
        const sheet = (metadata.data.sheets || []).find(item => item.properties.title === tabName);
        if (!sheet) throw new Error('The source audit tab was not found.');
        const endColumn = columnLabel(sheet.properties.gridProperties?.columnCount || headers.length);
        const range = `'${tabName.replace(/'/g, "''")}'!A${nextRow}:${endColumn}`;
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId,
            range,
            majorDimension: 'ROWS',
            valueRenderOption: 'FORMATTED_VALUE',
        });
        const rows = response.data.values || [];
        const width = Math.max(headers.length, rows.reduce((current, row) => Math.max(current, (row || []).length), 0));
        const records = [];
        for (let index = 0; index < rows.length; index += 1) {
            const row = rows[index] || [];
            if (!nonempty(row)) continue;
            const cells = Array.from({ length: width }, (_, cellIndex) => row[cellIndex] ?? '');
            const rowData = { fields: makeFields(headers, cells), cells };
            records.push([
                sourceKey, tabName, nextRow + index, JSON.stringify(rowData),
                fingerprint(headers, cells), latestRun.id,
            ]);
        }

        if (records.length) {
            await pool.query(
                `INSERT INTO source_sheet_records
                    (source_key, tab_name, sheet_row_number, row_data_json, row_fingerprint, imported_run_id)
                 VALUES ?
                 ON DUPLICATE KEY UPDATE row_data_json = VALUES(row_data_json),
                    row_fingerprint = VALUES(row_fingerprint), imported_run_id = VALUES(imported_run_id),
                    imported_at = CURRENT_TIMESTAMP`,
                [records],
            );
            await pool.execute(
                'UPDATE source_sheet_manifest SET imported_record_count = imported_record_count + ?, imported_at = CURRENT_TIMESTAMP WHERE source_key = ? AND tab_name = ?',
                [records.length, sourceKey, tabName],
            );
            await pool.execute(
                'UPDATE source_import_runs SET record_count = record_count + ? WHERE id = ?',
                [records.length, latestRun.id],
            );
        }
        console.log(JSON.stringify({ status: 'completed', auditRowsAdded: records.length, firstSheetRow: records[0]?.[2] || null, lastSheetRow: records.at(-1)?.[2] || null }));
        console.log('Only appended Portal_Audit_Log rows were read from Sheets. No sheet values were written.');
    } finally {
        await poolManager.close();
    }
}

main().catch(error => {
    console.error(`Audit catch-up failed: ${String(error?.message || 'Unknown error').slice(0, 1000)}`);
    process.exitCode = 1;
});
