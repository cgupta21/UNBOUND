// Also evaluated against the live game by the browser runner.
module.exports = function invariants(
  g = window.qa,
  collision = PCCollision,
  checkParked = false,
  progress
) {
  const issues = [];
  const fail = (why, a, b) => issues.push([why, a?.id, b?.id, a?.x, a?.z, b?.x, b?.z]);
  const close = (a, b) => Math.abs(a.x - b.x) < 6 && Math.abs(a.z - b.z) < 6;
  const ground = v => !(v.heli && v.alt >= 3);
  const moving = [...g.traffic, ...g.marine];
  const all = [...moving, ...g.cars];
  if (g.harborBoat) all.push(g.harborBoat);
  for (const o of [...all, ...g.people, g.player, g.air, g.officer]) {
    if (!o) continue;
    if (![o.x, o.z, o.h, o.speed ?? 0, o.alt ?? 0].every(Number.isFinite)) fail('nonfinite', o);
    if (o.x < -131 || o.x > 420 || o.z < -216 || o.z > 148) fail('outside', o);
  }
  if (
    g.player.car !== null &&
    (!g.vehicle ||
      g.vehicle.x !== g.player.x ||
      g.vehicle.z !== g.player.z ||
      g.vehicle.h !== g.player.h)
  )
    fail('player link');
  if (
    (g.busted && (g.vehicle || g.alert || g.job)) ||
    (!g.alert && (g.air || g.marine.length || g.officer))
  )
    fail('reset');
  if (g.alert && (!Number.isInteger(g.alert.level) || g.alert.level < 1 || g.alert.level > 6))
    fail('wanted');
  if (g.patrols.some(c => !g.traffic.includes(c)) || new Set(g.traffic).size !== g.traffic.length)
    fail('responder link');
  for (const group of [g.traffic, g.people, g.marine, g.patrols]) {
    if (new Set(group.map(o => o.id)).size !== group.length) fail('duplicate id');
  }
  if (g.alert && (!g.officer || g.patrols.length !== g.alert.level)) fail('missing response');
  if (g.patrols.some(c => c.patrol !== true || c.bike || c.boat || c.heli)) fail('patrol type');
  if (
    g.alert?.level >= 4 &&
    (g.air?.id !== 801 || !Number.isFinite(g.air.alt) || g.air.alt <= 0 || all.includes(g.air))
  )
    fail('missing air');
  // Keep progress across route replans, but only for a continuously visible,
  // stationary ground target. Pass a fresh tracker for each game instance.
  if (progress) {
    const p = g.player;
    const eligible =
      g.alert?.seen &&
      !g.inside &&
      !g.swimming &&
      !g.vehicle?.boat &&
      !(g.vehicle?.alt >= 3) &&
      g.officer;
    const gap = eligible ? Math.hypot(g.officer.x - p.x, g.officer.z - p.z) : Infinity;
    // On a long detour the straight-line gap can increase for many seconds.
    // Measure the remaining polyline independently, keeping its low-water
    // mark across replans so repeated loops don't buy more time.
    const nav = eligible && g.officer.nav;
    const route = nav?.complete && nav.route;
    const remaining =
      route?.length && Math.hypot(route.at(-1).x - p.x, route.at(-1).z - p.z) <= 1.8
        ? route.reduce((sum, q, i) => {
            const prev = route[i - 1] || g.officer;
            return sum + Math.hypot(prev.x - q.x, prev.z - q.z);
          }, 0)
        : Infinity;
    if (
      !eligible ||
      progress.alert !== g.alert ||
      Math.hypot(p.x - progress.x, p.z - progress.z) > 1 ||
      g.alert.stopped > 0
    )
      Object.assign(progress, {
        alert: g.alert,
        x: p.x,
        z: p.z,
        time: g.time,
        best: gap,
        remaining,
      });
    else if (
      gap < progress.best - 0.5 ||
      (Number.isFinite(progress.remaining) && remaining < progress.remaining - 0.5)
    ) {
      progress.time = g.time;
      progress.best = Math.min(progress.best, gap);
      progress.remaining = Math.min(progress.remaining, remaining);
    } else if (g.time - progress.time >= 12) fail('pursuit deadlock');
    if (progress.remaining === Infinity) progress.remaining = remaining;
  }
  const solids =
    typeof PCEnv !== 'undefined' ? PCEnv.solids : require('../src/environment.js').solids;
  const placement =
    typeof PCPlacement !== 'undefined' ? PCPlacement : require('../src/placement.js');
  if (g.officer && !collision.allowed(g.officer, 0.32, solids)) fail('static officer', g.officer);
  const motion = typeof PCMotion !== 'undefined' ? PCMotion : require('../src/motion.js');
  if (
    !g.vehicle &&
    !g.inside &&
    !collision.allowed(g.player, 0.4, solids) &&
    !motion.coast(g.player.x, g.player.z)
  )
    fail('static player', g.player);
  if (
    !Number.isFinite(g.motion.height + g.motion.vy) ||
    g.motion.height < 0 ||
    (!g.motion.air && (g.motion.height !== 0 || g.motion.vy !== 0)) ||
    (g.motion.air && (g.vehicle || g.busted || g.swimming))
  )
    fail('vertical motion', g.player);
  if (g.job?.id === 'fare' && g.job.stage === 1) {
    const c = g.cars[g.job.passengerCar];
    if (!c || c.boat || c.heli || g.sol.state !== 'riding') fail('fare link');
  }
  for (let i = 0; i < g.cars.length; i++) if (g.cars[i].id !== i) fail('id', g.cars[i]);
  for (let i = 0; i < all.length; i++) {
    const a = all[i];
    if (!ground(a)) continue;
    if (
      !g.vehicle &&
      !g.inside &&
      close(a, g.player) &&
      collision.hullGap(g.player, a) < 0.4 - 1e-6
    )
      fail('foot', a, g.player);
    if (g.officer && close(a, g.officer) && collision.hullGap(g.officer, a) < 0.32 - 1e-6)
      fail('officer', a, g.officer);
    if (checkParked || i < moving.length || a === g.vehicle) {
      if (!a.boat && !collision.clearHull(a, solids)) fail('static hull', a);
      if (a.heli && placement.landingFloor(g, a, a.x, a.z) > a.alt) fail('unsafe landing', a);
    }
    for (const n of g.people)
      if (n.state !== 'riding' && close(a, n) && collision.hullGap(n, a) < 0.32 - 1e-6)
        fail('pedestrian', a, n);
    if (!checkParked && i >= moving.length && a !== g.vehicle) continue;
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j];
      if (ground(b) && close(a, b) && collision.vehicleGap(a, b) < -1e-6) fail('overlap', a, b);
    }
  }
  if (!checkParked && g.vehicle && ground(g.vehicle))
    for (const o of g.cars)
      if (
        o !== g.vehicle &&
        ground(o) &&
        close(o, g.vehicle) &&
        collision.vehicleGap(g.vehicle, o) < -1e-6
      )
        fail('player hull', g.vehicle, o);
  return issues;
};
