/**
 * Catalog of the 12 supported visual effects rendered inside the Finger Frame.
 */
export const EFFECT_CATALOG = Object.freeze([
  { id: "glitch", name: "Glitch", description: "RGB channel shift", icon: "⚡", supportsSaturation: true },
  { id: "thermal", name: "Thermal", description: "Infrared heat map", icon: "🌡️", supportsSaturation: false },
  { id: "anime", name: "Anime", description: "Cel-shaded lines", icon: "✨", supportsSaturation: true },
  { id: "ascii", name: "ASCII", description: "Character matrix", icon: "⌨️", supportsSaturation: true },
  { id: "pixelate", name: "Pixelate", description: "8-bit mosaic blocks", icon: "▦", supportsSaturation: true },
  { id: "neon", name: "Neon", description: "Cyber glow contours", icon: "💠", supportsSaturation: true },
  { id: "grayscale", name: "Grayscale", description: "Pure monochrome", icon: "◐", supportsSaturation: false },
  { id: "invert", name: "Invert", description: "Negative spectrum", icon: "◑", supportsSaturation: true },
  { id: "vintage", name: "Vintage", description: "Warm sepia grain", icon: "🎞️", supportsSaturation: true },
  { id: "night-vision", name: "Night Vision", description: "Phosphor green HUD", icon: "👁️", supportsSaturation: false },
  { id: "edge-detection", name: "Edge Detection", description: "Sobel structural outline", icon: "◫", supportsSaturation: false },
  { id: "blur", name: "Blur", description: "Gaussian depth soften", icon: "💧", supportsSaturation: true },
]);

export const ASCII_RAMP = " .:-=+*#%@";

export function clampByte(value) {
  return value < 0 ? 0 : value > 255 ? 255 : value | 0;
}

export function buildThermalLUT() {
  const stops = [
    [0.0, 11, 7, 66],
    [0.28, 126, 3, 168],
    [0.55, 219, 58, 77],
    [0.8, 249, 152, 32],
    [1.0, 252, 253, 191],
  ];

  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let k = 0; k < stops.length - 1; k++) {
      if (t >= stops[k][0] && t <= stops[k + 1][0]) {
        s0 = stops[k];
        s1 = stops[k + 1];
        break;
      }
    }
    const span = Math.max(s1[0] - s0[0], 1e-5);
    const localT = (t - s0[0]) / span;
    const base = i * 3;
    lut[base] = Math.round(s0[1] + (s1[1] - s0[1]) * localT);
    lut[base + 1] = Math.round(s0[2] + (s1[2] - s0[2]) * localT);
    lut[base + 2] = Math.round(s0[3] + (s1[3] - s0[3]) * localT);
  }
  return lut;
}

/**
 * PixelEffectsProcessor
 * Pure pixel-buffer & LUT processor shared by the main-thread EffectsEngine
 * and the off-thread effectsWorker.js (with zero Worker self-references).
 */
export class PixelEffectsProcessor {
  constructor(defaultEffectId = "glitch") {
    this.catalog = EFFECT_CATALOG;
    this.activeEffectId = this.isValidEffect(defaultEffectId) ? defaultEffectId : "glitch";

    this.adjustments = {
      intensity: 100,
      brightness: 0,
      contrast: 0,
      saturation: 100,
    };

    this.lumaBuffer = new Uint8Array(0);
    this.rowBuffer = new Uint8ClampedArray(0);
    this.thermalLUT = buildThermalLUT();
    this.toneLUT = new Uint8Array(256);
    this._rebuildToneLUT();
  }

  isValidEffect(effectId) {
    return this.catalog.some((effect) => effect.id === effectId);
  }

  setActiveEffect(effectId) {
    if (!this.isValidEffect(effectId)) {
      return null;
    }
    this.activeEffectId = effectId;
    return this.getActiveEffect();
  }

  getActiveEffect() {
    return this.catalog.find((effect) => effect.id === this.activeEffectId) || this.catalog[0];
  }

