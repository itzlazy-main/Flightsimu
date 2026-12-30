import { EARTH_RADIUS_M, localCoordinates } from './geodesy.mjs';
import { runwayAlignment, runwayFootprint } from './airport-world.mjs';
import { createTerrariumTileLoader, ElevationStreamer, terrainTileCenter } from './terrain-stream.mjs';
import { loadAirportFeatures } from './osm-airport.mjs';

const TILE_SEGMENTS = 48;
const FT_TO_M = 0.3048;

const TERRAIN_PALETTE = [
  [0, [0.34, 0.41, 0.29]],
  [120, [0.34, 0.43, 0.30]],
  [650, [0.36, 0.42, 0.30]],
  [1_600, [0.42, 0.42, 0.36]],
  [3_000, [0.53, 0.51, 0.44]],
  [4_500, [0.68, 0.66, 0.60]],
  [6_000, [0.86, 0.87, 0.84]]
];
const ROCK_COLOR = [0.52, 0.50, 0.46];
const RELIEF_LIGHT = [0.38, 0.84, 0.39];
const terrainShaderDetail = { value: 1 };

export function setTerrainShaderDetail(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError('Terrain shader detail must be between zero and one');
  }
  terrainShaderDetail.value = value;
}

export function terrainVertexOcclusion(elevations, width, height, x, y, radius = 5) {
  if (!(elevations instanceof Float32Array) || !Number.isInteger(width) || !Number.isInteger(height) ||
      width < 3 || height < 3 || elevations.length !== width * height ||
      !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x >= width || y < 0 || y >= height ||
      !Number.isInteger(radius) || radius < 1) {
    throw new RangeError('Terrain occlusion requires a valid elevation grid and sample position');
  }
  const center = elevations[y * width + x];
  if (!Number.isFinite(center)) return 0;
  const offsets = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
  let surrounding = 0, samples = 0;
  for (const [dx, dy] of offsets) {
    const sampleX = Math.max(0, Math.min(width - 1, x + dx * radius));
    const sampleY = Math.max(0, Math.min(height - 1, y + dy * radius));
    const elevation = elevations[sampleY * width + sampleX];
    if (!Number.isFinite(elevation)) continue;
    surrounding += elevation;
    samples++;
  }
  return samples ? Math.max(0, Math.min(1, (surrounding / samples - center) / 180)) : 0;
}

export function terrainVertexColor(height, gradientX = 0, gradientZ = 0) {
  if (height < 0) return [0.12, 0.22, 0.27];
  const elevation = Math.max(0, height);
  let lower = TERRAIN_PALETTE[0], upper = TERRAIN_PALETTE.at(-1);
  for (let index = 1; index < TERRAIN_PALETTE.length; index++) {
    if (elevation <= TERRAIN_PALETTE[index][0]) {
      lower = TERRAIN_PALETTE[index - 1];
      upper = TERRAIN_PALETTE[index];
      break;
    }
  }
  const amount = Math.max(0, Math.min(1, (elevation - lower[0]) / (upper[0] - lower[0])));
  const base = lower[1].map((component, index) => component + (upper[1][index] - component) * amount);
  const slope = Math.atan(Math.hypot(gradientX, gradientZ));
  const rock = Math.max(0, Math.min(1, (slope - 0.35) / 0.65));
  const normalLength = Math.hypot(gradientX, gradientZ, 1);
  const illumination = Math.max(0, (-gradientX * RELIEF_LIGHT[0] + RELIEF_LIGHT[1] - gradientZ * RELIEF_LIGHT[2]) / normalLength);
  const shade = 0.68 + illumination * 0.43;
  return base.map((component, index) => (component * (1 - rock) + ROCK_COLOR[index] * rock) * shade);
}

function lineGeometry(THREE, points) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

