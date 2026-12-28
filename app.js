import { readHand, Performer, noteY, pickY } from './gestures.js';
import { Synth, KEYS, INSTRUMENTS, STYLES, NOTE_COUNT, melody, chords } from './audio.js';
import { Looper, MAX_LAYERS } from './looper.js';
import { Mic } from './voice.js';
import { Visuals, chordHue, noteHue } from './visuals.js';
import { Show } from './show.js';
import { Tutorial } from './tutorial.js';
import { Panel } from './panel.js';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const CHORD = '#ffc83d', LEAD = '#ff7d5c', PAPER = '#f3efe2';
const $ = id => document.getElementById(id);
const video = $('video'), canvas = $('view'), g = canvas.getContext('2d');

export let synth, looper, mic, landmarker, tutorial;
const panel = new Panel($('panel'), BONES);
const visuals = new Visuals($('glow'), NOTE_COUNT, BONES, video, $('person'));
export const show = new Show({ back: $('back'), front: $('front'), person: $('person'), video }, visuals);
let vision, visionFiles;
const performer = new Performer(NOTE_COUNT, Object.keys(INSTRUMENTS).length);
let notes, chordSet, lastChord = 0, W = 0, H = 0, recorder;

KEYS.forEach((k, i) => $('key').add(new Option(k, i)));
const SOUNDS = Object.keys(INSTRUMENTS);
let sound = SOUNDS[0], soundShown = -1e9;
// A row of buttons, one per choice, with the current one lit.
function choices(box, items, pick) {
  const buttons = Object.entries(items).map(([id, item]) => Object.assign(document.createElement('button'), { textContent: item.name, value: id, onclick: () => pick(id) }));
  box.append(...buttons);
  return id => buttons.forEach(b => b.setAttribute('aria-pressed', b.value === id));
}
const lightSound = choices($('sounds'), INSTRUMENTS, setSound);
[...$('sounds').children].forEach((b, i) => { b.title = `Shortcut: ${i + 1}`; });
lightSound(sound);
function setSound(id) { sound = id; soundShown = performance.now(); lightSound(id); synth?.live.setInstrument(id); }
addEventListener('keydown', e => {
  const id = SOUNDS[+e.key - 1];
  if (id && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.tagName !== 'SELECT') setSound(id);
});
let style = 'groove';
const lightStyle = choices($('styles'), STYLES, setStyle);
lightStyle(style);
function setStyle(id) {
  style = id; lightStyle(id);
  if (synth) synth.style = id;
  if ($('tempo').disabled) return; // a sung layer holds the tempo; the new pattern plays at that speed
  $('tempo').value = STYLES[id].tempo; $('tempo').dispatchEvent(new Event('input'));
}
function retune() {
  const key = +$('key').value, mode = $('mode').value;
  notes = melody(key, mode); chordSet = chords(key, mode);
  if (synth && lastChord) synth.live.setChord(chordSet[lastChord - 1]);
  looper?.retune();
}
retune();
$('key').onchange = $('mode').onchange = retune;
$('tempo').oninput = e => { $('tempoOut').value = e.target.value; if (synth) synth.tempo = +e.target.value; };
$('volume').oninput = e => synth?.setVolume(+e.target.value);
$('beat').onclick = toggleBeat;
$('record').onclick = toggleRecord;
$('loop').onclick = () => looper.phase() ? looper.undo() : looper.record();
$('sing').onclick = sing;
$('input').onchange = e => { mic.deviceId = e.target.value; };

let noticeTimer;
function notice(text, ms = 7000) { $('notice').textContent = text; clearTimeout(noticeTimer); noticeTimer = setTimeout(() => $('notice').textContent = '', ms); }

