"use client";

import { formatDuration } from "../lib/recorder";

const GESTURE_CLASS_MAP = {
  FRAME_READY: "hud-badge--gesture-ready",
  PINCHED: "hud-badge--gesture-pinched",
  DETECTING: "hud-badge--gesture-detecting",
};

export default function PreviewStage({
  stageRef,
  videoRef,
  canvasRef,
  stageAspectRatio,
  cameraActive,
  mirrorFeed,
  placeholder,
  trackingStatus,
  gestureStatus,
  activeEffectName,
  cameraSpecs,
  perfTelemetry,
  showPerfTelemetry,
  recordingState,
  recordingElapsedMs,
}) {
  const gestureToneClass = GESTURE_CLASS_MAP[gestureStatus.state] || "hud-badge--muted";

  const recBadgeClass =
    recordingState === "recording"
      ? "is-recording"
      : recordingState === "paused"
      ? "is-paused"
      : "is-idle";

  const recLabel =
    recordingState === "recording"
      ? `REC ${formatDuration(recordingElapsedMs)}`
      : recordingState === "paused"
      ? `PAUSED ${formatDuration(recordingElapsedMs)}`
      : "REC Standby";

  return (
    <div
      id="previewStage"
      ref={stageRef}
      className="preview-stage"
      style={stageAspectRatio ? { aspectRatio: stageAspectRatio } : undefined}
    >
      <video
        id="webcamVideo"
        ref={videoRef}
        className={`preview-video${mirrorFeed ? " is-mirrored" : ""}${
          cameraActive ? " is-visible" : ""
        }`}
        autoPlay
        playsInline
        muted
      />

      <canvas
        id="arCanvas"
        ref={canvasRef}
        className="preview-canvas"
        aria-label="Augmented reality effect canvas overlay"
      />

      <div className="stage-hud">
        <div className="hud-group">
          <div
            id="handTrackingStatus"
            className={`hud-badge hud-badge--${trackingStatus.state}`}
            role="status"
            aria-live="polite"
          >
            <span className="status-dot" aria-hidden="true" />
            <span id="handTrackingText">{trackingStatus.text}</span>
          </div>

          <div
            id="gestureStatusBadge"
            className={`hud-badge hud-badge--gesture ${gestureToneClass}`}
            role="status"
            aria-live="polite"
          >
            <span className="status-dot" aria-hidden="true" />
            <strong id="gestureStateLabel" className="gesture-state-code">
              {gestureStatus.state}
            </strong>
            <span id="gestureDetailText" className="gesture-detail">
              {gestureStatus.detail}
            </span>
          </div>

          <div id="activeEffectBadge" className="hud-badge hud-badge--accent">
            <span className="hud-label">Effect</span>
            <strong id="activeEffectName">{activeEffectName}</strong>
          </div>

          {cameraSpecs && (
            <div id="cameraSpecsBadge" className="hud-badge hud-badge--specs">
              <span id="cameraSpecsText">{cameraSpecs}</span>
            </div>
          )}

          {showPerfTelemetry && perfTelemetry && (
            <div id="perfBadge" className="hud-badge hud-badge--specs">
              <span id="perfText">{perfTelemetry}</span>
            </div>
          )}
        </div>

        <div id="recordingBadge" className={`hud-badge hud-badge--rec ${recBadgeClass}`} aria-live="polite">
          <span className="rec-dot" aria-hidden="true" />
          <span id="recordingStatusText">{recLabel}</span>
        </div>
      </div>

      {!cameraActive && (
        <div
          id="cameraPlaceholder"
          className={`camera-placeholder${placeholder.isError ? " is-error" : ""}`}
        >
          <div className="reticle reticle--tl" aria-hidden="true" />
          <div className="reticle reticle--tr" aria-hidden="true" />
          <div className="reticle reticle--bl" aria-hidden="true" />
          <div className="reticle reticle--br" aria-hidden="true" />

          <div className="placeholder-card">
            <div className="placeholder-icon-wrap" aria-hidden="true">
              <svg
                className="placeholder-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M23 7l-7 5 7 5V7z" />
                <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
              </svg>
            </div>
            <h2 id="cameraPlaceholderTitle" className="placeholder-title">
              {placeholder.title}
            </h2>
            <p id="cameraMessage" className="placeholder-message">
              {placeholder.message || (
                <>
                  Click <strong>Start Camera</strong> in the control panel below to activate your
                  webcam and begin creating mid-air finger frames.
                </>
              )}
            </p>
            <ol className="onboarding-steps" aria-label="Quick start steps">
              <li>
                <strong>1.</strong> Start Camera
              </li>
              <li>
                <strong>2.</strong> Enable Hand Tracking
              </li>
              <li>
                <strong>3.</strong> Frame with both hands &amp; pinch to lock
              </li>
            </ol>
            {!placeholder.isError && (
              <img
                src="/images/gesture-guide.svg"
                alt="Hand framing and air-pinch lock gesture guide"
                className="placeholder-diagram"
              />
            )}
            <div className="placeholder-meta">
              <span>16:9 AR Stage</span>
              <span aria-hidden="true">•</span>
              <span>Canvas Overlay Ready</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
