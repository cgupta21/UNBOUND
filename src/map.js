const PCMap = (() => {
  // --- City Map, Minimap, Gestures & Route Visualization ---

  function createMap({ $, PC, getGame, getWaypoint, setWaypoint }) {
    const camera = { x: 145, z: -34, zoom: 1 };

    const mapTransform = (c, full) => {
      const game = getGame();
      const k = full ? Math.min(c.width / 580, c.height / 390) * camera.zoom : c.width / 108;
      return {
        k,
        ox: c.width / 2 - (full ? camera.x : game.player.x) * k,
        oz: c.height / 2 - (full ? camera.z : game.player.z) * k,
      };
    };

    function route(p, o) {
      const nodes = [];
      for (const x of PC.xs) for (const z of PC.zs) nodes.push({ x, z });
      function attach(pt) {
        let best = Infinity,
          ans;
        for (const a of nodes)
          for (const b of nodes) {
            if (Math.abs(PC.dist(a, b) - 68) > 0.01 || a.x > b.x || a.z > b.z) continue;
            const t = PC.clamp(
                ((pt.x - a.x) * (b.x - a.x) + (pt.z - a.z) * (b.z - a.z)) / 4624,
                0,
                1
              ),
              q = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t },
              d = PC.dist(pt, q);
            if (d < best) {
              best = d;
              ans = { a, b, q };
            }
          }
        return ans;
      }
      const s = attach(p),
        e = attach(o);
      if (s.a === e.a && s.b === e.b) return [p, s.q, e.q, o];
      let best = Infinity,
        path;
      for (const a of [s.a, s.b])
        for (const b of [e.a, e.b]) {
          const len = PC.dist(s.q, a) + Math.abs(a.x - b.x) + Math.abs(a.z - b.z) + PC.dist(b, e.q);
          if (len < best) {
            best = len;
            path = [p, s.q, a, { x: a.x, z: b.z }, b, e.q, o];
          }
        }
      return path;
    }

    function drawMap(c, full) {
      const game = getGame(),
        waypoint = getWaypoint();
      const ctx = c.getContext('2d'),
        { k, ox, oz } = mapTransform(c, full);
      ctx.setTransform(k, 0, 0, k, ox, oz);
      ctx.fillStyle = '#3c7779';
      ctx.fillRect(-10000, -10000, 20000, 20000);
      const rect = (x, z, w, d, col) => {
        ctx.fillStyle = col;
        ctx.fillRect(x - w / 2, z - d / 2, w, d);
      };
      rect(189, -34, 461, 380, '#bcab87');
      rect(202, -34, 448, 380, '#718776');
      for (const l of PC.lots) rect(l.x, l.z, 51, 51, l.park ? '#829b78' : '#9e9d88');
      for (const b of PC.buildings) rect(b.x, b.z, b.w, b.d, '#868879');
      for (const x of PC.xs) rect(x, -34, 8.4, 366, '#d6c9aa');
      for (const z of PC.zs) rect(204, z, 426, 8.4, '#d6c9aa');
      const dot = (p, r, col) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(p.x, p.z, r, 0, PC.TAU);
        ctx.fill();
      };
      const obj = game.objective(),
        dest = obj || waypoint;
      if (dest) {
        ctx.strokeStyle = obj ? '#fbc265' : '#e7836b';
        ctx.lineWidth = full ? 2.1 : 1.8;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        (game.vehicle?.boat || dest.mode === 'boat'
          ? [game.player, dest]
          : route(game.player, dest)
        ).forEach((p, i) => (i ? ctx.lineTo(p.x, p.z) : ctx.moveTo(p.x, p.z)));
        ctx.stroke();
      }
      if (waypoint) {
        dot(waypoint, 3.5, '#874f4d');
        dot(waypoint, 2.3, '#ff9f85');
      }
      for (const d of PC.docks) rect(d.x + 5, d.z, 12, 2.4, '#ebb78d');
      for (const room of PC.rooms) rect(room.x, room.z, 3.8, 3.8, '#ec82b1');
      if (full) {
        const heli = game.cars.find(v => v.heli);
        if (heli) {
          rect(heli.x, heli.z, 7, 7, '#37595b');
          ctx.fillStyle = '#fff1ba';
          ctx.font = 'bold 5px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('H', heli.x, heli.z + 1.8);
        }
        const g = PC.garage;
        rect(g.x, g.z, 7, 7, '#355a58');
        ctx.fillStyle = '#fbe0a6';
        ctx.textAlign = 'center';
        ctx.font = 'bold 5px sans-serif';
        ctx.fillText('P', g.x, g.z + 1.8);
      }
      if (obj) {
        ctx.save();
        ctx.translate(obj.x, obj.z);
        ctx.rotate(Math.PI / 4);
        rect(0, 0, 6, 6, '#503e30');
        rect(0, 0, 4.4, 4.4, '#ffd17f');
        ctx.restore();
      }
      for (const v of game.cars) {
        if (v === game.vehicle) continue;
        rect(v.x, v.z, 3, 4.3, '#304f53');
      }
      if (game.air) {
        dot(game.air, 3.8, '#543759');
        dot(game.air, 2.1, '#f3a4e1');
      }
      for (const boat of game.marine) {
        dot(boat, 3.2, '#2b537c');
        dot(boat, 1.8, '#90e2ff');
      }
      if (game.alert)
        for (const cop of game.patrols) {
          if (cop.state === 'blocking') rect(cop.x, cop.z, 7, 4, '#ffb05e');
          dot(cop, 3.3, '#3f4761');
          dot(cop, 2.1, Math.floor(game.time * 4) % 2 ? '#8acfff' : '#ff846e');
        }
      const p = game.player;
      ctx.save();
      ctx.translate(p.x, p.z);
      ctx.rotate(p.h);
      ctx.beginPath();
      ctx.moveTo(0, -4.4);
      ctx.lineTo(3.6, 3.7);
      ctx.lineTo(0, 2.1);
      ctx.lineTo(-3.6, 3.7);
      ctx.closePath();
      ctx.fillStyle = '#a5f3df';
      ctx.fill();
      ctx.strokeStyle = '#264645';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      if (full) {
        ctx.font = 'bold 5.4px Bahnschrift, sans-serif';
        ctx.textAlign = 'center';
        const lab = (s, x, z) => {
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = '#37524e';
          ctx.strokeText(s, x, z);
          ctx.fillStyle = '#fff0cf';
          ctx.fillText(s, x, z);
        };
        lab('NEON GALLERIA', 306, 46);
        lab('ARCADE 88', 374, -107);
        lab('EAST KEYS', 241, 43);
        lab('SKYLINE HEIGHTS', 164, -178);
        lab('ARTS QUARTER', 88, -105);
        lab('MARINA GARDENS', 104, -30);
        lab('PALMA DISTRICT', 95, 85);
        ctx.save();
        ctx.translate(-25, -69);
        ctx.rotate(-Math.PI / 2);
        lab('C O R A L   B E A C H', 0, 0);
        ctx.restore();
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#203631';
      ctx.fillRect(7, 7, 23, 22);
      ctx.fillStyle = '#ffebbf';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', 18, 23);
    }

    function openCityMap(map) {
      const pointers = new Map();
      let dragged = false,
        start;
      function redraw() {
        const rect = map.getBoundingClientRect(),
          density = Math.min(devicePixelRatio, 2);
        const w = Math.round(rect.width * density),
          h = Math.round(rect.height * density);
        if (map.width !== w || map.height !== h) {
          map.width = w;
          map.height = h;
        }
        const { k } = mapTransform(map, true);
        const limitX = Math.max(0, 290 - w / (2 * k)),
          limitZ = Math.max(0, 195 - h / (2 * k));
        camera.x = PC.clamp(camera.x, 145 - limitX, 145 + limitX);
        camera.z = PC.clamp(camera.z, -34 - limitZ, -34 + limitZ);
        drawMap(map, true);
      }
      function position(e) {
        const r = map.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
      }
      function change(from, to, scale) {
        const { k } = mapTransform(map, true),
          r = map.getBoundingClientRect();
        const old = camera.zoom;
        camera.zoom = PC.clamp(old * scale, 1, 8);
        const ratio = old / camera.zoom;
        camera.x +=
          ((from.x - r.width / 2 - (to.x - r.width / 2) * ratio) * map.width) / r.width / k;
        camera.z +=
          ((from.y - r.height / 2 - (to.y - r.height / 2) * ratio) * map.height) / r.height / k;
        redraw();
      }
      function gesture() {
        const [a, b] = pointers.values();
        return b
          ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) }
          : { ...a, span: 0 };
      }
      map.onpointerdown = e => {
        if (e.button !== 0 || pointers.size >= 2) return;
        const p = position(e);
        if (!pointers.size) {
          start = p;
          dragged = false;
        } else dragged = true;
        pointers.set(e.pointerId, p);
        map.setPointerCapture(e.pointerId);
      };
      map.onpointermove = e => {
        if (!pointers.has(e.pointerId)) return;
        const before = gesture(),
          p = position(e);
        pointers.set(e.pointerId, p);
        if (Math.hypot(p.x - start.x, p.y - start.y) > 4) dragged = true;
        if (dragged) {
          const after = gesture();
          change(before, after, before.span && after.span ? after.span / before.span : 1);
        }
      };
      map.onpointerup = e => {
        if (!pointers.delete(e.pointerId) || dragged) return;
        const p = position(e),
          r = map.getBoundingClientRect(),
          t = mapTransform(map, true);
        const x = ((p.x * map.width) / r.width - t.ox) / t.k,
          z = ((p.y * map.height) / r.height - t.oz) / t.k;
        if (x >= -130 && x <= 420 && z >= -216 && z <= 148) {
          setWaypoint({ x, z });
          redraw();
        }
      };
      map.onlostpointercapture = map.onpointercancel = e => {
        pointers.delete(e.pointerId);
      };
      map.addEventListener(
        'wheel',
        e => {
          e.preventDefault();
          const p = position(e);
          change(p, p, Math.exp(-PC.clamp(e.deltaY * (e.deltaMode ? 16 : 1), -500, 500) * 0.002));
        },
        { passive: false }
      );
      for (const [id, factor] of [
        ['zoomIn', 1.5],
        ['zoomOut', 1 / 1.5],
      ]) {
        $(id).onclick = () => {
          const r = map.getBoundingClientRect(),
            p = { x: r.width / 2, y: r.height / 2 };
          change(p, p, factor);
        };
      }
      $('locatePlayer').onclick = () => {
        const game = getGame();
        Object.assign(camera, {
          x: game.player.x,
          z: game.player.z,
          zoom: Math.max(3, camera.zoom),
        });
        redraw();
      };
      $('fitMap').onclick = () => {
        Object.assign(camera, { x: 145, z: -34, zoom: 1 });
        redraw();
      };
      const resize = new ResizeObserver(() => {
        if (map.isConnected) redraw();
        else resize.disconnect();
      });
      resize.observe(map);
      redraw();
      return () => resize.disconnect();
    }

    return {
      openCityMap,
      drawMap,
    };
  }

  return { createMap };
})();
