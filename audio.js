import { stringBuffer, guitarAmp } from './guitar.js';

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const MODES = {
  major: { scale: [0, 2, 4, 5, 7, 9, 11], penta: [0, 2, 4, 7, 9], chords: [0, 4, 5, 3, 1] },
  minor: { scale: [0, 2, 3, 5, 7, 8, 10], penta: [0, 3, 5, 7, 10], chords: [0, 5, 2, 6, 3] },
};
export const NOTE_COUNT = 11;

// Two families: held sounds (oscillators that sustain) and struck sounds (partials that ring and fade).
// partials: [frequency ratio, level, decay in seconds]
export const INSTRUMENTS = {
  synth: { name: 'Synth', waves: ['sawtooth', 'triangle'], mix: [0.3, 0.6], spread: 0, vibrato: 0, attack: 0.012, release: 0.09, cutoff: 400, pad: { attack: 0.06, release: 0.12, level: 0.09, from: 500, to: 1500, cents: [-7, 7] } },
  piano: { name: 'Piano', partials: [[1, 1, 1.3], [2.001, 0.5, 0.9], [3.004, 0.28, 0.6], [4.01, 0.16, 0.4], [5.02, 0.09, 0.25], [7.05, 0.05, 0.12]], damp: 0.1, octave: 0, level: 0.34, chordLevel: 0.2 },
  strings: { name: 'Strings', waves: ['sawtooth', 'sawtooth'], mix: [0.65, 0.65], spread: 9, vibrato: 9, attack: 0.09, release: 0.16, cutoff: 700, pad: { attack: 0.28, release: 0.3, level: 0.075, from: 900, to: 2200, cents: [-11, 0, 10] } },
  // Melody two octaves down; chords become the root and its octave.
  bass: { name: 'Bass', partials: [[1, 1, 1.5], [2, 0.6, 0.8], [3, 0.34, 0.45], [4, 0.16, 0.25], [6, 0.07, 0.1]], damp: 0.06, octave: -24, level: 0.5, chordLevel: 0.36, voicing: c => [c.root + 24, c.root + 36] },
  // A modelled string through a modelled amp (guitar.js). Chords are power chords, kept in a guitar's low range.
  guitar: { name: 'Guitar', string: true, damp: 0.035, level: 1, chordLevel: 0.6, voicing: c => { const r = c.root < 40 ? c.root + 12 : c.root; return [r, r + 7, r + 12]; } },
  // Built per note by the Voice method named in 'make'.
  acid: { name: 'Acid', make: 'acid', damp: 0.05, octave: -12, level: 0.3, chordLevel: 0.13 },
  wobble: { name: 'Wobble', make: 'wobble', damp: 0.04, octave: -24, level: 0.34, chordLevel: 0.34, voicing: c => [c.root, c.root + 12] },
};
// Each style is a 16-step bar and the tempo it is known for.
export const STYLES = {
  groove: { name: 'Groove', tempo: 96 },
  techno: { name: 'Techno', tempo: 130 },
  dubstep: { name: 'Dubstep', tempo: 140 },
};
const CRUNCH = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(3.2 * (i / 512 - 1)));
export const KEYS = NAMES;
const hz = m => 440 * 2 ** ((m - 69) / 12);

export function melody(key, mode) {
  const s = MODES[mode].penta;
  return Array.from({ length: NOTE_COUNT }, (_, i) => {
    const midi = 60 + key + s[i % 5] + 12 * Math.floor(i / 5);
    return { midi, name: NAMES[midi % 12], root: i % 5 === 0 };
  });
}
export function chords(key, mode) {
  const { scale, chords } = MODES[mode];
  return chords.map(d => {
    const iv = [0, 2, 4].map(k => scale[(d + k) % 7] + 12 * Math.floor((d + k) / 7));
    const minor = iv[1] - iv[0] === 3;
    // Keep every voicing inside one octave so chord changes move smoothly.
    return { name: NAMES[(key + iv[0]) % 12] + (minor ? 'm' : ''), root: 36 + (key + iv[0]) % 12,
      notes: iv.map(n => 53 + ((key + n - 53) % 12 + 12) % 12) };
  });
}

