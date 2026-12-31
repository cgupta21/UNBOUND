// Read-only gameplay observation. All frame gaps include UI and save work.
function monitor() {
  const gl = document.querySelector('#world').getContext('webgl');
  const counts = () =>
    Object.fromEntries(
      ['people', 'traffic', 'cars', 'patrols', 'marine'].map(k => [k, qa[k].length])
    );
  const s = (window.stats = {
    start: performance.now(),
    time: qa.time,
    gaps: [],
    steps: 0,
    maxTickMs: 0,
    slowTicks: 0,
    stalls: [],
    meters: 0,
    peaks: counts(),
    writes: 0,
    writeErrors: 0,
    maxWrite: 0,
    invalid: 0,
    interruptions: [],
    runs: {},
    highest: 0,
    arrests: 0,
    escapes: 0,
  });
  let tickMs = 0,
    writeMs = 0;
  const tick = PC.Game.prototype.tick;
  PC.Game.prototype.tick = function (dt, ...args) {
    const { x, z } = this.player,
      was = this.alert?.level;
    const before = performance.now();
    const r = tick.call(this, dt, ...args);
    const ms = performance.now() - before;
    tickMs += ms;
    s.maxTickMs = Math.max(s.maxTickMs, ms);
    if (ms > 50) s.slowTicks++;
    s.steps++;
    s.meters += Math.hypot(this.player.x - x, this.player.z - z);
    if (this.officer && !Number.isFinite(this.officer.x + this.officer.z)) s.invalid++;
    for (const k in s.peaks) s.peaks[k] = Math.max(s.peaks[k], this[k].length);
    s.highest = Math.max(s.highest, this.alert?.level || 0);
    if (was && !this.alert) {
      if (this.busted) s.arrests++;
      else s.escapes++;
    }
    const mode = this.busted
      ? 'arrested'
      : this.inside
        ? 'inside'
        : this.vehicle?.bike
          ? 'bike'
          : this.vehicle?.cruiser
            ? 'cruiser'
            : this.vehicle
              ? 'car'
              : 'foot';
    s.runs[mode] = (s.runs[mode] || 0) + dt;
    if (this.alert) s.runs.wanted = (s.runs.wanted || 0) + dt;
    return r;
  };
  const write = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (k !== 'unbound-save-1') return write.call(this, k, v);
    const start = performance.now();
    try {
      const r = write.call(this, k, v);
      s.writes++;
      const ms = performance.now() - start;
      writeMs += ms;
      s.maxWrite = Math.max(s.maxWrite, ms);
      return r;
    } catch (e) {
      s.writeErrors++;
      throw e;
    }
  };
  for (const name of ['visibilitychange', 'pagehide', 'webglcontextlost', 'blur'])
    window.addEventListener(
      name,
      e => {
        if (name !== 'blur' || e.target === window) s.interruptions.push(name);
      },
      true
    );
  let previous,
    previousTick = 0,
    previousWrite = 0;
  function frame(t) {
    if (previous !== undefined) {
      const gap = t - previous;
      s.gaps.push(gap);
      // Frame timestamps can lead callback execution. Keep work from both
      // sides of a gap and bound diagnostics even on very slow machines.
      if (gap > 50 && s.stalls.length < 16)
        s.stalls.push({ atMs: t - s.start, gap, previousTick, tickMs, previousWrite, writeMs });
    }
    previousTick = tickMs;
    previousWrite = writeMs;
    tickMs = writeMs = 0;
    previous = t;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.readStats = () => {
    const { gaps, runs, stalls, ...rest } = s;
    return {
      ...rest,
      elapsed: (performance.now() - s.start) / 1000,
      simulation: qa.time - s.time,
      counts: counts(),
      gaps: gaps.splice(0),
      stalls: stalls.splice(0),
      glError: gl.getError(),
      runs: Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, Math.round(v)])),
    };
  };
}
const round = n => Math.round(n * 100) / 100;
function timing(frames) {
  const f = [...frames].sort((a, b) => a - b),
    q = n => round(f[Math.floor(f.length * n)]);
  return {
    frames: f.length,
    fps: round((1000 * f.length) / f.reduce((a, b) => a + b, 0)),
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    max: round(f.at(-1)),
    over50: f.filter(v => v > 50).length,
    over100: f.filter(v => v > 100).length,
  };
}
async function sample(p, cdp, all) {
  const { gaps, elapsed, simulation, meters, maxWrite, start, time, ...state } = await p.evaluate(
    () => readStats()
  );
  all.push(...gaps);
  const heap = await cdp.send('Runtime.getHeapUsage'),
    dom = await cdp.send('Memory.getDOMCounters');
  return {
    elapsed: round(elapsed),
    simulation: round(simulation),
    meters: round(meters),
    ...timing(gaps),
    heapMiB: round(heap.usedSize / 1048576),
    nodes: dom.nodes,
    listeners: dom.jsEventListeners,
    maxWrite: round(maxWrite),
    ...state,
  };
}
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
async function workingSet(session) {
  if (process.platform !== 'win32') return null;
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  const ids = processInfo.map(({ id }) => Number(id)).join(',');
  const { stdout } = await promisify(execFile)(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      '(Get-Process -Id ' +
        ids +
        ' -ErrorAction SilentlyContinue | Measure-Object WorkingSet64 -Sum).Sum',
    ],
    { windowsHide: true, timeout: 8000 }
  );
  return round(Number(stdout.trim()) / 1048576);
}
module.exports = { monitor, timing, sample, round, workingSet };
