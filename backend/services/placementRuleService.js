const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const RULE_SET_PDF_PATH = path.resolve(__dirname, '../../frontend/public/IPCS-Placement-Rule-Set.pdf');
const RULE_SET_PAGE_IMAGE_PATH = path.resolve(__dirname, '../assets/ipcs-placement-rule-set-1.jpg');
const MAX_SIGNATURE_BYTES = 900 * 1024;

const DECLARATION = 'I hereby declare that I have read & understood the terms & conditions of IPCS Placement Cell. I adhere to follow the rules & incase of any failure to do so; I understand that I won’t be eligible for Placement Support & it will be completely my sole responsibility.';

function decodeSignatureImage(dataUrl) {
    const match = String(dataUrl || '').match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
    if (!match) throw Object.assign(new Error('Add your signature as an image (JPEG, PNG, or WebP).'), { status: 400, code: 'SIGNATURE_IMAGE_REQUIRED' });
    const base64 = match[1];
    if (base64.length > Math.ceil(MAX_SIGNATURE_BYTES * 4 / 3) + 4) {
        throw Object.assign(new Error('The signature image is too large. Choose a smaller image and try again.'), { status: 413, code: 'SIGNATURE_IMAGE_TOO_LARGE' });
    }
    const image = Buffer.from(base64, 'base64');
    if (!image.length || image.length > MAX_SIGNATURE_BYTES || image.toString('base64').replace(/=+$/, '') !== base64.replace(/=+$/, '')) {
        throw Object.assign(new Error('The signature image could not be read. Choose a valid image and try again.'), { status: 400, code: 'INVALID_SIGNATURE_IMAGE' });
    }
    const dimensions = readJpegDimensions(image);
    if (!dimensions || dimensions.width < 1 || dimensions.height < 1 || dimensions.width > 2400 || dimensions.height > 2400 || dimensions.width * dimensions.height > 4_000_000) {
        throw Object.assign(new Error('The signature image is invalid or too large. Choose another image.'), { status: 400, code: 'INVALID_SIGNATURE_IMAGE' });
    }
    return { image, dimensions, sha256: sha256(image) };
}

function readJpegDimensions(image) {
    if (!Buffer.isBuffer(image) || image.length < 4 || image[0] !== 0xff || image[1] !== 0xd8 || image[image.length - 2] !== 0xff || image[image.length - 1] !== 0xd9) return null;
    const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
    let offset = 2;
    while (offset < image.length - 4) {
        if (image[offset] !== 0xff) { offset += 1; continue; }
        while (image[offset] === 0xff) offset += 1;
        const marker = image[offset++];
        if (marker === 0xd9 || marker === 0xda) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (offset + 2 > image.length) return null;
        const segmentLength = image.readUInt16BE(offset);
        if (segmentLength < 2 || offset + segmentLength > image.length) return null;
        if (startOfFrame.has(marker)) {
            if (segmentLength < 7) return null;
            return { height: image.readUInt16BE(offset + 3), width: image.readUInt16BE(offset + 5) };
        }
        offset += segmentLength;
    }
    return null;
}

function sha256(value) {
    return crypto.createHash('sha256').update(value).digest('hex');
}

function pdfSafeText(value) {
    return String(value ?? '')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[’‘]/g, "'")
        .replace(/[“”]/g, '"')
        .replace(/[–—]/g, '-')
        .replace(/[^\x20-\xff]/g, '?');
}

