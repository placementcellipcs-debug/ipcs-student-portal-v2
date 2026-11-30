import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPortalDate,
  formatPortalDateTime,
  formatPortalTime,
} from '../src/utils/portalDate.js';

test('portal dates use DD/MM/YYYY for ISO and already formatted dates', () => {
  assert.equal(formatPortalDate('2026-11-30'), '30/11/2026');
  assert.equal(formatPortalDate('30/11/2026'), '30/11/2026');
  assert.equal(formatPortalDate('not a date'), '');
});

test('portal times always include seconds in 24-hour format', () => {
  assert.equal(formatPortalTime('9:05 AM'), '09:05:00');
  assert.equal(formatPortalTime('18:02'), '18:02:00');
  assert.equal(formatPortalTime('24:01'), '');
});

test('combined portal timestamps use DD/MM/YYYY HH:MM:SS in India time', () => {
  assert.equal(formatPortalDateTime('2026-11-30T12:34:56Z'), '30/11/2026 18:04:56');
  assert.equal(formatPortalDateTime('30/11/2026 09:05:06'), '30/11/2026 09:05:06');
  assert.equal(formatPortalDateTime('2026-11-30'), '30/11/2026');
  assert.equal(formatPortalDateTime('not a timestamp'), '');
});
