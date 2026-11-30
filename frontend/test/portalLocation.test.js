import test from 'node:test';
import assert from 'node:assert/strict';
import { getPortalLocationErrorMessage } from '../src/utils/portalLocation.js';

test('portal GPS explains a denied location permission', () => {
  assert.match(
    getPortalLocationErrorMessage({ code: 1, message: 'User denied Geolocation' }),
    /permission was denied/i,
  );
});

test('portal GPS explains a location timeout', () => {
  assert.match(
    getPortalLocationErrorMessage({ code: 3, message: 'Timeout expired' }),
    /timed out/i,
  );
});

test('portal GPS explains unavailable and unsupported location services', () => {
  assert.match(
    getPortalLocationErrorMessage({ code: 2, message: 'Position unavailable' }),
    /could not determine your location/i,
  );
  assert.match(
    getPortalLocationErrorMessage({ code: 'UNSUPPORTED' }),
    /not supported/i,
  );
});
