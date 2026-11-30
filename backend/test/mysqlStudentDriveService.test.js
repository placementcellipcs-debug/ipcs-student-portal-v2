const test = require('node:test');
const assert = require('node:assert/strict');
const { getStudentDriveData } = require('../services/mysqlStudentDriveService');

const futureEvent = (externalEventId, fields) => ({
    id: `db-${externalEventId}`,
    title: fields.Title,
    company_name: '',
    starts_at: null,
    ends_at: null,
    location: fields['Event Happening in'] || '',
    status: 'active',
    metadata: JSON.stringify({ externalEventId, fields }),
});

test('MySQL student events filter drives by course and other events by branch', async () => {
    const student = {
        user_id: 'user-1', email: 'student@example.test', full_name: 'Test Student', phone: '0000000000',
        user_status: 'active', student_id: 'student-1', roll_number: 'TEST-1', personal_email: '',
        profile_phone: '', resume_url: '', profile_photo_url: '', student_status: 'active',
        profile_metadata: '{}', course_id: 'course-dm', course_name: 'DM', course_category: 'Digital Marketing',
        branch_id: 'branch-kochi', branch_name: 'Kochi Branch',
    };
    const driveRows = [
        futureEvent('DRK-1001', { Event: 'Placement Drive', Course: 'Digital Marketing', Title: 'Matching course drive', 'Date of the Event': '31/12/2026' }),
        futureEvent('DRK-1002', { Event: 'Placement Drive', Course: 'Industrial Automation', Title: 'Other course drive', 'Date of the Event': '31/12/2026' }),
        futureEvent('DRK-1003', { Event: 'Placement Drive', Course: '', Title: 'Unassigned drive', 'Date of the Event': '31/12/2026' }),
        futureEvent('DRK-1004', { Event: 'Placement Drive', Course: 'All Courses', Title: 'All course drive', 'Date of the Event': '31/12/2026' }),
        futureEvent('EVT-2001', { Event: 'Talentino', Branch: 'Kochi', Title: 'Matching branch event', 'Date of the Event': '31/12/2026' }),
        futureEvent('EVT-2002', { Event: 'Talentino', Branch: 'Pune', Title: 'Other branch event', 'Date of the Event': '31/12/2026' }),
        futureEvent('EVT-2003', { Event: 'Talentino', Branch: '', Title: 'Unassigned branch event', 'Date of the Event': '31/12/2026' }),
    ];
    const connection = {
        async execute(sql) {
            if (sql.includes('FROM users u JOIN student_profiles sp')) return [[student]];
            if (sql.includes('SELECT name, normalized_name FROM courses')) return [[]];
            if (sql.includes('FROM drives WHERE source')) return [driveRows];
            if (sql.includes('FROM drive_registrations dr JOIN drives d')) return [[]];
            throw new Error(`Unexpected SQL in service test: ${sql}`);
        },
    };

    const result = await getStudentDriveData({ email: student.email, connection });

    assert.deepEqual(result.events.map(event => event.id), ['DRK-1001', 'DRK-1004', 'EVT-2001']);
});
