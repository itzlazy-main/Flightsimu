---
name: game-audio-design
description: Structure engine, wind, warning and interface audio.
---
# Game Audio Design
- Separate engine, environment, warnings and UI into independently controlled buses.
- Synchronize engine pitch/loudness with RPM, thrust and airspeed; avoid abrupt discontinuities.
- Keep warnings intelligible over engine noise.
- Handle browser audio unlock, mute, pause and visibility changes cleanly.
- Reuse audio nodes; do not create new nodes every frame.
