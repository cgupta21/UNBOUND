# UNBOUND final release verification

**Release decision — READY WITH LIMITATIONS**

The owner approved publication of the verified release. It contains the ten product or build fixes and two harness corrections from the independent audit, plus the entity scalability changes below. The earlier deployed baseline and its results are documented in the previous audit.

## Targeted release gate

The final integration gate ran the complete npm regression suite once. **45 passed, 0 failed, 0 skipped** across 38 world cases and all seven browser scripts. This preserves the original 43 passing checks and adds two world regressions. The two-tab check is a subcase of the existing browser script.

Both final HTML editions are byte-identical and contain **205,897 bytes**. SHA-256 is **6130ff59682be70896d4e4f0b4d3eb44b14735b4a4335d0c64e5123024a3549c**. Formatting, syntax, and generated bundle checks passed. GitHub Actions is manual-only.

### Entity scalability

A CPU profile of the documented takeover fixture concentrated work in pedestrian avoidance, distance calculations, and traffic updates. Owned vehicle searches now share a per-step spatial index. The occupied vehicle is read at its live position, including when it crosses a cell boundary. Results preserve fleet-ID order for collision resolution and pedestrian avoidance. Exact collision, distance, and passing rules still run on the candidates. The bounded traffic population keeps its sequential position updates, including police vehicles and roadblocks. The regular ambient cast, traffic, and mission actors keep their normal simulation cadence.

Displaced drivers keep their protests and remain eligible for nearby interactions. They can retire after eight simulated seconds when at least 180 m from the player and outside an active crossing. Their rendering range uses the same boundary. IDs remain unique after retirement, and the retirement path leaves the acquired vehicles and save records intact. Two world regressions cover indexed versus linear contact results, the moving vehicle, driver retirement, and ownership after reload.

The benchmark alternated the verified pre-remediation source and the final candidate three times in one Node process, with no browser suites or soak running concurrently. Each fixture warmed up for 1,200 ticks and was then timed for another 1,200 ticks at 120 Hz. Normal gameplay drove the stock car. The stress case reproduced 100 successful takeovers using the same lane positions as the original fixture. Compared normal saves, pedestrian state, and traffic state matched byte for byte after serialization in all three pairs.

| Median per 1,200 ticks   | Previous verified tree | Final candidate | Reduction |
| ------------------------ | ---------------------: | --------------: | --------: |
| Normal driving wall time |               224.4 ms |        183.7 ms |     18.1% |
| Normal driving CPU time  |                 281 ms |          234 ms |     16.7% |
| 100-takeover wall time   |             1,400.0 ms |        432.4 ms |     69.1% |
| 100-takeover CPU time    |               1,406 ms |          422 ms |     70.0% |

The stress fixture started with 110 vehicles and 180 pedestrians in both versions. The candidate ended with 137 pedestrians, 24 traffic units, and all 110 vehicles. The 11,627-byte stress save restored all vehicles in both versions. A separate paired comparison with the same index and driver retirement disabled measured 710.8 ms without retirement and 469.9 ms with it. Those timings come from a separate run.

### Concurrent saves

The same-origin browser regression uses two real HTTP tabs. The older tab preserves the writer's vinyl contract when it tries to save from pause and again when it navigates away. The existing standalone file recovery tests still exercise synchronous LocalStorage saves.

