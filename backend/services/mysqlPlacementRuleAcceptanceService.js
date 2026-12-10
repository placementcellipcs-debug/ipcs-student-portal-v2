const crypto = require('crypto');
const mysqlPool = require('../config/mysqlPool');

const TABLE = 'student_placement_rule_acceptances';

async function assertReady() {
    await mysqlPool.query(`SELECT id FROM ${TABLE} LIMIT 0`);
    return true;
}

async function insert({ connection = null, studentId = null, email, name, rollNumber, branch, place, acceptedAt, rulesHash, signedPdfHash, signatureHash, signatureImage, signedPdf }) {
    const execute = connection ? connection.execute.bind(connection) : mysqlPool.query;
    await execute(
        `INSERT INTO ${TABLE}
          (id, student_id, student_email, student_name, roll_number, branch_name, place_name,
           accepted_at, rules_pdf_sha256, signed_pdf_sha256, signature_sha256, signature_image, signed_document_pdf)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), studentId, String(email || '').trim().toLowerCase(), String(name || ''),
            String(rollNumber || ''), String(branch || ''), String(place || ''), acceptedAt,
            rulesHash, signedPdfHash, signatureHash, signatureImage, signedPdf],
    );
}

module.exports = { assertReady, insert };
