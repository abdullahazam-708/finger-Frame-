import { GESTURE_STATES } from "./gestureRecognition.js";

const DEFAULT_FRAME_OPTIONS = Object.freeze({
  cornerSmoothAlpha: 0.38,
  minEdgeLengthPx: 28,
  minPolygonAreaPx2: 1200,
  bracketLengthRatio: 0.18,
  minBracketPx: 14,
  maxBracketPx: 34,
});

/**
 * Computes 2D Euclidean distance between two points.
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {number}
 */
function distance2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Computes signed area of a 2D polygon using the shoelace formula.
 * Positive area corresponds to clockwise winding in Canvas coordinates (+y down).
 * @param {Array<{ x: number, y: number }>} points
 * @returns {number}
 */
function computePolygonArea(points) {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const curr = points[i];
    const next = points[(i + 1) % points.length];
    sum += curr.x * next.y - next.x * curr.y;
  }
  return Math.abs(sum) * 0.5;
}

/**
 * FrameGenerator
 * Computes a non-self-intersecting, rotation-aware quadrilateral from the
 * four framing fingertips (left/right thumb tips & index fingertips),
 * smooths corner motion, locks geometry on air-pinch, and renders the
 * transparent clipped viewport + frame-ready visual indicators on Canvas 2D.
 */
export class FrameGenerator {
  /**
   * @param {HTMLCanvasElement} canvasElement
   * @param {Partial<typeof DEFAULT_FRAME_OPTIONS>} [options]
   */
  constructor(canvasElement = null, options = {}) {
    this.canvas = canvasElement;
    this.ctx = canvasElement ? canvasElement.getContext("2d") : null;
    this.options = { ...DEFAULT_FRAME_OPTIONS, ...options };

    this.showGuides = true;
    this.currentFrame = null;
    this.smoothedCorners = null;
    this.lockedFrame = null;
  }

  /**
   * Attaches or updates the target Canvas 2D overlay element.
   * @param {HTMLCanvasElement | null} canvasElement
   */
  setCanvasElement(canvasElement) {
    this.canvas = canvasElement;
    this.ctx = canvasElement ? canvasElement.getContext("2d") : null;
  }

  /**
   * Synchronizes internal canvas resolution with container or video dimensions.
   * @param {number} width
   * @param {number} height
   * @returns {{ width: number, height: number } | null}
   */
  resize(width, height) {
    if (!this.canvas) return null;
    const safeWidth = Math.max(1, Math.floor(width));
    const safeHeight = Math.max(1, Math.floor(height));

    if (this.canvas.width !== safeWidth || this.canvas.height !== safeHeight) {
      this.canvas.width = safeWidth;
      this.canvas.height = safeHeight;
    }

    return { width: this.canvas.width, height: this.canvas.height };
  }

  /**
   * Aligns Canvas 2D buffer resolution directly to the active webcam stream.
   * @param {HTMLVideoElement} videoElement
   * @returns {{ width: number, height: number } | null}
   */
  syncToVideo(videoElement) {
    if (!videoElement || !videoElement.videoWidth || !videoElement.videoHeight) {
      return null;
    }
    return this.resize(videoElement.videoWidth, videoElement.videoHeight);
  }

  /**
   * Toggles visibility of AR frame corner brackets and telemetry badges.
   * @param {boolean} visible
   */
  setShowGuides(visible) {
    this.showGuides = Boolean(visible);
  }

  /**
   * Clears the Canvas 2D overlay.
   */
  clear() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Resets cached smoothed and locked frame geometry.
   */
  reset() {
    this.currentFrame = null;
    this.smoothedCorners = null;
    this.lockedFrame = null;
  }

