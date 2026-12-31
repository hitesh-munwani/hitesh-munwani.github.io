// A double-cab pickup at real size (metres). +z is forward, y = 0 is the ground when parked.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const AXLE_F = 1.62, AXLE_R = -1.465;
const curve = (pts, z) => { // smooth interpolation through [z, value] pairs
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (z <= pts[i][0]) { const t = (z - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]); return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t; }
  return pts[pts.length - 1][1];
};
const chaikin = (pts, n) => {
  for (let k = 0; k < n; k++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]]; out.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]); }
    out.push(pts[pts.length - 1]); pts = out;
  }
  return pts;
};

// ---------- the painted skin: one 2048 sheet with side, top, front and rear views ----------
const SHEET = 2048, PX = SHEET / 5.5, ZMIN = -2.75, YTOP = 1.95;
const TOP_Y = 651, END_Y = 1396;
const VIEW = { // metres to sheet pixels
  side: [PX, 0, 0, -PX, -ZMIN * PX, YTOP * PX],
  top: [PX, 0, 0, PX, -ZMIN * PX, TOP_Y + PX],
  front: [PX, 0, 0, -PX, PX, END_Y + YTOP * PX],
  rear: [PX, 0, 0, -PX, 1024 + PX, END_Y + YTOP * PX],
};
const uvOf = { side: (x, y, z) => [z, y], top: (x, y, z) => [z, x], front: (x, y) => [x, y], rear: (x, y) => [x, y] };

