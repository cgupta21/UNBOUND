# UNBOUND

[![Tests](https://img.shields.io/badge/Tests-45%2F45%20passed-brightgreen)](docs/VERIFICATION.md)
[![Build](https://img.shields.io/badge/Build-Verified-brightgreen)](docs/VERIFICATION.md)
![Runtime Dependencies](https://img.shields.io/badge/Runtime%20Dependencies-0-blue)
[![Deployment](https://img.shields.io/badge/Deployment-Live-brightgreen)](https://cgupta21.github.io/UNBOUND/)
![WebGL](https://img.shields.io/badge/WebGL-Supported-blue)
![Release Status](https://img.shields.io/badge/Release-Ready%20with%20limitations-yellow)

_No Rules. No Limits. Your World._

[Play UNBOUND in your browser](https://cgupta21.github.io/UNBOUND/)

Explore a coastal city on foot, drive cars and motorcycles, pilot a helicopter, or take a speedboat out past the beach. Talk to locals inside the hotel and shops to start missions. Police can pursue you by road, air, and sea. Progress saves in the browser on the device where you play.

## Controls

| Action                                 | Key                |
| -------------------------------------- | ------------------ |
| Walk, drive, steer or fly forward      | WASD or arrow keys |
| Board or exit a vehicle                | F or Enter         |
| Talk, open doors or complete a handoff | E                  |
| Sprint on foot                         | Shift              |
| Climb or descend in the helicopter     | Space / C          |
| Open map / jobs / controls             | M / J / H          |
| Pause                                  | Esc                |

Keyboard controls are the default on desktop: use W/S (or Up/Down arrows) for speed, A/D (or Left/Right arrows) to steer any vehicle symmetrically, and Space/C for helicopter altitude. Optional mouse steering is available by holding the primary mouse button and dragging left or right over the street view; releasing the button returns steering to neutral, and keyboard steering always takes priority. Press L or tap Lights on a touchscreen to switch your headlights on or off.

On touchscreens, drag the left joystick to walk, accelerate, reverse, or steer. Hold Sprint while walking. Tap Board beside a vehicle and Exit to get out. In a helicopter, hold Climb to take off and Lower to land before exiting. Drag the street view to look around on foot. A WebGL-capable browser is required.

## Source architecture

All handwritten source lives in **src/** with zero runtime dependencies and compiles via `node build.cjs` into identical standalone (**UNBOUND.html**) and GitHub Pages (**docs/index.html**) bundles:

- **Simulation**: `src/environment.js` (static city geometry, roads, docks, interiors), `src/collision.js` (spatial-grid collision and officer pathfinding), `src/vehicles.js` (car, motorcycle, boat, helicopter physics), `src/police.js` (wanted tiers 1–6, road/air/marine pursuit), `src/missions.js` (contracts, timers, film rolls), `src/npc.js` (traffic & pedestrian AI), `src/world.js` (`PC.Game` orchestrator & save/restore).
- **Rendering**: `src/rendering/engine.js` (WebGL context, shaders, buffer/attribute cache), `src/rendering/lighting.js` (day/night, headlights, emergency bars), `src/rendering/camera.js` (chase, on-foot, title camera), `src/rendering/environment.js` & `src/rendering/vehicles.js` (procedural geometry), `src/render.js` (scene orchestrator).
- **Application**: `src/input.js` (keyboard, pointer/mouse steering, touch joystick), `src/save.js` (`localStorage` persistence), `src/audio.js` (Web Audio engine, sirens, rotor, ambient), `src/map.js` (minimap & interactive city map), `src/ui.js` (HUD, dialogs, notifications), `src/app.js` (main loop & module wiring), `src/page.html`, `src/style.css`.

## Local play and development

Open **UNBOUND.html** for offline play (via `file://`). Edit the game files in **src/**, then rebuild both the offline edition and the Pages entry point with Node.js:

```sh
npm install
npm run format
npm run format:check
npm run build
npm run test:world
npm run test:all
```

Individual browser suites (`test:browser`, `test:mouse`, `test:mobile`, `test:map`, `test:fleet`, `test:skyline`, `test:chase`) run against Microsoft Edge locally and headless Chromium in CI (`CI=true` or `UNBOUND_BROWSER=chromium`).

## Release verification

The final integration gate passed **38/38 world tests** and **7/7 browser suites**, for **45/45 regression checks** with zero failures or skips. The standalone and GitHub Pages bundles are byte-identical.

| Median wall time per 1,200 simulation ticks |     Before |  Release | Reduction |
| ------------------------------------------- | ---------: | -------: | --------: |
| Normal driving                              |   224.4 ms | 183.7 ms |     18.1% |
| 100 vehicle takeovers                       | 1,400.0 ms | 432.4 ms |     69.1% |

The stress fixture retained and restored all 110 vehicles. The earlier independent audit includes Playwright checks for Chromium, Edge, Firefox, and WebKit on Windows, plus a 15-minute hardware soak with WebGL recovery. See the [verification report](docs/VERIFICATION.md) for results, hardware details, and commands for the reproducible benchmark and soak scripts.

## Deployment and limitations

GitHub Pages serves **docs/index.html** from **main**. The GitHub Actions CI workflow runs by manual dispatch. Set `UNBOUND_PLAYWRIGHT` to override the Playwright module path.

- UNBOUND requires WebGL. Software rendering can run substantially slower than hardware acceleration. The browser audit used emulated touch devices. Physical mobile devices and Apple Safari remain unverified.
- Saves are local to the browser and site or file origin. The stale-tab guard preserves newer stored progress. Truly simultaneous LocalStorage writes can still race, and browser storage restrictions can prevent saving.
- Large acquired fleets still add simulation and rendering cost. Acquired vehicles remain in the save as the fleet grows.
