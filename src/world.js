const PC = (() => {
  const env = typeof PCEnv !== 'undefined' ? PCEnv : require('./environment.js');
  const collision = typeof PCCollision !== 'undefined' ? PCCollision : require('./collision.js');
  const vehicles = typeof PCVehicles !== 'undefined' ? PCVehicles : require('./vehicles.js');
  const police = typeof PCPolice !== 'undefined' ? PCPolice : require('./police.js');
  const missions = typeof PCMissions !== 'undefined' ? PCMissions : require('./missions.js');
  const npc = typeof PCNpc !== 'undefined' ? PCNpc : require('./npc.js');

  const {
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
    signal,
  } = env;
  const { contracts } = missions;
  const carColors = ['#ec704f', '#4aaeb5', '#f5c563', '#d9ded2', '#9476ad', '#6387b3', '#b84b56'];
  function car(id, x, z, h, color, style = 0) {
    return { id, x, z, h, color, style, speed: 0, steer: 0 };
  }
  // --- Collision & Pathfinding Wrappers ---

  const allowed = (p, r) => collision.allowed(p, r, solids);
  const move = (p, dx, dz, r) => collision.move(p, dx, dz, r, solids);
  // --- Core Game Simulation ---

  class Game {
    constructor(save) {
      this.r = seed(8231);
      this.time = 0;
      this.money = 0;
      this.done = [];
      this.found = [];
      this.clock = 17.6;
      this.job = null;
      this.notice = null;
      this.dirty = false;
      this.cars = [
        car(0, 3.25, 48, 0, carColors[0]),
        car(1, -6, 8, Math.PI, carColors[1], 1),
        car(2, 62, 48, Math.PI, carColors[2], 2),
        car(3, 142, -95, 0, carColors[4], 1),
        car(4, 198, 80, Math.PI, carColors[3], 2),
      ];
      this.cars.push(
        { ...car(5, 6.5, 48, 0, '#45c4be'), bike: true },
        { ...car(6, 265, 88, Math.PI, '#cf6959'), bike: true }
      );
      this.player = { x: 3.25, z: 48, h: 0, car: 0, walk: 0 };
      this.traffic = [];
      this.people = [];
      this.carIndex = collision.createVehicleIndex();
      this.alert = null;
      this.lastImpact = -10;
      this.air = null;
      this.marine = [];
      npc.spawnTraffic(this, car, carColors);
      npc.spawnPeople(this);
      this.nextPedestrianId = this.people.length;
      for (const dock of docks)
        this.cars.push({ ...car(this.cars.length, dock.x, dock.z, 0, '#dc80ac'), boat: true });
      if (save) this.restore(save);
      if (!this.cars.some(v => v.heli))
        this.cars.push({
          ...car(this.cars.length, -24, 49, 0, '#455668'),
          heli: true,
          alt: 0,
          acquired: true,
        });
      this.harborBoat = this.cars.some(v => v.fromHarbor)
        ? null
        : { x: -46, z: 64, h: 0, boat: true, id: 820 };
    }
    get vehicle() {
      return this.player.car === null ? null : this.cars[this.player.car];
    }
    notify(title, detail = '') {
      this.notice = { title, detail, until: this.time + 4 };
    }
    startJob(id) {
      return missions.startJob(this, id);
    }
    objective() {
      return missions.objective(this);
    }
    endJob() {
      missions.endJob(this);
    }
    advance() {
      return missions.advance(this);
    }
    entrance() {
      return !this.vehicle && !this.inside && rooms.find(r => dist(this.player, r) < 2.8);
    }
    get room() {
      return rooms.find(r => r.id === this.inside?.id);
    }
    atHost() {
      return this.inside && dist(this.inside, { x: 0, z: -2.8 }) < 2.7;
    }
    atExit() {
      return this.inside && dist(this.inside, { x: 0, z: 4.2 }) < 1.9;
    }
    doorway() {
      if (this.inside) {
        if (!this.atExit()) return false;
        this.inside = null;
        this.notify('Back on the street');
      } else {
        const r = this.entrance();
        if (!r) return false;
        this.inside = { id: r.id, x: 0, z: 3.8, h: 0, walk: 0 };
        Object.assign(this.player, { x: r.x, z: r.z });
        this.notify(r.label, 'Walk to ' + r.host + ' and press E to talk.');
      }
      this.dirty = true;
      return true;
    }
    nearbyPatrolBoat() {
      return police.nearbyPatrolBoat(this);
    }
    takePoliceBoat(unit) {
      return police.takePoliceBoat(this, unit, car);
    }
    nearestCar() {
      return [
        ...this.cars,
        ...this.traffic,
        ...this.marine,
        ...(this.harborBoat ? [this.harborBoat] : []),
      ]
        .filter(c => dist(this.player, c) < (c.boat ? 8 : 4.8))
        .sort((a, b) => dist(this.player, a) - dist(this.player, b))[0];
    }
    redeployTraffic(c) {
      npc.redeployTraffic(this, c, carColors);
    }
    takeTraffic(driver) {
      return npc.takeTraffic(this, driver, car, carColors);
    }
    nearestPed() {
      return npc.nearestPed(this);
    }
    // --- Vehicle Entry, Exit & Interactions ---

    toggleCar() {
      const p = this.player,
        v = this.vehicle;
      if (this.inside) return false;
      if (v?.heli && v.alt > 0.05) {
        this.notify('Land before exiting', 'Hold C over clear ground.');
        return false;
      }
      if (v?.boat) {
        const unit = this.nearbyPatrolBoat();
        if (unit && !v.policeBoat) return this.takePoliceBoat(unit);
        if (v.x < -47) {
          this.notify('Return to shore', 'Bring the boat alongside the beach to disembark.');
          return false;
        }
        vehicles.disembarkBoat(v, p);
        this.dirty = true;
        return true;
      }
      if (v) {
        v.speed = 0;
        const s = vehicles.findExitSpot(v, {
          allowed,
          traffic: this.traffic,
          cars: this.cars,
          dist,
        });
        if (!s) {
          this.notify('Find room to open the door');
          return false;
        }
        vehicles.exitVehicle(v, p, s);
        this.dirty = true;
        return true;
      }
      let c = this.nearestCar();
      if (!c) {
        this.notify('Walk closer to a vehicle');
        return false;
      }
      if (c === this.harborBoat || this.marine.includes(c)) return this.takePoliceBoat(c);
      if (this.traffic.includes(c)) c = this.takeTraffic(c);
      vehicles.enterVehicle(c, p);
      this.dirty = true;
      return true;
    }
    interact() {
      const p = this.player,
        o = this.objective();
      if (o && dist(p, o) < (o.mode === 'foot' ? 4 : 10.5)) {
        this.advance();
        return;
      }
      if (!this.vehicle) {
        if (missions.collectFilm(this)) return;
        const ped = this.nearestPed();
        if (ped) npc.talkToNpc(this, ped);
      }
    }
    canRespray() {
      const v = this.vehicle;
      return (
        !!v && !v.boat && !v.heli && dist(this.player, garage) <= 10.5 && Math.abs(v.speed) <= 1.7
      );
    }
    respray(color) {
      if (
        !this.canRespray() ||
        !carColors.includes(color) ||
        this.vehicle.color === color ||
        this.money < 80
      )
        return false;
      this.money -= 80;
      this.vehicle.color = color;
      this.dirty = true;
      this.notify('Fresh paint', '−$80 · Palma Auto');
      return true;
    }
    dispatch(level) {
      police.dispatch(this, level, car);
    }
    supportTick(dt) {
      police.supportTick(this, dt);
    }
    policeSee(point, witness = false) {
      return police.policeSee(this, point, witness);
    }
    reportCrash(pedestrian = false) {
      police.reportCrash(this, pedestrian, car);
    }
    startPursuit(minimum, point) {
      police.startPursuit(this, minimum, point, car);
    }
    // --- AI Traffic, Pedestrians & Police Pursuit ---

    patrolTick(dt) {
      police.patrolTick(this, dt, car);
    }
    pedTick(n, dt, nearbyCars) {
      npc.pedTick(this, n, dt, nearbyCars);
    }
    trafficTick(c, dt, nearbyCars) {
      npc.trafficTick(this, c, dt, nearbyCars);
    }
    streetTick(dt, nearbyCars = this.carIndex.prepare(this.cars, this.vehicle)) {
      npc.retireDisplacedDrivers(this);
      for (const c of this.traffic) this.trafficTick(c, dt, nearbyCars);
      for (const n of this.people) this.pedTick(n, dt, nearbyCars);
    }
    driveContact(v, dx, dz, nearbyCars = this.carIndex.prepare(this.cars, v)) {
      return collision.resolveVehicleContact(v, dx, dz, {
        solids,
        cars: nearbyCars(v, 7),
        traffic: this.traffic,
        clamp,
        dist,
      });
    }
    // --- Player & Vehicle Physics Tick ---

    tick(dt, input = {}, viewH = this.player.h) {
      if (this.busted) return;
      if (this.inside) {
        this.time += dt;
        if (this.alert) {
          this.patrolTick(dt);
          if (this.busted) return;
        }
        const p = this.inside,
          dx = Number(!!input.right) - Number(!!input.left),
          dz = Number(!!input.down) - Number(!!input.up),
          len = Math.hypot(dx, dz);
        if (len) {
          const step = (dt * (input.brake ? 5.2 : 3.2)) / len;
          const mall = p.id === 'mall';
          const free = (x, z) =>
            Math.abs(x) < (mall ? 13.6 : 6.6) &&
            z > -2.15 &&
            z < 4.75 &&
            !(Math.abs(x) > 4 && (!mall || Math.abs(x) < 6.9) && Math.abs(z) < 2.7);
          if (free(p.x + dx * step, p.z)) p.x += dx * step;
          if (free(p.x, p.z + dz * step)) p.z += dz * step;
          p.walk += step * len * 4;
          p.h = Math.atan2(dx, -dz);
        }
        missions.tickTimer(this, dt);
        return;
      }
      this.time += dt;
      this.clock = (this.clock + dt / 100) % 24;
      const p = this.player,
        v = this.vehicle,
        nearbyCars = this.carIndex.prepare(this.cars, v),
        forward = +!!input.up - +!!input.down,
        turn = vehicles.computeTurn(input, v, clamp);
      if (v?.heli) {
        vehicles.stepHelicopter(v, p, input, forward, turn, dt, {
          buildings,
          props,
          xs,
          zs,
          nearbyCars,
          traffic: this.traffic,
          dist,
          clamp,
        });
      } else if (v?.boat) {
        vehicles.stepBoat(v, p, input, forward, turn, dt, { dist, clamp });
      } else if (v) {
        const old = { x: v.x, z: v.z },
          { dx, dz } = vehicles.stepRoadVehicle(v, input, forward, turn, dt, clamp);
        const impactSpeed = Math.abs(v.speed),
          contact = this.driveContact(v, dx, dz, nearbyCars);
        if (contact?.a && impactSpeed > 7) this.reportCrash();
        if (collision.checkPedestrianHit(v, old, this.people, dist)) {
          this.reportCrash(true);
          v.x = old.x;
          v.z = old.z;
          v.speed = 0;
        }
        Object.assign(p, { x: v.x, z: v.z, h: v.h });
      } else if (forward || turn) {
        const h = viewH + Math.atan2(turn, forward),
          s = (input.brake ? 6.2 : 3.5) * dt,
          old = { x: p.x, z: p.z };
        p.h = h;
        move(p, Math.sin(h) * s, -Math.cos(h) * s, 0.4);
        const blocksStep = c => dist(c, p) < 1.65 && dist(c, p) < dist(c, old);
        if (nearbyCars(p, 1.65).some(blocksStep) || this.traffic.some(blocksStep))
          Object.assign(p, old);
        p.walk += dist(p, old) * 4;
      }
      this.streetTick(dt, nearbyCars);
      this.patrolTick(dt);
      missions.tickTimer(this, dt, 'Try the coastline time trial again from Jobs.');
    }
    // --- Save Serialization & Recovery ---

    save() {
      return {
        v: 1,
        inside: this.inside ? { ...this.inside } : null,
        money: this.money,
        done: this.done,
        found: this.found,
        clock: this.clock,
        player: { ...this.player },
        cars: this.cars.map(
          ({
            x,
            z,
            h,
            color,
            style,
            bike,
            cruiser,
            acquired,
            heli,
            alt,
            boat,
            policeBoat,
            fromHarbor,
            lightsOff,
          }) => ({
            x,
            z,
            h,
            color,
            style,
            bike,
            cruiser,
            acquired,
            heli,
            alt,
            boat,
            policeBoat,
            fromHarbor,
            lightsOff,
          })
        ),
        job: this.job ? { ...this.job } : null,
        ...police.savePursuit(this),
      };
    }
    restore(s) {
      if (!s || typeof s !== 'object' || s.v !== 1) return;
      this.money = Number.isFinite(s.money) ? Math.max(0, s.money) : 0;
      if (Number.isFinite(s.clock)) this.clock = ((s.clock % 24) + 24) % 24;
      const valid = (p, r) =>
        p && Number.isFinite(p.x) && Number.isFinite(p.z) && Number.isFinite(p.h) && allowed(p, r);
      const savedCars = Array.isArray(s.cars) ? s.cars : [];
      const carIds = this.cars.map(c => c.id);
      const stockCount = this.cars.length;
      this.cars.forEach((c, i) => {
        const p = savedCars[i];
        if (c.boat ? sea(p) && Number.isFinite(p.h) : valid(p, 1.4))
          Object.assign(c, {
            x: p.x,
            z: p.z,
            h: p.h,
            lightsOff: p.lightsOff === true,
            color: carColors.includes(p.color) ? p.color : c.color,
          });
      });
      for (let i = stockCount; i < savedCars.length; i++) {
        const p = savedCars[i];
        if (!p?.acquired) continue;
        if (
          p.heli &&
          Number.isFinite(p.alt) &&
          Number.isFinite(p.h) &&
          Number.isFinite(p.x) &&
          Number.isFinite(p.z) &&
          p.x >= -130 &&
          p.x <= 420 &&
          p.z >= -216 &&
          p.z <= 148
        ) {
          carIds[i] = this.cars.length;
          this.cars.push({
            ...car(this.cars.length, p.x, p.z, p.h, '#455668'),
            acquired: true,
            heli: true,
            alt: clamp(p.alt, 0, 75),
          });
          continue;
        }
        if (p.policeBoat && sea(p) && Number.isFinite(p.h)) {
          carIds[i] = this.cars.length;
          this.cars.push({
            ...car(this.cars.length, p.x, p.z, p.h, '#374f72'),
            acquired: true,
            policeBoat: true,
            boat: true,
            fromHarbor: !!p.fromHarbor,
          });
          continue;
        }
        if (!valid(p, 0.35)) continue;
        carIds[i] = this.cars.length;
        this.cars.push({
          ...car(
            this.cars.length,
            p.x,
            p.z,
            p.h,
            carColors.includes(p.color) || p.color === '#455668' ? p.color : carColors[0],
            Number.isInteger(p.style) ? clamp(p.style, 0, 2) : 0
          ),
          acquired: true,
          bike: !!p.bike,
          cruiser: !!p.cruiser,
          lightsOff: p.lightsOff === true,
        });
      }
      const savedCarIdx = s.player?.car;
      const carIdx = Number.isInteger(savedCarIdx) ? carIds[savedCarIdx] : savedCarIdx;
      const validCarIdx =
        carIdx === null || (Number.isInteger(carIdx) && carIdx >= 0 && carIdx < this.cars.length);
      const targetCar = validCarIdx && carIdx !== null ? this.cars[carIdx] : null;
      if (
        validCarIdx &&
        (targetCar?.heli || valid(s.player, 0.4) || (targetCar?.boat && sea(s.player)))
      ) {
        const p = s.player;
        if (targetCar) {
          Object.assign(this.player, {
            x: targetCar.x,
            z: targetCar.z,
            h: targetCar.h,
            car: carIdx,
          });
        } else {
          Object.assign(this.player, { x: p.x, z: p.z, h: p.h, car: null });
        }
      }
      for (const c of this.traffic)
        if (this.cars.some(v => v.acquired && dist(v, c) < 5)) this.redeployTraffic(c);
      if (
        this.player.car === null &&
        rooms.some(r => r.id === s.inside?.id) &&
        Number.isFinite(s.inside.x) &&
        Number.isFinite(s.inside.z)
      ) {
        this.inside = {
          id: s.inside.id,
          x: clamp(
            s.inside.x,
            s.inside.id === 'mall' ? -13.5 : -6.5,
            s.inside.id === 'mall' ? 13.5 : 6.5
          ),
          z: clamp(s.inside.z, -2.1, 4.7),
          h: 0,
          walk: 0,
        };
      }
      police.restorePursuit(this, s, car);
      missions.restoreMissions(this, s, carIds);
    }
  }
  return {
    Game,
    clamp,
    dist,
    angle,
    seed,
    TAU,
    xs,
    zs,
    buildings,
    lots,
    props,
    stops,
    contracts,
    film,
    allowed,
    signal,
    garage,
    carColors,
    docks,
    rooms,
    displacedDriverRange: npc.displacedDriverRange,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = PC;