function buildAirportGroup(THREE, airport) {
  const group = new THREE.Group();
  group.name = `Airport ${airport.icao} · OurAirports runway data`;
  const runwayMaterial = new THREE.MeshStandardMaterial({
    color: 0x343b40, roughness: 0.94, metalness: 0, side: THREE.DoubleSide
  });
  const markings = new THREE.LineBasicMaterial({ color: 0xf2eee0 });
  const lights = new THREE.PointsMaterial({ color: 0xffe6a1, size: 2.2, sizeAttenuation: false });

  for (const runway of airport.runways || []) {
    let footprint;
    try {
      footprint = runwayFootprint(airport, runway);
    } catch (error) {
      console.warn(`SKYBOUND skipped invalid runway at ${airport.icao}`, error);
      continue;
    }
    const surface = new THREE.BufferGeometry();
    const corners = footprint.corners.flatMap(point => [point.x, 0, point.z]);
    surface.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    surface.setIndex([0, 1, 2, 0, 2, 3]);
    surface.computeVertexNormals();
    const slab = new THREE.Mesh(surface, runwayMaterial);
    slab.name = `${airport.icao} runway ${runway.ident}`;
    slab.receiveShadow = true;
    group.add(slab);

    const dx = footprint.end.x - footprint.start.x;
    const dz = footprint.end.z - footprint.start.z;
    const nx = -dz / footprint.lengthM, nz = dx / footprint.lengthM;
    const halfWidth = footprint.widthM / 2;
    const stripePoints = [];
    for (let distance = 90; distance < footprint.lengthM - 90; distance += 105) {
      const start = 10 + distance, end = Math.min(start + 27, footprint.lengthM - 10);
      stripePoints.push(
        footprint.start.x + dx * start / footprint.lengthM, 0.13, footprint.start.z + dz * start / footprint.lengthM,
        footprint.start.x + dx * end / footprint.lengthM, 0.13, footprint.start.z + dz * end / footprint.lengthM
      );
    }
    for (const endpoint of [footprint.start, footprint.end]) {
      for (let stripe = -4; stripe <= 4; stripe++) {
        const offset = stripe * halfWidth * 0.18;
        const along = 55;
        stripePoints.push(
          endpoint.x + nx * offset, 0.14, endpoint.z + nz * offset,
          endpoint.x + nx * offset + dx / footprint.lengthM * along, 0.14,
          endpoint.z + nz * offset + dz / footprint.lengthM * along
        );
      }
    }
    const stripeMesh = new THREE.LineSegments(lineGeometry(THREE, stripePoints), markings);
    stripeMesh.name = `${airport.icao} runway ${runway.ident} markings`;
    group.add(stripeMesh);

    if (runway.lighted) {
      const positions = [];
      const count = Math.min(140, Math.floor(footprint.lengthM / 35));
      for (let i = 0; i <= count; i++) {
        const f = i / count;
        const centerX = footprint.start.x + dx * f;
        const centerZ = footprint.start.z + dz * f;
        for (const side of [-1, 1]) {
          positions.push(centerX + nx * halfWidth * 0.91, 0.35, centerZ + nz * halfWidth * 0.91);
        }
      }
      const lightGeometry = new THREE.BufferGeometry();
      lightGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      const runwayLights = new THREE.Points(lightGeometry, lights);
      runwayLights.name = `${airport.icao} runway ${runway.ident} edge lights`;
      group.add(runwayLights);
    }
  }
  group.userData.airport = airport;
  return group;
}

