// Phone GPS, and placing a pin on an outdoor sheet from GPS once the sheet has two reference points.
// Indoors GPS is often off by 10-50 m, so the app saves it with its accuracy but asks for a tap on the plan.

export function gpsSupported() {
  return 'geolocation' in navigator;
}

// One reading. Resolves {lat, lon, acc, at} or rejects with a readable message.
export function readGps(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!gpsSupported()) { reject(new Error('This browser has no GPS access.')); return; }
    if (!window.isSecureContext) { reject(new Error('GPS needs the page to open over HTTPS.')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy), at: Date.now() }),
      (err) => {
        const msg = err.code === 1 ? 'Location permission was refused. Allow location for this site in the browser settings.'
          : err.code === 3 ? 'GPS did not answer in time. Try again near a window or outdoors.'
            : 'GPS is not available right now.';
        reject(new Error(msg));
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 5000 }
    );
  });
}

// Keep improving the reading for a few seconds and report each better one.
export function watchGps(onFix, onError) {
  if (!gpsSupported() || !window.isSecureContext) { onError && onError(new Error('GPS needs HTTPS.')); return () => {}; }
  let best = null;
  const id = navigator.geolocation.watchPosition(
    (p) => {
      const fix = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy), at: Date.now() };
      if (!best || fix.acc <= best.acc || Date.now() - best.at > 20000) { best = fix; onFix(fix); }
    },
    (err) => onError && onError(err),
    { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 }
  );
  return () => navigator.geolocation.clearWatch(id);
}

const M_PER_DEG_LAT = 110574;
function toLocal(lat, lon, ref) {
  const mPerDegLon = 111320 * Math.cos((ref.lat * Math.PI) / 180);
  return { e: (lon - ref.lon) * mPerDegLon, n: (lat - ref.lat) * M_PER_DEG_LAT };
}

// geo = { p1: {x, y, lat, lon}, p2: {...} } with x, y as fractions of the sheet; sheetW/H in pixels.
// Returns {x, y} as fractions, using a similarity transform (move, turn, scale).
export function gpsToSheet(fix, geo, sheetW, sheetH) {
  if (!geo || !geo.p1 || !geo.p2) return null;
  const ref = geo.p1;
  const m1 = toLocal(geo.p1.lat, geo.p1.lon, ref), m2 = toLocal(geo.p2.lat, geo.p2.lon, ref), m = toLocal(fix.lat, fix.lon, ref);
  // complex numbers: map z_m = e - i n  ->  z_p = px + i py  (image y grows downward)
  const zm1 = [m1.e, -m1.n], zm2 = [m2.e, -m2.n], zm = [m.e, -m.n];
  const zp1 = [geo.p1.x * sheetW, geo.p1.y * sheetH], zp2 = [geo.p2.x * sheetW, geo.p2.y * sheetH];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const mul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const div = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
  const dm = sub(zm2, zm1);
  if (Math.hypot(dm[0], dm[1]) < 3) return null; // reference points too close together (< 3 m)
  const a = div(sub(zp2, zp1), dm);
  const p = mul(a, sub(zm, zm1));
  const px = p[0] + zp1[0], py = p[1] + zp1[1];
  return { x: px / sheetW, y: py / sheetH };
}

export function metresBetween(a, b) {
  const m = toLocal(b.lat, b.lon, a);
  return Math.hypot(m.e, m.n);
}
