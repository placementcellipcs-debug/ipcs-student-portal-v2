const mysqlPool = require('../config/mysqlPool');

async function main() {
    if (String(process.env.MYSQL_SHEET_ARCHIVE_ENABLED || '').trim().toLowerCase() !== 'true') {
        throw new Error('This check is only for the imported MySQL sheet archive.');
    }

    const pool = mysqlPool.getPool();
    const [columns] = await pool.query('SHOW COLUMNS FROM `Data`');
    const names = columns.map(column => column.Field);
    if (!names[3] || !names[4]) throw new Error('The student archive does not have the expected email and password columns.');
    const quote = value => `\`${String(value).replace(/`/g, '``')}\``;
    const passwordColumn = quote(names[4]);

    const [tableStatus] = await pool.query("SHOW TABLE STATUS LIKE 'Data'");
    const [counts] = await pool.execute(
        "SELECT COUNT(*) AS total, " +
        `SUM(LEFT(COALESCE(${passwordColumn}, ''), 4) IN ('$2a$', '$2b$', '$2y$') OR (LEFT(${passwordColumn}, 16) = '$bcrypt-sha256$' AND SUBSTRING(${passwordColumn}, 17, 4) IN ('$2a$', '$2b$', '$2y$'))) AS bcrypt, ` +
        `SUM(COALESCE(${passwordColumn}, '') <> '' AND LEFT(${passwordColumn}, 4) NOT IN ('$2a$', '$2b$', '$2y$') AND LEFT(${passwordColumn}, 16) <> '$bcrypt-sha256$') AS legacy, ` +
        `SUM(COALESCE(${passwordColumn}, '') = '') AS blank, ` +
        `SUM(OCTET_LENGTH(${passwordColumn}) > 72 AND LEFT(COALESCE(${passwordColumn}, ''), 4) NOT IN ('$2a$', '$2b$', '$2y$') AND LEFT(${passwordColumn}, 16) <> '$bcrypt-sha256$') AS over72 ` +
        'FROM `Data`',
    );
    const [duplicateGroups] = await pool.execute(
        'SELECT COUNT(*) AS groups_count FROM (' +
        `SELECT LOWER(TRIM(\`${names[3]}\`)) AS normalized_email FROM \`Data\` ` +
        `WHERE \`${names[3]}\` IS NOT NULL AND TRIM(\`${names[3]}\`) <> '' ` +
        `GROUP BY LOWER(TRIM(\`${names[3]}\`)) HAVING COUNT(*) > 1) duplicate_emails`,
    );

    console.log(JSON.stringify({
        status: 'read_only',
        engine: tableStatus[0]?.Engine || 'unknown',
        primaryKeyColumns: columns.filter(column => column.Key === 'PRI').map(column => column.Field),
        ...Object.fromEntries(Object.entries(counts[0]).map(([key, value]) => [key, Number(value || 0)])),
        duplicateEmailGroups: Number(duplicateGroups[0]?.groups_count || 0),
    }, null, 2));
}

main()
    .catch(error => {
        console.error('Archive credential check failed: ' + error.message);
        process.exitCode = 1;
    })
    .finally(() => mysqlPool.close().catch(() => {}));