export class Synth {
  constructor() {
    const c = this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = c.createGain(); this.master.gain.value = 0.7;
    const limit = c.createDynamicsCompressor();
    this.tap = c.createMediaStreamDestination();
    this.meter = c.createAnalyser(); this.meter.fftSize = 1024;
    this.master.connect(limit); limit.connect(c.destination); limit.connect(this.tap); limit.connect(this.meter);

    const room = c.createConvolver(), len = c.sampleRate * 2.2, ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
    room.buffer = ir;
    this.wet = c.createGain(); this.wet.gain.value = 0.3; this.wet.connect(room); room.connect(this.master);

    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const nd = this.noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // Played sounds pass through one bus, so a heavy kick can duck them (the techno 'pump').
    this.bus = c.createGain();
    // A build-up thins them out with this filter, and the gate gives the breath of silence before the drop.
    this.sweep = c.createBiquadFilter(); this.sweep.type = 'highpass'; this.sweep.frequency.value = 20;
    this.gate = c.createGain(); this.bus.connect(this.sweep).connect(this.gate); this.gate.connect(this.master); this.gate.connect(this.wet);
    this.rise = null; this.downbeat = 0; this.hot = -1; // hot: the drums play harder until this step
    this.style = 'groove'; this.robot = null; this.tonic = () => null;
    this.live = new Voice(this, 1);
    this.tempo = 96; this.beat = false; this.looping = false; this.step = 0; this.timer = null;
    this.events = []; // { t, type } for the visuals
    this.onStep = null; this.loopChord = () => null; this.loopBass = () => false;
  }
  setVolume(v) { this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }

  setBeat(on) { if (!on) { this.endRise(this.ctx.currentTime); this.hot = -1; } this.beat = on; this.run(); }

