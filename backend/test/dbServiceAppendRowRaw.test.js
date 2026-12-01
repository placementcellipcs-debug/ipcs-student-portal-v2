const test = require('node:test');
const assert = require('node:assert/strict');
const DatabaseService = require('../services/dbService');
const { MysqlSheetArchiveService } = require('../services/mysqlSheetArchiveService');

test('appendRowRaw reads the inserted row from the archive Sheets-style response', async () => {
  const previousFlag = process.env.MYSQL_SHEET_ARCHIVE_ENABLED;
  const originalAppend = MysqlSheetArchiveService.appendRow;
  process.env.MYSQL_SHEET_ARCHIVE_ENABLED = 'true';
  MysqlSheetArchiveService.appendRow = async () => ({
    updates: { updatedRows: 1, updatedRange: 'Data!A2899' },
  });

  try {
    assert.equal(await DatabaseService.appendRowRaw('Data!A:AG', ['example']), "'Data'!A2899:AG2899");
  } finally {
    MysqlSheetArchiveService.appendRow = originalAppend;
    if (previousFlag === undefined) delete process.env.MYSQL_SHEET_ARCHIVE_ENABLED;
    else process.env.MYSQL_SHEET_ARCHIVE_ENABLED = previousFlag;
  }
});

test('appendRowRaw fails clearly if the archive does not confirm an inserted row', async () => {
  const previousFlag = process.env.MYSQL_SHEET_ARCHIVE_ENABLED;
  const originalAppend = MysqlSheetArchiveService.appendRow;
  process.env.MYSQL_SHEET_ARCHIVE_ENABLED = 'true';
  MysqlSheetArchiveService.appendRow = async () => ({ updates: { updatedRows: 1 } });

  try {
    await assert.rejects(
      DatabaseService.appendRowRaw('Data!A:AG', ['example']),
      /did not return the appended row number/
    );
  } finally {
    MysqlSheetArchiveService.appendRow = originalAppend;
    if (previousFlag === undefined) delete process.env.MYSQL_SHEET_ARCHIVE_ENABLED;
    else process.env.MYSQL_SHEET_ARCHIVE_ENABLED = previousFlag;
  }
});
