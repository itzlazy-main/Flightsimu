# SKYBOUND — Flight Simulator

Browser-based 3D flight simulator built with Three.js. Single-file entry point: `index.html`.

## Run

Serve the folder over HTTP (module/asset loading requires a server):

```bash
npx http-server -p 8080
# then open http://localhost:8080
```

## Controls

- Mouse/touch: look around, interact with UI
- Keyboard: standard flight controls (throttle, pitch, roll, yaw, flaps, gear, brakes)
- See in-game settings for full keybinds.

## Known limitations

- Single-file bundle; terrain/world data is procedural, not real-world DEM yet.
- No external API keys configured; real-world data providers can be added via config.
- AI traffic, missions, and save system are partial.

## License

See LICENSE.
