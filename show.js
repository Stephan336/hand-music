// The concert. Cuts the player out of the webcam picture and puts them on a stage.
// Angle 0 is the normal view, 1 is from the crowd, 2 is on stage with the crowd behind.
const TAU = Math.PI * 2, SEG_W = 256;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const hsl = (h, s, l, a = 1) => `hsla(${((h % 360) + 360) % 360},${s}%,${l}%,${Math.max(0, a)})`;
const lerp = (a, b, u) => a + (b - a) * u, ease = u => u * u * (3 - 2 * u), clamp = v => Math.min(1, Math.max(0, v));
const canvas = () => { const c = document.createElement('canvas'); return { c, g: c.getContext('2d', { willReadFrequently: false }) }; };
// Where the player's picture sits for each angle: size, and how far it moves down (as a share of the height).
const CAMERA = [{ s: 1, y: 0 }, { s: 0.52, y: -0.1 }, { s: 1, y: 0 }];

// Rows of dancers, far to near. y and size are shares of the height.
const row = (n, y, size) => Array.from({ length: n }, (_, i) => ({ x: (i + 0.5 + (Math.random() - 0.5) * 0.7) / n * 1.1 - 0.05, y: y + (Math.random() - 0.5) * size * 0.9, u: size * (0.88 + Math.random() * 0.24), off: Math.random(), wild: Math.random(), phone: Math.random() > 0.87 }));
const CROWDS = [null,
  [row(34, 0.8, 0.018), row(24, 0.87, 0.027), row(15, 0.965, 0.042)],
  [row(60, 0.47, 0.009), row(46, 0.51, 0.013), row(34, 0.565, 0.019), row(24, 0.64, 0.028), row(16, 0.75, 0.042)]];

