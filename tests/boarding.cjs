// Runs in the page and in simulation tests. Only return the first straight
// leg. Recheck live traffic, the actual exit and the boarding target after it.
module.exports = function approach(id, g = window.qa, collision = PCCollision, env = PCEnv) {
  const target = g.cars[id],
    units = [...g.cars, ...g.traffic];
  const probe = Object.create(g);
  const queue = [{ ...g.player, i: 0, j: 0, cost: 0 }];
  const visited = new Set([0]);
  for (let count = 0; queue.length && count < 1600; count++) {
    const p = queue.pop();
    probe.player = p;
    if (env.dist(p, target) < 4.7 && probe.nearestCar() === target) {
      if (!p.prev) return null;
      // Follow only the initial run, even if the path doubles back.
      const legs = [];
      for (let q = p; q.prev; q = q.prev) legs.push(q);
      let end = legs.pop();
      while (legs.at(-1)?.key === end.key) end = legs.pop();
      return { key: end.key, x: end.x, z: end.z };
    }
    for (const [key, dx, dz] of [
      ['w', 0, -1],
      ['s', 0, 1],
      ['a', -1, 0],
      ['d', 1, 0],
    ]) {
      const i = p.i + dx,
        j = p.j + dz,
        k = i * 4096 + j;
      if (visited.has(k)) continue;
      const q = {
        x: g.player.x + i * 0.5,
        z: g.player.z + j * 0.5,
        i,
        j,
        key,
        prev: p,
        cost: p.cost + 0.5,
      };
      if (
        !collision.clearPath(p, q, 0.4, env.solids) ||
        units.some(v => collision.blocksWalk(p, q, v, 0.4)) ||
        (g.officer && collision.crossesCircle(p, q, g.officer, 0.72))
      )
        continue;
      visited.add(k);
      q.score = q.cost + Math.abs(q.x - target.x) + Math.abs(q.z - target.z);
      queue.push(q);
    }
    queue.sort((a, b) => b.score - a.score);
  }
  throw Error('No walkable boarding approach to vehicle ' + id);
};
