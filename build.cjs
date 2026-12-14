const fs = require('node:fs');
const path = require('node:path');
const root = __dirname;
const read = name => fs.readFileSync(path.join(root, 'src', name), 'utf8');
let page = read('page.html');
for (const [token, file] of Object.entries({
  STYLES: 'style.css',
  ENV: 'environment.js',
  COLLISION: 'collision.js',
  VEHICLES: 'vehicles.js',
  POLICE: 'police.js',
  MISSIONS: 'missions.js',
  NPC: 'npc.js',
  WORLD: 'world.js',
  RENDER_ENGINE: 'rendering/engine.js',
  RENDER_LIGHTING: 'rendering/lighting.js',
  RENDER_CAMERA: 'rendering/camera.js',
  RENDER_ENV: 'rendering/environment.js',
  RENDER_VEHICLES: 'rendering/vehicles.js',
  RENDER: 'render.js',
  INPUT: 'input.js',
  SAVE: 'save.js',
  AUDIO: 'audio.js',
  MAP: 'map.js',
  UI: 'ui.js',
  APP: 'app.js',
})) {
  page = page.replace('/*' + token + '*/', () => read(file));
}
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
for (const file of ['UNBOUND.html', 'docs/index.html'])
  fs.writeFileSync(path.join(root, file), page);
