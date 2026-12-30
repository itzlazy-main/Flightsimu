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
  createTerrariumTileLoader,
  ElevationStreamer,
  terrainRadiusForZoom,
  terrainZoomForAltitude
} from '../src/world/terrain-stream.mjs';
import { terrainVertexColor, terrainVertexOcclusion } from '../src/world/global-world.mjs';
import { loadAirportFeatures, openStreetMapStats, parseAirportFeatures } from '../src/world/osm-airport.mjs';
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
  assert.equal(streamer.status().active, 25);
  assert.ok(Number.isFinite(streamer.sample(10.151047, 76.400838)));
  const next = streamer.update(10.151047, 76.6, 900);
  await Promise.all([...streamer.pending.values()]);
  assert.equal(next.zoom, 14);
  assert.equal(streamer.status().active, 25);
  assert.ok(requests.length > 25);
  assert.ok(streamer.status().cached <= 48);
});

test('terrain streaming limits concurrent downloads while resolving the complete desired ring', async () => {
  let active = 0, maximumActive = 0;
  const streamer = new ElevationStreamer({
    radius: 1,
    maxConcurrentLoads: 2,
    loadTile: async (z, x, y) => {
      active++;
      maximumActive = Math.max(maximumActive, active);
      await new Promise(resolve => setTimeout(resolve, 1));
      active--;
      return makeTile(z, x, y);
    }
  });
  streamer.update(10.151047, 76.400838, 900);
  await Promise.all([...streamer.pending.values()]);
  assert.equal(maximumActive, 2);
  assert.equal(streamer.status().active, 25);
});

test('Terrarium loader retries transient HTTP failures and reports decoded live-data metrics', async () => {
  let calls = 0;
  const pixels = new Uint8ClampedArray(256 * 256 * 4);
  pixels.fill(255);
  const loader = createTerrariumTileLoader({
    fetchImpl: async () => {
      calls++;
      if (calls === 1) return new Response('temporary provider failure', { status: 503 });
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    },
    cacheStorage: null,
    createImageBitmapImpl: async () => ({ close() {} }),
    canvasFactory: () => ({
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: pixels, width: 256, height: 256 })
      })
    }),
    retryDelaysMs: [0]
  });
  const tile = await loader(10, 512, 400);
  assert.equal(tile.elevations.length, 256 * 256);
  assert.equal(calls, 2);
  assert.deepEqual(
    (({ networkRequests, retries, httpErrors, downloadedTiles, decodedTiles, decodedSamples, lastHttpStatus }) =>
      ({ networkRequests, retries, httpErrors, downloadedTiles, decodedTiles, decodedSamples, lastHttpStatus }))(loader.stats()),
    { networkRequests: 2, retries: 1, httpErrors: 1, downloadedTiles: 1, decodedTiles: 1, decodedSamples: 65_536, lastHttpStatus: 200 }
  );
});

test('Terrarium loader reuses cached PNG responses and reports cache hits', async () => {
  const entries = new Map();
  const cache = {
    match: async key => entries.get(key)?.clone() || null,
    put: async (key, response) => entries.set(key, response),
    keys: async () => [...entries.keys()],
    delete: async key => entries.delete(key)
  };
  const pixels = new Uint8ClampedArray(256 * 256 * 4);
  let requests = 0;
  const loader = createTerrariumTileLoader({
    fetchImpl: async () => {
      requests++;
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
    },
    cacheStorage: { open: async () => cache },
    createImageBitmapImpl: async () => ({ close() {} }),
    canvasFactory: () => ({
      getContext: () => ({
        drawImage() {},
        getImageData: () => ({ data: pixels, width: 256, height: 256 })
      })
    })
  });
  await loader(10, 512, 400);
  await loader(10, 512, 400);
  assert.equal(requests, 1);
  assert.equal(loader.stats().cacheMisses, 1);
  assert.equal(loader.stats().cacheHits, 1);
  assert.equal(loader.stats().decodedTiles, 2);
});

test('Terrarium loader retries a timed-out request only within the configured retry bound', async () => {
  let requests = 0;
  const loader = createTerrariumTileLoader({
    fetchImpl: async (_url, { signal }) => {
      requests++;
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    },
    cacheStorage: null,
    requestTimeoutMs: 5,
    retryDelaysMs: [0]
  });
  await assert.rejects(loader(10, 512, 400), /timed out/);
  assert.equal(requests, 2);
  assert.equal(loader.stats().failedTiles, 1);
  assert.equal(loader.stats().lastFailureKind, 'timeout');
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
  assert.equal(terrainRadiusForZoom(14), 2);
  assert.equal(terrainRadiusForZoom(12), 2);
  assert.equal(terrainRadiusForZoom(10), 1);
  assert.equal(terrainRadiusForZoom(8), 1);
  assert.equal(terrainRadiusForZoom(14, 0), 0);
});

