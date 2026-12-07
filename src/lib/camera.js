/**
 * Default video constraints prioritizing HD 16:9 capture at 30fps.
 */
const DEFAULT_VIDEO_CONSTRAINTS = Object.freeze({
  width: { ideal: 1280, min: 640 },
  height: { ideal: 720, min: 360 },
  frameRate: { ideal: 30, max: 60 },
});

/**
 * CameraManager
 * SSR-safe WebRTC webcam lifecycle manager with HD constraints,
 * mirroring, multi-camera switching, and classified error handling.
 */
export class CameraManager {
  /**
   * @param {HTMLVideoElement | null} videoElement
   * @param {{ onStreamEnded?: () => void, onDevicesChanged?: (cameras: MediaDeviceInfo[]) => void }} [callbacks]
   */
  constructor(videoElement = null, callbacks = {}) {
    this.videoElement = videoElement;
    this.onStreamEnded = callbacks.onStreamEnded || null;
    this.onDevicesChanged = callbacks.onDevicesChanged || null;

    this.stream = null;
    this.isActive = false;
    this.isMirrored = true;
    this.activeDeviceId = null;
    this.availableCameras = [];

    this._handleDeviceChange = this._handleDeviceChange.bind(this);
    if (
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.addEventListener === "function"
    ) {
      navigator.mediaDevices.addEventListener("devicechange", this._handleDeviceChange);
    }
  }

  /**
   * Attaches or updates the target video element reference.
   * @param {HTMLVideoElement | null} videoElement
   */
  setVideoElement(videoElement) {
    this.videoElement = videoElement;
    this.setMirrored(this.isMirrored);
  }

  /**
   * Removes global mediaDevices listeners on unmount.
   */
  dispose() {
    this.stopCamera();
    if (
      typeof navigator !== "undefined" &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.removeEventListener === "function"
    ) {
      navigator.mediaDevices.removeEventListener("devicechange", this._handleDeviceChange);
    }
  }

  /**
   * Checks whether WebRTC mediaDevices.getUserMedia is supported.
   * @returns {boolean}
   */
  isSupported() {
    return Boolean(
      typeof navigator !== "undefined" &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === "function"
    );
  }

  /**
   * Checks whether the current page runs in a secure context (HTTPS or localhost).
   * @returns {boolean}
   */
  isSecureContextAvailable() {
    return typeof window === "undefined" || window.isSecureContext !== false;
  }

  /**
   * Applies or removes horizontal mirroring on the preview video element.
   * @param {boolean} mirrored
   */
  setMirrored(mirrored) {
    this.isMirrored = Boolean(mirrored);
    if (this.videoElement) {
      this.videoElement.classList.toggle("is-mirrored", this.isMirrored);
    }
  }

