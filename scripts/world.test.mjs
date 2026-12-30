import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceGeographic,
  greatCircleDistance,
  initialBearing,
  latLonToTile,
  localCoordinates,
  tileBounds
} from '../src/world/geodesy.mjs';
import {
  chooseDepartureRunway,
  runwayAlignment,
  runwayFootprint,
  runwayThreshold
} from '../src/world/airport-world.mjs';
import {
  decodeTerrariumRGBA,
  ElevationStreamer,
  terrainZoomForAltitude
} from '../src/world/terrain-stream.mjs';
import { parseAirportFeatures } from '../src/world/osm-airport.mjs';
import airportData from '../assets/world/airports.json' with { type: 'json' };

const airport = code => airportData.airports.find(item => item.icao === code);
const makeTile = (z, x, y, value = 0) => ({
  z, x, y, width: 256, height: 256,
  bounds: tileBounds(z, x, y),
  elevations: new Float32Array(256 * 256).fill(value)
});

test('WGS84 route math matches the VOCI to OMDB airport records', () => {
  const from = airport('VOCI'), to = airport('OMDB');
  assert.ok(from && to);
  assert.ok(Math.abs(from.lat - 10.151047) < 1e-6);
  assert.ok(Math.abs(from.lon - 76.400838) < 1e-6);
  assert.ok(Math.abs(to.lat - 25.24979) < 1e-6);
  assert.ok(Math.abs(to.lon - 55.370992) < 1e-6);
  assert.ok(Math.abs(greatCircleDistance(from, to) / 1852 - 1502.1) < 1);
  assert.ok(Math.abs(initialBearing(from, to) - 309.9) < 0.2);
});

test('geographic conversion and movement remain stable across longitude wrap', () => {
  const start = { lat: 10, lon: 179.999 };
  const moved = advanceGeographic(start, 0, -250, 10);
  assert.ok(moved.lon < -179.9);
  assert.ok(moved.lat > 9.999);
  const local = localCoordinates(start, moved);
  assert.ok(local.z < 0);
  assert.ok(Math.abs(Math.hypot(local.x, local.z) - 2_500) < 0.2);
});

test('slippy tile bounds meet exactly at adjacent chunk edges', () => {
  const a = tileBounds(12, 2085, 1940);
  const b = tileBounds(12, 2086, 1940);
  assert.equal(a.east, b.west);
  assert.ok(a.north > a.south);
  assert.ok(b.north > b.south);
  assert.equal(latLonToTile(10.151047, 76.400838, 12).z, 12);
});

test('Terrarium RGB encoding decodes elevations in metres', () => {
  const rgba = new Uint8ClampedArray([128, 0, 0, 255, 128, 128, 0, 255, 127, 255, 0, 255]);
  const raster = decodeTerrariumRGBA(rgba, 3, 1);
  assert.deepEqual([...raster.elevations], [0, 128, -1]);
  assert.throws(() => decodeTerrariumRGBA(new Uint8Array(4), 2, 1), /dimensions/);
});

test('terrain streamer loads nearby chunks, samples elevation, and swaps the active ring', async () => {
  const requests = [];
  const streamer = new ElevationStreamer({
    radius: 1,
    loadTile: async (z, x, y) => {
      requests.push(`${z}/${x}/${y}`);
      return makeTile(z, x, y, y * 10 + x);
    }
  });
  const first = streamer.update(10.151047, 76.400838, 900);
  assert.equal(first.zoom, 14);
  await Promise.all([...streamer.pending.values()]);
  assert.equal(streamer.status().active, 9);
  assert.ok(Number.isFinite(streamer.sample(10.151047, 76.400838)));
  const next = streamer.update(10.151047, 76.6, 900);
  await Promise.all([...streamer.pending.values()]);
  assert.equal(next.zoom, 14);
  assert.equal(streamer.status().active, 9);
  assert.ok(requests.length > 9);
  assert.ok(streamer.status().cached <= 18);
});

