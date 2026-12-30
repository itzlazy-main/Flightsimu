import { latLonToTile, tileBounds } from './geodesy.mjs';

export const TERRARIUM_TILE_ROOT = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const TILE_SIZE = 256;

export function terrainZoomForAltitude(altitudeM) {
  if (altitudeM < 1_200) return 14;
  if (altitudeM < 8_000) return 12;
  if (altitudeM < 25_000) return 10;
  return 8;
}

function terrainZoomWithHysteresis(altitudeM, currentZoom) {
  const levels = [14, 12, 10, 8];
  let level = levels.indexOf(currentZoom);
  if (level < 0) return terrainZoomForAltitude(altitudeM);
  const switchUp = [1_400, 8_200, 27_000];
  const switchDown = [1_000, 7_200, 23_000];
  while (level < levels.length - 1 && altitudeM >= switchUp[level]) level++;
  while (level > 0 && altitudeM < switchDown[level - 1]) level--;
  return levels[level];
}

export function terrainRadiusForZoom(zoom, baseRadius = 1) {
  if (!Number.isInteger(zoom) || !Number.isInteger(baseRadius) || baseRadius < 0 || baseRadius > 4) {
    throw new RangeError('Terrain zoom and base radius are invalid');
  }
  return baseRadius === 0 ? 0 : zoom >= 12 ? Math.min(4, baseRadius + 1) : baseRadius;
}

export function terrariumHeight(r, g, b) {
  return r * 256 + g + b / 256 - 32_768;
}

export function decodeTerrariumRGBA(rgba, width = TILE_SIZE, height = TILE_SIZE) {
  if (!rgba || rgba.length !== width * height * 4) {
    throw new RangeError('Terrarium pixel buffer dimensions do not match its data');
  }
  const elevations = new Float32Array(width * height);
  for (let i = 0, p = 0; i < elevations.length; i++, p += 4) {
    elevations[i] = terrariumHeight(rgba[p], rgba[p + 1], rgba[p + 2]);
  }
  return { width, height, elevations };
}

function tileKey(z, x, y) {
  return `${z}/${x}/${y}`;
}

function tileCoordinate(lat, lon, zoom) {
  const tile = latLonToTile(lat, lon, zoom);
  return { ...tile, key: tileKey(tile.z, tile.x, tile.y) };
}

export function createTerrariumTileLoader({
  fetchImpl = globalThis.fetch?.bind(globalThis),
  cacheStorage = globalThis.caches,
  createImageBitmapImpl = globalThis.createImageBitmap?.bind(globalThis),
  canvasFactory = () => {
    if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = TILE_SIZE;
      return canvas;
    }
    throw new Error('Terrarium PNG decoding requires Canvas or OffscreenCanvas');
  },
  cacheName = 'skybound-terrain-terrarium-v1',
  maxCachedResponses = 256,
  requestTimeoutMs = 12_000,
  retryDelaysMs = [400]
} = {}) {
  if (!fetchImpl) throw new Error('Fetch is unavailable; global terrain tiles cannot be loaded');
  let cachePromise = null, writes = 0;
  const metrics = {
    provider: TERRARIUM_TILE_ROOT,
    networkRequests: 0,
    retries: 0,
    httpErrors: 0,
    networkErrors: 0,
    downloadedTiles: 0,
    decodedTiles: 0,
    decodedSamples: 0,
    cacheHits: 0,
    cacheMisses: 0,
    cacheErrors: 0,
    failedTiles: 0,
    lastHttpStatus: null,
    lastFailureKind: null,
    lastError: null
  };
  const getCache = () => {
    if (!cacheStorage?.open) return Promise.resolve(null);
    cachePromise ||= cacheStorage.open(cacheName);
    return cachePromise;
  };

  async function decode(response) {
    if (!createImageBitmapImpl) throw new Error('ImageBitmap is unavailable for DEM decoding');
    const bitmap = await createImageBitmapImpl(await response.blob());
    try {
      const canvas = canvasFactory();
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Unable to allocate a canvas for DEM decoding');
      context.drawImage(bitmap, 0, 0, TILE_SIZE, TILE_SIZE);
      const image = context.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
      return decodeTerrariumRGBA(image.data, image.width, image.height);
    } finally {
      bitmap.close?.();
    }
  }

  async function loadTerrariumTile(z, x, y) {
    const n = 2 ** z;
    const wrappedX = ((x % n) + n) % n;
    if (!Number.isInteger(z) || z < 0 || z > 22 || y < 0 || y >= n) {
      throw new RangeError(`Invalid Terrarium tile coordinate ${z}/${x}/${y}`);
    }
    const url = `${TERRARIUM_TILE_ROOT}/${z}/${wrappedX}/${y}.png`;
    try {
      let cache = null, response = null;
      try {
        cache = await getCache();
        response = cache ? await cache.match(url) : null;
      } catch {
        metrics.cacheErrors++;
      }
      if (response) {
        metrics.cacheHits++;
      } else {
        metrics.cacheMisses++;
        let lastError;
        for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(new Error(`Terrarium request timed out after ${requestTimeoutMs} ms`)), requestTimeoutMs);
          metrics.networkRequests++;
          try {
            response = await fetchImpl(url, { mode: 'cors', signal: controller.signal });
            metrics.lastHttpStatus = response.status;
            if (!response.ok) {
              metrics.httpErrors++;
              const error = new Error(`Terrain tile request failed (${response.status}): ${z}/${wrappedX}/${y}`);
              error.status = response.status;
              if (attempt < retryDelaysMs.length && (response.status === 429 || response.status >= 500)) {
                lastError = error;
                metrics.retries++;
                await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
                continue;
              }
              throw error;
            }
            lastError = null;
            break;
          } catch (error) {
            lastError = error;
            if (!error.status) {
              metrics.networkErrors++;
              error.failureKind = /timed out/i.test(error.message) ? 'timeout' : 'network-or-cors';
            }
            if (attempt >= retryDelaysMs.length ||
                (error.status && error.status !== 429 && error.status < 500)) throw error;
            metrics.retries++;
            await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
          } finally {
            clearTimeout(timer);
          }
        }
        if (!response?.ok) throw lastError || new Error(`Terrain tile request failed: ${z}/${wrappedX}/${y}`);
        metrics.downloadedTiles++;
        if (cache) {
          try {
            await cache.put(url, response.clone());
            writes++;
            if (writes % 16 === 0) {
              const keys = await cache.keys();
              for (const key of keys.slice(0, Math.max(0, keys.length - maxCachedResponses))) {
                await cache.delete(key);
              }
            }
          } catch {
            metrics.cacheErrors++;
          }
        }
      }
      const raster = await decode(response);
      metrics.decodedTiles++;
      metrics.decodedSamples += raster.elevations.length;
      metrics.lastError = null;
      return { z, x: wrappedX, y, httpStatus: response.status, ...raster, bounds: tileBounds(z, wrappedX, y) };
    } catch (error) {
      metrics.failedTiles++;
      metrics.lastFailureKind = error.failureKind || (error.status ? 'http' : 'decode');
      metrics.lastError = error.message;
      throw error;
    }
  }
  loadTerrariumTile.stats = () => ({ ...metrics, retryLimit: retryDelaysMs.length, requestTimeoutMs });
  return loadTerrariumTile;
}

