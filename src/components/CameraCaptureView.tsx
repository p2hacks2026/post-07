"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CameraOff,
  Columns4,
  Flashlight,
  Loader2,
  RefreshCw,
  Smartphone,
  X,
} from "lucide-react";
import {
  captureVideoFrameToCanvas,
  encodeCapturedCanvasToBlobs,
  PIN_PHOTO_ASPECT_RATIO,
} from "@/lib/image-utils";
import { CameraZoomDial } from "@/components/CameraZoomDial";

export interface CapturedPhoto {
  origBlob: Blob;
  thumbBlob: Blob;
  previewUrl: string;
}

interface CameraCaptureViewProps {
  isOpen: boolean;
  onCapture: (result: CapturedPhoto) => void;
  onClose: () => void;
}

interface ZoomCapability {
  min: number;
  max: number;
  step: number;
}

interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  zoom?: ZoomCapability;
  torch?: boolean;
  focusMode?: string[];
}

interface ExtendedMediaTrackConstraintSet extends MediaTrackConstraintSet {
  zoom?: number;
  torch?: boolean;
  focusMode?: string;
}

type CameraErrorKind =
  | "unsupported"
  | "permission-denied"
  | "no-rear-camera"
  | "generic";

type LensMode = "standard" | "ultrawide";

const SHUTTER_FLASH_MS = 150;
const MIN_CAPTURE_LOADING_MS = 240;

const ULTRA_WIDE_LABEL_RE =
  /ultra\s*-?\s*wide|0\.5x|超広角|back\s*ultra|wide\s*angle\s*2/i;
const FRONT_CAMERA_LABEL_RE = /front|user|face|前面|インカメラ/i;

function isDevCameraFallbackAllowed(): boolean {
  if (process.env.NODE_ENV === "development") return true;
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1";
}

function classifyCameraError(
  err: unknown,
  hasRearRequirement: boolean
): CameraErrorKind {
  if (err instanceof DOMException || err instanceof Error) {
    const name = err.name;
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "permission-denied";
    }
    if (
      hasRearRequirement &&
      (name === "OverconstrainedError" ||
        name === "NotFoundError" ||
        name === "DevicesNotFoundError")
    ) {
      return "no-rear-camera";
    }
  }
  return "generic";
}

function stopMediaStream(
  stream: MediaStream | null,
  videoEl: HTMLVideoElement | null
) {
  if (stream) {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
  if (videoEl) {
    videoEl.srcObject = null;
  }
}

function readTrackZoomRange(track: MediaStreamTrack | null): ZoomCapability | null {
  if (!track || typeof track.getCapabilities !== "function") return null;
  const caps = track.getCapabilities() as ExtendedMediaTrackCapabilities;
  if (
    caps.zoom &&
    typeof caps.zoom.min === "number" &&
    typeof caps.zoom.max === "number" &&
    caps.zoom.max > caps.zoom.min
  ) {
    return {
      min: caps.zoom.min,
      max: caps.zoom.max,
      step: caps.zoom.step || 0.1,
    };
  }
  return null;
}

async function detectUltraWideDeviceId(
  currentDeviceId: string | null
): Promise<string | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== "function"
  ) {
    return null;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const match = devices.find(
      (d) =>
        d.kind === "videoinput" &&
        d.deviceId &&
        d.deviceId !== currentDeviceId &&
        ULTRA_WIDE_LABEL_RE.test(d.label) &&
        !FRONT_CAMERA_LABEL_RE.test(d.label)
    );
    return match?.deviceId ?? null;
  } catch {
    return null;
  }
}

export function CameraCaptureView({
  isOpen,
  onCapture,
  onClose,
}: CameraCaptureViewProps) {
  const [sessionKey, setSessionKey] = useState(0);

  if (!isOpen) return null;

  return (
    <CameraSession
      key={sessionKey}
      onRetry={() => setSessionKey((k) => k + 1)}
      onCapture={onCapture}
      onClose={onClose}
    />
  );
}

interface CameraSessionProps {
  onRetry: () => void;
  onCapture: (result: CapturedPhoto) => void;
  onClose: () => void;
}

