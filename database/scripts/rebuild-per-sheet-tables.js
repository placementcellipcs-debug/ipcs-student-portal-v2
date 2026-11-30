const crypto = require('crypto');
const path = require('path');
const studentBackend = path.resolve(__dirname, '../../backend');
require(require.resolve('dotenv', { paths: [studentBackend] })).config({ path: path.join(studentBackend, '.env') });
const mysqlPool = require(path.join(studentBackend, 'config/mysqlPool'));

const quote = value => `\`${String(value).replace(/`/g, '``')}\``;
const slug = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'unnamed';

function tableNameFor(sourceKey, tabName) {
  const digest = crypto.createHash('sha256').update(`${sourceKey}\0${tabName}`).digest('hex').slice(0, 10);
  const readable = `sheet_${slug(sourceKey)}_${slug(tabName)}`.slice(0, 53).replace(/_+$/g, '');
  return `${readable}_${digest}`.slice(0, 64);
}

function columnMapFor(headers) {
  const used = new Set(['source_row_number', 'raw_cells_json', 'row_fingerprint', 'source_import_run_id']);
  return (headers || []).map((header, index) => {
    let base = slug(header) === 'unnamed' ? `column_${String(index + 1).padStart(3, '0')}` : slug(header);
    base = base.slice(0, 48).replace(/_+$/g, '') || `column_${String(index + 1).padStart(3, '0')}`;
    let name = base;
    let suffix = 2;
    while (used.has(name)) name = `${base.slice(0, 44)}_${suffix++}`;
    used.add(name);
    return { index, original_header: String(header ?? ''), column_name: name };
  });
}

function stageNameFor(targetName, runSuffix) {
  return `${targetName.slice(0, 51)}_n${runSuffix}`.slice(0, 64);
}

