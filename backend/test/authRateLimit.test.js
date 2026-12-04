const test = require('node:test');
const assert = require('node:assert/strict');
const { createAuthRateLimit } = require('../middleware/authRateLimit');

function send(middleware, ip, email) {
    let statusCode = 200;
    let body = null;
    let nextCalled = false;
    const headers = {};
    const response = {
        set(name, value) { headers[name] = value; return this; },
        status(value) { statusCode = value; return this; },
        json(value) { body = value; return this; },
    };
    middleware({ ip, socket: { remoteAddress: ip }, body: { email } }, response, () => { nextCalled = true; });
    return { statusCode, body, headers, nextCalled };
}

test('auth limiter blocks repeated attempts from one IP and provides a retry delay', () => {
    const middleware = createAuthRateLimit({ name: 'test-ip-limit', windowMs: 60_000, ipLimit: 2 });
    assert.equal(send(middleware, '192.0.2.10', '').nextCalled, true);
    assert.equal(send(middleware, '192.0.2.10', '').nextCalled, true);
    const blocked = send(middleware, '192.0.2.10', '');
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.body.code, 'AUTH_RATE_LIMITED');
    assert.ok(Number(blocked.headers['Retry-After']) > 0);
});

test('auth limiter blocks repeated attempts against one normalized email across IPs', () => {
    const middleware = createAuthRateLimit({ name: 'test-email-limit', windowMs: 60_000, ipLimit: 10, emailLimit: 1 });
    assert.equal(send(middleware, '192.0.2.11', 'STUDENT@example.invalid').nextCalled, true);
    const blocked = send(middleware, '192.0.2.12', 'student@example.invalid');
    assert.equal(blocked.statusCode, 429);
    assert.equal(blocked.body.code, 'AUTH_RATE_LIMITED');
});
