const crypto = require('crypto');
const NodeCache = require('node-cache');

// Process-local throttling is an immediate safety net for the portal's current
// single-instance deployment. Use a shared store if the API is scaled out.
const buckets = new NodeCache({ stdTTL: 0, checkperiod: 60, useClones: false });

const hashedKey = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function createAuthRateLimit({ name, windowMs, ipLimit, emailLimit = 0, emailWindowMs = windowMs, emailLimitMessage = '', now = Date.now }) {
  return (req, res, next) => {
    const currentTime = now();
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const email = String(req.body?.email || '').trim().toLowerCase();
    const keys = [{ key: `auth:${name}:ip:${hashedKey(ip)}`, limit: ipLimit, windowMs, scope: 'ip' }];
    if (emailLimit && email) {
      keys.push({ key: `auth:${name}:email:${hashedKey(email)}`, limit: emailLimit, windowMs: emailWindowMs, scope: 'email' });
    }

    const blocked = keys.map((item) => ({ ...item, bucket: buckets.get(item.key) }))
      .find(({ limit, bucket }) => bucket && bucket.expiresAt > currentTime && bucket.count >= limit);
    if (blocked) {
      const retryAfterSeconds = Math.max(1, Math.ceil((blocked.bucket.expiresAt - currentTime) / 1000));
      res.set('Retry-After', String(retryAfterSeconds));
      const message = blocked.scope === 'email' && emailLimitMessage
        ? emailLimitMessage
        : 'Too many attempts. Please wait and try again.';
      return res.status(429).json({ success: false, code: 'AUTH_RATE_LIMITED', retryAfterSeconds, message });
    }

    for (const { key, windowMs: bucketWindowMs } of keys) {
      const current = buckets.get(key);
      const bucket = current && current.expiresAt > currentTime
        ? current
        : { count: 0, expiresAt: currentTime + bucketWindowMs };
      bucket.count += 1;
      buckets.set(key, bucket, Math.max(1, Math.ceil((bucket.expiresAt - currentTime) / 1000)));
    }
    return next();
  };
}

const loginRateLimit = createAuthRateLimit({ name: 'login', windowMs: 15 * 60 * 1000, ipLimit: 120, emailLimit: 15 });
const registerRateLimit = createAuthRateLimit({ name: 'register', windowMs: 60 * 60 * 1000, ipLimit: 30, emailLimit: 5 });
const forgotPasswordRateLimit = createAuthRateLimit({
  name: 'forgot',
  windowMs: 30 * 60 * 1000,
  ipLimit: 20,
  emailLimit: 1,
  emailWindowMs: 5 * 60 * 1000,
  emailLimitMessage: 'A password reset link was already requested for this student. Please wait 5 minutes before trying again.',
});
const resetPasswordRateLimit = createAuthRateLimit({ name: 'reset', windowMs: 15 * 60 * 1000, ipLimit: 20, emailLimit: 0 });

module.exports = {
  createAuthRateLimit,
  forgotPasswordRateLimit,
  loginRateLimit,
  registerRateLimit,
  resetPasswordRateLimit,
};