function backupNameFor(targetName, runSuffix) {
  return `${targetName.slice(0, 51)}_b${runSuffix}`.slice(0, 64);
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
    source_row_number INT UNSIGNED NOT NULL PRIMARY KEY,
    raw_cells_json JSON NOT NULL,
    row_fingerprint CHAR(64) NOT NULL,
    source_import_run_id CHAR(36) NOT NULL${headerColumns.length ? `,\n    ${headerColumns.join(',\n    ')}` : ''}
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`;
}

function unpackRow(row) {
  const parsed = typeof row.row_data_json === 'string' ? JSON.parse(row.row_data_json) : row.row_data_json;
  const cells = Array.isArray(parsed?.cells) ? parsed.cells : [];
  return { cells, raw: JSON.stringify(cells) };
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
    const [manifests] = await pool.query(
      `SELECT source_key, tab_name, workbook_sources, headers_json, imported_record_count, imported_run_id
         FROM source_sheet_manifest ORDER BY source_key, tab_name`,
    );
    const [[summary]] = await pool.query(
      'SELECT COUNT(*) AS tabs, COALESCE(SUM(imported_record_count), 0) AS rows_total FROM source_sheet_manifest',
    );
    console.log(JSON.stringify({ mode: apply ? 'apply' : 'plan', database: databaseName,
      tabs: Number(summary.tabs || 0), nonHeaderRows: Number(summary.rows_total || 0),
      plannedTables: manifests.map(row => ({ source: row.source_key, tab: row.tab_name,
        table: tableNameFor(row.source_key, row.tab_name), rows: Number(row.imported_record_count || 0) })) }, null, 2));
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
    for (const manifest of manifests) {
      const headers = typeof manifest.headers_json === 'string' ? JSON.parse(manifest.headers_json) : manifest.headers_json;
      const columnMap = columnMapFor(headers || []);
      const targetName = tableNameFor(manifest.source_key, manifest.tab_name);
      const stageName = stageNameFor(targetName, suffix);
      const backupName = backupNameFor(targetName, suffix);
      await pool.query(`DROP TABLE IF EXISTS ${quote(stageName)}`);
      await pool.query(createTableSql(stageName, columnMap));

      try {
      let lastRow = 0;
      let copied = 0;
      const fields = ['source_row_number', 'raw_cells_json', 'row_fingerprint', 'source_import_run_id', ...columnMap.map(column => column.column_name)];
      const insertSql = `INSERT INTO ${quote(stageName)} (${fields.map(quote).join(', ')}) VALUES ?`;
      while (true) {
        const [rows] = await pool.execute(
          `SELECT sheet_row_number, row_data_json, row_fingerprint, imported_run_id
             FROM source_sheet_records WHERE source_key = ? AND tab_name = ? AND sheet_row_number > ?
            ORDER BY sheet_row_number LIMIT 250`,
          [manifest.source_key, manifest.tab_name, lastRow],
        );
        if (!rows.length) break;
        const values = rows.map(row => {
          const unpacked = unpackRow(row);
          return [Number(row.sheet_row_number), unpacked.raw, String(row.row_fingerprint), String(row.imported_run_id),
            ...columnMap.map(column => String(unpacked.cells[column.index] ?? ''))];
        });
        await pool.query(insertSql, [values]);
        const batchLastRow = Number(rows[rows.length - 1].sheet_row_number);
        const [stagedRows] = await pool.execute(
          `SELECT source_row_number, raw_cells_json, row_fingerprint FROM ${quote(stageName)}
            WHERE source_row_number BETWEEN ? AND ? ORDER BY source_row_number`,
          [Number(rows[0].sheet_row_number), batchLastRow],
        );
        if (stagedRows.length !== rows.length) throw new Error(`Row verification count mismatch for ${manifest.source_key}/${manifest.tab_name}.`);
        for (let index = 0; index < rows.length; index += 1) {
          const sourceRow = rows[index];
          const stagedRow = stagedRows[index];
          const expectedCells = unpackRow(sourceRow).cells;
          const stagedCells = typeof stagedRow.raw_cells_json === 'string' ? JSON.parse(stagedRow.raw_cells_json) : stagedRow.raw_cells_json;
          if (Number(stagedRow.source_row_number) !== Number(sourceRow.sheet_row_number)
            || String(stagedRow.row_fingerprint) !== String(sourceRow.row_fingerprint)
            || JSON.stringify(stagedCells) !== JSON.stringify(expectedCells)) {
            throw new Error(`Cell-value or fingerprint mismatch for ${manifest.source_key}/${manifest.tab_name}, row ${sourceRow.sheet_row_number}.`);
          }
        }
        copied += rows.length;
        lastRow = batchLastRow;
      }
      const [[actual]] = await pool.query(`SELECT COUNT(*) AS row_count FROM ${quote(stageName)}`);
      if (Number(actual.row_count) !== Number(manifest.imported_record_count)) {
        throw new Error(`Row-count mismatch for ${manifest.source_key}/${manifest.tab_name}: archive ${manifest.imported_record_count}, new table ${actual.row_count}.`);
      }
      const exists = await tableExists(pool, targetName);
      if (exists) {
        if (await tableExists(pool, backupName)) throw new Error(`Backup table ${backupName} already exists; refusing to overwrite it.`);
        await pool.query(`RENAME TABLE ${quote(targetName)} TO ${quote(backupName)}, ${quote(stageName)} TO ${quote(targetName)}`);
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
        [manifest.source_key, manifest.tab_name, targetName,
          normalizeWorkbookSources(manifest.workbook_sources),
          JSON.stringify(headers || []), JSON.stringify(columnMap), copied, String(manifest.imported_run_id)],
      );
      created.push({ source: manifest.source_key, tab: manifest.tab_name, table: targetName, rows: copied });
      console.log(`Rebuilt ${targetName}: ${copied} rows.`);
      } catch (error) {
        await pool.query(`DROP TABLE IF EXISTS ${quote(stageName)}`).catch(() => {});
        throw error;
      }
    }
    let oldProjectionBackupsRemoved = 0;
    if (discardOldProjections) {
      const [oldProjectionBackups] = await pool.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = DATABASE() AND table_name REGEXP '^sheet_.*_b[0-9a-f]{8}$'`,
      );
      for (const backup of oldProjectionBackups) await pool.query(`DROP TABLE ${quote(backup.table_name)}`);
      oldProjectionBackupsRemoved = oldProjectionBackups.length;
    }
    console.log(JSON.stringify({ status: 'complete', database: databaseName, tables: created.length,
      rows: created.reduce((sum, entry) => sum + entry.rows, 0),
      replacedTablesBackedUp: !discardOldProjections,
      oldProjectionBackupsRemoved }, null, 2));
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
