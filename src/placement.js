const PCPlacement = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');
  const { xs, zs, roadNode, neighbors, lane, dist, solids } = env;
  const roads = [];
  for (let i = 0; i < xs.length; i++)
    for (let j = 0; j < zs.length; j++) {
      const a = roadNode(i, j);
      for (const b of neighbors(a)) roads.push({ a, b, ...lane(a, b) });
    }
  function position({ a, b, rx, rz, dx, dz, h }, t) {
    return { a, b, h, x: a.x + rx + dx * t, z: a.z + rz + dz * t };
  }
  function vacant(g, s, clearance, ignore) {
    const near = o =>
      o !== ignore &&
      !(o.heli && o.alt >= 3) &&
      Math.abs(o.x - s.x) < clearance &&
      dist(s, o) < clearance;
    return (
      collision.allowed(s, 2.32, solids) &&
      !g.cars.some(near) &&
      !g.traffic.some(near) &&
      (g.vehicle || !near(g.player)) &&
      (!g.officer || !near(g.officer)) &&
      !g.people.some(n => n.state !== 'riding' && Math.abs(n.x - s.x) < 2.7 && dist(n, s) < 2.7)
    );
  }
  // Project exclusion circles onto the lane and subtract their intervals.
  // One pass per directed road, bounded by the number of live obstacles.
  // Stay upstream of the stop line so a new driver can join traffic normally.
  function* openings(g, lanes, clearance, ignore) {
    const occupied = [...g.cars, ...g.traffic];
    if (!g.vehicle) occupied.push(g.player);
    if (g.officer) occupied.push(g.officer);
    for (const road of lanes) {
      const start = position(road, 0),
        end = dist(road.a, road.b) - 14;
      const intervals = [];
      for (const o of occupied) {
        if (o === ignore || (o.heli && o.alt >= 3)) continue;
        const x = o.x - start.x,
          z = o.z - start.z;
        const across = x * road.dz - z * road.dx,
          along = x * road.dx + z * road.dz;
        if (Math.abs(across) >= clearance || along < 8 - clearance || along > end + clearance)
          continue;
        const span = Math.sqrt(clearance * clearance - across * across);
        intervals.push([along - span, along + span]);
      }
      intervals.sort((a, b) => a[0] - b[0]);
      let cursor = 8;
      intervals.push([end, end]);
      for (const [lo, hi] of intervals) {
        if (lo > cursor) {
          const s = position(road, (cursor + Math.min(lo, end)) / 2);
          if (vacant(g, s, clearance, ignore)) yield s;
        }
        cursor = Math.max(cursor, hi);
        if (cursor >= end) break;
      }
    }
  }
  function trafficSpot(g, ignore) {
    const lanes = roads.slice().sort((r, s) => dist(s.a, g.player) - dist(r.a, g.player));
    for (const road of lanes) {
      const spot = position(road, 24);
      if (vacant(g, spot, 7, ignore)) return spot;
    }
    for (const buffer of [7, 4.7]) {
      const spot = openings(g, lanes, buffer, ignore).next().value;
      if (spot) return spot;
    }
  }
  function hitsPerson(g, v) {
    const hits = p =>
      Math.abs(p.x - v.x) < 3 && Math.abs(p.z - v.z) < 3 && collision.hullGap(p, v) < 0.32 - 1e-6;
    return (g.officer && hits(g.officer)) || g.people.some(n => n.state !== 'riding' && hits(n));
  }
  function occupied(g, v, ignore, nearby = g.cars) {
    const blocks = c =>
      c !== ignore &&
      Math.abs(c.x - v.x) < 5.2 &&
      Math.abs(c.z - v.z) < 5.2 &&
      collision.vehicleGap(v, c) < -1e-6;
    return nearby.some(blocks) || g.traffic.some(blocks) || hitsPerson(g, v);
  }
  function roadSpot(g, car, origin) {
    const clear = p => {
      const v = { ...car, ...p };
      return collision.clearHull(v, solids) && !occupied(g, v, car);
    };
    if (clear(origin)) return origin;
    for (let radius = 1; radius <= 12; radius++)
      for (let k = 0; k < 16; k++) {
        const angle = (k * Math.PI) / 8;
        const p = {
          x: origin.x + Math.cos(angle) * radius,
          z: origin.z + Math.sin(angle) * radius,
          h: origin.h,
        };
        if (clear(p)) return p;
      }
    const backup = trafficSpot(g, car);
    if (backup) return { x: backup.x, z: backup.z, h: backup.h };
  }
  // Include overhangs that extend beyond the posts in the walking grid.
  const furniture = env.props.map(p => {
    switch (p.kind) {
      case 'bench':
        return { ...p, w: 0.82, d: 2 };
      case 'kiosk':
        return { ...p, w: 5.84, d: 3.7 };
      case 'towel':
        return { ...p, w: 0.95, d: 2 };
      case 'lamp':
        return { ...p, w: 0.65, d: 2, z: p.z - 0.675 };
      default:
        return p;
    }
  });
  // Evaluate the same grounded hull during descent, turns, loading and recovery.
  function landingFloor(g, v, x, z, nearby = g.cars, h = v.h) {
    const body = { x, z, h, heli: true, alt: 0 };
    let floor = collision.onLand(body) ? 0 : 3;
    for (const b of solids) {
      if (!collision.hullHitsBox(body, b)) continue;
      floor = Math.max(floor, b.h ? b.h + 5 : 4);
    }
    for (const item of furniture) {
      if (Math.abs(x - item.x) > 5.3 || Math.abs(z - item.z) > 5.3) continue;
      if (
        item.w
          ? collision.hullHitsBox(body, item)
          : collision.hullGap(item, body) < (item.kind === 'umbrella' ? 1.65 : 0.6)
      )
        floor = Math.max(floor, item.kind === 'palm' ? 12 : item.kind === 'lamp' ? 7 : 4);
    }
    for (const laneX of xs)
      for (const laneZ of zs)
        for (const side of [-1, 1]) {
          const pole = { x: laneX + side * 8.75, z: laneZ + side * 8.75 };
          if (Math.abs(x - pole.x) < 3 && collision.hullGap(pole, body) < 0.5)
            floor = Math.max(floor, 6);
        }
    if (occupied(g, body, v, nearby)) floor = Math.max(floor, 3);
    return floor;
  }
  function freeFoot(g, p, r = 0.4) {
    const blocks = o => Math.abs(p.x - o.x) < 3.3 && collision.hullGap(p, o) < r;
    return collision.allowed(p, r, solids) && !g.cars.some(blocks) && !g.traffic.some(blocks);
  }
  const localRadius = 16;
  function nearStop(p, stop) {
    return Number.isFinite(p?.x) && Number.isFinite(p.z) && dist(p, stop) <= localRadius + 1e-6;
  }
  function footSpot(g, origin, ignore, preferred) {
    const clear = p =>
      freeFoot(g, p) &&
      !g.people.some(o => o !== ignore && o.state !== 'riding' && dist(o, p) < 0.75) &&
      (!g.officer || dist(g.officer, p) > 0.75);
    if (nearStop(preferred, origin) && clear(preferred)) return { x: preferred.x, z: preferred.z };
    if (clear(origin)) return { x: origin.x, z: origin.z };
    // Search locally first, then try sidewalks around the road network.
    for (let radius = 1; radius <= localRadius; radius++)
      for (let i = 0; i < 16; i++) {
        const angle = (i * Math.PI) / 8;
        const p = {
          x: origin.x + radius * Math.cos(angle),
          z: origin.z + radius * Math.sin(angle),
        };
        if (clear(p)) return p;
      }
    // Dense parking can cover every spoke while leaving space between
    // them. Refine only after the ordinary placement search is exhausted.
    for (let ring = 1; ring <= localRadius * 4; ring++) {
      const count = Math.ceil(2 * Math.PI * ring);
      for (let i = 0; i < count; i++) {
        const angle = (2 * Math.PI * (i + 0.5 * (ring % 2))) / count;
        const p = {
          x: origin.x + (ring / 4) * Math.cos(angle),
          z: origin.z + (ring / 4) * Math.sin(angle),
        };
        if (clear(p)) return p;
      }
    }
    let nearest,
      gap = Infinity;
    for (const road of roads)
      for (let t = 10; t <= 58; t += 4) {
        const p = {
          x: road.a.x + road.dx * t + road.rx * 3.25,
          z: road.a.z + road.dz * t + road.rz * 3.25,
        };
        const d = dist(origin, p);
        if (d < gap && clear(p)) {
          nearest = p;
          gap = d;
        }
      }
    if (nearest) return nearest;
    // A lane-free promenade remains usable even if every street is full.
    for (let x = -39; x <= -12; x += 2)
      for (let z = -214; z < 147; z += 2) if (clear({ x, z })) return { x, z };
  }
  function placePerson(g, n, point, preferred) {
    const p = footSpot(g, point, n, preferred);
    if (p) Object.assign(n, p);
  }
  return {
    nearStop,
    placePerson,
    roadSpot,
    landingFloor,
    hitsPerson,
    occupied,
    roads,
    position,
    vacant,
    openings,
    trafficSpot,
    freeFoot,
    footSpot,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCPlacement;
