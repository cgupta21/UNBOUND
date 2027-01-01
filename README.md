[![UNBOUND — No rules. No limits. Your world.](assets/social-preview.png)](https://cgupta21.github.io/UNBOUND/)

# UNBOUND

**v1.1.0** · [Download the game](https://github.com/cgupta21/UNBOUND/releases/tag/v1.1.0) · [Changelog](CHANGELOG.md)

**[Play in your browser](https://cgupta21.github.io/UNBOUND/)** · [Screenshots](#screenshots) · [Controls](#controls) · [Play offline](#play-offline) · [Development](#development)

Cruise down Ocean Drive at sunset, take a speedboat past Coral Beach or watch the lights come on in Skyline Heights from a helicopter. UNBOUND is a single-player, open-world game that runs in one HTML file.

In **v1.1.0**, start on foot at Coral Beach, sprint down the sand and jump into the sea. Swim to a boat or head back to shore. Marine patrols can follow you into the water.

## Your first drive

Choose **New Game** and pick **Sunset Drive** for the skyline, **Start on Foot** for the beach or **Ocean Drive** for a car near the Palma Hotel.

For a first job, start on **Ocean Drive**. Press **J** and accept **Last fare to the club**. Stop at the hotel marker and press **E** to pick up Sol. Drive her to Ocean Club in the same car and press **E** at the drop-off to earn **$180**.

When you return, **Continue Game** resumes your save. **Choose Start** lets you change how you start while keeping your progress. It updates the same save slot.

## Around the city

- **Explore on foot or by vehicle.** Walk into shops, ride a motorcycle through traffic, fly above the towers or follow the shore by boat. Set a waypoint on the city map.
- **Take on ten jobs.** Meet locals inside the hotel and shops, deliver records, salvage equipment from an offshore buoy or race through four gates in 90 seconds.
- **Build a collection.** Find five hidden film rolls, keep the vehicles you acquire and spend your earnings on a respray at Palma Auto.
- **Watch your wanted level.** Pursuits escalate across six stars. Police can follow on foot, set up roadblocks and pursue you by air or water.

## Screenshots

| Title screen                                                                                                                         | Sprinting on Coral Beach                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| [![New Game, Settings and Controls over Ocean Drive at sunset](assets/screenshots/landing.jpg)](assets/screenshots/landing.jpg)      | [![Sprinting along the sand at sunset near Ocean Club](assets/screenshots/coastal-world.jpg)](assets/screenshots/coastal-world.jpg)                 |
| **Jumping at sunset**                                                                                                                | **Swimming off Coral Beach**                                                                                                                        |
| [![Player mid-jump beside the beach umbrellas](assets/screenshots/jump.jpg)](assets/screenshots/jump.jpg)                            | [![Swimming parallel to the beach with the skyline ahead](assets/screenshots/swimming.jpg)](assets/screenshots/swimming.jpg)                        |
| **Driving through Palma District**                                                                                                   | **Motorcycle in Skyline Heights**                                                                                                                   |
| [![A coral car heading toward the sunset on a palm-lined boulevard](assets/screenshots/driving.jpg)](assets/screenshots/driving.jpg) | [![A motorcycle headlight illuminating the road between high-rises at night](assets/screenshots/motorcycle.jpg)](assets/screenshots/motorcycle.jpg) |
| **Helicopter above the coast**                                                                                                       | **Speedboat off Coral Beach**                                                                                                                       |
| [![Helicopter flying over the beachfront helipad at dusk](assets/screenshots/helicopter.jpg)](assets/screenshots/helicopter.jpg)     | [![Pink speedboat following the shoreline in the evening sun](assets/screenshots/speedboat.jpg)](assets/screenshots/speedboat.jpg)                  |
| **Six-star police pursuit**                                                                                                          | **Last fare to the club**                                                                                                                           |
| [![Approaching a police roadblock outside Ocean Club](assets/screenshots/police-pursuit.jpg)](assets/screenshots/police-pursuit.jpg) | [![The passenger pickup marker outside the Palma Hotel with Sol waiting](assets/screenshots/missions.jpg)](assets/screenshots/missions.jpg)         |

## Controls

| Action                                     | Keyboard                |
| ------------------------------------------ | ----------------------- |
| Walk, swim, accelerate, reverse or steer   | `W A S D` or arrow keys |
| Jump on foot                               | `Space`                 |
| Sprint or swim faster                      | `Shift`                 |
| Look left or right on foot                 | `Q` / `R`               |
| Board or exit a vehicle                    | `F` or `Enter`          |
| Brake in a car, motorcycle or boat         | `Space`                 |
| Climb or descend in a helicopter           | `Space` / `C`           |
| Talk, enter a building, collect or deliver | `E`                     |
| Toggle headlights                          | `L`                     |
| City map, jobs or controls                 | `M` / `J` / `H`         |
| Pause or resume                            | `Esc`                   |

**Mouse.** Drag the street view to look around on foot. In a vehicle, drag left or right to steer. Release to center the steering. Keyboard input takes priority.

**Touch.** Drag the joystick to move or steer. Tap **Jump** on foot and hold **Sprint** to run. In the water, hold **Fast** to swim faster. Use **Board** and **Exit** to switch between swimming and boating. In a helicopter, hold **Climb** to take off and **Lower** to land before exiting. Tap the minimap to open the city map.

**Swimming.** Walk or jump into the sea from Coral Beach. Steer toward the sand to walk out again. Hold **Shift** to swim faster. Press **F** or **Enter** near a boat to board it. Stop offshore and use the same key to get out where there is space to swim.

## Play offline

Download [UNBOUND.html](https://github.com/cgupta21/UNBOUND/releases/download/v1.1.0/UNBOUND.html) and open it in a WebGL-capable browser. The file contains the entire game. You can check it against the [SHA-256 checksum](https://github.com/cgupta21/UNBOUND/releases/download/v1.1.0/UNBOUND.html.sha256).

**Saves stay in your browser.** Use the same profile and address to continue. The hosted game and a downloaded copy have separate storage. Local file storage varies by browser. Clearing site data removes progress, and blocking storage can prevent saving. Play in one tab at a time to avoid conflicting saves.

**Upgrading from v1.0.0.** Use **Continue Game** in the same browser profile. For offline play, keep the same file name and location. A save made mid-jump resumes on the ground. A swimmer resumes in the water in v1.1.0 and on shore in [v1.0.0](https://github.com/cgupta21/UNBOUND/releases/tag/v1.0.0). Saving again in v1.0.0 keeps the shore position.

## Browser compatibility

The v1.1.0 standalone game passed Playwright checks on Windows with networking disabled.

| Browser or engine      | Gameplay and save check | Web Audio API             |
| ---------------------- | ----------------------- | ------------------------- |
| Chromium 160           | Passed                  | Available                 |
| Firefox 162            | Passed                  | Available                 |
| Playwright WebKit 27.2 | Passed                  | Unavailable in this build |

Each engine passed checks for jumping, swimming, boarding a speedboat, marine pursuit, arrest, release and save compatibility with v1.0.0. Touch fullscreen was unavailable in the tested WebKit build.

### Known limitations

- WebGL is required. Software rendering and large fleets of acquired vehicles can reduce frame rates.
- Touch controls have been tested in emulation. Physical phones, tablets and Apple Safari remain unverified.
- Police navigation limits the work spent searching for a route. Officers can miss a path through unusually dense arrangements of vehicles.

## Development

v1.1.0 is the final planned release. Active development has ended. The source and build instructions remain available for local use.

Use Node.js 22 and npm from the repository root. The game has no runtime dependencies. Playwright and Prettier are development tools.

```sh
npm ci
npm run build
npm test
npm run format:check
```

Edit [src/](src/) and rebuild before testing browser changes. [build.cjs](build.cjs) inlines the CSS and JavaScript into [the page template](src/page.html) and writes identical copies to [UNBOUND.html](UNBOUND.html) and [docs/index.html](docs/index.html).

### Architecture

| Layer              | How it works                                                                                                                                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Simulation         | [The main loop](src/app.js) advances [the world](src/world.js) in fixed 1/120-second steps. [Vehicles](src/vehicles.js), [traffic and pedestrians](src/npc.js), [missions](src/missions.js) and [police](src/police.js) share the same world state. |
| Character movement | [Motion](src/motion.js) handles jumping, landing and swimming. The [player renderer](src/rendering/player.js) animates the character from that movement state.                                                                                      |
| Geometry           | [City data](src/environment.js) defines roads, buildings, interiors and docks. [Collision](src/collision.js) and [placement](src/placement.js) handle clearance and movement.                                                                       |
| Graphics and sound | [The renderer](src/render.js) combines [procedural WebGL geometry, cameras and lighting](src/rendering/). [Web Audio](src/audio.js) produces engine, rotor and siren sounds.                                                                        |
| Player interface   | [Input](src/input.js) handles keyboard, mouse and touch. The [HUD and menus](src/ui.js), [map](src/map.js) and [local saves](src/save.js) use the current game state.                                                                               |

### Browser tests

`npm test` runs the simulation tests. `npm run test:all` runs them plus the desktop, mouse, mobile, map, fleet, skyline and chase suites. Local browser tests default to Microsoft Edge. To use Chromium instead, run `npx playwright install chromium`, then use the command for your shell.

```sh
# macOS or Linux
UNBOUND_BROWSER=chromium npm run test:all
```

```powershell
# Windows PowerShell
$env:UNBOUND_BROWSER = 'chromium'
npm run test:all
```

GitHub Pages serves [docs/](docs/) from `main`. The [CI workflow](.github/workflows/ci.yml) runs by manual dispatch.

For the movement checks across Chromium, Firefox and WebKit, run `npx playwright install chromium firefox webkit` followed by `npm run test:movement`.