function escapePdfText(value) {
    return pdfSafeText(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapText(value, maxChars) {
    const words = pdfSafeText(value).split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    for (const word of words) {
        if (current && `${current} ${word}`.length > maxChars) {
            lines.push(current);
            current = word;
        } else current = current ? `${current} ${word}` : word;
    }
    if (current) lines.push(current);
    return lines;
}

function textCommand(value, x, y, size = 12, font = 'F1', color = [0.10, 0.16, 0.24]) {
    const [r, g, b] = color;
    return `BT /${font} ${size} Tf ${r} ${g} ${b} rg 1 0 0 1 ${x} ${y} Tm (${escapePdfText(value)}) Tj ET\n`;
}

function drawSignedPage({ studentName, rollNumber, branch, place, createdAt, signatureDimensions, rulesHash }) {
    const commands = [];
    commands.push('q 0.035 0.095 0.17 rg 0 674 612 118 re f Q\n');
    commands.push(textCommand('IPCS GLOBAL  |  TALENZO STUDENT PORTAL', 42, 755, 9, 'F2', [0.33, 0.78, 0.97]));
    commands.push(textCommand('Placement Rules', 42, 722, 23, 'F2', [1, 1, 1]));
    commands.push(textCommand('Student acceptance and signature record', 42, 699, 10, 'F1', [0.83, 0.89, 0.96]));

    commands.push('q 0.95 0.97 0.99 rg 36 510 540 142 re f Q\n');
    commands.push('q 0.76 0.83 0.89 RG 0.7 w 36 510 540 142 re S Q\n');
    commands.push(textCommand('STUDENT DETAILS', 52, 629, 9, 'F2', [0.08, 0.48, 0.67]));
    commands.push(textCommand('Account created on', 52, 604, 9, 'F2', [0.35, 0.42, 0.50]));
    commands.push(textCommand(createdAt, 52, 587, 11, 'F1'));
    commands.push(textCommand('Place', 326, 604, 9, 'F2', [0.35, 0.42, 0.50]));
    commands.push(textCommand(place || branch || 'Not provided', 326, 587, 11, 'F1'));
    commands.push(textCommand('Student name', 52, 561, 9, 'F2', [0.35, 0.42, 0.50]));
    commands.push(textCommand(studentName, 52, 544, 11, 'F1'));
    commands.push(textCommand('Roll number', 326, 561, 9, 'F2', [0.35, 0.42, 0.50]));
    commands.push(textCommand(rollNumber, 326, 544, 11, 'F1'));
    commands.push(textCommand('Registered branch', 52, 526, 8, 'F2', [0.35, 0.42, 0.50]));
    commands.push(textCommand(branch || 'Not provided', 142, 526, 9, 'F1'));

    commands.push(textCommand('DECLARATION', 42, 481, 11, 'F2', [0.08, 0.48, 0.67]));
    let declarationY = 459;
    for (const line of wrapText(DECLARATION, 88)) {
        commands.push(textCommand(line, 42, declarationY, 10, 'F1'));
        declarationY -= 15;
    }

    commands.push('q 0.95 0.97 0.99 rg 36 194 540 145 re f Q\n');
    commands.push('q 0.76 0.83 0.89 RG 0.7 w 36 194 540 145 re S Q\n');
    commands.push(textCommand('STUDENT SIGNATURE', 52, 317, 9, 'F2', [0.08, 0.48, 0.67]));
    commands.push(textCommand('Uploaded during account creation', 52, 300, 8, 'F1', [0.35, 0.42, 0.50]));
    const scale = Math.min(420 / signatureDimensions.width, 76 / signatureDimensions.height, 1);
    const width = Math.max(1, signatureDimensions.width * scale);
    const height = Math.max(1, signatureDimensions.height * scale);
    commands.push(`q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} 52 211 cm /StudentSignature Do Q\n`);
    commands.push('q 0.76 0.83 0.89 RG 0.6 w 52 208 m 530 208 l S Q\n');

    commands.push('q 0.76 0.83 0.89 RG 0.6 w 42 70 m 570 70 l S Q\n');
    commands.push(textCommand('Original IPCS Placement Rule Set appears on page 1 of this static PDF.', 42, 53, 8, 'F1', [0.35, 0.42, 0.50]));
    commands.push(textCommand('Rule set SHA-256: ' + String(rulesHash || '').slice(0, 16), 42, 39, 7, 'F1', [0.45, 0.51, 0.58]));
    return Buffer.from(commands.join(''), 'latin1');
}

function streamObject(dictionary, contents) {
    return Buffer.concat([
        Buffer.from(`<< ${dictionary} /Length ${contents.length} >>\nstream\n`, 'ascii'),
        contents,
        Buffer.from('\nendstream', 'ascii'),
    ]);
}

function imageObject(image, dimensions) {
    return streamObject(
        `/Type /XObject /Subtype /Image /Width ${dimensions.width} /Height ${dimensions.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
        image,
    );
}

function buildPdf(objects) {
    const chunks = [Buffer.from('%PDF-1.4\n%âãÏÓ\n', 'binary')];
    const offsets = [0];
    let offset = chunks[0].length;
    for (let index = 0; index < objects.length; index += 1) {
        offsets.push(offset);
        const wrapped = Buffer.concat([
            Buffer.from(`${index + 1} 0 obj\n`, 'ascii'),
            objects[index],
            Buffer.from('\nendobj\n', 'ascii'),
        ]);
        chunks.push(wrapped);
        offset += wrapped.length;
    }
    const xrefOffset = offset;
    const xref = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
    for (const objectOffset of offsets.slice(1)) xref.push(`${String(objectOffset).padStart(10, '0')} 00000 n \n`);
    xref.push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    chunks.push(Buffer.from(xref.join(''), 'ascii'));
    return Buffer.concat(chunks);
}

function createSignedPlacementRulePdf({ studentName, rollNumber, branch, place, createdAt, signatureImage, signatureDimensions }) {
    const rulesPdf = fs.readFileSync(RULE_SET_PDF_PATH);
    const rulesPageImage = fs.readFileSync(RULE_SET_PAGE_IMAGE_PATH);
    const rulesPageDimensions = readJpegDimensions(rulesPageImage);
    if (!rulesPageDimensions) throw new Error('Official placement rule PDF preview image is invalid.');
    const rulesHash = sha256(rulesPdf);
    const pageTwo = drawSignedPage({ studentName, rollNumber, branch, place, createdAt, signatureDimensions, rulesHash });
    const objects = [
        Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'ascii'),
        Buffer.from('<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>', 'ascii'),
        Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /RuleSet 4 0 R >> >> /Contents 5 0 R >>', 'ascii'),
        imageObject(rulesPageImage, rulesPageDimensions),
        streamObject('', Buffer.from('q 612 0 0 792 0 0 cm /RuleSet Do Q\n', 'ascii')),
        Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /StudentSignature 7 0 R >> /Font << /F1 8 0 R /F2 9 0 R >> >> /Contents 10 0 R >>', 'ascii'),
        imageObject(signatureImage, signatureDimensions),
        Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'ascii'),
        Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>', 'ascii'),
        streamObject('', pageTwo),
        Buffer.from('<< /Title (IPCS Placement Rule Set - Student Signed Copy) /Author (IPCS Global) /Subject (Static placement rule acceptance record) >>', 'ascii'),
    ];
    const pdf = buildPdf(objects);
    return { pdf, rulesHash, signedPdfHash: sha256(pdf) };
}

module.exports = { DECLARATION, RULE_SET_PAGE_IMAGE_PATH, RULE_SET_PDF_PATH, createSignedPlacementRulePdf, decodeSignatureImage, readJpegDimensions, sha256 };
