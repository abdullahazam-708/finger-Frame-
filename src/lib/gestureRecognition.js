/**
 * Canonical MediaPipe Hand Landmark indices used for hand-size normalization
 * and two-hand thumb/index framing gestures.
 */
export const HAND_LANDMARKS = Object.freeze({
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_FINGER_MCP: 5,
  INDEX_FINGER_PIP: 6,
  INDEX_FINGER_DIP: 7,
  INDEX_FINGER_TIP: 8,
  MIDDLE_FINGER_MCP: 9,
  PINKY_MCP: 17,
});

/**
 * Supported Phase 4 gesture state machine states.
 */
export const GESTURE_STATES = Object.freeze({
  NO_HANDS: "NO_HANDS",
  DETECTING: "DETECTING",
  FRAME_READY: "FRAME_READY",
  PINCHED: "PINCHED",
});

/**
 * Discrete transition events emitted once per debounced gesture action.
 */
export const GESTURE_EVENTS = Object.freeze({
  FRAME_LOCKED: "FRAME_LOCKED",
  FRAME_UNLOCKED: "FRAME_UNLOCKED",
  NEXT_EFFECT: "NEXT_EFFECT",
  PREV_EFFECT: "PREV_EFFECT",
});

const DEFAULT_OPTIONS = Object.freeze({
  // Hand-size-relative pinch hysteresis thresholds (distance(4, 8) / handScale)
  pinchEnterRatio: 0.30,
  pinchExitRatio: 0.42,
  minFramingPinchRatio: 0.36,

  // Minimum framing span formed by the 4 fingertips relative to average handScale
  minFrameWidthRatio: 0.45,
  minFrameHeightRatio: 0.28,

  // Adaptive EMA smoothing bounds (low alpha when still, high alpha on fast motion)
  emaMinAlpha: 0.22,
  emaMaxAlpha: 0.78,
  emaLowSpeedRatio: 0.02,
  emaHighSpeedRatio: 0.28,

  // Stability, debounce, and disappearance grace-period timings (ms)
  stabilitySpeedRatio: 0.16,
  stabilityHoldMs: 150,
  pinchConfirmFrames: 2,
  pinchDebounceMs: 150,
  disappearGraceMs: 450,

  // Optional 1-hand air-pinch effect switching
  enableEffectSwitchGesture: true,
  effectSwitchCooldownMs: 700,
});

/**
 * Computes 2D Euclidean distance between two landmark points.
 * @param {{ x: number, y: number }} a
 * @param {{ x: number, y: number }} b
 * @returns {number}
 */
function distance2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Clamps a numeric value to [min, max].
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * GestureRecognizer
 * Analyzes tracked hand landmarks using velocity-adaptive EMA smoothing,
 * hand-size-relative air-pinch detection with hysteresis/debounce,
 * and a 4-state gesture machine (NO_HANDS, DETECTING, FRAME_READY, PINCHED).
 */
export class GestureRecognizer {
  /**
   * @param {Partial<typeof DEFAULT_OPTIONS>} [options]
   */
  constructor(options = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.reset();
  }

  /**
   * Resets all smoothing buffers, pinch state, timers, and cached anchors.
   */
  reset() {
    this.state = GESTURE_STATES.NO_HANDS;
    this.smoothedByHand = new Map();
    this.perHandPinchState = new Map();
    this.prevTipSignature = null;

    this.stableSinceMs = null;
    this.lastTwoHandsSeenMs = null;
    this.lastHandsSeenMs = null;

    this.isFrameLocked = false;
    this.lastPinchToggleMs = 0;
    this.pinchHoldFrames = 0;
    this.releaseHoldFrames = 0;

    this.singleHandPinchFrames = 0;
    this.singleHandPinchLatched = false;
    this.lastEffectSwitchMs = 0;

    this.activeAnchors = null;
    this.lockedAnchors = null;
  }

