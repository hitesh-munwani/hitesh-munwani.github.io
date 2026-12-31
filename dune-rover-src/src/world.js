// The land: height map, terrain mesh and shading, water, plants and rocks. Units are metres.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const SIZE = 2048, CELL = 2, GRID = SIZE / CELL + 1, HALF = SIZE / 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------- noise ----------
let seed = 7;
export const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const perm = new Uint8Array(512);
{ const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const GX = new Float32Array(256), GY = new Float32Array(256);
for (let i = 0; i < 256; i++) { GX[i] = Math.cos(i * 2.399963); GY[i] = Math.sin(i * 2.399963); }
// gradient noise, about -0.7..0.7; `wrap` makes it tile every `wrap` units
function noise(x, y, wrap = 256) {
  const fx = Math.floor(x), fy = Math.floor(y), dx = x - fx, dy = y - fy;
  const m = v => ((v % wrap) + wrap) % wrap & 255;
  const x0 = m(fx), x1 = m(fx + 1), y0 = m(fy), y1 = m(fy + 1);
  const g = (ix, iy, a, b) => { const h = perm[perm[ix] + iy]; return GX[h] * a + GY[h] * b; };
  const u = dx * dx * dx * (dx * (dx * 6 - 15) + 10), v = dy * dy * dy * (dy * (dy * 6 - 15) + 10);
  return lerp(lerp(g(x0, y0, dx, dy), g(x1, y0, dx - 1, dy), u), lerp(g(x0, y1, dx, dy - 1), g(x1, y1, dx - 1, dy - 1), u), v);
}
function fbm(x, y, octaves, wrap = 256) {
  let sum = 0, amp = 1;
  for (let i = 0; i < octaves; i++) { sum += noise(x, y, wrap) * amp; x *= 2; y *= 2; wrap *= 2; amp *= .5; }
  return sum;
}
function ridged(x, y, octaves) {
  let sum = 0, amp = .55, prev = 1;
  for (let i = 0; i < octaves; i++) {
    let v = noise(x, y), n = 1 - (Math.sqrt(v * v + .0035) - .03) * 1.9; n = Math.max(0, n) ** 2;
    sum += n * amp * prev; prev = n; amp *= .5; x = x * 2.03 + 17.1; y = y * 2.03 + 9.7;
  }
  return sum;
}

// ---------- height map ----------
export const LAKE = { x: 260, z: 190, r: 165 };
const RIVER = [[330, 60], [390, -90], [330, -230], [420, -380], [380, -540], [470, -700], [440, -1024]];
function riverDistance(x, z) {
  let best = 1e9, along = 0;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1], dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; along = i + t; }
  }
  return [best, along];
}
function shape(x, z) {
  // dunes: a long windward slope and a short, steep slip face
  const wx = x * .82 + z * .57, bend = noise(x * .0042, z * .0042) * 150 + noise(x * .013, z * .013) * 26;
  const phase = (wx + bend) / 118, t = phase - Math.floor(phase);
  const crest = t < .74 ? smooth(0, 1, t / .74) : 1 - smooth(0, 1, (t - .74) / .26);
  const field = clamp(.62 + noise(x * .0031 + 9, z * .0031) * 1.5, .1, 1.15);
  let h = 7 + crest * 10.5 * field + noise(x * .0022, z * .0022 + 40) * 13;
  h += noise(x * .03, z * .03) * 1.3 + noise(x * .085, z * .085) * .22;
  // mountains: a rim round the whole map and one range inside it
  const edge = (Math.abs(x / HALF) ** 5 + Math.abs(z / HALF) ** 5) ** .2 + noise(x * .005, z * .005) * .13;
  const rim = smooth(.7, 1, edge);
  const inner = 1 - smooth(.3, 1, Math.hypot((x + 390) / 330, (z + 250) / 210) + noise(x * .008 + 5, z * .008) * .35);
  const m = Math.max(rim, inner * .62);
  if (m > .001) {
    const r0 = ridged(x * .0034 + 3, z * .0034 + 8, 6), r = r0 * 1.5 / (1 + r0 * .75);
    h += m * (r * 235 + 26 * rim) + m * m * 60 * rim;
  }
  // the lake and the river that feeds it
  const ld = Math.hypot(x - LAKE.x, (z - LAKE.z) * 1.25) + noise(x * .011, z * .011) * 70 + noise(x * .04, z * .04) * 9;
  const basin = 1 - smooth(LAKE.r * .55, LAKE.r * 1.75, ld);
  h = lerp(h, lerp(3.2, -5.5, 1 - smooth(LAKE.r * .25, LAKE.r * 1.08, ld)), basin);
  if (x > 180 && z < 120) {
    const [d0] = riverDistance(x + noise(z * .012, 3) * 46, z), d = d0 + noise(x * .05, z * .05) * 5;
    const valley = 1 - smooth(12, 105, d);
    if (valley > 0) h = lerp(h, lerp(1.9, -.85, 1 - smooth(5, 21, d)), valley);
  }
  return Math.max(h, -6);
}
export const heights = new Float32Array(GRID * GRID);
export async function buildHeights(progress) {
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) heights[j * GRID + i] = shape(i * CELL - HALF, j * CELL - HALF);
    if (j % 128 === 0) { progress(j / GRID); await new Promise(r => setTimeout(r)); }
  }
}
const cell = (i, j) => heights[clamp(j, 0, GRID - 1) * GRID + clamp(i, 0, GRID - 1)];
// The same two triangles per cell that the mesh draws, so wheels sit exactly on the surface.
export function height(x, z) {
  const u = (x + HALF) / CELL, v = (z + HALF) / CELL, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
  const h10 = cell(i + 1, j), h01 = cell(i, j + 1);
  return a + b < 1 ? cell(i, j) * (1 - a - b) + h10 * a + h01 * b : cell(i + 1, j + 1) * (a + b - 1) + h10 * (1 - b) + h01 * (1 - a);
}
export function normalAt(x, z, out, e = 1.2) {
  return out.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
}
const tmpN = new THREE.Vector3();
export const slope = (x, z) => 1 - normalAt(x, z, tmpN, 3).y;

