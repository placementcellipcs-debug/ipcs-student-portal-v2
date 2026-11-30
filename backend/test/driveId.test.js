const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeDriveId, generatedDriveId, getEventDriveIds, buildUniqueEventIdIndex } = require('../utils/driveId');

test('drive IDs match despite source-sheet spacing around the hyphen', () => {
    assert.equal(normalizeDriveId('DRK - 1023'), 'DRK-1023');
    assert.equal(normalizeDriveId('drk-1023'), 'DRK-1023');
});

test('formula errors are treated as missing IDs', () => {
    assert.equal(normalizeDriveId('#REF!'), '');
});

test('the source array-formula drive ID can be recovered from its sheet row', () => {
    assert.equal(generatedDriveId(24), 'DRK-1023');
    assert.equal(generatedDriveId(93), 'DRK-1092');
    assert.equal(generatedDriveId(1), '');
});

test('an event code is a safe alias for the canonical Drive ID', () => {
    const ids = getEventDriveIds({ driveId: 'DRK - 1053', eventId: 'EVT-20261016-TPW4' }, 54);
    assert.equal(ids.canonicalId, 'DRK-1053');
    assert.deepEqual(ids.aliases, ['DRK-1053', 'EVT-20261016-TPW4']);
});

test('missing formula output recovers the Drive ID and still accepts the event code', () => {
    const ids = getEventDriveIds({ driveId: '#REF!', eventId: 'EVT-20261016-TPW4' }, 54);
    assert.equal(ids.canonicalId, 'DRK-1053');
    assert.deepEqual(ids.aliases, ['DRK-1053', 'EVT-20261016-TPW4']);
});

test('event aliases map back to one canonical ID and ambiguous aliases stay unresolved', () => {
    const first = { ...getEventDriveIds({ driveId: 'DRK-1053', eventId: 'EVT-1053' }, 54), title: 'First' };
    const second = { ...getEventDriveIds({ driveId: 'DRK-1054', eventId: 'EVT-1054' }, 55), title: 'Second' };
    const duplicate = { ...getEventDriveIds({ driveId: 'DRK-1055', eventId: 'EVT-1053' }, 56), title: 'Ambiguous' };
    const index = buildUniqueEventIdIndex([first, second, duplicate]);
    assert.equal(index.get('EVT-1054')?.canonicalId, 'DRK-1054');
    assert.equal(index.has('EVT-1053'), false);
});
