import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

const POSITION_OPTIONS = {
  enableHighAccuracy: true,
  timeout: 20000,
  maximumAge: 0,
};

const permissionDeniedError = () => Object.assign(new Error('Location permission was denied.'), { code: 1 });

export async function getPortalLocation() {
  let position;

  if (Capacitor.isNativePlatform()) {
    let permission = await Geolocation.checkPermissions();
    if (permission.location !== 'granted') {
      permission = await Geolocation.requestPermissions({ permissions: ['location'] });
    }
    if (permission.location !== 'granted') throw permissionDeniedError();
    position = await Geolocation.getCurrentPosition(POSITION_OPTIONS);
  } else {
    if (!globalThis.navigator?.geolocation) {
      throw Object.assign(new Error('Location is not supported by this browser.'), { code: 'UNSUPPORTED' });
    }
    position = await new Promise((resolve, reject) => {
      globalThis.navigator.geolocation.getCurrentPosition(resolve, reject, POSITION_OPTIONS);
    });
  }

  const { latitude, longitude, accuracy } = position.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('The device returned an invalid location. Please retry.');
  }
  return { latitude, longitude, accuracy: Number.isFinite(accuracy) ? accuracy : null };
}

export function getPortalLocationErrorMessage(error) {
  const code = error?.code;
  const details = `${code || ''} ${error?.message || ''}`.toLowerCase();
  if (code === 1 || /permission.*denied|user denied/.test(details)) {
    return 'Location permission was denied. Allow precise location access in your browser or device settings, then retry.';
  }
  if (code === 3 || /timeout/.test(details)) {
    return 'Location request timed out. Move to an open area and retry.';
  }
  if (code === 2 || /position unavailable|location services.*disabled|location unavailable/.test(details)) {
    return 'The device could not determine your location. Turn on Location Services, move to an open area, and retry.';
  }
  if (code === 'UNSUPPORTED') return 'Location is not supported by this device or browser.';
  return 'Could not get your location. Check Location Services and try again.';
}
