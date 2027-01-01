const PCPolice = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');

  const placement = typeof PCPlacement !== 'undefined' ? PCPlacement : require('./placement.js');
  const { xs, zs, clamp, dist, angle, sea, buildings } = env;

  // --- Police Boat & Harbor Launch Handling ---

  function nearbyPatrolBoat(g) {
    return [...g.marine, ...(g.harborBoat ? [g.harborBoat] : [])]
      .filter(b => dist(b, g.player) < 8)
      .sort((a, b) => dist(a, g.player) - dist(b, g.player))[0];
  }

  function takePoliceBoat(g, unit, makeCar) {
    const old = g.vehicle;
    if (old) old.speed = 0;
    const v = {
      ...makeCar(g.cars.length, unit.x, unit.z, unit.h, '#374f72'),
      boat: true,
      policeBoat: true,
      acquired: true,
      fromHarbor: unit === g.harborBoat,
    };
    if (v.fromHarbor) g.harborBoat = null;
    else g.marine = g.marine.filter(b => b !== unit);
    g.cars.push(v);
    Object.assign(g.player, { x: v.x, z: v.z, h: v.h, car: v.id });
    startPursuit(g, 1, v, makeCar);
    g.notify('Police launch taken', 'Marine patrol alerted.');
    g.dirty = true;
    return true;
  }

  // --- Dispatch & Escalation (Cruisers, Roadblocks, Air & Marine) ---

  function dispatch(g, level, makeCar, origin = g.player) {
    if (!g.patrols.length) return;
    const required = Math.max(1, level);
    while (g.patrols.length > required) {
      const withdrawn = g.patrols.pop();
      g.traffic = g.traffic.filter(c => c !== withdrawn);
    }
    if (!level) {
      // A free-driving responder no longer has a valid civilian lane or turn.
      if (g.patrol.state !== 'road' && g.patrol.state !== 'turn') {
        delete g.patrol.nav;
        if (!g.redeployTraffic(g.patrol)) g.deferTraffic(g.patrol);
      }
      return;
    }
    const localResponse = !g.alert && dist(g.patrol, origin) > 95;
    if (!localResponse && g.patrols.length >= required) return;
    const entries = placement.roads
      .map(road => placement.position(road, 22))
      .map(s => ({ ...s, range: dist(s, origin) }))
      .filter(s => s.range > 48);
    const p = origin,
      heading = p.h ?? g.player.h;
    const vacant = (s, clearance) => placement.vacant(g, s, clearance);
    const findEntry = score => {
      entries.sort((a, b) => score(a) - score(b));
      const free = entries.find(s => vacant(s, 12));
      if (free) return free;
      // Recompute free intervals after each allocation so remaining gaps
      // can accommodate multiple responders on the same road.
      for (const clearance of [7, 4.7]) {
        let best,
          bestScore = Infinity;
        for (const s of placement.openings(g, placement.roads, clearance)) {
          s.range = dist(s, p);
          if (s.range <= 48) continue;
          const cost = score(s);
          if (cost < bestScore) {
            best = s;
            bestScore = cost;
          }
        }
        if (best) return best;
      }
    };
    if (localResponse) {
      // Approach from behind or the side. Reserve head-on interception for roadblocks.
      const score = e =>
        e.range + Math.max(0, (e.x - p.x) * Math.sin(heading) - (e.z - p.z) * Math.cos(heading));
      const spot = findEntry(score);
      if (spot) Object.assign(g.patrol, spot, { speed: 0, yielding: false, state: 'pursuit' });
    }
    while (g.patrols.length < required) {
      const index = g.patrols.length,
        desired = heading + [0, Math.PI / 2, 0, -Math.PI / 2, Math.PI, 0][index];
      const score = e => {
        const direction = Math.atan2(e.x - p.x, p.z - e.z);
        return Math.abs(angle(desired, direction)) * 75 + Math.abs(e.range - 68);
      };
      const spot = findEntry(score);
      if (!spot) break;
      const c = {
        ...makeCar(100 + index, spot.x, spot.z, spot.h, '#455668', 1),
        a: spot.a,
        b: spot.b,
        state: 'pursuit',
        cruise: 10,
        wait: 0,
        patrol: true,
      };
      c.flank = index === 1 ? 1 : index === 3 ? -1 : 0;
      if (index === 2 || index === 5) {
        const alongX = Math.abs(Math.sin(heading)) > Math.abs(Math.cos(heading));
        const routes = entries.filter(e => (alongX ? e.a.z === e.b.z : e.a.x === e.b.x));
        const ahead = {
          x: p.x + Math.sin(heading) * (index === 2 ? 65 : 120),
          z: p.z - Math.cos(heading) * (index === 2 ? 65 : 120),
        };
        routes.sort((a, b) => dist(a, ahead) - dist(b, ahead));
        const laneSpot = routes.find(e => dist(e, p) > 40 && vacant(e, 10)) || spot;
        Object.assign(c, {
          x: laneSpot.x,
          z: laneSpot.z,
          h: laneSpot.h,
          a: laneSpot.a,
          b: laneSpot.b,
          blockHeading: laneSpot.h + Math.PI / 2,
          blockTime: 18,
          state: 'blocking',
        });
      }
      g.traffic.push(c);
      g.patrols.push(c);
    }
  }

  // Plan around moored vessels with turning room for the bow. Keep transient
  // waypoints separate from the serialized positions of responding launches.
  const marineRoutes = new WeakMap();
  function steerLaunch(g, u, goal, dt, speed, moored) {
    const clear = (a, b) =>
      sea(b) &&
      moored.every(o => {
        const clearance = collision.hullGap(a, o);
        return collision.pathHullGap(a, b, o) >= Math.min(2.85, clearance) - 1e-7;
      });
    let next = goal;
    if (!clear(u, goal)) {
      let route = marineRoutes.get(u);
      if (!route || route.until <= g.time || dist(route.goal, goal) > 4) {
        const path = collision.searchRoute(
          u,
          goal,
          3,
          dist,
          clear,
          n => n.gap < 4 && clear(n, goal)
        );
        route = { goal, path, until: g.time + 0.6 };
        marineRoutes.set(u, route);
      }
      if (route.path.length && dist(u, route.path[0]) < 0.1) route.path.shift();
      next = route.path[0];
      if (!next) return;
    } else marineRoutes.delete(u);
    const d = dist(u, next);
    if (d < 0.1) return;
    const step = Math.min(1, (speed * dt) / d);
    const heading = Math.atan2(next.x - u.x, u.z - next.z);
    const candidate = {
      boat: true,
      x: u.x + (next.x - u.x) * step,
      z: u.z + (next.z - u.z) * step,
      h: u.h + clamp(angle(u.h, heading), -3 * dt, 3 * dt),
    };
    const blocked = o =>
      o !== u &&
      dist(candidate, o) < 5.7 &&
      collision.vehicleGap(candidate, o) < Math.min(0, collision.vehicleGap(u, o));
    if (
      !moored.some(blocked) &&
      !g.marine.some(blocked) &&
      (g.vehicle ? !blocked(g.vehicle) : collision.hullGap(g.player, candidate) >= 0.4)
    )
      Object.assign(u, candidate);
  }

  function supportTick(g, dt) {
    const w = g.alert;
    if (!w) {
      g.air = null;
      g.marine.length = 0;
      return;
    }
    const p = w.seen ? g.player : w.origin;
    if (w.level < 4) g.air = null;
    else if (!g.air)
      g.air = {
        x: p.x + (p.x > 392 ? -28 : 28),
        z: p.z + (p.z > 117 ? -31 : 31),
        h: 0,
        alt: 15,
        id: 801,
      };
    const count = g.vehicle?.boat || g.swimming ? (w.level >= 5 ? 2 : 1) : 0;
    const moored = count ? g.cars.filter(c => c.boat && c !== g.vehicle) : [];
    if (count && g.harborBoat) moored.push(g.harborBoat);
    if (g.marine.length > count) g.marine.length = count;
    while (g.marine.length < count) {
      const k = g.marine.length;
      const choices = [
        { x: p.x - 18, z: p.z + 32 },
        { x: p.x - 15, z: p.z - 34 },
        { x: p.x + 18, z: p.z + 30 },
        { x: p.x + 18, z: p.z - 32 },
      ].map(q => ({ x: clamp(q.x, -130, -44), z: clamp(q.z, -211, 141) }));
      const free = q =>
        dist(p, q) > 22 &&
        dist(g.player, q) > 6 &&
        g.marine.every(m => dist(m, q) > 22) &&
        moored.every(o => dist(o, q) > 5.7);
      let q = choices.find(free);
      if (!q) {
        for (let x = -130; x <= -44 && !q; x += 8)
          for (let z = -211; z <= 141; z += 8)
            if (free({ x, z })) {
              q = { x, z };
              break;
            }
        if (!q) break;
      }
      g.marine.push({
        ...q,
        id: g.marine.some(m => m.id === 810) ? 811 : 810,
        h: 0,
        boat: true,
      });
    }
    function follow(u, x, z, speed) {
      const dx = x - u.x,
        dz = z - u.z,
        d = Math.hypot(dx, dz);
      if (d < 0.15) return;
      const step = Math.min(d, speed * dt);
      u.h += clamp(angle(u.h, Math.atan2(dx, -dz)), -dt * 3, dt * 3);
      u.x += (dx * step) / d;
      u.z += (dz * step) / d;
    }
    const target = p;
    if (g.air) {
      const a = g.time * 0.4;
      follow(
        g.air,
        clamp(target.x + Math.cos(a) * 8, -130, 420),
        clamp(target.z + Math.sin(a) * 8, -216, 148),
        12
      );
      let roof = 0;
      for (const b of buildings)
        if (Math.abs(b.x - g.air.x) < b.w / 2 + 9 && Math.abs(b.z - g.air.z) < b.d / 2 + 9)
          roof = Math.max(roof, b.h);
      g.air.alt = Math.max(roof + 3, g.air.alt + clamp(roof + 15 - g.air.alt, -dt * 5, dt * 12));
    }
    g.marine.forEach((u, k) => {
      steerLaunch(
        g,
        u,
        { x: clamp(target.x + (k ? 3 : 0), -130, -44), z: clamp(target.z, -211, 141) },
        dt,
        10 + w.level * 0.7,
        moored
      );
    });
  }

  // --- Line-of-Sight Detection, Wanted Trigger & Pursuit Loop ---

  const cover = env.solids.filter(b => b.h || b.w >= 5);

  function visible(g, c, point, witness = false) {
    if (g.inside) return false;
    const d = dist(c, point),
      air = c === g.air;
    if (d > (air ? 30 : c.boat ? 32 : 38 + (g.alert?.level || 0) * 2)) return false;
    if (
      witness &&
      d > 5 &&
      (point.x - c.x) * Math.sin(c.h) - (point.z - c.z) * Math.cos(c.h) < d * 0.25
    )
      return false;
    return !cover.some(box => {
      const exit = collision.intersection(c, point, box);
      return exit >= 0 && (!air || (box.h ?? 3) > 1 + (c.alt - 1) * (1 - exit));
    });
  }

  function policeSee(g, point, witness = false) {
    const sees = unit => visible(g, unit, point, witness);
    return (
      g.patrols.some(sees) ||
      g.marine.some(sees) ||
      !!(g.air && sees(g.air)) ||
      !!(g.officer && sees(g.officer))
    );
  }

  function reportCrash(g, pedestrian = false, makeCar) {
    if (g.time - g.lastImpact < impactDelay && (!pedestrian || (g.alert?.level || 0) >= 2)) return;
    g.lastImpact = g.time;
    startPursuit(g, pedestrian ? 2 : 1, g.player, makeCar);
    g.notify(
      pedestrian ? 'Pedestrian hit · Police alerted' : 'Traffic collision · Police alerted',
      'Patrol units are pursuing you.'
    );
  }

  function startPursuit(g, minimum, point, makeCar) {
    const level = Math.min(6, Math.max(minimum, (g.alert?.level || 0) + 1));
    dispatch(g, level, makeCar, point);
    for (const c of g.patrols)
      if (c.state !== 'blocking') {
        c.state = 'pursuit';
        c.yielding = false;
        delete c.nav;
      }
    g.dirty = true;
    g.alert = {
      level,
      unseen: 0,
      stopped: 0,
      seen: true,
      scan: 0,
      origin: { x: point.x, z: point.z },
    };
    if (g.officer) delete g.officer.nav;
    else assignOfficer(g, point);
    if (level >= 4 && !g.air) supportTick(g, 0);
  }

  const corners = xs.flatMap(x =>
    zs.flatMap(z => [-5, 5].flatMap(dx => [-5, 5].map(dz => ({ x: x + dx, z: z + dz }))))
  );
  const sidewalks = xs.flatMap(x =>
    zs.flatMap(z =>
      [-10.5, 10.5].flatMap(side =>
        [-34, -17, 17, 34].flatMap(offset => [
          { x: x + side, z: z + offset },
          { x: x + offset, z: z + side },
        ])
      )
    )
  );
  function assignOfficer(g, point, retry = 0) {
    const units = [...g.traffic, ...g.cars].filter(c => !(c.heli && c.alt >= 3));
    const available = n =>
      dist(n, point) > 15 &&
      dist(n, g.player) > 15 &&
      (!g.officer || dist(n, g.officer) > 5) &&
      collision.allowed(n, 0.32, env.solids) &&
      !units.some(c => Math.abs(c.x - n.x) < 3 && collision.hullGap(n, c) < 0.32) &&
      !g.people.some(o => o.state !== 'riding' && dist(o, n) < 0.75);
    const nearest = (a, b) => dist(a, point) - dist(b, point);
    const preferred = corners.filter(available).sort(nearest);
    const target = { x: clamp(point.x, -40.6, 419.6), z: clamp(point.z, -215.6, 147.6) };
    // A partial path is useful in pursuit, but cannot certify a spawn.
    // Check a small number of local corners and alternative sidewalk approaches.
    let approach;
    const blockers = units.filter(o => o !== g.vehicle);
    function reachable(n) {
      const route = collision.findRoute(n, target, env, 0.32, blockers, 1.8, retry);
      const end = route.at(-1);
      if (!end || dist(end, target) > 1.8 || !collision.clearPath(end, target, 0, env.solids))
        return false;
      // A long aisle can require walking around both sides even when
      // standing beside the suspect. Bound actual walking distance instead.
      let from = n,
        remaining = 135;
      for (const to of route) {
        remaining -= dist(from, to);
        if (
          remaining < 0 ||
          units.some(c => c !== g.vehicle && collision.pathHullGap(from, to, c) < 0.32)
        )
          return false;
        from = to;
      }
      approach = route;
      return true;
    }
    const local = preferred.filter(n => dist(n, point) <= 38);
    const choices = list => list.filter(n => visible(g, n, point)).slice(0, 2);
    const first = choices(local);
    let spawn = !retry && first.find(reachable);
    if (!spawn) {
      const alternatives = sidewalks.filter(available).sort(nearest);
      const candidates = [
        ...new Set([...first, ...choices(alternatives), ...local, ...alternatives.slice(0, 4)]),
      ];
      // Try one different approach per recovery, never a batch of full
      // searches in the same simulation step.
      if (retry && candidates.length) {
        const n = candidates[(retry - 1) % candidates.length];
        if (reachable(n)) spawn = n;
      } else if (!retry) spawn = candidates.slice(first.length, first.length + 2).find(reachable);
      // Keep a land response to last sightings offshore, behind cover or
      // off the walkable grid. Never replace an existing unit with a worse route.
      if (!spawn && !g.officer) spawn = preferred[0] || alternatives[0];
    }
    if (spawn) {
      g.officer = { ...spawn, h: 0, walk: 0 };
      if (approach)
        g.officer.nav = {
          route: approach,
          goal: target,
          complete: true,
          replan: 0,
          blocked: 0,
          attempt: 0,
          retry: 0,
        };
    }
  }

  // Take a snapshot for routing. Check the next step against live positions too,
  // since moving traffic can enter the path between replans.
  function footprint(other) {
    return other.style == null ? 0.4 : other.bike ? 1.25 : 2.32;
  }

  // Sample only at replans. Returning to a previous position after
  // travelling several metres is different from waiting at a moving gate.
  function repeatedApproach(nav, unit, time) {
    const samples = (nav.samples ??= []);
    const last = samples.at(-1);
    const walked = last ? last.walked + dist(unit, last) : 0;
    const loop = samples.some(
      p => time - p.time >= 0.75 && walked - p.walked > 3 && dist(unit, p) < 0.8
    );
    if (loop) samples.length = 0;
    samples.push({ x: unit.x, z: unit.z, time, walked });
    if (samples.length > 16) samples.shift();
    return loop;
  }

  function pursue(g, unit, goal, dt) {
    const foot = unit === g.officer,
      r = foot ? 0.32 : 2.32;
    const nav = (unit.nav ??= { route: [], replan: 0, blocked: 0, attempt: 0, retry: 0 });
    const gap = dist(unit, goal);
    // Track actual progress across replans, including empty routes and loops.
    // Never use a lost suspect's current position to relocate a responder.
    if (foot) {
      if (
        !g.alert.seen ||
        g.inside ||
        g.vehicle?.boat ||
        g.swimming ||
        g.vehicle?.alt >= 3 ||
        !nav.anchor ||
        dist(nav.anchor, goal) > 4 ||
        gap < nav.best - 1 ||
        (gap <= 2.8 && visible(g, unit, goal))
      ) {
        nav.anchor = goal;
        nav.best = gap;
        nav.stalled = 0;
        nav.retry = 0;
        nav.remaining = Infinity;
        nav.samples = null;
      } else {
        nav.stalled += dt;
        if (nav.stalled >= 4 && !nav.frontier) {
          nav.stalled = 0;
          assignOfficer(g, goal, ++nav.retry);
          if (unit !== g.officer) return;
          nav.replan = dt;
          return;
        }
      }
    }
    const stop = foot ? 1.4 : g.vehicle ? 5 : 2.9;
    const obstacles = [...g.traffic, ...g.cars];
    if (!foot) {
      if (g.officer) obstacles.push(g.officer);
      for (const n of g.people) if (n.state !== 'riding') obstacles.push(n);
    }
    const relevant = o => o !== unit && !(o.heli && o.alt >= 3);
    nav.replan -= dt;
    if (gap <= stop && collision.clearPath(unit, goal, 0, env.solids)) {
      if (!foot) unit.speed = Math.max(0, unit.speed - 14 * dt);
      nav.replan = 0;
      return;
    }
    if (nav.replan <= 0 || dist(goal, nav.goal) > 6) {
      const valid = route => {
        const end = route.at(-1);
        if (!end || dist(end, goal) > stop + 0.4 || !collision.clearPath(end, goal, 0, env.solids))
          return false;
        let from = unit;
        for (const to of route) {
          if (
            !collision.clearPath(from, to, r, env.solids) ||
            obstacles.some(
              o => relevant(o) && o !== g.vehicle && collision.blocksWalk(from, to, o, r)
            )
          )
            return false;
          from = to;
        }
        return true;
      };
      // A detour can increase straight-line distance for several seconds.
      // Keep its remaining segments only while they still lead to this goal.
      const loop = foot && repeatedApproach(nav, unit, g.time);
      const moved = nav.frontier && (nav.frontier.x !== goal.x || nav.frontier.z !== goal.z);
      if (loop || moved) {
        nav.attempt++;
        nav.frontier = null;
      }
      if (!foot || loop || nav.blocked >= 0.25 || !valid(nav.route)) {
        const blockers = [];
        for (const o of obstacles) {
          if (!relevant(o) || o === g.vehicle) continue;
          blockers.push(foot ? o : { x: o.x, z: o.z, radius: footprint(o) + 0.15 });
        }
        // Keep geometry retries on the current officer. Dispatch, lost
        // sightings and vehicle approaches still use the ordinary planner.
        if (foot && g.alert.seen && !g.vehicle && !g.inside) nav.boundaryPass ??= 0;
        else delete nav.boundaryPass;
        nav.route = collision.findRoute(
          unit,
          goal,
          env,
          r,
          blockers,
          stop + 0.4,
          nav.attempt,
          foot ? nav : undefined
        );
        nav.complete = foot && valid(nav.route);
        if (foot && !nav.complete && !nav.frontier) nav.attempt++;
      } else {
        nav.complete = true;
        nav.frontier = null;
      }
      if (foot && nav.complete) {
        const left = nav.route.reduce(
          (sum, p, i, path) => sum + dist(i ? path[i - 1] : unit, p),
          0
        );
        if (left < nav.remaining - 0.5) {
          nav.stalled = 0;
          nav.remaining = left;
        }
      }
      nav.replan = foot ? 0.5 : 0.75;
      nav.goal = goal;
      nav.blocked = 0;
    }
    // A clear final approach follows the live sighting between route updates.
    // Otherwise a runner can stay just beyond reach of an outdated waypoint.
    const direct = nav.route[0] === nav.goal;
    const next =
      direct && gap < 12 && collision.clearPath(unit, goal, r, env.solids) ? goal : nav.route[0];
    if (!next) {
      if (!foot) unit.speed = 0;
      return;
    }
    const d = dist(unit, next);
    // At tight corners even a few centimetres change the swept clearance.
    // Finish the leg with the bounded step below unless the shortcut is safe.
    const after = nav.route[1];
    if (
      d < 0.05 &&
      (!foot ||
        !after ||
        d < 1e-8 ||
        (collision.clearPath(unit, after, r, env.solids) &&
          !obstacles.some(o => relevant(o) && collision.blocksWalk(unit, after, o, r))))
    ) {
      nav.route.shift();
      if (!nav.route.length) nav.replan = 0;
      return;
    }
    const dx = (next.x - unit.x) / d,
      dz = (next.z - unit.z) / d;
    const heading = Math.atan2(dx, -dz);
    let speed = 6.8,
      nextHeading = unit.h;
    if (foot) unit.h = heading;
    else {
      const turn = angle(unit.h, heading);
      nextHeading += clamp(turn, -3.6 * dt, 3.6 * dt);
      const desired = Math.min(
        16 + g.alert.level * 1.4,
        Math.max(g.vehicle ? 4 : 7, (gap - stop) * 3)
      );
      speed = unit.speed = Math.min(desired * Math.max(0, Math.cos(turn)), unit.speed + dt * 10);
    }
    const step = Math.min(d, dt * speed);
    const candidate = { x: unit.x + dx * step, z: unit.z + dz * step };
    if (!foot) candidate.h = nextHeading;
    const blocks = o =>
      relevant(o) &&
      (foot && o !== g.player
        ? collision.blocksWalk(unit, candidate, o, r)
        : collision.crossesCircle(unit, candidate, o, r + footprint(o)));
    if (
      (!foot &&
        (!collision.clearHull(candidate, env.solids) ||
          placement.occupied(g, candidate, unit) ||
          (!g.vehicle && collision.hullGap(g.player, candidate) < 0.4 - 1e-6))) ||
      !collision.clearPath(unit, candidate, r, env.solids) ||
      obstacles.some(blocks) ||
      (!g.vehicle && blocks(g.player))
    ) {
      if (!foot) unit.speed = 0;
      nav.blocked += dt;
      if (nav.blocked >= 0.25) nav.replan = 0;
      return;
    }
    Object.assign(unit, candidate);
    if (foot) unit.walk += step * 4;
  }

  function canArrest(g) {
    const v = g.vehicle,
      p = g.player;
    if (g.inside || !g.alert.seen) return false;
    const close = (unit, range) => dist(unit, p) < range && visible(g, unit, p);
    if (g.swimming) return g.marine.some(m => close(m, 4.5));
    if (v?.boat)
      return (
        (v.waterSpeed ?? Math.abs(v.speed)) < 6 &&
        g.marine.some(m => close(m, 4.5) || (collision.vehicleGap(m, v) < 0.3 && visible(g, m, p)))
      );
    if ((v?.heli && v.alt >= 3) || (v && Math.abs(v.speed) >= 5)) return false;
    return (
      (g.officer && close(g.officer, 2.8)) ||
      g.patrols.some(c => close(c, v ? 7 : 3.8) && (v || c.speed <= 7))
    );
  }

  function clearPursuit(g, makeCar) {
    dispatch(g, 0, makeCar);
    g.alert = null;
    g.officer = null;
    g.air = null;
    g.marine.length = 0;
    g.lastImpact = -10;
    g.dirty = true;
  }

  function patrolTick(g, dt, makeCar) {
    const w = g.alert,
      p = g.player;
    if (!w) return;
    if (g.patrols.length < w.level || !g.officer) {
      w.retry = (w.retry ?? 1) - dt;
      if (w.retry <= 0) {
        w.retry = 1;
        dispatch(g, w.level, makeCar, w.origin);
        if (!g.officer) assignOfficer(g, w.origin);
      }
    }
    w.scan -= dt;
    if (w.scan <= 0 || g.inside) {
      w.scan = 0.2;
      w.seen = policeSee(g, p);
      if (w.seen) w.origin = { x: p.x, z: p.z };
    }
    supportTick(g, dt);
    const target = w.seen ? p : w.origin;
    const ground = { x: clamp(target.x, -38.6, 417.6), z: clamp(target.z, -213.6, 145.6) };
    for (const c of g.patrols) {
      if (c.state === 'blocking') continue;
      c.state = 'pursuit';
      const goal = { ...ground };
      if (w.seen && c.flank && dist(c, ground) > 50) {
        goal.x += Math.cos(p.h) * 14 * c.flank;
        goal.z += Math.sin(p.h) * 14 * c.flank;
      }
      pursue(g, c, goal, dt);
    }
    if (g.officer)
      pursue(
        g,
        g.officer,
        { x: clamp(target.x, -40.6, 419.6), z: clamp(target.z, -215.6, 147.6) },
        dt
      );
    w.stopped = canArrest(g) ? w.stopped + dt : 0;
    w.unseen = w.seen ? 0 : w.unseen + dt;
    if (w.stopped >= 0.8 - 1e-9) {
      const fine = Math.min(g.money, w.level * 65);
      g.money -= fine;
      if (g.vehicle?.heli && g.vehicle.alt > 0.05) g.recoverHelicopter(g.vehicle);
      if (g.vehicle) g.vehicle.speed = 0;
      if (g.job) g.endJob();
      g.inside = null;
      const release = placement.footSpot(g, { x: 9.5, z: 32 });
      Object.assign(p, release, { h: 0, car: null, walk: 0 });
      g.resetMotion();
      g.busted = { fine };
      clearPursuit(g, makeCar);
      g.notice = null;
    } else if (w.unseen >= 8 - 1e-9) {
      w.level--;
      w.unseen = 0;
      if (w.level === 0) {
        clearPursuit(g, makeCar);
        g.notify('Escaped', 'All wanted stars cleared.');
      } else {
        dispatch(g, w.level, makeCar);
        supportTick(g, 0);
        g.dirty = true;
        g.notify('Wanted level reduced', w.level + ' stars remaining.');
      }
    }
  }

  // --- Pursuit Save & Restore ---

  const impactDelay = 4;
  function savePursuit(g) {
    const position = ({ x, z, h }) => ({ x, z, h });
    return {
      busted: g.busted || null,
      pursuit: g.alert
        ? {
            unseen: g.alert.unseen,
            stopped: g.alert.stopped,
            cooldown: clamp(impactDelay - (g.time - g.lastImpact), 0, impactDelay),
            officer: g.officer && position(g.officer),
            patrols: g.patrols.map(c => ({
              ...position(c),
              speed: c.speed,
              blockTime: c.state === 'blocking' ? c.blockTime : 0,
              blockHeading: c.blockHeading,
            })),
            origin: g.alert.origin,
            air: g.air,
            marine: g.marine.map(m => ({ ...m })),
          }
        : null,
      alert: g.alert?.level || 0,
    };
  }

  function restorePursuit(g, s, makeCar) {
    if (s.busted && Number.isFinite(s.busted.fine))
      g.busted = { fine: clamp(s.busted.fine, 0, 390) };
    else if (Number.isInteger(s.alert) && s.alert >= 1 && s.alert <= 6) {
      const origin = s.pursuit?.origin;
      const valid = p =>
        p &&
        Number.isFinite(p.x) &&
        Number.isFinite(p.z) &&
        p.x >= -130 &&
        p.x <= 420 &&
        p.z >= -216 &&
        p.z <= 148;
      startPursuit(g, s.alert, valid(origin) ? origin : g.player, makeCar);
      const unseen = s.pursuit?.unseen;
      g.alert.unseen = Number.isFinite(unseen) ? clamp(unseen, 0, 8) : 0;
      g.alert.seen = !g.inside && !g.alert.unseen;
      const stopped = s.pursuit?.stopped;
      const cooldown = s.pursuit?.cooldown;
      if (Number.isFinite(cooldown))
        g.lastImpact = g.time - impactDelay + clamp(cooldown, 0, impactDelay);
      if (g.alert.seen && Number.isFinite(stopped)) g.alert.stopped = clamp(stopped, 0, 0.8);
      // Reserve saved responder poses together. Fresh dispatch positions
      // and respawned civilian traffic must not invalidate legal contact.
      const restored = new Set();
      const savedPatrols = Array.isArray(s.pursuit?.patrols) ? s.pursuit.patrols : [];
      g.patrols.forEach((unit, i) => {
        const p = savedPatrols[i];
        if (!valid(p) || !Number.isFinite(p.h)) return;
        const pose = { x: p.x, z: p.z, h: p.h };
        if (
          !collision.clearHull(pose, env.solids) ||
          [...g.cars, ...restored].some(
            v => dist(v, pose) < 6 && collision.vehicleGap(v, pose) < -1e-6
          ) ||
          (!g.vehicle && !g.inside && collision.hullGap(g.player, pose) < 0.4 - 1e-6)
        )
          return;
        Object.assign(unit, pose);
        restored.add(unit);
        unit.speed = Number.isFinite(p.speed) ? clamp(p.speed, 0, 26) : 0;
        if (unit.state === 'blocking') {
          if (Number.isFinite(p.blockHeading) && Number.isFinite(p.blockTime) && p.blockTime > 0) {
            unit.blockHeading = p.blockHeading;
            unit.blockTime = Math.min(18, p.blockTime);
            unit.speed = 0;
          } else unit.state = 'pursuit';
        }
      });
      const officer = s.pursuit?.officer;
      const free = p =>
        collision.allowed(p, 0.32, env.solids) &&
        (g.vehicle || g.inside || dist(g.player, p) >= 0.72 - 1e-6) &&
        ![...g.cars, ...restored].some(v => collision.hullGap(p, v) < 0.32 - 1e-6);
      if (valid(officer) && Number.isFinite(officer.h) && free(officer))
        g.officer = { x: officer.x, z: officer.z, h: officer.h, walk: 0 };
      else if (g.officer && !free(g.officer)) g.officer = null;
      const reserved = [...restored];
      for (const c of g.traffic) {
        if (restored.has(c)) continue;
        if (
          !reserved.some(o => dist(o, c) < 5 && collision.vehicleGap(o, c) < -1e-6) &&
          (!g.officer || collision.hullGap(g.officer, c) >= 0.32 - 1e-6)
        )
          continue;
        const role = c.state;
        if (!g.redeployTraffic(c)) g.deferTraffic(c);
        else if (c.patrol) c.state = role;
      }
      if (!g.officer) assignOfficer(g, g.alert.origin);
      const a = s.pursuit?.air;
      if (s.alert >= 4 && valid(a) && [a.h, a.alt].every(Number.isFinite))
        g.air = { x: a.x, z: a.z, h: a.h, alt: clamp(a.alt, 8, 90), id: 801 };
      if ((g.vehicle?.boat || g.swimming) && Array.isArray(s.pursuit?.marine)) {
        const marine = s.pursuit.marine
          .slice(0, s.alert >= 5 ? 2 : 1)
          .filter(m => sea(m) && Number.isFinite(m.h))
          .map(m => ({ ...m, boat: true }))
          .filter(
            (m, i, all) =>
              (!g.swimming || collision.hullGap(g.player, m) >= 0.4) &&
              !g.cars.some(o => o.boat && collision.vehicleGap(m, o) < -1e-6) &&
              (!g.harborBoat || collision.vehicleGap(m, g.harborBoat) >= 0) &&
              (!i || collision.vehicleGap(m, all[0]) >= 0)
          );
        const firstId = marine[0]?.id === 811 ? 811 : 810;
        g.marine = marine.map(({ x, z, h }, k) => ({
          x,
          z,
          h,
          id: k === 0 ? firstId : firstId === 810 ? 811 : 810,
          boat: true,
        }));
      }
    }
  }

  return {
    nearbyPatrolBoat,
    takePoliceBoat,
    dispatch,
    supportTick,
    policeSee,
    reportCrash,
    startPursuit,
    patrolTick,
    savePursuit,
    restorePursuit,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCPolice;
