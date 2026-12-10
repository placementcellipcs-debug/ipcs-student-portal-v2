const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
    createSignedPlacementRulePdf,
    decodeSignatureImage,
    readJpegDimensions,
    sha256,
} = require('../services/placementRuleService');

const signaturePath = path.resolve(__dirname, 'fixtures/placement-signature-1.jpg');
const signatureImage = fs.readFileSync(signaturePath);
const dimensions = readJpegDimensions(signatureImage);
const signatureDataUrl = `data:image/jpeg;base64,${signatureImage.toString('base64')}`;

test('signature upload accepts a valid re-encoded image and rejects non-image data', () => {
    const decoded = decodeSignatureImage(signatureDataUrl);
    assert.equal(decoded.sha256, sha256(signatureImage));
    assert.ok(decoded.dimensions.width > 0);
    assert.throws(() => decodeSignatureImage('data:application/pdf;base64,JVBERi0='), { code: 'SIGNATURE_IMAGE_REQUIRED' });
    assert.throws(() => decodeSignatureImage('data:image/jpeg;base64,SGVsbG8='), { code: 'INVALID_SIGNATURE_IMAGE' });
});

test('signed rule PDF contains the official rule page and a static student signature page', () => {
    const acceptedAt = '10/12/2026 12:30:00';
    const result = createSignedPlacementRulePdf({
        studentName: 'Test Student',
        rollNumber: 'IPCS - TEST-1001',
        branch: 'Kochi Branch',
        place: 'Kollam',
        createdAt: acceptedAt,
        signatureImage,
        signatureDimensions: dimensions,
    });
    const source = result.pdf.toString('latin1');
    assert.equal(source.startsWith('%PDF-1.4'), true);
    assert.match(source, /\/Count 2/);
    assert.match(source, /\/StudentSignature Do/);
    assert.match(source, /Test Student/);
    assert.match(source, /IPCS - TEST-1001/);
    assert.match(source, /Kollam/);
    assert.match(source, /10\/12\/2026 12:30:00/);
    assert.equal(result.rulesHash.length, 64);
    assert.equal(result.signedPdfHash, sha256(result.pdf));
});