function paintSheet(look) {
  const make = fill => { const c = document.createElement('canvas'); c.width = c.height = SHEET; const g = c.getContext('2d'); g.fillStyle = fill; g.fillRect(0, 0, SHEET, SHEET); return g; };
  const black = look.black;
  // orm: red = clear coat, green = roughness, blue = metalness
  const orm = (coat, rough, metal) => `rgb(${coat * 255 | 0},${rough * 255 | 0},${metal * 255 | 0})`;
  const col = make(look.paint), mat = make(orm(1, black ? .46 : .34, black ? .35 : .05)), glow = make('#000'), bump = make('#808080');
  const all = [col, mat, glow, bump];
  const on = (view, fn) => { for (const g of all) { g.save(); g.setTransform(...VIEW[view]); } fn(); for (const g of all) g.restore(); };
  const path = (g, pts, round = 0) => {
    g.beginPath();
    if (!round) { pts.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.closePath(); return; }
    const n = pts.length, mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], s = mid(pts[n - 1], pts[0]); g.moveTo(...s);
    for (let i = 0; i < n; i++) g.arcTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n]), round);
    g.closePath();
  };
  const area = (pts, { color, surface, light, height, round = .02 }) => {
    if (color) { path(col, pts, round); col.fillStyle = color; col.fill(); }
    if (surface) { path(mat, pts, round); mat.fillStyle = orm(...surface); mat.fill(); }
    if (light) { path(glow, pts, round); glow.fillStyle = light; glow.fill(); }
    if (height) { path(bump, pts, round); bump.fillStyle = height; bump.fill(); }
  };
  const gap = (pts, w = .007) => { // a panel gap
    for (const [g, style, k] of [[col, 'rgba(0,0,0,.82)', 1], [mat, orm(0, .9, 0), 1], [bump, '#000', 1.9]]) {
      g.strokeStyle = style; g.lineWidth = w * k; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([a, b], i) => i ? g.lineTo(a, b) : g.moveTo(a, b)); g.stroke();
    }
  };
  const glass = { color: '#11161a', surface: [1, .06, .0], height: '#707070' }, seal = { color: '#0b0b0c', surface: [0, .75, 0], height: '#757575' };
  const plastic = { color: '#141516', surface: [0, .78, 0], height: '#858585' }, chrome = { color: '#c9ccd0', surface: [1, .12, 1], height: '#a0a0a0' };
  const box = (a, b, w, h) => [[a - w / 2, b - h / 2], [a + w / 2, b - h / 2], [a + w / 2, b + h / 2], [a - w / 2, b + h / 2]];
  const grow = (pts, k) => { const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length; return pts.map(([a, b]) => { const l = Math.hypot(a - cx, b - cy); return [cx + (a - cx) * (1 + k / l), cy + (b - cy) * (1 + k / l)]; }); };

  on('side', () => {
    const front = [[.03, 1.165], [.86, 1.165], [.24, 1.675], [.03, 1.70]], rear = [[-.07, 1.165], [-.07, 1.70], [-.6, 1.685], [-.76, 1.52], [-.72, 1.165]];
    area([[-.83, 1.135], [.95, 1.135], [.26, 1.705], [.0, 1.735], [-.62, 1.72], [-.83, 1.53]], { ...seal, round: .03 });
    area(front, glass); area(rear, glass);
    area([[-.84, 1.118], [.97, 1.118], [.97, 1.136], [-.84, 1.136]], { ...(black ? seal : chrome), round: .004 });
    // doors, fuel flap, bonnet and tailgate shut lines
    gap([[.985, 1.10], [.97, .98], [.93, .55], [-.03, .55], [-.035, 1.13], [-.02, 1.72]]);
    gap([[-.03, .55], [-.74, .55], [-.85, .76], [-.87, 1.13], [-.86, 1.5]]);
    gap([[-.985, .5], [-.985, 1.13]]);
    gap([[-1.99, .92], [-1.99, 1.05], [-1.86, 1.05], [-1.86, .92], [-1.99, .92]], .005);
    gap([[1.0, 1.085], [1.8, 1.07], [2.32, 1.015]], .008);
    gap([[2.18, .93], [2.2, .55]], .006); gap([[-2.44, .5], [-2.44, .72], [-2.7, .72]], .006);
    // pressed line along the flank
    for (const [y, shade] of [[.83, '#a8a8a8'], [.80, '#5c5c5c']]) { bump.strokeStyle = shade; bump.lineWidth = .026; bump.beginPath(); bump.moveTo(-2.4, y + .035); bump.quadraticCurveTo(-.4, y, 1.1, y + .03); bump.stroke(); }
    area([[-2.75, .2], [2.75, .2], [2.75, .485], [-2.75, .485]], { ...plastic, round: 0 });
    // lamps wrapping round the corners
    area([[2.17, .985], [2.75, .86], [2.75, 1.0], [2.3, 1.035]], { color: '#1b2026', surface: [1, .08, .4] });
    area([[2.26, .985], [2.75, .925], [2.75, .945], [2.28, 1.003]], { color: '#dfe8f2', light: '#dfeaff', round: .004 });
    area([[-2.75, .74], [-2.47, .76], [-2.43, 1.05], [-2.75, 1.07]], { color: '#5e0b0b', surface: [1, .1, .1] });
    area([[-2.75, .90], [-2.5, .9], [-2.485, 1.0], [-2.75, 1.01]], { color: '#8c1010', light: '#7a0000' });
    if (black) area([[.2, .62], [1.0, .66], [.92, .70], [-.7, .66]], { color: '#08090a', surface: [0, .7, 0], round: .004 });
  });
  on('top', () => { // first axis runs along the car, second across it
    const w = .735;
    area([[1.02, -w - .03], [1.02, w + .03], [.17, .63], [.17, -.63]], { ...seal, round: .05 });
    area([[.985, -w], [.985, w], [.205, .595], [.205, -.595]], { ...glass, round: .07 });
    for (const s of [-1, 1]) { // wipers, roof channels, bonnet edges and creases
      for (const g of [col]) { g.strokeStyle = '#000'; g.lineWidth = .014; g.beginPath(); g.moveTo(1.0, s * .1 + .2); g.lineTo(.9, s * .3 + .02 - .3); g.stroke(); }
      gap([[.15, s * .6], [-.8, s * .6]], .012);
      gap([[1.06, s * .76], [1.8, s * .765], [2.4, s * .70]], .008);
      bump.strokeStyle = '#b4b4b4'; bump.lineWidth = .05; bump.beginPath(); bump.moveTo(1.1, s * .5); bump.quadraticCurveTo(1.8, s * .5, 2.42, s * .33); bump.stroke();
    }
    gap([[1.05, -.76], [1.05, .76]], .012);
    // hood scoop
    area([[1.45, -.27], [1.45, .27], [1.86, .22], [1.86, -.22]], { ...(black ? plastic : {}), height: '#d0d0d0', round: .05 });
    area([[1.82, -.21], [1.82, .21], [1.875, .2], [1.875, -.2]], { color: '#050505', surface: [0, .9, 0], round: .01 });
    // load bed: ribbed liner
    area([[-2.55, -.74], [-2.55, .74], [-1.0, .74], [-1.0, -.74]], { ...plastic, round: .02 });
    for (let i = 0; i < 9; i++) area(box(-1.78, -.6 + i * .15, 1.4, .06), { height: '#d8d8d8', color: '#1a1b1d', round: .01 });
  });
  on('front', () => {
    const hex = [[-.60, .985], [.60, .985], [.68, .86], [.54, .62], [-.54, .62], [-.68, .86]];
    area(grow(hex, .035), { ...(black ? plastic : chrome), round: .05 }); area(hex, { color: '#060606', surface: [0, .85, 0], height: '#303030', round: .04 });
    for (const s of [-1, 1]) {
      area([[s * .64, .955], [s * .95, 1.025], [s * .95, .87], [s * .70, .845]], { color: '#1b2026', surface: [1, .08, .4], round: .012 });
      area([[s * .66, .945], [s * .95, .985], [s * .95, .965], [s * .67, .925]], { color: '#e8eef6', light: '#dfeaff', round: .004 });
      for (const x of [.735, .81]) area(box(s * x, .895, .05, .045), { color: '#fff', light: '#fff4dc', round: .02 });
      area(box(s * .75, .61, .2, .14), { ...plastic, round: .03 }); area(box(s * .75, .61, .085, .06), { color: '#fff', light: '#c9b58a', surface: [1, .1, .3], round: .028 });
    }
    area([[-1, .2], [1, .2], [1, .5], [-1, .5]], { ...plastic, round: 0 });
    area([[-.42, .5], [.42, .5], [.36, .57], [-.36, .57]], { ...plastic, color: '#8b8d90', surface: [0, .45, .6], round: .01 });
  });
  on('rear', () => {
    area([[-.6, 1.24], [.6, 1.24], [.56, 1.67], [-.56, 1.67]], { ...seal, round: .05 }); area([[-.57, 1.265], [.57, 1.265], [.535, 1.645], [-.535, 1.645]], { ...glass, round: .05 });
    gap([[-.7, .74], [-.7, 1.11]]); gap([[.7, .74], [.7, 1.11]]); gap([[-.7, .74], [.7, .74]]);
    for (const s of [-1, 1]) {
      area([[s * .73, .74], [s * .95, .75], [s * .95, 1.08], [s * .73, 1.08]], { color: '#5e0b0b', surface: [1, .1, .1], round: .015 });
      area(box(s * .83, .955, .16, .09), { color: '#9c1212', light: '#7a0000', round: .01 });
      area(box(s * .83, .84, .14, .055), { color: '#cfcac0', surface: [1, .1, .1], round: .01 }); area(box(s * .83, .785, .14, .035), { color: '#b3641a', surface: [1, .1, .1], round: .01 });
    }
    bump.strokeStyle = '#b0b0b0'; bump.lineWidth = .03; bump.strokeRect(-.56, .8, 1.12, .2);
    area([[-1, .2], [1, .2], [1, .5], [-1, .5]], { ...plastic, round: 0 });
  });
  // desert dust: heavy along the sills, thin higher up
  for (let i = 0; i < 5200; i++) {
    const sideView = Math.random() < .7, y = Math.random() ** 2.1 * .62, a = Math.random();
    const px = sideView ? a * SHEET : a * 1490, py = sideView ? (YTOP - .3 - y) * PX : END_Y + (YTOP - .3 - y) * PX, r = 5 + Math.random() * 26, o = (black ? .034 : .03) * (1 - y / .66);
    if (o <= 0) continue;
    for (const [g, c] of [[col, `rgba(168,128,84,${o})`], [mat, `rgba(0,225,0,${o * 1.2})`]]) { const s = g.createRadialGradient(px, py, 0, px, py, r); s.addColorStop(0, c); s.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = s; g.fillRect(px - r, py - r, r * 2, r * 2); }
  }
  const tex = (g, srgb) => { const t = new THREE.CanvasTexture(g.canvas); t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: tex(col, true), orm: tex(mat), glow: tex(glow, true), bump: tex(bump) };
}

