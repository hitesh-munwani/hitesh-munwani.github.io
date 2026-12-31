import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { buildHeights, buildTerrain, buildWater, buildNature, height, normalAt, slope, tracks, uniforms, cullNature, LAKE, HALF, SIZE, heights, GRID, rand } from './world.js';
import { buildCar, LOOKS } from './car.js';
import { Vehicle } from './drive.js';
import { Sound } from './sound.js';

const $ = id => document.getElementById(id), clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('dune.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('dune.' + k, JSON.stringify(v)); } catch {} } };
const phone = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping;
// Start with a pixel count the graphics chip can carry; frame() lowers it further if needed.
const chip = (() => { const g = renderer.getContext(), x = g.getExtension('WEBGL_debug_renderer_info'); return String(g.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : g.RENDERER)); })();
const weak = phone || /Intel|Mali|Adreno|SwiftShader|Basic Render/i.test(chip), budget = weak ? .85e6 : 3.6e6;
let ratio = Math.min(devicePixelRatio || 1, 1.75, Math.sqrt(budget / (innerWidth * innerHeight)));
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(56, 1, .25, 4200); scene.fog = new THREE.FogExp2(0xffffff, .0008);
function resize() { renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

// ---------- light, sky and time of day ----------
const TIMES = [
  { name: 'Day', el: 34, az: 128, turb: 3.2, ray: 1.1, mie: .004, cloud: .36, sun: 0xfff0d8, power: 5.2, env: .55, exposure: .52, fog: 0xb9c3cb, glow: 0xe9d6b8, density: .00042, lamps: 0 },
  { name: 'Sunset', el: 15, az: 118, turb: 5.5, ray: 2.1, mie: .006, cloud: .42, sun: 0xffb877, power: 6.4, env: .55, exposure: .56, fog: 0xb79c8d, glow: 0xffb06a, density: .00058, lamps: .5 },
  { name: 'Night', el: 38, az: 150, night: true, sun: 0x8fa6d8, power: .85, env: 1.3, exposure: 1.05, fog: 0x0a0f1a, glow: 0x141c2c, density: .0011, lamps: 1 },
];
const sky = new Sky(); sky.scale.setScalar(4000); scene.add(sky);
const nightSky = new THREE.Group(); {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3600, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 d; void main(){ float h = clamp(normalize(d).y,0.,1.); vec3 c = mix(vec3(.0105,.015,.028), vec3(.0016,.0028,.0085), pow(h,.45)); gl_FragColor = vec4(c,1.); #include <tonemapping_fragment>\n#include <colorspace_fragment>\n }'.replace('; #include', ';\n#include') }));
  const p = [], c = []; for (let i = 0; i < 3800; i++) { const v = new THREE.Vector3().randomDirection(); v.y = Math.abs(v.y); v.multiplyScalar(3400); p.push(...v); const b = Math.random() ** 5 * 1.6 + .12, w = Math.random() * .3; c.push(b * (1 - w * .5), b * (1 - w * .3), b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  const moon = new THREE.Mesh(new THREE.CircleGeometry(48, 40), new THREE.MeshBasicMaterial({ color: 0xe8ecf4, fog: false })); nightSky.moon = moon; nightSky.add(dome, stars, moon); nightSky.visible = false; scene.add(nightSky);
}
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.mapSize.setScalar(weak ? 1024 : 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .035;
Object.assign(sun.shadow.camera, weak ? { left: -22, right: 22, top: 22, bottom: -22, near: 10, far: 420 } : { left: -34, right: 34, top: 34, bottom: -34, near: 10, far: 420 }); sun.shadow.camera.updateProjectionMatrix(); scene.add(sun, sun.target);
const sunDir = new THREE.Vector3(), pmrem = new THREE.PMREMGenerator(renderer), hazeGlow = { value: new THREE.Color() }, hazeSun = { value: sunDir };
let envMap = null, now = TIMES[1], water, terrain, nature, dust;
function setTime(i) {
  now = TIMES[i]; store.set('time', i); $('time').textContent = now.name;
  sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - now.el), THREE.MathUtils.degToRad(now.az));
  const u = sky.material.uniforms; sky.visible = !now.night; nightSky.visible = !!now.night;
  if (!now.night) { u.rayleigh.value = now.ray; u.mieCoefficient.value = now.mie * now.turb / 2; u.mieDirectionalG.value = .8; u.sunPosition.value.copy(sunDir); u.cloudCoverage.value = now.cloud; u.cloudDensity.value = .45; u.cloudElevation.value = .55; }
  sun.color.set(now.sun); sun.intensity = now.power; renderer.toneMappingExposure = now.exposure; scene.fog.color.set(now.fog); scene.fog.density = now.density; hazeGlow.value.set(now.glow);
  nightSky.moon.position.copy(sunDir).multiplyScalar(3300); nightSky.moon.lookAt(0, 0, 0);
  // reflections and ambient light come from the same sky, above a floor of sand
  const env = new THREE.Scene(), floor = new THREE.Mesh(new THREE.CircleGeometry(900, 40).rotateX(-Math.PI / 2).translate(0, -14, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(.42, .28, .165).multiplyScalar(now.night ? .012 : (now.el > 20 ? .95 : .5)) }));
  const holder = now.night ? nightSky : sky, disc = u.showSunDisc.value; u.showSunDisc.value = 0; env.add(holder, floor); envMap?.dispose(); envMap = pmrem.fromScene(env, 0, 1, 5000); u.showSunDisc.value = disc; scene.add(holder);
  scene.environment = envMap.texture; scene.environmentIntensity = now.env;
  if (water) { water.material.uniforms.sunDirection.value.copy(sunDir); water.material.uniforms.sunColor.value.set(now.sun).multiplyScalar(now.night ? .1 : 1); water.material.uniforms.waterColor.value.set(0x0c3b3d).multiplyScalar(now.night ? .03 : 1); }
  if (dust) dust.light.value.set(now.sun).lerp(new THREE.Color(1, 1, 1), .35).multiplyScalar(now.night ? .03 : now.el > 20 ? 1 : .72);
}

// ---------- dust and spray ----------
class Dust {
  constructor(max) {
    this.max = max; this.next = 0; this.life = new Float32Array(max); this.span = new Float32Array(max).fill(1); this.vel = new Float32Array(max * 3); this.grow = new Float32Array(max); this.solid = new Float32Array(max); this.light = { value: new THREE.Color(1, 1, 1) };
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3)); g.setAttribute('info', new THREE.BufferAttribute(new Float32Array(max * 4), 4)); // size, alpha, turn, kind
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    for (let i = 0; i < 46; i++) { const a = Math.random() * 7, d = Math.random() ** .7 * 36, px = 64 + Math.cos(a) * d, py = 64 + Math.sin(a) * d, r = 10 + Math.random() * 18, s = x.createRadialGradient(px, py, 0, px, py, r); s.addColorStop(0, 'rgba(255,255,255,.13)'); s.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = s; x.fillRect(0, 0, 128, 128); }
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { map: { value: new THREE.CanvasTexture(c) }, light: this.light, scale: { value: 1 } },
      vertexShader: 'attribute vec4 info; uniform float scale; varying vec3 v; void main(){ v = info.yzw; vec4 m = modelViewMatrix*vec4(position,1.); gl_PointSize = min(info.x*scale/-m.z, 900.); v.x *= smoothstep(.6, 3.5, -m.z); gl_Position = projectionMatrix*m; }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 light; varying vec3 v; void main(){ vec2 p = gl_PointCoord-.5; float s = sin(v.y), c = cos(v.y); p = mat2(c,-s,s,c)*p+.5; float a = texture2D(map,p).a*v.x; if(a<.004) discard; vec3 col = v.z<.5 ? vec3(.74,.55,.36) : vec3(.86,.93,.95); gl_FragColor = vec4(col*light*(.75+.35*(1.-gl_PointCoord.y)), a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' }));
    this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  add(p, vx, vy, vz, size, grow, life, alpha, kind) {
    const i = this.next = (this.next + 1) % this.max, a = this.geo.attributes; a.position.setXYZ(i, p.x, p.y, p.z); a.info.setXYZW(i, size, 0, Math.random() * 6.28, kind); this.vel.set([vx, vy, vz], i * 3); this.life[i] = this.span[i] = life; this.grow[i] = grow; this.solid[i] = alpha;
  }
  update(dt) {
    const p = this.geo.attributes.position, f = this.geo.attributes.info;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (f.array[i * 4 + 1]) f.array[i * 4 + 1] = 0; continue; }
      this.life[i] -= dt; const t = 1 - this.life[i] / this.span[i], k = i * 3, wet = f.array[i * 4 + 3] > .5, drag = Math.exp(-dt * (wet ? .6 : 1.7));
      this.vel[k] = this.vel[k] * drag + (wet ? 0 : 1.1 * dt); this.vel[k + 1] = this.vel[k + 1] * drag - (wet ? 8.5 : .1) * dt; this.vel[k + 2] *= drag;
      for (let a = 0; a < 3; a++) p.array[k + a] += this.vel[k + a] * dt;
      f.array[i * 4] += this.grow[i] * dt; f.array[i * 4 + 1] = this.solid[i] * Math.min(1, t * 9) * (1 - t) ** 1.4; f.array[i * 4 + 2] += dt * .25;
    }
    p.needsUpdate = f.needsUpdate = true;
  }
}

