---
name: game-input-systems
description: Maintain consistent keyboard, mouse, touch and virtual sidestick controls.
---
# Game Input Systems
- Map physical devices to named flight actions, not directly to physics variables.
- Apply configurable deadzones and response curves; distinguish fighter rate-command controls from conventional controls.
- Use pointer capture and touch-action:none for virtual controls; release must always recenter safely.
- Handle pointercancel, lostpointercapture, blur, visibility changes and pause/reset.
- Prevent UI controls from leaking input into the aircraft.
- Test mouse and touch separately, including drags outside the stick bounds.
