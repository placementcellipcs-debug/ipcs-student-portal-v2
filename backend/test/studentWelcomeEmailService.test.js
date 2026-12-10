const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWelcomeEmail, emailsForRecords } = require('../services/studentWelcomeEmailService');

test('welcome CC matcher routes only branch managers and assigned TPOs for the chosen branch', () => {
    const records = [
        { email: 'manager.kochi@example.invalid', role: 'Branch Manager', source: 'shared_operations:User', sittingBranch: 'Kochi Branch' },
        { email: 'tpo.kochi@example.invalid', role: 'TPO', source: 'shared_operations:Contact', assignedBranches: '["Kochi Branch"]' },
        { email: 'manager.calicut@example.invalid', role: 'Branch Manager', source: 'shared_operations:User', sittingBranch: 'Calicut Branch' },
        { email: 'other.kochi@example.invalid', role: 'Trainer', source: 'shared_operations:User', sittingBranch: 'Kochi Branch' },
    ];
    assert.deepEqual(emailsForRecords(records, 'Kochi Branch', 'manager'), ['manager.kochi@example.invalid']);
    assert.deepEqual(emailsForRecords(records, 'Kochi Branch', 'tpo'), ['tpo.kochi@example.invalid']);
});

test('welcome message escapes student data and attaches the signed PDF', () => {
    const message = buildWelcomeEmail({
        student: { name: '<Asha>', email: 'asha@example.invalid', rollNo: 'IPCS-1001', branch: 'Kochi & South', course: 'Automation', place: 'Kollam' },
        createdAt: '10/12/2026 12:30:00',
        signedDocumentPdf: { filename: 'IPCS_Placement_Rules_Signed_IPCS-1001.pdf', content: Buffer.from('%PDF-1.4') },
    });
    assert.equal(message.subject, 'Welcome to IPCS Global and Talenzo');
    assert.match(message.html, /&lt;Asha&gt;/);
    assert.doesNotMatch(message.html, /<Asha>/);
    assert.equal(message.attachments[0].contentType, 'application/pdf');
    assert.equal(message.attachments[0].filename, 'IPCS_Placement_Rules_Signed_IPCS-1001.pdf');
});
