# UNBOUND

[![CI](https://github.com/cgupta21/UNBOUND/actions/workflows/ci.yml/badge.svg)](https://github.com/cgupta21/UNBOUND/actions/workflows/ci.yml)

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

## Local play and development

Open **UNBOUND.html** for offline play. Edit the game files in **src/**, then rebuild both the offline edition and the Pages entry point with Node.js:

```sh
npm install
npm run build
npm run format
npm run format:check
npm run test:world
npm run test:all
```

Individual browser suites (`test:browser`, `test:mouse`, `test:mobile`, `test:map`, `test:fleet`, `test:skyline`, `test:chase`) run against Microsoft Edge locally and headless Chromium in CI (`CI=true` or `UNBOUND_BROWSER=chromium`). You can also run `node build.cjs` and `node --test tests/world.test.cjs` directly. GitHub Pages serves **docs/index.html** from **main**. Set **UNBOUND_PLAYWRIGHT** if overriding the installed Playwright module path.
