// All sound is generated here: a four-cylinder diesel, tyres on sand and rock, wind, water and knocks.
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export class Sound {
  constructor() {
    const ac = this.ac = new (window.AudioContext || window.webkitAudioContext)(); this.muted = false;
    this.master = ac.createGain(); this.master.gain.value = 0;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; this.master.connect(comp).connect(ac.destination);
    // engine: recordings-in-miniature at a low and a high speed, cross-faded and pitched with the revs
    this.low = this.loop(this.engine(950), 'engine'); this.high = this.loop(this.engine(2700), 'engine');
    this.pipe = this.filter('lowpass', 500, .8); this.low.gain.connect(this.pipe); this.high.gain.connect(this.pipe); this.engineOut = this.gain(.0); this.pipe.connect(this.engineOut).connect(this.master);
    this.turbo = this.osc(2400); this.turboGain = this.gain(0); this.turbo.connect(this.turboGain).connect(this.master);
    // tyres: a hum from the tread blocks, a hiss of sand, and grains hitting the arches
    const white = this.noise(2.7, () => Math.random() * 2 - 1);
    this.hum = this.loop(this.tread()); this.humTone = this.filter('lowpass', 420, .7); this.hum.gain.connect(this.humTone).connect(this.master);
    this.sand = this.loop(white); this.sandTone = this.filter('bandpass', 900, .55); this.sand.gain.connect(this.sandTone).connect(this.master);
    this.grit = this.loop(this.grains()); this.gritTone = this.filter('highpass', 700, .5); this.grit.gain.connect(this.gritTone).connect(this.master);
    this.wind = this.loop(white); this.windTone = this.filter('lowpass', 300, .6); this.wind.gain.connect(this.windTone).connect(this.master); this.wind.src.playbackRate.value = .6;
    this.water = this.loop(white); this.waterTone = this.filter('bandpass', 620, .9); this.water.gain.connect(this.waterTone).connect(this.master); this.water.src.playbackRate.value = .8;
    this.white = white;
  }
  gain(v) { const g = this.ac.createGain(); g.gain.value = v; return g; }
  filter(type, f, q) { const b = this.ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  osc(f) { const o = this.ac.createOscillator(); o.frequency.value = f; o.start(); return o; }
  loop(buffer) { const src = this.ac.createBufferSource(), gain = this.gain(0); src.buffer = buffer; src.loop = true; src.connect(gain); src.start(0, Math.random() * buffer.duration); return { src, gain }; }
  noise(seconds, fn) { const r = this.ac.sampleRate, b = this.ac.createBuffer(1, Math.floor(r * seconds), r), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = fn(i / r); return b; }
  engine(rpm) { // each firing rings the block and the exhaust; no two firings are quite the same
    const r = this.ac.sampleRate, gap = 30 / rpm, fires = Math.round(1.6 / gap / 4) * 4, len = Math.round(fires * gap * r), b = this.ac.createBuffer(1, len, r), d = b.getChannelData(0);
    const cyl = [1, .86, .95, .9];
    for (let k = 0; k < fires; k++) {
      const start = Math.round((k + (Math.random() - .5) * .03) * gap * r), a = cyl[k % 4] * (.86 + Math.random() * .28), f = .97 + Math.random() * .06;
      for (let i = 0; i < r * .11; i++) {
        const t = i / r, at = ((start + i) % len + len) % len;
        d[at] += a * (Math.sin(6.283 * 62 * f * t) * Math.exp(-t * 34) * .9 + Math.sin(6.283 * 124 * f * t + .6) * Math.exp(-t * 46) * .55 + Math.sin(6.283 * 215 * f * t) * Math.exp(-t * 70) * .3
          + Math.sin(6.283 * 540 * t) * Math.exp(-t * 170) * .16 + (Math.random() * 2 - 1) * Math.exp(-t * 330) * .3 + (Math.random() * 2 - 1) * Math.exp(-t * 28) * .05);
      }
    }
    let peak = 0; for (const v of d) peak = Math.max(peak, Math.abs(v)); for (let i = 0; i < len; i++) d[i] = Math.tanh(d[i] / peak * 2.1) * .8; return b;
  }
  tread() { // 34 lugs a turn, unevenly spaced so that it growls and does not whistle; one loop is four turns at 10 m/s
    const r = this.ac.sampleRate, len = Math.floor(r * 1.07), b = this.ac.createBuffer(1, len, r), d = b.getChannelData(0);
    for (let k = 0; k < 136; k++) {
      const start = Math.floor((k + (Math.random() - .5) * .35) / 136 * len), a = .6 + Math.random() * .5;
      for (let i = 0; i < 900; i++) { const t = i / r; d[((start + i) % len + len) % len] += a * (Math.sin(6.283 * 170 * t) * Math.exp(-t * 190) + (Math.random() * 2 - 1) * Math.exp(-t * 420) * .5); }
    }
    let peak = 0; for (const v of d) peak = Math.max(peak, Math.abs(v)); for (let i = 0; i < len; i++) d[i] /= peak; return b;
  }
  grains() {
    const r = this.ac.sampleRate, b = this.ac.createBuffer(1, r * 3, r), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i += 30 + Math.random() * 420 | 0) { const a = Math.random() ** 3, l = 20 + Math.random() * 130; for (let j = 0; j < l && i + j < d.length; j++) d[i + j] += (Math.random() * 2 - 1) * a * (1 - j / l) ** 2; }
    return b;
  }
  hit(level, freq = 90) { // suspension and body knocks
    if (this.muted || this.quiet) return; const t = this.ac.currentTime, o = this.osc(freq), g = this.gain(0), s = this.ac.createBufferSource(), sg = this.gain(0), f = this.filter('lowpass', 500, .7);
    o.frequency.setValueAtTime(freq * 1.5, t); o.frequency.exponentialRampToValueAtTime(freq * .5, t + .16); g.gain.setValueAtTime(level * .55, t); g.gain.exponentialRampToValueAtTime(.001, t + .28); o.connect(g).connect(this.master); o.stop(t + .3);
    s.buffer = this.white; s.connect(f).connect(sg).connect(this.master); sg.gain.setValueAtTime(level * .5, t); sg.gain.exponentialRampToValueAtTime(.001, t + .14); s.start(t, Math.random()); s.stop(t + .2);
  }
  chime() { if (this.muted) return; const t = this.ac.currentTime; [[523, 0], [784, .11]].forEach(([f, d]) => { const o = this.osc(f), g = this.gain(0); g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.12, t + d + .01); g.gain.exponentialRampToValueAtTime(.001, t + d + .5); o.connect(g).connect(this.master); o.stop(t + d + .6); }); }
  update(car, on) {
    const t = this.ac.currentTime, set = (p, v, k = .05) => p.setTargetAtTime(v, t, k), v = car.vel.length(), touching = car.wheels.filter(w => w.contact), n = touching.length / 4;
    this.quiet = !on; set(this.master.gain, on && !this.muted ? .85 : 0, .15);
    const rev = clamp((car.rpm - 1300) / 1500), load = car.load;
    set(this.low.src.playbackRate, car.rpm / 950, .03); set(this.high.src.playbackRate, car.rpm / 2700, .03); set(this.low.gain.gain, Math.cos(rev * 1.57) * .9); set(this.high.gain.gain, Math.sin(rev * 1.57) * .85);
    set(this.pipe.frequency, (380 + car.rpm * .32 + load * 900) * (car.wade > .3 ? .5 : 1)); set(this.engineOut.gain, .2 + load * .2 + rev * .07);
    set(this.turbo.frequency, 1800 + car.rpm * 1.25, .2); set(this.turboGain.gain, load * rev * .008, .2);
    // pitch follows the real rate at which tread blocks meet the ground
    const roll = Math.max(...car.wheels.map(w => Math.abs(w.omega))) * car.radius, rock = touching.reduce((s, w) => s + w.rock, 0) / 4, slide = clamp(touching.reduce((s, w) => Math.max(s, w.latSlip), 0) / 7), slip = Math.max(...car.wheels.map(w => w.slip * w.contact));
    set(this.hum.src.playbackRate, clamp(roll / 10, .05, 4)); set(this.hum.gain.gain, n * clamp(roll / 20) * (.16 + rock * .3)); set(this.humTone.frequency, 260 + roll * 26 + rock * 900);
    set(this.sandTone.frequency, 480 + v * 42 + slide * 700); set(this.sand.gain.gain, n * (1 - rock * .6) * (clamp(v / 32) * .2 + slide * .3 + slip * .16));
    set(this.grit.src.playbackRate, .55 + v / 22); set(this.grit.gain.gain, n * (clamp(v / 22) * .42 + slip * .5 + slide * .35) * (1 + rock * .8));
    set(this.windTone.frequency, 180 + v * 17); set(this.wind.gain.gain, .035 + clamp(v / 42) ** 2 * .3, .2);
    set(this.water.gain.gain, car.wade > .02 ? clamp(v / 9) * .55 : 0, .08); set(this.waterTone.frequency, 480 + v * 45);
    if (car.thud > 1.6) this.hit(clamp(car.thud / 7), 70); if (car.hit > 1.2) this.hit(clamp(car.hit / 8), 120);
  }
}