// ---------- detail textures, all generated ----------
// rgb = normal, a = height
function detailTexture(size, metres, strength, fn) {
  const h = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = fn(x / size, y / size);
  const at = (x, y) => h[((y + size) % size) * size + (x + size) % size], step = metres / size * 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength / step, ny = (at(x, y - 1) - at(x, y + 1)) * strength / step;
    const l = Math.hypot(nx, ny, 1), o = (y * size + x) * 4;
    data[o] = (nx / l * .5 + .5) * 255; data[o + 1] = (ny / l * .5 + .5) * 255; data[o + 2] = (1 / l * .5 + .5) * 255;
    data[o + 3] = clamp(at(x, y) * .5 + .5) * 255;
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
}
const TAU = Math.PI * 2;
const makeRipples = () => detailTexture(512, 3.2, .03, (u, v) => {
  const p = v * 22 + fbm(u * 4, v * 4, 3, 4) * 1.15 + noise(u * 2, v * 2, 2) * 1.1, t = p - Math.floor(p);
  const wave = t < .68 ? t / .68 : (1 - t) / .32; // same lopsided profile as the dunes, in miniature
  return (smooth(0, 1, wave) * 2 - 1) * (.72 + noise(u * 6 + 3, v * 6, 6) * .7) + noise(u * 64, v * 64, 64) * .1;
});
const makeGrain = () => detailTexture(512, .7, .0035, (u, v) => (rand() * 2 - 1) * .55 + noise(u * 90, v * 90, 90) * .7);
const makeRock = () => detailTexture(512, 9, .55, (u, v) => {
  let n = 0, a = .6, f = 5; for (let i = 0; i < 6; i++) { n += (.5 - Math.abs(noise(u * f + i * 7, v * f, f)) * 1.8) * a; a *= .56; f *= 2; } return n;
});
const makeWaves = () => detailTexture(256, 6, .33, (u, v) => fbm(u * 6, v * 6, 4, 6) * 1.2);

