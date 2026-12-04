const test = require('node:test');
const assert = require('node:assert/strict');
const router = require('../routes/dashboardRoutes');
const authenticateToken = require('../middleware/authMiddleware');

function routesFor(method, path) {
    return router.stack
        .map(layer => layer.route)
        .filter(route => route && route.path === path && route.methods[method]);
}

test('all dashboard routes that return student or activity data require authentication', () => {
    for (const layer of router.stack) {
        const route = layer.route;
        if (!route) continue;
        const isSignedDownload = route.path === '/app-downloads/file';
        if (isSignedDownload) continue;
        assert.equal(route.stack[0]?.handle, authenticateToken, `${Object.keys(route.methods).join(',')} ${route.path} must use the shared session check`);
    }
});

test('aptitude leaderboard requires a signed-in student session', () => {
    const matches = routesFor('get', '/aptitude/leaderboard');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].stack[0].handle, authenticateToken);
});

test('installer file streaming remains limited to short-lived signed download links', () => {
    const matches = routesFor('get', '/app-downloads/file');
    assert.equal(matches.length, 1);
    assert.equal(matches[0].stack.length, 1);
});
