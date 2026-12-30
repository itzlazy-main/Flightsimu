# Global world data

The in-game global planner loads all bundled airport records and the Natural
Earth overview vectors, supports airport search and displays great-circle
routes. Airport markers include the actual OurAirports coordinates. The
planner is a planning/map layer, not a claim that the 3D flight environment
already streams around the Earth.

## Airports and runways

`airports.json` contains 3,204 scheduled-service small, medium, and large
airports from the OurAirports CSV snapshot dated 2026-12-30. Records include
airport identifiers, coordinates, elevation, type, and active runway endpoints,
dimensions, surfaces, lighting, and published true heading when available.

OurAirports data is dedicated to the public domain under The Unlicense. The
source files and update instructions are published at
<https://github.com/davidmegginson/ourairports-data>. Regenerate with:

```sh
python3 scripts/build-airports.py /path/to/ourairports-data
```

## Global vector geography

`natural-earth/` contains Natural Earth 1:110-million scale land, coastline
country-boundary, lake, and river vectors in WGS84 GeoJSON. These are global
overview-scale cartographic data, not airport-scale survey geometry. Natural
Earth data is public domain; see the bundled `LICENSE.md`.

The vectors provide a static global map/planning layer. They are not a digital
elevation model and must not be used as if they supplied terrain height. The
regional Kerala simulation terrain remains the only currently integrated 3D
terrain mesh; global elevation tiles and high-resolution streamed 3D scenery
remain future work.
