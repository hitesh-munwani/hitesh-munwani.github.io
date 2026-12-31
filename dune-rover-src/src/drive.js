// Rigid-body driving: four sprung wheels, tyre grip, engine and gearbox. SI units throughout.
import * as THREE from 'three';
import { height, normalAt, slope, HALF } from './world.js';
import { AXLE_F, AXLE_R } from './car.js';

const MASS = 2100, G = 9.81, STEP = 1 / 240, SPRING = 46000, DAMP = 4300, BUMP = .15, DROOP = .16;
const INERTIA = new THREE.Vector3(4150, 4940, 1250), COM = new THREE.Vector3(0, .68, .06);
const GEARS = [3.6, 2.1, 1.42, 1.0, .74], FINAL = 3.9;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), n = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3(), at = new THREE.Vector3(), force = new THREE.Vector3(), torque = new THREE.Vector3(), up = new THREE.Vector3(), rot = new THREE.Quaternion(), inv = new THREE.Quaternion();
const HULL = [[.85, .5, 2.6], [-.85, .5, 2.6], [.85, .5, -2.65], [-.85, .5, -2.65], [.62, 1.8, .1], [-.62, 1.8, .1], [.62, 1.8, -.8], [-.62, 1.8, -.8], [.85, 1.05, 2.2], [-.85, 1.05, 2.2], [.88, 1.1, -2.5], [-.88, 1.1, -2.5], [0, .42, 0]].map(p => new THREE.Vector3(...p).sub(COM));