test('terrain LOD hysteresis avoids zoom thrashing near altitude bands', () => {
  const streamer = new ElevationStreamer({
    radius: 0,
    loadTile: async (z, x, y) => makeTile(z, x, y)
  });
  assert.equal(streamer.update(10, 76, 500).zoom, 14);
  assert.equal(streamer.update(10, 76, 1_250).zoom, 14);
  assert.equal(streamer.update(10, 76, 1_390).zoom, 14);
  assert.equal(streamer.update(10, 76, 1_400).zoom, 12);
  assert.equal(streamer.update(10, 76, 1_100).zoom, 12);
  assert.equal(streamer.update(10, 76, 999).zoom, 14);
  assert.equal(streamer.update(10, 76, 8_100).zoom, 12);
  assert.equal(streamer.update(10, 76, 8_200).zoom, 10);
  assert.equal(streamer.update(10, 76, 24_000).zoom, 10);
  assert.equal(streamer.update(10, 76, 27_000).zoom, 8);
  assert.equal(streamer.update(10, 76, 23_000).zoom, 8);
  assert.equal(streamer.update(10, 76, 22_999).zoom, 10);
});

test('real DEM elevation and gradients produce shaded terrain colors', () => {
  const valley = terrainVertexColor(250, 0, 0);
  const highland = terrainVertexColor(2_500, 0, 0);
  const shadedSlope = terrainVertexColor(250, 0.9, 0);
  assert.ok(valley.every(Number.isFinite));
  assert.ok(highland.every(Number.isFinite));
  assert.notDeepEqual(valley, highland);
  assert.notDeepEqual(shadedSlope, valley);
  assert.deepEqual(terrainVertexColor(-80), [0.12, 0.22, 0.27]);
});