  /**
   * Extracts the four framing fingertips (left thumb, left index, right thumb, right index)
   * from GestureRecognizer anchors.
   * @param {Object | null} gestureResult
   * @returns {{
   *   leftThumb: { x: number, y: number },
   *   leftIndex: { x: number, y: number },
   *   rightThumb: { x: number, y: number },
   *   rightIndex: { x: number, y: number },
   *   points: Array<{ x: number, y: number, role: string }>
   * } | null}
   */
  extractFourFingertips(gestureResult) {
    const anchors = gestureResult?.anchors;
    if (!anchors?.leftHand || !anchors?.rightHand) {
      return null;
    }

    const handA = anchors.leftHand;
    const handB = anchors.rightHand;

    let leftHand = handA;
    let rightHand = handB;

    if (handA.handedness === "Right" && handB.handedness === "Left") {
      leftHand = handB;
      rightHand = handA;
    }

    if (
      !leftHand.thumbTip ||
      !leftHand.indexTip ||
      !rightHand.thumbTip ||
      !rightHand.indexTip
    ) {
      return null;
    }

    const leftThumb = { x: leftHand.thumbTip.x, y: leftHand.thumbTip.y, role: "leftThumb" };
    const leftIndex = { x: leftHand.indexTip.x, y: leftHand.indexTip.y, role: "leftIndex" };
    const rightThumb = { x: rightHand.thumbTip.x, y: rightHand.thumbTip.y, role: "rightThumb" };
    const rightIndex = { x: rightHand.indexTip.x, y: rightHand.indexTip.y, role: "rightIndex" };

    return {
      leftThumb,
      leftIndex,
      rightThumb,
      rightIndex,
      points: [leftThumb, leftIndex, rightThumb, rightIndex],
    };
  }

  /**
   * Orders 4 arbitrary fingertip points into a non-self-intersecting clockwise
   * quadrilateral using centroid polar-angle sorting, then selects the cyclic
   * starting corner for temporal continuity across rotations.
   * @param {Array<{ x: number, y: number }>} points
   * @returns {Array<{ x: number, y: number }> | null}
   */
  orderCorners(points) {
    if (!Array.isArray(points) || points.length !== 4) {
      return null;
    }

    const cx = points.reduce((sum, p) => sum + p.x, 0) / 4;
    const cy = points.reduce((sum, p) => sum + p.y, 0) / 4;

    // Polar-angle sort around centroid prevents crossed / hourglass edges at any angle
    const sorted = [...points].sort((a, b) => {
      const angleA = Math.atan2(a.y - cy, a.x - cx);
      const angleB = Math.atan2(b.y - cy, b.x - cx);
      return angleA - angleB;
    });

    // Pick cyclic start index: match previous frame's top-left corner when tracking
    // continuously (handles >45 deg rotation), or pick top-leftmost (min x + y) initially.
    let bestStartIdx = 0;

    if (this.smoothedCorners && this.smoothedCorners.length === 4) {
      let bestCost = Infinity;
      for (let shift = 0; shift < 4; shift++) {
        let cost = 0;
        for (let i = 0; i < 4; i++) {
          cost += distance2D(sorted[(i + shift) % 4], this.smoothedCorners[i]);
        }
        if (cost < bestCost) {
          bestCost = cost;
          bestStartIdx = shift;
        }
      }
    } else {
      let minSum = Infinity;
      for (let i = 0; i < 4; i++) {
        const score = sorted[i].x + sorted[i].y;
        if (score < minSum) {
          minSum = score;
          bestStartIdx = i;
        }
      }
    }

    const ordered = [];
    for (let i = 0; i < 4; i++) {
      const pt = sorted[(i + bestStartIdx) % 4];
      ordered.push({ x: pt.x, y: pt.y });
    }

    // Validate minimum edge lengths and polygon area to reject degenerate slivers
    for (let i = 0; i < 4; i++) {
      const edgeLen = distance2D(ordered[i], ordered[(i + 1) % 4]);
      if (edgeLen < this.options.minEdgeLengthPx) {
        return null;
      }
    }

    if (computePolygonArea(ordered) < this.options.minPolygonAreaPx2) {
      return null;
    }

    return ordered;
  }