// ---------- the drive ----------
const cars = [], root = new THREE.Group(), keys = new Set(), touch = { left: 0, right: 0, gas: 0, brake: 0 };
let look = clamp(store.get('look', 0), 0, 1), vehicle, sound = null, state = 'loading', mode = 'rally', view = 0, gates = [], reached = 0, clock = 0, t = 0, mapOpen = false, muted = false;
const orbit = { x: 0, y: 0, hold: false }, camPos = new THREE.Vector3(), camAim = new THREE.Vector3(), lampLight = new THREE.SpotLight(0xffefd2, 0, 95, .62, .55, 1.25), lampAim = new THREE.Object3D();
const car = () => cars[look];
function setLook(i) { look = i; cars.forEach((c, k) => { c.group.visible = k === i; }); vehicle?.setLook(LOOKS[i]); store.set('look', i); $('car').textContent = LOOKS[i].name; }

const START = { x: 130, z: 420 };
const ROUTE = [[40, 330], [-80, 120], [-240, 60], [-110, -190], [-60, -420], [150, -560], [330, -420], [250, -180], [420, 20], [470, 330], [230, 470]];
function settle([x, z]) { // nearest open, level, dry ground
  for (let r = 0; r < 160; r += 4) for (let a = 0; a < 6.28; a += .5) { const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (height(px, pz) > 1.6 && slope(px, pz) < .02 && slope(px + 5, pz) < .04 && slope(px - 5, pz) < .04 && !nature.near(px, pz).some(s => Math.hypot(s.x - px, s.z - pz) < 9)) return [px, pz]; }
  return [x, z];
}
function buildGates() {
  const cloth = n => { const c = document.createElement('canvas'); c.width = 128; c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#d8480f'; g.fillRect(0, 0, 128, 512); g.fillStyle = '#f3efe6'; g.fillRect(0, 60, 128, 130); g.fillStyle = '#17181a'; g.font = 'bold 104px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, 64, 128); g.save(); g.translate(64, 350); g.rotate(-Math.PI / 2); g.fillStyle = '#f3efe6'; g.font = 'bold 64px Arial'; g.fillText('DESERT', 0, 4); g.restore(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const pole = new THREE.CylinderGeometry(.028, .04, 4.6, 10).translate(0, 2.3, 0), metal = new THREE.MeshStandardMaterial({ color: 0x9a9ca0, roughness: .4, metalness: .9 });
  gates = ROUTE.map(settle).map(([x, z], i, all) => {
    const [px, pz] = i ? all[i - 1] : [START.x, START.z], a = Math.atan2(x - px, z - pz), mat = new THREE.MeshStandardMaterial({ map: cloth(i + 1), side: THREE.DoubleSide, roughness: .8 }), flags = [];
    for (const s of [-1, 1]) {
      const fx = x + Math.cos(a) * s * 5.5, fz = z - Math.sin(a) * s * 5.5, g = new THREE.Group(), p = new THREE.Mesh(pole, metal), f = new THREE.Mesh(new THREE.PlaneGeometry(.85, 3.3, 8, 10).translate(.43, 2.85, 0), mat);
      p.castShadow = f.castShadow = true; g.add(p, f); g.position.set(fx, height(fx, fz) - .05, fz); g.rotation.y = a + .35; scene.add(g); flags.push({ mesh: f, rest: f.geometry.attributes.position.array.slice() });
    }
    return { x, z, y: height(x, z), flags };
  });
}
function begin(m) {
  mapOpen = false; $('mapview').hidden = true; mode = m; reached = 0; clock = 0; t = 0; sound ||= new Sound(); sound.ac.resume(); sound.muted = muted; const g = gates[0];
  vehicle.place(START.x, START.z, Math.atan2(g.x - START.x, g.z - START.z)); tracks.cx = null; state = 'play'; camPos.set(0, -999, 0); orbit.x = orbit.y = 0;
  $('screen').hidden = true; $('hud').hidden = false; $('pads').hidden = !phone; $('goal').hidden = m !== 'rally';
}
function finish() {
  state = 'done'; const best = Math.min(store.get('best', 1e9), clock); store.set('best', best); $('title').textContent = 'Rally finished'; $('msg').textContent = `Your time: ${time(clock)}. Best time: ${time(best)}.`; $('rally').textContent = 'Drive again'; $('screen').hidden = false; $('hud').hidden = true; $('pads').hidden = true;
}
const time = s => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
function recover(note) { // back on level ground close by
  let [x, z] = settle([vehicle.pos.x, vehicle.pos.z]); const g = gates[reached]; vehicle.place(x, z, mode === 'rally' && g ? Math.atan2(g.x - x, g.z - z) : vehicle.heading); camPos.y = -999; if (note) say(note);
}
let sayTimer; function say(text) { $('say').textContent = text; $('say').style.opacity = 1; clearTimeout(sayTimer); sayTimer = setTimeout(() => $('say').style.opacity = 0, 2400); }

// ---------- map ----------
const mapArt = document.createElement('canvas');
function paintMap() {
  const n = 1024; mapArt.width = mapArt.height = n; const g = mapArt.getContext('2d'), img = g.createImageData(n, n), d = img.data;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const h = heights[j * GRID + i], hx = heights[j * GRID + Math.min(i + 1, n)] - h, hz = heights[Math.min(j + 1, n) * GRID + i] - h, o = (j * n + i) * 4, steep = Math.hypot(hx, hz) / 2;
    let c = h < 0 ? [lerp(74, 34, clamp(-h / 5)), lerp(146, 92, clamp(-h / 5)), lerp(160, 122, clamp(-h / 5))] : h < 2.6 ? [142, 150, 96] : [206, 170, 118];
    if (h > 14) { const k = clamp((steep - .3) / .5) * clamp((h - 14) / 16); c = c.map((v, a) => lerp(v, lerp([128, 98, 74][a], [214, 200, 184][a], clamp((h - 90) / 180)), k)); }
    const s = h < 0 ? 1 : clamp(1 + (hx * .62 + hz * .62) * .55, .5, 1.35); d[o] = c[0] * s; d[o + 1] = c[1] * s; d[o + 2] = c[2] * s; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}
const toMap = (x, z) => [(x + HALF) / SIZE * 1024, (z + HALF) / SIZE * 1024];
function marks(g, k) { // checkpoints and the route between them; k keeps sizes constant on screen
  if (mode !== 'rally') return; g.lineWidth = 3 * k; g.setLineDash([9 * k, 7 * k]); g.strokeStyle = 'rgba(255,255,255,.75)'; g.beginPath(); gates.forEach((c, i) => { const [x, y] = toMap(c.x, c.z); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]);
  gates.forEach((c, i) => { const [x, y] = toMap(c.x, c.z), next = i === reached; g.fillStyle = i < reached ? '#4b8f4f' : next ? '#ff5a1c' : '#2a2320'; g.strokeStyle = '#fff'; g.lineWidth = 2 * k; g.beginPath(); g.arc(x, y, (next ? 11 : 8.5) * k, 0, 7); g.fill(); g.stroke(); g.fillStyle = '#fff'; g.font = `bold ${11 * k}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(i + 1, x, y + .5 * k); });
}
function arrow(g, x, y, a, k) { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 2 * k; g.beginPath(); g.moveTo(0, -12 * k); g.lineTo(8 * k, 9 * k); g.lineTo(0, 4 * k); g.lineTo(-8 * k, 9 * k); g.closePath(); g.fill(); g.stroke(); g.restore(); }
function drawMini() {
  const c = $('mini'), g = c.getContext('2d'), s = c.width, zoom = 1.15, [x, y] = toMap(vehicle.pos.x, vehicle.pos.z), a = vehicle.heading; g.clearRect(0, 0, s, s); g.save(); g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 3, 0, 7); g.clip(); g.fillStyle = '#6d5a47'; g.fillRect(0, 0, s, s);
  g.translate(s / 2, s / 2); g.rotate(a + Math.PI); g.scale(zoom, zoom); g.translate(-x, -y); g.drawImage(mapArt, 0, 0); marks(g, 2 / zoom * .82); g.restore();
  arrow(g, s / 2, s / 2, 0, 1.7); g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 4; g.beginPath(); g.arc(s / 2, s / 2, s / 2 - 3, 0, 7); g.stroke();
}
function drawMap() {
  const c = $('big'), g = c.getContext('2d'); c.width = c.height = 1024; g.drawImage(mapArt, 0, 0); marks(g, 1.6); g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.65)'; g.lineWidth = 5; g.font = '600 24px system-ui'; g.textAlign = 'center';
  for (const [name, x, z] of [['Lake', LAKE.x, LAKE.z + 10], ['River', 410, -300], ['Black Range', -390, -250], ['Dune Sea', -330, 420]]) { const p = toMap(x, z); g.strokeText(name, ...p); g.fillText(name, ...p); }
  const p = toMap(vehicle.pos.x, vehicle.pos.z); arrow(g, ...p, Math.PI - vehicle.heading, 1.9);
}
function toggleMap(v = !mapOpen) { if (state !== 'play') return; mapOpen = v; $('mapview').hidden = !v; if (v) drawMap(); }

// ---------- frame ----------
const input = { gas: 0, steer: 0, hand: false }, a1 = new THREE.Vector3(), a2 = new THREE.Vector3(), a3 = new THREE.Vector3(), has = (...k) => k.some(c => keys.has(c));
function readInput() {
  const on = state === 'play' && !mapOpen; input.gas = on ? clamp((has('KeyW', 'ArrowUp') || touch.gas ? 1 : 0) - (has('KeyS', 'ArrowDown') || touch.brake ? 1 : 0), -1, 1) : 0;
  input.steer = on ? clamp((has('KeyA', 'ArrowLeft') || touch.left ? 1 : 0) - (has('KeyD', 'ArrowRight') || touch.right ? 1 : 0), -1, 1) : 0; input.hand = state !== 'play' || mapOpen || has('Space');
}
function effects(dt) {
  const v = vehicle.vel.length();
  for (const w of vehicle.wheels) {
    if (!w.contact) { w.last = null; continue; }
    const g = w.ground, wet = g.y < .05; a1.set(0, 0, 1).applyQuaternion(vehicle.quat); a1.y = 0; a1.normalize();
    if (g.y > -.05 && w.rock < .5) { // press the tread into the sand, however fast we are going
      const last = w.last || g, d = Math.hypot(g.x - last.x, g.z - last.z), steps = d > 6 ? 1 : Math.max(1, Math.ceil(d / .09)), depth = clamp(.5 + w.load / 16000 + w.slip * .4, 0, 1);
      if (d > .02 || !w.last) for (let i = 1; i <= steps; i++) { const x = lerp(last.x, g.x, i / steps), z = lerp(last.z, g.z, i / steps); w.run = (w.run || 0) + d / steps; tracks.press(x, z, a1.x, a1.z, LOOKS[look].tyre / 2, depth * (Math.sin(w.run * 28) > -.25 ? 1 : .68)); }
      w.last = (w.last || new THREE.Vector3()).copy(g);
    } else w.last = null;
    const throwing = v * .045 + w.slip * 1.1 + w.latSlip * .16; if (v < 1.5 && w.slip < .15) continue;
    if (Math.random() < throwing * dt * (wet ? 75 : 46)) {
      a2.copy(g).addScaledVector(a1, -.3); a2.y = Math.max(a2.y, wet ? 0 : -9) + .12; const s = (Math.random() - .5);
      if (wet) for (let k = 0; k < 2; k++) dust.add(a2, vehicle.vel.x * .45 + (Math.random() - .5) * v * .35, 1.4 + Math.random() * v * .28, vehicle.vel.z * .45 + (Math.random() - .5) * v * .35, .25, 1.5, .55 + Math.random() * .4, .8, 1);
      else dust.add(a2, vehicle.vel.x * .22 + s * 1.6, .55 + Math.random() * (1 + w.slip * 1.6), vehicle.vel.z * .22 + s * 1.6, .55 + Math.random() * .4, 1.9 + v * .06, 1.6 + Math.random() * 1.7, clamp(.12 + throwing * .12, 0, .38) * (1 - w.rock * .75), 0);
    }
  }
}
function follow(dt) {
  if (window.game.shot) { const s = window.game.shot, q = vehicle.heading; const w = (x, y, z, o) => o.set(vehicle.pos.x + Math.cos(q) * x + Math.sin(q) * z, vehicle.pos.y + y, vehicle.pos.z - Math.sin(q) * x + Math.cos(q) * z); w(s[0], s[1], s[2], camera.position); camera.up.set(0, 1, 0); camera.lookAt(w(s[3] || 0, s[4] || 0, s[5] || 0, a3)); camera.fov = s[6] || 45; camera.updateProjectionMatrix(); return; }
  const p = vehicle.pos, v = vehicle.vel.length(); a1.set(0, 0, 1).applyQuaternion(vehicle.quat); a1.y = 0; a1.normalize(); if (!orbit.hold) { orbit.x *= 1 - Math.min(1, dt * (v > 2 ? 1.6 : .25)); orbit.y *= 1 - Math.min(1, dt * (v > 2 ? 1.6 : .25)); }
  if (state !== 'play') { const a = t * .09 + 2.4, r = innerWidth < innerHeight ? 11 : 7.6; camera.position.set(p.x + Math.sin(a) * r, 0, p.z + Math.cos(a) * r); camera.position.y = Math.max(p.y + .75, height(camera.position.x, camera.position.z) + .7); camera.lookAt(p.x, p.y + .35, p.z); camera.fov = 44; camera.updateProjectionMatrix(); return; }
  if (view === 2) { a2.set(0, .93, .95).applyQuaternion(vehicle.quat).add(p); camera.position.copy(a2); a3.set(Math.sin(orbit.x) * 9, .55 - orbit.y * 4, 9 * Math.cos(orbit.x)).applyQuaternion(vehicle.quat).add(p); camera.up.set(0, 1, 0).applyQuaternion(vehicle.quat).lerp(a2.set(0, 1, 0), .4).normalize(); camera.lookAt(a3); camera.fov = 68; camera.updateProjectionMatrix(); return; }
  camera.up.set(0, 1, 0); const far = [6.9, 11.5][view] * (camera.aspect < 1 ? 1.35 : 1), high = [2.05, 3.7][view];
  const a = Math.atan2(a1.x, a1.z) + orbit.x; a2.set(p.x - Math.sin(a) * far, p.y + high + orbit.y * 5, p.z - Math.cos(a) * far); a2.y = Math.max(a2.y, height(a2.x, a2.z) + .9);
  if (camPos.y < -900) { camPos.copy(a2); camAim.copy(p); }
  const k = 1 - Math.exp(-dt * 6.5); camPos.x += vehicle.vel.x * dt * .93; camPos.z += vehicle.vel.z * dt * .93; camPos.lerp(a2, k); camPos.y = Math.max(camPos.y, height(camPos.x, camPos.z) + .65);
  camAim.lerp(a3.copy(p).addScaledVector(a1, 1.2), 1 - Math.exp(-dt * 16)); camera.position.copy(camPos);
  const buzz = clamp(v / 34) * .012; camera.position.x += Math.sin(t * 61) * buzz; camera.position.y += Math.sin(t * 73) * buzz; camera.lookAt(camAim.x, camAim.y + .72, camAim.z); camera.fov = lerp(camera.fov, 54 + clamp(v / 40) * 16, .06); camera.updateProjectionMatrix();
}
function hud() {
  $('kmh').textContent = Math.round(Math.abs(vehicle.speed) * 3.6); $('gear').textContent = vehicle.speed < -.5 ? 'R' : Math.abs(vehicle.speed) < .4 && !input.gas ? 'N' : vehicle.gear + 1; $('rev').style.width = clamp((vehicle.rpm - 700) / 3500) * 100 + '%';
  if (mode === 'rally') {
    const g = gates[reached]; $('clock').textContent = time(clock); $('count').textContent = `${reached} / ${gates.length}`; const d = Math.hypot(g.x - vehicle.pos.x, g.z - vehicle.pos.z);
    a1.set(g.x, g.y + 5.6, g.z).project(camera); const back = a1.z > 1; let x = (back ? -a1.x : a1.x) * .5 + .5, y = back ? .9 : .5 - a1.y * .5; const out = back || x < .06 || x > .94; x = back ? (x < .5 ? .06 : .94) : clamp(x, .06, .94); y = clamp(y, .16, .72);
    $('goal').style.transform = `translate(${x * innerWidth}px,${y * innerHeight}px) translate(-50%,-100%)`; $('goaltext').textContent = d < 1000 ? Math.round(d) + ' m' : (d / 1000).toFixed(1) + ' km'; $('goalicon').textContent = out ? (x < .5 ? '◀' : '▶') : '▼';
  } else { $('clock').textContent = 'Free drive'; $('count').textContent = ''; }
}
let last = 0, frames = 0, slow = 0, tick = 0;
export function advance(dt) {
  t += dt; readInput(); if (state === 'play' && !mapOpen) clock += dt; vehicle.update(dt, input, nature.near(vehicle.pos.x, vehicle.pos.z)); const c = car(); vehicle.pose(c); c.flag.material.emissiveIntensity = now.night ? .01 : .2; c.waveFlag(t, vehicle.vel.length()); effects(dt); dust.update(dt); tracks.follow(vehicle.pos.x, vehicle.pos.z);
  uniforms.carPos.value.copy(vehicle.pos); uniforms.time.value = t; water.material.uniforms.time.value = t * .045; if (sky.visible) sky.material.uniforms.time.value = t;
  const lit = now.lamps, braking = input.gas < 0 && vehicle.speed > .5 || input.hand; c.mats.lamp.emissiveIntensity = lit > .9 ? 9 : lit > 0 ? 5 : 1.1; c.mats.brake.emissiveIntensity = braking ? 4 : .25 + lit; c.mats.body.emissiveIntensity = lit > .9 ? 3.2 : lit > 0 ? 2.2 : .75; lampLight.intensity = lit > .9 ? 340 : lit > 0 ? 90 : 0;
  for (const g of gates) if (Math.hypot(g.x - vehicle.pos.x, g.z - vehicle.pos.z) < 320) g.flags.forEach(({ mesh, rest }, s) => { const p = mesh.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const u = rest[i * 3]; p.setZ(i, Math.sin(u * 5 - t * 6 + rest[i * 3 + 1] * 1.4 + s) * u * .22); } p.needsUpdate = true; mesh.geometry.computeVertexNormals(); });
  if (state === 'play') {
    const g = gates[reached]; if (mode === 'rally' && Math.hypot(g.x - vehicle.pos.x, g.z - vehicle.pos.z) < 8) { reached++; sound?.chime(); if (reached >= gates.length) finish(); else say(`Checkpoint ${reached} of ${gates.length}`); }
    if (height(vehicle.pos.x, vehicle.pos.z) < -1.75) recover('Too deep. Back on the shore.'); else if (vehicle.flipped > 2) recover('Back on four wheels');
  }
  terrain.update(vehicle.pos.x, vehicle.pos.z); follow(dt); cullNature(camera.position); sky.position.copy(camera.position); nightSky.position.copy(camera.position); sound?.update(vehicle, state === 'play' && !mapOpen);
}
function draw() {
  // the shadow box moves in whole texels so that shadows do not crawl
  const texel = sun.shadow.camera.right * 2 / sun.shadow.mapSize.x; a1.set(0, 0, 1).applyQuaternion(vehicle.quat); sun.target.position.set(Math.round((vehicle.pos.x + a1.x * 5) / texel) * texel, vehicle.pos.y, Math.round((vehicle.pos.z + a1.z * 5) / texel) * texel); sun.position.copy(sun.target.position).addScaledVector(sunDir, 200);
  if (tracks.dirty && tick++ % 3 === 0) { tracks.texture.needsUpdate = true; tracks.dirty = false; }
  dust.points.material.uniforms.scale.value = innerHeight * ratio / (2 * Math.tan(camera.fov * Math.PI / 360)); if (state === 'play') { hud(); if (frames % 4 === 1) drawMini(); if (mapOpen && frames % 20 === 0) drawMap(); } renderer.render(scene, camera);
}
function frame(ms) {
  requestAnimationFrame(frame); const raw = (ms - last) / 1000; last = ms; frames++; if (raw > 0 && raw < .1) { // longer gaps mean the browser is holding the page back, not a slow chip
    slow += ((raw > .024 ? 1 : 0) - slow) * .02; if (frames > 90 && slow > .6 && ratio * ratio * innerWidth * innerHeight > 4.2e5) { ratio *= .87; slow = 0; resize(); } }
  advance(clamp(raw || 0, 0, .05)); draw();
}

// ---------- controls ----------
const cycleTime = () => setTime((TIMES.indexOf(now) + 1) % TIMES.length), setMuted = v => { muted = v; if (sound) sound.muted = v; $('sound').textContent = v ? 'Off' : 'On'; };
addEventListener('keydown', e => {
  if (/^(Arrow|Space)/.test(e.code)) e.preventDefault(); if (e.repeat || e.ctrlKey || e.metaKey) return; keys.add(e.code);
  ({ KeyC: () => setLook(1 - look), KeyV: () => { view = (view + 1) % 3; camPos.y = -999; }, KeyM: () => toggleMap(), KeyT: cycleTime, KeyN: () => setMuted(!muted), KeyR: () => state === 'play' && recover(), Escape: () => mapOpen ? toggleMap(false) : state === 'play' ? pause() : state === 'pause' && resume() })[e.code]?.();
});
function pause() { state = 'pause'; $('title').textContent = 'Paused'; $('msg').textContent = 'Press Esc or Continue to go on.'; $('go').hidden = false; $('screen').hidden = false; $('hud').hidden = true; $('pads').hidden = true; }
function resume() { state = 'play'; $('go').hidden = true; $('screen').hidden = true; $('hud').hidden = false; $('pads').hidden = !phone; }
addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => { keys.clear(); for (const k in touch) touch[k] = 0; });
document.addEventListener('visibilitychange', () => sound && (document.hidden ? sound.ac.suspend() : sound.ac.resume()));
$('c').addEventListener('pointerdown', e => { orbit.hold = true; orbit.px = e.clientX; orbit.py = e.clientY; $('c').setPointerCapture(e.pointerId); }); $('c').addEventListener('pointermove', e => { if (!orbit.hold) return; orbit.x -= (e.clientX - orbit.px) * .006; orbit.y = clamp(orbit.y + (e.clientY - orbit.py) * .004, -.35, 1.2); orbit.px = e.clientX; orbit.py = e.clientY; });
for (const n of ['pointerup', 'pointercancel']) $('c').addEventListener(n, () => orbit.hold = false);
for (const b of document.querySelectorAll('[data-pad]')) { const k = b.dataset.pad; b.addEventListener('pointerdown', e => { e.preventDefault(); touch[k] = 1; b.setPointerCapture(e.pointerId); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => touch[k] = 0); }
const press = (id, fn) => $(id).addEventListener('click', () => { $(id).blur(); fn(); });
press('rally', () => { $('go').hidden = true; begin('rally'); }); press('free', () => { $('go').hidden = true; begin('free'); }); press('go', resume); press('bcar', () => setLook(1 - look)); press('btime', cycleTime); press('bsound', () => setMuted(!muted)); press('bmap', () => toggleMap()); press('bview', () => { view = (view + 1) % 3; camPos.y = -999; }); press('breset', () => recover()); press('mini', () => toggleMap()); press('mapview', () => toggleMap(false));

// ---------- start-up ----------
const step = (text, p) => { $('load').textContent = text; $('bar').style.width = p * 100 + '%'; return new Promise(r => setTimeout(r, 20)); };
async function boot() {
  resize(); await step('Shaping the desert', .02); await buildHeights(p => { $('bar').style.width = p * 45 + '%'; });
  await step('Laying sand and rock', .48); terrain = buildTerrain(scene);
  const shader = terrain.material.onBeforeCompile; terrain.material.onBeforeCompile = s => { shader(s); s.uniforms.hazeGlow = hazeGlow; s.uniforms.hazeSun = hazeSun; s.fragmentShader = s.fragmentShader.replace('varying vec3 wp;', 'varying vec3 wp; uniform vec3 hazeGlow, hazeSun;').replace('#include <fog_fragment>', 'float haze = 1. - exp(-fogDensity*fogDensity*vFogDepth*vFogDepth); float toSun = pow(max(dot(normalize(wp-cameraPosition), hazeSun), 0.), 5.); gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, hazeGlow, toSun), haze);'); };
  await step('Filling the lake', .6); water = buildWater(scene); await step('Planting palms', .66); nature = buildNature(scene, {}); await step('Building the pickup', .76);
  scene.add(root); for (const l of LOOKS) { const c = buildCar(l); c.root = root; c.group = new THREE.Group(); c.group.add(c.body, ...c.wheels.map(w => w.hold)); root.add(c.group); cars.push(c); await step('Building the pickup', .76 + cars.length * .06); }
  dust = new Dust(phone ? 240 : 520); scene.add(dust.points); lampLight.position.set(0, .35, 2.5); lampAim.position.set(0, -1.6, 22); root.add(lampLight, lampAim); lampLight.target = lampAim;
  buildGates(); paintMap(); vehicle = new Vehicle(LOOKS[look]); setLook(look); vehicle.place(START.x, START.z, Math.atan2(gates[0].x - START.x, gates[0].z - START.z)); setTime(clamp(store.get('time', 1), 0, 2)); terrain.update(START.x, START.z, true);
  await step('Lighting the scene', .94); advance(.016); draw(); await step('Ready', 1); $('loading').hidden = true; $('menu').hidden = false; const best = store.get('best', 0); if (best) $('msg').textContent += ` Best time: ${time(best)}.`; state = 'menu'; requestAnimationFrame(ms => { last = ms; frame(ms); });
}
window.game = { Sound, vehicle: () => vehicle, keys, begin, advance, draw, setTime, setLook, camera, renderer, scene, gates: () => gates, orbit, setView: v => { view = v; camPos.y = -999; }, state: () => ({ state, reached, clock, ratio }), height };
boot().catch(e => { console.error(e); $('load').textContent = 'The game could not start: ' + e.message + '. It needs WebGL 2 in a recent Chrome, Edge, Firefox or Safari.'; });
