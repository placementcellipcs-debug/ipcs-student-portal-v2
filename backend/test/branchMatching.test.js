const test = require('node:test');
const assert = require('node:assert/strict');
const { branchMatches } = require('../utils/branchMatching');

test('blank branch audience is not broadcast to every student', () => {
    assert.equal(branchMatches('', 'Pune'), false);
    assert.equal(branchMatches('   ', 'Pune'), false);
});

test('explicit all-branch audiences include every known branch', () => {
    assert.equal(branchMatches('All Branches', 'Pune'), true);
    assert.equal(branchMatches('All Campuses', 'Bangalore Branch'), true);
});

test('branch audiences match normalized branch names and lists', () => {
    assert.equal(branchMatches('Pune Branch', 'Pune'), true);
    assert.equal(branchMatches('Kochi; Pune', 'Pune Branch'), true);
    assert.equal(branchMatches('Kochi', 'Pune'), false);
});

test('a missing student branch never receives a branch-scoped event', () => {
    assert.equal(branchMatches('All Branches', ''), false);
    assert.equal(branchMatches('Pune', null), false);
});