export class Vehicle {
  constructor(look) {
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.quat = new THREE.Quaternion(); this.spin = new THREE.Vector3(); // spin is in body axes
    this.wheels = [[.79, AXLE_F], [-.79, AXLE_F], [.79, AXLE_R], [-.79, AXLE_R]].map(([x, z]) => ({ x, z, s: 0, load: 0, contact: false, slip: 0, omega: 0, angle: 0, latSlip: 0, ground: new THREE.Vector3(), rock: 0 }));
    this.steer = 0; this.gear = 0; this.rpm = 800; this.speed = 0; this.load = 0; this.time = 0; this.hit = 0; this.thud = 0; this.wade = 0; this.shift = 0; this.flipped = 0;
    this.setLook(look);
  }
  setLook(look) { this.radius = look.wheel; this.rest = look.wheel - look.lift; this.lift = look.lift; }
  place(x, z, heading) {
    normalAt(x, z, n, 2);
    this.quat.setFromAxisAngle(v1.set(0, 1, 0), heading).premultiply(rot.setFromUnitVectors(v2.set(0, 1, 0), n));
    this.pos.set(x, height(x, z), z).addScaledVector(n, COM.y + this.lift + .06); this.vel.set(0, 0, 0); this.spin.set(0, 0, 0); this.steer = 0; this.flipped = 0;
    for (const w of this.wheels) { w.s = 0; w.omega = 0; }
  }
  get heading() { fwd.set(0, 0, 1).applyQuaternion(this.quat); return Math.atan2(fwd.x, fwd.z); }
  update(dt, input, solids) {
    this.hit = 0; this.thud = 0; this.time = Math.min(this.time + dt, .05);
    while (this.time >= STEP) { this.time -= STEP; this.step(STEP, input); }
    this.collide(solids);
    fwd.set(0, 0, 1).applyQuaternion(this.quat); this.speed = this.vel.dot(fwd);
    up.set(0, 1, 0).applyQuaternion(this.quat); this.flipped = up.y < .25 && this.vel.length() < 2 ? this.flipped + dt : 0;
    for (const w of this.wheels) w.angle = (w.angle + w.omega * dt) % (Math.PI * 2);
  }
  step(dt, input) {
    const speed = v1.set(0, 0, 1).applyQuaternion(this.quat).dot(this.vel), abs = Math.abs(speed);
    const max = .60 / (1 + abs * abs * .0085) + .035; // less lock at speed
    this.steer += clamp(input.steer * max - this.steer, -dt * 1.9, dt * 1.9);
    // gearbox
    const wheelRpm = abs / this.radius * 9.55, ratio = GEARS[this.gear] * FINAL;
    this.shift = Math.max(0, this.shift - dt);
    if (!this.shift) {
      if (wheelRpm * ratio > 3500 && this.gear < 4) { this.gear++; this.shift = .28; } else if (this.gear > 0 && wheelRpm * GEARS[this.gear - 1] * FINAL < 2500) { this.gear--; this.shift = .2; }
    }
    const reverse = input.gas < 0 && speed < 1.2, brake = (input.gas < 0 && speed >= 1.2) || (input.gas > 0 && speed < -1.2) ? 1 : 0;
    const throttle = brake ? 0 : Math.abs(input.gas);
    const slipRpm = Math.max(...this.wheels.map(w => w.slip)) * 1500;
    const target = clamp(wheelRpm * ratio + slipRpm + throttle * 260 + (abs < 4 ? throttle * 1100 : 0), 780, 4300);
    this.rpm += (target - this.rpm) * Math.min(1, dt * (this.shift ? 7 : 11)); this.load = throttle * (this.shift ? .2 : 1);
    const pull = throttle * (this.shift ? .35 : 1) * Math.min(12500, 128000 / Math.max(abs, 1)) * (reverse ? (speed > -8 ? -.62 : 0) : 1);

    force.set(0, -MASS * G, 0); torque.set(0, 0, 0); up.set(0, 1, 0).applyQuaternion(this.quat);
    const push = (fx, fy, fz, r) => { force.x += fx; force.y += fy; force.z += fz; torque.x += r.y * fz - r.z * fy; torque.y += r.z * fx - r.x * fz; torque.z += r.x * fy - r.y * fx; };
    const omega = at.copy(this.spin).applyQuaternion(this.quat).clone();
    this.wheels.forEach((w, i) => {
      const front = i < 2, hub = v1.set(w.x, this.rest, w.z).sub(COM).applyQuaternion(this.quat), hx = this.pos.x + hub.x, hz = this.pos.z + hub.z;
      normalAt(hx, hz, n, .55);
      const g = height(hx, hz), lift = (g + this.radius / Math.max(.4, n.y) - (this.pos.y + hub.y)) / Math.max(.35, up.y), before = w.s;
      w.contact = lift > -DROOP && up.y > .2; w.s = w.contact ? Math.min(lift, BUMP + .06) : Math.max(-DROOP, w.s - dt * 2.4);
      const free = pull / 4;
      if (!w.contact) { w.load = 0; w.omega += clamp(Math.sign(free) * Math.min(Math.abs(free) * .05, 70) * (throttle ? 1 : 0) - w.omega, -60 * dt, 60 * dt); w.slip *= .98; w.latSlip = 0; return; }
      const r = v2.copy(hub).addScaledVector(up, lift).addScaledVector(n, -this.radius); w.ground.set(this.pos.x + r.x, g, this.pos.z + r.z);
      const px = this.vel.x + omega.y * r.z - omega.z * r.y, py = this.vel.y + omega.z * r.x - omega.x * r.z, pz = this.vel.z + omega.x * r.y - omega.y * r.x;
      const close = -(px * n.x + py * n.y + pz * n.z);
      let N = MASS * G / 4 + SPRING * lift + DAMP * close; if (lift > BUMP) N += (lift - BUMP) * 260000;
      // anti-roll bar
      N += (lift - this.wheels[i ^ 1].s) * 9000; N = clamp(N, 0, 46000); w.load = N;
      if (before < -DROOP * .8 && close > 1.6) this.thud = Math.max(this.thud, close);
      const a = front ? this.steer : 0; fwd.set(Math.sin(a), 0, Math.cos(a)).applyQuaternion(this.quat); fwd.addScaledVector(n, -fwd.dot(n)).normalize(); side.crossVectors(n, fwd);
      const vl = px * fwd.x + py * fwd.y + pz * fwd.z, vs = px * side.x + py * side.y + pz * side.z;
      const wet = clamp((.5 - g) / .9, 0, 1); w.rock = clamp((1 - n.y - .2) / .15, 0, 1) * (g > 14 ? 1 : 0);
      const locked = input.hand && !front, mu = (locked ? .52 : .82) + w.rock * .15 - wet * .16;
      // sideways grip builds with slip angle and then lets go gently, as it does on sand
      const slipAngle = Math.atan2(Math.abs(vs), Math.abs(vl) + .6);
      let fy = -Math.sign(vs) * Math.min(mu * N * Math.sin(1.45 * Math.atan(6.2 * slipAngle)), Math.abs(vs) * MASS / 4 / dt * .35);
      const hold = Math.abs(vl) * MASS / 4 / dt * .3;
      let fx = free, stop = locked ? mu * N : brake * 4600 + (throttle ? 0 : abs < 2 ? 1100 : 260);
      stop += N * (.05 + wet * .06) + Math.abs(vl) * 6; // rolling resistance of soft sand
      fx -= Math.sign(vl) * Math.min(stop, hold);
      const total = Math.hypot(fx, fy), limit = mu * N; w.slip += ((total > limit && throttle ? clamp((total / limit - 1) * 1.2, 0, 1) : 0) - w.slip) * dt * 8;
      if (total > limit) { fx *= limit / total; fy *= limit / total; }
      w.latSlip = Math.abs(vs); w.omega = locked ? 0 : vl / this.radius + Math.sign(free) * w.slip * 16;
      push(n.x * N + fwd.x * fx + side.x * fy, n.y * N + fwd.y * fx + side.y * fy, n.z * N + fwd.z * fx + side.z * fy, r);
    });
    // bodywork touching the ground
    for (const p of HULL) {
      const r = v1.copy(p).applyQuaternion(this.quat), pen = height(this.pos.x + r.x, this.pos.z + r.z) - (this.pos.y + r.y); if (pen <= 0) continue;
      const px = this.vel.x + omega.y * r.z - omega.z * r.y, py = this.vel.y + omega.z * r.x - omega.x * r.z, pz = this.vel.z + omega.x * r.y - omega.y * r.x;
      const N = clamp(pen * 95000 - py * 5200, 0, 60000), flat = Math.hypot(px, pz) || 1; push(-px / flat * N * .4 * Math.min(1, flat), N, -pz / flat * N * .4 * Math.min(1, flat), r); this.hit = Math.max(this.hit, -py);
    }
    // air and water
    const v = this.vel.length(); force.addScaledVector(this.vel, -1.25 * v);
    this.wade = clamp(.45 + COM.y * .4 - this.pos.y + this.lift, 0, 1.6) * (height(this.pos.x, this.pos.z) < 0 ? 1 : 0);
    if (this.wade) { force.addScaledVector(this.vel, -this.wade * (420 + 330 * v)); force.y += Math.min(12500, this.wade * 9000); }
    this.vel.addScaledVector(force, dt / MASS); this.pos.addScaledVector(this.vel, dt);
    const t = torque.applyQuaternion(inv.copy(this.quat).invert()), s = this.spin, I = INERTIA;
    s.set(s.x + (t.x - (I.z - I.y) * s.y * s.z) / I.x * dt, s.y + (t.y - (I.x - I.z) * s.z * s.x) / I.y * dt, s.z + (t.z - (I.y - I.x) * s.x * s.y) / I.z * dt).multiplyScalar(1 - dt * .55);
    if (this.wheels.filter(w => w.contact).length < 2) { // in the air, ease the wheels back towards the ground
      normalAt(this.pos.x, this.pos.z, n, 3); v1.set(0, 1, 0).applyQuaternion(this.quat).cross(n).applyQuaternion(inv); s.x += v1.x * dt * 5; s.z += v1.z * dt * 5; s.multiplyScalar(1 - dt * 1.6);
    }
    const a = s.length() * dt; if (a > 1e-9) this.quat.multiply(rot.setFromAxisAngle(v1.copy(s).normalize(), a)).normalize();
    this.pos.x = clamp(this.pos.x, -HALF + 12, HALF - 12); this.pos.z = clamp(this.pos.z, -HALF + 12, HALF - 12);
  }
  collide(solids) { // rocks and palm trunks against three circles along the car
    fwd.set(0, 0, 1).applyQuaternion(this.quat);
    for (const s of solids) for (const o of [1.7, 0, -1.75]) {
      const dx = this.pos.x + fwd.x * o - s.x, dz = this.pos.z + fwd.z * o - s.z, d = Math.hypot(dx, dz) || .01, over = .96 + s.r - d; if (over <= 0) continue;
      if (this.pos.y - height(s.x, s.z) > 1.6 + s.r) continue;
      const nx = dx / d, nz = dz / d, vn = this.vel.x * nx + this.vel.z * nz; this.pos.x += nx * over; this.pos.z += nz * over;
      if (vn < 0) { this.vel.x -= nx * vn * 1.25; this.vel.z -= nz * vn * 1.25; this.spin.y += (o * (fwd.z * nx - fwd.x * nz)) * -vn * .09; this.hit = Math.max(this.hit, -vn); }
    }
  }
  pose(car) { // move the model
    car.root.position.copy(this.pos); car.root.quaternion.copy(this.quat);
    car.body.position.copy(COM).negate();
    car.wheels.forEach((w, i) => { const p = this.wheels[i]; w.hold.position.set(p.x, this.rest + p.s, p.z).sub(COM); w.hold.rotation.y = i < 2 ? this.steer : 0; w.spin.rotation.x = p.angle * w.dir; });
  }
}
export { slope };
