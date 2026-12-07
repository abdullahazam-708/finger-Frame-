const CANDIDATE_MIME_TYPES = Object.freeze([
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp9",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=vp8",
  "video/webm",
  "video/mp4;codecs=avc1",
  "video/mp4",
]);

/**
 * Formats millisecond duration into MM:SS.
 * @param {number} ms
 * @returns {string}
 */
export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${minutes}:${seconds}`;
}

/**
 * Formats byte size into human-readable KB / MB.
 * @param {number} bytes
 * @returns {string}
 */
export function formatByteSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

/**
 * CanvasRecorder
 * Captures the live composite output (webcam video + AR virtual frame +
 * visual effects + overlays) onto a compositing canvas at 30fps using
 * canvas.captureStream(30) and records it via the MediaRecorder API.
 */
export class CanvasRecorder {
  /**
   * @param {HTMLCanvasElement} overlayCanvas
   * @param {{ videoElement?: HTMLVideoElement, fps?: number }} [options]
   */
  constructor(overlayCanvas, options = {}) {
    this.overlayCanvas = overlayCanvas;
    this.videoElement = options.videoElement || null;
    this.fps = options.fps || 30;
    this.isMirrored = true;

    this.compositeCanvas = this._createCompositeCanvas();
    this.compositeCtx = this.compositeCanvas
      ? this.compositeCanvas.getContext("2d")
      : null;

    this.mediaRecorder = null;
    this.captureStream = null;
    this.recordedChunks = [];
    this.compositeRafId = null;

    this.state = "idle"; // "idle" | "recording" | "paused"
    this.isRecording = false;
    this.isPaused = false;

    this.accumulatedMs = 0;
    this.segmentStartMs = 0;
    this.durationTimerId = null;
    this.onDurationTick = null;

    this.lastObjectUrl = null;
    this.lastRecording = null;
  }

  /**
   * Creates a reusable offscreen composite canvas for merging webcam + overlay.
   * @returns {HTMLCanvasElement | null}
   */
  _createCompositeCanvas() {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 720;
    return canvas;
  }

  /**
   * Attaches or updates the webcam video source element.
   * @param {HTMLVideoElement} videoElement
   */
  setVideoElement(videoElement) {
    this.videoElement = videoElement;
  }

  /**
   * Attaches or updates the overlay Canvas element.
   * @param {HTMLCanvasElement | null} overlayCanvas
   */
  setOverlayCanvas(overlayCanvas) {
    this.overlayCanvas = overlayCanvas;
  }

  /**
   * Keeps horizontal mirror configuration aligned with live camera preview.
   * @param {boolean} mirrored
   */
  setMirrored(mirrored) {
    this.isMirrored = Boolean(mirrored);
  }

  /**
   * Checks whether MediaRecorder and canvas.captureStream are supported.
   * @returns {boolean}
   */
  isSupported() {
    return Boolean(
      typeof MediaRecorder !== "undefined" &&
        this.compositeCanvas &&
        typeof this.compositeCanvas.captureStream === "function"
    );
  }

  /**
   * Returns all supported MIME types from the candidate list.
   * @returns {string[]}
   */
  getSupportedMimeTypes() {
    if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
      return [];
    }
    return CANDIDATE_MIME_TYPES.filter((type) => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch {
        return false;
      }
    });
  }

  /**
   * Picks the best supported MIME type (preferring WebM VP9/VP8).
   * @returns {string}
   */
  detectBestMimeType() {
    const supported = this.getSupportedMimeTypes();
    return supported[0] || "";
  }

  /**
   * Computes elapsed active recording time in milliseconds (excluding paused intervals).
   * @returns {number}
   */
  getElapsedMs() {
    if (this.state === "recording") {
      return this.accumulatedMs + (performance.now() - this.segmentStartMs);
    }
    return this.accumulatedMs;
  }

  /**
   * Starts recording the composite output (webcam + virtual frame + effects).
   * @param {{ onDurationTick?: (elapsedMs: number) => void }} [callbacks]
   * @returns {{ ok: boolean, mimeType?: string, message: string }}
   */
  start(callbacks = {}) {
    if (!this.isSupported()) {
      return {
        ok: false,
        message: "MediaRecorder or canvas.captureStream() is not supported in this browser.",
      };
    }

    if (this.isRecording) {
      return {
        ok: false,
        message: "Recording is already in progress.",
      };
    }

    if (!this.videoElement || this.videoElement.readyState < 2 || this.videoElement.videoWidth === 0) {
      return {
        ok: false,
        message: "Start the camera first before recording.",
      };
    }

    this.onDurationTick = callbacks.onDurationTick || null;

    // Lock composite canvas dimensions for the duration of this recording
    const targetW = this.overlayCanvas?.width || this.videoElement.videoWidth || 1280;
    const targetH = this.overlayCanvas?.height || this.videoElement.videoHeight || 720;
    this.compositeCanvas.width = Math.max(2, targetW);
    this.compositeCanvas.height = Math.max(2, targetH);

    // Draw initial frame immediately before starting stream capture
    this._renderCompositeFrame();

    const mimeType = this.detectBestMimeType();
    const recorderOptions = mimeType
      ? { mimeType, videoBitsPerSecond: 4_000_000 }
      : { videoBitsPerSecond: 4_000_000 };

    try {
      this.captureStream = this.compositeCanvas.captureStream(this.fps);
      this.recordedChunks = [];
      this.mediaRecorder = new MediaRecorder(this.captureStream, recorderOptions);
    } catch (error) {
      this._stopCompositeLoop();
      this._stopCaptureTracks();
      return {
        ok: false,
        message: error?.message || "Failed to initialize MediaRecorder.",
      };
    }

    this.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this.recordedChunks.push(event.data);
      }
    };

    this.state = "recording";
    this.isRecording = true;
    this.isPaused = false;
    this.accumulatedMs = 0;
    this.segmentStartMs = performance.now();

    this._startCompositeLoop();
    this._startDurationTicker();
    this.mediaRecorder.start(250);

    const activeMime = this.mediaRecorder.mimeType || mimeType || "video/webm";
    return {
      ok: true,
      mimeType: activeMime,
      message: `Recording started (${activeMime.split(";")[0]}).`,
    };
  }

  /**
   * Pauses an active recording session and freezes elapsed duration.
   * @returns {{ ok: boolean, message: string }}
   */
  pause() {
    if (!this.mediaRecorder || this.state !== "recording") {
      return {
        ok: false,
        message: "No active recording to pause.",
      };
    }

    try {
      if (typeof this.mediaRecorder.pause === "function") {
        this.mediaRecorder.pause();
      }
      this.accumulatedMs += performance.now() - this.segmentStartMs;
      this.state = "paused";
      this.isPaused = true;
      this._stopDurationTicker();
      if (typeof this.onDurationTick === "function") {
        this.onDurationTick(this.accumulatedMs);
      }
      return {
        ok: true,
        message: "Recording paused.",
      };
    } catch (error) {
      return {
        ok: false,
        message: error?.message || "Unable to pause recording in this browser.",
      };
    }
  }

  /**
   * Resumes a paused recording session.
   * @returns {{ ok: boolean, message: string }}
   */
  resume() {
    if (!this.mediaRecorder || this.state !== "paused") {
      return {
        ok: false,
        message: "Recording is not currently paused.",
      };
    }

    try {
      if (typeof this.mediaRecorder.resume === "function") {
        this.mediaRecorder.resume();
      }
      this.segmentStartMs = performance.now();
      this.state = "recording";
      this.isPaused = false;
      this._startDurationTicker();
      return {
        ok: true,
        message: "Recording resumed.",
      };
    } catch (error) {
      return {
        ok: false,
        message: error?.message || "Unable to resume recording.",
      };
    }
  }

  /**
   * Stops the active recording, awaits final MediaRecorder chunks, combines
   * them into a Blob, and creates a clean downloadable Object URL.
   * @returns {Promise<{
   *   ok: boolean,
   *   blob?: Blob,
   *   url?: string,
   *   filename?: string,
   *   mimeType?: string,
   *   durationMs?: number,
   *   sizeBytes?: number,
   *   message: string
   * }>}
   */
  async stop() {
    if (!this.isRecording || !this.mediaRecorder) {
      return {
        ok: false,
        message: "No active recording session to stop.",
      };
    }

    const finalDurationMs = this.getElapsedMs();
    const recorder = this.mediaRecorder;
    const outputMime = recorder.mimeType || this.detectBestMimeType() || "video/webm";

    this._stopDurationTicker();
    this._stopCompositeLoop();

    const result = await new Promise((resolve) => {
      const finalize = () => {
        this._stopCaptureTracks();
        this.mediaRecorder = null;
        this.isRecording = false;
        this.isPaused = false;
        this.state = "idle";

        const blob = new Blob(this.recordedChunks, { type: outputMime });
        this.recordedChunks = [];

        if (blob.size === 0) {
          resolve({
            ok: false,
            message: "Recording stopped, but no video data was captured.",
          });
          return;
        }

        // Revoke any previous Object URL before allocating a new one
        this.revokeUrl();

        const url = URL.createObjectURL(blob);
        const ext = outputMime.includes("mp4") ? "mp4" : "webm";
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const filename = `finger-frame-${stamp}.${ext}`;

        this.lastObjectUrl = url;
        this.lastRecording = {
          blob,
          url,
          filename,
          mimeType: outputMime,
          durationMs: finalDurationMs,
          sizeBytes: blob.size,
        };

        resolve({
          ok: true,
          ...this.lastRecording,
          message: `Recording saved (${formatDuration(finalDurationMs)}, ${formatByteSize(blob.size)}).`,
        });
      };

      if (recorder.state === "inactive") {
        finalize();
        return;
      }

      recorder.addEventListener("stop", finalize, { once: true });
      recorder.addEventListener(
        "error",
        () => {
          finalize();
        },
        { once: true }
      );

      try {
        recorder.stop();
      } catch {
        finalize();
      }
    });

    return result;
  }

  /**
   * Triggers a browser download for the most recent recorded clip.
   * @returns {boolean}
   */
  downloadLastRecording() {
    if (!this.lastRecording?.url || typeof document === "undefined") {
      return false;
    }

    const link = document.createElement("a");
    link.href = this.lastRecording.url;
    link.download = this.lastRecording.filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  }

  /**
   * Revokes the stored Object URL and clears cached Blob references to free memory.
   */
  revokeUrl() {
    if (this.lastObjectUrl) {
      try {
        URL.revokeObjectURL(this.lastObjectUrl);
      } catch {
        // Ignore URL revoke errors
      }
      this.lastObjectUrl = null;
    }
    this.lastRecording = null;
  }

  /**
   * Composites live webcam video + overlay canvas onto compositeCanvas.
   */
  _renderCompositeFrame() {
    if (!this.compositeCtx || !this.compositeCanvas) return;
    const w = this.compositeCanvas.width;
    const h = this.compositeCanvas.height;

    this.compositeCtx.save();
    this.compositeCtx.fillStyle = "#070b14";
    this.compositeCtx.fillRect(0, 0, w, h);

    if (this.videoElement && this.videoElement.readyState >= 2 && this.videoElement.videoWidth > 0) {
      this.compositeCtx.save();
      if (this.isMirrored) {
        this.compositeCtx.translate(w, 0);
        this.compositeCtx.scale(-1, 1);
      }
      this.compositeCtx.drawImage(this.videoElement, 0, 0, w, h);
      this.compositeCtx.restore();
    }

    if (this.overlayCanvas && this.overlayCanvas.width > 0 && this.overlayCanvas.height > 0) {
      this.compositeCtx.drawImage(this.overlayCanvas, 0, 0, w, h);
    }

    this.compositeCtx.restore();
  }

  /**
   * Starts the requestAnimationFrame compositing loop while recording is active.
   */
  _startCompositeLoop() {
    this._stopCompositeLoop();

    const tick = () => {
      if (!this.isRecording) {
        this.compositeRafId = null;
        return;
      }
      if (!this.isPaused) {
        this._renderCompositeFrame();
      }
      this.compositeRafId = window.requestAnimationFrame(tick);
    };

    this.compositeRafId = window.requestAnimationFrame(tick);
  }

  /**
   * Cancels the compositing animation loop.
   */
  _stopCompositeLoop() {
    if (this.compositeRafId !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(this.compositeRafId);
      this.compositeRafId = null;
    }
  }

  /**
   * Starts a lightweight 250ms timer to refresh recording duration in the UI.
   */
  _startDurationTicker() {
    this._stopDurationTicker();
    this.durationTimerId = setInterval(() => {
      if (typeof this.onDurationTick === "function") {
        this.onDurationTick(this.getElapsedMs());
      }
    }, 250);
  }

  /**
   * Stops the duration UI update timer.
   */
  _stopDurationTicker() {
    if (this.durationTimerId !== null) {
      clearInterval(this.durationTimerId);
      this.durationTimerId = null;
    }
  }

  /**
   * Stops all tracks on the canvas captureStream.
   */
  _stopCaptureTracks() {
    if (this.captureStream) {
      this.captureStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      this.captureStream = null;
    }
  }
}