// ---------- body panels: cross-sections lofted from tail to nose ----------
function loft(sections, caps) { // each section is a half outline [x, y] at z, from the bottom centre round to the top centre
  const pos = [], uv = [], push = (a, b, c) => {
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3().subVectors(b, a), new THREE.Vector3().subVectors(c, a)); if (n.lengthSq() < 1e-12) return; n.normalize();
    const view = Math.abs(n.z) > .74 ? (n.z > 0 ? 'front' : 'rear') : n.y > .6 ? 'top' : 'side', m = VIEW[view];
    for (const p of [a, b, c]) {
      pos.push(p.x, p.y, p.z); const hidden = n.y < -.6 || (Math.abs(n.z) > .74 && p.y < 1.14 && Math.abs(p.z) < 2.3) || (n.z > .74 && p.z < 0 && p.y < 1.14), [s, t] = hidden ? (view === 'side' ? [0, .3] : view === 'top' ? [-1.5, 0] : [0, .3]) : uvOf[view](p.x, p.y, p.z);
      uv.push((m[0] * s + m[4]) / SHEET, (m[3] * t + m[5]) / SHEET);
    }
  };
  const ring = ({ z, pts }) => pts.map(([x, y]) => new THREE.Vector3(x, y, z));
  const flip = v => new THREE.Vector3(-v.x, v.y, v.z);
  const R = sections.map(ring);
  for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < R[0].length - 1; j++) {
    const a = R[i][j], b = R[i][j + 1], c = R[i + 1][j + 1], d = R[i + 1][j];
    push(a, b, c); push(a, c, d); push(flip(a), flip(c), flip(b)); push(flip(a), flip(d), flip(c));
  }
  if (caps) for (const [r, front] of [[R[0], false], [R[R.length - 1], true]]) for (let j = 0; j < r.length - 1; j++) {
    const a = r[j], b = r[j + 1], a2 = flip(a), b2 = flip(b);
    if (front) { push(a, b, b2); push(a, b2, a2); } else { push(a, b2, b); push(a, a2, b2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return toCreasedNormals(g, .62);
}
const range = (a, b, n) => [...Array(n).keys()].map(i => a + (b - a) * i / (n - 1));
function lowerBody() {
  const zs = [...new Set([...range(-2.68, -2.5, 8), ...range(-2.5, -.99, 24), -.975, ...range(-.96, 1.0, 26), ...range(1.03, 2.3, 26), ...range(2.32, 2.67, 14)])].sort((a, b) => a - b);
  return loft(zs.map(z => {
    const w = curve([[-2.68, .82], [-2.63, .885], [-2.52, .915], [-1.6, .925], [1.7, .925], [2.15, .92], [2.35, .895], [2.48, .85], [2.58, .775], [2.64, .69], [2.67, .60]], z);
    const sill = curve([[-2.68, .5], [-2.5, .47], [-1, .45], [1.0, .45], [2.3, .44], [2.6, .46], [2.67, .52]], z);
    const bed = z < -.97, tail = z < -2.6;
    const rail = curve([[-2.68, 1.10], [-2.62, 1.125], [-1, 1.13], [1, 1.10], [1.8, 1.075], [2.3, 1.03], [2.5, 1.0], [2.6, .97], [2.64, .945], [2.67, .90]], z);
    const inner = bed && !tail ? [[w - .145, rail], [w - .15, .70], [w * .4, .69], [0, .69]] : [[w - .16, rail + (bed ? 0 : .012)], [w - .32, rail + (bed ? 0 : .035)], [w * .35, rail + (bed ? 0 : .045)], [0, rail + (bed ? 0 : .048)]];
    return { z, pts: chaikin([[0, sill], [w * .72, sill], [w - .04, sill + .04], [w - .004, .66], [w, .80], [w - .012, .92], [w - .03, rail - .07], [w - .055, rail - .006], ...inner], 2) };
  }), true);
}
function cabin() {
  const zs = [...new Set([...range(-.93, -.74, 9), ...range(-.72, .18, 16), ...range(.2, 1.03, 22)])].sort((a, b) => a - b);
  return loft(zs.map(z => {
    const top = curve([[-.93, 1.12], [-.905, 1.4], [-.875, 1.66], [-.84, 1.735], [-.76, 1.775], [-.45, 1.80], [-.1, 1.80], [.08, 1.785], [.17, 1.755], [.3, 1.665], [1.03, 1.10]], z), base = 1.06;
    const w = y => .85 - .215 * Math.max(0, (y - 1.1) / .7) ** 1.15, r = Math.min(.085, (top - base) * .5), k = (top - base) / .74;
    return { z, pts: chaikin([[0, base], [w(base), base], [w(base + (top - base) * .35), base + (top - base) * .35], [w(top - r), top - r], [w(top) - r * .45, top - r * .12], [w(top) * .6, top + .018 * k], [0, top + .026 * k]], 2) };
  }), true);
}

// ---------- parts ----------
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const block = (x, y, z, w, h, d, r = .012) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
const pipe = (pts, r, closed = false, tension = .25) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => V(...p)), closed, 'catmullrom', tension), Math.max(2, pts.length * 6), r, 8, closed);
const both = fn => [-1, 1].flatMap(fn);
const clean = g => { const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k); return n; };

