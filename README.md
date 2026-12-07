# Finger Frame (React + Next.js)

![Finger Frame AR Showcase](./public/images/finger-frame-banner.svg)

A browser-based augmented reality (AR) application built with **React**, **Next.js (App Router)**, **WebRTC**, **MediaPipe HandLandmarker**, **Canvas 2D**, and the **MediaRecorder API**. Hold up both hands to create a floating rectangular window between your thumbs and index fingers, resize and rotate it in mid-air, lock it with an air-pinch, apply 12 real-time visual effects exclusively inside the frame, and record downloadable WebM videos.

---

## How Gesture Framing Works

![Finger Frame Gesture Guide](./public/images/gesture-guide.svg)

---

## Visual Effects Showcase

![Finger Frame 12 Real-Time Effects](./public/images/effects-showcase.svg)

---

## Promotional Video

- Watch or download the 720p promotional demo video: [finger-frame-promo.mp4](./public/videos/finger-frame-promo.mp4) (`1280×720`, 30fps H.264, 14s) — also playable inside the app's **Guide** modal.

---

## Features

- **React + Next.js App Router Architecture**: Modular client components (`Header`, `PreviewStage`, `ControlPanel`, `EffectsSidebar`, `Modals`, `FingerFrameStudio`) backed by reusable CV and Canvas engines under `src/lib/`.
- **WebRTC Webcam Integration**: User-triggered `getUserMedia()` capture (`1280×720` @ 30fps ideal with fallback), horizontal mirroring, multi-camera switching, and classified permission/hardware error handling.
- **MediaPipe Hand Tracking**: `@mediapipe/tasks-vision` `HandLandmarker` in `VIDEO` mode with local WASM assets served from `/wasm` (and CDN fallback), tracking up to 2 hands (21 landmarks each) and physical Left/Right handedness.
- **Gesture Recognition**:
  - Four-state machine: `NO_HANDS` → `DETECTING` → `FRAME_READY` → `PINCHED`.
  - Hand-size-relative air-pinch thresholds with hysteresis and debounce.
  - Velocity-adaptive EMA smoothing + optional 1-hand pinch effect switching (`Right` = Next, `Left` = Previous).
- **Virtual Frame Generation**: Polar-angle centroid corner ordering prevents crossed edges at any tilt/rotation angle, with `ctx.clip()` region masking, rotated corner brackets, and air-pinch geometry locking.
- **12 Real-Time Effects (ROI-Scoped)**: `Glitch`, `Thermal`, `Anime`, `ASCII`, `Pixelate`, `Neon`, `Grayscale`, `Invert`, `Vintage`, `Night Vision`, `Edge Detection`, and `Blur`, with adjustable **Intensity**, **Brightness**, **Contrast**, and **Saturation**.
- **Performance Optimization**: Persistent offscreen ROI canvases, precomputed LUTs, reusable typed arrays, Web Worker pixel-buffer offloading (`effectsWorker.js`), live FPS/latency telemetry, and `Auto (Adaptive)` / `Power Saver` scaling.
- **30fps Composite Video Recording**: Captures webcam video + virtual frame + inside-frame effect + overlays using `canvas.captureStream(30)` and `MediaRecorder` with Start, Pause, Resume, Stop, built-in playback, WebM download, and Object URL cleanup.

---

## Project Architecture

```text
Finger Frame/
├── package.json
├── next.config.mjs
├── vercel.json
├── netlify.toml
├── README.md
├── TESTING_REPORT.md
├── public/
│   ├── icons/
│   │   └── logo.svg
│   ├── images/                  # Project showcase banner, gesture guide, & effects art
│   ├── videos/
│   │   └── finger-frame-promo.mp4 # 720p 30fps promotional demo video
│   └── wasm/                    # Local MediaPipe Tasks Vision WASM binaries
└── src/
    ├── app/
    │   ├── layout.js            # Root Next.js App Router layout & metadata
    │   ├── page.js              # Home entry page rendering FingerFrameStudio
    │   └── globals.css          # Dark AR theme, responsive grid & accessibility styles
    ├── components/
    │   ├── FingerFrameStudio.jsx# Client orchestrator (refs, rAF loop, state)
    │   ├── Header.jsx           # Logo, status pill, Guide & Settings triggers
    │   ├── PreviewStage.jsx     # Video + Canvas stage, HUD badges, & placeholder
    │   ├── ControlPanel.jsx     # Camera, camera switcher, tracking, & recording bar
    │   ├── EffectsSidebar.jsx   # 12 effect buttons & intensity/tone sliders
    │   └── Modals.jsx           # Settings, Quick Guide, & Video Playback modals
    └── lib/
        ├── camera.js            # CameraManager (WebRTC, mirroring, switching)
        ├── handTracking.js      # HandTracker (MediaPipe HandLandmarker VIDEO mode)
        ├── gestureRecognition.js# GestureRecognizer (4-state machine & EMA)
        ├── frameGenerator.js    # FrameGenerator (quad ordering & ctx.clip())
        ├── effects.js           # EffectsEngine + 12 filters + adaptive scale
        ├── effectsWorker.js     # Web Worker for off-thread pixel effects
        └── recorder.js          # CanvasRecorder (30fps composite capture)
```

---

## Installation & Running Locally

```powershell
cd "e:\Projects\AI\Finger Frame"
npm install
npm run dev
```
Open `http://localhost:3000` in Chrome or Edge.

For a production build locally:
```powershell
npm run build
npm start
```

> **Note on PowerShell Execution Policy (Windows):** If `npm` is blocked by execution policy, use `npm.cmd install`, `npm.cmd run dev`, and `npm.cmd run build`.

---

## Deployment Instructions (HTTPS Required)

WebRTC webcam access requires **HTTPS** on public domains.

### Deploy to Vercel
```powershell
cd "e:\Projects\AI\Finger Frame"
vercel login
vercel --prod
```

### Deploy to Netlify
Connect your Git repository in Netlify (build command `npm run build`, Next.js runtime plugin `@netlify/plugin-nextjs`) or deploy via Netlify CLI.

---

## Known Limitations

1. **Affine Clipping vs. Perspective Warp**: Uses 4-corner polygon clipping (`ctx.clip()`) rather than 3D projective homography warping.
2. **Online Model Asset**: `hand_landmarker.task` is fetched from Google Cloud Storage on first Hand Tracking initialization (WASM binaries are served locally from `/wasm`).
3. **Browser Recording Codecs**: Supported `MediaRecorder` MIME types vary by browser (`video/webm;codecs=vp9`/`vp8` on Chrome/Edge/Firefox; MP4 on Safari).
