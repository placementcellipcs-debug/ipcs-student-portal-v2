const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const mysqlPool = require('../config/mysqlPool');

const SOURCE_BY_TAB = new Map();
const register = (key, tabs) => tabs.forEach(tab => SOURCE_BY_TAB.set(normalizeTab(tab), key));
const normalizeTab = value => String(value || '').trim().replace(/^'+|'+$/g, '').replace(/''/g, "'").toLowerCase().replace(/[^a-z0-9]/g, '');

register('shared_student_data', ['Data', 'Leave_Applications', 'Student_Diary']);
register('shared_placement', [
    'NewsLetter', 'Event', 'Drive_Registration', 'Opening_Applied', 'Clients', 'TPO_Log', 'Placed_Students',
    'TPO_Stats', 'Corporate Training Inquiries', 'Hiring Inquiries',
]);
register('shared_learning', [
    'Courses', 'Study_Materials', 'Talentino_Schedule', 'Talentino_Attendance', 'Talentino_Online_Attendance',
    'Aptitude_Questions', 'Aptitude_Results', 'Talentino_Questions', 'Talentino_Results', 'Tech_Questions',
    'Tech_Results', 'Training', 'Batches', 'Topics', 'Sessions', 'Attendance', 'Progress', 'Topic_Progress',
    'Diary', 'Assignments', 'Assessments', 'Certificates', 'Activities', 'Assessment_Results',
    'Attendance_Corrections', 'Audit_Log', 'Certificate_Requests', 'Trainer_Remarks', 'Talentino_Daily_Report_Log',
]);
register('shared_operations', [
    'Contact', 'User', 'Branches', 'Issues', 'Security_Logs', 'Auth_Sessions', 'Password_Reset_Tokens', 'Mail',
    'EmailQueue', 'EmailQuotaUsage', 'MailDeliveryAttempts', 'Mail_Usage_Dashboard', 'Mail_Usage_History',
    'Trainer/TL_Log', 'Placement_Audit_Log', 'TPO_Delete_Requests', 'Student_Edit_Requests',
]);

const jsonValue = value => typeof value === 'string' ? JSON.parse(value) : value;
const columnIndex = label => String(label || 'A').toUpperCase().split('').reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
const columnLabel = number => {
    let value = Number(number) + 1;
    let label = '';
    while (value > 0) {
        value -= 1;
        label = String.fromCharCode(65 + (value % 26)) + label;
        value = Math.floor(value / 26);
    }
    return label;
};
const makeSheetsApi = () => {
    const values = {
        async get(params = {}) {
            return { data: { range: params.range, majorDimension: 'ROWS', values: await MysqlSheetArchiveService.getValues(params.range) } };
        },
        async batchGet(params = {}) {
            const valueRanges = await Promise.all((params.ranges || []).map(async range => ({
                range,
                majorDimension: 'ROWS',
                values: await MysqlSheetArchiveService.getValues(range),
            })));
            return { data: { valueRanges } };
        },
        async update(params = {}) {
            const input = params.requestBody?.values || params.resource?.values || [];
            const matrix = Array.isArray(input?.[0]) ? input : [input];
            const parsed = parseRange(params.range);
            const updates = matrix.map((row, offset) => ({
                range: `${parsed.tabName}!${columnLabel(parsed.startColumn)}${parsed.startRow + offset}:${columnLabel(parsed.startColumn + row.length - 1)}${parsed.startRow + offset}`,
                values: [row],
            }));
            await MysqlSheetArchiveService.updateRanges(updates);
            return { data: { updatedRange: params.range, updatedRows: matrix.length, updatedCells: matrix.reduce((sum, row) => sum + row.length, 0) } };
        },
        async batchUpdate(params = {}) {
            const updates = params.requestBody?.data || [];
            await MysqlSheetArchiveService.updateRanges(updates.map(update => ({ range: update.range, values: update.values || [] })));
            return { data: { totalUpdatedRows: updates.length, totalUpdatedCells: updates.reduce((sum, update) => sum + (update.values || []).reduce((cells, row) => cells + row.length, 0), 0) } };
        },
        async append(params = {}) {
            const input = params.requestBody?.values || params.resource?.values || [];
            const matrix = Array.isArray(input?.[0]) ? input : [input];
            for (const row of matrix) await MysqlSheetArchiveService.appendRow(params.range, row);
            return { data: { updates: { updatedRows: matrix.length } } };
        },
    };
    return { spreadsheets: { values } };
};
const normalizeHeader = value => String(value || '').normalize('NFKC').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const quoteIdentifier = value => `\`${String(value).replace(/`/g, '``')}\``;

