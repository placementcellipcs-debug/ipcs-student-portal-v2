const test = require('node:test');
const assert = require('node:assert/strict');
const { findStudent } = require('../services/mysqlGamePalService');

function connectionWith(rows) {
    let statement = '';
    return {
        async execute(sql) {
            statement = sql;
            return [rows];
        },
        get statement() { return statement; },
    };
}

test('GamePal student lookup only returns one active account for an email', async () => {
    const connection = connectionWith([{ user_id: 'user-1', student_id: 'student-1', full_name: 'Test Student' }]);
    const student = await findStudent('student@example.invalid', connection);
    assert.equal(student.student_id, 'student-1');
    assert.match(connection.statement, /u\.status = 'active' AND sp\.status = 'active'/);
    assert.match(connection.statement, /LIMIT 2/);
});

test('GamePal refuses ambiguous student identities instead of selecting an arbitrary profile', async () => {
    const connection = connectionWith([
        { user_id: 'user-1', student_id: 'student-1' },
        { user_id: 'user-2', student_id: 'student-2' },
    ]);
    await assert.rejects(findStudent('student@example.invalid', connection), error => {
        assert.equal(error.status, 409);
        assert.equal(error.code, 'STUDENT_PROFILE_AMBIGUOUS');
        return true;
    });
});

test('GamePal returns no identity when no active student profile exists', async () => {
    assert.equal(await findStudent('student@example.invalid', connectionWith([])), null);
});
