# Finger Frame (React + Next.js) — Testing & Verification Report

This report records only checks that were directly executed and observed, alongside manual verification steps that require an interactive browser with a physical webcam or an authenticated deployment account.

---

## 1. Automated Verification Executed (Observed Passing)

| Check | Scope | Command / Method | Outcome |
| :--- | :--- | :--- | :--- |
| **Next.js Production Build** | App Router (`src/app/layout.js`, `src/app/page.js`, `src/app/globals.css`), all 6 React components under `src/components/`, and all 8 modules under `src/lib/` | `npm.cmd run build` (`next build`) | **Passed** (`✓ Compiled successfully in 7.0s`, zero warnings, static `/` prerendered at `24.5 kB` / `127 kB` First Load JS) |
| **ES6 Syntax Validation** | All 8 JS modules under `src/lib/` | `node --check` | **Passed** (exit code `0`) |
| **Static Assets & WASM Integrity** | `public/icons/logo.svg`, all 6 MediaPipe WASM files in `public/wasm/`, `.next/BUILD_ID` | Node ESM assertion script | **Passed** |
| **CV, Effects & Recorder Unit Tests** | `CameraManager`, `HandTracker`, `GestureRecognizer`, `FrameGenerator`, `EffectsEngine` (`12` presets), `CanvasRecorder` under `src/lib/` | Node ESM assertion script | **Passed** (`srcLibTests: "PASSED"`) |

---

## 2. Checks Not Executed in This Environment (Manual Verification Required)

1. **Interactive Browser Session & Physical Webcam**:
   - Requires running `npm.cmd run dev` (or `npm.cmd run start`) and opening `http://localhost:3000` in Chrome, Edge, or Firefox with a physical webcam.
   - Hand tracking (`hand_landmarker.task`) requires internet access on first run to fetch the model from `storage.googleapis.com` (WASM binaries load locally from `/wasm`).
2. **Public HTTPS Deployment (Vercel / Netlify)**:
   - `vercel.cmd whoami` is currently `Logged out`, so no live production deployment was pushed.

---

## 3. Manual End-to-End Checklist

- [ ] **UI & Modals**: Verify Guide modal, Settings modal (Performance Mode + toggles), and responsive layout at `http://localhost:3000`.
- [ ] **Webcam & Permissions**: Test **Start Camera**, **Stop Camera**, camera switching, and permission-denied handling.
- [ ] **MediaPipe Hand Tracking**: Enable tracking and verify 21 landmarks, Left/Right labels, and thumb/index highlights.
- [ ] **Gestures & Virtual Frame**: Form a two-hand frame (`FRAME_READY`), move/resize/rotate, pinch to lock (`PINCHED`), release to unlock, and test 1-hand pinch effect cycling.
- [ ] **All 12 Effects & Adjustments**: Test every effect inside the clipped frame along with Intensity, Brightness, Contrast, Saturation, and Reset.
- [ ] **Recording & Playback**: Test Start, Pause, Resume, Stop, built-in Play modal, `.webm` Download, and Discard.
