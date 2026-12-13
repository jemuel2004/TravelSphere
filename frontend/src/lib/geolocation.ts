export interface Position {
  lat: number;
  lng: number;
  accuracy: number;
  altitude: number | null;
}

/** Reads the device position (high accuracy). Rejects with a user-friendly message. */
export function getPosition(timeout = 20_000): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This device does not support location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: Math.round(p.coords.latitude * 1e6) / 1e6,
          lng: Math.round(p.coords.longitude * 1e6) / 1e6,
          accuracy: Math.round(p.coords.accuracy),
          altitude: p.coords.altitude == null ? null : Math.round(p.coords.altitude),
        }),
      (err) => {
        const messages: Record<number, string> = {
          1: 'Location permission was denied. Allow location access in your browser settings.',
          2: 'Your location could not be determined. Move to an open area and try again.',
          3: 'Getting your location took too long. Try again outdoors.',
        };
        reject(new Error(messages[err.code] ?? 'Could not get your location.'));
      },
      { enableHighAccuracy: true, timeout, maximumAge: 15_000 },
    );
  });
}