function buildTerrainMesh(THREE, tile) {
  const center = terrainTileCenter(tile);
  const positions = [], colors = [], geographic = [], factors = [], indices = [];
  const latitude = center.lat * Math.PI / 180;
  const pixelWidthM = Math.max(0.01, EARTH_RADIUS_M * Math.cos(latitude) *
    (tile.bounds.east - tile.bounds.west) * Math.PI / 180 / (tile.width - 1));
  const pixelHeightM = Math.max(0.01, EARTH_RADIUS_M *
    (tile.bounds.north - tile.bounds.south) * Math.PI / 180 / (tile.height - 1));
  for (let row = 0; row <= TILE_SEGMENTS; row++) {
    const v = row / TILE_SEGMENTS;
    const y = Math.round(v * (tile.height - 1));
    const lat = tile.bounds.north + (tile.bounds.south - tile.bounds.north) * v;
    for (let column = 0; column <= TILE_SEGMENTS; column++) {
      const u = column / TILE_SEGMENTS;
      const x = Math.round(u * (tile.width - 1));
      const lon = tile.bounds.west + (tile.bounds.east - tile.bounds.west) * u;
      const h = tile.elevations[y * tile.width + x];
      const local = localCoordinates(center, { lat, lon });
      const west = tile.elevations[y * tile.width + Math.max(0, x - 1)];
      const east = tile.elevations[y * tile.width + Math.min(tile.width - 1, x + 1)];
      const north = tile.elevations[Math.max(0, y - 1) * tile.width + x];
      const south = tile.elevations[Math.min(tile.height - 1, y + 1) * tile.width + x];
      const dx = (east - west) / (Math.max(1, Math.min(tile.width - 1, x + 1) - Math.max(0, x - 1)) * pixelWidthM);
      const dz = (north - south) / (Math.max(1, Math.min(tile.height - 1, y + 1) - Math.max(0, y - 1)) * pixelHeightM);
      positions.push(local.x, h, local.z);
      colors.push(...terrainVertexColor(h, dx, dz));
      geographic.push(lat, lon);
      factors.push(Math.atan(Math.hypot(dx, dz)), terrainVertexOcclusion(tile.elevations, tile.width, tile.height, x, y));
    }
  }
  for (let row = 0; row < TILE_SEGMENTS; row++) {
    for (let column = 0; column < TILE_SEGMENTS; column++) {
      const a = row * (TILE_SEGMENTS + 1) + column;
      const b = a + 1, c = a + TILE_SEGMENTS + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('terrainGeo', new THREE.Float32BufferAttribute(geographic, 2));
  geometry.setAttribute('terrainFactors', new THREE.Float32BufferAttribute(factors, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.97, metalness: 0, side: THREE.DoubleSide
  });
  material.onBeforeCompile = shader => {
    shader.uniforms.terrainDetail = terrainShaderDetail;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute vec2 terrainGeo;\nattribute vec2 terrainFactors;\nvarying vec2 vTerrainGeo;\nvarying vec2 vTerrainFactors;\nvarying float vTerrainElevation;\nvarying float vTerrainViewDistance;'
    ).replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvTerrainGeo = terrainGeo;\nvTerrainFactors = terrainFactors;\nvTerrainElevation = position.y;\nvTerrainViewDistance = length((modelViewMatrix * vec4(position,1.0)).xyz);'
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nuniform float terrainDetail;\nvarying vec2 vTerrainGeo;\nvarying vec2 vTerrainFactors;\nvarying float vTerrainElevation;\nvarying float vTerrainViewDistance;\nfloat terrainHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}\nfloat terrainNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(terrainHash(i),terrainHash(i+vec2(1.0,0.0)),f.x),mix(terrainHash(i+vec2(0.0,1.0)),terrainHash(i+vec2(1.0,1.0)),f.x),f.y);}'
    ).replace(
      '#include <color_fragment>',
      '#include <color_fragment>\nvec2 terrainMeters=vec2(vTerrainGeo.y*111320.0*cos(radians(vTerrainGeo.x)),vTerrainGeo.x*110540.0);\nfloat terrainDetailFade=terrainDetail*(1.0-smoothstep(2500.0,18000.0,vTerrainViewDistance));\nfloat terrainPatch=0.5;\nif(terrainDetailFade>0.001){terrainPatch=terrainNoise(terrainMeters*0.00042);if(terrainDetail>0.75)terrainPatch=terrainPatch*0.52+terrainNoise(terrainMeters*0.0031)*0.32+terrainNoise(terrainMeters*0.013)*0.16;else terrainPatch=terrainPatch*0.68+terrainNoise(terrainMeters*0.0031)*0.32;}\nfloat terrainRock=smoothstep(0.30,0.86,vTerrainFactors.x)*(1.0-smoothstep(4700.0,6200.0,vTerrainElevation));\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.24,0.25,0.23),terrainRock*0.42*terrainDetailFade);\ndiffuseColor.rgb*=1.0+(terrainPatch-0.5)*0.32*terrainDetailFade;\ndiffuseColor.rgb*=1.0-vTerrainFactors.y*0.25*terrainDetailFade;'
    ).replace(
      '#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+((1.0-terrainPatch)*0.09+terrainRock*0.04)*terrainDetailFade,0.68,1.0);'
    );
  };
  material.customProgramCacheKey = () => 'skybound-terrain-pbr-detail-v1';
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `Terrarium DEM ${tile.z}/${tile.x}/${tile.y}`;
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  mesh.userData.tileRevision = tile.revision || 0;
  return mesh;
}

