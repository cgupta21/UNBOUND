const PCRenderVehicles = (() => {
  // --- Vehicle, Police & Character Meshes ---

  function createVehicleModels({ Geo, tint }) {
    const ta = Math.PI * 2;

    function carModel(color, style) {
      const g = new Geo();
      const w = style === 1 ? 1.03 : 1.08,
        d = style === 2 ? 2.2 : 2.38;
      // Body rings shape the taper of the nose and the bevel along the fenders.
      const ring = (y, width, length, clip) => [
        [-width + clip, y, -length],
        [width - clip, y, -length],
        [width, y, -length + clip],
        [width, y, length - clip],
        [width - clip, y, length],
        [-width + clip, y, length],
        [-width, y, length - clip],
        [-width, y, -length + clip],
      ];
      const rings = [
        ring(0.31, w - 0.12, d - 0.05, 0.26),
        ring(0.5, w, d, 0.27),
        ring(0.86, w, d - 0.1, 0.31),
        ring(0.96, w - 0.1, d - 0.23, 0.32),
      ];
      for (let j = 0; j < 3; j++)
        for (let k = 0; k < 8; k++) {
          const n = (k + 1) % 8;
          g.quad(
            rings[j][k],
            rings[j][n],
            rings[j + 1][n],
            rings[j + 1][k],
            tint(color, [0.55, 0.89, 1.04][j] * (k > 4 ? 1 : 0.91))
          );
        }
      for (let k = 0; k < 8; k++)
        g.tri([0, 0.96, 0], rings[3][k], rings[3][(k + 1) % 8], tint(color, 1.04));
      g.box(0, 0.43, -d + 0.03, w * 1.7, 0.12, 0.12, '#d3c1a9');
      g.box(0, 0.42, d - 0.03, w * 1.75, 0.12, 0.12, '#c9bbaa');
      g.box(0, 0.59, -d + 0.055, 0.72, 0.15, 0.06, '#38444b');
      for (const n of [-1, 1]) {
        g.box(n * 0.71, 0.67, -d + 0.075, 0.45, 0.17, 0.085, '#ffdeab', 8);
        g.box(n * 0.72, 0.66, d - 0.078, 0.56, 0.14, 0.105, '#ed5643', 2);
        g.box(n * w, 0.49, 0, 0.06, 0.075, 3.4, '#d5bfa6');
        g.box(n * (w + 0.06), 1.08, -0.57, 0.19, 0.13, 0.28, color);
        g.box(n * (w - 0.03), 0.86, 0.53, 0.055, 0.052, 0.28, '#ebd2b9');
      }
      g.box(0, 0.38, d - 0.06, w * 1.69, 0.13, 0.24, '#333842');
      for (const side of [-1, 1]) {
        g.beam(
          [side * 0.78, 0.35, d - 0.12],
          [side * 0.78, 0.35, d + 0.09],
          0.08,
          0.085,
          '#83858b',
          10
        );
        for (let strip = 0; strip < 3; strip++)
          g.box(side * 0.71, 0.66 + strip * 0.047, d - 0.006, 0.48, 0.018, 0.024, '#ff544c', 2);
      }
      g.box(0, 0.53, d + 0.005, 0.43, 0.16, 0.03, '#f0c88b', 2);
      const tall = style === 1 ? 1.66 : 1.47,
        front = -0.99,
        rear = style === 1 ? 1.64 : 1.25,
        rf = -0.51,
        rb = style === 1 ? 1.33 : 0.78,
        ww = w - 0.14,
        tw = ww - 0.16;
      const A = [-ww, 0.95, front],
        B = [ww, 0.95, front],
        C = [tw, tall, rf],
        D = [-tw, tall, rf],
        E = [-ww, 0.95, rear],
        F = [ww, 0.95, rear],
        H = [-tw, tall, rb],
        I = [tw, tall, rb];
      g.quad(A, B, C, D, '#586e80', 9);
      g.quad(E, F, I, H, '#394f60', 9);
      g.quad(A, E, H, D, '#657d80');
      g.quad(B, F, I, C, '#3c535d');
      g.quad(D, C, I, H, color);
      for (const [a, b] of [
        [A, D],
        [B, C],
        [E, H],
        [F, I],
        [D, C],
        [C, I],
        [D, H],
      ])
        g.beam(a, b, 0.045, 0.045, color, 4);
      for (const s of [-1, 1])
        g.beam([s * ww, 0.96, 0.34], [s * tw, tall, 0.26], 0.045, 0.045, '#3e4548', 4);
      for (const side of [-1, 1])
        for (const zz of [-1.46, 1.44]) {
          const a = [side * (w - 0.17), 0.46, zz],
            b = [side * (w + 0.045), 0.46, zz];
          g.beam(a, b, 0.39, 0.39, '#30333d', 12);
          g.beam(b, [side * (w + 0.053), 0.46, zz], 0.22, 0.22, '#c4bba9', 10);
          g.beam(
            [side * (w + 0.056), 0.46, zz],
            [side * (w + 0.068), 0.46, zz],
            0.1,
            0.1,
            '#616871',
            8
          );
        }
      return g.upload();
    }

    function speedboat(color, police = false) {
      const g = new Geo();
      const ring = [
        [-1.12, 1.95],
        [1.12, 1.95],
        [1.05, -0.85],
        [0.64, -2.2],
        [0, -2.85],
        [-0.64, -2.2],
        [-1.05, -0.85],
      ];
      for (let i = 0; i < ring.length; i++) {
        const [x, z] = ring[i],
          [a, b] = ring[(i + 1) % ring.length];
        g.quad(
          [x * 0.65, -0.12, z * 0.9],
          [a * 0.65, -0.12, b * 0.9],
          [a, 0.58, b],
          [x, 0.58, z],
          color
        );
        g.tri([0, 0.58, 0], [x, 0.58, z], [a, 0.58, b], police ? '#4c5056' : '#f8dbbc');
      }
      if (police) {
        g.box(0, 1.43, 0, 1.24, 0.08, 0.85, '#292d33');
        g.box(0, 0.87, -0.39, 1.02, 0.53, 0.055, '#4c6371', 9);
      }
      if (police)
        for (const side of [-1, 1]) {
          g.box(side * 1.09, 0.4, 0.55, 0.09, 0.13, 2.35, '#f1e4cd');
          g.beam([side * 0.54, 0.6, 0], [side * 0.49, 1.43, 0], 0.05, 0.05, '#292c33', 6);
        }
      g.box(0, 0.6, 0.28, 1.64, 0.14, 1.7, '#67586e');
      g.box(0, 0.75, 0.7, 1.35, 0.3, 0.36, '#eec0aa');
      g.box(0, 0.73, -0.5, 1.35, 0.41, 0.12, '#7dadba');
      g.box(0, 0.18, 2.04, 0.54, 0.64, 0.43, '#454a5a');
      return g.upload();
    }

    function helicopter() {
      const g = new Geo();
      g.box(0, 0.45, 0, 1.65, 1.25, 2.6, '#24282f');
      for (const side of [-1, 1]) {
        const nose = [0, 0.59, -2.09],
          chin = [side * 0.65, 0.61, -1.78],
          rim = [side * 0.81, 1.02, -1.54],
          roof = [side * 0.66, 1.56, -1.12],
          mid = [0, 1.56, -1.18];
        g.tri(nose, chin, rim, '#282e35');
        g.quad(nose, rim, roof, mid, '#405667', 9);
        g.beam(nose, mid, 0.026, 0.026, '#20252a', 5);
        g.quad(
          [side * 0.833, 1.03, -1.27],
          [side * 0.833, 1.03, -0.22],
          [side * 0.833, 1.5, -0.18],
          [side * 0.833, 1.5, -1.18],
          '#465969',
          9
        );
      }
      g.box(0, 1.48, -0.55, 1.7, 0.21, 2.4, '#343940');
      g.beam([0, 0.97, 0.9], [0, 1.34, 4.6], 0.48, 0.16, '#31353d', 8);
      g.box(0, 1.35, 4.34, 0.13, 0.82, 0.59, '#e1c7ab');
      g.box(0, 1.29, 3.55, 1.85, 0.12, 0.45, '#657993');
      g.box(0, 1.7, 0, 0.19, 0.55, 0.19, '#425064');
      for (const k of [-1, 1]) {
        g.box(k * 0.78, 0.03, 0, 0.13, 0.12, 2.8, '#485064');
        for (const z of [-0.82, 0.81])
          g.beam([k * 0.76, 0.12, z], [k * 0.58, 0.55, z], 0.06, 0.06, '#556477');
        g.box(k * 0.84, 0.82, 0.1, 0.04, 0.18, 1.95, '#f0dfc5');
      }
      return g.upload();
    }

    function blades() {
      const g = new Geo();
      g.box(0, 0, 0, 7.6, 0.06, 0.18, '#414651');
      g.box(0, 0, 0, 0.18, 0.06, 7.6, '#414651');
      return g.upload();
    }

    function motorcycle(color) {
      const g = new Geo();
      for (const z of [-0.84, 0.83]) {
        g.beam([-0.135, 0.4, z], [0.135, 0.4, z], 0.37, 0.37, '#343641', 16);
        g.beam([-0.15, 0.4, z], [0.15, 0.4, z], 0.21, 0.21, '#b1aaa0', 12);
      }
      g.box(0, 0.52, 0, 0.46, 0.44, 0.72, '#464c53');
      g.box(0, 0.91, -0.25, 0.54, 0.27, 0.57, color);
      g.box(0, 0.94, 0.38, 0.42, 0.16, 0.65, '#403d43');
      for (const s of [-1, 1]) {
        g.beam([s * 0.14, 0.4, -0.84], [s * 0.17, 1.25, -0.48], 0.05, 0.055, '#d2c3ab');
        g.beam([s * 0.13, 0.42, 0.83], [s * 0.13, 0.7, -0.12], 0.07, 0.07, color);
      }
      g.box(0, 1.19, -0.53, 0.78, 0.07, 0.1, '#545459');
      g.box(0, 1.02, -0.65, 0.26, 0.19, 0.12, '#ffd994', 2);
      g.box(0, 0.89, 0.83, 0.28, 0.09, 0.12, '#fd6554', 2);
      return g.upload();
    }

    function rider() {
      const g = new Geo();
      g.box(0, 1.13, 0.23, 0.48, 0.57, 0.34, '#c97556');
      g.box(0, 1.69, 0.18, 0.34, 0.34, 0.34, '#594f55');
      g.box(0, 1.78, -0.005, 0.32, 0.12, 0.03, '#384951');
      for (const s of [-1, 1]) {
        g.beam([s * 0.22, 1.53, 0.19], [s * 0.33, 1.23, -0.49], 0.1, 0.07, '#ae795e');
        g.beam([s * 0.13, 1.15, 0.24], [s * 0.27, 0.69, -0.1], 0.13, 0.12, '#465363');
      }
      return g.upload();
    }

    function personModel(color, skin, k, protest = false, rig) {
      const g = new Geo(),
        pants = k % 2 ? '#465567' : '#3b3746',
        hair = k % 3 ? '#41342f' : '#77523b';
      // Elliptical cross sections define the jaw, waist and shoulders.
      function form(rows, col) {
        const ring = (row, i) => {
          const a = (i * ta) / 10;
          return [Math.cos(a) * row[1], row[0], Math.sin(a) * row[2]];
        };
        for (let j = 1; j < rows.length; j++)
          for (let i = 0; i < 10; i++)
            g.quad(
              ring(rows[j - 1], i),
              ring(rows[j - 1], i + 1),
              ring(rows[j], i + 1),
              ring(rows[j], i),
              tint(col, 0.85 + 0.15 * Math.cos((i * ta) / 10))
            );
      }
      rig?.part(g, 0);
      form(
        [
          [0.78, 0.18, 0.13],
          [0.91, 0.21, 0.15],
          [1.08, 0.19, 0.135],
          [1.3, 0.265, 0.16],
          [1.39, 0.235, 0.135],
          [1.43, 0.1, 0.09],
        ],
        color
      );
      g.beam([0, 1.37, 0], [0, 1.52, 0], 0.092, 0.082, skin, 10);
      rig?.part(g, 1);
      form(
        [
          [1.47, 0.068, 0.09],
          [1.53, 0.126, 0.14],
          [1.65, 0.15, 0.149],
          [1.74, 0.137, 0.137],
          [1.8, 0.07, 0.09],
        ],
        skin
      );
      form(
        [
          [1.7, 0.151, 0.15],
          [1.77, 0.145, 0.143],
          [1.815, 0.097, 0.1],
          [1.83, 0.005, 0.005],
        ],
        hair
      );
      g.box(0, 1.585, -0.145, 0.045, 0.055, 0.04, skin);
      for (const side of [-1, 1]) {
        const leg = side < 0 ? 2 : 7;
        rig?.part(g, 1);
        g.box(side * 0.057, 1.655, -0.139, 0.036, 0.011, 0.014, '#403735');
        rig?.part(g, leg);
        g.beam([side * 0.118, 0.86, 0], [side * 0.13, 0.47, -0.015], 0.126, 0.096, pants, 9);
        rig?.part(g, leg + 1);
        g.beam([side * 0.13, 0.47, -0.015], [side * 0.14, 0.13, 0.015], 0.096, 0.075, pants, 9);
        rig?.part(g, leg + 2);
        g.box(side * 0.14, 0.035, -0.044, 0.18, 0.115, 0.29, '#443f43');
        const raised = protest && side === 1,
          elbow = [side * (raised ? 0.43 : 0.303), raised ? 1.49 : 1.04, -0.028];
        rig?.part(g, leg + 3);
        g.beam([side * 0.216, 1.335, 0], elbow, 0.108, 0.082, color, 9);
        rig?.part(g, leg + 4);
        g.beam(
          elbow,
          [side * (raised ? 0.52 : 0.306), raised ? 1.78 : 0.79, -0.092],
          0.077,
          0.052,
          skin,
          9
        );
      }
      return rig ? rig.upload(g) : g.upload();
    }

    function patrolLivery() {
      const g = new Geo();
      for (const side of [-1, 1]) {
        for (const axle of [-1.46, 1.44])
          for (let i = 0; i < 8; i++) {
            const a = (i * ta) / 8,
              xx = side * 1.1;
            g.beam(
              [xx, 0.46, axle],
              [xx, 0.46 + 0.235 * Math.cos(a), axle + 0.235 * Math.sin(a)],
              0.018,
              0.014,
              '#e1ded5',
              4
            );
          }
        g.box(side * 1.044, 0.62, 0.08, 0.06, 0.17, 2.15, '#f0dfc5');
        g.box(side * 0.81, 0.97, 1.84, 0.1, 0.18, 0.14, '#25272d');
      }
      g.box(0, 1.14, 1.85, 1.97, 0.09, 0.37, '#262930');
      g.beam([0.68, 1.59, 0.68], [0.79, 2.03, 0.86], 0.025, 0.015, '#272831', 5);
      return g.upload();
    }

    return {
      carModel,
      speedboat,
      helicopter,
      blades,
      motorcycle,
      rider,
      personModel,
      patrolLivery,
    };
  }

  return { createVehicleModels };
})();
