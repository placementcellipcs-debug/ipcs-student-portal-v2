const crypto = require('crypto');
const path = require('path');
const studentBackend = path.resolve(__dirname, '../../backend');
require(require.resolve('dotenv', { paths: [studentBackend] })).config({ path: path.join(studentBackend, '.env') });
const mysqlPool = require(path.join(studentBackend, 'config/mysqlPool'));

const quote = value => `\`${String(value).replace(/`/g, '``')}\``;
const defaultSourceKeys = [
  'shared_student_data', 'shared_placement', 'shared_learning', 'shared_operations',
  'student_gamepal', 'tpo_design', 'tpo_asset',
];
const sourceKeys = new Set(
  String(process.env.MYSQL_SHEET_TABLE_SOURCE_KEYS || defaultSourceKeys.join(','))
    .split(',').map(value => value.trim()).filter(Boolean),
);

function tableNameFor(_sourceKey, tabName) {
  return String(tabName);
}

const splitDashboardRows = [4, 12, 29, 32, 35];
const headerlessTabs = new Set([
  'Courses', 'Batches', 'Topics', 'Sessions', 'Topic_Progress', 'Diary', 'Trainer_Remarks',
  'Assignments', 'Assessments', 'Assessment_Results', 'Activities', 'Certificate_Requests',
  'Certificates', 'Attendance_Corrections', 'Audit_Log',
]);

function columnMapFor(headers) {
  const map = (headers || []).map((header, index) => ({
    index,
    original_header: String(header ?? ''),
    column_name: String(header ?? '') || `Column ${index + 1}`,
  }));
  return map.length ? map : [{ index: null, original_header: '', column_name: '__headers_later__' }];
}

function stageNameFor(_targetName, runSuffix, index) {
  return `__sheet_stage_${runSuffix}_${String(index).padStart(3, '0')}`;
}

function backupNameFor(_targetName, runSuffix, index) {
  return `__sheet_backup_${runSuffix}_${String(index).padStart(3, '0')}`;
}

async function tableExists(pool, tableName) {
  const [[row]] = await pool.execute(
    'SELECT COUNT(*) AS found FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
    [tableName],
  );
  return Number(row?.found || 0) > 0;
}

function createTableSql(tableName, columnMap) {
  const headerColumns = columnMap.map(column => `${quote(column.column_name)} LONGTEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL`);
  return `CREATE TABLE ${quote(tableName)} (
    source_row_number INT UNSIGNED NOT NULL,
    PRIMARY KEY (source_row_number),
    ${headerColumns.join(',\n    ')}
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`;
}

function unpackRow(row) {
  const parsed = typeof row.row_data_json === 'string' ? JSON.parse(row.row_data_json) : row.row_data_json;
  const cells = Array.isArray(parsed?.cells) ? parsed.cells : [];
  return { cells, raw: JSON.stringify(cells) };
}