  /**
   * Enables or disables optional 1-hand air-pinch effect switching.
   * @param {boolean} enabled
   */
  setEffectSwitchEnabled(enabled) {
    this.options.enableEffectSwitchGesture = Boolean(enabled);
    this.singleHandPinchFrames = 0;
    this.singleHandPinchLatched = false;
  }

  /**
   * Evaluates tracked hands from HandTracker and returns the current gesture state,
   * smoothed hand data, pinch metrics, and stable fingertip anchors.
   * @param {Array} hands - Output hands array from HandTracker.detect().
   * @param {number} [timestampMs]
   * @returns {Object}
   */
  analyze(hands = [], timestampMs = performance.now()) {
    const now = Number.isFinite(timestampMs) ? timestampMs : performance.now();

    if (!Array.isArray(hands) || hands.length === 0) {
      return this._handleNoHands(now);
    }

    this.lastHandsSeenMs = now;

    // Smooth landmarks per hand identity (Left / Right) using adaptive EMA
    const smoothedHands = hands.map((hand, idx) =>
      this._smoothAndMeasureHand(hand, idx, now)
    );

    // Prune stale EMA caches for hands no longer present beyond grace delay
    this._pruneStaleHandCaches(smoothedHands, now);

    // Single hand visible -> DETECTING (or grace hold if frame was active briefly)
    if (smoothedHands.length < 2) {
      return this._handleSingleHand(smoothedHands, now);
    }

    // Two hands visible
    this.lastTwoHandsSeenMs = now;
    this.singleHandPinchFrames = 0;
    this.singleHandPinchLatched = false;
    const pendingEvents = [];
    const [handA, handB] = this._orderHandPair(smoothedHands[0], smoothedHands[1]);

    const anyHandPinched = handA.pinch.isPinched || handB.pinch.isPinched;
    const avgHandScale = (handA.handScale + handB.handScale) / 2;

    const candidateAnchors = this._buildAnchors(handA, handB, avgHandScale);
    const fingersOpenForFraming =
      handA.pinch.ratio >= this.options.minFramingPinchRatio &&
      handB.pinch.ratio >= this.options.minFramingPinchRatio;
    const spanValid =
      candidateAnchors.boundingBox.width >= this.options.minFrameWidthRatio * avgHandScale &&
      candidateAnchors.boundingBox.height >= this.options.minFrameHeightRatio * avgHandScale;

    const isFramingPosture = fingersOpenForFraming && spanValid;
    const avgTipSpeed = this._computeNormalizedTipSpeed(handA, handB, avgHandScale);

    // Handle locked PINCHED state & pinch release with debounce
    if (this.state === GESTURE_STATES.PINCHED) {
      if (anyHandPinched) {
        this.releaseHoldFrames = 0;
        return this._buildResult({
          hands: smoothedHands,
          anchors: this.lockedAnchors || candidateAnchors,
          isGraceHold: false,
          isFramingPosture: true,
          statusDetail: "Frame locked via air-pinch",
        });
      }

      this.releaseHoldFrames += 1;
      const canUnlock =
        this.releaseHoldFrames >= this.options.pinchConfirmFrames &&
        now - this.lastPinchToggleMs >= this.options.pinchDebounceMs;

      if (!canUnlock) {
        return this._buildResult({
          hands: smoothedHands,
          anchors: this.lockedAnchors || candidateAnchors,
          isGraceHold: false,
          isFramingPosture: true,
          statusDetail: "Releasing pinch...",
        });
      }

      // Unlock frame
      this.isFrameLocked = false;
      this.lockedAnchors = null;
      this.lastPinchToggleMs = now;
      this.releaseHoldFrames = 0;
      pendingEvents.push({ action: GESTURE_EVENTS.FRAME_UNLOCKED });
      this.state = isFramingPosture ? GESTURE_STATES.FRAME_READY : GESTURE_STATES.DETECTING;
      if (this.state === GESTURE_STATES.FRAME_READY) {
        this.activeAnchors = candidateAnchors;
      }
    }

    // Handle transition from FRAME_READY -> PINCHED via air-pinch
    if (this.state === GESTURE_STATES.FRAME_READY) {
      if (anyHandPinched) {
        this.pinchHoldFrames += 1;
        const canLock =
          this.pinchHoldFrames >= this.options.pinchConfirmFrames &&
          now - this.lastPinchToggleMs >= this.options.pinchDebounceMs;

        if (canLock) {
          this.state = GESTURE_STATES.PINCHED;
          this.isFrameLocked = true;
          this.lastPinchToggleMs = now;
          this.pinchHoldFrames = 0;
          this.lockedAnchors = {
            ...(this.activeAnchors || candidateAnchors),
            locked: true,
          };
          pendingEvents.push({ action: GESTURE_EVENTS.FRAME_LOCKED });
          return this._buildResult({
            hands: smoothedHands,
            anchors: this.lockedAnchors,
            isGraceHold: false,
            isFramingPosture: true,
            statusDetail: "Frame locked via air-pinch",
            events: pendingEvents,
          });
        }
      } else {
        this.pinchHoldFrames = 0;
      }

      if (spanValid || anyHandPinched) {
        this.activeAnchors = candidateAnchors;
        return this._buildResult({
          hands: smoothedHands,
          anchors: candidateAnchors,
          isGraceHold: false,
          isFramingPosture: true,
          statusDetail: anyHandPinched ? "Locking frame..." : "Frame ready · Pinch to lock",
          events: pendingEvents,
        });
      }

      // Hands collapsed too close together without pinching
      this.state = GESTURE_STATES.DETECTING;
      this.stableSinceMs = null;
      this.activeAnchors = null;
      return this._buildResult({
        hands: smoothedHands,
        anchors: null,
        isGraceHold: false,
        isFramingPosture: false,
        statusDetail: "Spread thumb & index to form frame",
        events: pendingEvents,
      });
    }

    // Currently in NO_HANDS or DETECTING with 2 hands visible
    this.state = GESTURE_STATES.DETECTING;

    if (!isFramingPosture) {
      this.stableSinceMs = null;
      this.activeAnchors = null;
      const reason = !fingersOpenForFraming
        ? "Open thumb & index on both hands"
        : "Separate hands to create frame area";

      return this._buildResult({
        hands: smoothedHands,
        anchors: null,
        isGraceHold: false,
        isFramingPosture: false,
        statusDetail: reason,
        events: pendingEvents,
      });
    }

    // Four fingertips positioned properly: check stability for FRAME_READY
    if (avgTipSpeed <= this.options.stabilitySpeedRatio) {
      if (this.stableSinceMs === null) {
        this.stableSinceMs = now;
      }
    } else {
      // Fast hand repositioning resets settle timer cleanly without losing candidate anchors
      this.stableSinceMs = now;
    }

    const stableElapsed = now - this.stableSinceMs;
    this.activeAnchors = candidateAnchors;

    if (stableElapsed >= this.options.stabilityHoldMs) {
      this.state = GESTURE_STATES.FRAME_READY;
      this.pinchHoldFrames = 0;
      return this._buildResult({
        hands: smoothedHands,
        anchors: candidateAnchors,
        isGraceHold: false,
        isFramingPosture: true,
        statusDetail: "Frame ready · Pinch to lock",
      });
    }

    return this._buildResult({
      hands: smoothedHands,
      anchors: candidateAnchors,
      isGraceHold: false,
      isFramingPosture: true,
      statusDetail: "Hold steady to activate frame...",
    });
  }