function wheel(look, mats) {
  const r = look.wheel, w = look.tyre, rim = look.rim, group = new THREE.Group(), turn = g => g.rotateZ(-Math.PI / 2);
  const h = w / 2, prof = [[-h * .72, rim - .004], [-h * .9, rim + .012], [-h, rim + (r - rim) * .42], [-h * .99, rim + (r - rim) * .62], [-h * .93, r - .03], [-h * .82, r - .011], [-h * .4, r - .006], [0, r - .005]];
  const pts = [...prof, ...prof.slice(0, -1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => new THREE.Vector2(y, x));
  const tyre = [turn(new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(64), 72))];
  // tread blocks, and shoulder lugs that wrap on to the sidewall
  const lug = look.black ? .017 : .006, count = look.black ? 34 : 60;
  for (let i = 0; i < count; i++) for (const [x, bw, off, long, twist] of [[-.27, .2, 0, .62, .28], [.27, .2, .5, .62, -.28], [0, .2, .25, .7, 0], [-.72, .4, .5, .6, 0], [.72, .4, 0, .6, 0]]) {
    const a = (i + off) / count * Math.PI * 2, d = Math.PI * 2 * r / count * long, shoulder = Math.abs(x) > .5;
    const g = new THREE.BoxGeometry(bw * w, lug * 2, d); if (twist) g.rotateY(twist);
    if (shoulder) g.rotateZ(-Math.sign(x) * .2);
    tyre.push(g.translate(x * w * .98, r - lug * .3 - (shoulder ? .008 : 0), 0).rotateX(a));
    if (shoulder && look.black && i % 2 === 0) tyre.push(new THREE.BoxGeometry(.014, .055, d * .8).translate(Math.sign(x) * (h * .955), r - .052, 0).rotateX(a));
  }
  const alloy = [], dark = [];
  dark.push(turn(new THREE.LatheGeometry([[rim - .02, h * .78], [rim - .032, h * .3], [rim - .04, -h * .7]].map(p => new THREE.Vector2(...p)), 48)));
  alloy.push(turn(new THREE.LatheGeometry([[rim - .038, h * .62], [rim - .03, h * .76], [rim - .008, h * .86], [rim + .006, h * .82], [rim + .004, h * .7]].map(p => new THREE.Vector2(...p)), 60)));
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    const shape = new THREE.Shape([[.03, s * .003], [rim - .014, s * .02], [rim - .014, s * .07], [.055, s * .052]].map(p => new THREE.Vector2(...p)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: .026, bevelEnabled: true, bevelSize: .005, bevelThickness: .006, bevelSegments: 2, steps: 1 });
    const p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setZ(k, p.getZ(k) + h * .42 + Math.hypot(p.getX(k), p.getY(k)) * .07);
    g.computeVertexNormals(); alloy.push(g.rotateY(Math.PI / 2).rotateX(i * Math.PI / 3));
  }
  alloy.push(turn(new THREE.CylinderGeometry(.05, .058, .05, 28)).translate(h * .42 + .02, 0, 0));
  for (let i = 0; i < 6; i++) dark.push(turn(new THREE.CylinderGeometry(.009, .009, .02, 6)).translate(h * .42 + .034, Math.cos(i * 1.047 + .5) * .068, Math.sin(i * 1.047 + .5) * .068));
  const disc = [turn(new THREE.CylinderGeometry(rim * .74, rim * .74, .024, 40)).translate(h * .05, 0, 0)];
  dark.push(turn(new THREE.CylinderGeometry(rim - .03, rim - .03, .01, 32)).translate(-h * .5, 0, 0));
  for (const [list, m] of [[tyre, mats.rubber], [alloy, mats.rim], [dark, mats.trim], [disc, mats.steel]]) { const mesh = new THREE.Mesh(mergeGeometries(list.map(clean)), m); mesh.castShadow = m === mats.rubber || m === mats.rim; mesh.receiveShadow = true; group.add(mesh); }
  return group;
}

