const crypto = require('crypto');
const NodeCache = require('node-cache');

// Process-local throttling is an immediate safety net for the portal's current
// single-instance deployment. Use a shared store if the API is scaled out.
const buckets = new NodeCache({ stdTTL: 0, checkperiod: 60, useClones: false });

const hashedKey = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function createAuthRateLimit({ name, windowMs, ipLimit, emailLimit = 0 }) {
  return (req, res, next) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const email = String(req.body?.email || '').trim().toLowerCase();
    const keys = [{ key: `auth:${name}:ip:${hashedKey(ip)}`, limit: ipLimit }];
    if (emailLimit && email) keys.push({ key: `auth:${name}:email:${hashedKey(email)}`, limit: emailLimit });

    const blocked = keys.map((item) => ({ ...item, bucket: buckets.get(item.key) }))
      .find(({ limit, bucket }) => bucket && bucket.expiresAt > now && bucket.count >= limit);
    if (blocked) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((blocked.bucket.expiresAt - now) / 1000))));
      return res.status(429).json({ success: false, code: 'AUTH_RATE_LIMITED', message: 'Too many attempts. Please wait and try again.' });
    }

    for (const { key, limit } of keys) {
      const current = buckets.get(key);
      const bucket = current && current.expiresAt > now
        ? current
        : { count: 0, expiresAt: now + windowMs };
      bucket.count += 1;
      buckets.set(key, bucket, Math.max(1, Math.ceil((bucket.expiresAt - now) / 1000)));
    }
    return next();
  };
}

const loginRateLimit = createAuthRateLimit({ name: 'login', windowMs: 15 * 60 * 1000, ipLimit: 120, emailLimit: 15 });
const registerRateLimit = createAuthRateLimit({ name: 'register', windowMs: 60 * 60 * 1000, ipLimit: 30, emailLimit: 5 });
const forgotPasswordRateLimit = createAuthRateLimit({ name: 'forgot', windowMs: 30 * 60 * 1000, ipLimit: 20, emailLimit: 5 });
const resetPasswordRateLimit = createAuthRateLimit({ name: 'reset', windowMs: 15 * 60 * 1000, ipLimit: 20, emailLimit: 0 });

module.exports = {
  createAuthRateLimit,
  forgotPasswordRateLimit,
  loginRateLimit,
  registerRateLimit,
  resetPasswordRateLimit,
};