let opening = false, sungBefore = false, checked = null;
async function sing() {
  if (looper.phase()) return looper.undo();
  if (opening) return;
  opening = true;
  try {
    await mic.open();
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId);
    $('input').replaceChildren(...inputs.map(d => new Option(d.label || 'Microphone', d.deviceId)));
    $('input').value = mic.deviceId || mic.stream.getAudioTracks()[0].getSettings().deviceId || '';
    $('input').hidden = inputs.length < 2;
    if (looper.phase()) return; // a hand layer started while permission was being asked
    looper.record(true); checked = null;
    if (!sungBefore) { sungBefore = true; notice('Wear headphones, so the microphone records only your voice.'); }
  } catch (e) {
    console.error(e);
    notice({ NotAllowedError: 'Microphone access is blocked. Allow it from the address bar, then try again.',
      NotFoundError: 'No microphone found. Connect one, then try again.',
      OverconstrainedError: 'That microphone is no longer connected. Choose another one.',
      NotReadableError: 'Another app is using the microphone. Close it, then try again.' }[e.name] ?? 'The microphone did not start. Try again.');
    if (e.name === 'OverconstrainedError') mic.deviceId = '';
  } finally { opening = false; looper.releaseMic(); }
}
$('undo').onclick = () => looper.undo();
$('clear').onclick = () => looper.clear();
$('bars').onchange = e => { if (looper) looper.bars = +e.target.value; };
addEventListener('keydown', e => {
  const button = { l: $('loop'), v: $('sing') }[e.key.toLowerCase()];
  if (button && !button.disabled && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.tagName !== 'SELECT') button.click();
});

let loopLabel = '';
function showLoop() {
  const phase = looper.phase(), n = looper.layers.length, full = !phase && n >= MAX_LAYERS;
  const sung = !!phase && looper.rec.sung, locked = looper.hasSung();
  const last = looper.layers.at(-1);
  if (last?.sung && last.voice.full && checked !== last) {
    checked = last;
    if (last.voice.peak < 0.004) notice('No sound came through. Check which microphone is selected, then undo the layer and try again.');
  }
  const hand = phase && sung ? n > 1 ? 'Add layer' : 'Record loop' : phase === 'waiting' ? 'Cancel count-in' : phase ? 'Cancel layer' : full ? 'Loop full' : n ? 'Add layer' : 'Record loop';
  const voice = !sung ? 'Record voice' : phase === 'waiting' ? 'Cancel count-in' : 'Cancel voice';
  const key = [hand, voice, n, phase, locked].join();
  if (key === loopLabel) return;
  loopLabel = key;
  $('loop').textContent = hand; $('loop').disabled = full || sung; $('loop').classList.toggle('live', !!phase && !sung);
  $('sing').textContent = voice; $('sing').disabled = full || (!!phase && !sung); $('sing').classList.toggle('live', sung);
  $('input').disabled = sung;
  $('tempo').disabled = locked; $('tempo').title = locked ? 'Fixed while a voice layer is in the loop' : '';
  $('undo').disabled = $('clear').disabled = !n; $('bars').disabled = !!n;
}
$('start').onclick = () => start(false);
$('learn').onclick = () => start(true);
function nextView() {
  if (!synth || !$('intro').hidden) return;
  if (!show.next()) { if (vision) show.load(vision, visionFiles); return notice('The stage is still loading. Try again in a few seconds.', 4000); }
  document.body.classList.toggle('onstage', show.angle > 0); $('stageView').setAttribute('aria-pressed', show.angle > 0);
}
$('stageView').onclick = nextView;

// Clean view: only you and the light show, for filming.
let clean = false;
function setClean(on) {
  if (on === clean || (on && !$('intro').hidden)) return;
  clean = on; document.body.classList.toggle('clean', on);
  if (on) { document.documentElement.requestFullscreen?.().catch(() => {}); notice('Press F or Esc to bring the controls back.', 2500); }
  else if (document.fullscreenElement) document.exitFullscreen();
}
$('clean').onclick = () => setClean(true);
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setClean(false); });
addEventListener('keydown', e => {
  if (e.key === 'Escape') setClean(false);
  else if (e.key.toLowerCase() === 's' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.tagName !== 'SELECT') nextView();
  else if (e.key.toLowerCase() === 'f' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && e.target.tagName !== 'SELECT') setClean(!clean);
});
// Hold B to build, let go to drop.
let held = false;
const letGo = () => { if (held) { held = false; drop(); } };
addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'b' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.tagName === 'SELECT' || !synth || !$('intro').hidden) return;
  held = true; buildUp();
});
addEventListener('keyup', e => { if (e.key.toLowerCase() === 'b') letGo(); });
addEventListener('blur', letGo);

