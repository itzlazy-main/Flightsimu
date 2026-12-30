export const EARTH_RADIUS_M = 6_371_008.8;
export const MERCATOR_MAX_LAT = 85.05112878;
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

export function normalizeLongitude(lon) {
  return ((lon + 180) % 360 + 360) % 360 - 180;
}

export function greatCircleDistance(a, b) {
  const lat1 = a.lat * RAD, lat2 = b.lat * RAD;
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = normalizeLongitude(b.lon - a.lon) * RAD;
  const q = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(q), Math.sqrt(1 - q));
}

export function initialBearing(a, b) {
  const lat1 = a.lat * RAD, lat2 = b.lat * RAD;
  const dLon = normalizeLongitude(b.lon - a.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) * DEG + 360) % 360;
}

export function destinationPoint(origin, bearingDeg, distanceM) {
  const delta = distanceM / EARTH_RADIUS_M;
  const theta = bearingDeg * RAD;
  const lat1 = origin.lat * RAD, lon1 = origin.lon * RAD;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(delta) +
    Math.cos(lat1) * Math.sin(delta) * Math.cos(theta)
  );
  const lon2 = lon1 + Math.atan2(
    Math.sin(theta) * Math.sin(delta) * Math.cos(lat1),
    Math.cos(delta) - Math.sin(lat1) * Math.sin(lat2)
  );
  return { lat: lat2 * DEG, lon: normalizeLongitude(lon2 * DEG) };
}

export function advanceGeographic(position, velocityX, velocityZ, dt) {
  const north = -velocityX * dt;
  const east = -velocityZ * dt;
  const distance = Math.hypot(north, east);
  if (!distance) return { lat: position.lat, lon: normalizeLongitude(position.lon) };
  return destinationPoint(position, Math.atan2(east, north) * DEG, distance);
}

export function localCoordinates(origin, point) {
  const north = (point.lat - origin.lat) * RAD * EARTH_RADIUS_M;
  const east = normalizeLongitude(point.lon - origin.lon) * RAD *
    EARTH_RADIUS_M * Math.cos(origin.lat * RAD);
  return { x: -north, z: -east };
}

export function latLonToTile(lat, lon, zoom) {
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 22) {
    throw new RangeError('Terrain zoom must be an integer from 0 to 22');
  }
  const n = 2 ** zoom;
  const clippedLat = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat));
  const latRad = clippedLat * RAD;
  const xFloat = ((normalizeLongitude(lon) + 180) / 360) * n;
  const yFloat = (1 - Math.asinh(Math.tan(latRad)) / Math.PI) * n / 2;
  return {
    z: zoom,
    x: Math.floor(xFloat) % n,
    y: Math.max(0, Math.min(n - 1, Math.floor(yFloat))),
    xFraction: xFloat - Math.floor(xFloat),
    yFraction: yFloat - Math.floor(yFloat)
  };
}

export function tileBounds(z, x, y) {
  const n = 2 ** z;
  const wrappedX = ((x % n) + n) % n;
  const longitude = tileX => tileX / n * 360 - 180;
  const latitude = tileY => Math.atan(Math.sinh(Math.PI * (1 - 2 * tileY / n))) * DEG;
  return {
    west: longitude(wrappedX),
    east: longitude(wrappedX + 1),
    north: latitude(y),
    south: latitude(y + 1)
  };
}
