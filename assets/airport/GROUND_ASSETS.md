# SKYBOUND airport ground-service assets

The airport service apron in `index.html` loads these seven lightweight GLB models through Three.js GLTFLoader.

All models are from the **Airport Terminal and Ground Operations** pack by 3DAssets.dev and are published under **CC0 1.0 Universal**. They may be used, modified and redistributed without attribution.

| In-game asset | GLB source | Published file size |
|---|---|---:|
| Baggage tug | https://cdn.3dassets.dev/assets/26062/v1/model.glb | 47.5 KB |
| Pushback tug | https://cdn.3dassets.dev/assets/26063/v1/model.glb | 57.6 KB |
| Belt loader | https://cdn.3dassets.dev/assets/26064/v1/model.glb | 78.2 KB |
| Catering truck | https://cdn.3dassets.dev/assets/26066/v1/model.glb | 77.0 KB |
| Fuel bowser | https://cdn.3dassets.dev/assets/26069/v1/model.glb | 110.0 KB |
| Passenger stairs | https://cdn.3dassets.dev/assets/26071/v1/model.glb | 92.9 KB |
| Ground power unit | https://cdn.3dassets.dev/assets/26070/v1/model.glb | 49.7 KB |

- Pack and licence: https://3dassets.dev/packs/airport-terminal-and-ground-operations
- Machine-readable manifest: https://3dassets.dev/api/v1/packs/airport-terminal-and-ground-operations
- Licence: https://creativecommons.org/publicdomain/zero/1.0/

## Delivery note

These models are currently **streamed from the publisher's permanent CDN at runtime**; binary GLB copies are not checked into this repository yet. The game has per-model load-error handling, so an unavailable remote asset does not block the rest of the simulator. The models use metres, +Y up, and do not include collision meshes; they are scenery props, not flight-physics colliders.