test('DEM cavity shading darkens a basin without darkening a ridge', () => {
  const basin = new Float32Array(25).fill(0);
  const ridge = new Float32Array(25).fill(0);
  basin[12] = -100;
  ridge[12] = 100;
  assert.ok(terrainVertexOcclusion(basin, 5, 5, 2, 2, 1) > 0.5);
  assert.equal(terrainVertexOcclusion(ridge, 5, 5, 2, 2, 1), 0);
  assert.equal(terrainVertexOcclusion(new Float32Array(25).fill(0), 5, 5, 2, 2, 1), 0);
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

test('terrain activation drops stale chunks while a new center tile is unavailable', async () => {
  const nextCenter = latLonToTile(35, 139, 14);
  const streamer = new ElevationStreamer({
    radius: 1,
    loadTile: async (z, x, y) => makeTile(z, x, y, z)
  });
  streamer.update(10, 76, 500);
  await Promise.all([...streamer.pending.values()]);
  const oldKeys = new Set(streamer.activeKeys);
  streamer.loadTile = async (z, x, y) => {
    if (x === nextCenter.x && y === nextCenter.y) throw new Error('test center tile unavailable');
    return makeTile(z, x, y, z);
  };
  streamer.update(35, 139, 500);
  assert.equal(streamer.status().active, 0);
  await Promise.all([...streamer.pending.values()]);
  const desired = streamer.desiredKeys;
  assert.equal(streamer.activeKeys.size, 24);
  assert.ok([...streamer.activeKeys].every(key => desired.has(key)));
  assert.ok([...streamer.activeKeys].every(key => !oldKeys.has(key)));
});

test('terrain chunks follow long-distance movement across global regions', async () => {
  const streamer = new ElevationStreamer({
    radius: 1,
    maxMemoryTiles: 36,
    loadTile: async (z, x, y) => makeTile(z, x, y, z + x / 100_000)
  });
  const route = [
    { lat: 10.151047, lon: 76.400838 },
    { lat: 25.24979, lon: 55.370992 },
    { lat: 51.47, lon: -0.4543 },
    { lat: 40.6413, lon: -73.7781 },
    { lat: -23.4356, lon: -46.4731 },
    { lat: -33.8688, lon: 151.2093 },
    { lat: -77, lon: 166 }
  ];
  for (const [index, position] of route.entries()) {
    streamer.update(position.lat, position.lon, index % 2 ? 9_000 : 500);
    await Promise.all([...streamer.pending.values()]);
    const status = streamer.status();
    assert.equal(status.active, status.desired);
    assert.ok(Number.isFinite(streamer.sample(position.lat, position.lon)));
    assert.ok([...streamer.activeKeys].every(key => streamer.desiredKeys.has(key)));
    assert.ok(status.cached <= 36);
  }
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

test('OpenStreetMap airport features retain terminals, roads and surrounding land cover', () => {
  const parsed = parseAirportFeatures({
    elements: [
      { type: 'way', id: 1, tags: { aeroway: 'apron' }, geometry: [
        { lat: 10, lon: 76 }, { lat: 10, lon: 76.001 }, { lat: 10.001, lon: 76.001 }, { lat: 10, lon: 76 }
      ] },
      { type: 'way', id: 2, tags: { aeroway: 'terminal', building: 'terminal', 'building:levels': '4' }, geometry: [
        { lat: 10, lon: 76 }, { lat: 10, lon: 76.001 }, { lat: 10.001, lon: 76.001 }, { lat: 10, lon: 76 }
      ] },
      { type: 'way', id: 3, tags: { highway: 'primary', width: '12' }, geometry: [
        { lat: 10, lon: 76 }, { lat: 10.001, lon: 76.001 }
      ] },
      { type: 'way', id: 4, tags: { natural: 'wood' }, geometry: [
        { lat: 10, lon: 76 }, { lat: 10, lon: 76.001 }, { lat: 10.001, lon: 76.001 }, { lat: 10, lon: 76 }
      ] },
      { type: 'node', id: 5, tags: { aeroway: 'tower' }, geometry: [] }
    ]
  });
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].kind, 'apron');
  assert.equal(parsed[1].kind, 'terminal');
  assert.equal(parsed[1].heightM, 12.8);
  assert.equal(parsed[1].points.length, 3);
  assert.equal(parsed[2].kind, 'road');
  assert.equal(parsed[2].closed, false);
  assert.equal(parsed[2].widthM, 12);
  assert.equal(parsed[3].kind, 'vegetation');
  assert.throws(() => parseAirportFeatures({ elements: null }), /elements array/);
});

test('airport scenery requests use the airport coordinates and mapped feature classes', async () => {
  let requestUrl = '';
  const features = await loadAirportFeatures(
    { icao: 'VOCI', lat: 10.151047, lon: 76.400838 },
    {
      endpoint: 'https://overpass.test/api',
      cacheStorage: null,
      fetchImpl: async url => {
        requestUrl = url;
        return new Response(JSON.stringify({ elements: [] }), { status: 200 });
      }
    }
  );
  const query = new URL(requestUrl).searchParams.get('data');
  assert.deepEqual(features, []);
  assert.ok(query.includes('10.151047,76.400838'));
  assert.ok(query.includes('["highway"'));
  assert.ok(query.includes('["waterway"'));
  assert.ok(query.includes('["building"]'));
});

test('Overpass retries transient provider failures and reports mapped-feature diagnostics', async () => {
  let calls = 0;
  const before = openStreetMapStats();
  const features = await loadAirportFeatures(
    { icao: 'OMDB', lat: 25.24979, lon: 55.370992 },
    {
      endpoint: 'https://overpass.test/api',
      cacheStorage: null,
      retryDelaysMs: [0],
      fetchImpl: async () => {
        calls++;
        if (calls === 1) return new Response('rate limited', { status: 429 });
        return new Response(JSON.stringify({ elements: [
          { type: 'way', id: 8, tags: { aeroway: 'terminal' }, geometry: [
            { lat: 25.24, lon: 55.37 }, { lat: 25.241, lon: 55.37 },
            { lat: 25.241, lon: 55.371 }, { lat: 25.24, lon: 55.37 }
          ] }
        ] }), { status: 200 });
      }
    }
  );
  const after = openStreetMapStats();
  assert.equal(calls, 2);
  assert.equal(features.length, 1);
  assert.equal(after.networkRequests - before.networkRequests, 2);
  assert.equal(after.retries - before.retries, 1);
  assert.equal(after.httpErrors - before.httpErrors, 1);
  assert.equal(after.downloadedResponses - before.downloadedResponses, 1);
  assert.equal(after.receivedFeatures - before.receivedFeatures, 1);
  assert.equal(after.lastHttpStatus, 200);
});
