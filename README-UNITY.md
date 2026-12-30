# SKYBOUND — Native Unity 6 migration

This branch is the native-engine rebuild track. The previous browser build remains on `dev/camera-chase`.

## Project
- Unity editor target: Unity 6 LTS (6000.0 line).
- Built-in render pipeline / procedural low-poly world to keep the starting project lightweight.
- Open the repository folder in Unity Hub using **Add > Add project from disk**.
- The bootstrap creates a test flight scene at runtime when Play is pressed.

## Implemented foundation
- 6-DOF rigid-body motion through Unity Rigidbody (3 translational + 3 rotational axes).
- Aerodynamic force and moment estimates: lift, drag, side force, stall degradation, induced drag, sideslip, damping and control moments.
- ISA troposphere / lower-stratosphere density and speed-of-sound calculations.
- Engine thrust lapse with altitude and Mach.
- Keyboard, legacy USB joystick/gamepad axis input, dead-zone shaping and throttle axis.\n- On-screen Android/iOS touch controls for pitch, roll, rudder, throttle, brakes, gear, flaps, camera and reset.
- Three-point spring/damper landing gear, tyre lateral grip, braking and nose-wheel steering.
- Flaps, retractable-gear state, brakes and reset.
- Kerala-scale procedural terrain foundation with a curved west coast, Western Ghats ridge and airport terrain pads.
- Three airport layouts: VOCI Kochi, VOCL Kozhikode and VOTV Thiruvananthapuram, with runway, taxiway, apron, stands, terminal, hangar and edge lights.
- Procedural cloud puffs, wind/gust field, cloud coverage, time-of-day lighting and fog.
- Cockpit/chase camera toggle and primary flight-data overlay.

## Controls
- W/S pitch; A/D roll; Q/E rudder.
- Left Shift / Left Ctrl throttle.
- F flaps; G gear; Space brakes; R reset.
- V cockpit/chase view (also available through the on-screen VIEW control).
- 1/2/3 select Kochi/Kozhikode/Thiruvananthapuram.
- T advances time of day; C cycles cloud coverage; [ and ] adjust wind.
- USB joystick axes are mapped through ProjectSettings/InputManager.asset. Axis numbering differs by controller and may need remapping in Unity's Input Manager.

## Engineering status / limitations
This is an active prototype foundation, not a completed or validated flight simulator. The aircraft is a generic narrow-body approximation; coefficients, inertia and thrust are provisional estimates, not measured A320/737 data. Airport coordinates and the terrain projection are approximate. The world is procedurally generated, not a detailed GIS/photogrammetry dataset. Weather is a visual/local wind prototype, not a full meteorological model.

A launch scene is registered in EditorBuildSettings and the runtime bootstrap builds the test world when the scene loads. The Unity Editor/cloud builder is still required to compile and run this project. The recent source repairs and touch controls have not yet been validated in an actual Unity player; repeatable flight, touch-layout, airport-surface and WebGL browser tests are still required. Before calling the flight model realistic, it needs aircraft-specific reference data and repeatable validation for trim, takeoff, climb, coordinated turns, stall, crosswind, engine-out, taxi, braking and landing. Terrain meshes, airport collision surfaces and joystick axes also need in-editor validation.
