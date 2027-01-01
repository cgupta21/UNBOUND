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
    if (
      !Number.isFinite(x + z + r) ||
      r < 0 ||
      x < -41 + r ||
      x > 420 - r ||
      z < -216 + r ||
      z > 148 - r
    )
      return false;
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

  // Clip a segment to a solid expanded by the moving unit's clearance.
  // Returning the far edge also lets a helicopter see over low roofs.
  function intersection(a, b, box, r = 0) {
    const dx = b.x - a.x,
      dz = b.z - a.z,
      x = box.x - a.x,
      z = box.z - a.z,
      w = box.w / 2 + r,
      d = box.d / 2 + r;
    if (
      Math.max(0, dx) < x - w ||
      Math.min(0, dx) > x + w ||
      Math.max(0, dz) < z - d ||
      Math.min(0, dz) > z + d
    )
      return -1;
    let enter = 0,
      exit = 1;
    if (dx) {
      const side = Math.sign(dx) * w;
      enter = Math.max(enter, (x - side) / dx);
      exit = Math.min(exit, (x + side) / dx);
    }
    if (dz) {
      const side = Math.sign(dz) * d;
      enter = Math.max(enter, (z - side) / dz);
      exit = Math.min(exit, (z + side) / dz);
    }
    return enter <= exit ? exit : -1;
  }

  function clearPath(a, b, r, solids) {
    if (!Number.isFinite(a.x + a.z) || !allowed(b, r, solids)) return false;
    const grid = getGrid(solids),
      left = Math.floor((Math.min(a.x, b.x) - r - GRID_MIN_X) / GRID_CELL),
      right = Math.floor((Math.max(a.x, b.x) + r - GRID_MIN_X) / GRID_CELL),
      top = Math.floor((Math.min(a.z, b.z) - r - GRID_MIN_Z) / GRID_CELL),
      bottom = Math.floor((Math.max(a.z, b.z) + r - GRID_MIN_Z) / GRID_CELL);
    for (let row = top; row <= bottom; row++)
      for (let col = left; col <= right; col++)
        for (const box of grid[row * GRID_COLS + col] || [])
          if (intersection(a, b, box, r) >= 0) return false;
    return true;
  }

  // A newly arrived vehicle can already be touching the responder. Always
  // allow motion away from it, but never advance deeper into contact.
  function crossesCircle(a, b, center, radius) {
    const dx = b.x - a.x,
      dz = b.z - a.z,
      x = center.x - a.x,
      z = center.z - a.z;
    const along = x * dx + z * dz;
    if (along <= 0) return false;
    const t = Math.min(1, along / (dx * dx + dz * dz));
    return (x - dx * t) ** 2 + (z - dz * t) ** 2 < radius * radius;
  }

  // Shared swept foot clearance. Short broad-phase rejects keep route
  // searches local even with a large persistent fleet.
  function blocksWalk(a, b, v, r) {
    if (v.heli && v.alt >= 3) return false;
    const reach = (v.boat ? 2.82 : v.bike ? 1.24 : 2.32) + r;
    if (
      v.x < Math.min(a.x, b.x) - reach ||
      v.x > Math.max(a.x, b.x) + reach ||
      v.z < Math.min(a.z, b.z) - reach ||
      v.z > Math.max(a.z, b.z) + reach
    )
      return false;
    return (
      pathHullGap(a, b, v) < r - 1e-7 &&
      (hullGap(a, v) >= r - 1e-7 || hullGap(b, v) < hullGap(a, v))
    );
  }

  function findRoute(
    start,
    target,
    { solids, dist },
    radius,
    blockers,
    reach,
    attempt = 0,
    memory
  ) {
    const saved = memory?.frontier;
    if (memory) memory.frontier = null;
    const step = radius > 1 ? 3 : 1.5;
    // Index the whole snapshot. A search can turn around a row well beyond
    // either endpoint. Only the swept segment bounds select candidate cells.
    const index = createVehicleIndex();
    index.prepare(blockers);
    const margin = radius + blockers.reduce((r, o) => Math.max(r, o.radius ?? 0), 2.82);
    const clear = (a, b) => clearPath(a, b, radius, solids) && !index.blocked(a, b, margin, radius);
    if (clear(start, target)) return [target];
    // A reachable goal may sit at the end of an aisle narrower than a grid
    // cell. Search outwards from it, using the local row axis. Double angles
    // so opposite parking directions contribute to the same axis.
    if (radius < 1 && blockers.length && allowed(target, radius, solids)) {
      let nearest,
        gap = 6,
        x = 0,
        z = 0;
      for (const o of blockers) {
        const d = dist(o, target);
        if (o.radius != null || d >= 6) continue;
        if (d < gap) {
          nearest = o;
          gap = d;
        }
        if (d < 3.5) {
          x += Math.cos(2 * o.h);
          z += Math.sin(2 * o.h);
        }
      }
      if (nearest) {
        const axis = x || z ? Math.atan2(z, x) / 2 : nearest.h;
        // Try each resolution on each distinct axis. Opposite parking
        // directions and quarter turns describe the same square lattice.
        const axes = [axis];
        for (const h of [0, nearest.h])
          if (axes.every(a => Math.abs(Math.sin(2 * (a - h))) > 1e-5)) axes.push(h);
        const spacing = [0.96, 0.64, 0.32, 0.24][Math.floor(attempt / axes.length) % 4];
        const heading = axes[attempt % axes.length];
        // Retain at most one frontier, for at most three slices. Its
        // edges are provisional until checked against the current hulls.
        const state =
          memory &&
          (saved &&
          saved.x === target.x &&
          saved.z === target.z &&
          saved.heading === heading &&
          saved.step === spacing
            ? saved
            : { x: target.x, z: target.z, heading, step: spacing, slices: 0 });
        const path = searchRoute(
          target,
          start,
          spacing,
          dist,
          // Expand outwards from a clear target. Testing a newly proposed
          // point as the start would allow "moving out" of an embedded hull.
          clear,
          n => clear(start, n),
          heading,
          360,
          state
        );
        if (state?.pending?.length && ++state.slices < 3) memory.frontier = state;
        if (path.length && clear(start, path.at(-1))) {
          const route = [...path.reverse(), target];
          if (route.every((p, i) => clear(i ? route[i - 1] : start, p))) {
            if (memory) memory.frontier = null;
            return route;
          }
          if (memory) memory.frontier = null;
        }
      }
    }
    const forward = searchRoute(
      start,
      target,
      step,
      dist,
      clear,
      n => n.gap <= reach && clearPath(n, target, 0, solids),
      radius < 1 ? ((attempt % 4) * Math.PI) / 8 : 0,
      blockers.length ? 360 : 900
    );
    // Give the fast searches and any resumable slice priority. Only a
    // pursuing officer on a retry opts into the local visibility graph.
    if (
      memory?.boundaryPass != null &&
      attempt > 0 &&
      !memory.frontier &&
      (!forward.length ||
        dist(forward.at(-1), target) > reach ||
        !clearPath(forward.at(-1), target, 0, solids)) &&
      allowed(target, radius, solids)
    ) {
      const route = boundaryRoute(start, target, radius, blockers, clear, memory.boundaryPass++);
      if (route) return route;
    }
    return forward;
  }

  // Follow the sides and rounded ends of oriented hulls. Vertices are
  // intersections of successive support lines of the expanded capsule:
  // even the chord between neighbors stays outside the required radius.
  // These points only propose turns. The full live snapshot decides edges.
  function boundaryRoute(start, target, radius, blockers, clear, pass = 0) {
    const hullLimit = 32;
    const local = [];
    for (const v of blockers) {
      if (v.radius != null || (v.heli && v.alt >= 3)) continue;
      const d = (v.x - target.x) ** 2 + (v.z - target.z) ** 2;
      if (d > 64 ** 2 || (local.length === hullLimit && d >= local.at(-1).d)) continue;
      let i = local.length;
      while (i && local[i - 1].d > d) i--;
      local.splice(i, 0, { v, d });
      if (local.length > hullLimit) local.pop();
    }
    // Vary both the tangent points and the lateral clearance on retries.
    // The second set reaches closer to a wall when the first cannot fit.
    const segments = pass % 2 ? 8 : 6;
    const padding = pass % 2 ? 0.003 : 0.035;
    const points = [];
    for (const { v } of local) {
      const reach = v.bike ? 0.72 : 1.3;
      const r = (v.boat ? 1.12 : v.bike ? 0.52 : 1.02) + radius + padding;
      const scale = r / Math.cos(Math.PI / (2 * segments));
      const dx = Math.sin(v.h),
        dz = -Math.cos(v.h);
      for (const sign of [-1, 1]) {
        const end = sign * (v.boat ? (sign > 0 ? 1.7 : 1.1) : reach);
        for (let i = 0; i < segments; i++) {
          const a = ((i + 0.5) / segments - 0.5) * Math.PI;
          const along = end + sign * scale * Math.cos(a);
          const across = scale * Math.sin(a);
          const x = v.x + along * dx - across * dz;
          const z = v.z + along * dz + across * dx;
          points.push({ x, z, gap: Math.hypot(x - start.x, z - start.z), cost: Infinity });
        }
      }
    }
    // Prefer the opposite side on equal-cost detours on the next pass.
    if (pass % 2) points.reverse();
    // Expand out of the aisle. A point can only enter the open set by
    // sweeping from a reachable parent. No graph or edge survives a tick.
    let node = { x: target.x, z: target.z, cost: 0 };
    let budget = 2048;
    for (let count = 0; node && count < 160; count++) {
      node.closed = true;
      if (node.prev) {
        if (--budget < 0) return;
        if (clear(start, node)) {
          // Departure from contact is directional. Recheck the reverse
          // edges in walking order before publishing a complete route.
          const route = [];
          for (let p = node; p.prev; p = p.prev) {
            if (--budget < 0 || !clear(p, p.prev)) return;
            route.push({ x: p.x, z: p.z });
          }
          route.push(target);
          return route;
        }
      }
      let next;
      for (const p of points) {
        if (p.closed) continue;
        const d2 = (node.x - p.x) ** 2 + (node.z - p.z) ** 2;
        // A local edge can span a full capsule flank plus both tangent
        // offsets. The final sight line to the officer is unrestricted.
        const improvement = p.cost - node.cost;
        if (d2 <= 4 ** 2 && improvement > 0 && d2 < improvement ** 2) {
          if (--budget < 0) return;
          if (clear(node, p)) {
            p.prev = node;
            p.cost = node.cost + Math.sqrt(d2);
            p.score = p.cost + p.gap;
          }
        }
        if (p.prev && (!next || p.score < next.score)) next = p;
      }
      node = next;
    }
  }

  function searchRoute(start, target, step, dist, clear, reached, heading = 0, limit = 900, state) {
    const dx = step * Math.cos(heading),
      dz = step * Math.sin(heading);
    if (clear(start, target)) return [target];
    const origin = { x: start.x, z: start.z, i: 0, j: 0, cost: 0, gap: dist(start, target) };
    let best = origin;
    const pending = state?.pending ?? [origin],
      visited = state?.visited ?? new Set([0]);
    if (state) Object.assign(state, { pending, visited });
    // A retained branch can become obstructed between slices. Recheck each
    // inherited edge once against the new index. Invalidate its descendants
    // lazily and expand the last clear parent again within this slice's budget.
    const slice = state?.slices || 0;
    const chain = [];
    for (let count = 0; pending.length && count < limit; count++) {
      let n = pending.pop();
      if (slice) {
        while (n.prev && n.checked !== slice && !n.rejected) {
          chain.push(n);
          n = n.prev;
        }
        let blocked = n.rejected;
        while (chain.length) {
          const child = chain.pop();
          if (blocked || !clear(n, child)) {
            child.rejected = true;
            visited.delete(child.i * 4096 + child.j);
            blocked = true;
          } else {
            child.checked = slice;
            n = child;
          }
        }
        if (n.rejected || n.expanded === slice) continue;
        n.expanded = slice;
      }
      if (n.gap < best.gap) best = n;
      if (reached(n)) {
        best = n;
        if (state) state.pending = null;
        break;
      }
      for (let i = n.i - 1; i <= n.i + 1; i++)
        for (let j = n.j - 1; j <= n.j + 1; j++) {
          const key = i * 4096 + j;
          if (visited.has(key)) continue;
          const q = { x: start.x + i * dx - j * dz, z: start.z + i * dz + j * dx, i, j };
          if (!clear(n, q)) continue;
          visited.add(key);
          if (slice) q.checked = slice;
          q.prev = n;
          q.gap = dist(q, target);
          q.cost = n.cost + dist(n, q);
          const score = (q.score = q.cost + q.gap * 1.2);
          let lo = 0,
            hi = pending.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (pending[mid].score > score) lo = mid + 1;
            else hi = mid;
          }
          pending.splice(lo, 0, q);
        }
    }
    const path = [];
    for (let n = best; n.prev;) {
      path.unshift({ x: n.x, z: n.z });
      let prev = n.prev;
      while (prev.prev && clear(prev.prev, n)) prev = prev.prev;
      n = prev;
    }
    return path;
  }

  // --- Vehicle Contact & Pedestrian Collision ---

  // Match the oriented hull used by resolveVehicleContact. A center-only
  // radius lets pedestrians walk into bumpers and blocks clear bike sides.
  function hullGap(p, v) {
    if (v.heli && v.alt >= 3) return Infinity;
    const x = p.x - v.x,
      z = p.z - v.z,
      dx = Math.sin(v.h),
      dz = -Math.cos(v.h);
    const reach = v.bike ? 0.72 : 1.3;
    const along = Math.max(v.boat ? -1.1 : -reach, Math.min(v.boat ? 1.7 : reach, x * dx + z * dz));
    const gap = Math.hypot(x - along * dx, z - along * dz) - (v.boat ? 1.12 : v.bike ? 0.52 : 1.02);
    // Grounded aircraft also require the circular landing footprint.
    return v.heli ? Math.min(gap, Math.hypot(x, z) - 1.5) : gap;
  }

  // Distance from a swept point to a capsule. A minimum occurs at an endpoint
  // of either segment, unless the two center lines cross.
  function pathHullGap(a, b, v) {
    if (v.heli && v.alt >= 3) return Infinity;
    const dx = b.x - a.x,
      dz = b.z - a.z,
      length2 = dx * dx + dz * dz;
    let gap = Math.min(hullGap(a, v), hullGap(b, v));
    if (!length2) return gap;
    const sx = Math.sin(v.h),
      sz = -Math.cos(v.h);
    const sideA = (a.x - v.x) * sz - (a.z - v.z) * sx;
    const sideB = (b.x - v.x) * sz - (b.z - v.z) * sx;
    if (sideA * sideB < 0) {
      const t = sideA / (sideA - sideB);
      gap = Math.min(gap, hullGap({ x: a.x + dx * t, z: a.z + dz * t }, v));
    }
    const reach = v.bike ? 0.72 : 1.3;
    for (const end of v.boat ? [-1.1, 1.7] : v.heli ? [-reach, 0, reach] : [-reach, reach]) {
      const t = Math.max(
        0,
        Math.min(1, ((v.x + end * sx - a.x) * dx + (v.z + end * sz - a.z) * dz) / length2)
      );
      gap = Math.min(gap, hullGap({ x: a.x + t * dx, z: a.z + t * dz }, v));
    }
    return gap;
  }

  function vehicleGap(v, other) {
    if (v.heli && v.alt >= 3) return Infinity;
    const reach = v.bike ? 0.72 : 1.3;
    const axis = t => ({ x: v.x + Math.sin(v.h) * t, z: v.z - Math.cos(v.h) * t });
    const gap =
      pathHullGap(axis(v.boat ? -1.1 : -reach), axis(v.boat ? 1.7 : reach), other) -
      (v.boat ? 1.12 : v.bike ? 0.52 : 1.02);
    return v.heli ? Math.min(gap, hullGap(v, other) - 1.5) : gap;
  }

  // Distance from the oriented capsule and (for aircraft) its pad to
  // an axis-aligned solid. Test both sets of endpoints and crossing axes.
  function hullHitsBox(v, b) {
    const reach = v.bike ? 0.72 : 1.3,
      r = v.bike ? 0.52 : 1.02,
      w = b.w / 2,
      d = b.d / 2;
    const x = v.x - b.x,
      z = v.z - b.z;
    if (Math.abs(x) >= w + 2.32 || Math.abs(z) >= d + 2.32) return false;
    const gap = (x, z) => Math.hypot(Math.max(0, Math.abs(x) - w), Math.max(0, Math.abs(z) - d));
    if (gap(x, z) < (v.heli ? 1.5 : r) - 1e-6) return true;
    const dx = Math.sin(v.h) * reach,
      dz = -Math.cos(v.h) * reach;
    if (gap(x + dx, z + dz) < r - 1e-6 || gap(x - dx, z - dz) < r - 1e-6) return true;
    if (intersection({ x: v.x - dx, z: v.z - dz }, { x: v.x + dx, z: v.z + dz }, b) >= 0)
      return true;
    for (const sx of [-w, w])
      for (const sz of [-d, d]) if (hullGap({ x: b.x + sx, z: b.z + sz }, v) < -1e-6) return true;
    return false;
  }
  function onLand(v) {
    const reach = v.bike ? 0.72 : 1.3,
      r = v.bike ? 0.52 : 1.02;
    const extent = t => Math.max(v.heli ? 1.5 : 0, r + reach * Math.abs(t)) - 1e-6;
    const dx = extent(Math.sin(v.h)),
      dz = extent(Math.cos(v.h));
    return v.x >= -41 + dx && v.x <= 420 - dx && v.z >= -216 + dz && v.z <= 148 - dz;
  }
  function clearHull(v, solids) {
    if (!onLand(v)) return false;
    const grid = getGrid(solids);
    const x = v.x - GRID_MIN_X,
      z = v.z - GRID_MIN_Z;
    for (let j = Math.floor((z - 2.32) / GRID_CELL); j <= Math.floor((z + 2.32) / GRID_CELL); j++)
      for (let i = Math.floor((x - 2.32) / GRID_CELL); i <= Math.floor((x + 2.32) / GRID_CELL); i++)
        for (const b of grid[j * GRID_COLS + i] || []) if (hullHitsBox(v, b)) return false;
    return true;
  }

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
      blocked(a, b, margin, radius) {
        if (active && blocksWalk(a, b, active, radius)) return true;
        const left = column(Math.min(a.x, b.x) - margin),
          right = column(Math.max(a.x, b.x) + margin);
        const first = row(Math.min(a.z, b.z) - margin),
          last = row(Math.max(a.z, b.z) + margin);
        for (let r = first; r <= last; r++)
          for (let col = left; col <= right; col++) {
            const cell = buckets[r * columns + col];
            if (!cell) continue;
            for (const o of cell)
              if (
                o.radius == null
                  ? blocksWalk(a, b, o, radius)
                  : crossesCircle(a, b, o, radius + o.radius)
              )
                return true;
          }
        return false;
      },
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
      if (o !== v && !(o.heli && o.alt >= 3) && dist(o, v) < 7) _others.push(o);
    }
    for (let i = 0; i < traffic.length; i++) {
      const o = traffic[i];
      if (o !== v && !(o.heli && o.alt >= 3) && dist(o, v) < 7) _others.push(o);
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

  function checkPedestrianHit(v, old, people) {
    return people.some(n => {
      if (n.state === 'riding' || Math.abs(n.x - v.x) > 2.65 || Math.abs(n.z - v.z) > 2.65)
        return false;
      const gap = hullGap(n, v);
      return gap < 0.32 && gap < hullGap(n, old);
    });
  }

  return {
    allowed,
    allowedXY,
    move,
    createVehicleIndex,
    hullGap,
    intersection,
    crossesCircle,
    blocksWalk,
    clearHull,
    hullHitsBox,
    onLand,
    clearPath,
    findRoute,
    boundaryRoute,
    searchRoute,
    pathHullGap,
    vehicleGap,
    resolveVehicleContact,
    checkPedestrianHit,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCCollision;
