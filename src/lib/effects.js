import {
  EFFECT_CATALOG,
  ASCII_RAMP,
  PixelEffectsProcessor,
} from "./pixelEffects.js";

export { EFFECT_CATALOG };

/**
 * EffectsEngine
 * Extends PixelEffectsProcessor with persistent offscreen Canvas 2D buffers,
 * Canvas-native filters (ASCII, Pixelate, Blur), adaptive ROI scaling,
 * and optional off-thread Web Worker execution.
 */
export class EffectsEngine extends PixelEffectsProcessor {
  constructor(defaultEffectId = "glitch") {
    super(defaultEffectId);

    this.workCanvas = this._createOffscreenCanvas();
    this.workCtx = this.workCanvas
      ? this.workCanvas.getContext("2d", { willReadFrequently: true })
      : null;

    this.scratchCanvas = this._createOffscreenCanvas();
    this.scratchCtx = this.scratchCanvas ? this.scratchCanvas.getContext("2d") : null;

    this.processingScale = 1.0;

    this.worker = null;
    this.workerBusy = false;
    this.workerJobId = 0;
    this.workerResultCanvas = this._createOffscreenCanvas();
    this.workerResultCtx = this.workerResultCanvas
      ? this.workerResultCanvas.getContext("2d")
      : null;
    this.workerCacheMeta = null;
  }

  initWorker() {
    if (this.worker || typeof Worker === "undefined" || typeof window === "undefined") {
      return;
    }

    try {
      this.worker = new Worker(new URL("./effectsWorker.js", import.meta.url), {
        type: "module",
      });
      this.worker.onmessage = (event) => {
        this.workerBusy = false;
        const { ok, jobId, effectId, width, height, buffer } = event.data || {};
        if (!ok || !buffer || !this.workerResultCtx || !this.workerResultCanvas) return;
        if (jobId !== this.workerJobId) return;

        if (this.workerResultCanvas.width < width || this.workerResultCanvas.height < height) {
          this.workerResultCanvas.width = Math.max(this.workerResultCanvas.width, width);
          this.workerResultCanvas.height = Math.max(this.workerResultCanvas.height, height);
        }

        const imgData = new ImageData(new Uint8ClampedArray(buffer), width, height);
        this.workerResultCtx.putImageData(imgData, 0, 0);
        this.workerCacheMeta = { effectId, width, height, timestampMs: performance.now() };
      };
      this.worker.onerror = () => {
        this.disposeWorker();
      };
    } catch {
      this.worker = null;
    }
  }