  setAdjustments(partial = {}) {
    if (partial.intensity !== undefined) {
      this.adjustments.intensity = Math.min(100, Math.max(0, Number(partial.intensity)));
    }
    if (partial.brightness !== undefined) {
      this.adjustments.brightness = Math.min(50, Math.max(-50, Number(partial.brightness)));
    }
    if (partial.contrast !== undefined) {
      this.adjustments.contrast = Math.min(50, Math.max(-50, Number(partial.contrast)));
    }
    if (partial.saturation !== undefined) {
      this.adjustments.saturation = Math.min(200, Math.max(0, Number(partial.saturation)));
    }
    this._rebuildToneLUT();
  }

  getAdjustments() {
    return { ...this.adjustments };
  }

  _rebuildToneLUT() {
    const brightnessOffset = (this.adjustments.brightness / 50) * 85;
    const c = (this.adjustments.contrast / 50) * 127;
    const contrastFactor = (259 * (c + 255)) / (255 * (259 - c));

    for (let i = 0; i < 256; i++) {
      const val = contrastFactor * (i + brightnessOffset - 128) + 128;
      this.toneLUT[i] = clampByte(val);
    }
  }

  _ensurePixelBuffers(reqW, reqH) {
    const neededPixels = reqW * reqH;
    if (this.lumaBuffer.length < neededPixels) {
      this.lumaBuffer = new Uint8Array(neededPixels);
    }

    const neededRowBytes = reqW * 4;
    if (this.rowBuffer.length < neededRowBytes) {
      this.rowBuffer = new Uint8ClampedArray(neededRowBytes);
    }
  }

  _applyToneAdjustments(data, applySaturation) {
    const hasTone = this.adjustments.brightness !== 0 || this.adjustments.contrast !== 0;
    const hasSat = applySaturation && this.adjustments.saturation !== 100;
    if (!hasTone && !hasSat) return;

    const sat = this.adjustments.saturation / 100;
    const lut = this.toneLUT;

    for (let i = 0; i < data.length; i += 4) {
      let r = hasTone ? lut[data[i]] : data[i];
      let g = hasTone ? lut[data[i + 1]] : data[i + 1];
      let b = hasTone ? lut[data[i + 2]] : data[i + 2];

      if (hasSat) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        r = clampByte(lum + (r - lum) * sat);
        g = clampByte(lum + (g - lum) * sat);
        b = clampByte(lum + (b - lum) * sat);
      }

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }

  _fillLumaBuffer(data, pixelCount) {
    const luma = this.lumaBuffer;
    for (let p = 0, i = 0; p < pixelCount; p++, i += 4) {
      luma[p] = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
    }
  }

  _dispatchPixelEffect(imageData, width, height, intensity) {
    switch (this.activeEffectId) {
      case "glitch":
        this.applyGlitch(imageData, width, height, intensity);
        break;
      case "thermal":
        this.applyThermal(imageData, width, height, intensity);
        break;
      case "anime":
        this.applyAnime(imageData, width, height, intensity);
        break;
      case "neon":
        this.applyNeon(imageData, width, height, intensity);
        break;
      case "grayscale":
        this.applyGrayscale(imageData, width, height, intensity);
        break;
      case "invert":
        this.applyInvert(imageData, width, height, intensity);
        break;
      case "vintage":
        this.applyVintage(imageData, width, height, intensity);
        break;
      case "night-vision":
        this.applyNightVision(imageData, width, height, intensity);
        break;
      case "edge-detection":
        this.applyEdgeDetection(imageData, width, height, intensity);
        break;
      default:
        break;
    }
  }

  applyGlitch(imageData, width, height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const rowBytes = width * 4;
    const rowCopy = this.rowBuffer;
    const shift = Math.max(2, Math.round(14 * intensity));
    const timeTick = Math.floor(performance.now() / 90);

    for (let y = 0; y < height; y++) {
      const band = y >> 4;
      const bandHash = Math.sin(band * 12.9898 + timeTick * 78.233) * 43758.5453;
      const frac = bandHash - Math.floor(bandHash);
      const bandJitter = frac > 0.82 ? Math.round((frac - 0.82) * 120 * intensity) : 0;

      const rowOffset = y * rowBytes;
      const scanDim = y % 3 === 0 ? 0.88 : 1;

      rowCopy.set(data.subarray(rowOffset, rowOffset + rowBytes));

      for (let x = 0; x < width; x++) {
        const dstIdx = rowOffset + x * 4;
        const srcRx = Math.min(width - 1, Math.max(0, x - shift + bandJitter));
        const srcGx = Math.min(width - 1, Math.max(0, x + bandJitter));
        const srcBx = Math.min(width - 1, Math.max(0, x + shift + bandJitter));

        data[dstIdx] = clampByte(rowCopy[srcRx * 4] * scanDim);
        data[dstIdx + 1] = clampByte(rowCopy[srcGx * 4 + 1] * scanDim);
        data[dstIdx + 2] = clampByte(rowCopy[srcBx * 4 + 2] * scanDim);
      }
    }
  }