// ---------- tyre tracks: a map that follows the car and wraps round ----------
const TRACK = 1024, TRACK_METRES = 102.4, TEXEL = TRACK_METRES / TRACK;
export const tracks = {
  data: new Uint8Array(TRACK * TRACK), dirty: false, cx: null, cz: null,
  press(x, z, dirX, dirZ, half, depth) { // a wheel-wide bar across the direction of travel
    const steps = Math.ceil(half * 2 / TEXEL * 1.6);
    for (let s = -steps; s <= steps; s++) for (let q = -1; q <= 1; q++) {
      const o = s / steps, px = x - dirZ * o * half * 1.45 + dirX * q * TEXEL * .7, pz = z + dirX * o * half * 1.45 + dirZ * q * TEXEL * .7;
      const edge = Math.abs(o) * 1.45, v = edge < .85 ? depth : depth * clamp((1.45 - edge) / .6);
      const at = (Math.floor(pz / TEXEL) & (TRACK - 1)) * TRACK + (Math.floor(px / TEXEL) & (TRACK - 1));
      if (this.data[at] < v * 255) this.data[at] = v * 255;
    }
    this.dirty = true;
  },
  follow(x, z) { // wipe the strips that have just come round from the far side
    const cx = Math.floor(x / TEXEL), cz = Math.floor(z / TEXEL);
    if (this.cx === null || Math.abs(cx - this.cx) > 400 || Math.abs(cz - this.cz) > 400) { this.data.fill(0); this.cx = cx; this.cz = cz; this.dirty = true; return; }
    while (this.cx !== cx) { const d = Math.sign(cx - this.cx); this.cx += d; const col = (this.cx + d * 511) & 1023; for (let j = 0; j < TRACK; j++) this.data[j * TRACK + col] = 0; }
    while (this.cz !== cz) { const d = Math.sign(cz - this.cz); this.cz += d; const row = (this.cz + d * 511) & 1023; this.data.fill(0, row * TRACK, row * TRACK + TRACK); }
  },
};

export const uniforms = { time: { value: 0 }, carPos: { value: new THREE.Vector3() } };

