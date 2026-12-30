export const OPENSTREETMAP_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
export const OVERPASS_ENDPOINT = 'https://overpass-api.de/api/interpreter';
const CACHE_NAME = 'skybound-osm-airport-areas-v1';
const MAX_CACHED_AIRPORTS = 64;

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
    if (element.type !== 'way' || !Array.isArray(element.geometry) || element.geometry.length < 4) continue;
    const tags = element.tags || {};
    const aeroway = tags.aeroway || '';
    const building = tags.building || '';
    const surface = aeroway === 'apron' || aeroway === 'taxiway';
    const structure = !!building || ['terminal', 'hangar', 'tower'].includes(aeroway);
    if (!surface && !structure) continue;
    const points = element.geometry.map(point => ({ lat: Number(point.lat), lon: Number(point.lon) }));
    if (points.some(point => !Number.isFinite(point.lat) || !Number.isFinite(point.lon))) continue;
    if (points[0].lat !== points.at(-1).lat || points[0].lon !== points.at(-1).lon) points.push(points[0]);
    features.push({
      id: `${element.type}/${element.id}`,
      kind: surface ? aeroway : 'building',
      name: tags.name || '',
      heightM: structure ? measuredHeight(tags) : 0,
      points
    });
    if (features.length >= maxFeatures) break;
  }
  return features;
}

export async function loadAirportFeatures(airport, {
  fetchImpl = globalThis.fetch?.bind(globalThis),
  cacheStorage = globalThis.caches,
  endpoint = OVERPASS_ENDPOINT,
  timeoutMs = 20_000
} = {}) {
  if (!airport || !Number.isFinite(airport.lat) || !Number.isFinite(airport.lon)) {
    throw new TypeError('OpenStreetMap airport query requires a real airport coordinate');
  }
  if (!fetchImpl) throw new Error('Fetch is unavailable; OpenStreetMap airport areas cannot be loaded');
  const query = `[out:json][timeout:18];(way(around:4500,${airport.lat},${airport.lon})["aeroway"~"^(terminal|hangar|tower|apron|taxiway)$"];way(around:4500,${airport.lat},${airport.lon})["building"];);out tags geom;`;
  const url = `${endpoint}?data=${encodeURIComponent(query)}`;
  const cache = cacheStorage?.open ? await cacheStorage.open(CACHE_NAME) : null;
  let response = cache ? await cache.match(url) : null;
  if (!response) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('OpenStreetMap airport query timed out')), timeoutMs);
    try {
      response = await fetchImpl(url, { mode: 'cors', signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new Error(`OpenStreetMap query failed for ${airport.icao} (${response.status})`);
    if (cache) {
      await cache.put(url, response.clone());
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - MAX_CACHED_AIRPORTS))) await cache.delete(key);
    }
  }
  return parseAirportFeatures(await response.json());
}
