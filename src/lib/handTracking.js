const MEDIAPIPE_LOCAL_WASM_URL = "/wasm";
const MEDIAPIPE_CDN_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const HAND_LANDMARKER_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const DEFAULT_CONFIG = Object.freeze({
  numHands: 2,
  minHandDetectionConfidence: 0.55,
  minHandPresenceConfidence: 0.55,
  minTrackingConfidence: 0.55,
});

const THUMB_TIP_INDEX = 4;
const INDEX_TIP_INDEX = 8;

const FALLBACK_HAND_CONNECTIONS = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
]);

/**
 * HandTracker
 * Loads @mediapipe/tasks-vision HandLandmarker in VIDEO mode, tracks up to 2 hands
 * (21 landmarks each + physical handedness), supports inference throttling, and
 * draws skeletons and thumb/index highlights on Canvas 2D.
 */
export class HandTracker {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.landmarker = null;
    this.HandLandmarkerClass = null;

    this.isInitialized = false;
    this.isInitializing = false;
    this.isEnabled = false;
    this.activeDelegate = null;

    this._initPromise = null;
    this.lastVideoTime = -1;
    this.lastTimestampMs = -1;
    this.lastInferencePerfMs = 0;
    this.minInferenceIntervalMs = 0;
    this.lastInferenceDurationMs = 0;
    this.lastDetectedHands = [];
  }

  setMinInferenceInterval(intervalMs) {
    this.minInferenceIntervalMs = Math.max(0, Number(intervalMs) || 0);
  }

  async initialize() {
    if (this.isInitialized && this.landmarker) {
      return {
        ok: true,
        delegate: this.activeDelegate,
        message: "MediaPipe HandLandmarker is ready.",
      };
    }

    if (this._initPromise) {
      return this._initPromise;
    }

    this.isInitializing = true;
    this._initPromise = this._performInitialize().finally(() => {
      this.isInitializing = false;
      this._initPromise = null;
    });

    return this._initPromise;
  }

  async _performInitialize() {
    try {
      const visionModule = await import("@mediapipe/tasks-vision");
      const { FilesetResolver, HandLandmarker } = visionModule;

      if (!FilesetResolver || !HandLandmarker) {
        throw new Error("MediaPipe Tasks Vision exports were not found.");
      }

      this.HandLandmarkerClass = HandLandmarker;
      let visionFileset;
      try {
        visionFileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_LOCAL_WASM_URL);
      } catch {
        visionFileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_CDN_WASM_URL);
      }

      const createOptions = (delegate) => ({
        baseOptions: {
          modelAssetPath: HAND_LANDMARKER_MODEL_URL,
          delegate,
        },
        runningMode: "VIDEO",
        numHands: this.config.numHands,
        minHandDetectionConfidence: this.config.minHandDetectionConfidence,
        minHandPresenceConfidence: this.config.minHandPresenceConfidence,
        minTrackingConfidence: this.config.minTrackingConfidence,
      });

      try {
        this.landmarker = await HandLandmarker.createFromOptions(
          visionFileset,
          createOptions("GPU")
        );
        this.activeDelegate = "GPU";
      } catch {
        this.landmarker = await HandLandmarker.createFromOptions(
          visionFileset,
          createOptions("CPU")
        );
        this.activeDelegate = "CPU";
      }

      this.isInitialized = true;
      return {
        ok: true,
        delegate: this.activeDelegate,
        message: `Hand tracking model loaded (${this.activeDelegate}).`,
      };
    } catch (error) {
      this.isInitialized = false;
      this.landmarker = null;
      this.activeDelegate = null;
      return {
        ok: false,
        message: error?.message
          ? `Failed to initialize MediaPipe HandLandmarker: ${error.message}`
          : "Failed to initialize MediaPipe HandLandmarker.",
      };
    }
  }

  async enable() {
    const initResult = await this.initialize();
    if (!initResult.ok) {
      return initResult;
    }

    this.isEnabled = true;
    this.lastVideoTime = -1;
    return {
      ok: true,
      message: "Hand tracking enabled.",
    };
  }

  disable() {
    this.isEnabled = false;
    this.lastVideoTime = -1;
    this.lastDetectedHands = [];
    return {
      ok: true,
      message: "Hand tracking disabled.",
    };
  }

  release() {
    this.disable();

    if (this.landmarker && typeof this.landmarker.close === "function") {
      try {
        this.landmarker.close();
      } catch {
        // Ignore close errors during teardown
      }
    }

    this.landmarker = null;
    this.isInitialized = false;
    this.activeDelegate = null;
    this.lastTimestampMs = -1;
  }

  detect(videoElement, timestampMs, options = {}) {
    if (
      !this.isInitialized ||
      !this.landmarker ||
      !this.isEnabled ||
      !videoElement ||
      videoElement.readyState < 2 ||
      videoElement.videoWidth === 0 ||
      videoElement.videoHeight === 0
    ) {
      return { skipped: true, hands: [], handCount: 0, inferenceMs: 0 };
    }

    const numericTime = Number.isFinite(timestampMs) ? timestampMs : performance.now();
    const withinThrottle =
      this.minInferenceIntervalMs > 0 &&
      numericTime - this.lastInferencePerfMs < this.minInferenceIntervalMs;

    if (videoElement.currentTime === this.lastVideoTime || withinThrottle) {
      return {
        skipped: true,
        hands: this.lastDetectedHands,
        handCount: this.lastDetectedHands.length,
        inferenceMs: 0,
      };
    }

    this.lastVideoTime = videoElement.currentTime;
    this.lastInferencePerfMs = numericTime;

    const safeTimestamp = Math.max(numericTime, this.lastTimestampMs + 1);
    this.lastTimestampMs = safeTimestamp;

    const t0 = performance.now();
    const result = this.landmarker.detectForVideo(videoElement, safeTimestamp);
    const inferenceMs = performance.now() - t0;
    this.lastInferenceDurationMs = inferenceMs;

    const width = options.canvasWidth || videoElement.videoWidth;
    const height = options.canvasHeight || videoElement.videoHeight;
    const mirrored = options.mirrored !== false;

    const rawLandmarks = result?.landmarks || [];
    const rawHandedness = result?.handednesses || result?.handedness || [];

    const hands = rawLandmarks.map((landmarks, index) => {
      const handednessEntry = rawHandedness[index]?.[0];
      const rawLabel = handednessEntry?.categoryName || handednessEntry?.displayName || "Unknown";

      const handedness =
        rawLabel === "Left" ? "Right" : rawLabel === "Right" ? "Left" : "Unknown";

      const canvasLandmarks = landmarks.map((lm) => ({
        x: (mirrored ? 1 - lm.x : lm.x) * width,
        y: lm.y * height,
        z: lm.z ?? 0,
      }));

      return {
        index,
        handedness,
        confidence: handednessEntry?.score ?? 0,
        normalizedLandmarks: landmarks,
        canvasLandmarks,
        thumbTip: canvasLandmarks[THUMB_TIP_INDEX] || null,
        indexTip: canvasLandmarks[INDEX_TIP_INDEX] || null,
      };
    });

    this.lastDetectedHands = hands;
    return {
      skipped: false,
      hands,
      handCount: hands.length,
      inferenceMs,
    };
  }

  drawHands(ctx, hands = [], options = {}) {
    if (!ctx || !ctx.canvas) return;

    if (options.clear !== false) {
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }

    if (options.showLandmarks === false || !hands.length) {
      return;
    }

    const connections = this.HandLandmarkerClass?.HAND_CONNECTIONS || FALLBACK_HAND_CONNECTIONS;

    hands.forEach((hand) => {
      const points = hand.canvasLandmarks;
      if (!points || points.length < 21) return;

      const isLeft = hand.handedness === "Left";
      const primaryColor = isLeft ? "#38bdf8" : "#a78bfa";
      const glowColor = isLeft ? "rgba(56, 189, 248, 0.45)" : "rgba(167, 139, 250, 0.45)";

      this._drawSkeleton(ctx, points, connections, primaryColor);
      this._drawAllLandmarks(ctx, points, primaryColor);
      this._drawFingertipHighlight(ctx, points[THUMB_TIP_INDEX], "#fbbf24");
      this._drawFingertipHighlight(ctx, points[INDEX_TIP_INDEX], "#34d399");
      this._drawHandednessLabel(ctx, points[0], hand, primaryColor, glowColor);
    });
  }

  _drawSkeleton(ctx, points, connections, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = 0.85;

    ctx.beginPath();
    for (const connection of connections) {
      const startIdx = Array.isArray(connection) ? connection[0] : connection.start;
      const endIdx = Array.isArray(connection) ? connection[1] : connection.end;
      const from = points[startIdx];
      const to = points[endIdx];
      if (!from || !to) continue;

      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawAllLandmarks(ctx, points, fillColor) {
    ctx.save();
    for (let i = 0; i < points.length; i++) {
      if (i === THUMB_TIP_INDEX || i === INDEX_TIP_INDEX) continue;
      const pt = points[i];

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = fillColor;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#070b14";
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawFingertipHighlight(ctx, point, color) {
    if (!point) return;

    ctx.save();
    ctx.beginPath();
    ctx.arc(point.x, point.y, 11, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.2;
    ctx.globalAlpha = 0.9;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(point.x, point.y, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = 1;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#070b14";
    ctx.stroke();
    ctx.restore();
  }

  _drawHandednessLabel(ctx, wristPoint, hand, borderColor, glowColor) {
    if (!wristPoint) return;

    const pct = hand.confidence ? ` ${Math.round(hand.confidence * 100)}%` : "";
    const text = `${hand.handedness} Hand${pct}`;

    ctx.save();
    ctx.font = '600 12px "Inter", "Segoe UI", system-ui, sans-serif';
    const textWidth = ctx.measureText(text).width;
    const padX = 9;
    const boxWidth = textWidth + padX * 2;
    const boxHeight = 24;

    const x = Math.min(
      Math.max(8, wristPoint.x - boxWidth / 2),
      ctx.canvas.width - boxWidth - 8
    );
    const y = Math.min(
      Math.max(8, wristPoint.y + 16),
      ctx.canvas.height - boxHeight - 8
    );

    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 10;
    ctx.fillStyle = "rgba(7, 11, 20, 0.84)";
    ctx.beginPath();
    ctx.roundRect(x, y, boxWidth, boxHeight, 999);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + padX, y + boxHeight / 2 + 0.5);
    ctx.restore();
  }
}
