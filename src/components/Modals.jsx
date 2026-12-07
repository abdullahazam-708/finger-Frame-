"use client";

import { useEffect, useRef } from "react";

function CloseIcon() {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

export function SettingsModal({ open, settings, onUpdateSetting, onClose, onSave }) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      id="settingsModal"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settingsModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <div>
            <h2 id="settingsModalTitle" className="modal-title">
              Application Settings
            </h2>
            <p className="modal-subtitle">Configure preview and AR overlay preferences</p>
          </div>
          <button
            id="closeSettingsBtn"
            className="btn-close"
            type="button"
            aria-label="Close settings"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <label className="setting-row">
            <span className="setting-info">
              <span className="setting-name">Mirror Camera Feed</span>
              <span className="setting-desc">Flip preview horizontally for natural AR framing</span>
            </span>
            <input
              id="settingMirror"
              className="toggle-input"
              type="checkbox"
              checked={settings.mirrorFeed}
              onChange={(e) => onUpdateSetting("mirrorFeed", e.target.checked)}
            />
          </label>

          <label className="setting-row">
            <span className="setting-info">
              <span className="setting-name">Show Virtual Frame Guides</span>
              <span className="setting-desc">Display corner brackets and dimension telemetry</span>
            </span>
            <input
              id="settingFrameGuides"
              className="toggle-input"
              type="checkbox"
              checked={settings.showFrameGuides}
              onChange={(e) => onUpdateSetting("showFrameGuides", e.target.checked)}
            />
          </label>

          <label className="setting-row">
            <span className="setting-info">
              <span className="setting-name">Show Hand Landmarks</span>
              <span className="setting-desc">Render thumb &amp; index tracking points on canvas</span>
            </span>
            <input
              id="settingLandmarks"
              className="toggle-input"
              type="checkbox"
              checked={settings.showLandmarks}
              onChange={(e) => onUpdateSetting("showLandmarks", e.target.checked)}
            />
          </label>

          <label className="setting-row">
            <span className="setting-info">
              <span className="setting-name">Gesture Effect Switching</span>
              <span className="setting-desc">
                1-hand pinch cycles effects (Right = Next, Left = Previous)
              </span>
            </span>
            <input
              id="settingGestureSwitch"
              className="toggle-input"
              type="checkbox"
              checked={settings.gestureEffectSwitch}
              onChange={(e) => onUpdateSetting("gestureEffectSwitch", e.target.checked)}
            />
          </label>

          <label className="setting-row">
            <span className="setting-info">
              <span className="setting-name">Show Performance Telemetry</span>
              <span className="setting-desc">Display live FPS and inference/render latency in HUD</span>
            </span>
            <input
              id="settingShowPerf"
              className="toggle-input"
              type="checkbox"
              checked={settings.showPerfTelemetry}
              onChange={(e) => onUpdateSetting("showPerfTelemetry", e.target.checked)}
            />
          </label>

          <div className="setting-row setting-row--static">
            <label htmlFor="settingPerfMode" className="setting-info">
              <span className="setting-name">Performance Mode</span>
              <span className="setting-desc">
                Auto balances resolution and inference rate on slower devices
              </span>
            </label>
            <select
              id="settingPerfMode"
              className="setting-select"
              aria-label="Performance mode"
              value={settings.performanceMode}
              onChange={(e) => onUpdateSetting("performanceMode", e.target.value)}
            >
              <option value="auto">Auto (Adaptive)</option>
              <option value="quality">High Quality</option>
              <option value="low-power">Power Saver</option>
            </select>
          </div>

          <div className="phase-notice">
            <strong>Finger Frame (React + Next.js):</strong> WebRTC webcam capture, MediaPipe
            HandLandmarker tracking, adaptive gesture controls, Web Worker + ROI-clipped 12-effect
            engine, and 30fps WebM recording are active.
          </div>
        </div>

        <div className="modal-footer">
          <button id="saveSettingsBtn" className="btn btn-primary" type="button" onClick={onSave}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

export function HelpModal({ open, onClose }) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      id="helpModal"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="helpModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card--guide">
        <div className="modal-header">
          <div>
            <h2 id="helpModalTitle" className="modal-title">
              How to Use Finger Frame
            </h2>
            <p className="modal-subtitle">Gestures, effects, and video capture guide</p>
          </div>
          <button
            id="closeHelpBtn"
            className="btn-close"
            type="button"
            aria-label="Close guide"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <img
            src="/images/gesture-guide.svg"
            alt="Finger Frame two-hand framing and air-pinch lock gesture diagram"
            className="guide-diagram"
          />
          <ol className="guide-list">
            <li>
              <strong>Start Camera &amp; Tracking:</strong> Click <em>Start Camera</em>, allow webcam
              access, then click <em>Enable Hand Tracking</em>.
            </li>
            <li>
              <strong>Create a Virtual Frame:</strong> Hold both hands in view with thumbs and index
              fingers open like L-brackets. Wait ~150ms until the badge reads{" "}
              <code>FRAME_READY</code>.
            </li>
            <li>
              <strong>Move, Resize, Rotate &amp; Lock:</strong> Move or tilt both hands to reshape
              the window. Pinch your thumb and index finger together on either hand to lock it (
              <code>PINCHED</code>); release to unlock.
            </li>
            <li>
              <strong>Switch Effects &amp; Record:</strong> Click any of the 12 presets (or show 1
              hand and pinch to cycle effects), tune sliders, and use <em>Start Recording</em> to
              save WebM video.
            </li>
          </ol>
          <div className="guide-promo-wrap">
            <p className="guide-promo-label">Promotional Demo Video</p>
            <video
              className="guide-promo-video"
              src="/videos/finger-frame-promo.mp4"
              poster="/images/finger-frame-banner.svg"
              controls
              preload="metadata"
              playsInline
            />
          </div>
        </div>

        <div className="modal-footer">
          <button id="closeHelpDoneBtn" className="btn btn-primary" type="button" onClick={onClose}>
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}

export function PlaybackModal({ open, clipUrl, onClose, onDownload }) {
  const videoRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    const vid = videoRef.current;
    if (open && vid && clipUrl) {
      vid.play().catch(() => {});
    }
    return () => {
      if (vid) {
        vid.pause();
      }
    };
  }, [open, clipUrl]);

  if (!open || !clipUrl) return null;

  return (
    <div
      id="playbackModal"
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="playbackModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card modal-card--wide">
        <div className="modal-header">
          <div>
            <h2 id="playbackModalTitle" className="modal-title">
              Recorded Video Playback
            </h2>
            <p id="playbackModalSubtitle" className="modal-subtitle">
              Review your captured Finger Frame video
            </p>
          </div>
          <button
            id="closePlaybackBtn"
            className="btn-close"
            type="button"
            aria-label="Close playback"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="modal-body">
          <video id="playbackVideo" ref={videoRef} className="playback-video" src={clipUrl} controls playsInline />
        </div>
        <div className="modal-footer modal-footer--split">
          <button id="playbackDownloadBtn" className="btn btn-primary" type="button" onClick={onDownload}>
            Download Video
          </button>
          <button id="playbackDoneBtn" className="btn btn-secondary" type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