function terrainMaterial() {
  const trackTex = new THREE.DataTexture(tracks.data, TRACK, TRACK, THREE.RedFormat);
  trackTex.wrapS = trackTex.wrapT = THREE.RepeatWrapping; trackTex.magFilter = trackTex.minFilter = THREE.LinearFilter; trackTex.unpackAlignment = 1; trackTex.needsUpdate = true;
  tracks.texture = trackTex;
  const mat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: .75 });
  const maps = { ripples: { value: makeRipples() }, grain: { value: makeGrain() }, rockTex: { value: makeRock() }, trackMap: { value: trackTex } };
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, maps, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wp; varying vec3 wn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nwp = (modelMatrix*vec4(position,1.)).xyz; wn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 wp; varying vec3 wn;
      uniform sampler2D ripples, grain, rockTex, trackMap; uniform vec3 carPos; uniform float time;
      float rockAmt, wet; vec3 landNormal;
      vec4 rockAt(vec3 p, vec3 n, float s, vec3 dx, vec3 dy){ // three projections, skipping those that hardly count
        vec3 w = max(pow(abs(n), vec3(4.)) - .02, 0.); w /= w.x+w.y+w.z; vec4 c = vec4(0.); p *= s; dx *= s; dy *= s;
        if (w.x > 0.) c += textureGrad(rockTex, p.zy, dx.zy, dy.zy)*w.x; if (w.y > 0.) c += textureGrad(rockTex, p.xz, dx.xz, dy.xz)*w.y; if (w.z > 0.) c += textureGrad(rockTex, p.xy, dx.xy, dy.xy)*w.z;
        return c; }
      float dentAt(vec2 p){ return texture2D(trackMap, p/${TRACK_METRES.toFixed(1)}).r; }`)
      .replace('#include <color_fragment>', `
      vec3 N0 = normalize(wn), dx = dFdx(wp), dy = dFdy(wp); vec2 p = wp.xz; float dist = length(cameraPosition - wp);
      vec4 big = texture2D(rockTex, p*.0031), mid = texture2D(rockTex, p*.021);
      rockAmt = smoothstep(.1, .2, 1.-N0.y + (mid.a-.5)*.16 + (big.a-.5)*.06) * smoothstep(12., 26., wp.y + big.a*8.);
      wet = 1. - smoothstep(.15, 1.15, wp.y + (mid.a-.5)*.7);
      // wind ripples run across the wind and fade out with distance, on slip faces and on wet sand
      vec2 q = mat2(.57,-.82,.82,.57)*p;
      float gust = smoothstep(.35, .62, texture2D(rockTex, p*.0075).a);
      vec4 r1 = texture2D(ripples, q/3.2), r2 = texture2D(ripples, q.xy/7.7+.37);
      float rip = (1.-rockAmt)*(1.-wet)*mix(.35, 1., gust)*(1.-smoothstep(60., 190., dist));
      vec2 rn = ((r1.xy-.5)*.42 + (r2.xy-.5)*.24)*rip;
      rn = rn*mat2(.57,-.82,.82,.57);
      vec4 g1 = vec4(.5), g2 = vec4(.5); if (dist < 70.) { g2 = textureGrad(grain, p/2.9, dx.xz/2.9, dy.xz/2.9); if (dist < 30.) g1 = textureGrad(grain, p/.7, dx.xz/.7, dy.xz/.7); }
      vec2 gn = (g1.xy-.5)*.55*(1.-smoothstep(4., 22., dist)) + (g2.xy-.5)*.3*(1.-smoothstep(15., 70., dist));
      // ruts pressed by the tyres
      float near = 1. - smoothstep(38., 49., length(p - carPos.xz)); float e = .11;
      float d0 = 0.; vec2 tn = vec2(0.);
      if (near > 0.) { d0 = dentAt(p)*near; tn = vec2(dentAt(p+vec2(e,0.))-dentAt(p-vec2(e,0.)), dentAt(p+vec2(0.,e))-dentAt(p-vec2(0.,e)))*near*.75; }
      rn *= 1.-d0*.9;
      vec4 rk = vec4(.5), rk2 = vec4(.5); if (rockAmt > .004) { rk = rockAt(wp, N0, .11, dx, dy); rk2 = rockAt(wp, N0, .021, dx, dy); }
      vec2 kn = ((rk.xy-.5)*1.7 + (rk2.xy-.5)*2.1)*rockAmt;
      landNormal = normalize(N0 + vec3(rn.x+gn.x*(1.-rockAmt)+tn.x+kn.x, 0., rn.y+gn.y*(1.-rockAmt)+tn.y+kn.y));
      vec3 sand = mix(vec3(.47,.27,.125), vec3(.62,.40,.215), smoothstep(.3,.7,big.a));
      sand *= .9 + .2*mid.a; sand *= .93 + .07*r1.a*rip + .1*(g1.a-.5)*(1.-smoothstep(6.,30.,dist)) + .07*(g2.a-.5);
      sand = mix(sand, sand*vec3(.72,.66,.6), d0*.75);
      float strata = texture2D(rockTex, vec2(wp.y*.017 + big.a*.12, .3)).a*.6 + texture2D(rockTex, vec2(wp.y*.06 + mid.a*.05, .7)).a*.4;
      vec3 rockC = mix(vec3(.13,.085,.062), vec3(.34,.215,.14), smoothstep(.3,.72,strata))*(.35 + 1.25*rk.a*(.45+rk2.a));
      vec3 land = mix(sand, rockC, rockAmt);
      // a little green and dark, damp soil round the water
      float shore = (1.-smoothstep(1.1, 3., wp.y + (mid.a-.5)*3.2))*smoothstep(.35,.8,wp.y)*smoothstep(.45,.6,texture2D(rockTex,p*.045).a);
      land = mix(land, vec3(.15,.165,.06)*(.7+.7*g2.a), shore*.72);
      land *= mix(1., .42, wet); land = mix(land, vec3(.06,.075,.055), smoothstep(-.3,-3.5,wp.y)*.8);
      diffuseColor.rgb = land;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.96, .95, rockAmt), .52, wet*smoothstep(-.4,.25,wp.y+.3));')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= mix(.55, 1.15, rockAmt); reflectedLight.indirectSpecular *= .5;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix*vec4(landNormal,0.)).xyz);');
  };
  return mat;
}

