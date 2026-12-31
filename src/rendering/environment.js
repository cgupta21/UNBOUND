const PCRenderEnv = (() => {
  // --- Sign Atlas, City Scenery, Buildings, Roads & Interiors ---

  function createEnvironment({
    gl,
    Geo,
    tint,
    seed,
    xs,
    zs,
    buildings,
    lots,
    props,
    docks,
    rooms,
    setLabels,
  }) {
    const pi = Math.PI,
      ta = pi * 2;

    const labels = [
      ...new Set([
        ...buildings.map(b => b.sign),
        'UNBOUND',
        'BEACH CLUB',
        'RECORDS',
        'OCEAN DRIVE',
        'SURF SHOP',
      ]),
    ];
    setLabels(labels);

    const sheet = document.createElement('canvas');
    sheet.width = 1024;
    sheet.height = 1024;
    const art = sheet.getContext('2d');
    labels.forEach((s, i) => {
      const x = (i % 2) * 512,
        y = Math.floor(i / 2) * 96;
      art.fillStyle = i % 3 === 0 ? '#326764' : i % 3 === 1 ? '#994d57' : '#51536c';
      art.fillRect(x, y, 512, 96);
      art.strokeStyle = '#eed29d';
      art.lineWidth = 3;
      art.strokeRect(x + 7, y + 6, 498, 84);
      art.fillStyle = '#ffedc3';
      art.textAlign = 'center';
      art.textBaseline = 'middle';
      art.font = 'italic 900 52px Georgia';
      art.fillText(s, x + 256, y + 46, 474);
    });
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, sheet);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

    function palm(g, p) {
      const { x, z, size: s } = p,
        r = seed(p.seed),
        h = (7 + r() * 2) * s,
        lean = (r() - 0.5) * 1.7,
        top = [x + lean, h, z + 0.6];
      const shadowY = 0.224,
        sx = top[0] + h * 0.29,
        sz = top[2] + h * 0.51;
      g.quad(
        [x - 0.18, shadowY, z],
        [x + 0.18, shadowY, z],
        [sx + 0.1, shadowY, sz],
        [sx - 0.1, shadowY, sz],
        '#b09b81'
      );
      g.beam([x, 0.18, z], [x + lean * 0.32, h * 0.57, z + 0.17], 0.3 * s, 0.23 * s, '#987a61', 7);
      g.beam([x + lean * 0.32, h * 0.57, z + 0.17], top, 0.23 * s, 0.15 * s, '#a78a6c', 7);
      for (let i = 0; i < 12; i++) {
        const a = i * 2.399 + r() * 0.32,
          L = (2.65 + r() * 1.9) * s,
          hi = (1.1 + r() * 0.95) * s,
          drop = (1.1 + r() * 1.4) * s,
          dx = Math.cos(a),
          dz = Math.sin(a),
          color = ['#558259', '#486f50', '#638a54', '#77935b'][i % 4];
        const pt = t => [
          top[0] + dx * L * t,
          top[1] + Math.sin(t * pi) * hi - drop * t * t,
          top[2] + dz * L * t,
        ];
        const tip = pt(1);
        g.tri(
          [sx, shadowY, sz],
          [sx + dx * 1.8 - dz * 0.28, shadowY, sz + dz * 1.8 + dx * 0.28],
          [sx + tip[0] - top[0], shadowY, sz + tip[2] - top[2]],
          '#b09b81'
        );
        for (let k = 0; k < 8; k++) {
          const t = k / 8,
            en = (k + 1) / 8,
            start = pt(t),
            end = pt(en),
            mid = pt(t + 0.04),
            width = (0.13 + 0.55 * Math.sin((t + 0.1) * pi)) * s;
          for (const dir of [-1, 1]) {
            const outer = [
              mid[0] - dz * width * dir + dx * 0.54,
              mid[1] - width * 0.68,
              mid[2] + dx * width * dir + dz * 0.54,
            ];
            g.tri(start, outer, end, dir === 1 ? color : tint(color, 0.84));
          }
          g.quad(
            [start[0] - dz * 0.07, start[1], start[2] + dx * 0.07],
            [start[0] + dz * 0.07, start[1], start[2] - dx * 0.07],
            [end[0] + dz * 0.04, end[1], end[2] - dx * 0.04],
            [end[0] - dz * 0.04, end[1], end[2] + dx * 0.04],
            tint(color, 1.12)
          );
        }
      }
    }

    function building(g, b) {
      const { x, z, w, d, h, sign } = b,
        family = b.seed % 4;
      const stone = ['#7796a0', '#a89b94', '#88859b', '#758c87'][family];
      const trim = tint(stone, 1.25),
        bayWidth = [2.7, 1.85, 3.5, 2.35][family];
      function tier(bottom, top, width, depth) {
        const bevel = Math.min(width, depth) * (family === 0 ? 0.19 : 0.035);
        const l = x - width / 2,
          r = x + width / 2,
          n = z - depth / 2,
          f = z + depth / 2;
        const outline = [
          [l + bevel, f],
          [r - bevel, f],
          [r, f - bevel],
          [r, n + bevel],
          [r - bevel, n],
          [l + bevel, n],
          [l, n + bevel],
          [l, f - bevel],
        ];
        for (let i = 0; i < outline.length; i++) {
          const [ax, az] = outline[i],
            [bx, bz] = outline[(i + 1) % outline.length];
          const A = [ax, bottom, az],
            B = [bx, bottom, bz],
            C = [bx, top, bz],
            D = [ax, top, az];
          const length = Math.hypot(bx - ax, bz - az),
            bays = Math.max(1, Math.round(length / bayWidth));
          const floors = Math.max(1, Math.round((top - bottom) / 3.1)),
            u = (b.seed % 19) + i * 7;
          const col = tint(stone, 0.87 + (0.16 * (bz - az)) / length + (0.09 * (bx - ax)) / length);
          g.tri(A, B, C, col, [7, 10, 11, 12][family], [
            [u, 0],
            [u + bays, 0],
            [u + bays, floors],
          ]);
          g.tri(A, C, D, col, [7, 10, 11, 12][family], [
            [u, 0],
            [u + bays, floors],
            [u, floors],
          ]);
          g.tri([x, top, z], D, C, trim);
          if (family === 1 && length > 5)
            for (let j = 1; j < bays; j += 2) {
              const xx = ax + ((bx - ax) * j) / bays,
                zz = az + ((bz - az) * j) / bays;
              g.box(xx, bottom, zz, 0.23, top - bottom, 0.23, trim);
            }
        }
      }
      if (family === 2 && h > 13) {
        tier(0.2, h * 0.64, w, d);
        tier(h * 0.64, h * 0.85, w * 0.84, d * 0.84);
        tier(h * 0.85, h, w * 0.64, d * 0.64);
      } else {
        tier(0.2, h, w, d);
        if (family === 3)
          for (let y = 6; y < h; y += 6.2) g.box(x, y, z, w + 0.12, 0.18, d + 0.12, trim);
      }
      g.box(x, h, z, w * 0.48, 0.85, d * 0.46, stone);
      if (h > 36 && family === 1)
        g.beam([x, h + 0.85, z], [x, h + 5, z], 0.13, 0.045, '#607078', 6);
      if (!sign) return;
      const front = z + d / 2,
        sw = Math.min(w * 0.8, 13);
      g.box(x, 2.82, front + 0.53, sw + 0.6, 0.21, 1.22, trim);
      g.box(x, 0.21, front + 0.04, sw * 0.7, 2.56, 0.15, '#314750', 6);
      g.sign(
        [x - sw / 2, 3.05, front + 0.15],
        [x + sw / 2, 3.05, front + 0.15],
        [x + sw / 2, 4.64, front + 0.15],
        [x - sw / 2, 4.64, front + 0.15],
        sign
      );
      const left = x - w / 2;
      g.sign(
        [left - 0.15, 3.05, z - sw / 2],
        [left - 0.15, 3.05, z + sw / 2],
        [left - 0.15, 4.64, z + sw / 2],
        [left - 0.15, 4.64, z - sw / 2],
        sign
      );
    }

    const base = new Geo(),
      chunks = new Map();
    function chunk(x, z) {
      const key = Math.floor(x / 55) + ',' + Math.floor(z / 55);
      if (!chunks.has(key))
        chunks.set(key, {
          g: new Geo(),
          x: (Math.floor(x / 55) + 0.5) * 55,
          z: (Math.floor(z / 55) + 0.5) * 55,
        });
      return chunks.get(key).g;
    }

    base.ground(196, -34, 465, 382, '#bbad99', -0.08);
    base.ground(-612, -52, 1140, 1440, '#4b999b', -0.16, 3);
    base.ground(-31, -34, 23, 385, '#e6c393', -0.04);
    base.ground(-17, -34, 8, 382, '#d8ac91', 0.12);
    base.ground(-10.8, -34, 5.6, 382, '#e0c9b0', 0.13);
    for (let z = -224; z < 155; z += 4)
      base.ground(-42 + Math.sin(z * 0.09) * 0.7, z, 2.4, 4.2, '#a9c9b6', -0.09);
    for (const x of xs) {
      base.ground(x, -34, 16, 365, '#424653', 0.005, 4);
      base.ground(x - 7.72, -34, 0.16, 365, '#e8c5a1', 0.02);
      base.ground(x + 7.72, -34, 0.16, 365, '#e8c5a1', 0.02);
    }
    for (const z of zs) base.ground(204, z, 424, 16, '#424653', 0.012, 4);
    for (const x of xs)
      for (let z = -214; z < 148; z += 6) {
        if (zs.every(s => Math.abs(s - z) > 10)) {
          base.ground(x - 0.19, z, 0.12, 6.01, '#f0c68a', 0.045);
          for (const lane of [-4, 4]) base.ground(x + lane, z, 0.14, 2.8, '#e0d9cc', 0.046);
          base.ground(x + 0.19, z, 0.12, 6.01, '#f0c68a', 0.045);
        }
      }
    for (const z of zs)
      for (let x = -6; x < 417; x += 6)
        if (xs.every(s => Math.abs(s - x) > 10)) base.ground(x, z, 3.6, 0.19, '#edc487', 0.045);
    for (const x of xs)
      for (const z of zs) {
        for (const f of [-1, 1])
          for (let k = -6; k <= 6; k += 2) {
            base.ground(x + k, z + f * 9.05, 0.65, 2.0, '#d3c8b9', 0.055);
            base.ground(x + f * 9.05, z + k, 2, 0.65, '#d3c8b9', 0.055);
          }
      }
    const lights = [];
    for (const x of xs)
      for (const z of zs)
        for (const f of [-1, 1]) {
          const px = x + 8.75 * f,
            pz = z + 8.75 * f,
            g = chunk(px, pz);
          g.beam([px, 0.18, pz], [px, 4.6, pz], 0.105, 0.083, '#697573');
          g.box(px, 3.42, pz, 0.54, 1.24, 0.5, '#41494b');
          lights.push({ x: px, z: pz, ix: x, iz: z, f });
        }
    for (const l of lots) {
      base.box(l.x, 0.025, l.z, 52, 0.15, 52, '#dec6ae');
      base.ground(l.x, l.z, 44, 44, l.park ? '#8da37b' : '#b9aa91', 0.19);
      if (l.park) {
        base.ground(l.x, l.z, 4, 43, '#d7be9c', 0.21);
        base.ground(l.x, l.z, 43, 4, '#d7be9c', 0.21);
      }
    }
    for (const b of buildings) {
      const g = chunk(b.x, b.z);
      g.ground(b.x + 2.8, b.z + 4, b.w + 2, b.d + 3, '#b1a08f', 0.207);
      building(g, b);
    }
    for (const p of props) {
      const g = chunk(p.x, p.z),
        { x, z } = p;
      switch (p.kind) {
        case 'palm':
          palm(g, p);
          break;
        case 'lamp':
          g.beam([x, 0.2, z], [x, 5.6, z], 0.11, 0.075, '#576767');
          g.beam([x, 5.5, z], [x, 5.7, z - 1.25], 0.085, 0.08, '#677575');
          g.box(x, 5.52, z - 1.3, 0.45, 0.15, 0.75, '#ffde93', 2);
          break;
        case 'bench':
          g.box(x, 0.55, z, 0.8, 0.14, 2, '#9e7258');
          g.box(x + 0.35, 0.67, z, 0.12, 0.52, 2, '#af8061');
          for (const f of [-0.65, 0.65]) g.box(x, 0.14, z + f, 0.55, 0.44, 0.12, '#4f6262');
          break;
        case 'kiosk':
          g.box(x, 0.18, z, 4.8, 2.5, 2.8, '#80b6ac');
          g.box(x, 2.68, z, 5.8, 0.36, 3.7, '#e89973');
          g.box(x + 2.42, 1, z, 0.04, 1.25, 2.3, '#44646a');
          g.sign(
            [x + 2.92, 2.64, z + 1.65],
            [x + 2.92, 2.64, z - 1.65],
            [x + 2.92, 3.26, z - 1.65],
            [x + 2.92, 3.26, z + 1.65],
            'SURF SHOP'
          );
          break;
        case 'towel':
          g.ground(x, z, 0.95, 2, '#d98974', 0.018);
          break;
        case 'umbrella':
          g.beam([x, 0, z], [x, 2.6, z], 0.07, 0.06, '#b28b68');
          for (let i = 0; i < 10; i++)
            g.tri(
              [x, 2.8, z],
              [x + 1.65 * Math.cos((i * ta) / 10), 2.1, z + 1.65 * Math.sin((i * ta) / 10)],
              [
                x + 1.65 * Math.cos(((i + 1) * ta) / 10),
                2.1,
                z + 1.65 * Math.sin(((i + 1) * ta) / 10),
              ],
              i % 2 ? '#e28c70' : '#f4d8ad'
            );
          break;
      }
    }

    // A distant silhouette gives each end of the playable avenues a skyline.
    const r = seed(911);
    for (let k = 0; k < 108; k++) {
      let x, z;
      if (k < 56) {
        x = -76 + r() * 430;
        z = -242 - r() * 85;
      } else {
        x = 447 + r() * 70;
        z = -265 + r() * 465;
      }
      const h = 12 + r() * 54,
        w = 6 + r() * 12,
        d = 7 + r() * 10;
      const g = chunk(x, z);
      building(g, { x, z, w, d, h, seed: k * 31 });
    }
    for (const l of [153, -220]) base.box(206, 0.05, l, 429, 0.95, 0.6, '#c7b099');
    base.box(422, 0.1, -34, 0.6, 1, 375, '#c7b099');
    for (const dock of docks) {
      for (let i = 0; i < 13; i++)
        base.box(-35 - i * 0.62, 0.1, dock.z, 0.59, 0.18, 2.1, '#ad886a');
      for (const z of [-1, 1]) base.box(-42, -0.18, dock.z + z, 0.22, 1.15, 0.22, '#e9c69f');
    }
    base.beam([-91, -0.1, -65], [-91, 1.9, -65], 0.6, 0.22, '#f5a343');
    base.box(-91, 1.92, -65, 0.4, 0.3, 0.4, '#ffdf88', 2);
    for (const room of rooms) {
      if (room.id === 'cafe') {
        base.box(room.x, 0.2, room.z + 0.85, 1.9, 2.65, 0.14, '#314a58');
        for (const n of [-1, 1])
          base.box(room.x + n, 0.2, room.z + 0.65, 0.09, 2.78, 0.16, room.color, 2);
        base.box(room.x, 2.91, room.z + 0.64, 2.1, 0.11, 0.17, room.color, 2);
        base.ground(room.x, room.z, 2.1, 1.65, room.color, 0.224);
        continue;
      }
      base.box(room.x + 0.85, 0.2, room.z, 0.14, 2.65, 1.9, '#314a58');
      for (const sign of [-1, 1])
        base.box(room.x + 0.65, 0.2, room.z + sign * 0.99, 0.16, 2.78, 0.09, room.color, 2);
      base.box(room.x + 0.64, 2.91, room.z, 0.17, 0.11, 2.1, room.color, 2);
      base.ground(room.x - 0.2, room.z, 1.65, 2.1, room.color, 0.224);
    }

    function interior(room) {
      const g = new Geo(),
        half = room.id === 'mall' ? 14 : 7;
      g.ground(0, 0, half * 2 + 1, 12, '#63526c');
      for (let x = -half; x <= half; x++)
        for (let z = -5; z <= 5; z++)
          g.ground(x, z, 0.98, 0.98, (x + z) % 2 ? '#c3a4aa' : '#efd0bb', 0.012);
      g.box(0, 0, -5.75, half * 2 + 1, 5, 0.26, room.wall);
      for (const side of [-1, 1]) g.box(side * (half + 0.4), 0, -0.1, 0.22, 4.5, 11.6, room.wall);
      for (const y of [0.3, 3.7, 4.1]) g.box(0, y, -5.54, 14.8, 0.08, 0.12, room.color, 2);
      g.box(0, 0, -2.55, 3.8, 0.87, 0.65, '#795267');
      g.box(0, 0.87, -2.55, 4, 0.12, 0.78, '#f4cdb1');
      g.box(0, 0.49, -2.18, 3.7, 0.055, 0.05, room.color, 2);
      if (room.id === 'mall')
        for (const x of [-10, 10]) {
          g.box(x, 0.2, -5.47, 6.6, 2.8, 0.16, '#456c80');
          g.box(x, 3.02, -5.4, 7, 0.22, 0.22, '#72ebdc', 2);
          for (const k of [-2, 0, 2]) g.box(x + k, 0, -5.25, 0.14, 3, 0.2, '#e5b9ae');
          g.ground(x, -3, 6, 1.35, '#e0a5ad', 0.03);
        }
      g.sign(
        [-2.7, 2.48, -5.5],
        [2.7, 2.48, -5.5],
        [2.7, 3.52, -5.5],
        [-2.7, 3.52, -5.5],
        room.b.sign
      );
      for (const side of [-1, 1])
        for (const z of [-1.6, 1.5]) {
          const x = side * 5.35;
          if (room.id === 'vinylroom') {
            g.box(x, 0, z, 2, 0.95, 1.2, '#855c69');
            for (let k = 0; k < 5; k++) {
              g.box(
                x,
                0.9,
                z - 0.45 + k * 0.19,
                1.15,
                0.65,
                0.09,
                ['#cf8394', '#e2bd89', '#61999c'][k % 3]
              );
              g.beam(
                [x, 1.28, z - 0.4 + k * 0.19],
                [x, 1.28, z - 0.37 + k * 0.19],
                0.24,
                0.24,
                '#3e414c',
                12
              );
            }
          } else if (room.id === 'arcade') {
            g.box(x, 0, z, 1.35, 1.85, 0.95, '#483960');
            g.box(x, 1.02, z + 0.5, 1, 0.72, 0.05, '#76eddc', 2);
            g.box(x, 0.82, z + 0.65, 1.32, 0.11, 0.5, '#e487b1');
            g.box(x, 1.92, z, 1.4, 0.24, 1, '#f1ae68', 2);
          } else if (room.id === 'cafe') {
            g.beam([x, 0.02, z], [x, 0.93, z], 0.14, 0.12, '#66656c');
            g.beam([x, 0.91, z], [x, 1.02, z], 0.83, 0.83, '#ebc399', 16);
            g.box(x + 0.9, 0.2, z, 0.55, 0.4, 0.6, '#b96d76');
            g.box(x - 0.9, 0.2, z, 0.55, 0.4, 0.6, '#b96d76');
          } else {
            g.box(x, 0.18, z, 2.15, 0.45, 1.15, '#b87686');
            g.box(x, 0.62, z + 0.47, 2.2, 0.5, 0.28, '#e19a9f');
          }
        }
      for (const x of [-5, 5])
        for (let k = 0; k < 7; k++) {
          const a = (k - 3) * 0.28;
          g.beam(
            [x, 1.2, -5.48],
            [x + Math.sin(a) * 1.6, 1.2 + Math.cos(a) * 1.6, -5.48],
            0.045,
            0.07,
            room.color,
            6
          );
        }
      g.ground(0, 4.25, 2.4, 1.15, room.color, 0.04);
      return g.upload();
    }

    base.disc(-24, 0.24, 49, 4.2, 4.2, '#597879', 30);
    for (const d of [-1, 1]) base.ground(-24 + d, 49, 0.36, 2.9, '#f7d4a2', 0.25);
    base.ground(-24, 49, 2, 0.36, '#f7d4a2', 0.25);
    const baseMesh = base.upload(),
      staticMeshes = [...chunks.values()].map(c => {
        // These meshes are already in world coordinates. Measure their actual
        // extent before upload releases the CPU copy of the vertex array.
        const data = c.g.data;
        const min = [Infinity, Infinity, Infinity],
          max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < data.length; i += 9)
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], data[i + k]);
            max[k] = Math.max(max[k], data[i + k]);
          }
        return { m: c.g.upload(), x: c.x, z: c.z, bounds: { min, max } };
      });

    function signalMesh(ns, ew) {
      const g = new Geo();
      for (const [dir, on] of [
        [0, ns],
        [1, ew],
      ])
        for (let k = 0; k < 3; k++) {
          const lit = k === on,
            col = lit ? ['#ff654d', '#ffcb59', '#6dd7a3'][k] : '#484d47',
            y = 4.4 - k * 0.36;
          if (dir === 0) g.box(0, y - 0.09, 0.257, 0.22, 0.18, 0.038, col, lit ? 2 : 0);
          else g.box(-0.276, y - 0.09, 0, 0.04, 0.18, 0.22, col, lit ? 2 : 0);
        }
      return g.upload();
    }

    const beacon = new Geo();
    for (let i = 0; i < 24; i++) {
      const a = (i * ta) / 24,
        b = ((i + 0.74) * ta) / 24;
      beacon.quad(
        [Math.cos(a) * 3, 0.25, Math.sin(a) * 3],
        [Math.cos(b) * 3, 0.25, Math.sin(b) * 3],
        [Math.cos(b) * 2.8, 0.25, Math.sin(b) * 2.8],
        [Math.cos(a) * 2.8, 0.25, Math.sin(a) * 2.8],
        '#ffcf69',
        2
      );
    }
    const beaconMesh = beacon.upload();

    const fGeo = new Geo();
    fGeo.box(0, 0.3, 0, 0.62, 0.52, 0.36, '#f7c34c', 2);
    fGeo.box(0, 0.55, 0, 0.64, 0.11, 0.38, '#3e5b60');
    const filmMesh = fGeo.upload();

    return {
      baseMesh,
      staticMeshes,
      lights,
      interior,
      signalMesh,
      beaconMesh,
      filmMesh,
    };
  }

  return { createEnvironment };
})();
