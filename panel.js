// The live panel: the gesture rules as code, with current values, lit while they are true.
const CHORD = '#ffc83d', LEAD = '#ff7d5c';

export class Panel {
  constructor(root, bones) {
    this.bones = bones;
    this.now = root.querySelector('#now');
    this.canvas = root.querySelector('canvas');
    this.g = this.canvas.getContext('2d');
    this.rows = Object.fromEntries([...root.querySelectorAll('[data-row]')].map(el => [el.dataset.row, el]));
  }
  row(name, text, lit) {
    const el = this.rows[name];
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('lit', !!lit);
  }
  update(st, chordName, noteName, beat, loop) {
    const { left, right } = st;
    const title = [chordName ?? 'No chord', st.playing ? noteName : 'No note'].join('  ·  ');
    if (this.now.textContent !== title) this.now.textContent = title;

    this.row('fingers', `fingers = ${left ? (left.fist ? 0 : left.fingers) : 'no hand'}`, left);
    this.row('chord', `chord = ${chordName ?? 'off'}`, chordName);
    const pinch = !right ? 'no hand' : right.pinch > 5 ? 'fist' : right.pinch.toFixed(2);
    this.row('pinch', `pinch = ${pinch}`, right);
    this.row('play', `if (pinch < ${st.playing ? '0.48' : '0.33'}) play()`, st.playing);
    this.row('note', `note = ${noteName ?? 'none'}`, st.playing);
    this.row('bright', `brightness = ${right ? Math.round(st.brightness * 100) + '%' : 'none'}`, st.playing);
    this.row('fists', 'if (handsCrossed) toggleBeat()', st.crossed);
    this.row('beat', `beat = ${beat ? 'on' : 'off'}`, beat);
    this.row('build', st.building ? 'buildUp()  // open = drop' : 'if (bothFists) buildUp()', st.building);
    this.row('peace', 'if (peaceSign) pickSound()', right?.peace && !st.playing);
    this.row('sound', `sound = ${st.sound}`, st.chord || st.playing);
    this.row('fist', 'if (rightFist) recordLoop()', right?.fist && !left?.fist);
    this.row('loop', `loop = ${loop}`, loop !== 'empty');
    this.drawHands(left, right);
  }
  drawHands(left, right) {
    const { canvas, g } = this, r = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
    [[left, CHORD, 0], [right, LEAD, w / 2]].forEach(([hand, color, x0]) => {
      if (!hand) return;
      const xs = hand.points.map(p => p.x), ys = hand.points.map(p => p.y);
      const x = Math.min(...xs), y = Math.min(...ys), bw = Math.max(...xs) - x, bh = Math.max(...ys) - y;
      const s = Math.min((w / 2 - 28) / Math.max(bw, 1), (h - 20) / Math.max(bh, 1));
      const at = p => [x0 + w / 4 + (p.x - x - bw / 2) * s, h / 2 + (p.y - y - bh / 2) * s];
      g.strokeStyle = color; g.lineWidth = 2; g.beginPath();
      for (const [a, b] of this.bones) { g.moveTo(...at(hand.points[a])); g.lineTo(...at(hand.points[b])); }
      g.stroke(); g.fillStyle = '#f3efe2';
      for (const p of hand.points) { g.beginPath(); g.arc(...at(p), 2, 0, 7); g.fill(); }
    });
  }
}