// ---------- terrain mesh: square chunks at four levels of detail ----------
const CHUNK = 128, SPAN = CHUNK / CELL;
function chunkGeometry(ci, cj, step) {
  const n = SPAN / step, side = n + 3, pos = new Float32Array(side * side * 3), nor = new Float32Array(side * side * 3), idx = [];
  const v = tmpN;
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const gi = clamp(i - 1, 0, n) * step + ci * SPAN, gj = clamp(j - 1, 0, n) * step + cj * SPAN, skirt = i === 0 || j === 0 || i === side - 1 || j === side - 1;
    const o = (j * side + i) * 3; pos[o] = gi * CELL - HALF; pos[o + 1] = cell(gi, gj) - (skirt ? step * 3 : 0); pos[o + 2] = gj * CELL - HALF;
    v.set(cell(gi - 1, gj) - cell(gi + 1, gj), 2 * CELL, cell(gi, gj - 1) - cell(gi, gj + 1)).normalize();
    nor[o] = v.x; nor[o + 1] = v.y; nor[o + 2] = v.z;
    if (i < side - 1 && j < side - 1) { const a = j * side + i, b = a + side; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx);
  g.computeBoundingSphere(); return g;
}
export function buildTerrain(scene) {
  const mat = terrainMaterial(), chunks = [], per = SIZE / CHUNK;
  for (let cj = 0; cj < per; cj++) for (let ci = 0; ci < per; ci++) {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; scene.add(mesh);
    chunks.push({ ci, cj, mesh, lods: [], lod: -1, x: (ci + .5) * CHUNK - HALF, z: (cj + .5) * CHUNK - HALF });
  }
  const update = (x, z, all) => {
    let budget = all ? 1e9 : 1; // at most one new chunk a frame, so driving never stutters
    for (const c of chunks) {
      const d = Math.max(Math.abs(c.x - x), Math.abs(c.z - z)) - CHUNK / 2, want = d < 110 ? 0 : d < 300 ? 1 : d < 700 ? 2 : 3;
      if (want === c.lod) continue;
      if (!c.lods[want]) { if (budget-- <= 0) continue; c.lods[want] = chunkGeometry(c.ci, c.cj, 1 << want); }
      c.lod = want; c.mesh.geometry = c.lods[want];
    }
  };
  return { update, material: mat };
}