$('panelToggle').onclick = () => {
  const show = $('panel').hidden;
  $('panel').hidden = !show; $('panelToggle').setAttribute('aria-pressed', show);
};

function toggleBeat() { synth.setBeat(!synth.beat); showBeat(); }
function showBeat() { $('beat').setAttribute('aria-pressed', synth.beat); }
function buildUp() { synth.build(); showBeat(); }
function drop() { const coming = synth.release(); showBeat(); return coming; }

function toggleRecord() {
  if (recorder?.state === 'recording') return recorder.stop();
  const parts = [];
  recorder = new MediaRecorder(synth.tap.stream);
  recorder.ondataavailable = e => parts.push(e.data);
  recorder.onstop = () => {
    $('record').setAttribute('aria-pressed', false); $('record').textContent = 'Save audio';
    const type = recorder.mimeType, url = URL.createObjectURL(new Blob(parts, { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `hand-music-${Date.now()}.${type.includes('mp4') ? 'm4a' : 'webm'}` });
    a.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  recorder.start();
  $('record').setAttribute('aria-pressed', true); $('record').textContent = 'Stop and save';
}

export function initAudio() {
  if (!synth) {
    synth = new Synth();
    mic = new Mic(synth.ctx);
    looper = new Looper(synth, () => ({ notes, chordSet }), mic);
    tutorial = new Tutorial($('tutorial'), $('focus'), BONES, looper);
    looper.bars = +$('bars').value; synth.loopChord = () => looper.bassChord();
    synth.loopBass = () => looper.layers.some(l => l.chord > 0 && (l.voice.id === 'bass' || l.voice.id === 'wobble'));
    $('loop').disabled = $('sing').disabled = false;
  }
  synth.live.setInstrument(sound);
  synth.style = style; synth.tonic = () => chordSet[0];
  synth.tempo = +$('tempo').value; synth.setVolume(+$('volume').value);
  $('beat').disabled = $('record').disabled = false;
  return synth.ctx.resume();
}
export async function loadModel() {
  if (landmarker) return landmarker;
  vision = await import(MP + '/vision_bundle.mjs');
  const { HandLandmarker, FilesetResolver } = vision;
  const files = visionFiles = await FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = delegate => HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numHands: 2 });
  try { landmarker = await make('GPU'); } catch { landmarker = await make('CPU'); }
  return landmarker;
}

async function start(withTutorial) {
  const say = t => $('status').textContent = t;
  $('start').disabled = $('learn').disabled = true;
  initAudio(); // must begin inside the click, or the browser blocks sound
  let stream;
  try {
    say('Allow camera access when your browser asks.');
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } });
    video.srcObject = stream; await video.play();
    say('Loading the hand tracker. The first time can take a few seconds.');
    await loadModel();
    show.load(vision, visionFiles); // in the background, ready for the first time it is wanted
    $('intro').hidden = true;
    if (withTutorial) tutorial.start();
    requestAnimationFrame(loop);
  } catch (e) {
    console.error(e);
    stream?.getTracks().forEach(t => t.stop());
    say({ NotAllowedError: 'Camera access is blocked. Allow it from the address bar, then start again.',
      NotFoundError: 'No camera found. Connect one, then start again.',
      NotReadableError: 'Another app is using the camera. Close it, then start again.' }[e.name]
      ?? 'The hand tracker did not load. Check your internet connection, then start again.');
    $('start').disabled = $('learn').disabled = false;
  }
}