  /**
   * Enumerates available video input devices (webcams).
   * @returns {Promise<MediaDeviceInfo[]>}
   */
  async getAvailableCameras() {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.enumerateDevices !== "function"
    ) {
      this.availableCameras = [];
      return [];
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.availableCameras = devices.filter((device) => device.kind === "videoinput");
      return this.availableCameras;
    } catch {
      this.availableCameras = [];
      return [];
    }
  }

  /**
   * Builds MediaStreamConstraints for the requested camera device and quality settings.
   * @param {{ deviceId?: string | null, relaxed?: boolean }} [options]
   * @returns {MediaStreamConstraints}
   */
  buildConstraints({ deviceId = null, relaxed = false } = {}) {
    if (relaxed) {
      return {
        audio: false,
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      };
    }

    const videoConstraints = { ...DEFAULT_VIDEO_CONSTRAINTS };
    if (deviceId) {
      videoConstraints.deviceId = { exact: deviceId };
    } else {
      videoConstraints.facingMode = "user";
    }

    return {
      audio: false,
      video: videoConstraints,
    };
  }

  /**
   * Requests camera permission when triggered by user interaction and starts stream playback.
   * @param {{ deviceId?: string | null }} [options]
   * @returns {Promise<Object>}
   */
  async startCamera(options = {}) {
    if (!this.isSecureContextAvailable()) {
      return {
        ok: false,
        code: "INSECURE_CONTEXT",
        message: "Camera access requires HTTPS or localhost.",
      };
    }

    if (!this.isSupported()) {
      return {
        ok: false,
        code: "UNSUPPORTED",
        message: "WebRTC camera access (getUserMedia) is not supported in this browser.",
      };
    }

    if (!this.videoElement) {
      return {
        ok: false,
        code: "NO_VIDEO_ELEMENT",
        message: "Video preview element was not found.",
      };
    }

    const targetDeviceId = options.deviceId ?? this.activeDeviceId;

    if (this.stream) {
      this.stopCamera({ preserveDeviceId: true });
    }

    try {
      const stream = await this._acquireStreamWithFallback(targetDeviceId);
      this.stream = stream;
      this.isActive = true;

      const [videoTrack] = stream.getVideoTracks();
      if (videoTrack) {
        const settings = typeof videoTrack.getSettings === "function" ? videoTrack.getSettings() : {};
        this.activeDeviceId = settings.deviceId || targetDeviceId || null;

        videoTrack.addEventListener(
          "ended",
          () => {
            if (this.isActive) {
              this.stopCamera();
              if (typeof this.onStreamEnded === "function") {
                this.onStreamEnded();
              }
            }
          },
          { once: true }
        );
      }

      this.videoElement.srcObject = stream;
      this.setMirrored(this.isMirrored);

      await this._waitForVideoReady(this.videoElement);
      this.videoElement.classList.add("is-visible");

      const cameras = await this.getAvailableCameras();
      const info = this.getStreamInfo();

      return {
        ok: true,
        message: info.label ? `Camera active: ${info.label}` : "Camera started successfully.",
        info,
        cameras,
      };
    } catch (error) {
      this.stopCamera({ preserveDeviceId: false });
      return this.classifyCameraError(error);
    }
  }

  /**
   * Stops all active MediaStream tracks and resets the video element cleanly.
   * @param {{ preserveDeviceId?: boolean }} [options]
   * @returns {{ ok: boolean, message: string }}
   */
  stopCamera(options = {}) {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors during cleanup
        }
      });
      this.stream = null;
    }

    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.srcObject = null;
      this.videoElement.classList.remove("is-visible");
    }

    this.isActive = false;
    if (!options.preserveDeviceId) {
      this.activeDeviceId = null;
    }

    return {
      ok: true,
      message: "Camera stopped and tracks released.",
    };
  }

  /**
   * Switches to a specific camera deviceId, or cycles to the next available camera.
   * @param {string | null} [targetDeviceId]
   * @returns {Promise<Object>}
   */
  async switchCamera(targetDeviceId = null) {
    const cameras = await this.getAvailableCameras();
    if (cameras.length < 2 && !targetDeviceId) {
      return {
        ok: false,
        code: "SINGLE_CAMERA",
        message: "Only one camera is available on this device.",
      };
    }

    let nextDeviceId = targetDeviceId;
    if (!nextDeviceId) {
      const currentIndex = cameras.findIndex((cam) => cam.deviceId === this.activeDeviceId);
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % cameras.length : 0;
      nextDeviceId = cameras[nextIndex]?.deviceId || null;
    }

    return this.startCamera({ deviceId: nextDeviceId });
  }

  /**
   * Returns active video resolution, frame rate, and camera label metadata.
   */
  getStreamInfo() {
    const videoTrack = this.stream?.getVideoTracks?.()[0];
    const settings = videoTrack && typeof videoTrack.getSettings === "function" ? videoTrack.getSettings() : {};

    return {
      width: this.videoElement?.videoWidth || settings.width || 0,
      height: this.videoElement?.videoHeight || settings.height || 0,
      frameRate: settings.frameRate ? Math.round(settings.frameRate) : null,
      label: videoTrack?.label || "",
      deviceId: settings.deviceId || this.activeDeviceId || null,
    };
  }

  async _acquireStreamWithFallback(deviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia(
        this.buildConstraints({ deviceId, relaxed: false })
      );
    } catch (error) {
      if (error?.name === "OverconstrainedError" || error?.name === "ConstraintNotSatisfiedError") {
        return await navigator.mediaDevices.getUserMedia(
          this.buildConstraints({ deviceId, relaxed: true })
        );
      }
      throw error;
    }
  }

  async _waitForVideoReady(videoElement) {
    if (videoElement.readyState < 1) {
      await new Promise((resolve, reject) => {
        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error("Failed to load webcam video metadata."));
        };
        const cleanup = () => {
          videoElement.removeEventListener("loadedmetadata", onLoaded);
          videoElement.removeEventListener("error", onError);
        };

        videoElement.addEventListener("loadedmetadata", onLoaded);
        videoElement.addEventListener("error", onError);
      });
    }

    await videoElement.play();
  }

  classifyCameraError(error) {
    const name = error?.name || "";

    switch (name) {
      case "NotAllowedError":
      case "PermissionDeniedError":
        return {
          ok: false,
          code: "PERMISSION_DENIED",
          message: "Camera permission denied. Please allow camera access in your browser settings and try again.",
        };
      case "NotFoundError":
      case "DevicesNotFoundError":
        return {
          ok: false,
          code: "NOT_FOUND",
          message: "No camera found. Please connect a webcam and try again.",
        };
      case "NotReadableError":
      case "TrackStartError":
        return {
          ok: false,
          code: "NOT_READABLE",
          message: "Camera is already in use by another application or could not be read.",
        };
      case "OverconstrainedError":
      case "ConstraintNotSatisfiedError":
        return {
          ok: false,
          code: "OVERCONSTRAINED",
          message: "Camera does not support the requested resolution or device constraints.",
        };
      case "SecurityError":
        return {
          ok: false,
          code: "SECURITY_ERROR",
          message: "Camera access blocked. Please run the app over HTTPS or localhost.",
        };
      default:
        return {
          ok: false,
          code: "UNKNOWN_ERROR",
          message: error?.message || "Unable to access the camera due to an unexpected error.",
        };
    }
  }

  async _handleDeviceChange() {
    const cameras = await this.getAvailableCameras();
    if (typeof this.onDevicesChanged === "function") {
      this.onDevicesChanged(cameras);
    }
  }
}

export async function startCamera(cameraManager, options = {}) {
  return cameraManager.startCamera(options);
}

export function stopCamera(cameraManager) {
  return cameraManager.stopCamera();
}
