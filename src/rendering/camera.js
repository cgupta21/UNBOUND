const PCRenderCamera = (() => {
  const { intersection } =
    typeof PCCollision !== 'undefined' ? PCCollision : require('../collision.js');
  // --- Chase, On-Foot & Title Camera ---

  function createCamera({ canvas, buildings, angle }) {
    const eye = [0, 0, 0],
      target = [0, 0, 0],
      _e = [0, 0, 0],
      _t = [0, 0, 0],
      _forward = [0, 0, 0],
      _right = [0, 0, 0],
      _up = [0, 0, 0],
      _basis = [_right, _up, _forward],
      _out = { eye, right: _right, up: _up, forward: _forward, lens: 0.5, aspect: 1 };
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
    let init = false,
      followH = 0,
      aspect = 1,
      lens = 0.5,
      viewW = 1,
      viewH = 1,
      hasBasis = false;

    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    function normInto(out, x, y, z) {
      const d = Math.hypot(x, y, z) || 1;
      out[0] = x / d;
      out[1] = y / d;
      out[2] = z / d;
    }

    function project(x, y, z) {
      if (!hasBasis) return null;
      const dx = x - eye[0],
        dy = y - eye[1],
        dz = z - eye[2],
        dep = dx * _forward[0] + dy * _forward[1] + dz * _forward[2];
      return dep < 0.3
        ? null
        : {
            x:
              (0.5 +
                ((dx * _right[0] + dy * _right[1] + dz * _right[2]) / (dep * lens * aspect)) *
                  0.5) *
              viewW,
            y: (0.5 - ((dx * _up[0] + dy * _up[1] + dz * _up[2]) / (dep * lens)) * 0.5) * viewH,
            dep,
          };
    }

    function update(game, mode, dt, look, w = canvas.clientWidth, h = canvas.clientHeight) {
      viewW = w;
      viewH = h;
      aspect = w / h;
      const p = game.player,
        v = game.vehicle,
        intro = mode === 'title',
        ch = intro ? 0 : v ? v.h : look;
      if (!init) followH = ch;
      followH += angle(followH, ch) * Math.min(1, dt * 5.2);
      if (intro) {
        // Establishing shot over Ocean Drive. Keep the skyline clear even when
        // a saved vehicle is parked inside an alley on the other side of town.
        const portrait = aspect < 0.9;
        const drift = reduced.matches ? 0 : Math.sin(performance.now() * 0.00012) * 0.22;
        lens = portrait ? Math.max(0.53, 0.29 / aspect) : Math.max(0.49, 0.71 / aspect);
        _e[0] = 6.25 + drift;
        _e[1] = portrait ? 1.66 : 1.92;
        _e[2] = portrait ? 56.4 : 55.2;
        // Bias the car to the right on wide screens and centre it between
        // the wordmark and actions on phones.
        const yaw = portrait ? 0.327 : 0.4 + Math.atan(Math.min(0.5, aspect * lens * 0.46));
        _t[0] = _e[0] - Math.tan(yaw) * 12;
        _t[1] = portrait ? 0.65 : 2.15;
        _t[2] = _e[2] - 12;
      } else if (v?.heli) {
        const yaw = followH,
          s = Math.sin(yaw),
          c = Math.cos(yaw);
        _e[0] = p.x - s * 13;
        _e[1] = v.alt + 6.5;
        _e[2] = p.z + c * 13;
        _t[0] = p.x + s * 3;
        _t[1] = v.alt + 1.15;
        _t[2] = p.z - c * 3;
        lens = 0.58;
      } else if (game.room) {
        const q = game.inside;
        _e[0] = q.x * 0.82;
        _e[1] = 5.7;
        _e[2] = q.z * 0.36 + 7.3;
        _t[0] = q.x * 0.82;
        _t[1] = 1.12;
        _t[2] = q.z * 0.36 - 1.6;
        lens = 0.61;
      } else {
        const yaw = followH,
          back = v ? 11.8 : 5.9,
          side = v ? 0 : 0.58 * Math.min(1, Math.max(0, (aspect - 0.5) * 2)),
          cx = Math.cos(yaw),
          sz = Math.sin(yaw);
        _e[0] = p.x - sz * back + cx * side;
        const lift = v ? 0 : (game.motion?.height || 0) * 0.32 - (game.motion?.swim || 0) * 1.05;
        _e[1] = v ? 3.85 : 3.05 + lift;
        _e[2] = p.z + cx * back + sz * side;
        _t[0] = p.x + sz * 4 + cx * side;
        _t[1] = v ? 1.9 : 1.38 + lift;
        _t[2] = p.z - cx * 4 + sz * side;
        lens = v ? 0.52 + Math.min(0.055, Math.abs(v.speed) * 0.002) : 0.51;
      }
      // Clip both endpoints of the smoothing step against the current sightline.
      // Use the last intersection from the camera side, nearest to the player.
      const exterior = !intro && !game.room;
      function constrain(position, aim) {
        const from = { x: position[0], z: position[2] };
        const height = (v?.alt || game.motion?.height || 0) + 1.1;
        let t = 0;
        for (const b of buildings) {
          const end = intersection(from, p, b, 0.22);
          if (end > t && position[1] + end * (height - position[1]) < b.h + 0.25) t = end;
        }
        if (!t) return;
        position[0] += t * (p.x - position[0]);
        position[2] += t * (p.z - position[2]);
        // Keep the subject in frame when the wall forces a steep top-down angle.
        aim[0] += t * (p.x - aim[0]);
        aim[1] += t * (height - aim[1]);
        aim[2] += t * (p.z - aim[2]);
      }
      if (exterior) constrain(_e, _t);
      const smooth = init ? 1 - Math.exp(-dt * (intro ? 3 : 10)) : 1;
      for (let i = 0; i < 3; i++) {
        eye[i] += (_e[i] - eye[i]) * smooth;
        target[i] += (_t[i] - target[i]) * smooth;
      }
      if (init && exterior) constrain(eye, target);
      init = true;
      normInto(_forward, target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]);
      // cross(forward, [0, 1, 0]) = [-forward[2], 0, forward[0]]
      normInto(_right, -_forward[2], 0, _forward[0]);
      // cross(right, forward)
      normInto(
        _up,
        _right[1] * _forward[2] - _right[2] * _forward[1],
        _right[2] * _forward[0] - _right[0] * _forward[2],
        _right[0] * _forward[1] - _right[1] * _forward[0]
      );
      hasBasis = true;
      _out.lens = lens;
      _out.aspect = aspect;
      return _out;
    }

    // The corner farthest inside a view plane must also be outside for the
    // whole chunk to be culled. Keep a margin for GPU float rounding.
    function outside({ min, max }, axis, scale) {
      let distance = 0;
      for (let k = 0; k < 3; k++) {
        const n = _forward[k] + axis[k] * scale;
        distance += n * ((n > 0 ? max : min)[k] - eye[k]);
      }
      return distance < -0.05;
    }

    function visible(x, z, r, max = 370, bounds) {
      const dx = x - eye[0],
        dz = z - eye[2],
        dp = dx * _forward[0] + dz * _forward[2];
      return (
        dp > -r &&
        dp < max &&
        Math.abs(dx * _right[0] + dz * _right[2]) < Math.max(0, dp) * lens * aspect + r &&
        (!bounds ||
          !(
            outside(bounds, _right, 1 / (lens * aspect)) ||
            outside(bounds, _right, -1 / (lens * aspect)) ||
            outside(bounds, _up, 1 / lens) ||
            outside(bounds, _up, -1 / lens)
          ))
      );
    }

    return {
      update,
      project,
      visible,
      reset() {
        init = false;
      },
    };
  }

  return { createCamera };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PCRenderCamera;