function parseJson(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

function nonempty(cells) {
  return (cells || []).some(value => String(value ?? '') !== '');
}

function makeTableSpecs(manifest, records) {
  const sourceHeaders = parseJson(manifest.headers_json) || [];
  const sourceRows = records.map(row => ({
    rowNumber: Number(row.sheet_row_number),
    cells: unpackRow(row).cells,
  }));

  if (headerlessTabs.has(String(manifest.tab_name))) {
    return [{ tableName: String(manifest.tab_name), manifest, headers: [], rows: [], sourceTab: String(manifest.tab_name), headerRowNumber: null }];
  }

  if (String(manifest.tab_name) === 'Mail_Usage_Dashboard') {
    return splitDashboardRows.map((headerRowNumber, index) => {
      const nextHeader = splitDashboardRows[index + 1] || Infinity;
      const headerCells = headerRowNumber === Number(manifest.header_row_number)
        ? sourceHeaders
        : sourceRows.find(row => row.rowNumber === headerRowNumber)?.cells || [];
      const width = headerCells.length;
      const rows = sourceRows
        .filter(row => row.rowNumber < nextHeader && row.rowNumber !== headerRowNumber && nonempty(row.cells)
          && (index === 0 || row.rowNumber > headerRowNumber))
        .map(row => ({ rowNumber: row.rowNumber, cells: Array.from({ length: width }, (_, col) => row.cells[col] ?? '') }));
      return {
        tableName: `Mail_Usage_Dashboard_Row${headerRowNumber}`,
        manifest,
        headers: headerCells,
        rows,
        sourceTab: String(manifest.tab_name),
        headerRowNumber,
      };
    });
  }

  if (String(manifest.tab_name) === 'EmailQuotaUsage') {
    const headers = sourceHeaders.slice(9, 18);
    const rows = sourceRows
      .filter(row => row.rowNumber > Number(manifest.header_row_number || 1) && nonempty(row.cells.slice(9, 18)))
      .map(row => ({ rowNumber: row.rowNumber, cells: row.cells.slice(9, 18) }));
    return [
      { tableName: 'EmailQuotaUsage_A_I', manifest, headers: [], rows: [], sourceTab: String(manifest.tab_name), headerRowNumber: null },
      { tableName: 'EmailQuotaUsage_J_R', manifest, headers, rows, sourceTab: String(manifest.tab_name), headerRowNumber: Number(manifest.header_row_number || 1) },
    ];
  }

  return [{
    tableName: tableNameFor(manifest.source_key, manifest.tab_name), manifest,
    headers: sourceHeaders,
    rows: sourceRows.map(row => ({ rowNumber: row.rowNumber, cells: row.cells })),
    sourceTab: String(manifest.tab_name),
    headerRowNumber: manifest.header_row_number == null ? null : Number(manifest.header_row_number),
  }];
}

function normalizeWorkbookSources(value) {
  if (typeof value === 'string') {
    try { return JSON.stringify(JSON.parse(value)); } catch { return JSON.stringify([value]); }
  }
  return JSON.stringify(value || []);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const discardOldProjections = process.argv.includes('--discard-old-projections');
  const confirmation = process.argv.find(arg => arg.startsWith('--confirm-database='))?.split('=')[1] || '';
  const pool = mysqlPool.getPool();
  let rebuildLockAcquired = false;
  try {
    const [[db]] = await pool.query('SELECT DATABASE() AS database_name');
    const databaseName = String(db?.database_name || '');
    const [allManifests] = await pool.query(
      `SELECT source_key, tab_name, workbook_sources, headers_json, header_row_number, imported_record_count, imported_run_id
         FROM source_sheet_manifest ORDER BY source_key, tab_name`,
    );
    const manifests = allManifests.filter(row => sourceKeys.has(String(row.source_key)));
    const rowTotal = manifests.reduce((sum, row) => sum + Number(row.imported_record_count || 0), 0);
    const specs = [];
    for (const manifest of manifests) {
      const [records] = await pool.execute(
        `SELECT sheet_row_number, row_data_json FROM source_sheet_records
          WHERE source_key = ? AND tab_name = ? ORDER BY sheet_row_number`,
        [manifest.source_key, manifest.tab_name],
      );
      specs.push(...makeTableSpecs(manifest, records));
    }
    const duplicateTableNames = new Map();
    for (const spec of specs) {
      const key = spec.tableName.toLocaleLowerCase();
      if (duplicateTableNames.has(key)) {
        throw new Error(`The selected sheets contain duplicate table names: ${duplicateTableNames.get(key)} and ${spec.tableName}.`);
      }
      duplicateTableNames.set(key, spec.tableName);
    }
    console.log(JSON.stringify({ mode: apply ? 'apply' : 'plan', database: databaseName,
      sourceKeys: [...sourceKeys], tabs: manifests.length, nonHeaderRows: rowTotal,
      plannedTables: specs.map(spec => ({ source: spec.manifest.source_key, tab: spec.sourceTab,
        headerRow: spec.headerRowNumber, table: spec.tableName, columns: spec.headers.length, rows: spec.rows.length })) }, null, 2));
    if (!apply) return;
    if (!databaseName || confirmation !== databaseName) {
      throw new Error('Refusing to write. Re-run with --confirm-database=<the exact database name shown above>.');
    }
    if (!manifests.length) throw new Error('No source tabs are archived; no tables were changed.');
    const rebuildLockName = `sheet-table-rebuild:${databaseName}`.slice(0, 64);
    const [[rebuildLock]] = await pool.query('SELECT GET_LOCK(?, 0) AS acquired', [rebuildLockName]);
    if (Number(rebuildLock?.acquired) !== 1) throw new Error('Another per-tab rebuild is already running; wait for it to finish.');
    rebuildLockAcquired = true;
    const [orphanStages] = await pool.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = DATABASE() AND table_name REGEXP '^sheet_.*_n[0-9a-f]{8}$'`,
    );
    for (const stage of orphanStages) await pool.query(`DROP TABLE ${quote(stage.table_name)}`);
    if (orphanStages.length) console.log(`Removed ${orphanStages.length} abandoned temporary staging table(s).`);
    const [registry] = await pool.execute(
      `SELECT version FROM schema_migrations WHERE version = '022_per_sheet_tables' LIMIT 1`,
    );
    if (!registry.length) throw new Error('Apply database migration 022_per_sheet_tables before creating the per-tab tables.');

    const suffix = crypto.randomBytes(4).toString('hex');
    const created = [];
    for (const [manifestIndex, spec] of specs.entries()) {
      const manifest = spec.manifest;
      const headers = spec.headers;
      const columnMap = columnMapFor(headers || []);
      const targetName = spec.tableName;
      const stageName = stageNameFor(targetName, suffix, manifestIndex);
      const backupName = backupNameFor(targetName, suffix, manifestIndex);
      await pool.query(`DROP TABLE IF EXISTS ${quote(stageName)}`);
      await pool.query(createTableSql(stageName, columnMap));

      try {
      let copied = 0;
      const fields = ['source_row_number', ...columnMap.map(column => column.column_name)];
      const insertSql = `INSERT INTO ${quote(stageName)} (${fields.map(quote).join(', ')}) VALUES ?`;
      for (let start = 0; start < spec.rows.length; start += 250) {
        const rows = spec.rows.slice(start, start + 250);
        const values = rows.map(row => [row.rowNumber,
          ...columnMap.map(column => column.index === null ? '' : String(row.cells[column.index] ?? ''))]);
        await pool.query(insertSql, [values]);
        const batchFirstRow = rows[0].rowNumber;
        const batchLastRow = rows[rows.length - 1].rowNumber;
        const [stagedRows] = await pool.execute(
          `SELECT source_row_number, ${columnMap.map(column => quote(column.column_name)).join(', ')} FROM ${quote(stageName)}
            WHERE source_row_number BETWEEN ? AND ? ORDER BY source_row_number`, [batchFirstRow, batchLastRow],
        );
        if (stagedRows.length !== rows.length) throw new Error(`Row verification count mismatch for ${manifest.source_key}/${manifest.tab_name}.`);
        for (let index = 0; index < rows.length; index += 1) {
          const sourceRow = rows[index];
          const stagedRow = stagedRows[index];
          const valuesMatch = columnMap.every(column => column.index === null
            || String(stagedRow[column.column_name] ?? '') === String(sourceRow.cells[column.index] ?? ''));
          if (Number(stagedRow.source_row_number) !== sourceRow.rowNumber || !valuesMatch) {
            throw new Error(`Cell-value mismatch for ${manifest.source_key}/${manifest.tab_name}, row ${sourceRow.rowNumber}.`);
          }
        }
        copied += rows.length;
      }
      const [[actual]] = await pool.query(`SELECT COUNT(*) AS row_count FROM ${quote(stageName)}`);
      if (Number(actual.row_count) !== spec.rows.length) {
        throw new Error(`Row-count mismatch for ${manifest.source_key}/${manifest.tab_name}: planned ${spec.rows.length}, new table ${actual.row_count}.`);
      }
      // Keep the source row number only while staging so we can verify source
      // order. Final sheet tables expose only the sheet's columns; phpMyAdmin
      // should not need to browse an invisible primary key.
      await pool.query(`ALTER TABLE ${quote(stageName)} DROP PRIMARY KEY, DROP COLUMN ${quote('source_row_number')}`);
      const exists = await tableExists(pool, targetName);
      if (exists) {
        if (await tableExists(pool, backupName)) throw new Error(`Backup table ${backupName} already exists; refusing to overwrite it.`);
        await pool.query(`RENAME TABLE ${quote(targetName)} TO ${quote(backupName)}, ${quote(stageName)} TO ${quote(targetName)}`);
        await pool.query(`DROP TABLE ${quote(backupName)}`);
      } else {
        await pool.query(`RENAME TABLE ${quote(stageName)} TO ${quote(targetName)}`);
      }
      await pool.execute(
        `INSERT INTO source_sheet_table_registry
           (source_key, tab_name, table_name, workbook_sources, headers_json, column_map_json, imported_record_count, rebuilt_run_id, rebuilt_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE table_name = VALUES(table_name), workbook_sources = VALUES(workbook_sources),
           headers_json = VALUES(headers_json), column_map_json = VALUES(column_map_json),
           imported_record_count = VALUES(imported_record_count), rebuilt_run_id = VALUES(rebuilt_run_id), rebuilt_at = CURRENT_TIMESTAMP`,
        [manifest.source_key, targetName, targetName,
          normalizeWorkbookSources(manifest.workbook_sources),
          JSON.stringify({ sourceTab: spec.sourceTab, sourceHeaderRow: spec.headerRowNumber, headers }), JSON.stringify(columnMap), copied, String(manifest.imported_run_id)],
      );
      created.push({ source: manifest.source_key, tab: spec.sourceTab, table: targetName, rows: copied });
      console.log(`Rebuilt ${targetName}: ${copied} rows.`);
      } catch (error) {
        await pool.query(`DROP TABLE IF EXISTS ${quote(stageName)}`).catch(() => {});
        throw error;
      }
    }
    console.log(JSON.stringify({ status: 'complete', database: databaseName, tables: created.length,
      rows: created.reduce((sum, entry) => sum + entry.rows, 0),
      replacedTablesBackedUp: false, sourceKeys: [...sourceKeys] }, null, 2));
  } finally {
    if (rebuildLockAcquired) {
      const databaseName = String(process.env.MYSQL_DATABASE || '').trim();
      await pool.query('SELECT RELEASE_LOCK(?)', [`sheet-table-rebuild:${databaseName}`.slice(0, 64)]).catch(() => {});
    }
    await mysqlPool.close();
  }
}

main().catch(error => {
  console.error(`Per-tab rebuild failed safely: ${String(error.message || error)}`);
  process.exitCode = 1;
});
