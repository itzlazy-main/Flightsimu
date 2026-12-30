import { localCoordinates } from './geodesy.mjs';
import { runwayAlignment, runwayFootprint } from './airport-world.mjs';
import { createTerrariumTileLoader, ElevationStreamer, terrainTileCenter } from './terrain-stream.mjs';
import { loadAirportFeatures } from './osm-airport.mjs';

const TILE_SEGMENTS = 48;
const FT_TO_M = 0.3048;

function terrainColor(height) {
  if (height < 0) return [0.105, 0.19, 0.235];
  if (height < 250) return [0.28, 0.39, 0.25];
  if (height < 1_000) return [0.32, 0.38, 0.26];
  if (height < 2_500) return [0.40, 0.39, 0.33];
  return [0.62, 0.61, 0.56];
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
  const positions = [], colors = [], indices = [];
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
      positions.push(local.x, h, local.z);
      colors.push(...terrainColor(h));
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
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.97, metalness: 0, side: THREE.DoubleSide
  }));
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
    apron: new THREE.MeshStandardMaterial({ color: 0x555b5d, roughness: 0.96, side: THREE.DoubleSide }),
    taxiway: new THREE.MeshStandardMaterial({ color: 0x42494d, roughness: 0.95, side: THREE.DoubleSide }),
    terminal: new THREE.MeshStandardMaterial({ color: 0x8c979b, roughness: 0.74, metalness: 0.08 }),
    hangar: new THREE.MeshStandardMaterial({ color: 0x747e83, roughness: 0.82 }),
    tower: new THREE.MeshStandardMaterial({ color: 0xa2a9a9, roughness: 0.76 }),
    building: new THREE.MeshStandardMaterial({ color: 0x717977, roughness: 0.86 })
  };
  for (const feature of features) {
    const ring = feature.points.slice(0, -1).map(point => localCoordinates(airport, point));
    if (ring.length < 3) continue;
    const shape = new THREE.Shape();
    shape.moveTo(ring[0].x, -ring[0].z);
    for (const point of ring.slice(1)) shape.lineTo(point.x, -point.z);
    shape.closePath();
    const building = feature.kind === 'building' || ['terminal', 'hangar', 'tower'].includes(feature.kind);
    const geometry = building
      ? new THREE.ExtrudeGeometry(shape, { depth: Math.max(4, feature.heightM), bevelEnabled: false, steps: 1 })
      : new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    const material = materials[feature.kind] || materials.building;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `OSM ${feature.kind} ${feature.id}${feature.name ? ` · ${feature.name}` : ''}`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.featureCount = group.children.length;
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
    this.airportScanPosition = null;
    this.visibleKeys = new Set();
    this.lastDatum = 0;
    this.lastPosition = null;
    this.tileError = null;
    const source = loadTile || createTerrariumTileLoader();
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
      new THREE.MeshBasicMaterial({ color: 0x19475c, side: THREE.DoubleSide })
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
  }

  #clearAirports() {
    for (const [icao, group] of this.airportMeshes) this.#clearAirportGroup(icao, group);
  }

  #syncNearbyAirports(position) {
    if (this.airportScanPosition &&
        Math.hypot(...Object.values(localCoordinates(this.airportScanPosition, position))) < 30_000) return;
    this.airportScanPosition = { ...position };
    const nearby = this.airports.map(airport => ({
      airport,
      offset: localCoordinates(position, airport)
    })).map(item => ({ ...item, distance: Math.hypot(item.offset.x, item.offset.z) }))
      .filter(item => item.distance <= 150_000)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 6);
    for (const airport of this.seedAirports || []) {
      if (nearby.some(item => item.airport.icao === airport.icao)) continue;
      const offset = localCoordinates(position, airport);
      const distance = Math.hypot(offset.x, offset.z);
      if (distance <= 150_000) nearby.push({ airport, offset, distance });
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
      Promise.resolve().then(() => this.loadAirportFeatures(airport)).then(features => {
        if (this.airportMeshes.get(airport.icao) !== group) return;
        const scenery = buildOSMGroup(this.THREE, airport, features);
        group.add(scenery);
        if (this.lastPosition) this.#positionAirports(this.lastPosition, this.lastDatum);
      }).catch(error => {
        this.airportFeatureErrors.set(airport.icao, error.message);
        this.onAirportError(error, airport);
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
      airportAreas: [...this.airportMeshes.values()].reduce((count, group) =>
        count + group.children.reduce((sum, child) => sum + (child.userData.featureCount || 0), 0), 0),
      airportAreaErrors: this.airportFeatureErrors.size
    };
  }
}