  // Build-up: tension grows for two bars, then holds until release() asks for the drop.
  build() {
    if (this.rise) return;
    const before = this.beat; this.beat = true; this.run();
    const c = this.ctx, t = c.currentTime, chord = this.live.chord ?? this.loopChord() ?? this.tonic();
    const wind = c.createBufferSource(), band = c.createBiquadFilter(), tone = c.createOscillator(), soft = c.createBiquadFilter(), out = c.createGain(), hum = c.createGain();
    wind.buffer = this.noise; wind.loop = true; band.type = 'bandpass'; band.Q.value = 1.4; band.frequency.value = 400;
    tone.type = 'sawtooth'; tone.frequency.value = hz((chord?.root ?? 36) + 24); soft.type = 'lowpass'; soft.frequency.value = 700; hum.gain.value = 0.25;
    out.gain.value = 0; wind.connect(band).connect(out); tone.connect(soft).connect(hum).connect(out); out.connect(this.master); out.connect(this.wet);
    wind.start(t); tone.start(t);
    this.rise = { start: this.step, before, root: (chord?.root ?? 36) + 24, wind, band, tone, soft, out, dropAt: null };
  }
  // Returns true if a drop is coming. A very short build is simply called off.
  release() {
    const r = this.rise; if (!r || r.dropAt !== null) return false;
    if (this.step - r.start < 4) { this.endRise(this.ctx.currentTime); if (!r.before) this.setBeat(false); return false; }
    const grid = this.looping ? 16 : 4; // loops keep their bars, so the drop waits for the next one
    r.dropAt = this.downbeat + Math.ceil((this.step + 2 - this.downbeat) / grid) * grid;
    return true;
  }
  tension() { return this.rise ? Math.min(1, Math.max(0, (this.position() - this.rise.start) / 32)) : 0; }
  hush(t) { const r = this.rise; if (r.quiet) return; r.quiet = true; r.out.gain.setTargetAtTime(0, t, 0.008); r.wind.stop(t + 0.1); r.tone.stop(t + 0.1); setTimeout(() => r.out.disconnect(), 1500); }
  endRise(t) {
    if (!this.rise) return;
    this.hush(t); this.rise = null;
    this.gate.gain.setTargetAtTime(1, t, 0.003); this.sweep.frequency.setTargetAtTime(20, t, 0.004);
  }
  playRise(step, t) {
    const r = this.rise, u = Math.min(1, (step - r.start) / 32), beat = (step - this.downbeat) % 4 === 0, gap = 15 / this.tempo;
    if (r.dropAt !== null && step >= r.dropAt - 2) { this.hush(t); this.gate.gain.setTargetAtTime(0, t, 0.008); return; }
    r.out.gain.setTargetAtTime(0.03 + 0.2 * u * u, t, gap);
    r.band.frequency.setTargetAtTime(400 * 18 ** u, t, gap); r.soft.frequency.setTargetAtTime(700 * 8 ** u, t, gap);
    r.tone.frequency.setTargetAtTime(hz(r.root + 24 * u), t, gap);
    this.sweep.frequency.setTargetAtTime(20 * 35 ** u, t, gap);
    if (beat && u < 0.5) this.kick(t, 170, 47, 0.75, 0.1);
    const every = u < 0.25 ? 4 : u < 0.5 ? 2 : 1; // the roll doubles its speed as it goes
    if ((step - this.downbeat) % every === 0) this.roll(t, u);
    if (u >= 0.8) this.roll(t + gap / 2, u);
  }
  roll(t, u) {
    this.events.push({ t, type: 'roll' });
    this.hit(t, 1500 + 1500 * u, 0.12 + 0.2 * u, 0.035);
    const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 180 + 220 * u;
    o.connect(this.shot(t, 0.1 + 0.12 * u, 0.03, 0.2)); o.start(t); o.stop(t + 0.2);
  }
  land(step, t) {
    this.endRise(t); this.downbeat = step; this.hot = step + 128;
    this.events.push({ t, type: 'drop' }); this.duck(t, 0.3, 0.08);
    const c = this.ctx, late = t + 0.09, o = c.createOscillator(), swell = c.createGain(); // the boom blooms just behind the kick
    o.frequency.setValueAtTime(80, late); o.frequency.exponentialRampToValueAtTime(32, late + 0.5);
    swell.gain.setValueAtTime(0, late); swell.gain.linearRampToValueAtTime(1, late + 0.05);
    o.connect(swell).connect(this.shot(late, 0.4, 0.4, 2)); o.start(late); o.stop(late + 2);
    const n = c.createBufferSource(), f = c.createBiquadFilter(), g = this.shot(t, 0.17, 0.5, 2.5);
    n.buffer = this.noise; n.loop = true; f.type = 'highpass'; f.frequency.value = 4500; n.connect(f).connect(g); g.connect(this.wet); n.start(t); n.stop(t + 2.5);
  }

  // One clock drives the drums and the loops. It runs while either needs it.
  run() {
    const need = this.beat || this.looping;
    if (!need) { clearInterval(this.timer); this.timer = null; return; }
    if (this.timer) return;
    this.step = 0; this.downbeat = 0; this.hot = -1; this.next = this.ctx.currentTime + 0.05;
    this.timer = setInterval(() => {
      const now = this.ctx.currentTime;
      if (this.next < now - 0.2) this.next = now + 0.05; // after a stall, carry on from here
      while (this.next < now + 0.12) {
        this.onStep?.(this.step, this.next);
        if (this.rise?.dropAt === this.step) this.land(this.step, this.next);
        const at = this.step - this.downbeat;
        if (this.rise) this.playRise(this.step, this.next);
        else if (this.beat) this.playStep(((at % 16) + 16) % 16, this.next, Math.floor(at / 16), this.step < this.hot);
        this.step++; this.next += 15 / this.tempo;
      }
    }, 25);
  }
  // Where the clock is now, in 16th notes.
  position() { return this.step - (this.next - this.ctx.currentTime) / (15 / this.tempo); }

