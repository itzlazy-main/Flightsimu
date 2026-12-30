---
name: realistic-game-graphics
description: Improve Three.js lighting, materials and atmosphere within WebGL performance limits.
---
# Realistic Game Graphics
- Use physically plausible material response and consistent exposure/tonemapping.
- Prefer baked or low-cost lighting for static scenery; limit real-time shadow casters.
- Use instancing/LOD for repeated terrain vegetation and airport props.
- Keep bloom/glow selective; protect cockpit text and runway edge contrast.
- Provide quality tiers and adaptive resolution for low-memory mobile devices.
- Profile draw calls, triangles, texture memory and frame time before adding effects.