function buildOSMGroup(THREE, airport, features) {
  const group = new THREE.Group();
  group.name = `${airport.icao} · OpenStreetMap airport areas`;
  const materials = {
    apron: new THREE.MeshStandardMaterial({ color: 0x646a6c, roughness: 0.94, side: THREE.DoubleSide }),
    taxiway: new THREE.MeshStandardMaterial({ color: 0x4c5356, roughness: 0.94, side: THREE.DoubleSide }),
    terminal: new THREE.MeshStandardMaterial({ color: 0x939b9e, roughness: 0.72, metalness: 0.08 }),
    hangar: new THREE.MeshStandardMaterial({ color: 0x788184, roughness: 0.82 }),
    tower: new THREE.MeshStandardMaterial({ color: 0xa8afae, roughness: 0.76 }),
    building: new THREE.MeshStandardMaterial({ color: 0x7d8582, roughness: 0.84 }),
    road: new THREE.MeshStandardMaterial({ color: 0x343a3b, roughness: 0.96, side: THREE.DoubleSide }),
    waterway: new THREE.MeshStandardMaterial({ color: 0x426e7e, roughness: 0.38, metalness: 0.08, side: THREE.DoubleSide }),
    water: new THREE.MeshStandardMaterial({ color: 0x4d7b8a, roughness: 0.38, metalness: 0.08, side: THREE.DoubleSide }),
    vegetation: new THREE.MeshStandardMaterial({ color: 0x405e43, roughness: 0.95, side: THREE.DoubleSide }),
    field: new THREE.MeshStandardMaterial({ color: 0x78764c, roughness: 0.95, side: THREE.DoubleSide }),
    residential: new THREE.MeshStandardMaterial({ color: 0x565d53, roughness: 0.96, side: THREE.DoubleSide }),
    industrial: new THREE.MeshStandardMaterial({ color: 0x5c6262, roughness: 0.96, side: THREE.DoubleSide }),
    commercial: new THREE.MeshStandardMaterial({ color: 0x666a63, roughness: 0.96, side: THREE.DoubleSide })
  };
  const buckets = new Map();
  const roadWidths = { motorway: 19, trunk: 16, primary: 12, secondary: 9, tertiary: 7, residential: 5.5, service: 4 };

  function append(kind, geometry) {
    const position = geometry.getAttribute('position');
    if (!position) {
      geometry.dispose();
      return;
    }
    let bucket = buckets.get(kind);
    if (!bucket) {
      bucket = { positions: [], indices: [], features: 0 };
      buckets.set(kind, bucket);
    }
    const base = bucket.positions.length / 3;
    for (const component of position.array) bucket.positions.push(component);
    if (geometry.index) {
      for (const index of geometry.index.array) bucket.indices.push(base + index);
    } else {
      for (let index = 0; index < position.count; index++) bucket.indices.push(base + index);
    }
    bucket.features++;
    geometry.dispose();
  }

  function roadGeometry(points, width, bridge) {
    const positions = [], indices = [];
    for (let index = 0; index < points.length - 1; index++) {
      const start = points[index], end = points[index + 1];
      const dx = end.x - start.x, dz = end.z - start.z;
      const length = Math.hypot(dx, dz);
      if (length < 1) continue;
      const nx = -dz / length * width / 2, nz = dx / length * width / 2;
      const base = positions.length / 3;
      const y = bridge ? 1.3 : 0.12;
      positions.push(
        start.x + nx, y, start.z + nz,
        start.x - nx, y, start.z - nz,
        end.x + nx, y, end.z + nz,
        end.x - nx, y, end.z - nz
      );
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    if (!indices.length) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  for (const feature of features) {
    const ring = feature.points.map(point => localCoordinates(airport, point));
    if (feature.closed && (feature.kind === 'road' || feature.kind === 'waterway')) ring.push(ring[0]);
    if (ring.length < (feature.kind === 'road' || feature.kind === 'waterway' ? 2 : 3)) continue;
    if (ring.some(point => Math.abs(point.x) > 10_000 || Math.abs(point.z) > 10_000)) continue;
    if (feature.kind === 'road' || feature.kind === 'waterway') {
      const roadWidth = feature.kind === 'waterway' ? 12 : feature.widthM || roadWidths[feature.roadClass] || 4;
      const geometry = roadGeometry(ring, roadWidth, feature.bridge);
      if (geometry) append(feature.kind, geometry);
      continue;
    }
    const shape = new THREE.Shape();
    shape.moveTo(ring[0].x, -ring[0].z);
    for (const point of ring.slice(1)) shape.lineTo(point.x, -point.z);
    shape.closePath();
    const building = ['building', 'terminal', 'hangar', 'tower'].includes(feature.kind);
    const geometry = building
      ? new THREE.ExtrudeGeometry(shape, { depth: Math.max(4, feature.heightM), bevelEnabled: false, steps: 1 })
      : new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    append(materials[feature.kind] ? feature.kind : 'building', geometry);
  }
  for (const [kind, bucket] of buckets) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(bucket.positions, 3));
    geometry.setIndex(bucket.indices);
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, materials[kind] || materials.building);
    mesh.name = `OpenStreetMap ${kind} · ${bucket.features} mapped features`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  for (const [kind, material] of Object.entries(materials)) {
    if (!buckets.has(kind)) material.dispose();
  }
  group.userData.featureCount = [...buckets.values()].reduce((count, bucket) => count + bucket.features, 0);
  return group;
}