function CameraSession({ onRetry, onCapture, onClose }: CameraSessionProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const frozenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flashTimeoutRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const mountedRef = useRef(true);

  const hwZoomRangeRef = useRef<ZoomCapability | null>(null);
  const standardDeviceIdRef = useRef<string | null>(null);
  const ultraWideDeviceIdRef = useRef<string | null>(null);
  const hasNativeUltraWideRef = useRef(false);
  const activeLensRef = useRef<LensMode>("standard");
  const lensSwitchingRef = useRef(false);
  const desiredZoomRef = useRef(1);
  const digitalZoomRef = useRef(1);
  const hwApplyInFlightRef = useRef(false);
  const pendingHwZoomRef = useRef<number | null>(null);
  const torchOnRef = useRef(false);

  // ビューファインダーのピンチズーム用ポインタ追跡
  const pinchPointersRef = useRef<Map<number, { x: number; y: number }>>(
    new Map()
  );
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [errorKind, setErrorKind] = useState<CameraErrorKind>("generic");
  const [isDevFallback, setIsDevFallback] = useState(false);

  const [showGrid, setShowGrid] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [supportsUltraWide, setSupportsUltraWide] = useState(false);
  const [maxZoom, setMaxZoom] = useState(3);
  const [zoomValue, setZoomValue] = useState(1);
  const [digitalZoom, setDigitalZoom] = useState(1);
  const [animateDigitalZoom, setAnimateDigitalZoom] = useState(false);
  const [isSwitchingLens, setIsSwitchingLens] = useState(false);

  const [isCapturing, setIsCapturing] = useState(false);
  const [hasFrozenFrame, setHasFrozenFrame] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const minZoom = supportsUltraWide ? 0.5 : 1;

  const zoomPresets = useMemo(() => {
    const base = supportsUltraWide ? [0.5, 1, 2, 3] : [1, 2, 3];
    return base.filter((z) => z >= minZoom && z <= maxZoom);
  }, [supportsUltraWide, minZoom, maxZoom]);

  const cleanupStream = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    trackRef.current = null;
  }, []);

  const flushHardwareZoom = useCallback(async () => {
    if (hwApplyInFlightRef.current) return;
    hwApplyInFlightRef.current = true;
    try {
      while (pendingHwZoomRef.current !== null && mountedRef.current) {
        const target = pendingHwZoomRef.current;
        pendingHwZoomRef.current = null;
        const track = trackRef.current;
        if (!track) break;
        try {
          const constraint: ExtendedMediaTrackConstraintSet = { zoom: target };
          await track.applyConstraints({ advanced: [constraint] });
        } catch {
          // 未対応端末や切替直後は無視
        }
      }
    } finally {
      hwApplyInFlightRef.current = false;
    }
  }, []);

  const applyZoomToCurrentTrack = useCallback(
    (targetZoom: number, smoothDigital: boolean) => {
      const lensBase = activeLensRef.current === "ultrawide" ? 0.5 : 1;
      const desiredRelative = Math.max(0.5, targetZoom / lensBase);
      const hwRange = hwZoomRangeRef.current;

      let nextDigital = 1;
      if (hwRange) {
        const hwTarget = Math.min(
          hwRange.max,
          Math.max(hwRange.min, desiredRelative)
        );
        pendingHwZoomRef.current = hwTarget;
        void flushHardwareZoom();
        nextDigital = Math.max(1, desiredRelative / hwTarget);
      } else {
        nextDigital = Math.max(1, desiredRelative);
      }

      digitalZoomRef.current = nextDigital;
      setAnimateDigitalZoom(smoothDigital);
      setDigitalZoom(nextDigital);
    },
    [flushHardwareZoom]
  );

  const configureTrackCapabilities = useCallback(
    (videoTrack: MediaStreamTrack | null) => {
      const range = readTrackZoomRange(videoTrack);
      hwZoomRangeRef.current = range;

      if (videoTrack && typeof videoTrack.getCapabilities === "function") {
        const caps =
          videoTrack.getCapabilities() as ExtendedMediaTrackCapabilities;
        const canTorch = Boolean(caps.torch);
        setTorchSupported(canTorch);
        if (!canTorch) {
          torchOnRef.current = false;
          setTorchOn(false);
        } else if (torchOnRef.current) {
          const torchConstraint: ExtendedMediaTrackConstraintSet = {
            torch: true,
          };
          videoTrack
            .applyConstraints({ advanced: [torchConstraint] })
            .catch(() => {});
        }

        if (
          Array.isArray(caps.focusMode) &&
          caps.focusMode.includes("continuous")
        ) {
          const focusConstraint: ExtendedMediaTrackConstraintSet = {
            focusMode: "continuous",
          };
          videoTrack
            .applyConstraints({ advanced: [focusConstraint] })
            .catch(() => {});
        }
      } else {
        setTorchSupported(false);
      }

      return range;
    },
    []
  );

  const switchLens = useCallback(
    async (initialTargetLens: LensMode) => {
      if (
        lensSwitchingRef.current ||
        activeLensRef.current === initialTargetLens ||
        !mountedRef.current
      ) {
        return;
      }

      lensSwitchingRef.current = true;
      setIsSwitchingLens(true);

      let nextTargetLens: LensMode | null = initialTargetLens;

      try {
        while (nextTargetLens && mountedRef.current) {
          const targetLens: LensMode = nextTargetLens;
          nextTargetLens = null;

          if (activeLensRef.current === targetLens) {
            break;
          }

          const deviceId =
            targetLens === "ultrawide"
              ? ultraWideDeviceIdRef.current
              : standardDeviceIdRef.current;

          if (targetLens === "ultrawide" && !deviceId) {
            break;
          }

          try {
            const constraints: MediaStreamConstraints = {
              video: deviceId
                ? {
                    deviceId: { exact: deviceId },
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                  }
                : {
                    facingMode: { exact: "environment" },
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                  },
              audio: false,
            };

            // 一部モバイル端末は同時に2つの背面カメラを開けないため先に既存トラックを解放
            const previousStream = streamRef.current;
            if (previousStream) {
              for (const t of previousStream.getTracks()) {
                t.stop();
              }
              streamRef.current = null;
              trackRef.current = null;
            }

            const nextStream =
              await navigator.mediaDevices.getUserMedia(constraints);

            if (!mountedRef.current) {
              stopMediaStream(nextStream, null);
              return;
            }

            streamRef.current = nextStream;
            const nextTrack = nextStream.getVideoTracks()[0] ?? null;
            trackRef.current = nextTrack;
            activeLensRef.current = targetLens;

            const videoEl = videoRef.current;
            if (videoEl) {
              videoEl.srcObject = nextStream;
              await videoEl.play().catch(() => {});
            }

            configureTrackCapabilities(nextTrack);
            applyZoomToCurrentTrack(desiredZoomRef.current, false);
          } catch {
            // 超広角切替に失敗した場合は標準レンズへフォールバック
            if (targetLens === "ultrawide") {
              ultraWideDeviceIdRef.current = null;
              if (!hasNativeUltraWideRef.current && mountedRef.current) {
                setSupportsUltraWide(false);
                desiredZoomRef.current = Math.max(1, desiredZoomRef.current);
                setZoomValue(desiredZoomRef.current);
              }
            }
            // ストリームが閉じられたままにならないよう標準カメラを再起動
            if (!streamRef.current && mountedRef.current) {
              try {
                const fallbackStream =
                  await navigator.mediaDevices.getUserMedia({
                    video: standardDeviceIdRef.current
                      ? {
                          deviceId: { exact: standardDeviceIdRef.current },
                          width: { ideal: 1920 },
                          height: { ideal: 1080 },
                        }
                      : {
                          facingMode: { exact: "environment" },
                          width: { ideal: 1920 },
                          height: { ideal: 1080 },
                        },
                    audio: false,
                  });
                if (!mountedRef.current) {
                  stopMediaStream(fallbackStream, null);
                  return;
                }
                streamRef.current = fallbackStream;
                const track = fallbackStream.getVideoTracks()[0] ?? null;
                trackRef.current = track;
                activeLensRef.current = "standard";
                const videoEl = videoRef.current;
                if (videoEl) {
                  videoEl.srcObject = fallbackStream;
                  await videoEl.play().catch(() => {});
                }
                configureTrackCapabilities(track);
                applyZoomToCurrentTrack(desiredZoomRef.current, false);
              } catch {
                // ignore
              }
            }
          }

          // 切替中に目標倍率が別レンズ側へ変わっていたら追従する
          if (mountedRef.current) {
            const neededLens: LensMode =
              !hasNativeUltraWideRef.current &&
              ultraWideDeviceIdRef.current &&
              desiredZoomRef.current < 0.98
                ? "ultrawide"
                : "standard";
            if (neededLens !== activeLensRef.current) {
              nextTargetLens = neededLens;
            }
          }
        }
      } finally {
        lensSwitchingRef.current = false;
        if (mountedRef.current) {
          setIsSwitchingLens(false);
        }
      }
    },
    [applyZoomToCurrentTrack, configureTrackCapabilities]
  );

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;

    const startCamera = async () => {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== "function"
      ) {
        if (!cancelled) {
          setErrorKind("unsupported");
          setStatus("error");
        }
        return;
      }

      const allowFallback = isDevCameraFallbackAllowed();
      let stream: MediaStream | null = null;
      let usedFallback = false;

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      } catch (primaryErr) {
        const primaryKind = classifyCameraError(primaryErr, true);
        if (primaryKind === "no-rear-camera" && allowFallback) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
              audio: false,
            });
            usedFallback = true;
          } catch (fallbackErr) {
            if (!cancelled) {
              setErrorKind(classifyCameraError(fallbackErr, false));
              setStatus("error");
            }
            return;
          }
        } else {
          if (!cancelled) {
            setErrorKind(primaryKind);
            setStatus("error");
          }
          return;
        }
      }

      if (cancelled) {
        stopMediaStream(stream, null);
        return;
      }

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0] ?? null;
      trackRef.current = videoTrack;
      activeLensRef.current = "standard";

      const settings = videoTrack?.getSettings?.();
      standardDeviceIdRef.current = settings?.deviceId ?? null;

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});
      }

      if (cancelled) {
        cleanupStream();
        return;
      }

      const hwRange = configureTrackCapabilities(videoTrack);
      const nativeUltraWide = Boolean(hwRange && hwRange.min <= 0.55);
      hasNativeUltraWideRef.current = nativeUltraWide;

      let detectedUltraWideId: string | null = null;
      if (!nativeUltraWide && !usedFallback) {
        detectedUltraWideId = await detectUltraWideDeviceId(
          standardDeviceIdRef.current
        );
      }

      if (cancelled) {
        cleanupStream();
        return;
      }

      ultraWideDeviceIdRef.current = detectedUltraWideId;
      const canUltraWide = nativeUltraWide || Boolean(detectedUltraWideId);
      setSupportsUltraWide(canUltraWide);

      const resolvedMaxZoom = Math.min(
        5,
        Math.max(3, hwRange ? Math.floor(hwRange.max * 10) / 10 : 3)
      );
      setMaxZoom(resolvedMaxZoom);

      const initialZoom = 1;
      desiredZoomRef.current = initialZoom;
      setZoomValue(initialZoom);
      applyZoomToCurrentTrack(initialZoom, false);

      setIsDevFallback(usedFallback);
      setStatus("ready");
    };

    startCamera();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
        flashTimeoutRef.current = null;
      }
      cleanupStream();
    };
  }, [applyZoomToCurrentTrack, cleanupStream, configureTrackCapabilities]);

  const handleClose = () => {
    cleanupStream();
    onClose();
  };

  const handleToggleTorch = async () => {
    const track = trackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      const constraint: ExtendedMediaTrackConstraintSet = { torch: next };
      await track.applyConstraints({ advanced: [constraint] });
      torchOnRef.current = next;
      setTorchOn(next);
    } catch {
      // 未対応端末は無視
    }
  };

  const handleChangeZoom = useCallback(
    (nextZoom: number, options?: { commit?: boolean }) => {
      const clamped = Math.min(maxZoom, Math.max(minZoom, nextZoom));
      desiredZoomRef.current = clamped;
      setZoomValue(clamped);

      const commit = options?.commit ?? true;

      // 別レンズとして超広角カメラを持つ端末の切替制御
      if (!hasNativeUltraWideRef.current && ultraWideDeviceIdRef.current) {
        const shouldUseUltraWide = clamped < 0.98;
        const targetLens: LensMode = shouldUseUltraWide
          ? "ultrawide"
          : "standard";
        if (targetLens !== activeLensRef.current) {
          void switchLens(targetLens);
          return;
        }
      }

      applyZoomToCurrentTrack(clamped, commit);
    },
    [applyZoomToCurrentTrack, maxZoom, minZoom, switchLens]
  );

  // ビューファインダー上のピンチズーム
  const handleViewfinderPointerDown = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (status !== "ready" || isCapturing) return;
    pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPointersRef.current.size === 2) {
      const pts = Array.from(pinchPointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = { dist: Math.max(1, dist), zoom: desiredZoomRef.current };
    }
  };

  const handleViewfinderPointerMove = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!pinchPointersRef.current.has(e.pointerId)) return;
    pinchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pinchPointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / pinchStartRef.current.dist;
      const nextZoom = Math.round(pinchStartRef.current.zoom * ratio * 100) / 100;
      handleChangeZoom(nextZoom, { commit: false });
    }
  };

  const handleViewfinderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    pinchPointersRef.current.delete(e.pointerId);
    if (pinchPointersRef.current.size < 2 && pinchStartRef.current) {
      pinchStartRef.current = null;
      const rounded = Math.round(desiredZoomRef.current * 10) / 10;
      handleChangeZoom(rounded, { commit: true });
    }
  };

  const handleShutter = async () => {
    if (isCapturing || status !== "ready" || isSwitchingLens) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    const captureStartedAt = performance.now();
    const activeDigitalZoom = digitalZoomRef.current;

    try {
      // ボタンを押した瞬間のカメラ映像を同期的に切り出して静止画として固定する
      const capturedCanvas = captureVideoFrameToCanvas(
        videoEl,
        1600,
        PIN_PHOTO_ASPECT_RATIO,
        activeDigitalZoom
      );

      const frozenCanvas = frozenCanvasRef.current;
      if (frozenCanvas) {
        frozenCanvas.width = capturedCanvas.width;
        frozenCanvas.height = capturedCanvas.height;
        const frozenCtx = frozenCanvas.getContext("2d");
        if (frozenCtx) {
          frozenCtx.drawImage(capturedCanvas, 0, 0);
        }
      }

      videoEl.pause();
      setHasFrozenFrame(true);
      setIsCapturing(true);
      setCaptureError(null);
      setFlashActive(true);

      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
      }
      flashTimeoutRef.current = window.setTimeout(() => {
        flashTimeoutRef.current = null;
        if (mountedRef.current) {
          setFlashActive(false);
        }
      }, SHUTTER_FLASH_MS);

      // WebPエンコードでメインスレッドが占有される前に静止画とローディング表示を描画させる
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => resolve());
        });
      });

      if (!mountedRef.current) return;

      const { origBlob, thumbBlob } = await encodeCapturedCanvasToBlobs(
        capturedCanvas,
        640
      );

      if (!mountedRef.current) return;

      const previewUrl = URL.createObjectURL(origBlob);

      // 次ページの3D展開図でグレー表示にならないよう画像を事前デコードしておく
      const preloadImg = new Image();
      preloadImg.src = previewUrl;
      await preloadImg.decode().catch(() => {});

      const elapsedMs = performance.now() - captureStartedAt;
      if (elapsedMs < MIN_CAPTURE_LOADING_MS) {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, MIN_CAPTURE_LOADING_MS - elapsedMs);
        });
      }

      if (!mountedRef.current) {
        URL.revokeObjectURL(previewUrl);
        return;
      }

      cleanupStream();
      onCapture({ origBlob, thumbBlob, previewUrl });
    } catch (err) {
      if (!mountedRef.current) return;
      if (flashTimeoutRef.current !== null) {
        window.clearTimeout(flashTimeoutRef.current);
        flashTimeoutRef.current = null;
      }
      setHasFrozenFrame(false);
      setIsCapturing(false);
      setFlashActive(false);
      void videoEl.play().catch(() => {});
      setCaptureError(
        err instanceof Error
          ? err.message
          : "写真の撮影に失敗しました。もう一度お試しください。"
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col select-none">
      {/* 上部ツールバー */}
      <div className="relative z-20 flex items-center justify-between px-4 pt-4 pb-2 bg-gradient-to-b from-black/75 to-transparent">
        <button
          type="button"
          onClick={handleClose}
          disabled={isCapturing}
          className="flex items-center justify-center w-10 h-10 rounded-full bg-black/50 border border-white/15 backdrop-blur-md text-white hover:bg-black/70 transition disabled:opacity-40"
          aria-label="カメラを閉じる"
        >
          <X className="w-5 h-5" />
        </button>

        {isDevFallback && (
          <span className="px-3 py-1 rounded-full bg-brand-yellow/90 text-zinc-950 text-[11px] font-bold shadow">
            開発モード（PC / 前面カメラ）
          </span>
        )}

        <div className="flex items-center gap-2">
          {torchSupported && status === "ready" && (
            <button
              type="button"
              onClick={handleToggleTorch}
              disabled={isCapturing}
              className={`flex items-center justify-center w-10 h-10 rounded-full border backdrop-blur-md transition disabled:opacity-40 ${
                torchOn
                  ? "bg-brand-yellow border-brand-yellow text-zinc-950"
                  : "bg-black/50 border-white/15 text-white hover:bg-black/70"
              }`}
              aria-label="ライト切替"
            >
              <Flashlight className="w-4 h-4" />
            </button>
          )}
          {status === "ready" && (
            <button
              type="button"
              onClick={() => setShowGrid((prev) => !prev)}
              disabled={isCapturing}
              className={`flex items-center justify-center w-10 h-10 rounded-full border backdrop-blur-md transition disabled:opacity-40 ${
                showGrid
                  ? "bg-white/25 border-white/40 text-white"
                  : "bg-black/50 border-white/15 text-white/70 hover:bg-black/70"
              }`}
              aria-label="4分割グリッド線切替"
            >
              <Columns4 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 中央ビューファインダーエリア */}
      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center gap-2.5 px-3 py-2 overflow-hidden bg-black">
        {/* 16:12 撮影枠コンテナ */}
        <div
          style={{ aspectRatio: "16 / 12" }}
          onPointerDown={handleViewfinderPointerDown}
          onPointerMove={handleViewfinderPointerMove}
          onPointerUp={handleViewfinderPointerUp}
          onPointerCancel={handleViewfinderPointerUp}
          className="relative w-full max-w-[calc((100dvh-16rem)*16/12)] overflow-hidden rounded-lg border-2 border-white/85 bg-zinc-950 shadow-2xl touch-none"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            style={{
              transform:
                digitalZoom > 1.001
                  ? `scale(${digitalZoom.toFixed(4)})`
                  : undefined,
              transformOrigin: "center center",
              transition: animateDigitalZoom
                ? "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)"
                : "none",
            }}
            className="w-full h-full object-cover will-change-transform"
          />

          {/* シャッター押下瞬間の静止画フリーズ表示（16:12クロップ・デジタルズーム適用済み） */}
          <canvas
            ref={frozenCanvasRef}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 w-full h-full object-cover ${
              hasFrozenFrame ? "opacity-100" : "opacity-0"
            }`}
          />

          {/* 横幅(16)を4等分するグリッド線（縦線3本） */}
          {status === "ready" && showGrid && !isCapturing && (
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-y-0 left-1/4 w-px bg-white/55 shadow-[0_0_2px_rgba(0,0,0,0.75)]" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-white/55 shadow-[0_0_2px_rgba(0,0,0,0.75)]" />
              <div className="absolute inset-y-0 left-3/4 w-px bg-white/55 shadow-[0_0_2px_rgba(0,0,0,0.75)]" />
            </div>
          )}

          {/* 撮影確定〜次ページ遷移までのローディング表示 */}
          {isCapturing && hasFrozenFrame && (
            <div
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-black/45 backdrop-blur-[2px]"
            >
              <Loader2 className="w-8 h-8 animate-spin text-brand-orange" />
              <p className="text-xs font-bold text-white tracking-wide drop-shadow">
                写真を準備しています...
              </p>
            </div>
          )}

          {/* シャッターフラッシュ演出 */}
          {flashActive && (
            <div className="pointer-events-none absolute inset-0 z-20 bg-white/80 transition-opacity duration-150" />
          )}
        </div>

        <p className="text-[11px] font-medium text-white/65 tracking-wide">
          16 : 12 ・ 横幅4分割ガイド
        </p>
      </div>

      {/* 下部コントロールバー（シャッターボタンに沿った円弧ズームダイヤル） */}
      <div className="relative z-20 px-5 pt-1 pb-7 bg-gradient-to-t from-black/90 via-black/65 to-transparent flex flex-col items-center gap-2">
        <CameraZoomDial
          zoom={zoomValue}
          minZoom={minZoom}
          maxZoom={maxZoom}
          presets={zoomPresets}
          disabled={status !== "ready" || isCapturing}
          isSwitchingLens={isSwitchingLens}
          onChangeZoom={handleChangeZoom}
        >
          <button
            type="button"
            onClick={handleShutter}
            disabled={status !== "ready" || isCapturing || isSwitchingLens}
            aria-label="写真を撮影"
            className="w-20 h-20 rounded-full border-4 border-brand-orange p-1.5 flex items-center justify-center bg-black/35 shadow-lg shadow-brand-orange/30 transition active:scale-95 disabled:opacity-40"
          >
            <span className="w-full h-full rounded-full bg-white flex items-center justify-center text-zinc-900">
              {isCapturing && <Loader2 className="w-6 h-6 animate-spin" />}
            </span>
          </button>
        </CameraZoomDial>

        <p className="text-[11px] text-white/80 font-medium">
          {isCapturing
            ? "次の画面へ移動しています..."
            : "現地の「気づき」を撮影してください"}
        </p>
      </div>

      {/* 起動中スピナー（全画面オーバーレイ） */}
      {status === "loading" && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/85 px-6 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-brand-orange" />
          <p className="text-sm font-semibold text-zinc-200">
            カメラを起動しています...
          </p>
          <button
            type="button"
            onClick={handleClose}
            className="mt-2 px-4 py-2 rounded-2xl bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-bold hover:bg-zinc-700 transition"
          >
            キャンセル
          </button>
        </div>
      )}

      {/* エラー／PCブロック画面（全画面オーバーレイ） */}
      {status === "error" && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-zinc-950/95 px-6 text-center">
          <div className="w-16 h-16 rounded-full bg-brand-orange/15 border border-brand-orange/30 flex items-center justify-center text-brand-orange">
            {errorKind === "no-rear-camera" ? (
              <Smartphone className="w-8 h-8" />
            ) : (
              <CameraOff className="w-8 h-8" />
            )}
          </div>

          {errorKind === "no-rear-camera" && (
            <>
              <h2 className="text-base font-extrabold text-white">
                この端末からは投稿できません
              </h2>
              <p className="text-xs leading-relaxed text-zinc-300 max-w-xs">
                現地の様子を撮影して共有するため、背面カメラを搭載したスマートフォンからアクセスして投稿してください。（PCからはマップの閲覧のみ可能です）
              </p>
            </>
          )}

          {errorKind === "permission-denied" && (
            <>
              <h2 className="text-base font-extrabold text-white">
                カメラへのアクセスが許可されていません
              </h2>
              <p className="text-xs leading-relaxed text-zinc-300 max-w-xs">
                ブラウザの設定からカメラの使用を許可したあと、もう一度お試しください。
              </p>
            </>
          )}

          {errorKind === "unsupported" && (
            <>
              <h2 className="text-base font-extrabold text-white">
                カメラ機能を利用できません
              </h2>
              <p className="text-xs leading-relaxed text-zinc-300 max-w-xs">
                HTTPS接続のモバイルブラウザからアクセスしてください。
              </p>
            </>
          )}

          {errorKind === "generic" && (
            <>
              <h2 className="text-base font-extrabold text-white">
                カメラを起動できませんでした
              </h2>
              <p className="text-xs leading-relaxed text-zinc-300 max-w-xs">
                他のアプリでカメラを使用中の場合は閉じてから再度お試しください。
              </p>
            </>
          )}

          <div className="flex items-center gap-3 pt-2">
            {errorKind !== "no-rear-camera" &&
              errorKind !== "unsupported" && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-brand-orange text-white text-xs font-bold hover:bg-brand-orange-hover transition"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>再試行</span>
                </button>
              )}
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2.5 rounded-2xl bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-bold hover:bg-zinc-700 transition"
            >
              マップに戻る
            </button>
          </div>
        </div>
      )}

      {/* 撮影失敗通知 */}
      {captureError && (
        <div className="absolute bottom-36 inset-x-4 z-30 mx-auto max-w-sm px-4 py-2.5 rounded-2xl bg-red-600/90 text-white text-xs font-semibold text-center shadow-lg">
          {captureError}
        </div>
      )}
    </div>
  );
}