// ---------- water ----------
export function buildWater(scene) {
  const step = 8, n = SIZE / step, pos = [], depth = [], idx = [], ids = new Map();
  const vert = (i, j) => {
    const key = j * (n + 1) + i; if (ids.has(key)) return ids.get(key);
    const x = i * step - HALF, z = j * step - HALF; pos.push(x, -z, 0); depth.push(-height(x, z)); ids.set(key, depth.length - 1); return depth.length - 1;
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let low = 1e9; for (let b = 0; b <= 4; b++) for (let a = 0; a <= 4; a++) low = Math.min(low, cell((i * step) / CELL + a, (j * step) / CELL + b));
    if (low < .25) { const a = vert(i, j), b = vert(i, j + 1), c = vert(i + 1, j), d = vert(i + 1, j + 1); idx.push(a, b, c, c, b, d); }
  }
  // depth from the height map itself, so that the shoreline is smooth
  const field = new Float32Array(GRID * GRID); for (let i = 0; i < field.length; i++) field[i] = heights[i];
  const half = new Uint16Array(field.length); for (let i = 0; i < field.length; i++) half[i] = THREE.DataUtils.toHalfFloat(clamp(field[i], -8, 8));
  const land = new THREE.DataTexture(half, GRID, GRID, THREE.RedFormat, THREE.HalfFloatType);
  land.magFilter = land.minFilter = THREE.LinearFilter; land.unpackAlignment = 2; land.needsUpdate = true;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(depth.flatMap(() => [0, 0, 1]), 3)); g.setIndex(idx);
  const water = new Water(g, { textureWidth: 768, textureHeight: 768, waterNormals: makeWaves(), waterColor: 0x0b3a3c, sunColor: 0xffffff, distortionScale: 1.5, fog: true, alpha: .99 });
  const m = water.material;
  m.uniforms.land = { value: land }; m.uniforms.size.value = 14;
  m.fragmentShader = m.fragmentShader.replace('uniform vec3 waterColor;', 'uniform vec3 waterColor; uniform sampler2D land;')
    .replace('noise.xzy * vec3( 1.5, 1.0, 1.5 )', 'vec3(noise.x*.3, 1., noise.y*.3)')
    .replace('gl_FragColor = vec4( outgoingLight, alpha );', `
      float deep = -texture2D(land, (worldPosition.xz + ${HALF.toFixed(1)})/${(GRID * CELL).toFixed(1)} + ${(.5 / GRID).toFixed(7)}).r;
      if (deep < -.02) discard;
      float lap = deep - .05 - .045*sin(time*22. + worldPosition.x*.35 + worldPosition.z*.27) - noise.x*.05;
      outgoingLight += waterColor*.55*max(sunDirection.y, 0.)*(1.-reflectance)*sunColor;
      float foam = (1. - smoothstep(0., .13, abs(lap)))*.4*smoothstep(-.02,.05,deep);
      outgoingLight = mix(outgoingLight, sunColor*.55, foam);
      float see = 1. - exp(-max(deep, 0.)*1.15);
      gl_FragColor = vec4( outgoingLight, clamp(max(see, reflectance*1.1) + foam, 0., 1.)*smoothstep(-.02, .06, deep) );`);
  m.transparent = true;
  const mirror = water.onBeforeRender; let turn = 0; // far from the water, refresh the reflection every third frame
  water.onBeforeRender = (r, s, cam) => { if (turn++ % 3 && height(cam.position.x, cam.position.z) > 5) return; mirror(r, s, cam); };
  water.rotation.x = -Math.PI / 2; water.frustumCulled = true; scene.add(water);
  return water;
}