  /**
   * Handles frames where zero hands are detected, preserving any active frame
   * briefly during the disappearance grace window before entering NO_HANDS.
   * @param {number} now
   * @returns {Object}
   */
  _handleNoHands(now) {
    const hasRecentFrame =
      (this.state === GESTURE_STATES.FRAME_READY || this.state === GESTURE_STATES.PINCHED) &&
      this.lastTwoHandsSeenMs !== null &&
      now - this.lastTwoHandsSeenMs <= this.options.disappearGraceMs;

    if (hasRecentFrame) {
      return this._buildResult({
        hands: [],
        anchors: this.lockedAnchors || this.activeAnchors,
        isGraceHold: true,
        isFramingPosture: false,
        statusDetail: "Hands lost · Holding frame briefly",
      });
    }

    this.state = GESTURE_STATES.NO_HANDS;
    this.isFrameLocked = false;
    this.activeAnchors = null;
    this.lockedAnchors = null;
    this.stableSinceMs = null;
    this.prevTipSignature = null;
    this.pinchHoldFrames = 0;
    this.releaseHoldFrames = 0;
    this.singleHandPinchFrames = 0;
    this.singleHandPinchLatched = false;
    this.smoothedByHand.clear();
    this.perHandPinchState.clear();

    return this._buildResult({
      hands: [],
      anchors: null,
      isGraceHold: false,
      isFramingPosture: false,
      statusDetail: "Show both hands to begin",
    });
  }