  // The automatic bass line steps aside while someone is playing bass chords.
  bassTaken() {
    const low = this.live.id === 'bass' || this.live.id === 'wobble';
    return (low && !!this.live.chord) || (this.live.id === 'wobble' && this.live.sounding) || this.loopBass();
  }
  duck(t, depth, recover) {
    this.bus.gain.setTargetAtTime(depth, t, 0.004); this.bus.gain.setTargetAtTime(1, t + 0.05, recover);
  }
  playTechno(s, t, hot) {
    const beat = 60 / this.tempo;
    if (s % 4 === 0) { this.kick(t, 190, 47, 0.95, 0.12); this.duck(t, 0.25, beat * 0.22); }
    if (s === 4 || s === 12) this.clap(t);
    if (s % 4 === 2) this.hit(t, 7500, hot ? 0.3 : 0.2, hot ? 0.1 : 0.06);
    else this.hit(t, 9500, s % 2 ? 0.05 : 0.08, 0.015);
    const chord = this.live.chord ?? this.loopChord() ?? this.tonic();
    if (chord && !this.bassTaken() && s % 4 >= 2) {
      const v = this.robot ??= new Voice(this, 0.8), up = s === 7 || s === 14 ? 12 : 0;
      v.release(v.acid([chord.root + up], t, 0.3, s % 8 === 3 ? 0.5 : 0.2), t + beat * 0.2, 0.02);
    }
  }
  playDubstep(s, t, bar, hot) {
    const beat = 60 / this.tempo;
    if (s === 0 || (s === 6 && bar % 2) || (s === 10 && !(bar % 2))) { this.kick(t, 210, 42, 1, 0.15); this.duck(t, 0.35, beat * 0.25); }
    if (s === 8) { this.snare(t); this.duck(t, 0.45, beat * 0.25); }
    if ([0, 3, 6, 11, 14].includes(s)) this.hit(t, 9000, s % 2 ? 0.09 : 0.13, 0.02);
    if (s === 15 && bar % 4 === 3) this.hit(t, 6000, 0.2, 0.08);
    const chord = this.live.chord ?? this.loopChord() ?? this.tonic();
    if (chord && !this.bassTaken() && s % 4 === 0) { // a different wobble speed on each beat, over two bars
      const v = this.robot ??= new Voice(this, 0.8), speed = [0.3, 0.3, 0.5, 0.9, 0.1, 0.5, 0.7, 0.9][s / 4 + (bar % 2) * 4];
      v.release(v.wobble(hot ? [chord.root, chord.root + 12] : [chord.root], t, hot ? 0.4 : 0.34, speed), t + beat * 0.94, 0.012);
    }
  }
  snare(t) {
    this.events.push({ t, type: 'snare' });
    this.hit(t, 1500, 0.55, 0.075); this.hit(t, 5000, 0.2, 0.12);
    const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(175, t + 0.06);
    o.connect(this.shot(t, 0.5, 0.06, 0.4)); o.start(t); o.stop(t + 0.4);
  }
  clap(t) { for (const d of [0, 0.011, 0.023]) this.hit(t + d, 1300, d < 0.02 ? 0.16 : 0.3, d < 0.02 ? 0.005 : 0.055); }

  playStep(s, t, bar, hot) {
    if (this.style === 'techno') return this.playTechno(s, t, hot);
    if (this.style === 'dubstep') return this.playDubstep(s, t, bar, hot);
    const chord = this.live.chord ?? this.loopChord();
    if (hot && s % 4 === 0) { this.kick(t, 180, 46, 0.95, 0.12); this.duck(t, 0.4, 15 / this.tempo); }
    else if ([0, 7, 8].includes(s)) this.kick(t);
    if (s === 4 || s === 12) this.hit(t, 1800, 0.35, 0.05);
    if (s % 2 === 0) this.hit(t, 8000, s % 4 ? 0.16 : 0.09, 0.018);
    if (chord && !this.bassTaken() && [0, 3, 6, 10, 14].includes(s)) this.bass(t, chord.root);
  }
  shot(t, level, decay, life) {
    const g = this.ctx.createGain(); g.gain.setValueAtTime(level, t); g.gain.setTargetAtTime(0, t, decay);
    g.connect(this.master); setTimeout(() => g.disconnect(), (t - this.ctx.currentTime + life) * 1000 + 200); return g;
  }
  click(t, strong) {
    const o = this.ctx.createOscillator(); o.frequency.value = strong ? 1600 : 1100;
    o.connect(this.shot(t, 0.2, 0.015, 0.1)); o.start(t); o.stop(t + 0.1);
  }
  kick(t, from = 150, to = 45, level = 0.8, decay = 0.09) {
    this.events.push({ t, type: 'kick' });
    const o = this.ctx.createOscillator(); o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + 0.11);
    o.connect(this.shot(t, level, decay, 0.8)); o.start(t); o.stop(t + 0.8);
  }
  hit(t, freq, level, decay) {
    const n = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(); n.buffer = this.noise; f.type = 'highpass'; f.frequency.value = freq;
    n.connect(f).connect(this.shot(t, level, decay, 0.4)); n.start(t, Math.random() * 0.5); n.stop(t + 0.4);
  }
  bass(t, midi) {
    const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(midi);
    o.connect(this.shot(t, 0.45, 0.13, 0.7)); o.start(t); o.stop(t + 0.7);
  }
}

