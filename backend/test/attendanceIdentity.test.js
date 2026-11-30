const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAttendanceIdentityIndex, matchAttendanceStudent } = require('../utils/attendanceIdentity');

const students = [
    { id: 'student-1', roll_number: 'IPCS 101', full_name: 'Asha Menon', branch_name: 'Kochi Branch', email: 'asha@example.com' },
];

test('attendance identity prefers an exact unique roll number', () => {
    const index = buildAttendanceIdentityIndex(students);
    assert.deepEqual(matchAttendanceStudent({ sourceStudentId: 'ipcs101', studentName: 'Different Name', branchName: 'Other' }, index), {
        student: students[0], method: 'roll_number', reason: '',
    });
});

test('attendance can use exact unique name and branch when the source roll does not match', () => {
    const index = buildAttendanceIdentityIndex(students);
    const result = matchAttendanceStudent({ sourceStudentId: 'legacy-id', studentName: '  ASHA   MENON ', branchName: 'kochi   branch' }, index);
    assert.equal(result.student.id, 'student-1');
    assert.equal(result.method, 'exact_unique_name_branch');
});

test('duplicate name and branch candidates are never guessed', () => {
    const index = buildAttendanceIdentityIndex([...students, {
        id: 'student-2', roll_number: 'IPCS 102', full_name: 'Asha Menon', branch_name: 'Kochi Branch', email: 'asha2@example.com',
    }]);
    assert.deepEqual(matchAttendanceStudent({ sourceStudentId: 'legacy-id', studentName: 'Asha Menon', branchName: 'Kochi Branch' }, index), {
        student: null, method: '', reason: 'ambiguous_name_and_branch',
    });
});

test('a candidate with a duplicated email cannot be linked by name and branch', () => {
    const index = buildAttendanceIdentityIndex([...students, {
        id: 'student-2', roll_number: 'IPCS 102', full_name: 'Other Student', branch_name: 'Kochi Branch', email: 'asha@example.com',
    }]);
    assert.deepEqual(matchAttendanceStudent({ sourceStudentId: 'legacy-id', studentName: 'Asha Menon', branchName: 'Kochi Branch' }, index), {
        student: null, method: '', reason: 'candidate_identity_not_unique',
    });
});

test('missing branch or name remains unlinked', () => {
    const index = buildAttendanceIdentityIndex(students);
    assert.equal(matchAttendanceStudent({ sourceStudentId: 'legacy-id', studentName: 'Asha Menon', branchName: '' }, index).reason, 'missing_name_or_branch');
});