export class ElevationStreamer {
  constructor({ loadTile, radius = 1, maxMemoryTiles = 48, maxConcurrentLoads = 4, onChange = () => {}, onError = () => {} }) {
    if (typeof loadTile !== 'function') throw new TypeError('ElevationStreamer requires a tile loader');
    if (!Number.isInteger(radius) || radius < 0 || radius > 4) {
      throw new RangeError('Terrain streaming radius must be between 0 and 4 tiles');
    }
    if (!Number.isInteger(maxConcurrentLoads) || maxConcurrentLoads < 1 || maxConcurrentLoads > 16) {
      throw new RangeError('Terrain concurrent load limit must be between 1 and 16');
    }
    this.loadTile = loadTile;
    this.radius = radius;
    this.maxMemoryTiles = maxMemoryTiles;
    this.maxConcurrentLoads = maxConcurrentLoads;
    this.activeLoads = 0;
    this.loadQueue = [];
    this.onChange = onChange;
    this.onError = onError;
    this.tiles = new Map();
    this.pending = new Map();
    this.desiredKeys = new Set();
    this.activeKeys = new Set();
    this.zoom = null;
    this.center = null;
    this.generation = 0;
  }

  update(lat, lon, altitudeM) {
    const zoom = terrainZoomWithHysteresis(altitudeM, this.zoom);
    const center = tileCoordinate(lat, lon, zoom);
    if (this.center?.key === center.key && this.zoom === zoom) return this.status();
    this.center = center;
    this.zoom = zoom;
    this.generation++;
    const n = 2 ** zoom;
    const desired = new Set();
    const radius = terrainRadiusForZoom(zoom, this.radius);
    for (let dy = -radius; dy <= radius; dy++) {
      const y = center.y + dy;
      if (y < 0 || y >= n) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = (center.x + dx + n) % n;
        desired.add(tileKey(zoom, x, y));
      }
    }
    this.desiredKeys = desired;
    this.loadQueue = this.loadQueue.filter(item => {
      if (desired.has(item.key)) return true;
      this.pending.delete(item.key);
      item.resolve(null);
      return false;
    });
    for (const key of desired) {
      if (this.tiles.has(key) || this.pending.has(key)) continue;
      const [z, x, y] = key.split('/').map(Number);
      let resolveRequest;
      const request = new Promise(resolve => { resolveRequest = resolve; });
      this.pending.set(key, request);
      this.loadQueue.push({ z, x, y, key, request, resolve: resolveRequest });
    }
    this.#pumpLoads();
    this.#activateLoadedArea();
    this.#prune();
    this.onChange(this.status());
    return this.status();
  }

  #pumpLoads() {
    while (this.activeLoads < this.maxConcurrentLoads && this.loadQueue.length) {
      const item = this.loadQueue.shift();
      if (!this.pending.has(item.key)) {
        item.resolve(null);
        continue;
      }
      this.activeLoads++;
      Promise.resolve().then(() => this.loadTile(item.z, item.x, item.y)).then(tile => {
        if (this.pending.get(item.key) !== item.request) return null;
        if (!tile || tile.z !== item.z || tile.x !== item.x || tile.y !== item.y ||
            !(tile.elevations instanceof Float32Array) ||
            tile.elevations.length !== tile.width * tile.height) {
          throw new TypeError(`Invalid elevation tile payload for ${item.key}`);
        }
        this.tiles.set(item.key, tile);
        this.pending.delete(item.key);
        this.#reconcileEdges();
        this.#activateLoadedArea();
        this.#prune();
        this.onChange(this.status());
        return tile;
      }).catch(error => {
        if (this.pending.get(item.key) !== item.request) return null;
        this.pending.delete(item.key);
        this.onError(error, item.key);
        this.onChange(this.status());
        return null;
      }).then(tile => {
        item.resolve(tile);
      }).finally(() => {
        this.activeLoads--;
        this.#pumpLoads();
      });
    }
  }

  #activateLoadedArea() {
    const complete = [...this.desiredKeys].every(key => this.tiles.has(key));
    if (complete) this.activeKeys = new Set(this.desiredKeys);
    else this.activeKeys = new Set([...this.desiredKeys].filter(key => this.tiles.has(key)));
  }

  #reconcileEdges() {
    const edgeSamples = new Map();
    for (const tile of this.tiles.values()) {
      tile.revision ||= 0;
      const { north, south, west, east } = tile.bounds;
      const add = (row, column) => {
        const lat = north + (south - north) * row / (tile.height - 1);
        const lon = west + (east - west) * column / (tile.width - 1);
        const wrappedLon = ((lon + 180) % 360 + 360) % 360 - 180;
        const key = `${lat.toFixed(9)},${wrappedLon.toFixed(9)}`;
        const sample = { tile, index: row * tile.width + column };
        const samples = edgeSamples.get(key) || [];
        samples.push(sample);
        edgeSamples.set(key, samples);
      };
      for (let column = 0; column < tile.width; column++) {
        add(0, column);
        add(tile.height - 1, column);
      }
      for (let row = 1; row < tile.height - 1; row++) {
        add(row, 0);
        add(row, tile.width - 1);
      }
    }

    for (const samples of edgeSamples.values()) {
      if (samples.length < 2) continue;
      const height = samples.reduce((sum, sample) => sum + sample.tile.elevations[sample.index], 0) / samples.length;
      for (const { tile, index } of samples) {
        if (tile.elevations[index] === height) continue;
        tile.elevations[index] = height;
        tile.revision++;
      }
    }
  }

  #prune() {
    if (this.tiles.size <= this.maxMemoryTiles) return;
    for (const key of this.tiles.keys()) {
      if (this.tiles.size <= this.maxMemoryTiles) break;
      if (!this.activeKeys.has(key) && !this.desiredKeys.has(key)) this.tiles.delete(key);
    }
  }

  sample(lat, lon) {
    if (this.zoom === null) return null;
    const point = latLonToTile(lat, lon, this.zoom);
    const key = tileKey(point.z, point.x, point.y);
    const tile = this.tiles.get(key);
    if (!tile) return null;
    const px = point.xFraction * tile.width - 0.5;
    const py = point.yFraction * tile.height - 0.5;
    const x0 = Math.max(0, Math.min(tile.width - 1, Math.floor(px)));
    const y0 = Math.max(0, Math.min(tile.height - 1, Math.floor(py)));
    const x1 = Math.min(tile.width - 1, x0 + 1);
    const y1 = Math.min(tile.height - 1, y0 + 1);
    const tx = Math.max(0, Math.min(1, px - Math.floor(px)));
    const ty = Math.max(0, Math.min(1, py - Math.floor(py)));
    const a = tile.elevations[y0 * tile.width + x0];
    const b = tile.elevations[y0 * tile.width + x1];
    const c = tile.elevations[y1 * tile.width + x0];
    const d = tile.elevations[y1 * tile.width + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }

  visibleTiles() {
    return [...this.activeKeys].map(key => this.tiles.get(key)).filter(Boolean);
  }

  status() {
    return {
      zoom: this.zoom,
      center: this.center ? { z: this.center.z, x: this.center.x, y: this.center.y } : null,
      desired: this.desiredKeys.size,
      loaded: [...this.desiredKeys].filter(key => this.tiles.has(key)).length,
      active: this.activeKeys.size,
      pending: [...this.desiredKeys].filter(key => this.pending.has(key)).length,
      cached: this.tiles.size
    };
  }
}

export function terrainTileCenter(tile) {
  return {
    lat: (tile.bounds.north + tile.bounds.south) / 2,
    lon: (tile.bounds.west + tile.bounds.east) / 2
  };
}