  /**
   * Handles frames where only one hand is visible.
   * @param {Array} smoothedHands
   * @param {number} now
   * @returns {Object}
   */
  _handleSingleHand(smoothedHands, now) {
    const hasRecentFrame =
      (this.state === GESTURE_STATES.FRAME_READY || this.state === GESTURE_STATES.PINCHED) &&
      this.lastTwoHandsSeenMs !== null &&
      now - this.lastTwoHandsSeenMs <= this.options.disappearGraceMs;

    if (hasRecentFrame) {
      return this._buildResult({
        hands: smoothedHands,
        anchors: this.lockedAnchors || this.activeAnchors,
        isGraceHold: true,
        isFramingPosture: false,
        statusDetail: "Waiting for second hand...",
      });
    }

    this.state = GESTURE_STATES.DETECTING;
    this.isFrameLocked = false;
    this.activeAnchors = null;
    this.lockedAnchors = null;
    this.stableSinceMs = null;
    this.prevTipSignature = null;
    this.pinchHoldFrames = 0;
    this.releaseHoldFrames = 0;

    const singleHand = smoothedHands[0];
    const events = [];

    if (this.options.enableEffectSwitchGesture) {
      if (singleHand.pinch.isPinched) {
        this.singleHandPinchFrames += 1;
        if (
          !this.singleHandPinchLatched &&
          this.singleHandPinchFrames >= this.options.pinchConfirmFrames &&
          now - this.lastEffectSwitchMs >= this.options.effectSwitchCooldownMs
        ) {
          this.singleHandPinchLatched = true;
          this.lastEffectSwitchMs = now;
          const action =
            singleHand.handedness === "Left"
              ? GESTURE_EVENTS.PREV_EFFECT
              : GESTURE_EVENTS.NEXT_EFFECT;
          events.push({ action, handedness: singleHand.handedness });
        }
      } else {
        this.singleHandPinchFrames = 0;
        this.singleHandPinchLatched = false;
      }
    }

    const pinchTag = singleHand.pinch.isPinched ? " (Pinch)" : "";
    const hint = this.options.enableEffectSwitchGesture
      ? "1-hand pinch: switch effect · Show 2nd hand to frame"
      : "Show second hand to frame";

    return this._buildResult({
      hands: smoothedHands,
      anchors: null,
      isGraceHold: false,
      isFramingPosture: false,
      statusDetail: `1 hand${pinchTag} · ${hint}`,
      events,
    });
  }

