// Records what the hands play (not the audio) into 16th-note cells, so loops land in time
// and follow later key and tempo changes. Sung layers are the exception: they hold real audio.
// Each recording adds one layer.
import { Voice } from './audio.js';
import { SungVoice } from './voice.js';
export const MAX_LAYERS = 6;
const mod = (a, n) => ((a % n) + n) % n;

export class Looper {
  constructor(synth, music, mic) {
    this.mic = mic; mic.onSamples = (frame, data) => { for (const l of this.layers) if (l.sung) l.voice.write(frame, data); this.releaseMic(); };
    this.synth = synth; this.music = music; // music() returns the current { notes, chordSet }
    this.layers = []; this.rec = null; this.bars = 4; this.wasPlaying = false;
    synth.onStep = (step, t) => this.step(step, t);
  }
  // 'waiting' (count-in), 'recording', or null
  phase() {
    if (!this.rec) return null;
    const pos = this.synth.position();
    if (pos >= this.rec.end - 0.5) { this.rec = null; return null; }
    return pos < this.rec.start ? 'waiting' : 'recording';
  }
  beatsLeft() { return this.rec ? Math.ceil(((this.phase() === 'waiting' ? this.rec.start : this.rec.end) - this.synth.position()) / 4) : 0; }
  progress() { return this.layers.length ? mod(this.synth.position() - this.origin, this.length) / this.length : 0; }

  // Sung layers cannot follow a tempo change, so the tempo is fixed while one exists.
  hasSung() { return this.layers.some(l => l.sung); }
  releaseMic() { if (!this.layers.some(l => l.sung && !l.voice.full)) this.mic.close(); }

  record(sung = false) {
    if (this.phase() || this.layers.length >= MAX_LAYERS) return;
    this.synth.looping = true; this.synth.run();
    const zero = this.synth.downbeat, start = zero + Math.ceil((this.synth.position() + 8 - zero) / 16) * 16; // next bar, at least two beats away
    if (!this.layers.length) { this.origin = start; this.length = this.bars * 16; }
    this.rec = { start, end: start + this.length, cells: [], sung, voice: sung ? new SungVoice(this.synth, this.length) : new Voice(this.synth, 0.8), chord: 0, prev: null };
    this.layers.push(this.rec);
  }
  undo() {
    const layer = this.layers.pop();
    if (!layer) return;
    if (layer === this.rec) this.rec = null;
    layer.voice.dispose(); this.releaseMic();
    if (!this.layers.length) { this.synth.looping = false; this.synth.run(); }
  }
  clear() { while (this.layers.length) this.undo(); }
  retune() { for (const l of this.layers) l.chord = -1; }

  // Called every video frame with the live performance.
  capture(st) {
    const attack = st.playing && !this.wasPlaying;
    this.wasPlaying = st.playing;
    if (!this.phase() || this.rec.sung) return;
    const k = Math.round(this.synth.position()), r = this.rec;
    if (k < r.start || k >= r.end) return;
    const cell = r.cells[mod(k - this.origin, this.length)] ??= { chord: 0, note: -1, on: false, bright: 0.5, attack: false, sound: st.sound };
    cell.chord = st.chord; cell.sound = st.sound;
    if (st.playing) { cell.on = true; cell.note = st.note; cell.bright = st.brightness; cell.attack ||= attack; }
  }
  // Called by the transport slightly ahead of each 16th note.
  step(step, t) {
    if (this.rec && this.layers.length === 1 && !this.synth.beat && step % 4 === 0 && step < this.rec.end) this.synth.click(t, (step - this.synth.downbeat) % 16 === 0);
    const { notes, chordSet } = this.music();
    this.layers.forEach((l, n) => {
      if (l.sung) {
        const k = mod(step - l.start, this.length);
        if (step === l.start) l.voice.begin(t, 15 / this.synth.tempo, this.mic.delay());
        else if (step >= l.end && k % (this.length / 2) === 0) l.voice.play(k ? 1 : 0, t);
        return;
      }
      if (step < l.end) return;
      const before = l.prev, cell = l.prev = l.cells[mod(step - this.origin, this.length)] ?? before;
      if (!cell) return;
      l.voice.setInstrument(cell.sound, t);
      if (cell.chord !== l.chord) { l.chord = cell.chord; l.voice.setChord(chordSet[cell.chord - 1] ?? null, t); }
      l.voice.setLead(notes[cell.note]?.midi, cell.on, cell.bright, t, cell.attack);
      if (cell.on && (cell.attack || !before?.on || before.note !== cell.note)) this.synth.events.push({ t, type: 'note', note: cell.note, x: cell.bright, layer: n });
    });
  }
  // The chord the bass should follow when no live chord is held.
  bassChord() {
    for (let i = this.layers.length - 1; i >= 0; i--) if (this.layers[i].chord > 0) return this.music().chordSet[this.layers[i].chord - 1];
    return null;
  }
}
