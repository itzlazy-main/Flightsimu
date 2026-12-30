---
name: game-camera-systems
description: Design stable aircraft chase, cockpit, orbit and cinematic cameras.
---
# Game Camera Systems
- Keep cockpit, chase, orbit and cinematic modes explicit and independently testable.
- Use damped position and quaternion interpolation; avoid frame-rate-dependent smoothing.
- Chase camera should lead gently into turns and follow velocity without disorienting snaps.
- Respect aircraft orientation, horizon stability and terrain clearance.
- Camera transitions must preserve continuity and work on touch devices.
- Test mode switching, resize, pause/resume and all aircraft profiles.
