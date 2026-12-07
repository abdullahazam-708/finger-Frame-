"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Header from "./Header";
import PreviewStage from "./PreviewStage";
import ControlPanel from "./ControlPanel";
import EffectsSidebar from "./EffectsSidebar";
import { SettingsModal, HelpModal, PlaybackModal } from "./Modals";

import { CameraManager } from "../lib/camera";
import { HandTracker } from "../lib/handTracking";
import { GestureRecognizer, GESTURE_STATES, GESTURE_EVENTS } from "../lib/gestureRecognition";
import { FrameGenerator } from "../lib/frameGenerator";
import { EFFECT_CATALOG, EffectsEngine } from "../lib/effects";
import { CanvasRecorder } from "../lib/recorder";

const DEFAULT_PLACEHOLDER = {
  title: "Camera Feed Inactive",
  message: "",
  isError: false,
};

const DEFAULT_SETTINGS = {
  mirrorFeed: true,
  showFrameGuides: true,
  showLandmarks: true,
  gestureEffectSwitch: true,
  showPerfTelemetry: true,
  performanceMode: "auto",
};

const DEFAULT_ADJUSTMENTS = {
  intensity: 100,
  brightness: 0,
  contrast: 0,
  saturation: 100,
};

export default function FingerFrameStudio() {
  // DOM Refs
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);

  // Module Refs (lazy-created once per component instance)
  const cameraRef = useRef(null);
  const handTrackerRef = useRef(null);
  const gestureRef = useRef(null);
  const frameGenRef = useRef(null);
  const effectsRef = useRef(null);
  const recorderRef = useRef(null);

  const trackingRafRef = useRef(null);
  const toastTimerRef = useRef(null);
  const lastTrackingSummaryRef = useRef("");
  const lastGestureSummaryRef = useRef("");
  const isRecordingBusyRef = useRef(false);
  const perfStateRef = useRef({
    frameCount: 0,
    fpsWindowStartMs: 0,
    lastFps: 0,
    avgLatencyMs: 0,
    slowStreak: 0,
    fastStreak: 0,
    adaptiveDownscaled: false,
  });

  // React UI State
  const [appStatus, setAppStatus] = useState({ state: "ready", text: "Ready · Camera Off" });
  const [trackingStatus, setTrackingStatus] = useState({ state: "muted", text: "Hand Tracking: Off" });
  const [gestureStatus, setGestureStatus] = useState({
    state: GESTURE_STATES.NO_HANDS,
    detail: "Tracking inactive",
  });

  const [cameraActive, setCameraActive] = useState(false);
  const [isCameraBusy, setIsCameraBusy] = useState(false);
  const [cameras, setCameras] = useState([]);
  const [activeDeviceId, setActiveDeviceId] = useState("");
  const [cameraSpecs, setCameraSpecs] = useState("");
  const [stageAspectRatio, setStageAspectRatio] = useState("");
  const [placeholder, setPlaceholder] = useState(DEFAULT_PLACEHOLDER);

  const [trackingEnabled, setTrackingEnabled] = useState(false);
  const [isTrackingBusy, setIsTrackingBusy] = useState(false);

  const [activeEffectId, setActiveEffectId] = useState("glitch");
  const [adjustments, setAdjustments] = useState(DEFAULT_ADJUSTMENTS);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const settingsRef = useRef(DEFAULT_SETTINGS);

  const [perfTelemetry, setPerfTelemetry] = useState("");

  const [recordingState, setRecordingState] = useState("idle");
  const [isRecordingBusy, setIsRecordingBusy] = useState(false);
  const [recordingElapsedMs, setRecordingElapsedMs] = useState(0);
  const [recordedClip, setRecordedClip] = useState(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [playbackOpen, setPlaybackOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  // Keep latest settings accessible inside requestAnimationFrame without re-binding loop
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const showToast = useCallback((message) => {
    if (!message) return;
    setToastMessage(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage("");
    }, 3200);
  }, []);

  const stopTrackingLoop = useCallback(() => {
    if (trackingRafRef.current !== null) {
      window.cancelAnimationFrame(trackingRafRef.current);
      trackingRafRef.current = null;
    }
    lastTrackingSummaryRef.current = "";
    lastGestureSummaryRef.current = "";
    perfStateRef.current.frameCount = 0;
    perfStateRef.current.fpsWindowStartMs = 0;
    setPerfTelemetry("");
  }, []);

  const applySettingsToModules = useCallback((nextSettings) => {
    cameraRef.current?.setMirrored(nextSettings.mirrorFeed);
    frameGenRef.current?.setShowGuides(nextSettings.showFrameGuides);
    gestureRef.current?.setEffectSwitchEnabled(nextSettings.gestureEffectSwitch);
    recorderRef.current?.setMirrored(nextSettings.mirrorFeed);

    if (nextSettings.performanceMode === "low-power") {
      effectsRef.current?.setProcessingScale(0.65);
      handTrackerRef.current?.setMinInferenceInterval(48);
    } else if (nextSettings.performanceMode === "quality") {
      effectsRef.current?.setProcessingScale(1.0);
      handTrackerRef.current?.setMinInferenceInterval(0);
    } else if (!perfStateRef.current.adaptiveDownscaled) {
      effectsRef.current?.setProcessingScale(1.0);
      handTrackerRef.current?.setMinInferenceInterval(0);
    }
  }, []);

  const applyCameraStoppedUI = useCallback(({ isError = false, errorCode = "", errorMessage = "" } = {}) => {
    frameGenRef.current?.clear();
    setCameraActive(false);
    setCameraSpecs("");
    setStageAspectRatio("");

    if (stageRef.current && frameGenRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      frameGenRef.current.resize(rect.width, rect.height);
    }

    if (isError) {
      setPlaceholder({
        title: errorCode === "PERMISSION_DENIED" ? "Camera Permission Denied" : "Camera Unavailable",
        message: errorMessage,
        isError: true,
      });
    } else {
      setPlaceholder(DEFAULT_PLACEHOLDER);
    }
  }, []);

  const handleStopRecording = useCallback(async () => {
    if (isRecordingBusyRef.current || !recorderRef.current) return;
    isRecordingBusyRef.current = true;
    setIsRecordingBusy(true);

    const result = await recorderRef.current.stop();
    isRecordingBusyRef.current = false;
    setIsRecordingBusy(false);
    setRecordingState("idle");
    setRecordingElapsedMs(0);

    if (!result.ok) {
      showToast(result.message);
      return;
    }

    setRecordedClip(result);
    showToast(result.message);
  }, [showToast]);

  const handleUnexpectedCameraDisconnect = useCallback(async () => {
    if (recorderRef.current?.isRecording) {
      await handleStopRecording();
    }

    stopTrackingLoop();
    gestureRef.current?.reset();
    frameGenRef.current?.reset();
    handTrackerRef.current?.release();
    setTrackingEnabled(false);

    applyCameraStoppedUI({
      isError: true,
      errorCode: "DISCONNECTED",
      errorMessage: "Webcam connection was lost. Reconnect your camera and click Start Camera.",
    });
    setAppStatus({ state: "warn", text: "Camera Disconnected" });
    setTrackingStatus({ state: "muted", text: "Hand Tracking: Off" });
    setGestureStatus({ state: GESTURE_STATES.NO_HANDS, detail: "Tracking inactive" });
    showToast("Webcam disconnected.");
  }, [applyCameraStoppedUI, handleStopRecording, showToast, stopTrackingLoop]);

  const disconnectHandlerRef = useRef(handleUnexpectedCameraDisconnect);
  useEffect(() => {
    disconnectHandlerRef.current = handleUnexpectedCameraDisconnect;
  }, [handleUnexpectedCameraDisconnect]);

  // Initialize CV, Effects, Camera & Recorder modules and bind lifecycle
  useEffect(() => {
    const camera = new CameraManager(videoRef.current, {
      onStreamEnded: () => disconnectHandlerRef.current?.(),
      onDevicesChanged: (cams) => setCameras(cams),
    });
    const handTracker = new HandTracker();
    const gestureRecognizer = new GestureRecognizer();
    const frameGenerator = new FrameGenerator(canvasRef.current);
    const effects = new EffectsEngine("glitch");
    const recorder = new CanvasRecorder(canvasRef.current, {
      videoElement: videoRef.current,
    });

    cameraRef.current = camera;
    handTrackerRef.current = handTracker;
    gestureRef.current = gestureRecognizer;
    frameGenRef.current = frameGenerator;
    effectsRef.current = effects;
    recorderRef.current = recorder;

    effects.initWorker();
    applySettingsToModules(settingsRef.current);

    const syncCanvasSize = () => {
      const videoEl = videoRef.current;
      const stageEl = stageRef.current;
      if (camera.isActive && videoEl?.videoWidth > 0) {
        frameGenerator.syncToVideo(videoEl);
        return;
      }
      if (stageEl) {
        const rect = stageEl.getBoundingClientRect();
        frameGenerator.resize(rect.width, rect.height);
      }
    };

    syncCanvasSize();

    let observer = null;
    if (stageRef.current && typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(syncCanvasSize);
      observer.observe(stageRef.current);
    } else {
      window.addEventListener("resize", syncCanvasSize);
    }

    const handleBeforeUnload = () => {
      stopTrackingLoop();
      handTracker.release();
      effects.disposeWorker();
      recorder.revokeUrl();
      camera.dispose();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (observer) {
        observer.disconnect();
      } else {
        window.removeEventListener("resize", syncCanvasSize);
      }
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      stopTrackingLoop();
      handTracker.release();
      effects.disposeWorker();
      recorder.revokeUrl();
      camera.dispose();
    };
  }, [applySettingsToModules, stopTrackingLoop]);

  const cycleEffect = useCallback(
    (delta) => {
      const effects = effectsRef.current;
      if (!effects) return;
      const active = effects.getActiveEffect();
      const currentIdx = EFFECT_CATALOG.findIndex((item) => item.id === active.id);
      const nextIdx = (currentIdx + delta + EFFECT_CATALOG.length) % EFFECT_CATALOG.length;
      const nextEffect = effects.setActiveEffect(EFFECT_CATALOG[nextIdx].id);
      if (!nextEffect) return;

      setActiveEffectId(nextEffect.id);
      if (handTrackerRef.current) {
        handTrackerRef.current.lastVideoTime = -1;
      }
      showToast(`Gesture: ${nextEffect.name}`);
    },
    [showToast]
  );

  const startTrackingLoop = useCallback(() => {
    stopTrackingLoop();

    const processFrame = (timestampMs) => {
      const camera = cameraRef.current;
      const handTracker = handTrackerRef.current;
      const gestureRecognizer = gestureRef.current;
      const frameGenerator = frameGenRef.current;
      const effects = effectsRef.current;
      const videoEl = videoRef.current;
      const canvasEl = canvasRef.current;

      if (!camera?.isActive || !handTracker?.isEnabled || !videoEl || !canvasEl) {
        trackingRafRef.current = null;
        return;
      }

      const currentSettings = settingsRef.current;
      const detection = handTracker.detect(videoEl, timestampMs, {
        mirrored: currentSettings.mirrorFeed,
        canvasWidth: canvasEl.width,
        canvasHeight: canvasEl.height,
      });

      if (!detection.skipped && gestureRecognizer && frameGenerator && effects) {
        const renderStart = performance.now();
        const gesture = gestureRecognizer.analyze(detection.hands, timestampMs);

        const virtualFrame = frameGenerator.computeFrame(gesture);
        frameGenerator.clear();
        frameGenerator.render(frameGenerator.ctx, virtualFrame, {
          activeEffect: effects.getActiveEffect(),
          onRenderInterior: (ctx, frame) => {
            effects.applyEffect(ctx, videoEl, frame, {
              mirrored: currentSettings.mirrorFeed,
            });
          },
        });

        handTracker.drawHands(frameGenerator.ctx, gesture.smoothedHands, {
          showLandmarks: currentSettings.showLandmarks,
          clear: false,
        });
        const renderMs = performance.now() - renderStart;

        // Update tracking count HUD only when summary changes
        let trackingSummary = "Tracking: 0 Hands";
        if (gesture.smoothedHands.length > 0) {
          const noun = gesture.smoothedHands.length === 1 ? "Hand" : "Hands";
          const labels = gesture.smoothedHands.map((h) => h.handedness).join(", ");
          trackingSummary = `Tracking: ${gesture.smoothedHands.length} ${noun} (${labels})`;
        }
        if (trackingSummary !== lastTrackingSummaryRef.current) {
          lastTrackingSummaryRef.current = trackingSummary;
          setTrackingStatus({ state: "active", text: trackingSummary });
        }

        // Update gesture HUD only when state/detail changes
        const gestureSummary = `${gesture.state}|${gesture.statusDetail}`;
        if (gestureSummary !== lastGestureSummaryRef.current) {
          lastGestureSummaryRef.current = gestureSummary;
          setGestureStatus({ state: gesture.state, detail: gesture.statusDetail });
        }

        // Handle discrete gesture actions
        if (gesture.events?.length) {
          for (const evt of gesture.events) {
            if (evt.action === GESTURE_EVENTS.FRAME_LOCKED) {
              showToast("Frame locked (Air-Pinch)");
            } else if (evt.action === GESTURE_EVENTS.FRAME_UNLOCKED) {
              showToast("Frame unlocked");
            } else if (evt.action === GESTURE_EVENTS.NEXT_EFFECT) {
              cycleEffect(1);
            } else if (evt.action === GESTURE_EVENTS.PREV_EFFECT) {
              cycleEffect(-1);
            }
          }
        }

        // Performance telemetry & adaptive quality scaling
        const perf = perfStateRef.current;
        const totalLatency = (detection.inferenceMs || 0) + renderMs;
        perf.avgLatencyMs =
          perf.avgLatencyMs === 0 ? totalLatency : perf.avgLatencyMs * 0.8 + totalLatency * 0.2;

        if (perf.fpsWindowStartMs === 0) {
          perf.fpsWindowStartMs = timestampMs;
        }
        perf.frameCount += 1;

        const elapsed = timestampMs - perf.fpsWindowStartMs;
        if (elapsed >= 500) {
          perf.lastFps = Math.round((perf.frameCount * 1000) / elapsed);
          perf.frameCount = 0;
          perf.fpsWindowStartMs = timestampMs;

          if (currentSettings.performanceMode === "auto") {
            if (perf.avgLatencyMs > 28) {
              perf.slowStreak += 1;
              perf.fastStreak = 0;
              if (perf.slowStreak >= 3 && !perf.adaptiveDownscaled) {
                perf.adaptiveDownscaled = true;
                effects.setProcessingScale(0.65);
                handTracker.setMinInferenceInterval(42);
              }
            } else if (perf.avgLatencyMs < 14) {
              perf.fastStreak += 1;
              perf.slowStreak = 0;
              if (perf.fastStreak >= 6 && perf.adaptiveDownscaled) {
                perf.adaptiveDownscaled = false;
                effects.setProcessingScale(1.0);
                handTracker.setMinInferenceInterval(0);
              }
            }
          }

          if (currentSettings.showPerfTelemetry) {
            const ecoTag =
              perf.adaptiveDownscaled || currentSettings.performanceMode === "low-power"
                ? " · Eco"
                : "";
            setPerfTelemetry(`${perf.lastFps} FPS · ${perf.avgLatencyMs.toFixed(1)}ms${ecoTag}`);
          }
        }
      }

      trackingRafRef.current = window.requestAnimationFrame(processFrame);
    };

    trackingRafRef.current = window.requestAnimationFrame(processFrame);
  }, [cycleEffect, showToast, stopTrackingLoop]);

  const preloadHandTracker = useCallback(async () => {
    const camera = cameraRef.current;
    const handTracker = handTrackerRef.current;
    if (!camera?.isActive || !handTracker || handTracker.isInitialized || handTracker.isInitializing) {
      return;
    }

    setTrackingStatus({ state: "warn", text: "Hand Tracking: Loading Model..." });
    const result = await handTracker.initialize();

    if (!camera.isActive) {
      handTracker.release();
      setTrackingStatus({ state: "muted", text: "Hand Tracking: Off" });
      return;
    }

    if (!result.ok) {
      setTrackingStatus({ state: "danger", text: "Hand Tracking: Model Error" });
      showToast(result.message);
      return;
    }

    if (!handTracker.isEnabled) {
      setTrackingStatus({ state: "muted", text: `Hand Tracking: Ready (${result.delegate})` });
    }
  }, [showToast]);

  const applyCameraActiveUI = useCallback((info, cameraList = []) => {
    setCameraActive(true);
    setPlaceholder(DEFAULT_PLACEHOLDER);
    setCameras(cameraList);
    setActiveDeviceId(info.deviceId || "");

    if (info.width > 0 && info.height > 0) {
      setStageAspectRatio(`${info.width} / ${info.height}`);
    }
    if (videoRef.current) {
      frameGenRef.current?.syncToVideo(videoRef.current);
    }

    const fpsText = info.frameRate ? ` · ${info.frameRate}fps` : "";
    setCameraSpecs(`${info.width}×${info.height}${fpsText}`);
    setAppStatus({ state: "active", text: `Camera Active · ${info.width}×${info.height}` });
  }, []);

  const handleStartCamera = async (deviceId = null) => {
    if (isCameraBusy || !cameraRef.current) return;

    setIsCameraBusy(true);
    setAppStatus({ state: "warn", text: "Requesting Camera..." });

    const result = await cameraRef.current.startCamera({ deviceId });
    setIsCameraBusy(false);

    if (!result.ok) {
      applyCameraStoppedUI({
        isError: true,
        errorCode: result.code,
        errorMessage: result.message,
      });
      setAppStatus({
        state: "danger",
        text: result.code === "PERMISSION_DENIED" ? "Permission Denied" : "Camera Error",
      });
      showToast(result.message);
      return;
    }

    applyCameraActiveUI(result.info, result.cameras);
    showToast(result.message);
    preloadHandTracker();
  };

  const handleStopCamera = async () => {
    if (isCameraBusy || !cameraRef.current) return;

    setIsCameraBusy(true);
    try {
      if (recorderRef.current?.isRecording) {
        await handleStopRecording();
      }

      stopTrackingLoop();
      gestureRef.current?.reset();
      frameGenRef.current?.reset();
      handTrackerRef.current?.release();
      setTrackingEnabled(false);

      const result = cameraRef.current.stopCamera();
      applyCameraStoppedUI();
      setAppStatus({ state: "ready", text: "Ready · Camera Off" });
      setTrackingStatus({ state: "muted", text: "Hand Tracking: Off" });
      setGestureStatus({ state: GESTURE_STATES.NO_HANDS, detail: "Tracking inactive" });
      showToast(result.message);
    } finally {
      setIsCameraBusy(false);
    }
  };

  const handleSwitchCamera = async (targetDeviceId = null) => {
    if (isCameraBusy || !cameraRef.current) return;

    const wasTrackingEnabled = Boolean(handTrackerRef.current?.isEnabled);
    if (wasTrackingEnabled) {
      stopTrackingLoop();
      gestureRef.current?.reset();
      frameGenRef.current?.reset();
      handTrackerRef.current?.disable();
      frameGenRef.current?.clear();
      setTrackingEnabled(false);
      setGestureStatus({ state: GESTURE_STATES.NO_HANDS, detail: "Switching camera..." });
    }

    setIsCameraBusy(true);
    setAppStatus({ state: "warn", text: "Switching Camera..." });

    const result = await cameraRef.current.switchCamera(targetDeviceId);
    setIsCameraBusy(false);

    if (!result.ok) {
      if (result.code === "SINGLE_CAMERA") {
        setAppStatus({
          state: cameraRef.current.isActive ? "active" : "ready",
          text: cameraRef.current.isActive ? "Camera Active" : "Ready · Camera Off",
        });
        showToast(result.message);
      } else {
        handTrackerRef.current?.release();
        applyCameraStoppedUI({
          isError: true,
          errorCode: result.code,
          errorMessage: result.message,
        });
        setAppStatus({ state: "danger", text: "Camera Switch Failed" });
        setTrackingStatus({ state: "muted", text: "Hand Tracking: Off" });
        setGestureStatus({ state: GESTURE_STATES.NO_HANDS, detail: "Tracking inactive" });
        showToast(result.message);
      }
      return;
    }

    applyCameraActiveUI(result.info, result.cameras);
    showToast(result.message);

    if (wasTrackingEnabled && handTrackerRef.current) {
      await handTrackerRef.current.enable();
      setTrackingEnabled(true);
      startTrackingLoop();
    }
  };

  const handleToggleTracking = async () => {
    if (isTrackingBusy || !cameraRef.current || !handTrackerRef.current) return;

    if (!cameraRef.current.isActive) {
      showToast("Start the camera first to enable hand tracking.");
      return;
    }

    if (handTrackerRef.current.isEnabled) {
      stopTrackingLoop();
      gestureRef.current?.reset();
      frameGenRef.current?.reset();
      handTrackerRef.current.disable();
      frameGenRef.current?.clear();
      setTrackingEnabled(false);
      setTrackingStatus({
        state: "muted",
        text: handTrackerRef.current.isInitialized
          ? `Hand Tracking: Ready (${handTrackerRef.current.activeDelegate})`
          : "Hand Tracking: Off",
      });
      setGestureStatus({ state: GESTURE_STATES.NO_HANDS, detail: "Tracking paused" });
      showToast("Hand tracking paused.");
      return;
    }

    setIsTrackingBusy(true);
    if (!handTrackerRef.current.isInitialized) {
      setTrackingStatus({ state: "warn", text: "Hand Tracking: Loading Model..." });
    }

    const result = await handTrackerRef.current.enable();
    setIsTrackingBusy(false);

    if (!cameraRef.current.isActive) {
      handTrackerRef.current.release();
      setTrackingStatus({ state: "muted", text: "Hand Tracking: Off" });
      return;
    }

    if (!result.ok) {
      setTrackingStatus({ state: "danger", text: "Hand Tracking: Model Error" });
      showToast(result.message);
      return;
    }

    lastTrackingSummaryRef.current = "";
    lastGestureSummaryRef.current = "";
    gestureRef.current?.reset();
    frameGenRef.current?.reset();
    setTrackingEnabled(true);
    setTrackingStatus({ state: "active", text: "Tracking: 0 Hands" });
    setGestureStatus({ state: GESTURE_STATES.NO_HANDS, detail: "Show both hands to begin" });
    startTrackingLoop();
    showToast("Hand tracking active. Show one or both hands.");
  };

  const handleSelectEffect = (effectId) => {
    const activated = effectsRef.current?.setActiveEffect(effectId);
    if (!activated) {
      showToast("Selected effect is unavailable.");
      return;
    }
    setActiveEffectId(activated.id);
    if (handTrackerRef.current) {
      handTrackerRef.current.lastVideoTime = -1;
    }
    showToast(`Selected effect: ${activated.name}`);
  };

  const handleAdjustmentChange = (key, value) => {
    const next = { ...adjustments, [key]: value };
    setAdjustments(next);
    effectsRef.current?.setAdjustments({ [key]: value });
    if (handTrackerRef.current) {
      handTrackerRef.current.lastVideoTime = -1;
    }
  };

  const handleResetAdjustments = () => {
    setAdjustments(DEFAULT_ADJUSTMENTS);
    effectsRef.current?.setAdjustments(DEFAULT_ADJUSTMENTS);
    if (handTrackerRef.current) {
      handTrackerRef.current.lastVideoTime = -1;
    }
    showToast("Effect adjustments reset.");
  };

  const handleStartRecording = () => {
    if (!recorderRef.current) return;
    const result = recorderRef.current.start({
      onDurationTick: (elapsedMs) => setRecordingElapsedMs(elapsedMs),
    });
    if (!result.ok) {
      showToast(result.message);
      return;
    }
    setRecordedClip(null);
    setRecordingElapsedMs(0);
    setRecordingState("recording");
    showToast(result.message);
  };

  const handlePauseResumeRecording = () => {
    if (!recorderRef.current) return;
    const isPaused = recorderRef.current.state === "paused";
    const result = isPaused ? recorderRef.current.resume() : recorderRef.current.pause();
    setRecordingElapsedMs(recorderRef.current.getElapsedMs());
    setRecordingState(recorderRef.current.state);
    showToast(result.message);
  };

  const handleDiscardRecording = () => {
    setPlaybackOpen(false);
    recorderRef.current?.revokeUrl();
    setRecordedClip(null);
    showToast("Recorded clip discarded.");
  };

  const handleUpdateSetting = (key, value) => {
    const next = { ...settings, [key]: value };
    if (key === "performanceMode") {
      perfStateRef.current.adaptiveDownscaled = false;
      perfStateRef.current.slowStreak = 0;
      perfStateRef.current.fastStreak = 0;
      showToast(`Performance mode: ${value}`);
    } else if (key === "gestureEffectSwitch") {
      showToast(
        value
          ? "1-hand pinch effect switching enabled."
          : "1-hand pinch effect switching disabled."
      );
    } else if (key === "showPerfTelemetry" && !value) {
      setPerfTelemetry("");
    }

    setSettings(next);
    settingsRef.current = next;
    applySettingsToModules(next);

    if (handTrackerRef.current) {
      handTrackerRef.current.lastVideoTime = -1;
      if (handTrackerRef.current.isEnabled && key === "showLandmarks" && !value) {
        frameGenRef.current?.clear();
      }
    }
  };

  const activeEffectMeta =
    EFFECT_CATALOG.find((item) => item.id === activeEffectId) || EFFECT_CATALOG[0];

  return (
    <div className="app-shell">
      <Header
        appStatus={appStatus}
        helpOpen={helpOpen}
        settingsOpen={settingsOpen}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="workspace">
        <section className="preview-section" aria-label="Webcam and AR Frame Preview">
          <PreviewStage
            stageRef={stageRef}
            videoRef={videoRef}
            canvasRef={canvasRef}
            stageAspectRatio={stageAspectRatio}
            cameraActive={cameraActive}
            mirrorFeed={settings.mirrorFeed}
            placeholder={placeholder}
            trackingStatus={trackingStatus}
            gestureStatus={gestureStatus}
            activeEffectName={activeEffectMeta.name}
            cameraSpecs={cameraSpecs}
            perfTelemetry={perfTelemetry}
            showPerfTelemetry={settings.showPerfTelemetry}
            recordingState={recordingState}
            recordingElapsedMs={recordingElapsedMs}
          />

          <ControlPanel
            cameraActive={cameraActive}
            isCameraBusy={isCameraBusy}
            cameras={cameras}
            activeDeviceId={activeDeviceId}
            trackingEnabled={trackingEnabled}
            isTrackingBusy={isTrackingBusy}
            recordingState={recordingState}
            isRecordingBusy={isRecordingBusy}
            recordedClip={recordedClip}
            onStartCamera={() => handleStartCamera()}
            onStopCamera={handleStopCamera}
            onSelectCamera={(id) => handleSwitchCamera(id)}
            onSwitchCamera={() => handleSwitchCamera()}
            onToggleTracking={handleToggleTracking}
            onStartRecording={handleStartRecording}
            onPauseResumeRecording={handlePauseResumeRecording}
            onStopRecording={handleStopRecording}
            onPlayRecording={() => setPlaybackOpen(true)}
            onDownloadRecording={() => recorderRef.current?.downloadLastRecording()}
            onDiscardRecording={handleDiscardRecording}
          />
        </section>

        <EffectsSidebar
          activeEffectId={activeEffectId}
          adjustments={adjustments}
          onSelectEffect={handleSelectEffect}
          onAdjustmentChange={handleAdjustmentChange}
          onResetAdjustments={handleResetAdjustments}
        />
      </main>

      {toastMessage && (
        <div id="statusToast" className="status-toast" role="status" aria-live="polite">
          <span id="statusToastText">{toastMessage}</span>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdateSetting={handleUpdateSetting}
        onClose={() => setSettingsOpen(false)}
        onSave={() => {
          setSettingsOpen(false);
          showToast("Settings saved.");
        }}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />

      <PlaybackModal
        open={playbackOpen}
        clipUrl={recordedClip?.url || ""}
        onClose={() => setPlaybackOpen(false)}
        onDownload={() => recorderRef.current?.downloadLastRecording()}
      />
    </div>
  );
}
