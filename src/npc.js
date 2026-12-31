const PCNpc = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');

  const placement = typeof PCPlacement !== 'undefined' ? PCPlacement : require('./placement.js');
  const { xs, zs, clamp, dist, angle, corner, roadNode, neighbors, lane, signal, stops } = env;
  const displacedDriverRange = 180;

  const pedColors = ['#ed8d47', '#74bbaf', '#eecc71', '#657ea4', '#e1839a', '#dcd1aa', '#829b66'];
  const first = [
    'Mara',
    'Rafa',
    'Nina',
    'Beau',
    'Inez',
    'Leo',
    'Tess',
    'Kai',
    'Milo',
    'Ada',
    'Rio',
    'Jules',
  ];
  const chatter = [
    '“The sunset looks best from the beach.”',
    '“I left a film roll somewhere near the gardens.”',
    '“Bay Records gets new vinyl every Friday.”',
    '“Ocean Drive runs all the way up the coast.”',
    '“That hotel sign has been here longer than I have.”',
    '“I always take the long way home.”',
  ];

  // --- Traffic & Pedestrian Spawning ---

  function spawnTraffic(g, makeCar, carColors) {
    for (let i = 0; i < xs.length; i++)
      for (let j = 0; j < zs.length - 1; j++)
        if ((i + j) % 3 !== 2) {
          const a = roadNode(i, j),
            b = roadNode(i, j + 1),
            l = lane(a, b),
            t = 0.22 + g.r() * 0.55;
          g.traffic.push({
            ...makeCar(
              30 + g.traffic.length,
              a.x + l.rx,
              a.z + 68 * t,
              l.h,
              carColors[(i * 4 + j + 1) % 7],
              (i + j) % 3
            ),
            a,
            b,
            state: 'road',
            cruise: 6 + g.r() * 4,
            wait: 0,
          });
        }
    g.patrol = g.traffic.find(c => c.a.i === 1 && c.a.j === 3);
    g.patrol.patrol = true;
    g.patrol.color = '#455668';
    g.patrol.style = 1;
    g.patrols = [g.patrol];
    for (const c of g.traffic) c.bike = !c.patrol && c.id % 3 === 1;
  }

  function spawnPeople(g) {
    for (let k = 0; k < 60; k++) {
      const i = Math.floor(k / 5) % 3,
        j = k % 5,
        c = Math.floor(g.r() * 4),
        dir = g.r() > 0.5 ? 1 : -1,
        a = corner(i, j, c),
        b = corner(i, j, (c + dir + 4) % 4),
        f = g.r();
      g.people.push({
        id: k,
        name: first[k % 12],
        i,
        j,
        c: (c + dir + 4) % 4,
        dir,
        x: a.x + (b.x - a.x) * f,
        z: a.z + (b.z - a.z) * f,
        target: b,
        h: 0,
        step: g.r() * 6,
        speed: 1.15 + g.r() * 0.65,
        wait: 0,
        state: 'walk',
        color: pedColors[k % 7],
        skin: ['#b77e5f', '#905d45', '#dcab86', '#aa7056'][k % 4],
      });
    }
    for (let k = 0; k < 8; k++) {
      const n = { ...g.people[k], i: 3, id: g.people.length };
      n.target = corner(3, n.j, n.c);
      n.x += 204 - 68 * g.people[k].i;
      g.people.push(n);
    }
    g.sol = {
      ...g.people[0],
      id: g.people.length,
      name: 'Sol',
      x: stops.hotel.x,
      z: stops.hotel.z,
      h: -1.35,
      color: '#f8cf61',
      state: 'host',
      step: 0,
    };
    g.people.push(g.sol);
    for (const [name, pos, color] of [
      ['Frankie', stops.records, '#ad819a'],
      ['Paz', stops.beach, '#5bafae'],
    ])
      g.people.push({ ...g.sol, id: g.people.length, name, x: pos.x, z: pos.z, color });
    g.people.push({
      ...g.sol,
      id: g.people.length,
      name: 'Nell',
      x: -38,
      z: 44,
      color: '#57c8c0',
    });
    for (let k = 0; k < 8; k++) {
      const z = -190 + k * 42,
        x = -15.1 - (k % 2) * 1.2;
      g.people.push({
        ...g.people[k + 2],
        id: g.people.length,
        x,
        z,
        promenade: true,
        target: { x, z: k % 2 ? -209 : 138 },
        state: 'walk',
      });
    }
  }

  // --- NPC Interactions & Traffic Takeover ---

  function redeployTraffic(g, c, carColors) {
    const spot = placement.trafficSpot(g, c);
    if (!spot) return false;
    Object.assign(c, spot, { speed: 0, state: 'road', yielding: false, wait: 0 });
    delete c.nav;
    c.stationary = 0;
    if (!c.patrol) c.color = carColors[(carColors.indexOf(c.color) + 1) % carColors.length];
    return true;
  }

  function takeTraffic(g, driver, makeCar, carColors) {
    const witnessed = g.policeSee(driver, true);
    const v = {
      ...makeCar(g.cars.length, driver.x, driver.z, driver.h, driver.color, driver.style),
      bike: !!driver.bike,
      cruiser: !!driver.patrol,
      acquired: true,
    };
    // Reserve a replacement before changing ownership or displacing anyone.
    // The temporary owned hull keeps the old lane position excluded.
    g.cars.push(v);
    const spots = [1, -1, 1.6, -1.6].map(n => ({
      x: v.x + n * 2.6 * Math.cos(v.h),
      z: v.z + n * 2.6 * Math.sin(v.h),
    }));
    const pos = spots.find(p => placement.freeFoot(g, p)) || placement.footSpot(g, v);
    if (!pos || !redeployTraffic(g, driver, carColors)) {
      g.cars.pop();
      g.notify('No room to board');
      return null;
    }
    let nearest, sidewalk;
    for (let i = 0; i < xs.length - 1; i++)
      for (let j = 0; j < 5; j++)
        for (let c = 0; c < 4; c++) {
          const dest = corner(i, j, c);
          if (!sidewalk || dist(pos, dest) < dist(pos, sidewalk)) {
            nearest = { i, j, c };
            sidewalk = dest;
          }
        }
    const id = g.nextPedestrianId++;
    g.people.push({
      ...g.people[id % 60],
      ...nearest,
      ...pos,
      id,
      name: first[id % first.length],
      target: sidewalk,
      state: 'walk',
      retireAfter: g.time + 8,
      wait: 0,
      step: 0,
      protest: { until: g.time + 2, vehicle: v.id },
      joining: collision.findRoute(pos, sidewalk, env, 0.34, [...g.traffic, ...g.cars], 1.5),
    });
    if (witnessed) g.startPursuit(1, v);
    const shout = driver.bike ? 'Hey! Give me back my bike!' : 'Hey! That’s my car!';
    g.notify(
      first[id % first.length] + ' · “' + shout + '”',
      witnessed ? 'Police witnessed the theft.' : ''
    );
    return v;
  }

  function nearestPed(g) {
    return g.people
      .filter(p => p.state !== 'riding' && dist(g.player, p) < 3.8)
      .sort((a, b) => dist(g.player, a) - dist(g.player, b))[0];
  }

  function talkToNpc(g, npc) {
    const p = g.player;
    npc.wait = 3;
    npc.h = Math.atan2(p.x - npc.x, npc.z - p.z);
    if (!g.job && (npc.name === 'Nell' || npc.name === 'Frankie')) {
      g.startJob(npc.name === 'Nell' ? 'buoy' : 'relay');
      g.advance();
      return;
    }
    const line =
      npc === g.sol
        ? npc.z === stops.club.z
          ? '“Thanks for the ride. I can hear the band from here!”'
          : '“I booked a ride to Ocean Club. Check the job board.”'
        : npc.name === 'Frankie'
          ? '“Paz is waiting on my crate of records. Check the courier job.”'
          : npc.name === 'Paz'
            ? '“I play records at the beach when the sun goes down.”'
            : chatter[npc.id % chatter.length];
    g.notify(npc.name, line);
  }

  // --- Pedestrian & Traffic AI Ticks ---

  function retireDisplacedDrivers(g) {
    // Displaced drivers occupy the end of the array. Preserve the ambient cast and
    // keep drivers around while they protest, cross a street, or can still be seen.
    for (let i = g.people.length - 1; i >= 0; i--) {
      const person = g.people[i];
      if (person.retireAfter === undefined) break;
      if (
        g.time >= person.retireAfter &&
        person.state !== 'cross' &&
        dist(person, g.player) >= displacedDriverRange
      )
        g.people.splice(i, 1);
    }
  }

  function pedTick(g, n, dt, nearbyCars = () => g.cars) {
    if (n.state === 'host' || n.state === 'riding') return;
    if (n.protest) {
      if (g.time < n.protest.until) {
        const v = g.cars[n.protest.vehicle],
          d = dist(n, v);
        n.h = Math.atan2(v.x - n.x, n.z - v.z);
        if (d < 3.2 && d > 0.01) {
          collision.move(n, ((n.x - v.x) * dt) / d, ((n.z - v.z) * dt) / d, 0.32, env.solids);
          n.step += dt * 3;
        }
        return;
      }
      delete n.protest;
    }
    if (n.wait > 0) {
      n.wait -= dt;
      return;
    }
    if (n.joining?.length) {
      const q = n.joining[0],
        d = dist(n, q);
      if (d < 0.2) n.joining.shift();
      else {
        const k = Math.min(d, n.speed * dt) / d;
        n.h = Math.atan2(q.x - n.x, q.z - n.z);
        collision.move(n, (q.x - n.x) * k, (q.z - n.z) * k, 0.32, env.solids);
        n.step += dt * 5;
      }
      return;
    }
    const d = dist(n, n.target);
    if (d < 0.12) {
      if (n.promenade) {
        n.target = { x: n.x, z: n.target.z < 0 ? 138 : -209 };
        n.wait = 1.8;
        return;
      }
      const c = n.c,
        delta = [
          [c === 0 || c === 3 ? -1 : 1, 0],
          [0, c < 2 ? -1 : 1],
        ][Math.floor(g.r() * 2)],
        ni = n.i + delta[0],
        nj = n.j + delta[1];
      if (
        n.state !== 'cross' &&
        g.r() < 0.2 &&
        ni >= 0 &&
        ni < xs.length - 1 &&
        nj >= 0 &&
        nj < 5
      ) {
        n.i = ni;
        n.j = nj;
        n.c = delta[0] ? [1, 0, 3, 2][c] : [3, 2, 1, 0][c];
        n.state = 'cross';
      } else {
        n.c = (c + n.dir + 4) % 4;
        n.state = 'walk';
        if (g.r() < 0.22) n.wait = 0.8 + g.r() * 2;
      }
      n.target = corner(n.i, n.j, n.c);
      return;
    }
    const dx = (n.target.x - n.x) / d,
      dz = (n.target.z - n.z) / d;
    const approaching = g.vehicle?.heli || g.vehicle?.boat ? null : g.vehicle;
    if (approaching && Math.abs(approaching.speed) > 3) {
      const hx = Math.sin(approaching.h) * Math.sign(approaching.speed),
        hz = -Math.cos(approaching.h) * Math.sign(approaching.speed);
      const px = n.x - approaching.x,
        pz = n.z - approaching.z,
        along = px * hx + pz * hz,
        across = px * hz - pz * hx;
      if (
        along > 0 &&
        along < Math.min(10, 3 + Math.abs(approaching.speed) * 0.55) &&
        Math.abs(across) < 2
      ) {
        const side = across >= 0 ? 1 : -1;
        collision.move(n, hz * side * dt * 2.9, -hx * side * dt * 2.9, 0.32, env.solids);
        n.h = Math.atan2(-px, pz);
        n.step += dt * 8;
        return;
      }
    }
    if (n.state === 'cross') {
      const ahead = { x: n.x + dx * 2.2, z: n.z + dz * 2.2 };
      const moving = c =>
        !(c.heli && c.alt >= 3) && !c.yielding && Math.abs(c.speed) > 0.5 && dist(c, ahead) < 3.3;
      if (g.traffic.some(moving) || nearbyCars(ahead, 3.3).some(moving)) return;
    }
    const v = approaching;
    if (v && dist(v, n) < 3 && Math.abs(v.speed) > 2) {
      const ex = (n.x - v.x) / Math.max(0.1, dist(n, v)),
        ez = (n.z - v.z) / Math.max(0.1, dist(n, v));
      collision.move(n, ex * dt * 3, ez * dt * 3, 0.32, env.solids);
      n.wait = 0.15;
      return;
    }
    const step = Math.min(dt * n.speed, d),
      ahead = { x: n.x + dx * 0.72, z: n.z + dz * 0.72 };
    const avoid = g.people.find(
      p =>
        p !== n &&
        p.state !== 'riding' &&
        Math.abs(p.x - ahead.x) < 0.58 &&
        Math.abs(p.z - ahead.z) < 0.58
    );
    const parked =
      nearbyCars(ahead, 2.55).find(
        c => !(c.heli && c.alt >= 3) && Math.abs(c.speed) < 0.5 && dist(c, ahead) < 2.55
      ) ||
      (n.state === 'cross' && g.traffic.find(c => dist(c, ahead) < 3));
    let side = 0;
    if (avoid || parked) {
      const ob = parked || avoid;
      side = (ob.x - n.x) * dz - (ob.z - n.z) * dx >= 0 ? 1 : -1;
    }
    const before = { x: n.x, z: n.z };
    let mx = step * (dx - dz * side * 0.85),
      mz = step * (dz + dx * side * 0.85);
    if (parked && collision.hullGap({ x: n.x + mx, z: n.z + mz }, parked) < 0.4) {
      mx = -dz * side * step;
      mz = dx * side * step;
      if (collision.hullGap({ x: n.x + mx, z: n.z + mz }, parked) < 0.32) {
        const scale = step / Math.max(0.01, dist(parked, n));
        mx = (n.x - parked.x) * scale;
        mz = (n.z - parked.z) * scale;
      }
    }
    const hit = collision.move(n, mx, mz, 0.32, env.solids);
    if (hit && dist(before, n) < step * 0.25)
      n.joining = collision.findRoute(n, n.target, env, 0.32, [...g.traffic, ...g.cars], 1.5);
    n.h = Math.atan2(dx, -dz);
    n.step += dist(n, before) * 4;
  }

  function trafficTick(g, c, dt, nearbyCars = () => g.cars) {
    if (c.state === 'blocking') {
      c.blockTime -= dt;
      const turn = angle(c.h, c.blockHeading);
      const next = { x: c.x, z: c.z, h: c.h + clamp(turn, -dt * 1.6, dt * 1.6) };
      const blocks = o => o !== c && dist(next, o) < 5.2 && collision.vehicleGap(next, o) < 0;
      if (
        collision.clearHull(next, env.solids) &&
        !placement.hitsPerson(g, next) &&
        !nearbyCars(next, 5.2).some(blocks) &&
        !g.traffic.some(blocks) &&
        (g.vehicle || collision.hullGap(g.player, next) >= 0.4) &&
        (!g.officer || collision.hullGap(g.officer, next) >= 0.32)
      )
        c.h = next.h;
      c.speed = 0;
      if (c.blockTime <= 0 || !g.alert || (!g.alert.seen && g.alert.unseen > 4)) {
        c.state = g.alert ? 'pursuit' : 'road';
        if (!g.alert) g.redeployTraffic(c);
      }
      return;
    }
    // Active patrol movement runs once, after the current sighting in patrolTick.
    if (c.patrol && g.alert) return;
    // Braking alone cannot stop a car that is cut off inside its stopping
    // distance. Reject a step that pushes the hull farther into another one.
    const penetrates = (next, other) =>
      other !== c &&
      dist(next, other) < 5.2 &&
      collision.vehicleGap(next, other) < Math.min(0, collision.vehicleGap(c, other));
    const l = lane(c.a, c.b),
      phase = signal(c.b.x, c.b.z, g.time),
      green = Math.abs(l.dx) > 0.5 ? phase >= 8.4 && phase < 15.4 : phase >= 0.4 && phase < 7.4;
    if (c.state === 'turn') {
      const t = Math.min(1, c.t + (dt * c.speed) / Math.max(3, c.length)),
        u = 1 - t;
      const candidate = {
        x: u * u * c.start.x + 2 * u * t * c.control.x + t * t * c.end.x,
        z: u * u * c.start.z + 2 * u * t * c.control.z + t * t * c.end.z,
        bike: c.bike,
        h: Math.atan2(
          u * (c.control.x - c.start.x) + t * (c.end.x - c.control.x),
          -u * (c.control.z - c.start.z) - t * (c.end.z - c.control.z)
        ),
      };
      const blocksTurn = o =>
        o !== c &&
        !(o.heli && o.alt >= 3) &&
        ((dist(o, candidate) < (o.style != null ? 4.6 : 2.75) && dist(o, candidate) < dist(o, c)) ||
          (o.style != null && penetrates(candidate, o)));
      c.yielding =
        g.traffic.some(blocksTurn) ||
        nearbyCars(candidate, 5.2).some(blocksTurn) ||
        (!g.vehicle && blocksTurn(g.player)) ||
        (g.officer && blocksTurn(g.officer)) ||
        placement.hitsPerson(g, candidate);
      if (c.yielding) return;
      Object.assign(c, candidate);
      c.t = t;
      if (t === 1) {
        c.a = c.b;
        c.b = c.next;
        c.state = 'road';
      }
      return;
    }
    c.h = l.h;
    const stop = { x: c.b.x + l.rx - l.dx * 13, z: c.b.z + l.rz - l.dz * 13 },
      left = (stop.x - c.x) * l.dx + (stop.z - c.z) * l.dz;
    let speed = c.cruise;
    if (left < 12 && !green) speed = Math.min(speed, Math.max(0, left * 1.5));
    const laneEnd = { x: c.x + l.dx * 11, z: c.z + l.dz * 11 };
    const radius = c.bike ? 0.52 : 1.02;
    const inLane = other => collision.pathHullGap(c, laneEnd, other) < radius + 0.06;
    function slowFor(other) {
      if (other === c || (other.heli && other.alt >= 3)) return;
      const dx = other.x - c.x,
        dz = other.z - c.z,
        along = dx * l.dx + dz * l.dz;
      const across = Math.abs(dx * l.dz - dz * l.dx);
      if (
        along > 0 &&
        along < 11 &&
        (across < 2.1 || (other.style != null && across < 3.5 && inLane(other)))
      )
        speed = Math.min(speed, Math.max(0, (along - 4.9) * 1.7));
    }
    g.traffic.forEach(slowFor);
    nearbyCars(c, 13.1).forEach(slowFor);
    if (!g.vehicle) slowFor(g.player);
    if (g.officer) slowFor(g.officer);
    if (
      g.people.some(
        p =>
          p.state === 'cross' &&
          (p.x - c.x) * l.dx + (p.z - c.z) * l.dz > 0 &&
          (p.x - c.x) * l.dx + (p.z - c.z) * l.dz < 6.5 &&
          Math.abs((p.x - c.x) * l.dz - (p.z - c.z) * l.dx) < 1.9
      )
    )
      speed = 0;
    c.speed += clamp(speed - c.speed, -14 * dt, 4 * dt);
    const travel = Math.min(Math.max(0, left), dt * c.speed);
    if (travel > 0) {
      const next = { x: c.x + l.dx * travel, z: c.z + l.dz * travel, h: c.h, bike: c.bike };
      const blocked = o => penetrates(next, o);
      const hitsFoot = (o, r) =>
        dist(next, o) < 3 && collision.hullGap(o, next) < Math.min(r, collision.hullGap(o, c));
      if (
        nearbyCars(next, 5.2).some(blocked) ||
        g.traffic.some(blocked) ||
        (!g.vehicle && hitsFoot(g.player, 0.4)) ||
        placement.hitsPerson(g, next)
      ) {
        c.speed = 0;
        return;
      }
      c.x = next.x;
      c.z = next.z;
    }
    c.wait = left < 0.13 ? c.wait + dt : 0;
    if (
      left < 0.13 &&
      green &&
      speed > 1 &&
      !g.traffic.some(o => o !== c && o.state === 'turn' && o.b.x === c.b.x && o.b.z === c.b.z)
    ) {
      // Share a green phase fairly. Array order otherwise lets later arrivals
      // take the only available turning slot on successive light cycles.
      if (
        g.traffic.some(
          o =>
            o !== c &&
            o.state === 'road' &&
            o.b.x === c.b.x &&
            o.b.z === c.b.z &&
            o.wait > c.wait &&
            (o.a.x === o.b.x) === (c.a.x === c.b.x) &&
            o.speed > 0
        )
      )
        return;
      const routes = neighbors(c.b).filter(n => {
        const out = lane(c.b, n),
          exit = { x: c.b.x + out.rx + out.dx * 12, z: c.b.z + out.rz + out.dz * 12 };
        const parked = nearbyCars(exit, 46.1).some(v => {
          if (v.heli && v.alt >= 3) return false;
          const dx = v.x - exit.x,
            dz = v.z - exit.z,
            ahead = dx * out.dx + dz * out.dz;
          return (
            Math.abs(v.speed) < 0.5 &&
            ahead >= 0 &&
            ahead <= 44 &&
            (Math.abs(dx * out.dz - dz * out.dx) < 2.1 ||
              collision.pathHullGap(exit, { x: exit.x + out.dx * 44, z: exit.z + out.dz * 44 }, v) <
                radius + 0.06)
          );
        });
        const blocksExit = o => o !== c && !(o.heli && o.alt >= 3) && dist(o, exit) < 6;
        return !parked && !g.traffic.some(blocksExit) && !nearbyCars(exit, 6).some(blocksExit);
      });
      const choices = routes.filter(n => n.i !== c.a.i || n.j !== c.a.j);
      if (!choices.length) {
        if (!routes.length) return;
        choices.push(routes[0]);
      }
      const next = choices[Math.floor(g.r() * choices.length)],
        out = lane(c.b, next);
      c.next = next;
      c.start = { x: c.x, z: c.z };
      c.end = { x: c.b.x + out.rx + out.dx * 12, z: c.b.z + out.rz + out.dz * 12 };
      c.control =
        l.dx * out.dx + l.dz * out.dz > 0.95
          ? { x: (c.start.x + c.end.x) * 0.5, z: (c.start.z + c.end.z) * 0.5 }
          : { x: c.b.x + l.rx + out.rx, z: c.b.z + l.rz + out.rz };
      c.t = 0;
      c.length = Math.max(12, dist(c.start, c.end) * 1.12);
      c.speed = 5;
      c.wait = 0;
      c.state = 'turn';
    }
  }

  return {
    spawnTraffic,
    spawnPeople,
    redeployTraffic,
    takeTraffic,
    nearestPed,
    talkToNpc,
    displacedDriverRange,
    retireDisplacedDrivers,
    pedTick,
    trafficTick,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCNpc;
