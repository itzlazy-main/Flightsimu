export const OPENSTREETMAP_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
export const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';
const CACHE_NAME = 'skybound-osm-airport-areas-v1';
const MAX_CACHED_AIRPORTS = 64;
const RETRY_DELAYS_MS = [700];
const metrics = {
  provider: OVERPASS_ENDPOINT,
  networkRequests: 0,
  retries: 0,
  httpErrors: 0,
  networkErrors: 0,
  downloadedResponses: 0,
  receivedFeatures: 0,
  cacheHits: 0,
  cacheMisses: 0,
  cacheErrors: 0,
  failures: 0,
  lastHttpStatus: null,
  lastFailureKind: null,
  lastError: null
};
const FEATURE_QUERY = [
  'way(around:4500,{lat},{lon})["aeroway"~"^(terminal|hangar|tower|apron|taxiway)$"]',
  'way(around:4500,{lat},{lon})["building"]',
  'way(around:4500,{lat},{lon})["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|service)$"]',
  'way(around:4500,{lat},{lon})["waterway"~"^(river|stream|canal)$"]',
  'way(around:4500,{lat},{lon})["natural"~"^(water|wood|scrub)$"]',
  'way(around:4500,{lat},{lon})["landuse"~"^(forest|residential|industrial|commercial|grass|meadow|farmland)$"]'
].join(';');

function measuredHeight(tags) {
  const raw = String(tags.height || '').trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*(ft|feet|m)?$/i);
  if (raw) return Number(raw[1]) * (/^(ft|feet)$/i.test(raw[2] || '') ? 0.3048 : 1);
  const levels = Number(tags['building:levels']);
  return Number.isFinite(levels) && levels > 0 ? Math.min(120, levels * 3.2) : 10;
}

export function parseAirportFeatures(payload, maxFeatures = 2_000) {
  if (!Array.isArray(payload?.elements)) throw new TypeError('OpenStreetMap response has no elements array');
  const features = [];
  for (const element of payload.elements) {
    if (element.type !== 'way' || !Array.isArray(element.geometry) || element.geometry.length < 2) continue;
    const tags = element.tags || {};
    const aeroway = tags.aeroway || '';
    const building = tags.building || '';
    const highway = tags.highway || '';
    const surface = aeroway === 'apron' || aeroway === 'taxiway';
    const structure = !!building || ['terminal', 'hangar', 'tower'].includes(aeroway);
    const road = !!highway;
    const waterway = !!tags.waterway;
    const area = !!tags.natural || !!tags.landuse;
    if (!surface && !structure && !road && !waterway && !area) continue;
    const points = element.geometry.map(point => ({ lat: Number(point.lat), lon: Number(point.lon) }));
    if (points.some(point => !Number.isFinite(point.lat) || !Number.isFinite(point.lon))) continue;
    const closed = points[0].lat === points.at(-1).lat && points[0].lon === points.at(-1).lon;
    if ((surface || structure || area) && !closed) continue;
    if (closed) points.pop();
    features.push({
      id: `${element.type}/${element.id}`,
      kind: surface ? aeroway
        : structure ? (aeroway || 'building')
        : road ? 'road'
        : waterway ? 'waterway'
        : tags.natural === 'water' ? 'water'
        : tags.natural === 'wood' || tags.natural === 'scrub' || tags.landuse === 'forest' ? 'vegetation'
        : tags.landuse === 'grass' || tags.landuse === 'meadow' || tags.landuse === 'farmland' ? 'field'
        : tags.landuse,
      name: tags.name || '',
      heightM: structure ? measuredHeight(tags) : 0,
      roadClass: highway,
      widthM: Number.parseFloat(tags.width) || 0,
      bridge: tags.bridge === 'yes',
      points,
      closed
    });
    if (features.length >= maxFeatures) break;
  }
  return features;
}

export async function loadAirportFeatures(airport, {
  fetchImpl = globalThis.fetch?.bind(globalThis),
  cacheStorage = globalThis.caches,
  endpoint = OVERPASS_ENDPOINT,
  timeoutMs = 20_000,
  retryDelaysMs = RETRY_DELAYS_MS
} = {}) {
  if (!airport || !Number.isFinite(airport.lat) || !Number.isFinite(airport.lon)) {
    throw new TypeError('OpenStreetMap airport query requires a real airport coordinate');
  }
  if (!fetchImpl) throw new Error('Fetch is unavailable; OpenStreetMap airport areas cannot be loaded');
  const query = `[out:json][timeout:18];(${FEATURE_QUERY.replaceAll('{lat}', String(airport.lat)).replaceAll('{lon}', String(airport.lon))};);out tags geom;`;
  const url = `${endpoint}?data=${encodeURIComponent(query)}`;
  try {
    let cache = null, response = null;
    try {
      cache = cacheStorage?.open ? await cacheStorage.open(CACHE_NAME) : null;
      response = cache ? await cache.match(url) : null;
    } catch {
      metrics.cacheErrors++;
    }
    if (response) {
      metrics.cacheHits++;
    } else {
      metrics.cacheMisses++;
      for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error(`OpenStreetMap airport query timed out after ${timeoutMs} ms`)), timeoutMs);
        metrics.networkRequests++;
        try {
          response = await fetchImpl(url, { mode: 'cors', signal: controller.signal });
          metrics.lastHttpStatus = response.status;
          if (!response.ok) {
            metrics.httpErrors++;
            const error = new Error(`OpenStreetMap query failed for ${airport.icao} (${response.status})`);
            error.status = response.status;
            if (attempt < retryDelaysMs.length && (response.status === 429 || response.status >= 500)) {
              metrics.retries++;
              await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
              continue;
            }
            throw error;
          }
          break;
        } catch (error) {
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
      if (!response?.ok) throw new Error(`OpenStreetMap query returned no successful response for ${airport.icao}`);
      metrics.downloadedResponses++;
      if (cache) {
        try {
          await cache.put(url, response.clone());
          const keys = await cache.keys();
          for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CACHED_AIRPORTS))) await cache.delete(key);
        } catch {
          metrics.cacheErrors++;
        }
      }
    }
    const features = parseAirportFeatures(await response.json());
    metrics.receivedFeatures += features.length;
    metrics.lastError = null;
    return features;
  } catch (error) {
    metrics.failures++;
    metrics.lastFailureKind = error.failureKind || (error.status ? 'http' : 'parse');
    metrics.lastError = error.message;
    throw error;
  }
}

export function openStreetMapStats() {
  return { ...metrics, retryLimit: RETRY_DELAYS_MS.length };
}