  applyThermal(imageData, _width, _height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const lut = this.thermalLUT;
    const inv = 1 - intensity;

    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = (77 * r + 150 * g + 29 * b) >> 8;
      const lutBase = lum * 3;

      data[i] = r * inv + lut[lutBase] * intensity;
      data[i + 1] = g * inv + lut[lutBase + 1] * intensity;
      data[i + 2] = b * inv + lut[lutBase + 2] * intensity;
    }
  }

  applyAnime(imageData, width, height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const pixelCount = width * height;
    this._fillLumaBuffer(data, pixelCount);

    const luma = this.lumaBuffer;
    const levels = Math.max(4, Math.round(7 - 3 * intensity));
    const step = 255 / (levels - 1);
    const edgeThreshold = Math.round(115 - 35 * intensity);

    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        const idx = p * 4;

        const gx =
          -luma[p - width - 1] + luma[p - width + 1] -
          2 * luma[p - 1] + 2 * luma[p + 1] -
          luma[p + width - 1] + luma[p + width + 1];
        const gy =
          -luma[p - width - 1] - 2 * luma[p - width] - luma[p - width + 1] +
          luma[p + width - 1] + 2 * luma[p + width] + luma[p + width + 1];

        const edge = Math.abs(gx) + Math.abs(gy);
        if (edge > edgeThreshold) {
          const inkMix = Math.min(1, ((edge - edgeThreshold) / 140) * intensity);
          data[idx] = data[idx] * (1 - inkMix) + 14 * inkMix;
          data[idx + 1] = data[idx + 1] * (1 - inkMix) + 16 * inkMix;
          data[idx + 2] = data[idx + 2] * (1 - inkMix) + 28 * inkMix;
        } else {
          const qr = Math.round(data[idx] / step) * step;
          const qg = Math.round(data[idx + 1] / step) * step;
          const qb = Math.round(data[idx + 2] / step) * step;
          const avg = (qr + qg + qb) / 3;
          const boost = 1 + 0.25 * intensity;

          data[idx] = clampByte(data[idx] * (1 - intensity) + (avg + (qr - avg) * boost) * intensity);
          data[idx + 1] = clampByte(data[idx + 1] * (1 - intensity) + (avg + (qg - avg) * boost) * intensity);
          data[idx + 2] = clampByte(data[idx + 2] * (1 - intensity) + (avg + (qb - avg) * boost) * intensity);
        }
      }
    }
  }

  applyNeon(imageData, width, height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const pixelCount = width * height;
    this._fillLumaBuffer(data, pixelCount);
    const luma = this.lumaBuffer;
    const gain = 1.15 + 1.1 * intensity;

    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        const idx = p * 4;

        const gx =
          -luma[p - width - 1] + luma[p - width + 1] -
          2 * luma[p - 1] + 2 * luma[p + 1] -
          luma[p + width - 1] + luma[p + width + 1];
        const gy =
          -luma[p - width - 1] - 2 * luma[p - width] - luma[p - width + 1] +
          luma[p + width - 1] + 2 * luma[p + width] + luma[p + width + 1];

        const mag = Math.min(255, (Math.abs(gx) + Math.abs(gy)) * 0.55 * gain);
        const normX = Math.min(1, Math.abs(gx) / 255);
        const normY = Math.min(1, Math.abs(gy) / 255);

        const nr = clampByte(mag * (0.35 + 0.65 * normY));
        const ng = clampByte(mag * (0.25 + 0.75 * normX));
        const nb = clampByte(Math.min(255, mag * 1.15));

        const inv = 1 - intensity;
        data[idx] = data[idx] * inv + nr * intensity;
        data[idx + 1] = data[idx + 1] * inv + ng * intensity;
        data[idx + 2] = data[idx + 2] * inv + nb * intensity;
      }
    }
  }

  applyGrayscale(imageData, _width, _height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const inv = 1 - intensity;

    for (let i = 0; i < data.length; i += 4) {
      const lum = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
      data[i] = data[i] * inv + lum * intensity;
      data[i + 1] = data[i + 1] * inv + lum * intensity;
      data[i + 2] = data[i + 2] * inv + lum * intensity;
    }
  }

  applyInvert(imageData, _width, _height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const inv = 1 - intensity;

    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i] * inv + (255 - data[i]) * intensity;
      data[i + 1] = data[i + 1] * inv + (255 - data[i + 1]) * intensity;
      data[i + 2] = data[i + 2] * inv + (255 - data[i + 2]) * intensity;
    }
  }

  applyVintage(imageData, width, height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const inv = 1 - intensity;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxDistSq = cx * cx + cy * cy || 1;
    const grainAmp = 20 * intensity;

    for (let y = 0; y < height; y++) {
      const dy = y - cy;
      const dySq = dy * dy;
      const rowOffset = y * width * 4;

      for (let x = 0; x < width; x++) {
        const idx = rowOffset + x * 4;
        const dx = x - cx;
        const vignette = 1 - 0.35 * ((dx * dx + dySq) / maxDistSq) * intensity;

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const grain = (Math.random() - 0.5) * grainAmp;
        const sr = clampByte((r * 0.393 + g * 0.769 + b * 0.189) * vignette + grain);
        const sg = clampByte((r * 0.349 + g * 0.686 + b * 0.168) * vignette + grain);
        const sb = clampByte((r * 0.272 + g * 0.534 + b * 0.131) * vignette + grain);

        data[idx] = r * inv + sr * intensity;
        data[idx + 1] = g * inv + sg * intensity;
        data[idx + 2] = b * inv + sb * intensity;
      }
    }
  }

  applyNightVision(imageData, width, height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const inv = 1 - intensity;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxDistSq = cx * cx + cy * cy || 1;

    for (let y = 0; y < height; y++) {
      const scanline = y % 3 === 0 ? 0.84 : 1.04;
      const dy = y - cy;
      const dySq = dy * dy;
      const rowOffset = y * width * 4;

      for (let x = 0; x < width; x++) {
        const idx = rowOffset + x * 4;
        const dx = x - cx;
        const vignette = 1 - 0.28 * ((dx * dx + dySq) / maxDistSq);

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = (77 * r + 150 * g + 29 * b) >> 8;
        const noise = (Math.random() - 0.5) * 28;
        const boosted = Math.min(255, lum * 1.25 + 14 + noise) * scanline * vignette;

        const nr = clampByte(boosted * 0.18);
        const ng = clampByte(boosted * 1.05);
        const nb = clampByte(boosted * 0.26);

        data[idx] = r * inv + nr * intensity;
        data[idx + 1] = g * inv + ng * intensity;
        data[idx + 2] = b * inv + nb * intensity;
      }
    }
  }

  applyEdgeDetection(imageData, width, height, intensity) {
    if (intensity <= 0) return;
    const data = imageData.data;
    const pixelCount = width * height;
    this._fillLumaBuffer(data, pixelCount);
    const luma = this.lumaBuffer;
    const gain = 0.4 + 0.75 * intensity;
    const inv = 1 - intensity;

    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const p = row + x;
        const idx = p * 4;

        const gx =
          -luma[p - width - 1] + luma[p - width + 1] -
          2 * luma[p - 1] + 2 * luma[p + 1] -
          luma[p + width - 1] + luma[p + width + 1];
        const gy =
          -luma[p - width - 1] - 2 * luma[p - width] - luma[p - width + 1] +
          luma[p + width - 1] + 2 * luma[p + width] + luma[p + width + 1];

        const mag = clampByte((Math.abs(gx) + Math.abs(gy)) * gain);
        data[idx] = data[idx] * inv + mag * intensity;
        data[idx + 1] = data[idx + 1] * inv + mag * intensity;
        data[idx + 2] = data[idx + 2] * inv + mag * intensity;
      }
    }
  }
}
