// Turns 21 hand landmarks (in screen pixels) into musical signals. No DOM, no audio.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function readHand(p) {
  const wrist = p[0];
  const palm = Math.max(dist(wrist, p[9]), dist(p[5], p[17]), 1);
  const open = (tip, pip) => dist(p[tip], wrist) > dist(p[pip], wrist) * 1.12;
  const index = open(8, 6);
  const others = [open(12, 10), open(16, 14), open(20, 18)];
  const thumb = dist(p[4], p[17]) > dist(p[3], p[17]) * 1.1 && dist(p[4], p[5]) > palm * 0.45;
  const fingers = [thumb, index, ...others].filter(Boolean).length;
  const reaching = dist(p[8], wrist) / palm > 1.15; // false when the index is curled into a fist
  return {
    points: p,
    x: (p[0].x + p[9].x) / 2,
    tip: { x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 },
    fingers,
    peace: index && others[0] && !others[1] && !others[2],
    fist: !index && !others.some(Boolean) && !reaching,
    pinch: reaching || others.some(Boolean) ? dist(p[4], p[8]) / palm : 9,
  };
}

// Smooths raw readings over time and reports only deliberate changes.
export class Performer {
  constructor(noteCount, soundCount) {
    this.noteCount = noteCount; this.soundCount = soundCount;
    this.chord = 0; this.note = -1; this.playing = false; this.brightness = 0.5;
    this.candidate = 0; this.since = 0; this.chordSeen = -1e9; this.leadSeen = -1e9;
    this.fistsSince = null; this.fistsUsed = false;
    this.loopSince = null; this.loopUsed = false;
    this.highSince = null; this.highUsed = false;
    this.peaceSince = null; this.peaceSeen = -1e9; this.pick = null;
  }
  update(hands, width, height, now) {
    let left = null, right = null;
    for (const h of hands) { if (h.x < width / 2) left ??= h; else right ??= h; }

    // Both open hands held high: change the camera angle, once per raise.
    const high = h => h && h.fingers >= 4 && h.pinch > 0.6 && h.points[9].y < height * 0.32;
    let nextView = false;
    const raised = high(left) && high(right);
    if (raised) {
      this.highSince ??= now;
      if (!this.highUsed && now - this.highSince >= 600) { this.highUsed = true; nextView = true; }
    } else { this.highSince = null; this.highUsed = false; }

    // Left side: finger count picks the chord once held for 120 ms.
    if (raised) this.chordSeen = now; // reaching up is not a chord change
    else if (left) {
      this.chordSeen = now;
      const n = left.fist ? 0 : left.fingers;
      if (n !== this.candidate) { this.candidate = n; this.since = now; }
      if (now - this.since >= 120) this.chord = n;
    } else if (now - this.chordSeen > 400) { this.chord = 0; this.candidate = 0; }

    // Right side: pinch to play, height is pitch, sideways is brightness.
    if (right) {
      this.leadSeen = now;
      this.playing = right.pinch < (this.playing ? 0.48 : 0.33);
      const pos = noteAt(right.tip.y, height, this.noteCount);
      if (this.note < 0 || Math.abs(pos - this.note) > 0.62)
        this.note = Math.min(this.noteCount - 1, Math.max(0, Math.round(pos)));
      this.brightness = Math.min(1, Math.max(0, (right.tip.x / width - 0.5) * 2));
    } else if (now - this.leadSeen > 200) { this.playing = false; this.note = -1; }

    // Both fists held: toggle the beat, once per hold.
    let toggleBeat = false;
    if (left?.fist && right?.fist) {
      this.fistsSince ??= now;
      if (!this.fistsUsed && now - this.fistsSince >= 700) { this.fistsUsed = true; toggleBeat = true; }
    } else { this.fistsSince = null; this.fistsUsed = false; }

    // Right fist alone, held for a second: record a loop layer. Opening the hand re-arms it.
    let recordLoop = false;
    if (right?.fist) {
      if (left?.fist) { this.loopSince = null; this.loopUsed = true; }
      this.loopSince ??= now;
      if (!this.loopUsed && now - this.loopSince >= 1000) { this.loopUsed = true; recordLoop = true; }
    } else { this.loopSince = null; this.loopUsed = false; }

    // Peace sign on the right: opens the instrument picker. Hand height chooses, letting go keeps it.
    if (right?.peace && !this.playing) {
      this.peaceSince ??= now; this.peaceSeen = now;
      if (now - this.peaceSince >= 350) {
        const pos = (right.points[9].y / height - PICK_TOP) / (PICK_BOTTOM - PICK_TOP) * (this.soundCount - 1);
        if (this.pick === null || Math.abs(pos - this.pick) > 0.62) this.pick = Math.min(this.soundCount - 1, Math.max(0, Math.round(pos)));
      }
    } else if (now - this.peaceSeen > 150) { this.peaceSince = null; this.pick = null; }

    return { nextView, pick: this.pick, recordLoop, chord: this.chord, note: this.note, playing: this.playing, brightness: this.brightness, toggleBeat, left, right };
  }
}

const TOP = 0.16, BOTTOM = 0.8;
export const noteY = (i, height, count) => height * (BOTTOM - (i / (count - 1)) * (BOTTOM - TOP));
export const noteAt = (y, height, count) => ((BOTTOM - y / height) / (BOTTOM - TOP)) * (count - 1);

// The picker measures the knuckles, not the fingertips, so curling the fingers to let go changes nothing.
const PICK_TOP = 0.25, PICK_BOTTOM = 0.78;
export const pickY = (i, height, count) => height * (PICK_TOP + (i / (count - 1)) * (PICK_BOTTOM - PICK_TOP));
