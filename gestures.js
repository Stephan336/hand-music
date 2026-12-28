// Turns 21 hand landmarks (in screen pixels) into musical signals. No DOM, no audio.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// owner: whose hand it is, 'left' or 'right', if the tracker knows.
export function readHand(p, owner) {
  const wrist = p[0];
  const palm = Math.max(dist(wrist, p[9]), dist(p[5], p[17]), 1);
  const open = (tip, pip) => dist(p[tip], wrist) > dist(p[pip], wrist) * 1.12;
  const index = open(8, 6);
  const others = [open(12, 10), open(16, 14), open(20, 18)];
  const thumb = dist(p[4], p[17]) > dist(p[3], p[17]) * 1.1 && dist(p[4], p[5]) > palm * 0.45;
  const fingers = [thumb, index, ...others].filter(Boolean).length;
  const reaching = dist(p[8], wrist) / palm > 1.15; // false when the index is curled into a fist
  return {
    points: p, owner, palm,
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
    this.crossSince = null; this.crossUsed = false; this.crossSeen = -1e9;
    this.fistsSince = null; this.building = false; this.openSince = null; this.fistSeen = -1e9; this.dropAt = -1e9; this.latched = false;
    this.stopped = { chord: 0, at: -1e9 };
    this.loopSince = null; this.loopUsed = false;
    this.highSince = null; this.highUsed = false;
    this.peaceSince = null; this.peaceSeen = -1e9; this.pick = null;
  }
  update(hands, width, height, now) {
    let left = null, right = null;
    for (const h of hands) { if (h.x < width / 2) left ??= h; else right ??= h; }

    // Hands crossed over each other: toggle the beat, once per cross. The tracker can lose
    // a hand for a moment while they overlap, so a short gap does not end the cross.
    const mine = hands.find(h => h.owner === 'left'), other = hands.find(h => h.owner === 'right');
    if (mine && other && mine.x - other.x > 0.3 * Math.min(mine.palm, other.palm)) { this.crossSeen = now; this.crossSince ??= now; }
    const crossed = now - this.crossSeen < 250;
    let toggleBeat = false;
    if (!crossed) { this.crossSince = null; this.crossUsed = false; }
    else if (!this.crossUsed && this.crossSeen === now && now - this.crossSince >= 250) { this.crossUsed = true; toggleBeat = true; }
    // Crossed hands play nothing new: the chord carries on and the melody rests.
    if (crossed) {
      this.chordSeen = now; this.candidate = this.chord; this.playing = false;
      this.building = false; this.fistsSince = null;
      this.loopSince = null; this.loopUsed = true; this.peaceSince = null; this.pick = null; this.highSince = null;
      return { crossed, toggleBeat, build: false, drop: false, building: false, nextView: false, recordLoop: false, pick: null, chord: this.chord, note: this.note, playing: false, brightness: this.brightness, left, right };
    }

    // Both fists clenched: build up. Opening a hand, or dropping both out of view, is the drop.
    let build = false, drop = false;
    const fists = left?.fist && right?.fist;
    if (left?.fist || right?.fist) this.fistSeen = now;
    if (!this.building) {
      if (!fists) this.fistsSince = null;
      else {
        this.fistsSince ??= now;
        if (now - this.fistsSince >= 300) {
          this.building = build = true; this.openSince = null; this.latched = false;
          if (!this.chord && now - this.stopped.at < 900) this.chord = this.stopped.chord; // one fist closed a little early
        }
      }
    } else {
      const open = [left, right].some(h => h && !h.fist && h.fingers >= 2);
      if (open) this.openSince ??= now; else this.openSince = null;
      if ((open && now - this.openSince >= 60) || now - this.fistSeen > 500) {
        this.building = false; this.fistsSince = null; drop = true; this.dropAt = now; this.latched = true;
      }
    }
    // The open hands of a drop are not a new chord. The old one holds until the left hand shows something else.
    if (this.latched && now - this.dropAt > 500 && (left ? left.fingers < 5 : now - this.dropAt > 1500)) this.latched = false;

    // Both open hands held high: change the camera angle, once per raise.
    const high = h => h && h.fingers >= 4 && h.pinch > 0.6 && h.points[9].y < height * 0.32;
    let nextView = false;
    const raised = high(left) && high(right);
    if (raised) {
      this.highSince ??= now;
      if (now - this.dropAt < 1500) this.highUsed = true; // hands thrown up for a drop
      if (!this.highUsed && now - this.highSince >= 600) { this.highUsed = true; nextView = true; }
    } else { this.highSince = null; this.highUsed = false; }

    // Left side: finger count picks the chord once held for 120 ms.
    if (raised || fists || this.building || this.latched) { this.chordSeen = now; this.candidate = this.chord; this.since = now; } // not a chord change
    else if (left) {
      this.chordSeen = now;
      const n = left.fist ? 0 : left.fingers;
      if (n !== this.candidate) { this.candidate = n; this.since = now; }
      if (now - this.since >= 120) { if (!n && this.chord) this.stopped = { chord: this.chord, at: now }; this.chord = n; }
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

    // Right fist alone, held for a second: record a loop layer. Opening the hand re-arms it.
    let recordLoop = false;
    if (right?.fist) {
      if (left?.fist || this.building) { this.loopSince = null; this.loopUsed = true; }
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

    return { crossed, build, drop, building: this.building, nextView, pick: this.pick, recordLoop, chord: this.chord, note: this.note, playing: this.playing, brightness: this.brightness, toggleBeat, left, right };
  }
}

const TOP = 0.16, BOTTOM = 0.8;
export const noteY = (i, height, count) => height * (BOTTOM - (i / (count - 1)) * (BOTTOM - TOP));
export const noteAt = (y, height, count) => ((BOTTOM - y / height) / (BOTTOM - TOP)) * (count - 1);

// The picker measures the knuckles, not the fingertips, so curling the fingers to let go changes nothing.
const PICK_TOP = 0.25, PICK_BOTTOM = 0.78;
export const pickY = (i, height, count) => height * (PICK_TOP + (i / (count - 1)) * (PICK_BOTTOM - PICK_TOP));