function flagTexture() { // the flag of Pakistan, to its official proportions
  const c = document.createElement('canvas'); c.width = 384; c.height = 256; const g = c.getContext('2d'), W = 384, H = 256;
  g.fillStyle = '#01411c'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff'; g.fillRect(0, 0, W / 4, H);
  const cx = W * .625, cy = H / 2, a = -.7;
  g.beginPath(); g.arc(cx, cy, H * .3, 0, 7); g.fill(); g.fillStyle = '#01411c'; g.beginPath(); g.arc(cx + Math.cos(a) * H * .085, cy + Math.sin(a) * H * .085, H * .275, 0, 7); g.fill();
  g.fillStyle = '#fff'; g.beginPath(); const sx = cx + Math.cos(a) * H * .19, sy = cy + Math.sin(a) * H * .19;
  for (let i = 0; i < 10; i++) { const r = i % 2 ? H * .04 : H * .1, t = a + Math.PI + i * Math.PI / 5; g.lineTo(sx + Math.cos(t) * r, sy + Math.sin(t) * r); } g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function plateTexture() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d');
  g.fillStyle = '#eceae2'; g.fillRect(0, 0, 512, 160); g.fillStyle = '#0b5a2c'; g.fillRect(0, 0, 64, 160); g.strokeStyle = '#111'; g.lineWidth = 8; g.strokeRect(6, 6, 500, 148);
  g.fillStyle = '#111'; g.font = 'bold 104px Arial Narrow, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DUN 2026', 286, 86, 400);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export const LOOKS = [
  { name: 'Black 4x4', black: true, paint: '#34373b', wheel: .425, tyre: .315, rim: .215, lift: .11, arch: .53 },
  { name: 'White', black: false, paint: '#e6e7e6', wheel: .385, tyre: .265, rim: .232, lift: 0, arch: .47 },
];