Web Locks can serialize participating writers. In the targeted Chrome 158 probe, the API granted a lock on a local file and the loopback HTTP page. The HTTP probe also showed that acquisition was asynchronous. During a contended navigation, a synchronous pagehide marker survived, while the write waiting for the lock was discarded with the old document. A synchronous unload fallback outside the lock would leave overlapping writers possible. A longer-lived ownership protocol or a storage migration would change save and tab lifecycle behavior. The release candidate keeps the existing stale-snapshot guard and synchronous offline writes. Two simultaneous writers that both see the same stored value can still race. [Web Locks specification](https://w3c.github.io/web-locks/) · [LocalStorage browser and file-origin behavior](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)

### Remaining limits and release contents

Large fleets still cost work to index, render, and persist. Drivers who remain near the player or are crossing can remain active. No acquired vehicle is capped or removed. The prior four-browser matrix and real-time soak are retained below as evidence for the earlier verified build. The targeted gate re-exercised the affected gameplay, browser controls, saving, and WebGL recovery through the existing suites. Physical mobile hardware and Safari remain outside the verified scope.

The release change set contains 24 files.

- Bundles and build — UNBOUND.html, docs/index.html, build.cjs.
- Application and simulation — src/app.js, src/audio.js, src/collision.js, src/input.js, src/missions.js, src/npc.js, src/police.js, src/render.js, src/save.js, src/ui.js, src/vehicles.js, src/world.js.
- Regression and measurement scripts — tests/browser.cjs, tests/chase-layout.cjs, tests/entity-performance.cjs, tests/fleet.cjs, tests/performance.cjs, tests/soak.cjs, tests/world.test.cjs.
- Release documentation — README.md and docs/VERIFICATION.md.

Run node tests/entity-performance.cjs for three current samples. Pass the path to a pre-change src directory to alternate two versions. This workspace retains the verified comparison tree at node_modules/.unbound-audit/scalability-before/src and the final samples in entity-final.jsonl in the audit directory. The standalone rendering benchmark and real-time soak harness are retained.

## Previous independent production audit

**Published baseline decision — NOT READY FOR RELEASE**

Audit date is 14 December 2026 (IST). GitHub Pages served the requested main commit, 306a2d2c33c1c967b3a06967f82cf36ef65a3425. The release passed live smoke checks, but it failed to rebuild graphics after a genuine WebGL context restore. A stale tab could also overwrite newer progress. The fixes and regenerated bundles are in the local working tree. [Release commit](https://github.com/cgupta21/UNBOUND/commit/306a2d2c33c1c967b3a06967f82cf36ef65a3425) · [GitHub Pages](https://cgupta21.github.io/UNBOUND/)

### Scope

Reviewed **40 release files**. This includes all 21 source files, eight original test scripts, the build script, six dependency, formatting, Git and CI files, two Markdown documents, and both generated HTML outputs. Also reviewed the two measurement scripts added to the working tree. The audit used Windows, Node.js 26.13.1, npm 11.20.0, and Playwright 1.66.0.

Traced CommonJS imports and their equivalent classic-script order in the HTML. The simulation dependency graph is acyclic. Inspected game state transitions, input and visibility listeners, map pointer capture and observer lifetime, WebGL buffers and attribute binding, audio node lifetime, and save ordering during pause, navigation, and reload. The checked-in workflow triggers only by manual dispatch. No workflow or deployment was started.

### Findings and changes

Remediated ten product or build issues and two test harness defects. The release's hotel-exit timeout and the acquisition-heavy resource limit remain separate findings.

| Severity      | Finding                                                                                                                                             | Disposition                                                                                                                                                                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Critical      | No Critical finding identified.                                                                                                                     | Scope was the checked-in code, dependencies, and tested browsers.                                                                                                                                                                                                                                               |
| High          | Restored GPU contexts reused invalid resources.                                                                                                     | A hardware Chrome probe got a genuine restore event. The release returned WebGL error 1282 and retained the interruption overlay. The candidate rebuilt the scene, cleared the overlay, returned error 0, and resumed movement. Covered by the browser suite.                                                   |
| High          | A stale tab could overwrite newer saved progress.                                                                                                   | Saves compare the stored snapshot against the last one that this page read or wrote. A stale writer preserves the newer save and reports the conflict. A browser regression and a two-tab HTTP probe both verified preservation of the newer contract.                                                          |
| Medium        | Corrupt saves could coerce vehicle fields, shift player and passenger vehicle references, duplicate marine IDs, or extend the rally timer.          | Recovery requires numeric helicopter coordinates, maps saved slots to restored vehicles, validates numeric style and pursuit values, assigns distinct marine IDs, and caps the timer at 90 seconds. Two new world regressions cover this.                                                                       |
| Medium        | A failed storage write could repeat every animation frame while the dirty flag remained set.                                                        | Background retries follow the existing autosave interval. Explicit saves still attempt a write. A successful write restores the save indicator. Covered by the browser suite.                                                                                                                                   |
| Medium        | Releasing one of two held keys bound to the same action canceled both. Game shortcuts intercepted keyboard activation of the arrest release button. | Input tracks physical keys. The arrest dialog focuses its release button and preserves native activation. Browser regressions cover W plus Up Arrow and Enter to leave arrest.                                                                                                                                  |
| Medium        | Repeated takeovers grow the parked fleet and displaced pedestrian population.                                                                       | A 100-takeover stress fixture grew cars from 10 to 110 and people from 80 to 180, with active traffic still at 24. Reload restored 80 people and retained 110 cars. The working tree preserves existing acquired-vehicle progression. Very long acquisition-heavy sessions still need a resource policy.        |
| Medium        | The chase harness stacked competing save fixtures. The fleet screenshot hook used obsolete camera variables.                                        | Chase now isolates each vehicle and asserts six stars, vehicle state, layout, and map opening. Fleet asserts that the moving subject projects to the frame center. The release desktop hotel-exit timeout passed in an isolated replay and in the candidate suite. Its baseline root cause was not established. |
| Low           | Rejected Web Audio operations could leave a stale label or generate an unhandled promise rejection.                                                 | The latest toggle reconciles failure with AudioContext state. The desktop suite verified a running audio context, two independent patrol siren oscillators, and recovery from a rejected suspend request.                                                                                                       |
| Low           | The shop could charge for a helicopter with a fixed finish. A repainted cruiser could still render black.                                           | The shop accepts road vehicles. An acquired cruiser renders a valid selected paint with its interceptor trim. The economy regression verifies that a helicopter is refused without a charge. A pixel comparison verified that two valid cruiser paints render differently on the candidate.                     |
| Low           | Missing or repeated template markers could silently yield a broken build.                                                                           | The build now requires exactly one occurrence of each marker. Both negative fixtures failed before writing a bundle.                                                                                                                                                                                            |
| Informational | Factory reset depends on browser data controls.                                                                                                     | Verified return to title, removal of the save key in a disposable profile, malformed JSON recovery, and fresh beach spawn. There is no dedicated in-game factory reset.                                                                                                                                         |

### Automated regression and gameplay

A Node test is counted from its runner. Each browser script is counted once because it is a standalone Playwright script without a per-case reporter. Assertions, browser profiles, benchmarks, diagnostic reruns, and the soak have separate counts.

| Primary audit pass                                         | Executed | Passed | Failed | Skipped |
| ---------------------------------------------------------- | -------: | -----: | -----: | ------: |
| Release snapshot, 34 world cases and seven browser scripts |       41 |     39 |      2 |       0 |
| Working tree, 36 world cases and seven browser scripts     |       43 |     43 |      0 |       0 |
| Combined                                                   |       84 |     82 |      2 |       0 |

The release failures were the desktop post-reload hotel exit wait and the chase-layout map-open wait. Mouse, mobile, map, fleet, and skyline passed on the release snapshot. The candidate passed **test:world**, **test:browser**, **test:mouse**, **test:mobile**, **test:map**, **test:fleet**, **test:skyline**, and **test:chase**. An intermediate recovery test was interrupted while waiting for an immediate restore request. The final regression schedules restoration after the loss event and sets an explicit timeout.

- Verified on-foot movement, sprint and world bounds. A one-second world probe moved 3.50 m walking and 6.20 m sprinting. Browser checks covered keyboard aliases, mouse steering and neutral return, touch joystick and held buttons, blur, pause, and focus transitions.
- Verified cars, motorcycles, speedboats, police launches, and helicopters. Checks covered entry, exit and takeover, acceleration, steering priority, braking, reversing away from obstacles, land and sea bounds, flight, landing, and reload. Airborne exit is blocked.
- Verified traffic circulation, signals, pedestrian contact, witness and line-of-sight cases, all six pursuit tiers, roadblocks, air and marine units, fines, arrest, search, escape, and stepwise wanted-level reduction. Vehicle contact returned the struck traffic record and a high-speed impact triggered a pursuit. Fleet assertions verify that support units move and that their screenshot fixtures frame the subject.
- Verified all ten contracts, five interiors, five collectibles, rewards, handoffs, passenger vehicle identity, job abandonment, rally order and expiry, and persistence. World tests use direct placement for some mission stages. Browser tests exercise the regular UI paths.
- Verified map, minimap, pan, zoom, pinch, waypoint placement and clearing, headlights, HUD, dialogs, reset, and browser save/continue. Audio tests inspected Web Audio state, distinct police siren oscillators, and node lifetime. Physical speaker quality was outside the run.

### Compatibility and production

The exact candidate passed **16 of 16** browser profile checks. Each engine ran desktop file and HTTP smoke, 390 × 740 touch portrait over HTTP, and 740 × 390 touch landscape from an offline file. The file contexts had networking disabled. The checks waited for WebGL, drove with keyboard and mouse on desktop, used touch controls to exit a vehicle, opened the map, and verified Continue after reload.

| Browser                           | Observed graphics path and result      |
| --------------------------------- | -------------------------------------- |
| Playwright Chromium 160.0.8195.19 | SwiftShader, 4/4                       |
| Microsoft Edge 159.0.4402.55      | SwiftShader, 4/4                       |
| Playwright Firefox 162.0          | ANGLE/D3D11 reported by Firefox, 4/4   |
| Playwright WebKit 27.2 on Windows | Reported renderer label Apple GPU, 4/4 |

Edge and Firefox initially exited under the launch sandbox. Both completed the exact-candidate matrix in isolated Playwright profiles outside that launch restriction. Touch was emulated. Windows WebKit coverage does not establish Safari or physical iOS or Android compatibility. Dedicated Chromium tests exercised multiple concurrent touch pointers for driving and map gestures.

GitHub Pages returned HTTP 200 and **199,674 bytes**. Its SHA-256, **1e246c3706e045cf0f8e94700e0d5ba7fd41abb6c4a8d96b937226bd4b38fac7**, matched both original bundles and the Git blob at the requested commit. Hardware Chrome 158.0.8127.108 on the Radeon 740M passed desktop keyboard and mouse smoke and emulated touch portrait smoke against Pages. The byte-identical offline release also passed desktop smoke. The **202,264-byte** candidate bundles match each other at SHA-256 **a02bdc2a43307b6ddf9828c0eea9a1ad1deb7d4d1783a7f338b6a8751a76eaf2**. [Live Pages](https://cgupta21.github.io/UNBOUND/)

### Performance

The performance script seeds 100,000 collision queries, verifies every result against a linear reference, takes seven alternating time samples, and runs five seconds of warmup and 20 seconds of real browser time per rendering backend at 900 × 600 and DPR 1. Summed CPU-seconds can exceed elapsed wall time on a multicore host.

| Measurement                  | Observed result                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spatial solid grid           | Zero mismatches at five radii. Initial median times were 8.0 ms grid and 43.8 ms linear. The exact-candidate rerun under concurrent browser and acquisition stress load measured 66.2 ms and 126.3 ms.                                                                                                                                        |
| Buffer and geometry cache    | Two consecutive draws of one buffer used four attribute pointer calls total. A draw after the sky reset raised the count to eight. The same key built one model. The next identical warm frame uploaded zero buffers.                                                                                                                         |
| Camera and culling           | The camera reused eye, right, up, and forward vectors. A fixed outdoor scene issued 53 draws with culling and 313 with visibility checks bypassed. WebGL returned error 0.                                                                                                                                                                    |
| HUD and mobile DPR           | Zero mutations to five stable HUD fields during each benchmark. DPR 3 resolved to a 585 × 1110 canvas at 390 × 740 CSS pixels and 1110 × 585 at 740 × 390.                                                                                                                                                                                    |
| Hardware, exact candidate    | 2,167 frames in 20.02 s. p50 6.1 ms, p95 18.3 ms, 13.0 aggregate browser CPU-s. JS heap samples were 31.7 and 14.7 MiB.                                                                                                                                                                                                                       |
| SwiftShader, exact candidate | 148 frames in 20.19 s. p50 133.4 ms, p95 182.0 ms, 115.5 aggregate browser CPU-s. JS heap samples were 15.5 and 12.0 MiB.                                                                                                                                                                                                                     |
| Fixed timestep               | The soaks observed 1/120 s steps. In the lighter initial benchmark each renderer advanced 20.008 simulation seconds in about 20 wall seconds. The busier exact-candidate render runs advanced 18.83 s on hardware and 17.17 s on SwiftShader. The main loop caps a delayed frame at 120 ms, which drops elapsed time during sustained stalls. |

Lower-contention initial measurements were 6.1/6.2 ms hardware p50/p95 and 97.1/115.2 ms SwiftShader p50/p95. These results describe the tested headless Windows host and workload. The 100-takeover fixture increased serialized save size from 850 to 11,627 bytes and took 40.7 s for 1,200 ticks against 1.9 s for the stock fixture under concurrent load. This single diagnostic is evidence of scaling in the fixture, rather than an isolated performance target.

### Real-time reliability

The release and exact-candidate soaks used native requestAnimationFrame. The driver issued real keyboard input, entered and exited vehicles repeatedly, paused, moved focus to another tab, and reloaded mid-run. The candidate also used seeded offshore and airborne pursuit situations. Timings used an independent monotonic wall clock.

| Metric                          | Release in Chrome with SwiftShader                                                                                                            | Exact candidate in Chrome with Radeon 740M                                                                                                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Play window                     | 900.48 s, followed by context probe                                                                                                           | 904.99 s of real elapsed time. Context probe complete at 906.20 s.                                                                                                                                  |
| Reload and vehicle interactions | Reload completed at 441.59 s. 64 boards and 64 exits across both pages.                                                                       | Reload completed at 421.54 s and preserved money, vehicle, and job. Recorded 12 boards, 12 exits, two arrests, and 38 blur/focus pairs across both documents.                                       |
| WebGL buffers                   | 117 at startup, 164 immediately before reload, and 124 at finish.                                                                             | 117 buffers and 8.48 MiB uploaded at startup. 199 and 12.82 MiB before reload. 172 and 11.25 MiB at finish, flat from the 662.91 s sample.                                                          |
| Audio oscillators               | 843 started and 839 ended before reload. 1,000 started and 996 ended on the reloaded document by finish.                                      | 993 starts and 988 ends before reload. 1,208 starts and 1,196 ends by finish after reload. At most 13 sampled oscillators in flight.                                                                |
| Entities                        | 80 people, 10 cars, 24 traffic units, and one patrol. No marine units in this ordinary-play run.                                              | Session peaks of 83 people, 16 cars, 29 traffic entities, 6 patrols, and 2 marine units. Counts responded to scripted pursuits, acquisition, arrest, and reload.                                    |
| CPU and memory                  | About 5,729 sampled browser CPU-s, mostly CPU time in the SwiftShader GPU process. JS heap measured 8.4 MiB at startup and 5.6 MiB at finish. | 568.1 sampled browser CPU-s, including 305.6 CPU-s in the GPU process. JS heap ranged from 6.6 to 29.2 MiB and ended at 7.5 MiB. Working set ranged from 550.1 to 767.7 MiB and ended at 561.4 MiB. |
| Context recovery                | The delayed restore probe independently reproduced the release's persistent overlay and invalid GL state.                                     | Genuine restore rebuilt 102 buffers. The error overlay cleared, WebGL returned 0, simulation ticks resumed, and no page errors or crashes were recorded.                                            |

Hardware median frame intervals stayed at 6.1 ms, and per-minute p95 ranged from 6.2 to 12.3 ms. Observed simulation time across both document lifetimes was about 880.3 s on hardware and 789.0 s on SwiftShader, including the effects of pause, reload, and delayed-frame clamping.

Counts reset on document reload. Buffer counts include successful createBuffer calls. They do not include textures or other driver allocations. Heap samples used normal garbage collection. Working-set sums can double-count shared pages.

During 20 one-second samples from the exact-candidate soak, the Windows 3D engine for the Chrome GPU process averaged **46.2%** utilization and peaked at **51.7%**. The process averaged **32.9 MiB dedicated GPU memory** and **121.2 MiB shared GPU memory**. Across the sampled browser processes, the summed working set averaged **710.7 MiB**, ranging from **681.1 to 719.9 MiB** in that window.

### Security, build and remaining limitations

- Traced every innerHTML value, the save parser, and assignments from recovered saves. Markup derives from static templates, internal strings or validated values. Recovery copies selected fields instead of merging arbitrary saved objects. The inputs examined revealed no reachable XSS or prototype-pollution path.
- The standalone release loads no remote game assets or runtime libraries. The tracked scan found no matching credential or private-key patterns. The npm advisory query returned zero vulnerabilities for the three locked development packages, including the transitive package. The runtime npm dependency tree is empty.
- Final checks covered formatting, JavaScript syntax, deterministic build output, byte-for-byte bundle synchronization, dependency audit, and git diff --check. The workflow remains manual-only. The audit did not commit, push, or deploy.
- Storage remains local to the origin or browser file policy. Private browsing or restricted storage can prevent a write. The stale-tab guard protects an already-changed snapshot. Two writers that observe the same latest value can still race because synchronous LocalStorage offers no compare-and-set operation.
- Very large saved fleets and long-lived displaced drivers can increase main-thread work. Physical mobile thermal behavior, Safari, GPU portability beyond the tested adapters, and listening on physical speakers remain unverified.

### Reproduction

With the existing development dependencies installed:

    npm run build
    npm run format:check
    npm run test:all
    npm audit
    node tests/performance.cjs
    node tests/soak.cjs

Set UNBOUND_BROWSER to chromium for the existing Chromium browser suites. Set PLAYWRIGHT_BROWSERS_PATH to the installed Playwright directory when the default lookup cannot see it. The measurement scripts default to installed Chrome. The benchmark separately requests SwiftShader, and the soak prints the renderer and bundle hash. Run with comparable host load and check the renderer string before comparing metrics.

Raw browser, benchmark, soak, and GPU samples from this workspace are under node_modules/.unbound-audit. Keep a copy before reinstalling dependencies if the raw logs are needed.