test('adjacent streamed terrain tiles share identical boundary elevations', async () => {
  const streamer = new ElevationStreamer({
    radius: 1,
    loadTile: async (z, x, y) => makeTile(z, x, y, y * 100 + x * 10)
  });
  streamer.update(10.151047, 76.400838, 900);
  await Promise.all([...streamer.pending.values()]);
  const tiles = streamer.visibleTiles();
  for (const tile of tiles) {
    const east = streamer.tiles.get(`${tile.z}/${tile.x + 1}/${tile.y}`);
    if (east) {
      for (let row = 0; row < tile.height; row++) {
        assert.equal(tile.elevations[row * tile.width + tile.width - 1], east.elevations[row * east.width]);
      }
    }
    const south = streamer.tiles.get(`${tile.z}/${tile.x}/${tile.y + 1}`);
    if (south) {
      for (let column = 0; column < tile.width; column++) {
        assert.equal(tile.elevations[(tile.height - 1) * tile.width + column], south.elevations[column]);
      }
    }
  }
});

test('terrain LOD becomes coarser with aircraft altitude', () => {
  assert.equal(terrainZoomForAltitude(500), 14);
  assert.equal(terrainZoomForAltitude(5_000), 12);
  assert.equal(terrainZoomForAltitude(15_000), 10);
  assert.equal(terrainZoomForAltitude(40_000), 8);
});

test('terrain activation never retains tiles outside the new desired ring', async () => {
  const streamer = new ElevationStreamer({
    radius: 0,
    loadTile: async (z, x, y) => makeTile(z, x, y, z)
  });
  streamer.update(10, 76, 500);
  await Promise.all([...streamer.pending.values()]);
  const oldKey = streamer.status().center && `${streamer.status().zoom}/${streamer.status().center.x}/${streamer.status().center.y}`;
  assert.ok(oldKey);
  streamer.update(35, 139, 500);
  await Promise.all([...streamer.pending.values()]);
  const status = streamer.status();
  assert.equal(status.desired, 1);
  assert.equal(status.active, 1);
  assert.equal([...streamer.activeKeys][0], `${status.zoom}/${status.center.x}/${status.center.y}`);
  assert.ok(!streamer.activeKeys.has(oldKey));
});

test('airport runway meshes use real endpoints and runway-aligned headings', () => {
  const voci = airport('VOCI');
  const runway = voci.runways[0];
  const footprint = runwayFootprint(voci, runway);
  const selected = chooseDepartureRunway(voci, 300);
  assert.ok(Math.abs(footprint.lengthM - runway.lengthFt * 0.3048) < 5);
  assert.ok(Math.abs(footprint.widthM - runway.widthFt * 0.3048) < 0.1);
  assert.equal(selected.runway.ident, '09');
  assert.equal(selected.heading, (runway.headingTrue + 180) % 360);
  const start = runwayThreshold(selected);
  const aligned = runwayAlignment(start, voci, runway, selected.heading);
  assert.ok(aligned.onRunway);
  assert.ok(aligned.headingErrorDeg < 0.01);
});

test('priority airports have genuine endpoint and dimension records', () => {
  for (const code of ['VOCI', 'OMDB', 'WSSS', 'EGLL', 'KJFK', 'KLAX', 'RJTT', 'YSSY', 'EDDF', 'VABB']) {
    const item = airport(code);
    assert.ok(item, `missing ${code}`);
    assert.ok(item.runways.length > 0, `${code} has no runway records`);
    for (const runway of item.runways) {
      assert.ok(runway.lengthFt > 0 && runway.widthFt > 0, `${code} has invalid runway dimensions`);
      for (const endpoint of [runway.le, runway.he]) {
        assert.ok(endpoint[0] >= -90 && endpoint[0] <= 90);
        assert.ok(endpoint[1] >= -180 && endpoint[1] <= 180);
      }
    }
  }
});

test('OpenStreetMap airport footprints retain real geometry and typed infrastructure', () => {
  const parsed = parseAirportFeatures({
    elements: [
      { type: 'way', id: 1, tags: { aeroway: 'apron' }, geometry: [
        { lat: 10, lon: 76 }, { lat: 10, lon: 76.001 }, { lat: 10.001, lon: 76.001 }, { lat: 10, lon: 76 }
      ] },
      { type: 'way', id: 2, tags: { building: 'terminal', 'building:levels': '4' }, geometry: [
        { lat: 10, lon: 76 }, { lat: 10, lon: 76.001 }, { lat: 10.001, lon: 76.001 }, { lat: 10, lon: 76 }
      ] },
      { type: 'node', id: 3, tags: { aeroway: 'tower' }, geometry: [] }
    ]
  });
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].kind, 'apron');
  assert.equal(parsed[1].heightM, 12.8);
  assert.equal(parsed[1].points[0].lat, parsed[1].points.at(-1).lat);
  assert.throws(() => parseAirportFeatures({ elements: null }), /elements array/);
});
