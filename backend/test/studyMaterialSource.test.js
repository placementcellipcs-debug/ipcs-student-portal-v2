const test = require('node:test');
const assert = require('node:assert/strict');
const { getSourceIdentity, markDuplicateSources } = require('../controllers/studyMaterialController');

test('SharePoint share tokens do not make the same file look like two different sources', () => {
    const first = 'https://tenant.sharepoint.com/:p:/r/sites/course/Shared%20Documents/module.pptx?e=first';
    const refreshed = 'https://tenant.sharepoint.com/:p:/r/sites/course/Shared%20Documents/module.pptx?e=second';
    assert.equal(getSourceIdentity(first), getSourceIdentity(refreshed));
});

test('Google Drive links resolve to the same file identity across view URL variants', () => {
    const view = 'https://drive.google.com/file/d/FILE_KEY_123/view?usp=sharing';
    const query = 'https://drive.google.com/open?id=FILE_KEY_123';
    assert.equal(getSourceIdentity(view), getSourceIdentity(query));
});

test('reusing a source file across different modules is flagged for staff review', () => {
    const sharedLink = 'https://tenant.sharepoint.com/:p:/r/sites/course/Shared%20Documents/shared.pptx?e=abc';
    const result = markDuplicateSources([
        { id: 'material-one', course: 'Digital Marketing', topic: 'Module 1', title: 'Intro', oneDriveLink: sharedLink },
        { id: 'material-two', course: 'Digital Marketing', topic: 'Module 2', title: 'SEO', oneDriveLink: sharedLink },
        { id: 'material-three', course: 'Data Analytics', topic: 'Module 1', title: 'Analytics', oneDriveLink: '' },
    ]);
    assert.deepEqual(result.map(material => material.sourceConflict), [true, true, false]);
});
