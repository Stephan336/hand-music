// A hands-on walkthrough: each step shows a gesture, waits until it really happens, then moves on.
const CHORD = '#ffc83d', LEAD = '#ff7d5c', PAPER = '#f3efe2';

// A drawn hand. up: which of [thumb, index, middle, ring, pinky] are raised. pinch: 0 to 1.
function pose(up, pinch = 0) {
  const p = [[0, 0], [-0.3, -0.2], [-0.5, -0.45], ...(up[0] ? [[-0.75, -0.65], [-1, -0.85]] : [[-0.45, -0.7], [-0.1, -0.75]])];
  [-0.3, 0, 0.2, 0.4].forEach((x, i) => {
    const b = -1 + Math.abs(i - 1) * 0.05;
    p.push(...(up[i + 1] ? [[x, b], [x, b - 0.4], [x, b - 0.65], [x, b - 0.9]] : [[x, b], [x, b - 0.3], [x, b - 0.05], [x, b + 0.2]]));
  });
  const bend = (i, x, y) => { p[i] = [p[i][0] + (x - p[i][0]) * pinch, p[i][1] + (y - p[i][1]) * pinch]; };
  if (pinch) { bend(3, -0.62, -0.95); bend(4, -0.55, -1.3); bend(6, -0.35, -1.35); bend(7, -0.45, -1.45); bend(8, -0.55, -1.35); }
  return p;
}
const count = n => [n === 5, n > 0, n > 1, n > 2, n > 3];
const FIST = pose(count(0)), OPEN = [true, true, true, true, true];
const wave = t => (1 - Math.cos(t * 2.6)) / 2;

// holding(name, condition, ms) gives 0 to 1 as a gesture is held. A step is finished at 1.
const STEPS = [
  { side: 'left', title: 'Play a chord', text: 'On the left side, hold up two fingers.',
    show: () => ({ left: pose(count(2)) }), check: (st, m) => m.holding(st.chord === 2, 500) },
  { side: 'left', title: 'Change the chord', text: 'Try other numbers of fingers, from 1 to 5. Each one is a different chord.',
    show: t => ({ left: pose(count([1, 3, 4, 5][Math.floor(t / 0.9) % 4])) }),
    check: (st, m) => { if (st.chord && st.chord !== 2) m.seen.add(st.chord); return m.seen.size / 2; } },
  { side: 'left', title: 'Stop the chord', text: 'Make a fist with your left hand.',
    show: () => ({ left: FIST }), check: (st, m) => m.holding(st.left?.fist && !st.chord, 300) },
  { side: 'right', title: 'Play a note', text: 'On the right side, pinch your thumb and index finger together and hold.',
    show: t => ({ right: pose(OPEN, wave(t)) }), check: (st, m) => m.holding(st.playing, 500) },
  { side: 'right', title: 'Play a melody', text: 'Keep pinching and move your hand up and down.',
    show: t => ({ right: pose(OPEN, 1), lift: wave(t) - 0.5 }),
    check: (st, m) => { if (st.playing) m.seen.add(st.note); return m.seen.size ? (Math.max(...m.seen) - Math.min(...m.seen)) / 4 : 0; } },
  { side: 'both', title: 'Start the drums', text: 'Cross your wrists in front of you to make an X. The same move stops them.',
    show: t => ({ left: pose(OPEN), right: pose(OPEN), spread: 1 - 1.9 * wave(t) }), check: (st, m) => st.toggleBeat ? 1 : 0 },
  { side: 'both', title: 'Build up and drop', text: 'Clench both fists and hold while the tension builds. Then throw your hands open.',
    show: t => t % 3.2 < 2.2 ? { left: FIST, right: FIST } : { left: pose(OPEN), right: pose(OPEN), lift: 0.6 },
    check: (st, m) => st.drop ? 1 : m.holding(st.building, 2500) * 0.9 },
  { side: 'right', title: 'Switch instrument', text: 'Hold a peace sign on the right side, then move it up or down to choose.',
    show: t => ({ right: pose(count(2)), lift: wave(t) - 0.5 }), check: (st, m) => { if (st.pick !== null) m.seen.add(st.pick); return m.seen.size / 2; } },
  { side: 'both', title: 'Go on stage', text: 'Open both hands and raise them high. Do it again later to change the camera angle.',
    show: t => ({ left: pose(OPEN), right: pose(OPEN), lift: wave(t) }), check: (st, m) => st.nextView ? 1 : 0 },
  { side: 'right', title: 'Record a loop', text: 'Hold a fist on the right side only, for one second.',
    show: t => m => m.looper.phase() ? { left: pose(count([1, 3, 4][Math.floor(t / 1.2) % 3])), right: pose(OPEN, wave(t)) } : { right: FIST },
    enter: m => { m.layers = m.looper.layers.length; m.bars = m.looper.bars; m.looper.bars = 2; }, // short, to keep it moving
    leave: m => { m.looper.bars = m.bars; },
    check: (st, m) => {
      const phase = m.looper.phase();
      m.say(phase === 'waiting' ? 'Get ready. Recording starts after the countdown.' : phase ? 'Recording. Play some chords and notes.' : null);
      if (phase) { m.recorded = true; return phase === 'waiting' ? 0 : Math.min(0.98, 1 - m.looper.beatsLeft() * 4 / m.looper.length); }
      if (m.recorded && m.looper.layers.length > m.layers) return 1;
      m.recorded = false;
      return m.holding(st.right?.fist && !st.left?.fist, 1050) * 0.95;
    } },
];