  /**
   * Computes and smooths the active virtual frame from GestureRecognizer output.
   * Respects air-pinch locking (PINCHED), frame readiness (FRAME_READY),
   * and graceful disappearance holds.
   * @param {Object | null} gestureResult
   * @returns {Object | null}
   */
  computeFrame(gestureResult) {
    if (!gestureResult || !gestureResult.isFraming) {
      this.reset();
      return null;
    }

    // Hold locked geometry frozen while in PINCHED state
    if (gestureResult.state === GESTURE_STATES.PINCHED && this.lockedFrame) {
      this.currentFrame = {
        ...this.lockedFrame,
        state: GESTURE_STATES.PINCHED,
        isLocked: true,
        isGraceHold: Boolean(gestureResult.isGraceHold),
      };
      return this.currentFrame;
    }

    const extracted = this.extractFourFingertips(gestureResult);
    if (!extracted) {
      return this.currentFrame;
    }

    const orderedCorners = this.orderCorners(extracted.points);
    if (!orderedCorners) {
      // Keep previous valid frame briefly if tracking becomes momentarily degenerate
      if (this.currentFrame) {
        return {
          ...this.currentFrame,
          isGraceHold: Boolean(gestureResult.isGraceHold),
        };
      }
      return null;
    }

    // Smooth corner coordinates via EMA
    const alpha = this.options.cornerSmoothAlpha;
    if (!this.smoothedCorners) {
      this.smoothedCorners = orderedCorners.map((c) => ({ x: c.x, y: c.y }));
    } else {
      this.smoothedCorners = orderedCorners.map((c, idx) => ({
        x: this.smoothedCorners[idx].x + alpha * (c.x - this.smoothedCorners[idx].x),
        y: this.smoothedCorners[idx].y + alpha * (c.y - this.smoothedCorners[idx].y),
      }));
    }

    const frame = this._buildFrameMetrics(this.smoothedCorners, gestureResult);

    if (gestureResult.state === GESTURE_STATES.PINCHED) {
      this.lockedFrame = frame;
    } else {
      this.lockedFrame = null;
    }

    this.currentFrame = frame;
    return frame;
  }

  /**
   * Computes centroid, bounding box, rotation angle, and area for the 4 corners.
   * @param {Array<{ x: number, y: number }>} corners
   * @param {Object} gestureResult
   * @returns {Object}
   */
  _buildFrameMetrics(corners, gestureResult) {
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    const topEdgeDx = corners[1].x - corners[0].x;
    const topEdgeDy = corners[1].y - corners[0].y;
    const rotationRad = Math.atan2(topEdgeDy, topEdgeDx);
    const rotationDeg = Math.round((rotationRad * 180) / Math.PI);

    return {
      corners: corners.map((c) => ({ x: c.x, y: c.y })),
      centroid: {
        x: (xs[0] + xs[1] + xs[2] + xs[3]) / 4,
        y: (ys[0] + ys[1] + ys[2] + ys[3]) / 4,
      },
      boundingBox: {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      },
      topWidth: Math.round(distance2D(corners[0], corners[1])),
      sideHeight: Math.round(distance2D(corners[1], corners[2])),
      area: Math.round(computePolygonArea(corners)),
      rotationRad,
      rotationDeg,
      state: gestureResult.state,
      isLocked: gestureResult.state === GESTURE_STATES.PINCHED,
      isGraceHold: Boolean(gestureResult.isGraceHold),
    };
  }

  /**
   * Traces the 4-corner quadrilateral path on a Canvas 2D context.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Array<{ x: number, y: number }>} corners
   */
  tracePolygonPath(ctx, corners) {
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    ctx.lineTo(corners[1].x, corners[1].y);
    ctx.lineTo(corners[2].x, corners[2].y);
    ctx.lineTo(corners[3].x, corners[3].y);
    ctx.closePath();
  }

