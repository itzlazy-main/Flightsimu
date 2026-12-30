# Global world data

SKYBOUND keeps airport records and small-scale world vectors in the repository,
and streams elevation and airport-area data as needed. The renderer uses a
local coordinate frame around the aircraft; it does not place the aircraft at
Earth-scale Three.js coordinates.

## Airports and runways

`airports.json` contains 3,204 scheduled-service small, medium, and large
airports from an OurAirports CSV snapshot dated 2026-12-30. It includes
published airport coordinates, identifiers, elevations, airport type, and
active runway endpoints, dimensions, surfaces, lighting, and true headings
where available. Runway surfaces, markings, and edge lights are generated from
those published endpoints. The same record structure can be expanded without
changing the renderer.

OurAirports data is dedicated to the public domain under The Unlicense. Source
data and update instructions:
<https://github.com/davidmegginson/ourairports-data>. Regenerate with:

```sh
python3 scripts/build-airports.py /path/to/ourairports-data
```

## Global overview vectors

`natural-earth/` contains Natural Earth 1:110-million scale land, coastline,
country-boundary, lake, and river vectors in WGS84 GeoJSON. These are
overview-scale cartographic data for the planner, not airport-scale survey
geometry or a source of elevation. Natural Earth data is public domain; see
the bundled `natural-earth/LICENSE.md`.

## Streamed elevation

The 3D terrain streamer requests Mapzen Terrarium-encoded elevation PNG tiles
from the `elevation-tiles-prod` bucket at
`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/`. It decodes the
elevations into meshes around the aircraft and selects zoom levels 14, 12, 10,
or 8 based on altitude, with hysteresis at band edges to avoid rapid LOD
switching. It streams a 5-by-5 tile neighborhood at zoom 14/12 and a 3-by-3
neighborhood at zoom 10/8 to balance ground coverage against mesh and request
cost. Mesh color blends elevation bands with slope-aware rock tones and relief
shading derived from neighboring real elevation samples. This is shaded DEM
terrain, not satellite imagery. Adjacent loaded tile edges are reconciled to
avoid height seams. The browser keeps an in-memory working set and uses Cache
Storage for recently fetched tile responses (up to 256 entries).

Terrain meshes use Three.js standard PBR lighting with DEM-derived normals,
slope/elevation material blending, geographically anchored procedural albedo
detail, and a small DEM-cavity occlusion term. Detail fades with camera
distance and is scaled by the Low/Medium/High graphics preset. The cavity term
is terrain-derived shading, not screen-space ambient occlusion. No satellite
imagery or licensed normal/roughness image set is bundled; procedural detail
must not be mistaken for real imagery. Water uses animated wave normals,
Fresnel response, and a shader-derived reflection of the current sky and sun;
it does not reflect terrain or airport structures.

No DEM rasters are bundled. A browser needs network access to the tile host
for terrain outside its cache. If requests fail, the simulator reports that
elevation is unavailable; collision checks cannot use real terrain where a
tile has not loaded. This behavior is not equivalent to offline global
coverage. Mapzen tile attribution and source-data details are documented at
<https://github.com/tilezen/joerd/blob/master/docs/attribution.md>; the
underlying sources and their regional credits vary.

The browser data diagnostic is available at `/?world-diagnostics=1`. It
contacts the Terrarium provider for one tile at VOCI, OMDB, EGLL, KJFK, RJTT,
and the Himalaya test coordinate (27.9881, 86.925), decodes the returned
samples, and separately queries OSM around VOCI and OMDB. The on-page JSON
distinguishes successful downloads from unavailable providers and includes HTTP
status, retry, cache, decode, and feature counts.
The diagnostic is live-only: deterministic browser fixtures are not used as a
fallback. It is intentionally limited to six elevation tiles and two small
airport-area queries to avoid unnecessary public-service load.

Terrain requests use browser CORS, a 12-second timeout, one retry for network,
HTTP 429, and server errors, and a four-request streaming concurrency limit.
OpenStreetMap queries use a 20-second timeout, one retry for transient failures,
two concurrent airport requests, and browser Cache Storage. Cache failures are
reported in diagnostic metrics and do not prevent an uncached provider request.

## Airport-area scenery

When a flight starts, SKYBOUND requests OpenStreetMap ways within 4.5 km of
nearby airports through the public Overpass API. Mapped aprons, taxiways,
terminals, hangars, towers, building footprints, major local roads, waterways,
and tagged vegetation/land-use areas are rendered when present. Features of
each type are combined into a small number of meshes per airport to reduce
draw calls; parsing is capped at 2,000 eligible way features per airport to
limit memory use. Nearby runway geometry is retained for up to six airports
within 150 km; building and pavement queries are limited to airports within 40 km.
Responses are cached in browser Cache Storage (up to 64 airport queries).
Coverage and service availability vary; these features are not bundled, and
the runway remains available from the local OurAirports record if the query
fails. OpenStreetMap data is © OpenStreetMap contributors and available under
the Open Database License (ODbL); the attribution string is exported by
`src/world/osm-airport.mjs` and displayed in the flight status when mapped
airport features are present.

The current 3D world does not yet stream global OSM roads, bridges, forests,
or city building footprints beyond queried airport areas, and it does not
include global satellite imagery. Natural Earth rivers and lakes remain overview
vectors rather than 3D water features. Global route movement is integrated with
geographic position, but the automated route test covers a 120-second
VOCI-to-OMDB segment, not a complete cross-continent flight or landing. Public
provider reachability varies by environment; use the live browser diagnostic
and workflow artifact to verify current DEM and Overpass availability. The
smoke workflow records fixture checks separately from live provider
diagnostics; fixture-render screenshots are explicitly labeled and are not
evidence of live geographic data. Live screenshots are recorded only after the
terrain streamer reports decoded DEM and generated meshes; a missing capture
has an explicit result in the diagnostics artifact.
