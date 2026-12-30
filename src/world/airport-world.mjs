import { destinationPoint, greatCircleDistance, initialBearing, localCoordinates } from './geodesy.mjs';

const FT_TO_M = 0.3048;

function pointFromEndpoint(endpoint) {
  return { lat: endpoint[0], lon: endpoint[1] };
}

function headingError(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

export function chooseDepartureRunway(airport, desiredHeading = 90) {
  if (!airport?.runways?.length) throw new Error(`Airport ${airport?.icao || '(unknown)'} has no runway records`);
  let choice = null;
  for (const runway of airport.runways) {
    if (!Array.isArray(runway.le) || !Array.isArray(runway.he)) continue;
    const heading = Number.isFinite(runway.headingTrue)
      ? runway.headingTrue
      : initialBearing(pointFromEndpoint(runway.le), pointFromEndpoint(runway.he));
    for (const direction of [
      { start: runway.le, end: runway.he, heading },
      { start: runway.he, end: runway.le, heading: (heading + 180) % 360 }
    ]) {
      const error = headingError(direction.heading, desiredHeading);
      if (!choice || error < choice.error) choice = { runway, ...direction, error };
    }
  }
  if (!choice) throw new Error(`Airport ${airport.icao} has no usable runway endpoints`);
  return {
    ...choice,
    start: pointFromEndpoint(choice.start),
    end: pointFromEndpoint(choice.end),
    widthM: (Number(choice.runway.widthFt) || 150) * FT_TO_M,
    lengthM: Number(choice.runway.lengthFt) * FT_TO_M
  };
}

export function runwayFootprint(airport, runway) {
  if (!Array.isArray(runway.le) || !Array.isArray(runway.he)) {
    throw new TypeError('Runway endpoints must be [latitude, longitude] pairs');
  }
  const start = localCoordinates(airport, pointFromEndpoint(runway.le));
  const end = localCoordinates(airport, pointFromEndpoint(runway.he));
  const dx = end.x - start.x, dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 100) throw new RangeError('Runway endpoints are invalid');
  const width = (Number(runway.widthFt) || 150) * FT_TO_M;
  const nx = -dz / length * width / 2, nz = dx / length * width / 2;
  return {
    corners: [
      { x: start.x + nx, z: start.z + nz },
      { x: start.x - nx, z: start.z - nz },
      { x: end.x - nx, z: end.z - nz },
      { x: end.x + nx, z: end.z + nz }
    ],
    start,
    end,
    lengthM: length,
    widthM: width,
    headingTrue: Number.isFinite(runway.headingTrue)
      ? runway.headingTrue
      : initialBearing(pointFromEndpoint(runway.le), pointFromEndpoint(runway.he))
  };
}

export function runwayAlignment(position, airport, runway, aircraftHeading) {
  const start = pointFromEndpoint(runway.le);
  const end = pointFromEndpoint(runway.he);
  const p = localCoordinates(start, position);
  const q = localCoordinates(start, end);
  const length = Math.hypot(q.x, q.z);
  const along = (p.x * q.x + p.z * q.z) / length;
  const crossTrack = Math.abs(p.x * q.z - p.z * q.x) / length;
  const widthM = (Number(runway.widthFt) || 150) * FT_TO_M;
  const headingTrue = Number.isFinite(runway.headingTrue)
    ? runway.headingTrue
    : initialBearing(start, end);
  const headingErrorDeg = Math.min(
    headingError(aircraftHeading, headingTrue),
    headingError(aircraftHeading, (headingTrue + 180) % 360)
  );
  return {
    along,
    crossTrack,
    headingErrorDeg,
    onRunway: along >= 0 && along <= length && crossTrack <= widthM / 2 + 8,
    lengthM: length,
    widthM,
    distanceToCenterM: greatCircleDistance(position, airport)
  };
}

export function runwayThreshold(choice, distancePastThresholdM = 0) {
  return destinationPoint(choice.start, choice.heading, distancePastThresholdM);
}

export function approachStart(choice, distanceM = 6_000) {
  return destinationPoint(choice.start, choice.heading + 180, distanceM);
}
