const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { hashSheetPassword, verifySheetPassword } = require('../services/sheetPasswordService');

test('legacy plaintext sheet credentials are upgraded to a bcrypt hash on successful verification', async () => {
    const result = await verifySheetPassword('legacy-pass-123', 'legacy-pass-123');
    assert.equal(result.matches, true);
    assert.ok(result.upgradeHash);
    assert.notEqual(result.upgradeHash, 'legacy-pass-123');
    assert.equal(await bcrypt.compare('legacy-pass-123', result.upgradeHash), true);
});

test('bcrypt sheet credentials verify without requiring another upgrade', async () => {
    const storedHash = await bcrypt.hash('hashed-pass-123', 4);
    const result = await verifySheetPassword('hashed-pass-123', storedHash);
    assert.deepEqual(result, { matches: true, upgradeHash: null });
});

test('incorrect legacy credentials do not authenticate', async () => {
    assert.deepEqual(await verifySheetPassword('wrong', 'legacy-pass-123'), { matches: false, upgradeHash: null });
});

test('legacy passwords longer than bcrypt limits are safely upgraded and remain usable', async () => {
    const tooLong = 'x'.repeat(73);
    const result = await verifySheetPassword(tooLong, tooLong);
    assert.equal(result.matches, true);
    assert.match(result.upgradeHash, /^\$bcrypt-sha256\$\$2[aby]\$/);
    assert.equal((await verifySheetPassword(tooLong, result.upgradeHash)).matches, true);
    assert.equal((await verifySheetPassword('different', result.upgradeHash)).matches, false);
});

test('new archive hashes preserve bcrypt compatibility for ordinary passwords', async () => {
    const hash = await hashSheetPassword('ordinary-pass-123');
    assert.match(hash, /^\$2[aby]\$/);
    assert.equal((await verifySheetPassword('ordinary-pass-123', hash)).matches, true);
});
