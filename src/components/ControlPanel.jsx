"use client";

import { formatDuration, formatByteSize } from "../lib/recorder";

export default function ControlPanel({
  cameraActive,
  isCameraBusy,
  cameras,
  activeDeviceId,
  trackingEnabled,
  isTrackingBusy,
  recordingState,
  isRecordingBusy,
  recordedClip,
  onStartCamera,
  onStopCamera,
  onSelectCamera,
  onSwitchCamera,
  onToggleTracking,
  onStartRecording,
  onPauseResumeRecording,
  onStopRecording,
  onPlayRecording,
  onDownloadRecording,
  onDiscardRecording,
}) {
  const hasMultipleCameras = cameras.length > 1;
  const isRecording = recordingState !== "idle";
  const isPaused = recordingState === "paused";

  return (
    <>
      <section className="control-panel" aria-label="Camera, Tracking and Recording Controls">
        <div className="control-group" role="group" aria-label="Camera controls">
          <button
            id="startCameraBtn"
            className="btn btn-primary"
            type="button"
            disabled={isCameraBusy || cameraActive}
            onClick={onStartCamera}
          >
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
              <path d="M23 7l-7 5 7 5V7z" />
              <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
            </svg>
            <span>Start Camera</span>
          </button>

          <button
            id="stopCameraBtn"
            className="btn btn-secondary"
            type="button"
            disabled={isCameraBusy || !cameraActive}
            onClick={onStopCamera}
          >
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
              <path d="M16 16v1a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
              <path d="M10.66 5H14a2 2 0 0 1 2 2v3.34l1 1L23 7v10" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
            <span>Stop Camera</span>
          </button>

          {hasMultipleCameras && (
            <>
              <select
                id="cameraSelect"
                className="camera-select"
                aria-label="Select camera device"
                disabled={isCameraBusy || !cameraActive}
                value={activeDeviceId || ""}
                onChange={(e) => onSelectCamera(e.target.value)}
              >
                {cameras.map((cam, index) => (
                  <option key={cam.deviceId || index} value={cam.deviceId}>
                    {cam.label || `Camera ${index + 1}`}
                  </option>
                ))}
              </select>

              <button
                id="switchCameraBtn"
                className="btn btn-secondary"
                type="button"
                disabled={isCameraBusy || !cameraActive}
                onClick={onSwitchCamera}
              >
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
                  <path d="M20 11a8.1 8.1 0 0 0-15.5-2m-.5-4v4h4" />
                  <path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" />
                </svg>
                <span>Switch Camera</span>
              </button>
            </>
          )}
        </div>

        <div className="control-divider" aria-hidden="true" />

        <div className="control-group" role="group" aria-label="Hand tracking controls">
          <button
            id="enableTrackingBtn"
            className="btn btn-accent"
            type="button"
            disabled={isTrackingBusy || isCameraBusy}
            aria-pressed={trackingEnabled}
            onClick={onToggleTracking}
          >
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
              <path d="M18 11V6a2 2 0 0 0-4 0v4" />
              <path d="M14 10V4a2 2 0 0 0-4 0v6" />
              <path d="M10 10.5V6a2 2 0 0 0-4 0v8" />
              <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
            </svg>
            <span id="enableTrackingText">
              {isTrackingBusy
                ? "Loading Tracking..."
                : trackingEnabled
                ? "Disable Hand Tracking"
                : "Enable Hand Tracking"}
            </span>
          </button>
        </div>

        <div className="control-divider" aria-hidden="true" />

        <div className="control-group" role="group" aria-label="Recording controls">
          <button
            id="startRecordingBtn"
            className="btn btn-record"
            type="button"
            disabled={isRecording}
            onClick={onStartRecording}
          >
            <span className="rec-indicator" aria-hidden="true" />
            <span>Start Recording</span>
          </button>

          <button
            id="pauseRecordingBtn"
            className="btn btn-warning-outline"
            type="button"
            disabled={!isRecording || isRecordingBusy}
            aria-pressed={isPaused}
            onClick={onPauseResumeRecording}
          >
            <svg className="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
            <span id="pauseRecordingText">
              {isPaused ? "Resume Recording" : "Pause Recording"}
            </span>
          </button>

          <button
            id="stopRecordingBtn"
            className="btn btn-danger-outline"
            type="button"
            disabled={!isRecording || isRecordingBusy}
            onClick={onStopRecording}
          >
            <svg className="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2" />
            </svg>
            <span>Stop Recording</span>
          </button>
        </div>
      </section>

      {recordedClip && (
        <section id="recordingOutputBar" className="recording-output-bar" aria-label="Recorded video clip">
          <div className="recording-clip-info">
            <span className="clip-ready-badge">CLIP READY</span>
            <span id="recordedClipMeta" className="clip-meta-text">
              {`${recordedClip.filename} · ${formatDuration(recordedClip.durationMs)} · ${formatByteSize(
                recordedClip.sizeBytes
              )}`}
            </span>
          </div>
          <div className="recording-clip-actions">
            <button
              id="playRecordingBtn"
              className="btn btn-secondary btn-sm"
              type="button"
              onClick={onPlayRecording}
            >
              <svg className="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <polygon points="6 4 20 12 6 20 6 4" />
              </svg>
              <span>Play</span>
            </button>
            <button
              id="downloadRecordingBtn"
              className="btn btn-primary btn-sm"
              type="button"
              onClick={onDownloadRecording}
            >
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
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
              <span>Download</span>
            </button>
            <button
              id="discardRecordingBtn"
              className="btn btn-danger-outline btn-sm"
              type="button"
              onClick={onDiscardRecording}
            >
              <span>Discard</span>
            </button>
          </div>
        </section>
      )}
    </>
  );
}