export function buildCar(look) {
  const sheet = paintSheet(look), std = o => new THREE.MeshStandardMaterial(o);
  const mats = {
    body: new THREE.MeshPhysicalMaterial({ map: sheet.map, roughnessMap: sheet.orm, metalnessMap: sheet.orm, clearcoatMap: sheet.orm, roughness: 1, metalness: 1, clearcoat: look.black ? .8 : 1, clearcoatRoughness: look.black ? .16 : .04, bumpMap: sheet.bump, bumpScale: 1.6, emissiveMap: sheet.glow, emissive: 0xffffff, emissiveIntensity: 1 }),
    trim: std({ color: 0x101112, roughness: .72 }), satin: std({ color: 0x17181a, roughness: .42, metalness: .5 }), rubber: std({ color: 0x15140f, roughness: .93 }),
    chrome: std({ color: 0xd2d5d8, roughness: .13, metalness: 1 }), steel: std({ color: 0x74757a, roughness: .38, metalness: 1 }),
    rim: look.black ? std({ color: 0x1c1d1f, roughness: .36, metalness: .75 }) : std({ color: 0xb9bcc0, roughness: .25, metalness: 1 }),
    paint: new THREE.MeshPhysicalMaterial({ color: look.paint, roughness: look.black ? .42 : .34, metalness: look.black ? .35 : .05, clearcoat: look.black ? .8 : 1, clearcoatRoughness: look.black ? .16 : .04 }),
    lamp: std({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 1 }), brake: std({ color: 0x7a1010, emissive: 0xff1505, emissiveIntensity: .3, roughness: .25 }), amber: std({ color: 0xd86a10, emissive: 0xff7a10, emissiveIntensity: .35, roughness: .3 }),
    plate: std({ map: plateTexture(), roughness: .5 }), red: std({ color: 0x9c1410, roughness: .45 }), dark: std({ color: 0x060606, roughness: 1, side: THREE.DoubleSide }),
  };
  // round wheel openings, cut per pixel
  const cut = `if (abs(op.x) > .3) { if (distance(op.zy, vec2(${AXLE_F.toFixed(3)}, ${look.arch > .5 ? '.40' : '.385'})) < ${look.arch.toFixed(3)} || distance(op.zy, vec2(${AXLE_R.toFixed(3)}, ${look.arch > .5 ? '.40' : '.385'})) < ${look.arch.toFixed(3)}) discard; }`;
  const carve = m => { m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 op;').replace('#include <begin_vertex>', '#include <begin_vertex>\nop = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 op;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + cut);
  }; m.customProgramCacheKey = () => 'carve' + look.arch; return m; };
  carve(mats.body);
  const axleY = look.arch > .5 ? .40 : .385;

  const parts = { trim: [], satin: [], chrome: [], steel: [], paint: [], lamp: [], brake: [], amber: [], red: [], dark: [] };
  const add = (m, ...gs) => parts[m].push(...gs.flat());
  const bright = look.black ? 'satin' : 'chrome';
  for (const z of [AXLE_F, AXLE_R]) for (const s of [-1, 1]) {
    // wheel-arch lip and the dark well behind it
    const lip = new THREE.TorusGeometry(look.arch + (look.black ? .018 : .004), look.black ? .05 : .014, 10, 44, Math.PI * 1.06); lip.rotateZ(-Math.PI * .03).rotateY(-Math.PI / 2).scale(look.black ? 1.5 : 1.1, 1, 1);
    add(look.black ? 'trim' : 'paint', lip.translate(s * (look.black ? .905 : .908), axleY, z));
    const well = new THREE.CylinderGeometry(look.arch, look.arch, .58, 30, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).translate(s * .61, axleY, z), back = new THREE.CircleGeometry(look.arch, 30, 0, Math.PI).rotateY(Math.PI / 2).translate(s * .32, axleY, z);
    add('dark', well, back);
    add('trim', block(s * .8, .37, z - look.arch - .02, .27, .22, .014, .005)); // mud flap
  }
  add('dark', block(0, .47, 0, 1.2, .16, 4.6, .03));
  add('steel', pipe([[-.8, .36, AXLE_R], [.8, .36, AXLE_R]], .045), pipe([[-.8, .36, AXLE_F], [.8, .36, AXLE_F]], .035), new THREE.SphereGeometry(.13, 18, 12).translate(.1, .36, AXLE_R), pipe([[.5, .42, -1.9], [.56, .40, -2.3], [.6, .38, -2.66]], .03));
  // mirrors, handles, door steps, aerial
  add(look.black ? 'satin' : 'paint', both(s => [block(s * 1.03, 1.235, .74, .2, .155, .1, .045)]));
  add('trim', both(s => [block(s * .915, 1.165, .75, .12, .035, .06, .01), block(s * .985, .455, .02, .17, .045, 1.72, .02), ...[-.55, .55].map(z => pipe([[s * .75, .45, z], [s * .95, .445, z]], .018))]));
  add('steel', both(s => [block(s * 1.035, 1.235, .686, .165, .12, .004, .002)]));
  add(bright, both(s => [.13, -.72].map(z => block(s * .932, 1.02, z, .028, .03, .17, .012))));
  // grille bars, badge bar, bumpers
  for (const y of [.68, .745, .81, .875, .935]) add(look.black ? 'trim' : 'satin', block(0, y, 2.672, 1.12 - Math.abs(y - .86) * 1.0, .022, .03, .008));
  add(bright, block(0, .81, 2.688, 1.16, .034, .02, .01), block(0, .81, 2.694, .17, .095, .022, .03));
  add(look.black ? 'satin' : 'chrome', block(0, .565, -2.72, 1.5, .15, .16, .04), both(s => block(s * .82, .565, -2.665, .26, .15, .2, .05)));
  add('trim', block(0, .645, -2.735, .62, .015, .13, .005), block(0, .42, -2.7, .09, .09, .16, .01));
  add(bright, block(0, 1.03, -2.688, .3, .05, .025, .012));
  add('brake', block(0, 1.775, -.80, .26, .022, .03, .006));

  if (look.black) {
    // steel bull bar with winch, poles and lamps
    add('satin', block(0, .56, 2.78, 1.72, .22, .2, .045), both(s => block(s * .88, .60, 2.62, .16, .22, .42, .05)), pipe([[-.52, .62, 2.86], [-.5, .9, 2.86], [-.42, 1.0, 2.84], [.42, 1.0, 2.84], [.5, .9, 2.86], [.52, .62, 2.86]], .03), pipe([[-.51, .8, 2.87], [.51, .8, 2.87]], .022));
    add('trim', new THREE.CylinderGeometry(.055, .055, .44, 20).rotateZ(Math.PI / 2).translate(0, .57, 2.87), block(0, .57, 2.9, .3, .07, .03, .01));
    add('steel', both(s => pipe([[s * .62, .46, 2.86], [s * .62, .49, 2.93], [s * .62, .55, 2.93], [s * .62, .58, 2.86]], .014)));
    add('satin', both(s => pipe([[s * .74, .62, 2.84], [s * .74, 1.6, 2.83], [s * .74, 2.3, 2.8]], .014)));
    add('trim', both(s => new THREE.CylinderGeometry(.085, .07, .07, 26).rotateX(Math.PI / 2).translate(s * .28, .905, 2.9))); add('lamp', both(s => new THREE.CylinderGeometry(.072, .072, .006, 26).rotateX(Math.PI / 2).translate(s * .28, .905, 2.94)));
    add('satin', pipe([[-.6, 1.1, 1.3], [-.56, 1.24, 1.42], [-.45, 1.27, 1.6], [.45, 1.27, 1.6], [.56, 1.24, 1.42], [.6, 1.1, 1.3]], .02), pipe([[-.5, 1.09, 2.05], [-.5, 1.17, 1.98], [-.5, 1.255, 1.55]], .016), pipe([[.5, 1.09, 2.05], [.5, 1.17, 1.98], [.5, 1.255, 1.55]], .016));
    // roof rack and light bar
    const rail = [[-.66, 1.93, -.85], [-.66, 1.93, .1], [-.6, 1.93, .22], [.6, 1.93, .22], [.66, 1.93, .1], [.66, 1.93, -.85], [.6, 1.93, -.95], [-.6, 1.93, -.95]];
    add('satin', pipe(rail, .017, true, .1), pipe(rail.map(([x, , z]) => [x * 1.02, 2.02, z]), .013, true, .1), range(-.82, .08, 7).map(z => block(0, 1.925, z, 1.3, .014, .045, .005)), both(s => [-.78, -.36, .06].flatMap(z => [pipe([[s * .62, 1.76, z], [s * .655, 1.93, z]], .014), pipe([[s * .66, 1.93, z], [s * .673, 2.02, z]], .009)])));
    add('trim', block(0, 1.985, .30, 1.26, .075, .07, .012), both(s => block(s * .61, 1.94, .29, .02, .12, .05, .005)));
    for (let i = 0; i < 14; i++) add('lamp', block(-.565 + i * .087, 1.985, .336, .068, .045, .006, .012));
    // snorkel up the front pillar
    add('trim', pipe([[.93, .98, 1.33], [.955, 1.12, 1.18], [.93, 1.22, 1.0], [.80, 1.62, .42], [.765, 1.83, .27]], .038), block(.765, 1.9, .27, .1, .15, .12, .03), block(.93, .97, 1.36, .05, .17, .24, .02));
    add('amber', both(s => block(s * 1.04, 1.235, .794, .15, .06, .008, .01)));
    // bed rack with spare wheel straps and jerry cans
    add('satin', both(s => [pipe([[s * .82, 1.13, -1.1], [s * .8, 1.5, -1.16], [s * .8, 1.55, -1.3], [s * .8, 1.55, -2.3], [s * .8, 1.5, -2.42], [s * .82, 1.13, -2.48]], .024)]), range(-1.3, -2.3, 4).map(z => pipe([[-.8, 1.55, z], [.8, 1.55, z]], .018)));
    add('trim', block(-.35, 1.60, -1.8, .72, .09, .9, .03));
    add('red', block(-.28, 1.79, -1.8, .19, .3, .42, .05)); add('trim', block(.28, 1.74, -1.75, .5, .2, .7, .06));
  } else {
    add('chrome', pipe([[-.83, 1.12, -1.75], [-.78, 1.42, -1.32], [-.7, 1.62, -1.12], [-.58, 1.66, -1.08], [.58, 1.66, -1.08], [.7, 1.62, -1.12], [.78, 1.42, -1.32], [.83, 1.12, -1.75]], .034), both(s => pipe([[s * .8, 1.12, -1.12], [s * .76, 1.48, -1.22]], .026)));
    add('satin', pipe([[.55, 1.79, -.7], [.55, 1.92, -.78], [.55, 2.1, -.9]], .006));
  }

  const body = new THREE.Group(), shell = new THREE.Mesh(mergeGeometries([lowerBody(), cabin()].map(clean)), mats.body);
  shell.castShadow = shell.receiveShadow = true; body.add(shell);
  for (const [m, list] of Object.entries(parts)) if (list.length) { const mesh = new THREE.Mesh(mergeGeometries(list.map(clean)), mats[m]); mesh.castShadow = m === 'trim' || m === 'satin' || (m === 'chrome' && !look.black); mesh.receiveShadow = true; body.add(mesh); }
  const plate = new THREE.PlaneGeometry(.42, .13), fp = new THREE.Mesh(plate, mats.plate), rp = new THREE.Mesh(plate, mats.plate);
  fp.position.set(0, look.black ? .57 : .555, look.black ? 2.919 : 2.679); rp.position.set(0, .86, -2.70); rp.rotation.y = Math.PI; body.add(fp, rp);
  // flag on the bed
  const pole = new THREE.Mesh(pipe([[.84, 1.1, -2.5], [.84, 2.72, -2.56]], .01), mats.chrome); pole.castShadow = true; body.add(pole);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(.66, .44, 22, 8), new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: .85, emissive: 0xffffff })); flag.castShadow = true; flag.material.emissiveMap = flag.material.map;
  flag.position.set(.84, 2.48, -2.555); body.add(flag);
  const rest = flag.geometry.attributes.position.array.slice();
  const waveFlag = (t, wind) => {
    const p = flag.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const u = rest[i * 3] + .33, amp = u * .22; p.setXYZ(i, Math.sin(u * 9 - t * (5 + wind * .7)) * amp * .55, rest[i * 3 + 1] - u * u * .5 / (1 + wind * .25) + Math.sin(u * 7 - t * 7) * amp * .1, -u); }
    p.needsUpdate = true; flag.geometry.computeVertexNormals();
  };
  waveFlag(0, 5);

  const wheels = [];
  for (const [x, z] of [[.79, AXLE_F], [-.79, AXLE_F], [.79, AXLE_R], [-.79, AXLE_R]]) {
    const hold = new THREE.Group(), side = new THREE.Group(), spin = wheel(look, mats); side.rotation.y = x > 0 ? 0 : Math.PI; side.add(spin); hold.add(side);
    wheels.push({ hold, spin, dir: Math.sign(x) });
  }
  return { look, flag, body, wheels, mats, waveFlag };
}
