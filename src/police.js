const PCPolice = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');

  const { xs, zs, clamp, dist, angle, sea, buildings, roadNode, neighbors, lane } = env;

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

  function dispatch(g, level, makeCar) {
    const required = Math.max(1, level);
    while (g.patrols.length > required) {
      const withdrawn = g.patrols.pop();
      g.traffic = g.traffic.filter(c => c !== withdrawn);
    }
    if (g.patrols.length >= required) return;
    const entries = [];
    for (let i = 0; i < xs.length; i++)
      for (let j = 0; j < zs.length; j++) {
        const a = roadNode(i, j);
        for (const b of neighbors(a)) {
          const l = lane(a, b),
            x = a.x + l.rx + l.dx * 22,
            z = a.z + l.rz + l.dz * 22;
          const range = dist({ x, z }, g.player);
          if (range > 48) entries.push({ a, b, x, z, h: l.h, range });
        }
      }
    const p = g.player,
      heading = p.h;
    while (g.patrols.length < required) {
      const index = g.patrols.length,
        desired = heading + [0, Math.PI / 2, 0, -Math.PI / 2, Math.PI, 0][index];
      const score = e => {
        const direction = Math.atan2(e.x - p.x, p.z - e.z);
        return Math.abs(angle(desired, direction)) * 75 + Math.abs(e.range - 68);
      };
      entries.sort((a, b) => score(a) - score(b));
      const spot = entries.find(s => ![...g.traffic, ...g.cars].some(c => dist(c, s) < 12));
      if (!spot) break;
      const c = {
        ...makeCar(100 + index, spot.x, spot.z, spot.h, '#455668', 1),
        a: spot.a,
        b: spot.b,
        state: 'road',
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
        const laneSpot = routes.find(
          e => dist(e, p) > 40 && ![...g.traffic, ...g.cars].some(o => dist(o, e) < 10)
        );
        if (laneSpot) {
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
      }
      g.traffic.push(c);
      g.patrols.push(c);
    }
  }

  function supportTick(g, dt) {
    const w = g.alert,
      p = g.player;
    if (!w) {
      g.air = null;
      g.marine.length = 0;
      return;
    }
    if (w.level < 4) g.air = null;
    else if (!g.air) g.air = { x: p.x + 28, z: p.z + 31, h: 0, alt: 15, id: 801 };
    const count = g.vehicle?.boat ? (w.level >= 5 ? 2 : 1) : 0;
    if (g.marine.length > count) g.marine.length = count;
    while (g.marine.length < count) {
      const k = g.marine.length;
      const choices = [
        { x: p.x - 18, z: p.z + 32 },
        { x: p.x - 15, z: p.z - 34 },
        { x: p.x + 18, z: p.z + 30 },
        { x: p.x + 18, z: p.z - 32 },
      ].map(q => ({ x: clamp(q.x, -130, -44), z: clamp(q.z, -211, 141) }));
      const q =
        choices.find(q => dist(p, q) > 22 && g.marine.every(m => dist(m, q) > 22)) || choices[k];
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
    const target = w.seen ? p : w.origin;
    if (g.air) {
      const a = g.time * 0.4;
      follow(g.air, target.x + Math.cos(a) * 8, target.z + Math.sin(a) * 8, 12);
      let roof = 0;
      for (const b of buildings)
        if (Math.abs(b.x - g.air.x) < b.w / 2 + 9 && Math.abs(b.z - g.air.z) < b.d / 2 + 9)
          roof = Math.max(roof, b.h);
      g.air.alt = Math.max(roof + 3, g.air.alt + clamp(roof + 15 - g.air.alt, -dt * 5, dt * 12));
    }
    g.marine.forEach((u, k) => {
      follow(
        u,
        clamp(target.x + (k ? 3 : 0), -130, -44),
        clamp(target.z, -211, 141),
        10 + w.level * 0.7
      );
    });
  }

  // --- Line-of-Sight Detection, Wanted Trigger & Pursuit Loop ---

  function policeSee(g, point, witness = false) {
    if (g.inside) return false;
    return [
      ...g.patrols,
      ...g.marine,
      ...(g.air ? [g.air] : []),
      ...(g.officer ? [g.officer] : []),
    ].some(c => {
      const dx = point.x - c.x,
        dz = point.z - c.z,
        d = Math.hypot(dx, dz);
      if (d > (c === g.air ? 30 : g.marine.includes(c) ? 32 : 38 + (g.alert?.level || 0) * 2))
        return false;
      if (witness && d > 5 && dx * Math.sin(c.h) - dz * Math.cos(c.h) < d * 0.25) return false;
      for (let f = 1; f < d; f++) {
        const x = c.x + (dx * f) / d,
          z = c.z + (dz * f) / d;
        if (
          buildings.some(
            b =>
              Math.abs(x - b.x) < b.w / 2 &&
              Math.abs(z - b.z) < b.d / 2 &&
              (c !== g.air || b.h > 1 + (c.alt - 1) * (1 - f / d))
          )
        )
          return false;
      }
      return true;
    });
  }

  function reportCrash(g, pedestrian = false, makeCar) {
    if (g.time - g.lastImpact < 4 && (!pedestrian || (g.alert?.level || 0) >= 2)) return;
    g.lastImpact = g.time;
    startPursuit(g, pedestrian ? 2 : 1, g.player, makeCar);
    g.notify(
      pedestrian ? 'Pedestrian hit · Police alerted' : 'Traffic collision · Police alerted',
      'Patrol units are pursuing you.'
    );
  }

  function startPursuit(g, minimum, point, makeCar) {
    const level = Math.min(6, Math.max(minimum, (g.alert?.level || 0) + 1));
    dispatch(g, level, makeCar);
    g.dirty = true;
    g.alert = {
      level,
      unseen: 0,
      stopped: 0,
      seen: true,
      scan: 0,
      origin: { x: point.x, z: point.z },
    };
    if (!g.officer) {
      const corners = xs.flatMap(x => zs.map(z => ({ x: x + 5, z: z + 5 })));
      const officerSpawn = corners
        .filter(n => dist(n, g.player) > 15)
        .sort((a, b) => dist(a, g.player) - dist(b, g.player))[0];
      g.officer = { ...officerSpawn, h: 0, walk: 0, route: [], replan: 0 };
    }
  }

  function patrolTick(g, dt, makeCar) {
    if (!g.alert) return;
    supportTick(g, dt);
    const p = g.player,
      unit = g.officer,
      w = g.alert;
    w.scan -= dt;
    if (w.scan <= 0) {
      w.scan = 0.2;
      w.seen = policeSee(g, p);
      if (w.seen) w.origin = { x: p.x, z: p.z };
    }
    const lastSeen = { x: Math.max(-40, w.origin.x), z: w.origin.z };
    if (unit) {
      unit.replan -= dt;
      if (unit.replan <= 0) {
        unit.route = collision.officerRoute(unit, lastSeen, { solids: env.solids, dist });
        unit.replan = 1.4;
      }
      const target = unit.route[0] || lastSeen,
        gap = dist(unit, target);
      if (gap < 0.25) unit.route.shift();
      else {
        const step = Math.min(gap, dt * 5.7),
          dx = (target.x - unit.x) / gap,
          dz = (target.z - unit.z) / gap;
        collision.move(unit, dx * step, dz * step, 0.32, env.solids);
        unit.h = Math.atan2(dx, -dz);
        unit.walk += step * 4;
      }
    }
    const carDistance = Math.min(...g.patrols.map(c => dist(c, p))),
      footDistance = unit ? dist(unit, p) : Infinity;
    const boarding =
      g.vehicle?.boat &&
      (g.vehicle.waterSpeed ?? Math.abs(g.vehicle.speed)) < 6 &&
      g.marine.some(m => dist(m, p) < 4.5);
    const near =
      !(g.vehicle?.heli && g.vehicle.alt > 3) &&
      !g.inside &&
      w.seen &&
      (boarding ||
        footDistance < 2.8 ||
        (carDistance < 7 && (!g.vehicle || Math.abs(g.vehicle.speed) < 5)));
    g.alert.stopped = near ? g.alert.stopped + dt : 0;
    w.unseen = w.seen ? 0 : w.unseen + dt;
    if (g.alert.stopped >= 0.8) {
      const fine = Math.min(g.money, g.alert.level * 65);
      g.money -= fine;
      if (g.vehicle) g.vehicle.speed = 0;
      if (g.job) g.endJob();
      g.inside = null;
      Object.assign(p, { x: 9.5, z: 32, h: 0, car: null, walk: 0 });
      g.busted = { fine };
      dispatch(g, 0, makeCar);
      g.alert = null;
      supportTick(g, 0);
      g.officer = null;
      g.notice = null;
      g.dirty = true;
    } else if (w.unseen >= 8) {
      w.level--;
      w.unseen = 0;
      dispatch(g, w.level, makeCar);
      supportTick(g, 0);
      g.dirty = true;
      if (w.level === 0) {
        g.alert = null;
        supportTick(g, 0);
        g.officer = null;
        g.notify('Escaped', 'All wanted stars cleared.');
      } else g.notify('Wanted level reduced', w.level + ' stars remaining.');
    }
  }

  // --- Pursuit Save & Restore ---

  function savePursuit(g) {
    return {
      busted: g.busted || null,
      pursuit: g.alert
        ? {
            unseen: g.alert.unseen,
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
      reportCrash(g, s.alert >= 2, makeCar);
      g.alert.level = s.alert;
      dispatch(g, s.alert, makeCar);
      const unseen = s.pursuit?.unseen;
      g.alert.unseen = Number.isFinite(unseen) ? clamp(unseen, 0, 8) : 0;
      if (Number.isFinite(s.pursuit?.origin?.x) && Number.isFinite(s.pursuit?.origin?.z))
        g.alert.origin = { x: s.pursuit.origin.x, z: s.pursuit.origin.z };
      g.lastImpact = -10;
      const a = s.pursuit?.air;
      if (s.alert >= 4 && a && [a.x, a.z, a.h, a.alt].every(Number.isFinite))
        g.air = { x: a.x, z: a.z, h: a.h, alt: clamp(a.alt, 8, 90), id: 801 };
      if (g.vehicle?.boat && Array.isArray(s.pursuit?.marine)) {
        const marine = s.pursuit.marine
          .slice(0, s.alert >= 5 ? 2 : 1)
          .filter(m => sea(m) && Number.isFinite(m.h));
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
