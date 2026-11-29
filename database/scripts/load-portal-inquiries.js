const crypto = require('crypto');
const mysqlPool = require('../../backend/config/mysqlPool');

const SOURCE = 'shared_placement';
const TABS = [
  ['corporate_training', 'Corporate Training Inquiries'],
  ['hiring', 'Hiring Inquiries'],
];
const text = value => String(value ?? '');
const normalizeHeader = value => text(value).trim().toLocaleLowerCase('en-US').replace(/[^a-z0-9]/g, '');

function parseJson(value, fallback = {}) {
  if (!value) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function readField(fields, ...aliases) {
  const wanted = new Set(aliases.map(normalizeHeader));
  for (const [key, value] of Object.entries(fields || {})) {
    if (wanted.has(normalizeHeader(key))) return value;
  }
  return '';
}

function stableUuid(value) {
  const bytes = crypto.createHash('sha1').update(value).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const connection = await mysqlPool.getPool().getConnection();
  try {
    const [runRows] = await connection.execute('SELECT status FROM source_import_runs ORDER BY started_at DESC LIMIT 1');
    if (runRows[0]?.status !== 'completed') throw new Error('A completed source snapshot is required.');

    const records = [];
    const missingIds = [];
    for (const [type, tab] of TABS) {
      const [manifestRows] = await connection.execute(
        'SELECT headers_json FROM source_sheet_manifest WHERE source_key = ? AND tab_name = ? LIMIT 1',
        [SOURCE, tab],
      );
      const headers = parseJson(manifestRows[0]?.headers_json, []);
      const [rows] = await connection.execute(
        `SELECT sheet_row_number, row_data_json FROM source_sheet_records
         WHERE source_key = ? AND tab_name = ? ORDER BY sheet_row_number`, [SOURCE, tab],
      );
      for (const row of rows) {
        const data = parseJson(row.row_data_json, {});
        const cells = Array.isArray(data.cells) ? data.cells : [];
        const fields = Object.fromEntries(headers.map((header, index) => [header, text(cells[index] ?? '')]));
        const inquiryId = text(readField(fields, 'Inquiry ID')).trim();
        if (!inquiryId) {
          missingIds.push({ type, rowNumber: Number(row.sheet_row_number) });
          continue;
        }
        const get = (...names) => text(readField(fields, ...names));
        records.push({
          id: stableUuid(`${SOURCE}:${tab}:${row.sheet_row_number}:${inquiryId}`),
          inquiryId,
          type,
          submittedAt: get('Submitted At'),
          status: get('Status') || 'New',
          assignedName: get(type === 'hiring' ? 'Assigned TPO' : 'Assigned Branch'),
          assignedEmail: get(type === 'hiring' ? 'Assigned TPO Email' : 'Assigned Branch Email'),
          assignedBranch: get('Assigned Branch'),
          assignedAt: get('Assigned At'),
          assignedBy: get('Assigned By'),
          notificationStatus: get('Notification Status'),
          notificationSentAt: get('Notification Sent At'),
          internalEmailStatus: get('Internal Email Status'),
          fields,
        });
      }
    }

    const ids = new Set();
    const duplicateIds = records.filter(record => {
      if (ids.has(record.inquiryId)) return true;
      ids.add(record.inquiryId);
      return false;
    }).length;
    if (duplicateIds) throw new Error(`Found ${duplicateIds} duplicate inquiry ID(s) across source tabs; no rows were written.`);

    const report = {
      mode: apply ? 'apply' : 'preview',
      sourceTabs: Object.fromEntries(TABS.map(([type, tab]) => [type, records.filter(record => record.type === type).length])),
      totalRowsWithInquiryId: records.length,
      sourceRowsWithoutInquiryIdRemainInArchive: missingIds.length,
      duplicateInquiryIds: duplicateIds,
    };
    if (!apply) {
      console.log(JSON.stringify({ ...report, writes: 0 }, null, 2));
      return;
    }

    await connection.beginTransaction();
    for (const record of records) {
      await connection.execute(
        `INSERT INTO portal_inquiries
          (id, inquiry_id, inquiry_type, submitted_at_raw, status, assigned_name, assigned_email,
           assigned_branch, assigned_at_raw, assigned_by, notification_status, notification_sent_at_raw,
           internal_email_status, fields_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE inquiry_type = VALUES(inquiry_type), submitted_at_raw = VALUES(submitted_at_raw),
           status = VALUES(status), assigned_name = VALUES(assigned_name), assigned_email = VALUES(assigned_email),
           assigned_branch = VALUES(assigned_branch), assigned_at_raw = VALUES(assigned_at_raw),
           assigned_by = VALUES(assigned_by), notification_status = VALUES(notification_status),
           notification_sent_at_raw = VALUES(notification_sent_at_raw), internal_email_status = VALUES(internal_email_status),
           fields_json = VALUES(fields_json)`,
        [record.id, record.inquiryId, record.type, record.submittedAt, record.status,
          record.assignedName || null, record.assignedEmail || null, record.assignedBranch || null,
          record.assignedAt || null, record.assignedBy || null, record.notificationStatus || null,
          record.notificationSentAt || null, record.internalEmailStatus || null, JSON.stringify(record.fields)],
      );
    }
    await connection.commit();
    const [[counts]] = await connection.execute('SELECT COUNT(*) AS total, SUM(inquiry_type = ?) AS corporate_training, SUM(inquiry_type = ?) AS hiring FROM portal_inquiries', ['corporate_training', 'hiring']);
    console.log(JSON.stringify({ ...report, mode: 'applied_from_mysql_snapshot', normalizedRows: Object.fromEntries(Object.entries(counts).map(([key, value]) => [key, Number(value || 0)])) }, null, 2));
  } catch (error) {
    await connection.rollback().catch(() => {});
    console.error(`Portal inquiry import failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    connection.release();
    await mysqlPool.close();
  }
}

main().catch(error => {
  console.error(`Portal inquiry import could not start: ${error.message}`);
  process.exitCode = 1;
});
