---
name: flight-physics-tuning
description: Tune SKYBOUND browser flight dynamics, stability, collision handling and autopilot.
---
# Flight Physics Tuning
- Preserve a fixed simulation timestep; render frame rate must not change physics results.
- Keep units explicit: metres, seconds and radians internally; knots, feet and degrees only at UI/test boundaries.
- Separate aerodynamic forces, propulsion, control-surface moments, ground reactions and collision response.
- Clamp actuator rates and forces; use airspeed-aware damping rather than arbitrary per-frame constants.
- Prevent tunnelling with swept ground checks or sufficiently small fixed steps.
- Keep mass, wing area, thrust, stall AoA, control authority and gear geometry aircraft-specific.
- Validate takeoff, climb, stall recovery, turns, approach, touchdown and braking for every aircraft.
- Autopilot must use bounded commands, capture targets without overshoot, and disconnect safely on pilot override or unsafe states.
- Never weaken a failing test merely to obtain a green build.
