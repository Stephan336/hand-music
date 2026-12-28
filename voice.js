// Microphone input and sung loop layers. The microphone is only open while a layer needs it.
const OVERLAP = 0.006; // seconds of crossfade at each join

export class Mic {
  constructor(ctx) { this.ctx = ctx; this.onSamples = null; this.deviceId = ''; this.level = 0; }
  async open() {
    if (this.stream) return;
    // Voice-call processing is off: it would mangle singing and later a guitar.
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, ...(this.deviceId && { deviceId: { exact: this.deviceId } }) };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    try { await (this.loaded ??= this.ctx.audioWorklet.addModule('mic-worklet.js')); }
    catch (e) { this.loaded = null; stream.getTracks().forEach(t => t.stop()); throw e; }
    this.stream = stream;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.node = new AudioWorkletNode(this.ctx, 'mic-tap', { channelCount: 1, channelCountMode: 'explicit' });
    this.mute = this.ctx.createGain(); this.mute.gain.value = 0; // keeps it running without being heard
    this.source.connect(this.node).connect(this.mute).connect(this.ctx.destination);
    this.node.port.onmessage = ({ data: { frame, data } }) => {
      let p = 0; for (const v of data) p = Math.max(p, Math.abs(v));
      this.level = Math.max(p, this.level * 0.85);
      this.onSamples?.(frame, data);
    };
  }
  close() {
    if (!this.stream) return;
    this.stream.getTracks().forEach(t => t.stop());
    this.source.disconnect(); this.node.disconnect(); this.mute.disconnect(); this.node.port.onmessage = null;
    this.stream = null; this.level = 0;
  }
  // You sing to what you hear, which is already late, and the mic adds its own delay. Undo both.
  delay() { return (this.ctx.outputLatency || this.ctx.baseLatency || 0) + (this.stream?.getAudioTracks()[0]?.getSettings().latency ?? 0.01); }
}

// The looper treats this like any other layer's voice.
export class SungVoice {
  constructor(synth, steps) {
    this.ctx = synth.ctx; this.steps = steps; this.playing = new Set(); this.halves = [];
    this.out = this.ctx.createGain(); this.low = this.ctx.createBiquadFilter();
    this.low.type = 'highpass'; this.low.frequency.value = 85;
    this.low.connect(this.out); this.out.connect(synth.master); this.out.connect(synth.wet);
    this.peaks = new Float32Array(steps); this.peak = 0; this.full = false; this.pcm = null;
  }
  // t is when the recording's first beat is played.
  begin(t, stepSeconds, delay) {
    const sr = this.ctx.sampleRate;
    this.first = Math.round((t + delay) * sr);
    this.stepFrames = stepSeconds * sr; this.length = Math.round(this.steps * this.stepFrames);
    this.pcm = new Float32Array(this.length + Math.ceil(OVERLAP * sr));
  }
  write(frame, data) {
    if (!this.pcm || this.full) return;
    for (let i = 0, at = frame - this.first; i < data.length; i++, at++) {
      if (at < 0) continue;
      if (at >= this.pcm.length) { this.full = true; break; }
      const v = this.pcm[at] = data[i], a = Math.abs(v), s = Math.min(this.steps - 1, Math.floor(at / this.stepFrames));
      if (a > this.peaks[s]) this.peaks[s] = a;
      if (a > this.peak) this.peak = a;
    }
  }
  // Each pass plays as two halves, because the very end is still arriving when the first pass starts.
  play(half, t) {
    if (!this.pcm) return;
    const c = this.ctx, sr = c.sampleRate, mid = Math.round(this.length / 2), over = Math.ceil(OVERLAP * sr);
    this.gain ??= this.peak > 0.01 ? Math.min(10, 0.6 / this.peak) : 1; // even out quiet and loud mics
    if (!this.halves[half]) {
      const from = half ? mid : 0, to = (half ? this.length : mid) + over, d = this.pcm.slice(from, to);
      for (let i = 0; i < over; i++) { const u = i / over; d[i] *= u; d[d.length - 1 - i] *= u; }
      const b = c.createBuffer(1, d.length, sr); b.copyToChannel(d, 0); this.halves[half] = b;
    }
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = this.halves[half]; g.gain.value = this.gain; src.connect(g).connect(this.low); src.start(t);
    this.playing.add(src); src.onended = () => { this.playing.delete(src); g.disconnect(); };
  }
  dispose() {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.04); this.full = true;
    for (const s of this.playing) s.stop(t + 0.4);
    setTimeout(() => this.out.disconnect(), 1000);
  }
}
