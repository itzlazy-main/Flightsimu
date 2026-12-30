# SKYBOUND airport ground-service assets

The main airport now has a separate service apron with seven locally generated Three.js vehicles:

- Baggage tug
- Pushback tug
- Belt loader
- Catering truck
- Fuel bowser
- Passenger stairs
- Ground power unit

These are built from shared Three.js box, cylinder and sphere geometry in `index.html`. They require no external requests, extra runtime downloads or model decoder, and they are deliberately scenery-only (not flight-physics colliders). This keeps the browser build self-contained and avoids blocking gameplay when a third-party asset host is unavailable.

## CC0 model sources researched for a future bundled-GLB pass

The following compatible airport model library was identified. Its individual models are published as CC0 1.0, but their binary files have **not** been bundled into this repository yet.

- Pack: https://3dassets.dev/packs/airport-terminal-and-ground-operations
- Manifest: https://3dassets.dev/api/v1/packs/airport-terminal-and-ground-operations
- Baggage tug: https://cdn.3dassets.dev/assets/26062/v1/model.glb
- Pushback tug: https://cdn.3dassets.dev/assets/26063/v1/model.glb
- Belt loader: https://cdn.3dassets.dev/assets/26064/v1/model.glb
- Catering truck: https://cdn.3dassets.dev/assets/26066/v1/model.glb
- Fuel bowser: https://cdn.3dassets.dev/assets/26069/v1/model.glb
- Passenger stairs: https://cdn.3dassets.dev/assets/26071/v1/model.glb
- Ground power unit: https://cdn.3dassets.dev/assets/26070/v1/model.glb

Licence: CC0 1.0 Universal — https://creativecommons.org/publicdomain/zero/1.0/

The GLB source assets are small (approximately 47–110 KB each) and use metres with +Y up. The local procedural fleet remains the active fallback until the GLB binaries can be downloaded and checked into `assets/airport/`.
