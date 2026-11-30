const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeCourse } = require('../services/courseService');
const { courseMatches } = require('../services/mysqlStudentDriveService');

test('course audiences honor the same known aliases as the sheet-backed portal', () => {
    assert.equal(courseMatches('DM', new Set([normalizeCourse('Digital Marketing')])), true);
    assert.equal(courseMatches('BMS & CCTV', new Set([normalizeCourse('Building Management Systems and CCTV')])), true);
    assert.equal(courseMatches('IT', new Set([normalizeCourse('Information Technology')])), true);
});

test('blank course audience stays hidden while an explicit all-course audience is visible', () => {
    const studentCourses = new Set([normalizeCourse('Digital Marketing')]);
    assert.equal(courseMatches('', studentCourses), false);
    assert.equal(courseMatches('   ', studentCourses), false);
    assert.equal(courseMatches('All Courses', studentCourses), true);
    assert.equal(courseMatches('All Students', new Set()), true);
});

test('a drive for a different course stays hidden', () => {
    assert.equal(courseMatches('Industrial Automation', new Set([normalizeCourse('Digital Marketing')])), false);
});
