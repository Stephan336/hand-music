// The light show. Hands leave neon echoes that fly outward, sound draws halos and lightning,
// and each beat style has its own scene: silk ribbons, a laser grid, or a bass cone.
import { noteY } from './gestures.js';
const TIPS = [4, 8, 12, 16, 20], TAU = Math.PI * 2;
export const chordHue = c => [44, 14, 335, 275, 175][c - 1] ?? 44;
export const noteHue = (i, count) => (375 - 115 * i / (count - 1)) % 360; // coral up to violet
const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${Math.max(0, a)})`;
const layer = () => { const c = document.createElement('canvas'); return { c, g: c.getContext('2d') }; };

export class Visuals {
  constructor(canvas, noteCount, bones, video, person) {
    this.person = person;
    this.canvas = canvas; this.g = canvas.getContext('2d'); this.count = noteCount; this.bones = bones; this.video = video;
    this.echo = [layer(), layer()];
    this.trails = new Map(); this.sparks = []; this.rings = [];
    this.dust = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, p: Math.random() * TAU }));
    this.level = 0; this.low = 0; this.mid = 0; this.kick = 0; this.snare = 0; this.glow = 0; this.power = 0; this.flash = 0; this.tension = 0; this.drops = 0;
    this.hue = 44; this.shown = 44; this.last = 0; this.pace = 16; this.quality = 1;
    this.lastNote = -1; this.wasPlaying = false; this.lastChord = 0;
    this.wave = new Float32Array(1024); this.bins = new Uint8Array(512); this.bars = new Float32Array(48); this.sprites = {};
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
  }
  sprite(hue) {
    const h = ((Math.round(hue / 10) * 10 % 360) + 360) % 360;
    if (this.sprites[h]) return this.sprites[h];
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), g = c.getContext('2d');
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, hsl(h, 100, 92)); r.addColorStop(0.2, hsl(h, 100, 68, 0.7)); r.addColorStop(1, hsl(h, 100, 50, 0));
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    return this.sprites[h] = c;
  }
  burst(x, y, hue, n, speed) {
    this.rings.push({ x, y, hue, age: 0, size: 90 });
    if (this.calm.matches) return;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, v = speed * (0.25 + Math.random());
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, hue: hue + Math.random() * 40 - 20, age: 0, life: 0.6 + Math.random() * 0.9, size: 6 + Math.random() * 16 });
    }
    if (this.sparks.length > 420) this.sparks.splice(0, this.sparks.length - 420);
  }

  listen(synth, W, H, dt) {
    synth.meter.getFloatTimeDomainData(this.wave); synth.meter.getByteFrequencyData(this.bins);
    let sum = 0; for (const v of this.wave) sum += v * v;
    this.level += (Math.min(1, Math.sqrt(sum / 1024) * 4) - this.level) * 0.25;
    const band = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += this.bins[i]; return s / (b - a) / 255; };
    this.low += (band(1, 4) - this.low) * 0.5; this.mid += (band(6, 40) - this.mid) * 0.5;
    for (let i = 0; i < 48; i++) { // even steps in pitch, low to high
      const from = Math.floor(1 + 1.115 ** i), to = Math.max(from + 1, Math.floor(1 + 1.115 ** (i + 1))), v = band(from, Math.min(512, to));
      this.bars[i] += (v - this.bars[i]) * (v > this.bars[i] ? 0.6 : 0.2);
    }
    this.kick *= Math.exp(-dt * 7); this.snare *= Math.exp(-dt * 9);
    synth.events = synth.events.filter(e => {
      if (e.t > synth.ctx.currentTime) return true;
      if (e.type === 'kick') { this.kick = 1; if (synth.style !== 'groove') this.rings.push({ x: W / 2, y: H / 2, hue: this.hue + 30, age: 0, size: Math.max(W, H) * 0.6 }); }
      else if (e.type === 'snare') this.snare = 1;
      else if (e.type === 'roll') this.kick = Math.max(this.kick, 0.3);
      else if (e.type === 'drop') {
        this.flash = this.kick = 1; this.drops++;
        for (let i = 0; i < 6; i++) this.burst(W * (0.1 + 0.16 * i), H * (0.35 + 0.3 * (i % 2)), this.hue + i * 40, 40, 420);
      }
      else this.burst(W * (0.5 + e.x / 2), noteY(e.note, H, this.count), noteHue(e.note, this.count), 10, 100);
      return false;
    });
    this.flash *= Math.exp(-dt * 4);
    this.tension += (synth.tension() - this.tension) * Math.min(1, dt * (synth.rise ? 8 : 30));
    this.power += ((synth.beat ? 1 : 0.3) - this.power) * Math.min(1, dt * 3);
  }

  frame(st, W, H, now, synth, cam, onStage) {
    const gapMs = now - this.last, dt = Math.min(0.05, Math.max(0, gapMs / 1000)); this.last = now;
    // If the computer struggles for a while, draw at a lower resolution instead of stuttering.
    if (gapMs > 0 && gapMs < 200) this.pace += (gapMs - this.pace) * 0.01;
    if (this.pace > 30 && this.quality === 1) this.quality = 0.6;
    const q = this.quality, w = Math.round(W * q), h = Math.round(H * q), { canvas, g } = this;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; for (const e of this.echo) { e.c.width = Math.ceil(w / 2); e.c.height = Math.ceil(h / 2); } }
    const calm = this.calm.matches;
    this.listen(synth, W, H, dt);

    if (st.playing && st.right && (!this.wasPlaying || st.note !== this.lastNote))
      this.burst(st.right.tip.x, st.right.tip.y, noteHue(st.note, this.count), 26, 210);
    this.wasPlaying = st.playing; this.lastNote = st.note;
    if (st.chord && st.chord !== this.lastChord) { this.hue = chordHue(st.chord); if (st.left) this.burst(st.left.x, st.left.points[9].y, this.hue, 20, 170); }
    this.lastChord = st.chord;
    this.glow += ((st.chord ? 1 : 0.4) - this.glow) * Math.min(1, dt * 4);
    this.shown += (((this.hue - this.shown + 540) % 360) - 180) * Math.min(1, dt * 5); // colour glides between chords

    g.setTransform(q, 0, 0, q, 0, 0);
    g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H); g.globalCompositeOperation = 'lighter';
    g.lineCap = g.lineJoin = 'round';

    if (!onStage) { // on stage, the venue supplies the scenery
    this.wash(g, W * 0.12, H, Math.max(W, H) * (0.55 + 0.14 * this.kick), this.shown, 0.5 * this.level * this.glow + 0.08 * this.kick);
    this.wash(g, W * 0.92, H * 0.05, Math.max(W, H) * 0.5, this.shown + 60, 0.32 * this.level);
    if (synth.style === 'techno') this.grid(g, W, H, now, synth);
    else if (synth.style === 'dubstep') this.cone(g, W, H, now);
    else this.ribbons(g, W, H, now);
    this.drift(g, W, H, now, dt);
    }

    this.echoes(st, W, H, now, dt, calm);
    this.halos(g, st, W, H, now, synth, onStage);
    if (st.left && st.right && st.chord && st.playing) this.lightning(g, st, now, calm);
    this.hands(g, st, 1);
    this.particles(g, dt);
    if (this.tension > 0.01) this.squeeze(g, W, H, now, calm);
    if (this.flash > 0.01) { g.fillStyle = hsl(this.shown, 100, 88, this.flash * (calm ? 0.15 : 0.55)); g.fillRect(0, 0, W, H); }
    if (this.snare > 0.25 && synth.style === 'dubstep' && !calm) this.glitch(W, H);

    // The picture itself jumps with the kick. Video and light move together so hands stay lined up.
    const jump = calm ? 0 : this.kick * (synth.style === 'groove' ? 0.012 : 0.035);
    const pull = calm || onStage ? 0 : this.tension * 0.08; // lean in while it builds
    const shake = calm ? 0 : (synth.style === 'dubstep' ? this.kick * 7 : 0) + this.tension ** 2 * 5 + this.flash * 12, sx = shake * Math.sin(now / 17), sy = shake * Math.cos(now / 13);
    const move = `translate(${sx.toFixed(1)}px,${(sy + cam.y * H).toFixed(1)}px) scale(${((1 + jump + pull) * cam.s).toFixed(4)})`;
    canvas.style.transform = move; this.video.style.transform = this.person.style.transform = move + ' scaleX(-1)';
    canvas.classList.toggle('far', cam.s < 0.98); // soften the edges once the picture is smaller than the screen
  }

  // Build-up: rings close in on the middle, faster and brighter as the tension grows.
  squeeze(g, W, H, now, calm) {
    const u = this.tension, R = Math.hypot(W, H) * 0.55;
    this.closing = ((this.closing ?? 0) + (now - (this.squeezed ?? now)) / 1000 * (calm ? 0.3 : 0.4 + 1.8 * u)) % 1; this.squeezed = now;
    for (let i = 0; i < 6; i++) {
      const v = (i / 6 + this.closing) % 1, a = u * v * (1 - v) * 3;
      g.beginPath(); g.arc(W / 2, H / 2, R * (1 - v) ** 1.4 + 20, 0, TAU);
      g.strokeStyle = hsl(this.shown + 180 * u, 100, 70, a * 0.3); g.lineWidth = 16; g.stroke();
      g.strokeStyle = hsl(this.shown + 180 * u, 100, 82, a); g.lineWidth = 2 + 3 * u; g.stroke();
    }
  }
  wash(g, x, y, r, hue, a) {
    const f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, hsl(hue, 90, 55, a)); f.addColorStop(1, hsl(hue, 90, 40, 0));
    g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Groove: silk drawn from the sound wave.
  ribbons(g, W, H, now) {
    for (let r = 0; r < 5; r++) {
      let px = 0, py = 0; g.beginPath();
      for (let i = 0; i <= 48; i++) {
        const u = i / 48, from = Math.floor(u * 600) + r * 70;
        let v = 0; for (let k = 0; k < 64; k++) v += this.wave[from + k];
        const x = u * W, y = H * 0.55 + (r - 2) * 18 + Math.sin(u * 5 + now / 1400 + r * 0.7) * H * (0.05 + 0.03 * this.kick) + v / 64 * H * 0.34 * Math.sin(u * Math.PI);
        i ? g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2) : g.moveTo(x, y);
        px = x; py = y;
      }
      g.lineTo(px, py);
      const hue = this.shown + r * 24;
      g.strokeStyle = hsl(hue, 95, 60, 0.15 * this.level); g.lineWidth = 16; g.stroke();
      g.strokeStyle = hsl(hue, 100, 78, 0.65 * this.level); g.lineWidth = 1.6; g.stroke();
    }
  }
  // Techno: a neon floor rushing forward one square per beat, with beams sweeping overhead.
  grid(g, W, H, now, synth) {
    const top = H * 0.62, hue = this.shown + 170, a = this.power * (0.3 + 0.5 * this.kick);
    const run = synth.timer ? ((synth.position() / 4) % 1 + 1) % 1 : (now / 1500) % 1;
    g.beginPath();
    for (let i = -14; i <= 14; i++) { g.moveTo(W / 2 + i * W * 0.018, top); g.lineTo(W / 2 + i * W * 0.17, H); }
    for (let i = 0; i < 11; i++) { const y = top + (H - top) * ((i + run) / 11) ** 2.4; g.moveTo(0, y); g.lineTo(W, y); }
    g.strokeStyle = hsl(hue, 95, 55, a * 0.35); g.lineWidth = 6; g.stroke();
    g.strokeStyle = hsl(hue, 100, 72, a); g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = hsl(hue, 100, 80, a); g.lineWidth = 2; g.beginPath(); g.moveTo(0, top); g.lineTo(W, top); g.stroke();
    for (let i = 0; i < 6; i++) {
      const side = i % 2, x = side ? W : 0, swing = Math.sin(now / 900 + i * 1.3) * 0.45, ang = (side ? Math.PI - 0.75 : 0.75) + swing * (side ? -1 : 1), len = Math.hypot(W, H);
      const ex = x + Math.cos(ang) * len, ey = Math.sin(ang) * len, f = g.createLinearGradient(x, 0, ex, ey), power = this.power * (0.1 + 0.35 * this.mid + 0.3 * this.kick);
      f.addColorStop(0, hsl(this.shown + i * 26, 100, 65, power)); f.addColorStop(0.8, hsl(this.shown + i * 26, 100, 60, 0));
      g.strokeStyle = f; g.beginPath(); g.moveTo(x, 0); g.lineTo(ex, ey);
      g.lineWidth = 12; g.globalAlpha = 0.3; g.stroke(); g.globalAlpha = 1; g.lineWidth = 2; g.stroke();
    }
  }
  // Dubstep: a speaker cone that flexes with the wobble and slams with the kick.
  cone(g, W, H, now) {
    const R = Math.min(W, H) * 0.42, cx = W / 2, cy = H / 2;
    for (let r = 0; r < 9; r++) {
      const u = (r + 1) / 9, flex = 1 + this.kick * 0.28 * (1 - u) + (this.mid - 0.25) * 0.5 * u, rough = this.mid * 26 * u;
      g.beginPath();
      for (let i = 0; i <= 90; i++) {
        const a = i / 90 * TAU, spike = this.bars[Math.min(47, Math.abs(45 - i))] * rough * (i % 2 ? 1 : -1);
        const rad = R * u * flex + spike; i ? g.lineTo(cx + Math.cos(a + now / 9000 * (r % 2 ? 1 : -1)) * rad, cy + Math.sin(a + now / 9000 * (r % 2 ? 1 : -1)) * rad) : g.moveTo(cx + Math.cos(now / 9000 * (r % 2 ? 1 : -1)) * rad, cy + Math.sin(now / 9000 * (r % 2 ? 1 : -1)) * rad);
      }
      const a = this.power * (0.1 + 0.5 * this.mid + 0.25 * this.kick) * (1 - u * 0.5);
      g.strokeStyle = hsl(this.shown + r * 14, 100, 55, a * 0.35); g.lineWidth = 9; g.stroke();
      g.strokeStyle = hsl(this.shown + r * 14, 100, 72, a); g.lineWidth = 1.5; g.stroke();
    }
    this.wash(g, cx, cy, R * (0.5 + this.kick * 0.5), this.shown + 20, this.power * (0.1 + 0.3 * this.low * this.low));
  }
  // Slow floating lights that swell with the sound.
  drift(g, W, H, now, dt) {
    for (const d of this.dust) {
      d.y -= dt * (0.012 + 0.05 * this.level) * d.z; if (d.y < -0.05) { d.y = 1.05; d.x = Math.random(); }
      const s = (10 + 26 * this.level + 14 * this.kick) * d.z, x = (d.x + Math.sin(now / 3000 + d.p) * 0.02) * W;
      g.globalAlpha = (0.12 + 0.5 * this.level) * d.z; g.drawImage(this.sprite(this.shown + d.p * 14), x - s / 2, d.y * H - s / 2, s, s);
    }
    g.globalAlpha = 1;
  }
  // Each frame, last frame's light is drawn again a little larger and fainter, so it streams outward.
  echoes(st, W, H, now, dt, calm) {
    const [from, to] = this.echo, e = to.g, cw = to.c.width, ch = to.c.height, zoom = calm ? 1 : 1 + dt * (0.7 + 2.6 * this.kick), k = cw / W;
    e.setTransform(1, 0, 0, 1, 0, 0); e.globalCompositeOperation = 'copy'; e.globalAlpha = Math.exp(-dt * 5.5);
    e.drawImage(from.c, cw / 2 * (1 - zoom), ch / 2 * (1 - zoom), cw * zoom, ch * zoom);
    e.globalAlpha = 1; e.globalCompositeOperation = 'lighter'; e.lineCap = 'round'; e.setTransform(k, 0, 0, ch / H, 0, 0);
    this.trail(e, st, W, now);
    this.hands(e, st, 0.3);
    this.echo.reverse();
    this.g.drawImage(to.c, 0, 0, W, H);
  }
  trail(g, st, W, now) {
    for (const [side, hand, on, hue] of this.sides(st)) for (const tip of TIPS) {
      const id = side + tip, q = this.trails.get(id);
      if (!hand) { this.trails.delete(id); continue; }
      const p = hand.points[tip]; this.trails.set(id, { x: p.x, y: p.y });
      if (!q || Math.hypot(p.x - q.x, p.y - q.y) > W * 0.25) continue;
      const a = on ? 1 : 0.3;
      g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(p.x, p.y);
      g.strokeStyle = hsl(hue, 100, 55, 0.35 * a); g.lineWidth = 12 + 16 * this.level; g.stroke();
      g.strokeStyle = hsl(hue, 100, 80, 0.9 * a); g.lineWidth = 3.5; g.stroke();
    }
  }
  sides(st) { return [['l', st.left, st.chord > 0, chordHue(st.chord)], ['r', st.right, st.playing, noteHue(Math.max(0, st.note), this.count)]]; }
  // Neon hands: wide soft glow, then a bright core.
  hands(g, st, alpha) {
    for (const [, hand, on, hue] of this.sides(st)) {
      if (!hand) continue;
      const p = hand.points, a = alpha * (on ? 1 : 0.55);
      g.beginPath(); for (const [i, j] of this.bones) { g.moveTo(p[i].x, p[i].y); g.lineTo(p[j].x, p[j].y); }
      g.strokeStyle = hsl(hue, 100, 55, 0.22 * a); g.lineWidth = 13 + 12 * this.level; g.stroke();
      g.strokeStyle = hsl(hue, 100, 74, 0.9 * a); g.lineWidth = 2.5; g.stroke();
      if (alpha < 1) continue;
      for (const tip of TIPS) { const s = (on ? 54 : 26) * (1 + this.level * 0.7); g.globalAlpha = on ? 0.95 : 0.45; g.drawImage(this.sprite(hue), p[tip].x - s / 2, p[tip].y - s / 2, s, s); }
      g.globalAlpha = 1;
    }
  }
  // Spectrum rings around whatever is sounding.
  halos(g, st, W, H, now, synth, onStage) {
    const ring = (x, y, r, hue, a) => {
      g.beginPath();
      for (let i = 0; i < 96; i++) {
        const v = this.bars[i < 48 ? i : 95 - i], ang = i / 96 * TAU + Math.PI / 2 + now / 6000, l = r + 2 + v * Math.min(r * 0.95, 58);
        g.moveTo(x + Math.cos(ang) * r, y + Math.sin(ang) * r); g.lineTo(x + Math.cos(ang) * l, y + Math.sin(ang) * l);
      }
      g.strokeStyle = hsl(hue, 100, 55, 0.3 * a); g.lineWidth = 7; g.stroke();
      g.strokeStyle = hsl(hue, 100, 78, a); g.lineWidth = 2; g.stroke();
    };
    if (st.playing && st.right) ring(st.right.tip.x, st.right.tip.y, 44 + 12 * this.kick, noteHue(st.note, this.count), 0.85);
    else if (st.right) { // where the pinch will play
      g.beginPath(); g.arc(st.right.tip.x, st.right.tip.y, 13, 0, TAU); g.strokeStyle = hsl(noteHue(Math.max(0, st.note), this.count), 100, 75, 0.9); g.lineWidth = 2.5; g.stroke();
    }
    if (st.chord && st.left) ring(st.left.x, (st.left.points[0].y + st.left.points[9].y) / 2, 84 + 14 * this.kick, chordHue(st.chord), 0.5);
    if (!st.left && !st.right && synth.timer && !onStage) ring(W / 2, H * 0.5, H * 0.17 * (1 + 0.12 * this.kick), this.shown, 0.8);
  }
  // Electricity between the hands while both are playing.
  lightning(g, st, now, calm) {
    const a = st.left.points[9], b = st.right.tip, hue = this.shown + 20;
    if (!this.bolts || now - this.boltAt > (calm ? 400 : 55)) {
      this.boltAt = now;
      this.bolts = [0, 1, 2].map(() => { let p = [0, 0]; for (let s = 1; p.length < 34; s *= 0.55) p = p.flatMap((v, i) => i ? [(p[i - 1] + v) / 2 + (Math.random() - 0.5) * s, v] : [v]); return p; });
    }
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, reach = Math.min(130, len * 0.35) * (0.4 + this.level);
    this.bolts.forEach((bolt, n) => {
      g.beginPath();
      bolt.forEach((v, i) => { const u = i / (bolt.length - 1), x = a.x + dx * u - dy / len * v * reach, y = a.y + dy * u + dx / len * v * reach; i ? g.lineTo(x, y) : g.moveTo(x, y); });
      const s = n ? 0.4 : 1;
      g.strokeStyle = hsl(hue + n * 25, 100, 60, 0.25 * s); g.lineWidth = 12; g.stroke();
      g.strokeStyle = hsl(hue + n * 25, 100, 86, 0.9 * s); g.lineWidth = n ? 1 : 2.2; g.stroke();
    });
  }
  particles(g, dt) {
    this.rings = this.rings.filter(r => (r.age += dt) < 0.7);
    for (const r of this.rings) {
      const u = r.age / 0.7; g.beginPath(); g.arc(r.x, r.y, 12 + r.size * (1 - (1 - u) ** 3), 0, TAU);
      g.strokeStyle = hsl(r.hue, 100, 72, (r.size > 200 ? 0.35 : 0.7) * (1 - u)); g.lineWidth = (r.size > 200 ? 8 : 3) * (1 - u) + 0.5; g.stroke();
    }
    this.sparks = this.sparks.filter(s => (s.age += dt) < s.life);
    for (const s of this.sparks) {
      s.vx *= 1 - 1.8 * dt; s.vy = s.vy * (1 - 1.8 * dt) + 50 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      const u = 1 - s.age / s.life, z = s.size * (0.4 + u);
      g.globalAlpha = u; g.drawImage(this.sprite(s.hue), s.x - z / 2, s.y - z / 2, z, z);
    }
    g.globalAlpha = 1;
  }
  // Snare: strips of the picture slip sideways for a moment.
  glitch(W, H) {
    const { g, canvas, quality: q } = this;
    for (let i = 0; i < 5; i++) {
      const y = Math.random() * H * 0.9, h = H * (0.02 + Math.random() * 0.06), dx = (Math.random() - 0.5) * 90 * this.snare;
      g.globalAlpha = 0.7 * this.snare; g.drawImage(canvas, 0, y * q, canvas.width, h * q, dx, y, W, h);
    }
    g.globalAlpha = 1;
  }
}