// ---------- plants and rocks ----------
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const leafMaterial = map => { // leaves are thin: light both faces alike instead of blacking out the far one
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: .35, side: THREE.DoubleSide, roughness: .8 });
  m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb*.32*directLight.color;'); };
  return m;
};
function frond() { // one palm leaf: a bent strip with the leaflets painted on
  const g = new THREE.PlaneGeometry(1.35, 4.2, 2, 8), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) + 2.1) / 4.2, side = p.getX(i);
    p.setXYZ(i, side, t * 1.5 - t * t * 3.4 - Math.abs(side) * .5, t * 3.6);
  }
  g.computeVertexNormals(); return g;
}
function scatter(count, tries, test, place) {
  const list = [];
  for (let i = 0; i < tries && list.length < count; i++) { const s = place(); if (test(s.x, s.z)) list.push(s); }
  return list;
}
const groves = []; // plants and rocks in 256 m squares, so that whatever is out of sight costs nothing
function instance(scene, geo, mat, list, matrix, shadows = true, far = 900) {
  const squares = new Map(), m = new THREE.Object3D();
  for (const s of list) { const k = Math.floor(s.x / 256) + ':' + Math.floor(s.z / 256); (squares.get(k) || squares.set(k, []).get(k)).push(s); }
  for (const part of squares.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, part.length); part.forEach((s, i) => { matrix(m, s); m.updateMatrix(); mesh.setMatrixAt(i, m.matrix); });
    mesh.castShadow = shadows; mesh.receiveShadow = true; mesh.computeBoundingSphere(); scene.add(mesh); groves.push({ mesh, far, c: mesh.boundingSphere });
  }
}
export function cullNature(p) { for (const g of groves) { const d = g.c.center.distanceTo(p) - g.c.radius; g.mesh.visible = d < g.far; } }
export function buildNature(scene, material) {
  const solids = []; // things the car can hit: { x, z, r }
  const around = r => () => { const a = rand() * TAU, d = Math.sqrt(rand()) * r; return { x: LAKE.x + Math.cos(a) * d, z: LAKE.z + Math.sin(a) * d }; };
  const anywhere = () => ({ x: (rand() - .5) * SIZE * .8, z: (rand() - .5) * SIZE * .8 });

  // date palms round the lake
  const palms = scatter(130, 20000, (x, z) => { const h = height(x, z); return h > .7 && h < 3.6 && slope(x, z) < .05 && noise(x * .02, z * .02) > -.05; }, around(330));
  palms.forEach(s => { s.y = height(s.x, s.z); s.h = 5.5 + rand() * 5; s.a = rand() * TAU; s.lean = rand() * .7; solids.push({ x: s.x, z: s.z, r: .3 }); });
  const trunk = new THREE.CylinderGeometry(.15, .26, 1, 9, 10), tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) { const t = tp.getY(i) + .5, k = 1 + (Math.round(t * 10) % 2 ? .1 : 0); tp.setXYZ(i, tp.getX(i) * k + t * t * .9, t, tp.getZ(i) * k); }
  trunk.computeVertexNormals();
  const bark = new THREE.MeshStandardMaterial({ color: 0x6b5238, roughness: 1, normalMap: material.rockNormal || null });
  instance(scene, trunk, bark, palms, (m, s) => { m.position.set(s.x, s.y - .15, s.z); m.rotation.set(0, s.a, 0); m.scale.set(1 + s.lean, s.h, 1); });
  const leafTex = canvasTexture(128, 512, (c, w, h) => {
    c.strokeStyle = '#8a8147'; c.lineWidth = 5; c.beginPath(); c.moveTo(w / 2, h); c.lineTo(w / 2, 0); c.stroke();
    for (let y = 6; y < h - 30; y += 7) for (const d of [-1, 1]) {
      const len = w * .5 * Math.sin(Math.PI * clamp((y + 25) / h, .04, .97)) ** .55;
      c.strokeStyle = `hsl(${68 + rand() * 24} ${34 + rand() * 18}% ${30 + rand() * 18}%)`; c.lineWidth = 4.4; c.beginPath(); c.moveTo(w / 2, y + 16); c.lineTo(w / 2 + d * len, y - 14 + rand() * 6); c.stroke();
    }
  });
  const crown = mergeGeometries([...Array(17).keys()].map(i => frond().rotateX(-(i % 3) * .34 + .22).rotateY(i * 2.399)));
  instance(scene, crown, leafMaterial(leafTex), palms, (m, s) => { m.position.set(s.x + Math.cos(s.a) * .9 * (1 + s.lean), s.y + s.h - .2, s.z - Math.sin(s.a) * .9 * (1 + s.lean)); m.rotation.set(0, s.a * 3, 0); m.scale.setScalar(.8 + (s.h - 5) * .06); });

  // reeds and grass on the shore, dry shrubs out in the sand
  const tuft = colours => canvasTexture(256, 256, (c, w, h) => {
    for (let i = 0; i < 95; i++) {
      const x = w * (.3 + rand() * .4), lean = (rand() - .5) * w * .8, top = h * (.05 + rand() * .55);
      c.strokeStyle = colours(); c.lineWidth = 1.6 + rand() * 2.4; c.beginPath(); c.moveTo(x, h); c.quadraticCurveTo(x + lean * .2, h * .6, clamp(x + lean, 6, w - 6), top); c.stroke();
    }
  });
  const cross = mergeGeometries([0, 1, 2].map(i => new THREE.PlaneGeometry(1.5, 1).translate(0, .46, 0).rotateY(i * Math.PI / 3)));
  { const n = cross.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * .3, .95, n.getZ(i) * .3); }
  const place = (m, s) => { m.position.set(s.x, height(s.x, s.z) - .04, s.z); m.rotation.set(0, s.a, 0); m.scale.set(s.s, s.s * s.t, s.s); };
  const dress = (l, a, b, t = 1) => l.forEach(s => { s.a = rand() * TAU; s.s = a + rand() * (b - a); s.t = t * (.8 + rand() * .5); });
  const nearRiver = () => { const i = Math.floor(rand() * (RIVER.length - 2)), t = rand(), [a, b] = [RIVER[i], RIVER[i + 1]]; return { x: lerp(a[0], b[0], t) + (rand() - .5) * 90, z: lerp(a[1], b[1], t) + (rand() - .5) * 60 }; };
  const wetland = (x, z) => { const h = height(x, z); return h > .12 && h < 1.7 && noise(x * .06, z * .06) > -.1; };
  const grass = [...scatter(2600, 40000, wetland, around(330)), ...scatter(1100, 20000, wetland, nearRiver)]; dress(grass, .6, 1.5);
  instance(scene, cross, leafMaterial(tuft(() => `hsl(${62 + rand() * 30} ${28 + rand() * 25}% ${32 + rand() * 22}%)`)), grass, place, false, 260);
  const shrubs = scatter(1500, 20000, (x, z) => height(x, z) > 3 && slope(x, z) < .06 && noise(x * .012 + 4, z * .012) > .06, anywhere); dress(shrubs, .7, 1.7, .75);
  instance(scene, cross, leafMaterial(tuft(() => `hsl(${36 + rand() * 18} ${22 + rand() * 16}% ${38 + rand() * 24}%)`)), shrubs, place, true, 420);

  // boulders, thickest at the foot of the mountains
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d5f47, roughness: .95 });
  for (let kind = 0; kind < 3; kind++) {
    const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, v = new THREE.Vector3(), col = [];
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const o = kind * 11;
      const n = noise(v.x * 1.1 + o, v.y * 1.1 + v.z * 1.7) * .75 + noise(v.x * 2.7 + v.y * 2 + o, v.z * 2.7) * .3 + noise(v.x * 7 + v.z * 5, v.y * 7 + o) * .09;
      const facet = 1 + n; v.multiplyScalar(facet); v.y = Math.max(-.5, v.y * .72); p.setXYZ(i, v.x, v.y, v.z); const c = .78 + n * .6; col.push(c, c, c);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
    const list = scatter(170, 60000, (x, z) => { const h = height(x, z), s = slope(x, z); return h > 1.5 && s > .02 && s < .3 && (h > 26 || noise(x * .006 + kind * 3, z * .006) > .33); }, anywhere);
    list.forEach(s => { s.s = .35 + rand() ** 3 * 2.8; s.a = rand() * TAU; s.b = rand() * .5; if (s.s > .5) solids.push({ x: s.x, z: s.z, r: s.s * .85 }); });
    const mat = rockMat.clone(); mat.vertexColors = true;
    instance(scene, g, mat, list, (m, s) => { m.position.set(s.x, height(s.x, s.z) + s.s * .12, s.z); m.rotation.set(s.b, s.a, s.b * .6); m.scale.set(s.s, s.s * (.8 + s.b), s.s * 1.15); });
  }
  // look-up by 32 m squares
  const bins = new Map(), key = (x, z) => Math.floor(x / 32) + ':' + Math.floor(z / 32);
  for (const s of solids) { const k = key(s.x, s.z); (bins.get(k) || bins.set(k, []).get(k)).push(s); }
  return { near(x, z) { const out = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = bins.get(key(x + a * 32, z + b * 32)); if (l) out.push(...l); } return out; }, palms };
}
