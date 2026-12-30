---
name: threejs-gltf-loading
description: Load and manage optimized GLB aircraft and airport assets in Three.js.
---
# Three.js glTF Loading
- Load GLB through GLTFLoader with explicit loading and error states.
- Validate scale, forward axis, origin, hierarchy, material count and bounding box before attaching.
- Keep exterior and cockpit ownership clear; never stack a complete imported exterior over a duplicate procedural fuselage.
- Preserve animation clips when present and update mixers only when needed.
- Use compressed geometry/textures where supported; target mobile-friendly 1K textures.
- Dispose geometries, materials and textures when replacing scenes.
- Record source URL, author and license for every redistributed asset.
