const PCRenderPlayer = (() => {
  const { floor, launchSpeed } =
    typeof PCMotion !== 'undefined' ? PCMotion : require('../motion.js');
  const mix = (a, b, t) => a + (b - a) * t;
  const tau = 2 * Math.PI;
  const ease = t => t * t * (3 - 2 * t);
  // A planted ankle travels backwards in model space by exactly the
  // distance the player has travelled. Only the recovery foot lifts.
  function stride(phase, run, out) {
    const length = 1.62 + 0.86 * run,
      contact = 0.62 / length;
    const t = Math.max(0, (phase - contact) / (1 - contact));
    out.z = t ? 0.31 - 0.62 * ease(t) : phase * length - 0.31;
    out.lift = Math.sin(Math.PI * t) ** 2 * (0.15 + 0.22 * run);
  }

  function skeleton() {
    // Rigid rotations in the local sagittal plane. Pivot in bind pose,
    // then translate the joint to its parent's animated endpoint.
    const bones = new Float32Array(12 * 4),
      feet = [{}, {}];
    function joint(id, y, z, angle, bindY, bindZ = 0) {
      const i = id * 4,
        c = Math.cos(angle),
        s = Math.sin(angle);
      bones[i] = c;
      bones[i + 1] = s;
      bones[i + 2] = y - c * bindY + s * bindZ;
      bones[i + 3] = z - s * bindY - c * bindZ;
    }
    function pose(m, time) {
      const w = m.weight,
        run = m.run,
        swim = m.swim;
      const breath = Math.sin(time * 2.65) * (1 - w);
      const flight = m.air ? Math.max(0, Math.min(1, 1 - m.vy / launchSpeed)) : 1;
      const jump = m.air ? Math.min(1, m.height * 5) * ease(Math.min(1, flight * 3)) : 0;
      const load = Math.sin((Math.PI * m.land) / 0.18);
      const cadence = m.phase * tau;
      const bob = -0.034 * Math.cos(2 * cadence) * w;
      const lean = mix(
        -0.015 - 0.012 * breath - w * (0.07 + run * 0.12) - 0.17 * load - 0.12 * jump,
        -0.18 - w * 0.78,
        swim
      );
      let hip = 0.815 + breath * 0.008 + w * (-0.024 + 0.024 * run) + bob - load * 0.135;
      for (let k = 0; k < 2; k++) {
        const f = feet[k],
          side = k ? 1 : -1;
        stride((m.phase + k * 0.5) % 1, run, f);
        const lead = side === m.lead;
        f.z = mix(f.z * w, lead ? -0.21 : 0.35, jump);
        f.y = 0.095 + mix(f.lift * w, lead ? 0.32 : 0.16, jump);
        // Respect maximum leg extension at heel strike.
        hip = Math.min(hip, f.y + Math.sqrt(0.729 ** 2 - f.z ** 2));
      }
      hip = mix(hip, -0.43 + 0.22 * w + 0.026 * Math.sin(m.stroke * 2), swim);
      joint(0, hip, 0, lean, 0.86);
      joint(1, hip + 0.6 * Math.cos(lean), 0.6 * Math.sin(lean), lean * 0.25, 1.46);
      for (let k = 0; k < 2; k++) {
        const side = k ? 1 : -1,
          leg = 2 + k * 5,
          f = feet[k];
        const kick = side * Math.sin(m.stroke * 2);
        const ankleY = mix(f.y, hip - 0.62 + 0.48 * w + 0.09 * kick, swim);
        const ankleZ = mix(f.z, 0.18 + 0.48 * w, swim);
        const dy = hip - ankleY,
          dz = -ankleZ;
        const d = Math.min(0.73, Math.hypot(dy, dz));
        // Solve the hip/knee triangle for the original 39 and 34 cm bones.
        const thigh =
          Math.atan2(dz, dy) + Math.acos(Math.min(1, (d * d + 0.39 ** 2 - 0.34 ** 2) / (0.78 * d)));
        const kneeY = hip - 0.39 * Math.cos(thigh),
          kneeZ = -0.39 * Math.sin(thigh);
        const shin = Math.atan2(kneeZ - ankleZ, kneeY - ankleY);
        joint(leg, hip, 0, thigh - Math.atan2(0.015, 0.39), 0.86);
        joint(leg + 1, kneeY, kneeZ, shin + Math.atan2(0.03, 0.34), 0.47, -0.015);
        joint(leg + 2, ankleY, ankleZ, -f.lift * 0.65 * w - jump * 0.18 - swim * 0.8, 0.13, 0.015);

        const armSwing = (side === m.lead ? -1 : 1) * 0.85;
        const swing = mix(
          Math.sin(cadence - (Math.PI * 0.62) / (1.62 + 0.86 * run)) *
            -side *
            w *
            (0.48 + 0.32 * run),
          armSwing,
          jump
        );
        const stroke = m.stroke + (k ? Math.PI : 0);
        const shoulderY = hip + 0.475 * Math.cos(lean),
          shoulderZ = 0.475 * Math.sin(lean);
        const arm = mix(
          swing - 0.08 - 0.28 * w * run + 0.04 * breath + load * 0.25,
          mix(0.65 + 0.35 * Math.cos(stroke), 0.75 + 1.6 * Math.sin(stroke), w),
          swim
        );
        const bend = mix(
          0.16 + w * (0.26 + 0.67 * run) + jump * 0.6,
          0.65 + 0.24 * Math.sin(stroke),
          swim
        );
        joint(leg + 3, shoulderY, shoulderZ, arm - Math.atan2(0.028, 0.295), 1.335);
        joint(
          leg + 4,
          shoulderY - 0.296 * Math.cos(arm),
          shoulderZ - 0.296 * Math.sin(arm),
          arm + bend - Math.atan2(0.064, 0.25),
          1.04,
          -0.028
        );
      }
      return bones;
    }
    return pose;
  }

  // One cached mesh, one upload per visible player, one draw call. Leave
  // the static NPC meshes and the shared city shader untouched.
  function create({ gl, draw, personModel }) {
    const parts = [],
      pose = skeleton();
    let source, vertices;
    const model = personModel('#d77d5a', '#b68263', 1, false, {
      part(g, id) {
        parts.push({ start: g.data.length, id });
      },
      upload(g) {
        source = new Float32Array(g.data);
        vertices = source.slice();
        parts.push({ start: source.length });
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
        return { buf, n: vertices.length / 9 };
      },
    });
    return game => {
      const m = game.motion,
        p = game.inside || game.player;
      const bones = pose(m, game.time);
      for (let k = 0; k < parts.length - 1; k++) {
        const part = parts[k],
          j = part.id * 4,
          c = bones[j],
          s = bones[j + 1];
        for (let i = part.start; i < parts[k + 1].start; i += 9) {
          const y = source[i + 1],
            z = source[i + 2];
          vertices[i + 1] = c * y - s * z + bones[j + 2];
          vertices[i + 2] = s * y + c * z + bones[j + 3];
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, model.buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices);
      draw(model, p.x, floor(p, game.inside) + 0.005 + m.height, p.z, p.h);
    };
  }
  return { create, skeleton, stride };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCRenderPlayer;