  disposeWorker() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.workerBusy = false;
    this.workerCacheMeta = null;
  }

  setProcessingScale(scale) {
    this.processingScale = Math.min(1.0, Math.max(0.5, Number(scale) || 1.0));
    this.workerCacheMeta = null;
  }

  setActiveEffect(effectId) {
    const activated = super.setActiveEffect(effectId);
    if (activated) {
      this.workerCacheMeta = null;
    }
    return activated;
  }

  setAdjustments(partial = {}) {
    super.setAdjustments(partial);
    this.workerCacheMeta = null;
  }

  _createOffscreenCanvas() {
    if (typeof document === "undefined") return null;
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    return canvas;
  }

  _ensureCanvasCapacity(reqW, reqH) {
    if (this.workCanvas && this.scratchCanvas) {
      if (this.workCanvas.width < reqW || this.workCanvas.height < reqH) {
        this.workCanvas.width = Math.max(this.workCanvas.width, reqW);
        this.workCanvas.height = Math.max(this.workCanvas.height, reqH);
      }

      if (this.scratchCanvas.width < reqW || this.scratchCanvas.height < reqH) {
        this.scratchCanvas.width = Math.max(this.scratchCanvas.width, reqW);
        this.scratchCanvas.height = Math.max(this.scratchCanvas.height, reqH);
      }
    }

    this._ensurePixelBuffers(reqW, reqH);
  }

  applyEffect(targetCtx, videoElement, frame, options = {}) {
    if (
      !targetCtx ||
      !this.workCtx ||
      !videoElement ||
      videoElement.readyState < 2 ||
      videoElement.videoWidth === 0 ||
      !frame?.boundingBox
    ) {
      return;
    }

    const canvasW = targetCtx.canvas.width;
    const canvasH = targetCtx.canvas.height;
    const box = frame.boundingBox;

    const rx = Math.max(0, Math.floor(box.x));
    const ry = Math.max(0, Math.floor(box.y));
    const maxRight = Math.min(canvasW, Math.ceil(box.x + box.width));
    const maxBottom = Math.min(canvasH, Math.ceil(box.y + box.height));
    const rw = maxRight - rx;
    const rh = maxBottom - ry;

    if (rw < 2 || rh < 2) return;

    const procW = Math.max(2, Math.round(rw * this.processingScale));
    const procH = Math.max(2, Math.round(rh * this.processingScale));
    this._ensureCanvasCapacity(procW, procH);

    const videoW = videoElement.videoWidth;
    const videoH = videoElement.videoHeight;
    const scaleX = videoW / canvasW;
    const scaleY = videoH / canvasH;
    const mirrored = options.mirrored !== false;

    const sw = Math.max(1, rw * scaleX);
    const sh = Math.max(1, rh * scaleY);
    const sy = ry * scaleY;
    const sx = mirrored ? Math.max(0, (canvasW - (rx + rw)) * scaleX) : rx * scaleX;

    this.workCtx.save();
    if (mirrored) {
      this.workCtx.translate(procW, 0);
      this.workCtx.scale(-1, 1);
    }
    this.workCtx.drawImage(videoElement, sx, sy, sw, sh, 0, 0, procW, procH);
    this.workCtx.restore();

    const intensity = this.adjustments.intensity / 100;
    const activeMeta = this.getActiveEffect();

    if (this.activeEffectId === "blur") {
      this._applyToneAdjustmentsOnCanvas(procW, procH, activeMeta.supportsSaturation);
      this.applyBlur(this.workCtx, procW, procH, intensity);
    } else if (this.activeEffectId === "pixelate") {
      this._applyToneAdjustmentsOnCanvas(procW, procH, activeMeta.supportsSaturation);
      this.applyPixelate(this.workCtx, procW, procH, intensity);
    } else {
      const imageData = this.workCtx.getImageData(0, 0, procW, procH);

      const canUseWorker =
        this.worker &&
        !this.workerBusy &&
        frame.isLocked &&
        this.activeEffectId !== "ascii";

      if (canUseWorker) {
        this.workerBusy = true;
        this.workerJobId += 1;
        const copyBuffer = imageData.data.buffer.slice(0);
        this.worker.postMessage(
          {
            jobId: this.workerJobId,
            effectId: this.activeEffectId,
            width: procW,
            height: procH,
            adjustments: this.getAdjustments(),
            buffer: copyBuffer,
          },
          [copyBuffer]
        );

        const cache = this.workerCacheMeta;
        if (
          cache &&
          cache.effectId === this.activeEffectId &&
          cache.width === procW &&
          cache.height === procH
        ) {
          targetCtx.drawImage(this.workerResultCanvas, 0, 0, procW, procH, rx, ry, rw, rh);
          return;
        }
      }

      this._applyToneAdjustments(imageData.data, activeMeta.supportsSaturation);

      if (this.activeEffectId === "ascii") {
        this.applyAscii(this.workCtx, imageData, procW, procH, intensity);
      } else {
        this._dispatchPixelEffect(imageData, procW, procH, intensity);
        this.workCtx.putImageData(imageData, 0, 0);
      }
    }

    targetCtx.drawImage(this.workCanvas, 0, 0, procW, procH, rx, ry, rw, rh);
  }

  _applyToneAdjustmentsOnCanvas(width, height, applySaturation) {
    const hasTone = this.adjustments.brightness !== 0 || this.adjustments.contrast !== 0;
    const hasSat = applySaturation && this.adjustments.saturation !== 100;
    if (!hasTone && !hasSat) return;

    const imageData = this.workCtx.getImageData(0, 0, width, height);
    this._applyToneAdjustments(imageData.data, applySaturation);
    this.workCtx.putImageData(imageData, 0, 0);
  }

  applyAscii(ctx, imageData, width, height, intensity) {
    const data = imageData.data;
    const cellSize = Math.max(7, Math.round(13 - 5 * intensity));
    const rampLen = ASCII_RAMP.length - 1;

    ctx.save();
    ctx.fillStyle = "#050912";
    ctx.fillRect(0, 0, width, height);
    ctx.font = `700 ${cellSize}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (let y = 0; y < height; y += cellSize) {
      const sampleY = Math.min(height - 1, y + (cellSize >> 1));
      const rowBase = sampleY * width * 4;

      for (let x = 0; x < width; x += cellSize) {
        const sampleX = Math.min(width - 1, x + (cellSize >> 1));
        const idx = rowBase + sampleX * 4;

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = (77 * r + 150 * g + 29 * b) >> 8;

        const charIndex = Math.round((lum / 255) * rampLen);
        const ch = ASCII_RAMP[charIndex];
        if (ch === " ") continue;

        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillText(ch, x + cellSize * 0.5, y + cellSize * 0.5);
      }
    }

    ctx.restore();
  }

  applyPixelate(ctx, width, height, intensity) {
    if (intensity <= 0 || !this.scratchCtx) return;
    const blockSize = Math.max(2, Math.round(2 + 22 * intensity));
    const smallW = Math.max(1, Math.floor(width / blockSize));
    const smallH = Math.max(1, Math.floor(height / blockSize));

    this.scratchCtx.save();
    this.scratchCtx.imageSmoothingEnabled = true;
    this.scratchCtx.clearRect(0, 0, smallW, smallH);
    this.scratchCtx.drawImage(this.workCanvas, 0, 0, width, height, 0, 0, smallW, smallH);
    this.scratchCtx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.scratchCanvas, 0, 0, smallW, smallH, 0, 0, width, height);
    ctx.restore();
  }

  applyBlur(ctx, width, height, intensity) {
    if (intensity <= 0 || !this.scratchCtx) return;
    const radius = Math.max(1, Math.round(16 * intensity));

    if ("filter" in this.scratchCtx) {
      this.scratchCtx.save();
      this.scratchCtx.clearRect(0, 0, width, height);
      this.scratchCtx.filter = `blur(${radius}px)`;
      this.scratchCtx.drawImage(this.workCanvas, 0, 0, width, height, 0, 0, width, height);
      this.scratchCtx.restore();

      ctx.save();
      ctx.drawImage(this.scratchCanvas, 0, 0, width, height, 0, 0, width, height);
      ctx.restore();
      return;
    }

    const factor = Math.max(2, Math.round(radius * 0.8));
    const smallW = Math.max(1, Math.floor(width / factor));
    const smallH = Math.max(1, Math.floor(height / factor));

    this.scratchCtx.save();
    this.scratchCtx.imageSmoothingEnabled = true;
    this.scratchCtx.clearRect(0, 0, smallW, smallH);
    this.scratchCtx.drawImage(this.workCanvas, 0, 0, width, height, 0, 0, smallW, smallH);
    this.scratchCtx.restore();

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.scratchCanvas, 0, 0, smallW, smallH, 0, 0, width, height);
    ctx.restore();
  }
}
