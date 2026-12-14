const PCCollision = (() => {
  // --- Movement Boundary & Obstacle Checks ---

  const GRID_CELL = 20;
  const GRID_MIN_X = -45;
  const GRID_MIN_Z = -220;
  const GRID_COLS = 24;
  const GRID_ROWS = 19;
  const solidGrids = new WeakMap();
  const _walls = [];
  const _others = [];

  function getGrid(solids) {
    let grid = solidGrids.get(solids);
    if (grid) return grid;
    grid = Array.from({ length: GRID_COLS * GRID_ROWS }, () => []);
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      const hw = b.w * 0.5;
      const hd = b.d * 0.5;
      const c0 = Math.max(
        0,
        Math.min(GRID_COLS - 1, Math.floor((b.x - hw - GRID_MIN_X) / GRID_CELL))
      );
      const c1 = Math.max(
        0,
        Math.min(GRID_COLS - 1, Math.floor((b.x + hw - GRID_MIN_X) / GRID_CELL))
      );
      const r0 = Math.max(
        0,
        Math.min(GRID_ROWS - 1, Math.floor((b.z - hd - GRID_MIN_Z) / GRID_CELL))
      );
      const r1 = Math.max(
        0,
        Math.min(GRID_ROWS - 1, Math.floor((b.z + hd - GRID_MIN_Z) / GRID_CELL))
      );
      for (let r = r0; r <= r1; r++) {
        const rowOff = r * GRID_COLS;
        for (let c = c0; c <= c1; c++) {
          grid[rowOff + c].push(b);
        }
      }
    }
    solidGrids.set(solids, grid);
    return grid;
  }

  function allowedXY(x, z, r, solids) {
    if (x < -41 + r || x > 420 - r || z < -216 + r || z > 148 - r) return false;
    const grid = getGrid(solids);
    const c0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((x - r - GRID_MIN_X) / GRID_CELL)));
    const c1 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((x + r - GRID_MIN_X) / GRID_CELL)));
    const r0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((z - r - GRID_MIN_Z) / GRID_CELL)));
    const r1 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((z + r - GRID_MIN_Z) / GRID_CELL)));
    for (let row = r0; row <= r1; row++) {
      const rowOff = row * GRID_COLS;
      for (let col = c0; col <= c1; col++) {
        const bucket = grid[rowOff + col];
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (Math.abs(x - b.x) < b.w * 0.5 + r && Math.abs(z - b.z) < b.d * 0.5 + r) {
            return false;
          }
        }
      }
    }
    return true;
  }

  function allowed(p, r, solids) {
    return allowedXY(p.x, p.z, r, solids);
  }

  function move(p, dx, dz, r, solids) {
    let hit = false;
    if (allowedXY(p.x + dx, p.z, r, solids)) p.x += dx;
    else hit = true;
    if (allowedXY(p.x, p.z + dz, r, solids)) p.z += dz;
    else hit = true;
    return hit;
  }

  // --- Officer Foot Pathfinding ---

  function officerRoute(start, target, env) {
    const { solids, dist } = env;
    const snap = v => Math.round(v / 2) * 2;
    const origin = { x: snap(start.x), z: snap(start.z), cost: 0, prev: null };
    const pending = [origin],
      seen = new Set();
    for (let i = 0; pending.length && i < 1700; i++) {
      const n = pending.pop(),
        key = n.x + ',' + n.z;
      if (seen.has(key)) continue;
      seen.add(key);
      if (dist(n, target) < 3) {
        const path = [];
        for (let last = n; last.prev; last = last.prev) path.unshift(last);
        return path;
      }
      for (const [dx, dz] of [
        [2, 0],
        [-2, 0],
        [0, 2],
        [0, -2],
      ]) {
        const q = { x: n.x + dx, z: n.z + dz, cost: n.cost + 2, prev: n };
        if (
          !seen.has(q.x + ',' + q.z) &&
          allowed(q, 0.34, solids) &&
          allowed({ x: n.x + dx / 2, z: n.z + dz / 2 }, 0.34, solids)
        ) {
          q.score = q.cost + Math.abs(q.x - target.x) + Math.abs(q.z - target.z);
          pending.push(q);
        }
      }
      pending.sort((a, b) => b.score - a.score);
    }
    return [];
  }

  // --- Vehicle Contact & Pedestrian Collision ---

  function createVehicleIndex() {
    // The occupied vehicle is read at query time. Every other owned vehicle stays
    // in its cell for the step. Traffic advances in order and is queried separately.
    // The wider columns include the sea. Edge cells also cover outlying queries.
    const minX = -140;
    const columns = 29;
    const buckets = [];
    const used = [];
    const candidates = [];
    let active;
    const column = x => Math.max(0, Math.min(columns - 1, Math.floor((x - minX) / GRID_CELL)));
    const row = z => Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((z - GRID_MIN_Z) / GRID_CELL)));

    // The scratch result is valid until the next query on this index.
    function nearby({ x, z }, radius) {
      candidates.length = 0;
      const left = column(x - radius);
      const right = column(x + radius);
      const bottom = row(z + radius);
      for (let r = row(z - radius); r <= bottom; r++)
        for (let c = left; c <= right; c++) {
          const bucket = buckets[r * columns + c];
          if (!bucket) continue;
          for (const parked of bucket)
            if (Math.abs(parked.x - x) <= radius && Math.abs(parked.z - z) <= radius)
              candidates.push(parked);
        }
      if (active && Math.abs(active.x - x) <= radius && Math.abs(active.z - z) <= radius)
        candidates.push(active);
      // Contact resolution and first-hit pedestrian avoidance depend on fleet order.
      if (candidates.length > 1) candidates.sort((a, b) => a.id - b.id);
      return candidates;
    }

    return {
      prepare(cars, vehicle) {
        for (const bucket of used) bucket.length = 0;
        used.length = 0;
        active = vehicle;
        for (const car of cars) {
          if (car === active) continue;
          const cell = row(car.z) * columns + column(car.x);
          const bucket = (buckets[cell] ??= []);
          if (!bucket.length) used.push(bucket);
          bucket.push(car);
        }
        return nearby;
      },
    };
  }

  function resolveVehicleContact(v, dx, dz, env) {
    const { solids, cars, traffic, clamp, dist } = env;
    const radius = v.bike ? 0.52 : 1.02,
      reach = v.bike ? 0.72 : 1.3;
    const grid = getGrid(solids);
    const c0 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((v.x - 4 - GRID_MIN_X) / GRID_CELL)));
    const c1 = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((v.x + 4 - GRID_MIN_X) / GRID_CELL)));
    const r0 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((v.z - 4 - GRID_MIN_Z) / GRID_CELL)));
    const r1 = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((v.z + 4 - GRID_MIN_Z) / GRID_CELL)));
    _walls.length = 0;
    for (let row = r0; row <= r1; row++) {
      const rowOff = row * GRID_COLS;
      for (let col = c0; col <= c1; col++) {
        const bucket = grid[rowOff + col];
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (
            Math.abs(v.x - b.x) < b.w * 0.5 + 4 &&
            Math.abs(v.z - b.z) < b.d * 0.5 + 4 &&
            !_walls.includes(b)
          ) {
            _walls.push(b);
          }
        }
      }
    }
    _others.length = 0;
    for (let i = 0; i < cars.length; i++) {
      const o = cars[i];
      if (o !== v && !(o.heli && o.alt > 3) && dist(o, v) < 7) _others.push(o);
    }
    for (let i = 0; i < traffic.length; i++) {
      const o = traffic[i];
      if (o !== v && !(o.heli && o.alt > 3) && dist(o, v) < 7) _others.push(o);
    }
    const hx = Math.sin(v.h),
      hz = -Math.cos(v.h);
    v.x += dx;
    v.z += dz;
    let struck,
      closing = 0;
    function push(nx, nz, depth) {
      v.x += nx * depth;
      v.z += nz * depth;
      closing = Math.max(closing, -Math.sign(v.speed) * (hx * nx + hz * nz));
    }
    for (let pass = 0; pass < 3; pass++) {
      let touched = false;
      for (let oi = -1; oi <= 1; oi++) {
        const offset = oi * reach;
        for (let wi = 0; wi < _walls.length; wi++) {
          const b = _walls[wi];
          const x = v.x + offset * hx - b.x,
            z = v.z + offset * hz - b.z,
            w = b.w / 2,
            d = b.d / 2;
          const ex = x - clamp(x, -w, w),
            ez = z - clamp(z, -d, d),
            gap = Math.hypot(ex, ez);
          if (gap >= radius) continue;
          touched = true;
          if (gap > 0.00001) push(ex / gap, ez / gap, radius - gap);
          else if (w - Math.abs(x) < d - Math.abs(z))
            push(x >= 0 ? 1 : -1, 0, radius + w - Math.abs(x));
          else push(0, z >= 0 ? 1 : -1, radius + d - Math.abs(z));
        }
        for (let ki = 0; ki < _others.length; ki++) {
          const o = _others[ki];
          const ox = Math.sin(o.h),
            oz = -Math.cos(o.h),
            x = v.x + offset * hx - o.x,
            z = v.z + offset * hz - o.z;
          const length = o.bike ? 0.72 : 1.3,
            t = clamp(x * ox + z * oz, -length, length),
            ex = x - ox * t,
            ez = z - oz * t,
            gap = Math.hypot(ex, ez),
            limit = radius + (o.bike ? 0.52 : 1.02);
          if (gap >= limit) continue;
          touched = true;
          struck = o;
          if (gap > 0.00001) push(ex / gap, ez / gap, limit - gap);
          else push(oz, -ox, limit);
        }
        const x = v.x + hx * offset,
          z = v.z + hz * offset;
        v.x += clamp(x, -41 + radius, 420 - radius) - x;
        v.z += clamp(z, -216 + radius, 148 - radius) - z;
        if (x < -41 + radius || x > 420 - radius || z < -216 + radius || z > 148 - radius)
          closing = 1;
      }
      if (!touched) break;
    }
    if (closing > 0.92) v.speed = 0;
    else if (closing > 0.05) v.speed *= Math.exp(-Math.hypot(dx, dz) * closing * 0.8);
    return struck;
  }

  function checkPedestrianHit(v, old, people, dist) {
    return people.some(n => n.state !== 'riding' && dist(v, n) < 2.3 && dist(v, n) < dist(old, n));
  }

  return {
    allowed,
    move,
    createVehicleIndex,
    officerRoute,
    resolveVehicleContact,
    checkPedestrianHit,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCCollision;
