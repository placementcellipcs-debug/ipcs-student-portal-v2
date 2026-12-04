const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const BCRYPT_SHA256_PREFIX = '$bcrypt-sha256$';
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const BCRYPT_SHA256_HASH = /^\$bcrypt-sha256\$\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

const sha256Base64 = password => crypto.createHash('sha256').update(String(password), 'utf8').digest('base64');

async function hashSheetPassword(password) {
  const candidate = String(password || '');
  const prehash = Buffer.byteLength(candidate, 'utf8') > 72;
  const bcryptInput = prehash ? sha256Base64(candidate) : candidate;
  const hash = await bcrypt.hash(bcryptInput, 10);
  return prehash ? `${BCRYPT_SHA256_PREFIX}${hash}` : hash;
}

async function verifySheetPassword(password, storedCredential) {
  const candidate = String(password || '');
  const stored = String(storedCredential || '');
  if (BCRYPT_SHA256_HASH.test(stored)) {
    let matches = false;
    try { matches = await bcrypt.compare(sha256Base64(candidate), stored.slice(BCRYPT_SHA256_PREFIX.length)); } catch { /* Treat malformed hashes as invalid. */ }
    return { matches, upgradeHash: null };
  }
  if (BCRYPT_HASH.test(stored)) {
    let matches = false;
    try { matches = await bcrypt.compare(candidate, stored); } catch { /* Treat malformed hashes as invalid. */ }
    return { matches, upgradeHash: null };
  }

  if (stored !== candidate) return { matches: false, upgradeHash: null };
  return {
    matches: true,
    upgradeHash: await hashSheetPassword(candidate),
  };
}

module.exports = { hashSheetPassword, verifySheetPassword };
