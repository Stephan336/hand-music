// Runs on the audio thread: hands over microphone samples stamped with their exact position in time.
class MicTap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process([input]) {
    const x = input[0];
    if (this.n === 0) this.frame = currentFrame;
    if (x) this.buf.set(x, this.n); else this.buf.fill(0, this.n, this.n + 128);
    this.n += 128;
    if (this.n === 1024) { this.port.postMessage({ frame: this.frame, data: this.buf.slice() }); this.n = 0; }
    return true;
  }
}
registerProcessor('mic-tap', MicTap);
