const test = require('node:test');
const assert = require('node:assert/strict');
const mysqlPool = require('../config/mysqlPool');
const { getSessionVersion } = require('../services/authSessionService');

async function withMysqlAuthQuery(query, run) {
    const previousFlag = process.env.MYSQL_STUDENT_AUTH_ENABLED;
    const previousSheetArchiveFlag = process.env.MYSQL_SHEET_ARCHIVE_ENABLED;
    const previousQuery = mysqlPool.query;
    process.env.MYSQL_STUDENT_AUTH_ENABLED = 'true';
    process.env.MYSQL_SHEET_ARCHIVE_ENABLED = 'false';
    mysqlPool.query = query;
    try {
        await run();
    } finally {
        mysqlPool.query = previousQuery;
        if (previousFlag === undefined) delete process.env.MYSQL_STUDENT_AUTH_ENABLED;
        else process.env.MYSQL_STUDENT_AUTH_ENABLED = previousFlag;
        if (previousSheetArchiveFlag === undefined) delete process.env.MYSQL_SHEET_ARCHIVE_ENABLED;
        else process.env.MYSQL_SHEET_ARCHIVE_ENABLED = previousSheetArchiveFlag;
    }
}

test('MySQL session version refuses duplicate student identities', async () => {
    await withMysqlAuthQuery(async () => [[{ session_version: 'first' }, { session_version: 'second' }]], async () => {
        assert.equal(await getSessionVersion('student@example.invalid', 0), '');
    });
});

test('MySQL session version returns the value only for one active student identity', async () => {
    await withMysqlAuthQuery(async () => [[{ session_version: 'v2' }]], async () => {
        assert.equal(await getSessionVersion('student@example.invalid', 0), 'v2');
    });
});

test('MySQL session version refuses missing student identities', async () => {
    await withMysqlAuthQuery(async () => [[]], async () => {
        assert.equal(await getSessionVersion('student@example.invalid', 0), '');
    });
});
