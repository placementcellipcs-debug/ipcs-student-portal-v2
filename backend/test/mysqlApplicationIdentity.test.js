const test = require('node:test');
const assert = require('node:assert/strict');
const { ApplicationError, applyForOpening, getVacancyData } = require('../services/mysqlApplicationService');

const duplicateStudents = [
    { student_id: 'student-a', user_status: 'active', student_status: 'active' },
    { student_id: 'student-b', user_status: 'active', student_status: 'active' },
];

const duplicateConnection = {
    async execute(sql) {
        assert.match(sql, /LIMIT 2/);
        return [duplicateStudents];
    },
};

test('job list lookup refuses an ambiguous student identity', async () => {
    await assert.rejects(
        getVacancyData({ email: 'student@example.invalid', connection: duplicateConnection }),
        error => error instanceof ApplicationError && error.status === 409 && error.code === 'STUDENT_IDENTITY_AMBIGUOUS',
    );
});

test('job application submission refuses an ambiguous student identity before writing', async () => {
    await assert.rejects(
        applyForOpening({ email: 'student@example.invalid', jobId: 'JOB-1', connection: duplicateConnection }),
        error => error instanceof ApplicationError && error.status === 409 && error.code === 'STUDENT_IDENTITY_AMBIGUOUS',
    );
});

test('job access refuses a non-active account', async () => {
    const connection = {
        async execute(sql) {
            assert.match(sql, /LIMIT 2/);
            return [[{ student_id: 'student-a', user_status: 'inactive', student_status: 'active' }]];
        },
    };
    await assert.rejects(
        getVacancyData({ email: 'student@example.invalid', connection }),
        error => error instanceof ApplicationError && error.status === 403 && error.code === 'STUDENT_ACCOUNT_INACTIVE',
    );
});