export class Tutorial {
  constructor(root, focus, bones, looper) {
    Object.assign(this, { root, focus, bones, looper, index: -1 });
    this.el = name => root.querySelector(`[data-t="${name}"]`);
    this.canvas = root.querySelector('canvas'); this.g = this.canvas.getContext('2d');
    this.calm = matchMedia('(prefers-reduced-motion: reduce)');
    this.el('skip').onclick = () => this.go(this.index + 1);
    this.el('end').onclick = () => this.stop();
  }
  get active() { return this.index >= 0; }
  start() { this.root.hidden = false; this.go(0); }
  stop() { STEPS[this.index]?.leave?.(this); this.index = -1; this.root.hidden = true; this.focus.hidden = true; }

  go(i) {
    STEPS[this.index]?.leave?.(this);
    this.index = i; this.seen = new Set(); this.since = null; this.doneAt = null; this.recorded = false; this.began = performance.now();
    const step = STEPS[i], last = !step;
    this.el('count').textContent = last ? 'All done' : `Step ${i + 1} of ${STEPS.length}`;
    this.el('title').textContent = last ? 'You can play' : step.title;
    this.message = null; this.el('text').textContent = last ? 'Whatever you started is still going, so play along with it. To sing into a loop, put on headphones and press V.' : step.text;
    this.el('skip').hidden = last; this.el('end').textContent = last ? 'Keep playing' : 'End tutorial';
    this.canvas.hidden = last; this.el('meter').hidden = last; this.root.classList.remove('done');
    this.focus.hidden = last || step.side === 'both'; this.focus.className = step?.side ?? '';
    step?.enter?.(this);
  }
  say(text) {
    if (text === this.message) return;
    this.message = text; this.el('text').textContent = text ?? STEPS[this.index].text;
  }
  holding(on, ms) {
    if (!on) { this.since = null; return 0; }
    this.since ??= this.now;
    return Math.min(1, (this.now - this.since) / ms);
  }
  // Called every video frame with the live performance.
  update(st, now) {
    const step = STEPS[this.index];
    if (!step) return;
    this.now = now;
    if (this.doneAt === null) {
      const p = Math.min(1, step.check(st, this) || 0);
      this.el('fill').style.width = p * 100 + '%';
      if (p >= 1) { this.doneAt = now; this.root.classList.add('done'); this.el('text').textContent = 'Nice, that’s it.'; }
    } else if (now - this.doneAt > 1200) return this.go(this.index + 1);
    this.draw(step);
  }
  draw(step) {
    const { canvas, g } = this, r = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
    let scene = step.show(this.calm.matches ? 1.2 : (performance.now() - this.began) / 1000);
    if (typeof scene === 'function') scene = scene(this);
    const two = scene.left && scene.right, size = two ? 27 : 42;
    for (const [side, color] of [['left', CHORD], ['right', LEAD]]) {
      const hand = scene[side];
      if (!hand) continue;
      const cx = two ? w * (0.5 + (side === 'left' ? -0.23 : 0.23) * (scene.spread ?? 1)) : w / 2, cy = h * 0.5 + size * 0.95 - (scene.lift ?? 0) * 22;
      const at = ([x, y]) => [cx + (side === 'left' ? -x : x) * size, cy + y * size]; // thumbs point inward
      g.strokeStyle = color; g.lineWidth = two ? 3 : 4; g.lineCap = 'round'; g.beginPath();
      for (const [a, b] of this.bones) { g.moveTo(...at(hand[a])); g.lineTo(...at(hand[b])); }
      g.stroke(); g.fillStyle = PAPER;
      for (const p of hand) { g.beginPath(); g.arc(...at(p), two ? 2 : 3, 0, 7); g.fill(); }
    }
  }
}