export class GlobalWorld {
  constructor(THREE, scene, airports, { loadTile, loadAirport = loadAirportFeatures, onTileError = () => {}, onAirportError = () => {} } = {}) {
    this.THREE = THREE;
    this.airports = airports;
    this.onTileError = onTileError;
    this.onAirportError = onAirportError;
    this.loadAirportFeatures = loadAirport;
    this.group = new THREE.Group();
    this.group.name = 'SKYBOUND streamed global world';
    scene.add(this.group);
    this.terrainGroup = new THREE.Group();
    this.airportGroup = new THREE.Group();
    this.group.add(this.terrainGroup, this.airportGroup);
    this.terrainMeshes = new Map();
    this.airportMeshes = new Map();
    this.airportFeatureErrors = new Map();
    this.airportFeatureRequests = new Set();
    this.airportFeatureLoading = new Set();
    this.airportFeatureQueue = [];
    this.airportScanPosition = null;
    this.visibleKeys = new Set();
    this.lastDatum = 0;
    this.lastPosition = null;
    this.tileError = null;
    const source = loadTile || createTerrariumTileLoader();
    this.tileLoader = source;
    this.fixtureMode = false;
    this.streamer = new ElevationStreamer({
      loadTile: source,
      radius: 1,
      maxMemoryTiles: 48,
      onError: (error, key) => {
        this.tileError = `${key}: ${error.message}`;
        this.onTileError(error, key);
      },
      onChange: () => this.#syncTerrain()
    });
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(240_000, 240_000),
      new THREE.MeshStandardMaterial({
        color: 0x234d5a, roughness: 0.34, metalness: 0.08,
        side: THREE.DoubleSide
      })
    );
    water.name = 'Global sea-level reference';
    water.rotation.x = -Math.PI / 2;
    water.position.y = -10;
    this.group.add(water);
    this.water = water;
  }

  setAirports(...airports) {
    this.seedAirports = airports.filter(Boolean);
    this.airportScanPosition = null;
    this.lastPosition = null;
    this.#clearAirports();
  }

  #clearAirportGroup(icao, group) {
    this.airportGroup.remove(group);
    group.traverse(object => {
      object.geometry?.dispose?.();
      if (object.material && !Array.isArray(object.material)) object.material.dispose?.();
    });
    this.airportMeshes.delete(icao);
    this.airportFeatureErrors.delete(icao);
    this.airportFeatureRequests.delete(icao);
    this.airportFeatureQueue = this.airportFeatureQueue.filter(item => item.airport.icao !== icao);
  }

  #clearAirports() {
    for (const [icao, group] of this.airportMeshes) this.#clearAirportGroup(icao, group);
  }

  #syncNearbyAirports(position) {
    if (this.airportScanPosition &&
        Math.hypot(...Object.values(localCoordinates(this.airportScanPosition, position))) < 30_000) return;
    this.airportScanPosition = { ...position };
    const candidates = this.airports.map(airport => ({
      airport,
      offset: localCoordinates(position, airport)
    })).map(item => ({ ...item, distance: Math.hypot(item.offset.x, item.offset.z) }))
      .filter(item => item.distance <= 150_000)
      .sort((a, b) => a.distance - b.distance)
    const byCode = new Map(candidates.map(item => [item.airport.icao, item]));
    const nearby = [];
    for (const airport of this.seedAirports || []) {
      if (nearby.length >= 6) break;
      if (byCode.has(airport.icao)) {
        nearby.push(byCode.get(airport.icao));
        continue;
      }
      const offset = localCoordinates(position, airport);
      const distance = Math.hypot(offset.x, offset.z);
      if (distance <= 150_000) nearby.push({ airport, offset, distance });
    }
    for (const item of candidates) {
      if (nearby.length >= 6) break;
      if (!nearby.some(current => current.airport.icao === item.airport.icao)) nearby.push(item);
    }
    const desired = new Set(nearby.map(item => item.airport.icao));
    for (const [icao, group] of this.airportMeshes) {
      if (!desired.has(icao)) this.#clearAirportGroup(icao, group);
    }
    for (const { airport } of nearby) {
      if (this.airportMeshes.has(airport.icao)) continue;
      const group = buildAirportGroup(this.THREE, airport);
      this.airportGroup.add(group);
      this.airportMeshes.set(airport.icao, group);
    }
    for (const { airport, distance } of nearby) {
      if (distance > 40_000 || this.airportFeatureRequests.has(airport.icao)) continue;
      const group = this.airportMeshes.get(airport.icao);
      if (!group) continue;
      this.airportFeatureRequests.add(airport.icao);
      this.airportFeatureQueue.push({ airport, group });
    }
    this.#pumpAirportFeatures();
  }

  #pumpAirportFeatures() {
    while (this.airportFeatureLoading.size < 2 && this.airportFeatureQueue.length) {
      const index = this.airportFeatureQueue.findIndex(({ airport, group }) =>
        !this.airportFeatureLoading.has(airport.icao) &&
        this.airportMeshes.get(airport.icao) === group &&
        this.airportFeatureRequests.has(airport.icao));
      if (index < 0) return;
      const { airport, group } = this.airportFeatureQueue.splice(index, 1)[0];
      this.airportFeatureLoading.add(airport.icao);
      Promise.resolve().then(() => this.loadAirportFeatures(airport)).then(features => {
        if (this.airportMeshes.get(airport.icao) !== group) return;
        const scenery = buildOSMGroup(this.THREE, airport, features);
        group.add(scenery);
        if (this.lastPosition) this.#positionAirports(this.lastPosition, this.lastDatum);
      }).catch(error => {
        this.airportFeatureErrors.set(airport.icao, error.message);
        this.onAirportError(error, airport);
      }).finally(() => {
        this.airportFeatureLoading.delete(airport.icao);
        this.#pumpAirportFeatures();
      });
    }
  }

  update(position, altitudeM, terrainDatumM) {
    this.lastPosition = position;
    this.lastDatum = terrainDatumM;
    const status = this.streamer.update(position.lat, position.lon, altitudeM);
    this.#syncNearbyAirports(position);
    this.#positionAirports(position, terrainDatumM);
    this.water.position.y = -terrainDatumM - 0.7;
    this.#syncTerrain();
    return status;
  }

  #positionAirports(position, terrainDatumM) {
    for (const [icao, group] of this.airportMeshes) {
      const airport = group.userData.airport;
      const offset = localCoordinates(position, airport);
      const distance = Math.hypot(offset.x, offset.z);
      group.position.set(offset.x, (Number(airport.elevationFt) || 0) * FT_TO_M - terrainDatumM, offset.z);
      group.visible = distance < 150_000;
    }
  }

  #syncTerrain() {
    const tiles = this.streamer.visibleTiles();
    const active = new Set();
    for (const tile of tiles) {
      const key = `${tile.z}/${tile.x}/${tile.y}`;
      active.add(key);
      let mesh = this.terrainMeshes.get(key);
      if (!mesh) {
        mesh = buildTerrainMesh(this.THREE, tile);
        this.terrainMeshes.set(key, mesh);
        this.terrainGroup.add(mesh);
      } else if (mesh.userData.tileRevision !== (tile.revision || 0)) {
        const replacement = buildTerrainMesh(this.THREE, tile);
        mesh.geometry.dispose();
        mesh.geometry = replacement.geometry;
        replacement.material.dispose();
        mesh.userData.tileRevision = tile.revision || 0;
      }
      const center = terrainTileCenter(tile);
      const offset = this.lastPosition ? localCoordinates(this.lastPosition, center) : { x: 0, z: 0 };
      mesh.position.set(offset.x, -this.lastDatum, offset.z);
      mesh.visible = true;
    }
    for (const [key, mesh] of this.terrainMeshes) {
      if (active.has(key)) continue;
      mesh.visible = false;
      if (!this.streamer.tiles.has(key)) {
        this.terrainGroup.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        this.terrainMeshes.delete(key);
      }
    }
    while (this.terrainMeshes.size > 56) {
      const [key, mesh] = this.terrainMeshes.entries().next().value;
      if (active.has(key)) break;
      this.terrainGroup.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.terrainMeshes.delete(key);
    }
  }

  elevationAt(lat, lon) {
    return this.streamer.sample(lat, lon);
  }

  isOnRunway(position, heading) {
    for (const group of this.airportMeshes.values()) {
      const airport = group.userData.airport;
      const offset = localCoordinates(position, airport);
      if (Math.hypot(offset.x, offset.z) > 15_000) continue;
      for (const runway of airport.runways || []) {
        const alignment = runwayAlignment(position, airport, runway, heading);
        if (alignment.onRunway && alignment.headingErrorDeg <= 22) {
          return { airport, runway, ...alignment };
        }
      }
    }
    return null;
  }

  status() {
    return {
      ...this.streamer.status(),
      tileError: this.tileError,
      fixtureMode: this.fixtureMode,
      terrainMeshesGenerated: this.terrainMeshes.size,
      terrainData: this.tileLoader.stats?.() || null,
      airportAreas: [...this.airportMeshes.values()].reduce((count, group) =>
        count + group.children.reduce((sum, child) => sum + (child.userData.featureCount || 0), 0), 0),
      airportAreaErrors: this.airportFeatureErrors.size
    };
  }
}