let lastFrame = -1, hands = [], owners = [];
const OWNER = { Left: 'left', Right: 'right' };
function loop(now) {
  requestAnimationFrame(loop);
  if (video.readyState >= 2 && video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    const found = landmarker.detectForVideo(video, now);
    hands = found.landmarks;
    owners = (found.handedness ?? []).map(h => OWNER[h[0]?.categoryName]);
    show.segment(video, now);
  }
  if (video.videoWidth) frame(hands, video.videoWidth, video.videoHeight, now, owners);
}

// Landmarks in, sound and picture out.
export function frame(landmarks, vw, vh, now, owners = []) {
  const ratio = devicePixelRatio || 1;
  W = canvas.clientWidth; H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) { canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio); }
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  // Same crop as the video's object-fit: cover, mirrored.
  const s = Math.max(W / vw, H / vh);
  const read = landmarks.map((l, i) => readHand(l.map(p => ({ x: W / 2 - (p.x - 0.5) * vw * s, y: H / 2 + (p.y - 0.5) * vh * s })), owners[i]));
  const state = performer.update(read, W, H, now);

  if (state.pick !== null && SOUNDS[state.pick] !== sound) setSound(SOUNDS[state.pick]);
  state.sound = sound;

  if (state.chord !== lastChord) { lastChord = state.chord; synth.live.setChord(lastChord ? chordSet[lastChord - 1] : null); }
  synth.live.setLead(notes[state.note]?.midi, state.playing, state.brightness);
  if (state.toggleBeat) toggleBeat();
  if (state.build) buildUp();
  if (state.drop) state.drop = drop();
  if (state.recordLoop) looper.record();
  looper.capture(state);
  tutorial.update(state, now);
  showLoop();
  if (state.nextView) nextView();
  const cam = show.camera(now);
  visuals.frame(state, W, H, now, synth, cam, show.on);
  show.draw(state, W, H, now, synth, looper.layers.length, { chord: chordSet[state.chord - 1]?.name ?? '', note: state.playing ? notes[state.note].name : '' });
  draw(state);
  if (!$('panel').hidden) panel.update(state, chordSet[state.chord - 1]?.name, notes[state.note]?.name, synth.beat,
    { waiting: 'count-in', recording: 'recording' }[looper.phase()] ?? (looper.layers.length ? looper.layers.length + (looper.layers.length > 1 ? ' layers' : ' layer') : 'empty'));
  return state;
}

function draw(st) {
  g.clearRect(0, 0, W, H);
  g.textBaseline = 'middle';
  const font = (px, w = 400) => g.font = `${w} ${px}px Bahnschrift,"DIN Alternate","Segoe UI",sans-serif`;
  const mid = W / 2;
  if (!clean && !show.on) { // guides, hidden in clean view and on stage
  g.fillStyle = '#ffffff40'; g.fillRect(mid, 0, 1, H);

  // Note ladder
  notes.forEach((n, i) => {
    const y = noteY(i, H, NOTE_COUNT), here = i === st.note;
    g.fillStyle = here ? LEAD : n.root ? '#ffffff80' : '#ffffff33';
    g.fillRect(mid, y - (here ? 2 : 0.5), W - mid, here ? (st.playing ? 6 : 3) : 1);
    font(here ? 26 : 15, here ? 700 : 400); g.textAlign = 'left';
    g.fillStyle = here ? LEAD : PAPER; g.fillText(n.name, mid + 12, y - (here ? 18 : 10));
  });

  // Chord list
  const gap = Math.min(64, H / 7), card = $('tutorial');
  const drop = card.hidden ? 0 : Math.max(0, card.offsetTop + card.offsetHeight + 34 - (H / 2 - 2 * gap)); // clear the tutorial card
  chordSet.forEach((c, i) => {
    const y = H / 2 + (i - 2) * gap + drop, here = i + 1 === st.chord;
    g.textAlign = 'left'; g.fillStyle = here ? CHORD : '#f3efe2b0';
    font(15); g.fillText(i + 1, 20, y);
    font(here ? 46 : 24, here ? 700 : 400); g.fillText(c.name, 42, y);
  });

  }
  const shown = (performance.now() - soundShown) / 1400;
  if (st.pick !== null) { // instrument picker, over the note side
    g.fillStyle = '#17211fd9'; g.fillRect(mid + 1, 0, W - mid, H); g.textAlign = 'left';
    SOUNDS.forEach((id, i) => {
      const y = pickY(i, H, SOUNDS.length), here = i === st.pick;
      if (here) { g.fillStyle = LEAD; g.fillRect(mid + 1, y - 24, W - mid, 48); }
      font(here ? 34 : 24, here ? 700 : 400); g.fillStyle = here ? '#17211f' : PAPER; g.fillText(INSTRUMENTS[id].name, mid + 28, y);
    });
  } else if (shown < 1) { font(64, 700); g.textAlign = 'center'; g.globalAlpha = Math.min(1, 2 * (1 - shown)); g.fillStyle = PAPER; g.fillText(INSTRUMENTS[sound].name, mid, H * 0.16); g.globalAlpha = 1; }
  if (!clean || looper.phase()) drawLoop(font);
  if (!st.left && !st.right && !looper.layers.length && !tutorial.active && !clean && !show.on) { font(20); g.textAlign = 'center'; g.fillStyle = PAPER; g.fillText('Raise your hands into view', mid, H - 28); }
}

