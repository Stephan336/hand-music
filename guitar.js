// A plucked steel string (Karplus-Strong: a wave circling a delay line, losing highs each lap)
// and a tube-style amp with a speaker cabinet. The string supplies pick attack and decay;
// the amp squashes it into sustain.
const SECONDS = 7, cache = new Map();

export function stringBuffer(ctx, midi) {
  const id = ctx.sampleRate + ':' + midi;
  if (cache.has(id)) return cache.get(id);
  const sr = ctx.sampleRate, f = 440 * 2 ** ((midi - 69) / 12), len = Math.floor(sr * SECONDS);
  const buffer = ctx.createBuffer(1, len, sr), out = buffer.getChannelData(0);
  const soft = Math.min(0.25, 0.2 * (110 / f) ** 0.6);           // highs lost per lap
  const keep = 10 ** (-3 / (f * Math.max(3.5, 9 * Math.sqrt(110 / f)))); // overall loss per lap
  // Lap length, minus the delay the filters add, split into whole samples and an all-pass fraction.
  const lap = sr / f - soft / (1 - soft);
  const N = Math.floor(lap - 0.3), frac = lap - N, ap = (1 - frac) / (1 + frac);

  // Pluck: harmonics of a string picked near the bridge, plus a little pick scrape.
  const line = new Float32Array(N), top = Math.min(45, Math.floor(sr * 0.42 / f));
  for (let i = 0; i < N; i++) {
    let v = 0;
    for (let h = 1; h <= top; h++) v += Math.sin(h * Math.PI * 0.13) / h ** 0.85 * Math.sin(2 * Math.PI * h * i / N);
    line[i] = v + (Math.random() - 0.5) * 0.5;
  }
  let p = 0, low = 0, x1 = 0, y1 = 0;
  for (let i = 0; i < len; i++) {
    const x = line[p]; out[i] = x;
    low = (1 - soft) * x + soft * low;
    const y = ap * low + x1 - ap * y1; x1 = low; y1 = y;
    line[p] = y * keep; p = (p + 1) % N;
  }
  // Pickup: hears the string at one spot, which hollows out certain harmonics.
  const d = Math.max(1, Math.round(sr / f * 0.17));
  for (let i = len - 1; i >= d; i--) out[i] -= 0.85 * out[i - d];
  let peak = 0; for (let i = 0; i < sr * 0.1; i++) peak = Math.max(peak, Math.abs(out[i]));
  const fade = sr * 0.3;
  for (let i = 0; i < len; i++) out[i] *= Math.min(1, i / 24, (len - i) / fade) / peak;
  cache.set(id, buffer);
  return buffer;
}

const curve = (k, bias) => Float32Array.from({ length: 4097 }, (_, i) => Math.tanh(k * (i / 2048 - 1) + bias) - Math.tanh(bias));
const PREAMP = curve(9, 0.25), POWER = curve(2.2, 0);

export function guitarAmp(ctx, drive, level) {
  const filter = (type, freq, q = 0.7, gain = 0) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.gain.value = gain; return f; };
  const shape = c => { const s = ctx.createWaveShaper(); s.curve = c; s.oversample = '4x'; return s; };
  const gain = v => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const input = gain(drive), tone = filter('lowpass', 3800), out = gain(level);
  [input,
    filter('highpass', 130), filter('peaking', 800, 0.8, 5), shape(PREAMP),      // tighten lows, push mids, clip
    filter('highpass', 60), filter('lowpass', 6500), shape(POWER),               // second, softer stage
    filter('highpass', 95), filter('peaking', 420, 1, -4), filter('peaking', 2500, 1.2, 6), // speaker cabinet
    filter('lowpass', 4600, 0.9), tone, out].reduce((a, b) => a.connect(b));
  return { in: input, tone: tone.frequency, out };
}
