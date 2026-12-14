# UNBOUND — Independent Verification Report

Verification performed across the modularized working tree (Phases 04–13), covering source architecture, security and robustness, performance optimizations, cross-browser compatibility, and extended soak stability.

## 1. Architecture Summary

All handwritten source resides in `src/` with zero runtime dependencies and compiles via `node build.cjs` into byte-identical standalone (`UNBOUND.html`) and GitHub Pages (`docs/index.html`) bundles:

- **Simulation (`src/`)**:
  - `environment.js` — Static world coordinates, roads, buildings, props, docks, interiors.
  - `collision.js` — `WeakMap`-cached 20 m static spatial grid, obstacle/boundary checks, vehicle contact resolution, officer A\* foot pathfinding.
  - `vehicles.js` — Car, motorcycle, speedboat, and helicopter physics, steering smoothing, boarding/exiting.
  - `police.js` — Wanted tiers 1–6, dispatch, cruiser/helicopter/marine pursuit, roadblocks, escape, arrest.
  - `missions.js` — Contracts, objectives, timers, film rolls, progression.
  - `npc.js` — Traffic and pedestrian spawning, signals, and AI movement.
  - `world.js` — `PC.Game` simulation orchestrator and save/restore API.
- **Rendering (`src/rendering/` & `src/render.js`)**:
  - `rendering/engine.js` — WebGL context, shaders, geometry builder, `lastBuf` buffer/attribute state cache.
  - `rendering/lighting.js` — Day/night transitions, headlight cones, emergency light bars.
  - `rendering/camera.js` — Chase, on-foot, and title cameras, frustum visibility culling, screen projection.
  - `rendering/environment.js` & `rendering/vehicles.js` — Procedural geometry and vehicle/character models.
  - `render.js` — Scene orchestration and adaptive DPR capping.
- **Application (`src/`)**:
  - `input.js` — Keyboard-first controls, optional primary-button mouse drag steering, touch joystick, blur/visibility reset.
  - `save.js` — `localStorage` persistence (`unbound-save-1`) and save validation.
  - `audio.js` — Web Audio synthesizer (engine, police sirens, helicopter rotor, ambient notes).
  - `map.js` — Minimap and interactive city map with pan/zoom/pinch gestures, waypoints, and routing.
  - `ui.js` — Cached-DOM HUD updates, modal dialogs, notifications, and arrest overlay.
  - `app.js` — Main loop and module wiring (`page.html` + `style.css`).

## 2. Audit Findings & Remediations

| Severity | Finding | Root Cause | Resolution |
| --- | --- | --- | --- |
| High | Headless CI police siren test timeout | `src/audio.js` started siren oscillators at default `440 Hz` and relied on `setTargetAtTime`, which stays at `440 Hz` until `audioCtx.currentTime` advances on a real/virtual audio sink | Set initial `osc.frequency.value = targetFreq` before `osc.start()` in `src/audio.js` |
| Medium | Save restoration accepted prototype keys and negative clocks | `src/world.js` checked `this.cars[s.player?.car]` by truthiness (allowing `"find"`/`"toString"`), allowed negative `clock % 24`, and stored raw `s.pursuit.origin` | Enforced integer bounds on `s.player.car`, normalized `clock` to `[0, 24)`, guarded plain-object checks in `save.js`/`world.js`, and copied `{ x, z }` in `police.js` |
| Low | CI syntax check skipped `src/rendering/*.js` | `.github/workflows/ci.yml` only iterated `src/*.js` | Updated loop to include `src/rendering/*.js` (manual `workflow_dispatch` trigger preserved) |

## 3. Automated Test Results

- `npm run test:world`: **34/34 passed** (including new regression tests for malformed/adversarial save sanitization and spatial collision grid parity).
- `npm run test:browser`: **Passed** (desktop playthrough, interiors, two-voice sirens, pursuit/escape/bust, air/marine outcomes, fly/dock/intercept checks, touch layout, city map).
- `npm run test:mouse`: **Passed** (`car`, `bike`, `boat`, `heli`).
- `npm run test:mobile`: **Passed** (`boat`, `car`, `bike`, `heli`).
- `npm run test:map`: **Passed** (wheel zoom, mouse drag, fit city, pinch zoom, waypoint alignment/clearing).
- `npm run test:fleet`: **Passed** (`cruiser`, `helicopter`, `boat`).
- `npm run test:skyline`: **Passed**.
- `npm run test:chase`: **Passed** (all 12 viewport/vehicle combinations).
- `npm audit`: **0 vulnerabilities**.

## 4. Performance Benchmarks

> Note: Browser frame timings below were measured under **SwiftShader software WebGL** in headless Microsoft Edge; hardware-accelerated GPUs will run substantially faster. Node.js simulation benchmarks measure pure JS/simulation throughput.

| Workload | Baseline | After Phase 11 | Delta |
| --- | --- | --- | --- |
| Node.js sim: 2400 driving ticks | 371.60 ms (154.83 µs/tick) | 342.76 ms (142.82 µs/tick) | -7.8% |
| Node.js sim: 1200 4-star pursuit ticks | 179.02 ms (149.18 µs/tick) | 174.39 ms (145.33 µs/tick) | -2.6% |
| Node.js sim: 100 `officerRoute` calls | 0.42 ms | 0.34 ms | -19.0% |
| Desktop (`1280×720`, DPR 1, SwiftShader) avg frame | 136.81 ms (p95: 151.70 ms) | 114.44 ms (p95: 139.60 ms) | -16.4% |
| Mobile (`390×844`, DPR 3, SwiftShader) backing pixels | 1,316,640 (`780×1688`) | 740,610 (`585×1266`) | -43.7% |
| Mobile (`390×844`, DPR 3, SwiftShader) avg frame | 134.68 ms (p95: 151.70 ms) | 87.17 ms (p95: 103.10 ms) | -35.3% |

## 5. Soak & Resource Stability

- **Simulated Node.js Soak (36,000 fixed ticks = 5 minutes simulated time)**: Completed in `3232 ms`; `traffic: 24`, `people: 80`, `patrols: 1` (zero entity accumulation); heap `7.66–11.13 MB`; save/reload round-trip verified.
- **Real-Time Browser Soak (20 seconds in Edge, SwiftShader WebGL, driving + steering + exit/re-entry + pause/resume)**: Zero page errors; DOM nodes constant at `127`; WebGL buffers capped at `144` after initial scene warm-up; active Web Audio oscillators constant at `4` (`oscCreated - oscEnded = 4` across all samples); JS heap `13.61–16.45 MB`.

## 6. Cross-Browser Compatibility & Remaining Limitations

- **Microsoft Edge (`159.0.4402.55`)**: Full `npm run test:all` and 20 s real-time soak passed against `file://` and local HTTP.
- **Chromium (`160.0.8195.19`)**: Verified `docs/index.html` over local HTTP across desktop (`1280×720`), mobile portrait (`390×844`), and landscape (`844×390`) with 2 active siren oscillators and 0 errors.
- **Firefox (`162.0`) & WebKit (`27.2`)**: Verified startup, WebGL rendering, keyboard driving, vehicle exit/re-entry (`F`), and mobile viewport resize over local HTTP with 0 errors.
- **Remaining Limitations**: Requires WebGL and `localStorage` (graceful error/fallback notices are shown if unavailable). Custom GitHub Actions CI triggers remain manual (`workflow_dispatch`) pending release authorization.