  /**
   * Applies velocity-adaptive EMA smoothing to a hand's 21 canvas landmarks,
   * computes hand-size scale, and evaluates air-pinch with hysteresis.
   * @param {Object} hand
   * @param {number} fallbackIndex
   * @param {number} now
   * @returns {Object}
   */
  _smoothAndMeasureHand(hand, fallbackIndex, now) {
    const key =
      hand.handedness && hand.handedness !== "Unknown"
        ? hand.handedness
        : `Hand_${fallbackIndex}`;

    const rawPoints = hand.canvasLandmarks || [];
    const rawScale = this._computeHandScale(rawPoints);

    const cached = this.smoothedByHand.get(key);
    let smoothedPoints;

    if (!cached || now - cached.timestampMs > this.options.disappearGraceMs) {
      smoothedPoints = rawPoints.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z ?? 0 }));
    } else {
      smoothedPoints = rawPoints.map((pt, i) => {
        const prev = cached.points[i] || pt;
        const delta = distance2D(pt, prev);
        const normalizedSpeed = delta / rawScale;
        const speedT = clamp(
          (normalizedSpeed - this.options.emaLowSpeedRatio) /
            (this.options.emaHighSpeedRatio - this.options.emaLowSpeedRatio),
          0,
          1
        );
        const alpha =
          this.options.emaMinAlpha +
          speedT * (this.options.emaMaxAlpha - this.options.emaMinAlpha);

        return {
          x: prev.x + alpha * (pt.x - prev.x),
          y: prev.y + alpha * (pt.y - prev.y),
          z: (prev.z ?? 0) + alpha * ((pt.z ?? 0) - (prev.z ?? 0)),
        };
      });
    }

    this.smoothedByHand.set(key, { points: smoothedPoints, timestampMs: now });

    const handScale = this._computeHandScale(smoothedPoints);
    const thumbTip = smoothedPoints[HAND_LANDMARKS.THUMB_TIP] || null;
    const indexTip = smoothedPoints[HAND_LANDMARKS.INDEX_FINGER_TIP] || null;

    const pinchDistance = thumbTip && indexTip ? distance2D(thumbTip, indexTip) : Infinity;
    const pinchRatio = pinchDistance / handScale;

    // Hysteresis prevents rapid toggling near the pinch threshold
    const wasPinched = Boolean(this.perHandPinchState.get(key));
    const isPinched = wasPinched
      ? pinchRatio < this.options.pinchExitRatio
      : pinchRatio <= this.options.pinchEnterRatio;

    this.perHandPinchState.set(key, isPinched);

    return {
      ...hand,
      key,
      canvasLandmarks: smoothedPoints,
      thumbTip,
      indexTip,
      handScale,
      pinch: {
        isPinched,
        distancePx: Number.isFinite(pinchDistance) ? Math.round(pinchDistance) : 0,
        ratio: Number.isFinite(pinchRatio) ? Number(pinchRatio.toFixed(3)) : 1,
      },
    };
  }

  /**
   * Computes a stable hand-size reference metric using palm dimensions
   * (wrist-to-middle-MCP and index-MCP-to-pinky-MCP) to avoid fixed pixel thresholds.
   * @param {Array<{ x: number, y: number }>} points
   * @returns {number}
   */
  _computeHandScale(points) {
    if (!points || points.length < 18) return 100;

    const wrist = points[HAND_LANDMARKS.WRIST];
    const indexMcp = points[HAND_LANDMARKS.INDEX_FINGER_MCP];
    const middleMcp = points[HAND_LANDMARKS.MIDDLE_FINGER_MCP];
    const pinkyMcp = points[HAND_LANDMARKS.PINKY_MCP];

    const palmLength = wrist && middleMcp ? distance2D(wrist, middleMcp) : 0;
    const palmWidth = indexMcp && pinkyMcp ? distance2D(indexMcp, pinkyMcp) : 0;

    return Math.max(palmLength, palmWidth, 20);
  }

  /**
   * Removes cached smoothing entries for hands absent longer than the grace delay.
   * @param {Array<{ key: string }>} activeHands
   * @param {number} now
   */
  _pruneStaleHandCaches(activeHands, now) {
    const activeKeys = new Set(activeHands.map((h) => h.key));
    for (const [key, entry] of this.smoothedByHand.entries()) {
      if (!activeKeys.has(key) && now - entry.timestampMs > this.options.disappearGraceMs) {
        this.smoothedByHand.delete(key);
        this.perHandPinchState.delete(key);
      }
    }
  }

  /**
   * Orders two detected hands consistently from left-to-right on screen.
   * @param {Object} hand1
   * @param {Object} hand2
   * @returns {[Object, Object]}
   */
  _orderHandPair(hand1, hand2) {
    const x1 = hand1.indexTip?.x ?? hand1.canvasLandmarks[0]?.x ?? 0;
    const x2 = hand2.indexTip?.x ?? hand2.canvasLandmarks[0]?.x ?? 0;
    return x1 <= x2 ? [hand1, hand2] : [hand2, hand1];
  }

  /**
   * Computes average normalized displacement of the 4 framing fingertips between frames.
   * @param {Object} handA
   * @param {Object} handB
   * @param {number} avgHandScale
   * @returns {number}
   */
  _computeNormalizedTipSpeed(handA, handB, avgHandScale) {
    const currentTips = [handA.thumbTip, handA.indexTip, handB.thumbTip, handB.indexTip];

    if (!this.prevTipSignature || currentTips.some((pt) => !pt)) {
      this.prevTipSignature = currentTips.map((pt) => (pt ? { x: pt.x, y: pt.y } : null));
      return 0;
    }

    let totalMove = 0;
    let validCount = 0;
    for (let i = 0; i < currentTips.length; i++) {
      const curr = currentTips[i];
      const prev = this.prevTipSignature[i];
      if (curr && prev) {
        totalMove += distance2D(curr, prev);
        validCount += 1;
      }
    }

    this.prevTipSignature = currentTips.map((pt) => (pt ? { x: pt.x, y: pt.y } : null));
    if (validCount === 0) return 0;

    return totalMove / validCount / Math.max(avgHandScale, 1);
  }

  /**
   * Builds structured fingertip anchor coordinates and bounding box for Phase 5.
   * @param {Object} leftSideHand
   * @param {Object} rightSideHand
   * @param {number} avgHandScale
   * @returns {Object}
   */
  _buildAnchors(leftSideHand, rightSideHand, avgHandScale) {
    const tips = [
      leftSideHand.thumbTip,
      leftSideHand.indexTip,
      rightSideHand.thumbTip,
      rightSideHand.indexTip,
    ].filter(Boolean);

    const xs = tips.map((pt) => pt.x);
    const ys = tips.map((pt) => pt.y);

    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    return {
      leftHand: {
        handedness: leftSideHand.handedness,
        thumbTip: leftSideHand.thumbTip,
        indexTip: leftSideHand.indexTip,
        pinch: leftSideHand.pinch,
      },
      rightHand: {
        handedness: rightSideHand.handedness,
        thumbTip: rightSideHand.thumbTip,
        indexTip: rightSideHand.indexTip,
        pinch: rightSideHand.pinch,
      },
      boundingBox: {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      },
      avgHandScale,
      locked: this.isFrameLocked,
    };
  }

  /**
   * Formats the standardized Phase 4 gesture analysis result object.
   * @param {Object} payload
   * @returns {Object}
   */
  _buildResult({ hands, anchors, isGraceHold, isFramingPosture, statusDetail, events = [] }) {
    return {
      state: this.state,
      handCount: hands.length,
      smoothedHands: hands,
      isFraming: this.state === GESTURE_STATES.FRAME_READY || this.state === GESTURE_STATES.PINCHED,
      isLocked: this.state === GESTURE_STATES.PINCHED,
      isGraceHold,
      isFramingPosture,
      anchors,
      statusDetail,
      events,
    };
  }
}
