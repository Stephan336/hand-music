# Hand Music

Play music with your hands and a webcam. Hold up fingers for chords, pinch for melody, cross your hands for drums, then loop it, sing over it, and film it.

It runs in the browser. There is nothing to install beyond Node.js, and no build step.

## Run it

You need [Node.js](https://nodejs.org), a webcam, and an internet connection (the hand tracker loads from the web).

```
node server.mjs
```

Then open http://localhost:5178. On Windows you can double-click `start.cmd` instead.

Choose **Start with tutorial** the first time. It shows each gesture and waits until you do it.

## Gestures

| Gesture | What it does |
|---|---|
| Left side: 1 to 5 fingers | Play one of five chords |
| Left side: fist | Stop the chord |
| Right side: pinch | Play a note. Higher hand, higher note. Outward is brighter, or a faster wobble on the wobble bass |
| Right side: hold a peace sign | Open the instrument picker, then move up or down to choose |
| Right side: hold a fist | Record a loop layer |
| Cross your wrists in an X | Start or stop the drums |
| Both fists, clenched | Build up the tension. Throw your hands open for the drop |
| Both open hands, held high | Go on stage. Again to change the camera angle |

| Key | What it does |
|---|---|
| `1` to `7` | Choose an instrument |
| `L` | Record a loop layer |
| `V` | Record your voice into the loop (wear headphones) |
| `B` | Hold to build up, let go to drop |
| `S` | Go on stage, or change the camera angle |
| `F` | Clean view for filming: hides the controls |

## What's in it

- **Instruments:** synth, piano, strings, bass, electric guitar, acid synth, wobble bass
- **Beats:** groove, techno and dubstep, each with its own visual scene
- **Build-up and drop:** a rising sweep and snare roll, a breath of silence, then everything lands exactly on the beat
- **Stage:** cuts you out of your webcam background and puts you in front of a crowd that dances to your beat
- **Looper:** up to six layers of playing or singing, in time with the beat
- **Save audio:** records everything you hear to a file

## How it works

1. [MediaPipe Hand Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker) finds 21 points on each hand in every video frame.
2. Those points become gestures: finger counts, pinch distance, fists and hand position, smoothed so only deliberate changes count.
3. The Web Audio API makes all the sound live. There are no samples. The guitar, for example, is a simulated plucked string running through a simulated amp and speaker.
4. The looper stores played layers as notes on a 16th-note grid, so they follow key and tempo changes. Sung layers are real audio, so the tempo is fixed while one exists.
5. The visuals are drawn on a canvas and driven by the sound itself.

| File | Role |
|---|---|
| `app.js` | Ties everything together: camera, controls, drawing |
| `gestures.js` | Hand points to musical signals |
| `audio.js` | Instruments, drums and the clock |
| `guitar.js` | Plucked string and amp model |
| `looper.js` | Loop recording and playback |
| `voice.js`, `mic-worklet.js` | Microphone recording |
| `visuals.js` | The light show |
| `show.js` | The concert stage, crowd and camera angles |
| `tutorial.js` | Step-by-step walkthrough |
| `panel.js` | Live code panel |
| `server.mjs` | Small local web server |

## Privacy

Camera video and microphone sound are processed on your computer and are not uploaded.

## How it was made

Built in one session by describing it out loud to an AI coding agent, Claude Code.
