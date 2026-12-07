import { PixelEffectsProcessor } from "./pixelEffects.js";

const workerProcessor = new PixelEffectsProcessor();

/**
 * Web Worker message handler for off-main-thread pixel buffer effects.
 * Receives transferred ImageData ArrayBuffers, processes them using
 * PixelEffectsProcessor, and transfers the buffer back zero-copy.
 */
self.onmessage = (event) => {
  const { jobId, effectId, width, height, adjustments, buffer } = event.data || {};
  if (!buffer || !width || !height) return;

  try {
    workerProcessor.setActiveEffect(effectId);
    workerProcessor.setAdjustments(adjustments);
    workerProcessor._ensurePixelBuffers(width, height);

    const data = new Uint8ClampedArray(buffer);
    const activeMeta = workerProcessor.getActiveEffect();
    workerProcessor._applyToneAdjustments(data, activeMeta.supportsSaturation);

    const imageDataLike = { width, height, data };
    const intensity = (adjustments?.intensity ?? 100) / 100;
    workerProcessor._dispatchPixelEffect(imageDataLike, width, height, intensity);

    self.postMessage(
      { ok: true, jobId, effectId, width, height, buffer: data.buffer },
      [data.buffer]
    );
  } catch (error) {
    self.postMessage({
      ok: false,
      jobId,
      message: error?.message || "Worker effect processing failed.",
    });
  }
};