// One player: a chord pad and a gliding lead. Times may be slightly in the future.
export class Voice {
  constructor(synth, level) {
    const c = this.ctx = synth.ctx; this.synth = synth;
    this.out = c.createGain(); this.out.gain.value = level;
    this.out.connect(synth.bus);
    this.leadGain = c.createGain(); this.leadGain.gain.value = 0;
    this.leadFilter = c.createBiquadFilter(); this.leadFilter.type = 'lowpass'; this.leadFilter.Q.value = 3;
    this.leadMix = [c.createGain(), c.createGain()];
    this.vibrato = c.createOscillator(); this.vibrato.frequency.value = 5.4;
    this.depth = c.createGain(); this.depth.gain.value = 0; this.vibrato.connect(this.depth); this.vibrato.start();
    this.leadOsc = this.leadMix.map(g => {
      const o = c.createOscillator(); this.depth.connect(o.detune);
      o.connect(g).connect(this.leadFilter); o.start(); return o;
    });
    this.leadFilter.connect(this.leadGain).connect(this.out);
    this.pad = null; this.chord = null; this.sounding = false; this.struck = null; this.midi = null;
    this.setInstrument('synth');
  }
  setInstrument(id, t = this.ctx.currentTime) {
    if (id === this.id) return;
    this.setLead(null, false, 0.5, t); // let go of the old sound first
    const chord = this.chord;
    if (chord) this.setChord(null, t);
    this.id = id; const v = this.inst = INSTRUMENTS[id];
    if (v.waves) {
      this.leadOsc.forEach((o, i) => { o.type = v.waves[i]; o.detune.setValueAtTime(i ? v.spread : -v.spread, t); this.leadMix[i].gain.setTargetAtTime(v.mix[i], t, 0.01); });
      this.depth.gain.setValueAtTime(v.vibrato, t);
    }
    if (v.string && !this.amps) {
      this.amps = { lead: guitarAmp(this.ctx, 4, 0.2), chord: guitarAmp(this.ctx, 1.6, 0.2) };
      this.amps.lead.out.connect(this.out); this.amps.chord.out.connect(this.out);
    }
    if (chord) this.setChord(chord, t);
  }
  // One struck note: each partial fades at its own rate, high ones first.
  strike(midi, t, level, bright) {
    const c = this.ctx, v = this.inst, g = c.createGain(), f = hz(midi + v.octave);
    const ring = Math.min(1.8, 2 ** ((64 - midi) / 24)); // low notes ring longer
    g.gain.value = level; g.connect(this.out);
    const osc = [];
    v.partials.forEach(([ratio, amp, decay], i) => {
      if (f * ratio > 16000) return;
      const o = c.createOscillator(), e = c.createGain(), d = decay * ring;
      o.frequency.value = f * ratio;
      e.gain.value = 0; e.gain.setTargetAtTime(amp * (i ? 0.35 + 1.3 * bright : 1), t, 0.0015); e.gain.setTargetAtTime(0, t + 0.008, d);
      o.connect(e).connect(g); o.start(t); o.stop(t + 0.05 + d * 7); osc.push(o);
    });
    osc[0].onended = () => g.disconnect();
    return { g, osc };
  }
  pluck(midi, t, level, amp) {
    const c = this.ctx, src = c.createBufferSource(), g = c.createGain();
    src.buffer = stringBuffer(c, midi); g.gain.value = level * (0.85 + Math.random() * 0.15);
    src.connect(g).connect(amp.in); src.start(t);
    let shake = null;
    if (src.detune && amp === this.amps.lead) { // finger vibrato arrives once a note is held
      shake = c.createGain(); shake.gain.value = 0; shake.gain.setTargetAtTime(16, t + 0.35, 0.25);
      this.vibrato.connect(shake); shake.connect(src.detune);
    }
    src.onended = () => { g.disconnect(); if (shake) { this.vibrato.disconnect(shake); shake.disconnect(); } };
    return { g, osc: [src], base: midi, born: t };
  }
  // Saws through a sharp, squelching filter that snaps shut after each note.
  acid(pitches, t, level, bright) {
    const c = this.ctx, g = c.createGain(), mix = c.createGain(), crunch = c.createWaveShaper();
    const f = [0, 1].map(i => { const b = c.createBiquadFilter(); b.type = 'lowpass'; b.Q.value = i ? 13 : 2; return b; });
    g.gain.value = 0; g.gain.setTargetAtTime(level, t, 0.003); mix.gain.value = 0.35 / Math.sqrt(pitches.length); crunch.curve = CRUNCH;
    mix.connect(f[0]).connect(f[1]).connect(crunch).connect(g).connect(this.out);
    const osc = pitches.map(m => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.connect(mix); o.start(t); return o; });
    osc[0].onended = () => g.disconnect();
    const squelch = (b, at) => f.forEach(x => { x.frequency.cancelScheduledValues(at); x.frequency.setTargetAtTime(700 * 9 ** b, at, 0.004); x.frequency.setTargetAtTime(260 * 3 ** b, at + 0.03, 0.13); });
    squelch(bright, t); let last = bright;
    return { g, osc, shape: b => { last = b; }, glide: (m, at) => { osc[0].frequency.setTargetAtTime(hz(m), at, 0.025); squelch(last, at); } };
  }
  // Distorted bass whose filter opens and closes in time with the beat. bright picks the speed.
  wobble(pitches, t, level, bright) {
    const c = this.ctx, g = c.createGain(), mix = c.createGain(), crunch = c.createWaveShaper(), lfo = c.createOscillator(), depth = c.createGain();
    const f = [5, 1].map(q => { const b = c.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = 480; b.Q.value = q; depth.connect(b.detune); return b; });
    const speed = b => [1, 2, 3, 4, 6][Math.min(4, Math.floor(b * 5))] * this.synth.tempo / 60;
    g.gain.value = 0; g.gain.setTargetAtTime(level, t, 0.004); mix.gain.value = 0.5 / pitches.length; crunch.curve = CRUNCH; crunch.oversample = '2x';
    lfo.frequency.value = speed(bright); depth.gain.value = 2300; lfo.connect(depth); lfo.start(t);
    mix.connect(crunch).connect(f[0]).connect(f[1]).connect(g).connect(this.out);
    const parts = [], add = (type, m, cents, into, amp) => {
      const o = c.createOscillator(), a = c.createGain(); o.type = type; o.frequency.value = hz(m); o.detune.value = cents; a.gain.value = amp;
      o.connect(a).connect(into); o.start(t); parts.push(o);
    };
    for (const m of pitches) { add('sawtooth', m, -9, mix, 0.6); add('sawtooth', m, 9, mix, 0.6); add('square', m, 0, mix, 0.4); }
    add('sine', pitches[0], 0, g, 0.75); // steady sub underneath
    parts[0].onended = () => g.disconnect();
    let now = speed(bright);
    return { g, osc: [...parts, lfo],
      shape: (b, at) => { const s = speed(b); if (s !== now) { now = s; lfo.frequency.setValueAtTime(s, at); } },
      glide: (m, at) => parts.forEach(o => o.frequency.setTargetAtTime(hz(m), at, 0.03)) };
  }
  release(note, t, fade) {
    note.g.gain.setTargetAtTime(0, t, fade);
    note.osc.forEach(o => o.stop(t + fade * 8));
  }
  damp(note, t) { this.release(note, t, this.inst.damp); }
  setChord(chord, t = this.ctx.currentTime) {
    const c = this.ctx;
    this.chord = chord;
    if (this.pad) {
      const old = this.pad; this.pad = null;
      if (Array.isArray(old)) old.forEach(n => this.damp(n, t));
      else {
        old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0, t, this.inst.pad.release);
        old.osc.forEach(o => o.stop(t + 2));
        old.osc[0].onended = () => old.g.disconnect();
      }
    }
    if (!chord) return;
    const pitches = this.inst.voicing?.(chord) ?? [chord.root + 12, ...[...chord.notes].sort((a, b) => a - b)];
    if (this.inst.make) { this.pad = [this[this.inst.make](pitches, t, this.inst.chordLevel, 0.35)]; return; }
    if (this.inst.string) { // strummed
      this.pad = pitches.map((m, i) => this.pluck(m, t + i * 0.016, this.inst.chordLevel, this.amps.chord));
      return;
    }
    if (this.inst.partials) { // gently rolled, low to high
      this.pad = pitches.map((m, i) => this.strike(m, t + i * 0.012, this.inst.chordLevel, 0.4));
      return;
    }
    const p = this.inst.pad;
    const g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(p.from, t); f.frequency.setTargetAtTime(p.to, t, 0.3);
    g.gain.value = 0; g.gain.setTargetAtTime(p.level, t, p.attack);
    f.connect(g).connect(this.out);
    const osc = [];
    for (const m of pitches) for (const cents of p.cents) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = cents;
      o.connect(f); o.start(t); osc.push(o);
    }
    this.pad = { g, osc };
  }
  setLead(midi, on, brightness, t = this.ctx.currentTime, again = false) {
    const attack = on && !this.sounding, v = this.inst;
    if (v?.make) {
      const note = this.struck;
      if (on && midi != null) {
        if (!note || attack || again) { if (note) this.damp(note, t); this.struck = this[v.make]([midi + v.octave], t, v.level, brightness); }
        else { note.shape(brightness, t); if (midi !== this.midi) note.glide(midi + v.octave, t); }
      } else if (note) { this.damp(note, t); this.struck = null; }
      this.midi = midi; this.sounding = on;
      return;
    }
    if (v?.partials || v?.string) {
      if (v.string) this.amps.lead.tone.setTargetAtTime(1900 * 2.6 ** brightness, t, 0.04);
      const old = this.struck;
      if (v.string && old && on && !attack && !again && midi !== this.midi && Math.abs(midi - old.base) <= 5 && t - old.born < 1.5) {
        old.osc[0].playbackRate.setTargetAtTime(2 ** ((midi - old.base) / 12), t, 0.022); // slide along the string
      } else if (on && midi != null && (attack || again || midi !== this.midi)) {
        if (this.struck) this.damp(this.struck, t);
        this.struck = v.string ? this.pluck(midi, t, v.level, this.amps.lead) : this.strike(midi, t, v.level, brightness);
      } else if (!on && this.struck) { this.damp(this.struck, t); this.struck = null; }
      this.midi = midi; this.sounding = on;
      return;
    }
    if (!v) return;
    if (midi != null) for (const o of this.leadOsc) {
      if (attack) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(hz(midi), t); }
      else o.frequency.setTargetAtTime(hz(midi), t, 0.018);
    }
    this.leadFilter.frequency.setTargetAtTime(v.cutoff * 14 ** brightness, t, 0.04);
    const gain = this.leadGain.gain, play = at => gain.setTargetAtTime(0.3, at, v.attack);
    if (on !== this.sounding) { gain.cancelScheduledValues(t); on ? play(t) : gain.setTargetAtTime(0, t, v.release); }
    else if (on && again) { gain.setTargetAtTime(0, t, 0.008); play(t + 0.03); }
    this.sounding = on;
  }
  dispose() {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.05);
    this.setChord(null); this.setLead(null, false, 0.5); this.vibrato.stop(t + 1); this.leadOsc.forEach(o => o.stop(t + 1));
    setTimeout(() => this.out.disconnect(), 1200);
  }
}
