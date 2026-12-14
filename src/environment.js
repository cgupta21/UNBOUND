const PCEnv = (() => {
  // --- World Grid, Math & Seeded Generator ---

  const xs = [0, 68, 136, 204, 272, 340, 408],
    zs = [-204, -136, -68, 0, 68, 136],
    TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)),
    dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const angle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
  function seed(s) {
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  // --- Buildings, Lots & Static Obstacles ---

  const rand = seed(731),
    solids = [],
    buildings = [],
    lots = [],
    props = [];
  const paints = ['#ef8d78', '#89b8ad', '#dfb5a0', '#f5ca9a', '#aba2b9', '#e1cfc0', '#89aeb7'];
  function block(x, z, w, d, h, paint, type, sign = '') {
    const b = { x, z, w, d, h, paint, type, sign, seed: Math.floor(rand() * 65535) };
    if (type !== 'store' && ((x > 55 && x < 245) || sign === 'PALMA' || sign === 'OCEAN CLUB')) {
      b.h = h + 14 + (b.seed % 29);
    }
    if (type !== 'store' && x >= 245 && b.seed % 3 !== 0) b.h += 22 + (b.seed % 34);
    buildings.push(b);
    solids.push(b);
    return b;
  }
  const names = [
    'PALMA',
    'SUNDIAL',
    'AZURE',
    'MIRAGE',
    'OCEAN CLUB',
    'BAY RECORDS',
    'PARADISO',
    'LIDO',
    'RIVIERA',
    'NOVA',
  ];
  for (let i = 0; i < xs.length - 1; i++)
    for (let j = 0; j < 5; j++) {
      const x = xs[i] + 34,
        z = zs[j] + 34,
        park = (i === 1 && j === 2) || (i === 2 && j === 4);
      lots.push({ i, j, x, z, park });
      if (park) continue;
      if (i === 4 && j === 3) {
        block(x, z, 37, 36, 12, '#e794ad', 'deco', 'NEON GALLERIA');
        continue;
      }
      if (i === 5 && j === 1) {
        block(x, z, 31, 29, 10, '#81bfb6', 'store', 'ARCADE 88');
        continue;
      }
      if (i === 0 && j === 3) {
        block(29, 34, 27, 32, 11, '#f1b293', 'deco', 'PALMA');
        block(48, 19, 10, 11, 5, '#8ec3b5', 'store', 'CAFE');
        continue;
      }
      if (i === 0 && j === 2) {
        block(31, -34, 29, 33, 18, '#9bc9bd', 'deco', 'OCEAN CLUB');
        continue;
      }
      if (i === 0 && j === 4) {
        block(34, 102, 33, 28, 9, '#9dc8cb', 'deco', 'SURFSIDE');
        continue;
      }
      const h = i === 2 && j < 3 ? 20 + rand() * 23 : 7 + rand() * 15;
      block(
        x - 8,
        z - 7,
        19 + rand() * 5,
        19 + rand() * 5,
        h,
        paints[(i * 3 + j) % 7],
        i === 2 ? 'tower' : 'deco',
        i === 1 && j === 3
          ? 'BAY RECORDS'
          : i === 1 && j === 4
            ? 'PALMA AUTO'
            : names[(i * 3 + j) % 10]
      );
      block(
        x + 10,
        z + 12,
        15,
        12,
        4 + rand() * 6,
        paints[(i + j + 2) % 7],
        'store',
        names[(i * 4 + j + 3) % 10]
      );
    }

  // Thin tree trunks, shelters and street furniture share the movement collision grid.
  function prop(kind, x, z, size = 1) {
    props.push({ kind, x, z, size, seed: Math.floor(rand() * 1e5) });
    if (['palm', 'lamp', 'booth', 'kiosk'].includes(kind))
      solids.push({ x, z, w: kind === 'kiosk' ? 5 : 0.65, d: kind === 'kiosk' ? 3 : 0.65 });
  }
  for (let z = -215; z < 151; z += 13) {
    prop('palm', -12.6, z, 0.88 + rand() * 0.35);
    if (z % 2) prop('bench', -17, z);
  }
  for (const l of lots) {
    for (const f of [-1, 1]) {
      prop('palm', l.x - 21, l.z + f * 16, 0.74 + rand() * 0.3);
      prop('lamp', l.x + f * 16, l.z - 24);
    }
    if (l.park)
      for (let k = 0; k < 10; k++)
        prop(
          k % 3 ? 'palm' : 'bench',
          l.x + (rand() - 0.5) * 32,
          l.z + (rand() - 0.5) * 32,
          0.8 + rand() * 0.35
        );
  }
  for (let z = -186; z < 145; z += 29) {
    prop('umbrella', -31 - rand() * 7, z, 1);
    prop('towel', -35, z + 2);
  }
  prop('kiosk', -20, -87);
  prop('kiosk', -20, 91);

  for (const x of xs)
    for (const z of zs)
      for (const f of [-1, 1]) solids.push({ x: x + 8.75 * f, z: z + 8.75 * f, w: 0.65, d: 0.65 });

  // --- Landmarks, Beach, Sea, Docks & Interiors ---

  const stops = {
    hotel: { x: 9.5, z: 32, label: 'Palma Hotel' },
    club: { x: 9.5, z: -38, label: 'Ocean Club' },
    beach: { x: -9.8, z: 94, label: 'Coral Beach' },
    records: { x: 78, z: 26, label: 'Bay Records' },
    park: { x: 100, z: -58, label: 'Marina Gardens' },
    lookout: { x: 195, z: -165, label: 'Skyline Lookout' },
  };
  const docks = [
    { x: -45, z: 44, label: 'South Jetty' },
    { x: -45, z: -145, label: 'North Jetty' },
  ];
  const sea = p =>
    p &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.z) &&
    p.x >= -130 &&
    p.x <= -44 &&
    p.z >= -211 &&
    p.z <= 141;

  const rooms = [
    {
      id: 'lobby',
      label: 'Palma Hotel',
      host: 'Alma',
      job: 'guestlist',
      color: '#eb8bab',
      wall: '#8abfb7',
      b: buildings.find(b => b.x === 29 && b.z === 34),
      pitch:
        'The rooftop band starts at midnight. Take our guest list to Cleo at Bay Records and bring back the stamped copy.',
    },
    {
      id: 'vinylroom',
      label: 'Bay Records',
      host: 'Cleo',
      job: 'testpress',
      color: '#65d3ce',
      wall: '#8a789e',
      b: buildings.find(b => b.sign === 'BAY RECORDS' && b.x === 94 && b.z === 27),
      pitch:
        'I pressed one copy of our new single. Take it to Alma at the hotel and bring me her listening notes.',
    },
    {
      id: 'cafe',
      label: 'Palma Café',
      host: 'Luis',
      job: 'breakfast',
      color: '#f6b369',
      wall: '#aba0be',
      b: buildings.find(b => b.sign === 'CAFE'),
      pitch:
        'The hotel desk ordered breakfast for the night shift. Deliver the box to Alma, then come back for your pay.',
    },
  ];
  rooms.push(
    {
      id: 'mall',
      label: 'Neon Galleria',
      host: 'Luz',
      job: 'opening',
      color: '#f489c9',
      wall: '#78b4ba',
      b: buildings.find(b => b.sign === 'NEON GALLERIA'),
      pitch:
        'Opening night starts in an hour. Bring the guest passes to Alma and return with the hotel reservations.',
    },
    {
      id: 'arcade',
      label: 'Arcade 88',
      host: 'Dex',
      job: 'tournament',
      color: '#89dbe6',
      wall: '#9d85aa',
      b: buildings.find(b => b.sign === 'ARCADE 88'),
      pitch:
        'The tournament needs a sound check. Take our music cue to Cleo and bring the approved mix back.',
    }
  );
  for (const r of rooms) {
    r.x = r.b.x - r.b.w / 2 - 1.2;
    r.z = r.b.z;
    if (r.id === 'cafe') {
      r.x = r.b.x;
      r.z = r.b.z - r.b.d / 2 - 1.2;
    }
    r.room = r.id;
  }

  const film = [
    { x: -20, z: 18 },
    { x: 102, z: -43 },
    { x: 163, z: 102 },
    { x: -21, z: -160 },
    { x: 188, z: -178 },
  ];
  const garage = { x: 77.8, z: 94, label: 'Palma Auto' };

  // --- Road Graph, Sidewalk Corners & Traffic Signals ---

  const corner = (i, j, c) => ({
    x: xs[i] + [10.7, 57.3, 57.3, 10.7][c],
    z: zs[j] + [10.7, 10.7, 57.3, 57.3][c],
  });
  const roadNode = (i, j) => ({ x: xs[i], z: zs[j], i, j });
  function neighbors(n) {
    return [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ]
      .map(([a, b]) => [n.i + a, n.j + b])
      .filter(([i, j]) => xs[i] != null && zs[j] != null)
      .map(([i, j]) => roadNode(i, j));
  }
  function lane(a, b) {
    const h = Math.atan2(b.x - a.x, a.z - b.z);
    return { h, dx: Math.sin(h), dz: -Math.cos(h), rx: Math.cos(h) * 3.25, rz: Math.sin(h) * 3.25 };
  }
  function signal(x, z, t) {
    return (t + (Math.round(x / 68) * 3 + Math.round(z / 68) * 2) + 1600) % 16;
  }

  return {
    xs,
    zs,
    TAU,
    clamp,
    dist,
    angle,
    seed,
    solids,
    buildings,
    lots,
    props,
    stops,
    docks,
    sea,
    rooms,
    film,
    garage,
    corner,
    roadNode,
    neighbors,
    lane,
    signal,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCEnv;