async function syncPerSheetTable(connection, sourceKey, tabName, rowNumber, cells, rowFingerprint, runId) {
    let registry;
    try {
        [[registry]] = await connection.execute(
            'SELECT table_name, column_map_json FROM source_sheet_table_registry WHERE source_key = ? AND tab_name = ? LIMIT 1',
            [sourceKey, tabName],
        );
    } catch (error) {
        if (error.code === 'ER_NO_SUCH_TABLE') return false;
        throw error;
    }
    if (!registry) return false;
    const columnMap = jsonValue(registry.column_map_json) || [];
    const rawCells = [...cells];
    const columns = ['source_row_number', 'raw_cells_json', 'row_fingerprint', 'source_import_run_id', ...columnMap.map(column => column.column_name)];
    const values = [Number(rowNumber), JSON.stringify(rawCells), rowFingerprint, String(runId), ...columnMap.map(column => String(rawCells[column.index] ?? ''))];
    const updates = columns.slice(1).map(column => `${quoteIdentifier(column)} = VALUES(${quoteIdentifier(column)})`).join(', ');
    await connection.execute(
        `INSERT INTO ${quoteIdentifier(registry.table_name)} (${columns.map(quoteIdentifier).join(', ')})
         VALUES (${columns.map(() => '?').join(', ')})
         ON DUPLICATE KEY UPDATE ${updates}`,
        values,
    );
    return true;
}