export class Show {
  constructor({ back, front, person, video }, visuals) {
    Object.assign(this, { back, front, person, video, visuals });
    this.bg = back.getContext('2d'); this.fg = front.getContext('2d'); this.pg = person.getContext('2d');
    this.small = canvas(); this.mask = canvas(); this.cut = canvas();
    this.angle = 0; this.view = 0; this.from = 0; this.p = 1;
    this.energy = 0; this.hype = 0; this.confetti = []; this.layers = 0; this.wasBeat = false; this.style = ''; this.odd = 0;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
  }
  // Loads the person finder. Safe to call again after a failure.
  load(vision, files) {
    const make = delegate => vision.ImageSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false });
    return this.loading ??= make('GPU').catch(() => make('CPU')).then(s => {
      // The first runs are slow, so do them now rather than during the first camera move.
      const blank = canvas(); blank.c.width = SEG_W; blank.c.height = 144; blank.g.fillRect(0, 0, SEG_W, 144);
      for (let i = 0; i < 3; i++) s.segmentForVideo(blank.c, performance.now(), r => r.confidenceMasks[0].getAsFloat32Array());
      this.finder = s;
    }).catch(e => { console.error(e); this.loading = null; });
  }
  get on() { return this.angle > 0 || this.p < 1; }
  // Returns false if the person finder is not ready yet.
  next() {
    if (!this.finder) return false;
    if (this.p < 1) return true;
    this.from = this.angle; this.angle = (this.angle + 1) % CAMERA.length; this.p = 0;
    if (this.angle) this.cheer(1);
    return true;
  }
  cheer(power) {
    this.hype = Math.max(this.hype, power);
    if (this.calm.matches) return;
    for (let i = 0; i < 90 * power; i++) this.confetti.push({ x: Math.random(), y: -Math.random() * 0.35, vx: (Math.random() - 0.5) * 0.06, vy: 0.12 + Math.random() * 0.2, r: Math.random() * TAU, w: 4 + Math.random() * 7, hue: Math.random() * 360 });
    if (this.confetti.length > 320) this.confetti.splice(0, this.confetti.length - 320);
  }

  // Finds the player in the newest video frame. Every other frame is enough.
  segment(video, now) {
    if (!this.on || !this.finder || (this.odd ^= 1)) return;
    const w = SEG_W, h = Math.round(SEG_W * video.videoHeight / video.videoWidth), { small, mask } = this;
    if (small.c.height !== h || small.c.width !== w) { for (const m of [small, mask]) { m.c.width = w; m.c.height = h; } this.soft = null; }
    small.g.drawImage(video, 0, 0, w, h);
    this.finder.segmentForVideo(small.c, now, result => {
      const m = result.confidenceMasks[0], data = m.getAsFloat32Array(), mw = m.width, mh = m.height;
      if (this.soft?.length !== data.length) { this.soft = new Float32Array(data); mask.c.width = mw; mask.c.height = mh; this.image = mask.g.createImageData(mw, mh); this.image.data.fill(255); }
      const px = this.image.data, soft = this.soft;
      for (let i = 0; i < data.length; i++) { soft[i] += (data[i] - soft[i]) * 0.65; px[i * 4 + 3] = clamp((soft[i] - 0.3) / 0.45) * 255; }
      mask.g.putImageData(this.image, 0, 0);
    });
  }
  // The player's transform right now, and whether the plain video still shows.
  camera(now) {
    const dt = Math.min(0.05, Math.max(0, (now - (this.last ?? now)) / 1000)); this.last = now; this.dt = dt;
    this.p = Math.min(1, this.p + dt / 1.3);
    const u = ease(this.p), a = CAMERA[this.from], b = CAMERA[this.angle];
    if (this.p >= 0.5 || !this.from) this.view = this.angle || (this.p < 1 ? this.from : 0);
    // Between the two stage angles the lights dip, and the scene changes in the dark.
    this.light = this.p >= 1 ? (this.angle ? 1 : 0) : !this.from ? u : !this.angle ? 1 - u : Math.abs(1 - 2 * u);
    this.room = this.p >= 1 ? (this.angle ? 0 : 1) : !this.from ? 1 - u : !this.angle ? u : 0;
    return { s: lerp(a.s, b.s, u), y: lerp(a.y, b.y, u) };
  }

  draw(st, W, H, now, synth, layers, label) {
    const { back, front, person, video } = this, on = this.on;
    for (const c of [back, front, person]) c.hidden = !on;
    video.style.opacity = this.room;
    if (!on) { this.confetti.length = 0; this.drops = this.visuals.drops; this.wasBeat = synth.beat; this.layers = layers; this.style = synth.style; return; }
    for (const c of [back, front]) if (c.width !== Math.round(W) || c.height !== Math.round(H)) { c.width = Math.round(W); c.height = Math.round(H); }

    const { kick, level, shown: hue } = this.visuals, dt = this.dt;
    // The drop, a new layer or a new beat sets the crowd off.
    if (synth.beat && (!this.wasBeat || this.style !== synth.style)) this.cheer(1);
    else if (layers > this.layers) this.cheer(0.7);
    if (this.visuals.drops !== this.drops) { if (this.drops !== undefined) { this.cheer(1); this.cheer(1); this.energy = 1; } this.drops = this.visuals.drops; }
    this.tension = this.visuals.tension;
    this.wasBeat = synth.beat; this.style = synth.style; this.layers = layers;
    this.hype *= Math.exp(-dt / 3.5);
    this.energy += (clamp((synth.beat ? 0.42 : 0.12) + 0.07 * layers + 0.3 * level + 0.5 * this.hype) - this.energy) * Math.min(1, dt * 2.5);
    const beat = synth.timer ? synth.position() / 4 : now / 1000, half = synth.style === 'dubstep' && synth.beat ? beat / 2 : beat;

    this.drawPerson(hue);
    back.style.opacity = front.style.opacity = this.light;
    const b = this.bg, f = this.fg; f.clearRect(0, 0, W, H);
    if (this.view === 1) this.fromCrowd(b, f, st, W, H, now, half, hue, kick, synth, label);
    else if (this.view === 2) this.onStage(b, f, W, H, now, half, hue, kick, level);
    this.party(f, W, H, dt);
  }
  drawPerson(hue) {
    const { video, mask, cut, person, pg } = this;
    if (!video.videoWidth || !this.soft) return;
    const w = 720, h = Math.round(w * video.videoHeight / video.videoWidth);
    for (const c of [cut.c, person]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    cut.g.globalCompositeOperation = 'copy'; cut.g.drawImage(video, 0, 0, w, h);
    cut.g.globalCompositeOperation = 'destination-in'; cut.g.drawImage(mask.c, 0, 0, w, h);
    pg.clearRect(0, 0, w, h);
    pg.shadowColor = hsl(hue, 100, 60, 0.9); pg.shadowBlur = 16; pg.drawImage(cut.c, 0, 0); // coloured rim light
    pg.shadowBlur = 0;
  }

  beams(g, W, H, now, hue, kick, y, count, reach, power) {
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
      const x = W * (0.06 + 0.88 * i / (count - 1)), ang = Math.PI / 2 + Math.sin(now / (this.calm.matches ? 4000 : 1300) + i * 0.9) * 0.55 + (0.5 - i / (count - 1)) * 0.5;
      const len = H * reach, wide = H * 0.055, ex = x + Math.cos(ang) * len, ey = y + Math.sin(ang) * len, nx = -Math.sin(ang) * wide, ny = Math.cos(ang) * wide;
      const f = g.createLinearGradient(x, y, ex, ey), a = power * (0.16 + 0.24 * kick + 0.22 * this.energy) * (1 - 0.65 * (this.tension ?? 0));
      f.addColorStop(0, hsl(hue + i * 22, 100, 72, a)); f.addColorStop(1, hsl(hue + i * 22, 100, 55, 0));
      g.fillStyle = f; g.beginPath(); g.moveTo(x - 3, y); g.lineTo(ex + nx, ey + ny); g.lineTo(ex - nx, ey - ny); g.lineTo(x + 3, y); g.fill();
      g.fillStyle = hsl(hue + i * 22, 100, 88, 0.9 * power); g.beginPath(); g.arc(x, y, H * 0.007, 0, TAU); g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }

  crowd(g, people, W, H, now, beat, hue, dark, rim) {
    const low = this.tension ?? 0, e = this.energy, calm = this.calm.matches ? 0.25 : 1, bodies = new Path2D(), arms = new Path2D(), phones = [];
    let size = 0;
    for (const d of people) {
      const u = d.u * H, x0 = d.x * W; size = Math.max(size, u);
      const hop = Math.abs(Math.sin(Math.PI * (beat + d.off * 0.16))) * (0.25 + e * 2.1 * (0.5 + d.wild * 0.5)) * u * calm * (1 - 0.85 * low);
      const sway = Math.sin(Math.PI * beat + d.off * TAU) * u * (0.25 + 0.35 * e) * calm, x = x0 + sway, y = d.y * H - hop + low * u * 1.7; // the crowd sinks down, ready to jump
      bodies.moveTo(x + u, y); bodies.arc(x, y, u, 0, TAU);
      bodies.moveTo(x - u * 1.9, y + u * 2.3); bodies.quadraticCurveTo(x - u * 1.7, y + u * 1.35, x, y + u * 1.2); bodies.quadraticCurveTo(x + u * 1.7, y + u * 1.35, x + u * 1.9, y + u * 2.3);
      bodies.lineTo(x0 + u * 1.7, y + u * 12); bodies.lineTo(x0 - u * 1.7, y + u * 12); bodies.closePath();
      for (const side of [-1, 1]) {
        const want = d.phone && side > 0 ? 1 : clamp((e * 1.35 - d.wild * 0.9 - (side > 0 ? 0 : 0.12)) * 4), up = want, wave = Math.sin(now / 210 + d.off * 9 + side) * u * 0.55 * e * calm;
        const ex = x + side * u * lerp(2.35, 2.5, up), ey = y + u * lerp(3.8, 0.5, up), hx = x + side * u * lerp(1.9, 1.7, up) + wave * up, hy = y + u * lerp(5.2, -2.5, up);
        arms.moveTo(x + side * u * 1.55, y + u * 1.95); arms.lineTo(ex, ey); arms.lineTo(hx, hy);
        if (d.phone && side > 0) phones.push([hx, hy, u]);
      }
    }
    g.lineCap = g.lineJoin = 'round'; g.lineWidth = size * 0.72;
    const paint = colour => { g.fillStyle = g.strokeStyle = colour; g.fill(bodies); g.stroke(arms); };
    g.save(); g.translate(0, -Math.max(1.2, size * 0.13)); paint(rim); g.restore(); paint(dark);
    for (const [x, y, u] of phones) {
      g.fillStyle = 'rgba(190,225,255,.95)'; g.fillRect(x - u * 0.5, y - u * 1.4, u, u * 1.5);
      g.globalAlpha = 0.3; g.drawImage(this.visuals.sprite(210), x - u * 2.6, y - u * 3.2, u * 5.2, u * 5.2); g.globalAlpha = 1;
    }
  }

  // Angle 1: in the crowd, looking up at the stage.
  fromCrowd(b, f, st, W, H, now, beat, hue, kick, synth, label) {
    b.fillStyle = '#07090c'; b.fillRect(0, 0, W, H);
    // The big screen behind the player shows the beat's own scene
    const x = W * 0.1, y = H * 0.07, w = W * 0.8, h = H * 0.55, v = this.visuals;
    b.save(); b.beginPath(); b.rect(x, y, w, h); b.clip();
    const glow = b.createLinearGradient(0, y, 0, y + h); glow.addColorStop(0, hsl(hue + 60, 80, 12)); glow.addColorStop(1, hsl(hue, 85, 20 + 10 * kick));
    b.fillStyle = glow; b.fillRect(x, y, w, h);
    b.translate(x, y); b.scale(w / W, h / H); b.globalCompositeOperation = 'lighter'; b.lineCap = b.lineJoin = 'round';
    if (synth.style === 'techno') v.grid(b, W, H, now, synth); else if (synth.style === 'dubstep') v.cone(b, W, H, now); else v.ribbons(b, W, H, now);
    b.globalCompositeOperation = 'source-over'; b.textBaseline = 'middle'; b.textAlign = 'center';
    b.font = `700 ${H * 0.2}px Bahnschrift,"DIN Alternate","Segoe UI",sans-serif`; b.fillStyle = 'rgba(255,255,255,.92)';
    b.fillText(label.chord, W * 0.13, H * 0.24); b.fillText(label.note, W * 0.87, H * 0.24);
    b.restore();
    b.strokeStyle = hsl(hue, 90, 65, 0.8); b.lineWidth = 3; b.strokeRect(x, y, w, h);
    // Truss, speaker stacks, stage floor
    b.strokeStyle = '#2b3138'; b.lineWidth = 3; b.beginPath(); b.rect(-5, H * 0.012, W + 10, H * 0.035);
    for (let i = 0; i < 40; i++) { b.moveTo(i * W / 40, H * (i % 2 ? 0.012 : 0.047)); b.lineTo((i + 1) * W / 40, H * (i % 2 ? 0.047 : 0.012)); } b.stroke();
    for (const sx of [0.045, 0.955]) for (let i = 0; i < 4; i++) {
      const cw = W * 0.075, ch = H * 0.14, cx = sx * W - cw / 2, cy = H * (0.13 + i * 0.145);
      b.fillStyle = '#14181c'; b.fillRect(cx, cy, cw, ch); b.fillStyle = '#23292f'; b.beginPath(); b.arc(sx * W, cy + ch / 2, Math.min(cw, ch) * (0.34 + 0.05 * kick), 0, TAU); b.fill();
      b.fillStyle = '#0b0d10'; b.beginPath(); b.arc(sx * W, cy + ch / 2, Math.min(cw, ch) * 0.13, 0, TAU); b.fill();
    }
    const floor = b.createLinearGradient(0, H * 0.62, 0, H * 0.8); floor.addColorStop(0, hsl(hue, 45, 20)); floor.addColorStop(1, '#0a0c0f');
    b.fillStyle = floor; b.beginPath(); b.moveTo(W * 0.06, H * 0.62); b.lineTo(W * 0.94, H * 0.62); b.lineTo(W, H * 0.8); b.lineTo(0, H * 0.8); b.fill();
    this.beams(b, W, H, now, hue, kick, H * 0.047, 8, 0.8, 0.8);

    // In front of the player: the booth, flames, light, then the crowd
    const bx = W * 0.27, bw = W * 0.46, by = H * 0.6, bh = H * 0.17;
    f.fillStyle = '#0d1014'; f.beginPath(); f.moveTo(bx, by); f.lineTo(bx + bw, by); f.lineTo(bx + bw * 0.96, by + bh); f.lineTo(bx + bw * 0.04, by + bh); f.fill();
    for (let i = 0; i < 40; i++) { const v2 = this.visuals.bars[i < 20 ? 19 - i : i - 20], cw = bw * 0.88 / 40, ch = bh * 0.72 * (0.06 + v2); f.fillStyle = hsl(hue + Math.abs(i - 20) * 5, 100, 62); f.fillRect(bx + bw * 0.06 + i * cw, by + bh * 0.9 - ch, cw * 0.68, ch); }
    f.fillStyle = hsl(hue, 100, 78); f.fillRect(bx, by - 2, bw, 4);
    if (this.hype > 0.45) this.flames(f, [W * 0.17, W * 0.83], H * 0.76, H * 0.42 * (this.hype - 0.35) * 1.5, now);
    this.beams(f, W, H, now + 900, hue + 40, kick, H * 0.03, 5, 1, 0.4);
    CROWDS[1].forEach((r, i) => this.crowd(f, r, W, H, now, beat + i * 0.03, hue, ['#0d0f14', '#080a0d', '#030405'][i], hsl(hue + i * 12, 85, 52 - i * 9, 0.9)));
  }

  // Angle 2: on stage beside the player, with the whole crowd behind them.
  onStage(b, f, W, H, now, beat, hue, kick) {
    const sky = b.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#05060a'); sky.addColorStop(0.45, hsl(hue, 70, 15 + 9 * kick)); sky.addColorStop(1, '#06070a');
    b.fillStyle = sky; b.fillRect(0, 0, W, H);
    for (let i = 0; i < 70; i++) { b.fillStyle = `rgba(255,255,255,${0.15 + 0.5 * Math.abs(Math.sin(now / 900 + i * 2.4))})`; b.fillRect((i * 0.6180339 % 1) * W, H * (0.36 + 0.07 * ((i * 0.37) % 1)), 2, 2); }
    this.beams(b, W, H, now, hue, kick, H * 0.03, 10, 0.95, 1);
    CROWDS[2].forEach((r, i) => this.crowd(b, r, W, H, now, beat + i * 0.04, hue, hsl(hue + 10, 40, 15 - i * 2.4), hsl(hue + i * 14, 90, 58, 0.9)));
    const shade = b.createLinearGradient(0, H * 0.72, 0, H); shade.addColorStop(0, 'rgba(5,6,9,0)'); shade.addColorStop(1, 'rgba(5,6,9,.95)');
    b.fillStyle = shade; b.fillRect(0, H * 0.72, W, H * 0.28);
    if (this.hype > 0.45) this.flames(b, [W * 0.08, W * 0.92], H * 0.98, H * 0.75 * (this.hype - 0.35) * 1.5, now);
    this.beams(f, W, H, now + 700, hue + 50, kick, -H * 0.02, 4, 0.9, 0.3);
  }
  flames(g, xs, y, h, now) {
    g.globalCompositeOperation = 'lighter';
    for (const x of xs) for (let i = 0; i < 9; i++) {
      const u = i / 9, r = h * (0.16 - 0.1 * u), px = x + Math.sin(now / 70 + i * 1.7) * h * 0.045 * u * 2, py = y - h * u, f = g.createRadialGradient(px, py, 0, px, py, r);
      f.addColorStop(0, hsl(48 - 34 * u, 100, 66 - 14 * u, 0.6 * (1 - u * 0.6))); f.addColorStop(1, hsl(15, 100, 50, 0)); g.fillStyle = f; g.fillRect(px - r, py - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
  }
  party(g, W, H, dt) {
    this.confetti = this.confetti.filter(c => (c.y += c.vy * dt) < 1.05);
    for (const c of this.confetti) {
      c.x += (c.vx + Math.sin(c.r) * 0.03) * dt; c.r += dt * 5;
      g.save(); g.translate(c.x * W, c.y * H); g.rotate(c.r); g.fillStyle = hsl(c.hue, 90, 65); g.fillRect(-c.w / 2, -c.w / 4 * Math.cos(c.r * 1.7), c.w, c.w / 2 * Math.cos(c.r * 1.7)); g.restore();
    }
  }
}