  /**
   * Renders the virtual floating quadrilateral, applies ctx.clip() for the
   * transparent interior (and optional interior callback for Phase 6 effects),
   * and draws rotated corner brackets and the frame-ready / locked indicator.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object | null} frame
   * @param {{
   *   activeEffect?: { id: string, name: string } | null,
   *   onRenderInterior?: (ctx: CanvasRenderingContext2D, frame: Object) => void
   * }} [options]
   */
  render(ctx, frame, options = {}) {
    if (!ctx || !frame || !frame.corners || frame.corners.length !== 4) {
      return;
    }

    const { corners, isLocked, isGraceHold } = frame;
    const strokeColor = isLocked ? "#fbbf24" : "#10b981";
    const glowColor = isLocked ? "rgba(251, 191, 36, 0.55)" : "rgba(16, 185, 129, 0.5)";
    const tintColor = isLocked ? "rgba(251, 191, 36, 0.06)" : "rgba(56, 189, 248, 0.05)";

    ctx.save();
    if (isGraceHold) {
      ctx.globalAlpha = 0.6;
    }

    // 1. Apply polygon clipping mask for the frame interior
    ctx.save();
    this.tracePolygonPath(ctx, corners);
    ctx.clip();

    if (typeof options.onRenderInterior === "function") {
      options.onRenderInterior(ctx, frame);
    } else {
      ctx.fillStyle = tintColor;
      ctx.fillRect(
        frame.boundingBox.x - 2,
        frame.boundingBox.y - 2,
        frame.boundingBox.width + 4,
        frame.boundingBox.height + 4
      );
    }
    ctx.restore();

    // 2. Draw crisp outer quadrilateral perimeter
    ctx.save();
    this.tracePolygonPath(ctx, corners);
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = isLocked ? 2.8 : 2;
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = isLocked ? 14 : 10;
    if (!isLocked) {
      ctx.setLineDash([8, 6]);
    }
    ctx.stroke();
    ctx.restore();

    // 3. Draw rotated corner brackets & frame-ready / locked indicator
    if (this.showGuides) {
      this._drawRotatedBrackets(ctx, corners, strokeColor);
      this._drawFrameBadge(ctx, frame, strokeColor, options.activeEffect);
    }

    ctx.restore();
  }

  /**
   * Draws L-shaped corner brackets aligned along the rotated quadrilateral edges.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Array<{ x: number, y: number }>} corners
   * @param {string} color
   */
  _drawRotatedBrackets(ctx, corners, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let i = 0; i < 4; i++) {
      const curr = corners[i];
      const prev = corners[(i + 3) % 4];
      const next = corners[(i + 1) % 4];

      const prevLen = Math.max(distance2D(curr, prev), 1);
      const nextLen = Math.max(distance2D(curr, next), 1);

      const armPrev = Math.min(
        this.options.maxBracketPx,
        Math.max(this.options.minBracketPx, prevLen * this.options.bracketLengthRatio)
      );
      const armNext = Math.min(
        this.options.maxBracketPx,
        Math.max(this.options.minBracketPx, nextLen * this.options.bracketLengthRatio)
      );

      const p1x = curr.x + ((prev.x - curr.x) / prevLen) * armPrev;
      const p1y = curr.y + ((prev.y - curr.y) / prevLen) * armPrev;
      const p2x = curr.x + ((next.x - curr.x) / nextLen) * armNext;
      const p2y = curr.y + ((next.y - curr.y) / nextLen) * armNext;

      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(curr.x, curr.y);
      ctx.lineTo(p2x, p2y);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Draws a visual frame-ready / locked status indicator anchored along the top edge.
   * @param {CanvasRenderingContext2D} ctx
   * @param {Object} frame
   * @param {string} accentColor
   * @param {{ name: string } | null | undefined} activeEffect
   */
  _drawFrameBadge(ctx, frame, accentColor, activeEffect) {
    const [tl, tr] = frame.corners;
    const midX = (tl.x + tr.x) / 2;
    const midY = (tl.y + tr.y) / 2;

    const stateTag = frame.isLocked ? "LOCKED" : "FRAME READY";
    const effectTag = activeEffect?.name ? ` · ${activeEffect.name}` : "";
    const dimsTag = ` · ${frame.topWidth}×${frame.sideHeight}`;
    const label = `${stateTag}${effectTag}${dimsTag}`;

    ctx.save();
    ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
    const textWidth = ctx.measureText(label).width;
    const padX = 10;
    const pillWidth = textWidth + padX * 2;
    const pillHeight = 22;

    const x = Math.min(Math.max(8, midX - pillWidth / 2), ctx.canvas.width - pillWidth - 8);
    const y = Math.max(8, midY - pillHeight - 10);

    ctx.fillStyle = "rgba(7, 11, 20, 0.88)";
    ctx.beginPath();
    ctx.roundRect(x, y, pillWidth, pillHeight, 999);
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.fillStyle = accentColor;
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + padX, y + pillHeight / 2 + 0.5);
    ctx.restore();
  }
}