// Loop strip: one row per layer, chords as bars and melody as dots, with a moving playhead.
function drawLoop(font) {
  if (!looper.layers.length) return;
  const w = Math.min(560, W - 40), x = (W - w) / 2, row = 13, n = looper.length, cw = w / n;
  const y = H - 16 - looper.layers.length * row, phase = looper.phase();
  g.fillStyle = '#17211fc0'; g.fillRect(x - 8, y - 8, w + 16, looper.layers.length * row + 14);
  looper.layers.forEach((l, r) => {
    const top = y + r * row;
    g.fillStyle = l === looper.rec ? '#ff7d5c40' : '#ffffff14'; g.fillRect(x, top, w, row - 3);
    if (l.sung) {
      g.fillStyle = 'hsl(165,75%,68%)';
      const shift = l.start - looper.origin, loud = Math.max(l.voice.peak, 0.02);
      l.voice.peaks.forEach((p, k) => { const h = p / loud * (row - 4), i = (((k + shift) % n) + n) % n; if (p) g.fillRect(x + i * cw, top + (row - 3 - h) / 2, Math.max(1, cw - 1), h); });
    }
    l.cells.forEach((c, i) => {
      if (c.chord) { g.fillStyle = `hsla(${chordHue(c.chord)},90%,62%,.6)`; g.fillRect(x + i * cw, top, cw + 0.5, row - 3); }
      if (c.on) { g.fillStyle = `hsl(${noteHue(c.note, NOTE_COUNT)},100%,82%)`; g.fillRect(x + i * cw, top + (row - 6) * (1 - c.note / (NOTE_COUNT - 1)), cw + 0.5, 3); }
    });
  });
  if (phase !== 'waiting' || looper.layers.length > 1) { g.fillStyle = PAPER; g.fillRect(x + looper.progress() * w - 1, y - 4, 2, looper.layers.length * row + 5); }
  if (!phase) return;
  const beats = looper.beatsLeft();
  g.textAlign = 'center'; g.fillStyle = PAPER;
  if (phase === 'waiting') { font(96, 700); g.fillText(beats, W / 2, H * 0.4); font(20); g.fillText(looper.rec.sung ? 'Get ready to sing' : 'Get ready to record', W / 2, H * 0.4 + 68); }
  else { font(18, 700); g.fillStyle = LEAD; g.fillText(`${looper.rec.sung ? 'Sing now' : 'Recording layer ' + looper.layers.length}: ${beats} ${beats === 1 ? 'beat' : 'beats'} left`, W / 2, y - 24);
    if (looper.rec.sung) { g.fillStyle = '#ffffff30'; g.fillRect(W / 2 - 100, y - 50, 200, 6); g.fillStyle = 'hsl(165,75%,68%)'; g.fillRect(W / 2 - 100, y - 50, 200 * Math.min(1, Math.sqrt(mic.level)), 6); } }
}