function parseRange(range) {
    const value = String(range || '');
    const bang = value.lastIndexOf('!');
    if (bang < 0) throw new Error(`Invalid sheet range: ${value}`);
    const rawTab = value.slice(0, bang);
    const tabName = rawTab.replace(/^'/, '').replace(/'$/, '').replace(/''/g, "'");
    const a1 = value.slice(bang + 1).replace(/\$/g, '').toUpperCase();
    const match = a1.match(/^([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/);
    if (!match) throw new Error(`Unsupported sheet range: ${value}`);
    const [, startColumn, startRow, endColumn, endRow] = match;
    const hasRange = a1.includes(':');
    const resolvedStartRow = startRow ? Number(startRow) : 1;
    const resolvedStartColumn = startColumn ? columnIndex(startColumn) : 0;
    return {
        tabName,
        startColumn: resolvedStartColumn,
        startRow: resolvedStartRow,
        endColumn: endColumn ? columnIndex(endColumn) : hasRange ? null : resolvedStartColumn,
        endRow: endRow ? Number(endRow) : hasRange ? null : resolvedStartRow,
    };
}

function sourceKeyFor(tabName) {
    const normalized = normalizeTab(tabName);
    if (normalized.startsWith('gamepal')) return 'student_gamepal';
    const sourceKey = SOURCE_BY_TAB.get(normalized);
    if (!sourceKey) throw new Error(`No MySQL source archive is mapped for worksheet ${tabName}.`);
    return sourceKey;
}

function getSourceKeyForRange(range) {
    return sourceKeyFor(parseRange(range).tabName);
}

function makeFields(headers, cells) {
    const fields = {};
    for (let index = 0; index < headers.length; index += 1) {
        const header = String(headers[index] || '').trim();
        if (!header) continue;
        let key = header;
        let suffix = 2;
        while (Object.prototype.hasOwnProperty.call(fields, key)) key = `${header}#${suffix++}`;
        fields[key] = cells[index] ?? '';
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

function parseRecord(value) {
    const parsed = jsonValue(value) || {};
    return Array.isArray(parsed.cells) ? parsed.cells : [];
}

class MysqlSheetArchiveService {
    static async getValues(range) {
        const parsedRange = parseRange(range);
        const sourceKey = sourceKeyFor(parsedRange.tabName);
        const pool = mysqlPool.getPool();
        const [manifests] = await pool.execute(
            'SELECT headers_json, header_row_number FROM source_sheet_manifest WHERE source_key = ? AND tab_name = ? LIMIT 1',
            [sourceKey, parsedRange.tabName],
        );
        if (!manifests.length) return [];
        const manifest = manifests[0];
        const headers = jsonValue(manifest.headers_json) || [];
        let projection;
        try {
            [[projection]] = await pool.execute(
                'SELECT table_name FROM source_sheet_table_registry WHERE source_key = ? AND tab_name = ? LIMIT 1',
                [sourceKey, parsedRange.tabName],
            );
        } catch (error) {
            if (error.code !== 'ER_NO_SUCH_TABLE') throw error;
        }
        let records;
        if (projection) {
            const table = quoteIdentifier(projection.table_name);
            const [projectedRows] = await pool.query(`SELECT source_row_number AS sheet_row_number, raw_cells_json FROM ${table} ORDER BY source_row_number`);
            records = projectedRows.map(record => ({ sheet_row_number: record.sheet_row_number, cells: jsonValue(record.raw_cells_json) || [] }));
        } else {
            const [archivedRows] = await pool.execute(
                'SELECT sheet_row_number, row_data_json FROM source_sheet_records WHERE source_key = ? AND tab_name = ? ORDER BY sheet_row_number',
                [sourceKey, parsedRange.tabName],
            );
            records = archivedRows.map(record => ({ sheet_row_number: record.sheet_row_number, cells: parseRecord(record.row_data_json) }));
        }
        const rowsByNumber = new Map(records.map(record => [Number(record.sheet_row_number), record.cells]));
        const lastRecordRow = records.length ? Number(records[records.length - 1].sheet_row_number) : 0;
        const lastRow = Math.max(Number(manifest.header_row_number || 0), lastRecordRow);
        const endRow = Math.min(parsedRange.endRow || lastRow, lastRow);
        const endColumn = parsedRange.endColumn === null
            ? Math.max(headers.length - 1, records.reduce((max, record) => Math.max(max, record.cells.length - 1), -1), parsedRange.startColumn)
            : parsedRange.endColumn;
        if (endRow < parsedRange.startRow || endColumn < parsedRange.startColumn) return [];

        const output = [];
        for (let rowNumber = parsedRange.startRow; rowNumber <= endRow; rowNumber += 1) {
            let cells = rowNumber === Number(manifest.header_row_number)
                ? headers
                : rowsByNumber.get(rowNumber) || [];
            cells = Array.from({ length: endColumn - parsedRange.startColumn + 1 }, (_, offset) => (
                cells[parsedRange.startColumn + offset] ?? ''
            ));
            output.push(cells);
        }
        return output;
    }

    static async ensureTab(tabName, headers) {
        const sourceKey = sourceKeyFor(tabName);
        const pool = mysqlPool.getPool();
        const [found] = await pool.execute(
            'SELECT headers_json, header_row_number FROM source_sheet_manifest WHERE source_key = ? AND tab_name = ? LIMIT 1',
            [sourceKey, tabName],
        );
        if (found.length) {
            const current = jsonValue(found[0].headers_json) || [];
            if (current.length && JSON.stringify(current) !== JSON.stringify(headers)) {
                throw new Error(`Worksheet ${tabName} exists in MySQL with different headers; refusing to overwrite it.`);
            }
            if (current.length) return true;
            await pool.execute(
                'UPDATE source_sheet_manifest SET headers_json = ?, header_row_number = 1 WHERE source_key = ? AND tab_name = ?',
                [JSON.stringify(headers), sourceKey, tabName],
            );
            return true;
        }

        const [[run]] = await pool.execute(
            "SELECT id FROM source_import_runs WHERE status = 'completed' ORDER BY started_at DESC LIMIT 1",
        );
        if (!run?.id) throw new Error('A completed MySQL source snapshot is required before creating a worksheet.');
        await pool.execute(
            `INSERT INTO source_sheet_manifest
                (source_key, tab_name, workbook_sources, headers_json, header_row_number, imported_record_count, imported_run_id)
             VALUES (?, ?, JSON_ARRAY(), ?, 1, 0, ?)`,
            [sourceKey, tabName, JSON.stringify(headers), run.id],
        );
        return true;
    }

    static async appendRow(range, rowData) {
        const parsedRange = parseRange(range);
        const sourceKey = sourceKeyFor(parsedRange.tabName);
        const pool = mysqlPool.getPool();
        const [[manifest]] = await pool.execute(
            'SELECT headers_json, header_row_number, imported_record_count FROM source_sheet_manifest WHERE source_key = ? AND tab_name = ? LIMIT 1',
            [sourceKey, parsedRange.tabName],
        );
        if (!manifest) throw new Error(`Worksheet ${parsedRange.tabName} is not present in the MySQL source archive.`);
        const [[run]] = await pool.execute(
            "SELECT id FROM source_import_runs WHERE status = 'completed' ORDER BY started_at DESC LIMIT 1",
        );
        if (!run?.id) throw new Error('A completed MySQL source snapshot is required before appending rows.');
        const connection = await pool.getConnection();
        const lockName = `mysql-sheet:${sourceKey}:${parsedRange.tabName}`.slice(0, 64);
        try {
            const [[lock]] = await connection.execute('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);
            if (Number(lock.acquired) !== 1) throw new Error(`Could not acquire the worksheet append lock for ${parsedRange.tabName}.`);
            await connection.beginTransaction();
            const [[last]] = await connection.execute(
                'SELECT MAX(sheet_row_number) AS max_row FROM source_sheet_records WHERE source_key = ? AND tab_name = ? FOR UPDATE',
                [sourceKey, parsedRange.tabName],
            );
            const rowNumber = Math.max(Number(last.max_row || 0), Number(manifest.header_row_number || 1)) + 1;
            const headers = jsonValue(manifest.headers_json) || [];
            const supplied = Array.isArray(rowData) ? rowData : [];
            const cells = await this.protectPasswords(headers, [
                ...Array(parsedRange.startColumn).fill(''),
                ...supplied,
            ]);
            const rowJson = { fields: makeFields(headers, cells), cells };
            const hash = fingerprint(headers, cells);
            await connection.execute(
                `INSERT INTO source_sheet_records
                    (source_key, tab_name, sheet_row_number, row_data_json, row_fingerprint, imported_run_id)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                [sourceKey, parsedRange.tabName, rowNumber, JSON.stringify(rowJson), hash, run.id],
            );
            await syncPerSheetTable(connection, sourceKey, parsedRange.tabName, rowNumber, cells, hash, run.id);
            await connection.execute(
                'UPDATE source_sheet_manifest SET imported_record_count = imported_record_count + 1 WHERE source_key = ? AND tab_name = ?',
                [sourceKey, parsedRange.tabName],
            );
            await connection.execute(
                `INSERT INTO mysql_sheet_record_history
                    (source_key, tab_name, sheet_row_number, operation, old_row_data_json, new_row_data_json)
                 VALUES (?, ?, ?, 'append', NULL, ?)`,
                [sourceKey, parsedRange.tabName, rowNumber, JSON.stringify(rowJson)],
            );
            await connection.commit();
            return { rowNumber, rowJson };
        } catch (error) {
            await connection.rollback().catch(() => {});
            throw error;
        } finally {
            await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
            connection.release();
        }
    }

    static async updateRange(range, values) {
        const pool = mysqlPool.getPool();
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            await this.updateRangeInTransaction(connection, range, values);
            await connection.commit();
            return true;
        } catch (error) {
            await connection.rollback().catch(() => {});
            throw error;
        } finally {
            connection.release();
        }
    }

    static async updateRangeInTransaction(connection, range, values) {
        const parsedRange = parseRange(range);
        if (!parsedRange.endRow || parsedRange.startRow !== parsedRange.endRow) {
            throw new Error(`MySQL sheet updates must address one specific row: ${range}`);
        }
        const sourceKey = sourceKeyFor(parsedRange.tabName);
        const [[manifest]] = await connection.execute(
            'SELECT headers_json, header_row_number FROM source_sheet_manifest WHERE source_key = ? AND tab_name = ? LIMIT 1 FOR UPDATE',
            [sourceKey, parsedRange.tabName],
        );
        if (!manifest) throw new Error(`Worksheet ${parsedRange.tabName} is not present in the MySQL source archive.`);
        const headers = jsonValue(manifest.headers_json) || [];
        const [[run]] = await connection.execute(
            "SELECT id FROM source_import_runs WHERE status = 'completed' ORDER BY started_at DESC LIMIT 1",
        );
        if (!run?.id) throw new Error('A completed MySQL source snapshot is required before updating rows.');
        const rowNumber = parsedRange.startRow;
        if (rowNumber === Number(manifest.header_row_number)) throw new Error('Sheet headers cannot be changed through a cell update.');
        const [found] = await connection.execute(
            'SELECT row_data_json FROM source_sheet_records WHERE source_key = ? AND tab_name = ? AND sheet_row_number = ? FOR UPDATE',
            [sourceKey, parsedRange.tabName, rowNumber],
        );
        const oldRow = found.length ? jsonValue(found[0].row_data_json) : null;
        const cells = [...(oldRow?.cells || [])];
        const rowValues = Array.isArray(values?.[0]) ? values[0] : values;
        for (let index = 0; index < rowValues.length; index += 1) {
            cells[parsedRange.startColumn + index] = rowValues[index] ?? '';
        }
        const protectedCells = await this.protectPasswords(headers, cells);
        const rowJson = { fields: makeFields(headers, protectedCells), cells: protectedCells };
        const hash = fingerprint(headers, protectedCells);
        await connection.execute(
            `INSERT INTO source_sheet_records
                (source_key, tab_name, sheet_row_number, row_data_json, row_fingerprint, imported_run_id)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE row_data_json = VALUES(row_data_json), row_fingerprint = VALUES(row_fingerprint),
                imported_run_id = VALUES(imported_run_id), imported_at = CURRENT_TIMESTAMP`,
            [sourceKey, parsedRange.tabName, rowNumber, JSON.stringify(rowJson), hash, run.id],
        );
        await syncPerSheetTable(connection, sourceKey, parsedRange.tabName, rowNumber, protectedCells, hash, run.id);
        if (!oldRow) {
            await connection.execute(
                'UPDATE source_sheet_manifest SET imported_record_count = imported_record_count + 1 WHERE source_key = ? AND tab_name = ?',
                [sourceKey, parsedRange.tabName],
            );
        }
        await connection.execute(
            `INSERT INTO mysql_sheet_record_history
                (source_key, tab_name, sheet_row_number, operation, old_row_data_json, new_row_data_json)
             VALUES (?, ?, ?, 'update', ?, ?)`,
            [sourceKey, parsedRange.tabName, rowNumber, oldRow ? JSON.stringify(oldRow) : null, JSON.stringify(rowJson)],
        );
    }

    static async updateRanges(updates) {
        const pool = mysqlPool.getPool();
        const connection = await pool.getConnection();
        try {
            await connection.beginTransaction();
            for (const update of updates || []) {
                await this.updateRangeInTransaction(connection, update.range, update.values || []);
            }
            await connection.commit();
            return true;
        } catch (error) {
            await connection.rollback().catch(() => {});
            throw error;
        } finally {
            connection.release();
        }
    }

    static async protectPasswords(headers, cells) {
        const output = [...cells];
        for (let index = 0; index < headers.length; index += 1) {
            if (!['password', 'password_hash'].includes(normalizeHeader(headers[index]))) continue;
            const value = String(output[index] ?? '');
            if (!value || /^\$2[aby]\$\d{2}\$/.test(value) || /^scrypt\$/.test(value)) continue;
            output[index] = await bcrypt.hash(value, 10);
        }
        return output;
    }
}

module.exports = Object.assign(MysqlSheetArchiveService, { getSourceKeyForRange, makeSheetsApi });
