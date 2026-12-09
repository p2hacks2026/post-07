"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  CameraOff,
  Columns4,
  Flashlight,
  Loader2,
  RefreshCw,
  RotateCw,
  Smartphone,
  X,
} from "lucide-react";
import {
  capturePhotoBlobToAspectBlobs,
  captureVideoFrameToBlobs,
  PIN_PHOTO_ASPECT_RATIO,
} from "@/lib/image-utils";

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

interface ImageCaptureInstance {
  takePhoto: () => Promise<Blob>;
}

type ImageCaptureCtor = new (track: MediaStreamTrack) => ImageCaptureInstance;

type CameraErrorKind =
  | "unsupported"
  | "permission-denied"
  | "no-rear-camera"
  | "generic";

function getImageCaptureCtor(): ImageCaptureCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & { ImageCapture?: ImageCaptureCtor };
  return typeof win.ImageCapture === "function" ? win.ImageCapture : null;
}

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
  const streamRef = useRef<MediaStream | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);

  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading"
  );
  const [errorKind, setErrorKind] = useState<CameraErrorKind>("generic");
  const [isDevFallback, setIsDevFallback] = useState(false);

  const [showGrid, setShowGrid] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [zoomRange, setZoomRange] = useState<ZoomCapability | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [isCapturing, setIsCapturing] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const cleanupStream = useCallback(() => {
    stopMediaStream(streamRef.current, videoRef.current);
    streamRef.current = null;
    trackRef.current = null;
  }, []);

  useEffect(() => {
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

      const videoEl = videoRef.current;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});
      }

      if (cancelled) {
        cleanupStream();
        return;
      }

      if (videoTrack && typeof videoTrack.getCapabilities === "function") {
        const caps =
          videoTrack.getCapabilities() as ExtendedMediaTrackCapabilities;
        if (caps.torch) {
          setTorchSupported(true);
        }
        if (
          caps.zoom &&
          typeof caps.zoom.min === "number" &&
          typeof caps.zoom.max === "number" &&
          caps.zoom.max > caps.zoom.min
        ) {
          const range: ZoomCapability = {
            min: caps.zoom.min,
            max: caps.zoom.max,
            step: caps.zoom.step || 0.1,
          };
          setZoomRange(range);
          const initialZoom =
            1 >= range.min && 1 <= range.max ? 1 : range.min;
          setZoomValue(initialZoom);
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
      }

      setIsDevFallback(usedFallback);
      setStatus("ready");
    };

    startCamera();

    return () => {
      cancelled = true;
      cleanupStream();
    };
  }, [cleanupStream]);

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
      setTorchOn(next);
    } catch {
      // 未対応端末は無視
    }
  };

  const handleChangeZoom = async (nextZoom: number) => {
    const track = trackRef.current;
    if (!track || !zoomRange) return;
    const clamped = Math.min(zoomRange.max, Math.max(zoomRange.min, nextZoom));
    setZoomValue(clamped);
    try {
      const constraint: ExtendedMediaTrackConstraintSet = { zoom: clamped };
      await track.applyConstraints({ advanced: [constraint] });
    } catch {
      // 未対応端末は無視
    }
  };

  const handleShutter = async () => {
    if (isCapturing || status !== "ready") return;
    const videoEl = videoRef.current;
    const track = trackRef.current;
    if (!videoEl) return;

    setIsCapturing(true);
    setCaptureError(null);
    setFlashActive(true);
    window.setTimeout(() => setFlashActive(false), 160);

    try {
      let origBlob: Blob | null = null;
      let thumbBlob: Blob | null = null;

      const ImageCaptureApi = getImageCaptureCtor();
      if (ImageCaptureApi && track) {
        try {
          const imageCapture = new ImageCaptureApi(track);
          const photoBlob = await imageCapture.takePhoto();
          const captured = await capturePhotoBlobToAspectBlobs(
            photoBlob,
            PIN_PHOTO_ASPECT_RATIO,
            1800,
            720
          );
          origBlob = captured.origBlob;
          thumbBlob = captured.thumbBlob;
        } catch {
          // takePhoto失敗時はvideoフレームから直接フォールバック
        }
      }

      if (!origBlob || !thumbBlob) {
        const captured = await captureVideoFrameToBlobs(
          videoEl,
          1800,
          720,
          PIN_PHOTO_ASPECT_RATIO
        );
        origBlob = captured.origBlob;
        thumbBlob = captured.thumbBlob;
      }

      const previewUrl = URL.createObjectURL(origBlob);
      cleanupStream();
      onCapture({ origBlob, thumbBlob, previewUrl });
    } catch (err) {
      setCaptureError(
        err instanceof Error
          ? err.message
          : "写真の撮影に失敗しました。もう一度お試しください。"
      );
      setIsCapturing(false);
    }
  };

  const zoomPresets = zoomRange
    ? [1, 2, 3].filter(
        (z) => z >= zoomRange.min && z <= zoomRange.max
      )
    : [];

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col landscape:flex-row select-none">
      {/* ツールバー（縦向き時は上部、横向き時は左サイド） */}
      <div className="relative z-20 flex items-center justify-between px-4 pt-4 pb-2 bg-gradient-to-b from-black/75 to-transparent landscape:bg-none landscape:bg-black/75 landscape:flex-col landscape:w-16 landscape:px-2 landscape:py-4 landscape:border-r landscape:border-white/10">
        <button
          type="button"
          onClick={handleClose}
          className="flex items-center justify-center w-10 h-10 rounded-full bg-black/50 border border-white/15 backdrop-blur-md text-white hover:bg-black/70 transition"
          aria-label="カメラを閉じる"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-2 landscape:flex-col">
          {torchSupported && status === "ready" && (
            <button
              type="button"
              onClick={handleToggleTorch}
              className={`flex items-center justify-center w-10 h-10 rounded-full border backdrop-blur-md transition ${
                torchOn
                  ? "bg-amber-400 border-amber-300 text-zinc-950"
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
              className={`flex items-center justify-center w-10 h-10 rounded-full border backdrop-blur-md transition ${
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
      <div className="relative flex-1 min-w-0 min-h-0 flex flex-col items-center justify-center gap-2.5 px-3 py-2 landscape:px-4 landscape:py-3 overflow-hidden bg-black">
        {isDevFallback && (
          <span className="px-3 py-1 rounded-full bg-amber-500/90 text-zinc-950 text-[11px] font-bold shadow">
            開発モード（PC / 前面カメラ）
          </span>
        )}

        {/* 縦向き時のみ表示する横向き構え案内 */}
        <div className="landscape:hidden inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-zinc-200">
          <RotateCw className="w-3.5 h-3.5 text-orange-400" />
          <span>スマホを横向きに構えて撮影してください（18:5）</span>
        </div>

        {/* 18:5 撮影枠コンテナ */}
        <div
          style={{ aspectRatio: "18 / 5" }}
          className="relative w-full landscape:max-w-[calc((100dvh-7.5rem)*18/5)] overflow-hidden rounded-lg border-2 border-white/85 bg-zinc-950 shadow-2xl"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover"
          />

          {/* 横幅4分割グリッド線（縦線3本） */}
          {status === "ready" && showGrid && (
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute inset-y-0 left-1/4 w-px bg-white/55 shadow-[0_0_2px_rgba(0,0,0,0.75)]" />
              <div className="absolute inset-y-0 left-1/2 w-px bg-white/55 shadow-[0_0_2px_rgba(0,0,0,0.75)]" />
              <div className="absolute inset-y-0 left-3/4 w-px bg-white/55 shadow-[0_0_2px_rgba(0,0,0,0.75)]" />
            </div>
          )}

          {/* シャッターフラッシュ演出 */}
          {flashActive && (
            <div className="pointer-events-none absolute inset-0 bg-white/80 transition-opacity duration-150" />
          )}
        </div>

        <p className="text-[11px] font-medium text-white/65 tracking-wide">
          18 : 5 ・ 横幅4分割ガイド
        </p>

        {/* ズームコントロール（対応端末のみ） */}
        {status === "ready" && zoomRange && (
          <div className="w-full max-w-xs flex flex-col items-center gap-1.5 pt-0.5">
            {zoomPresets.length > 1 && (
              <div className="flex items-center gap-2">
                {zoomPresets.map((preset) => {
                  const active = Math.abs(zoomValue - preset) < 0.15;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleChangeZoom(preset)}
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold transition ${
                        active
                          ? "bg-orange-500 text-white"
                          : "bg-white/15 text-white/85 hover:bg-white/25"
                      }`}
                    >
                      {preset}x
                    </button>
                  );
                })}
              </div>
            )}
            <div className="w-full flex items-center gap-2.5">
              <span className="text-[11px] font-mono text-white/75 w-10 text-right">
                {zoomValue.toFixed(1)}x
              </span>
              <input
                type="range"
                min={zoomRange.min}
                max={zoomRange.max}
                step={zoomRange.step}
                value={zoomValue}
                onChange={(e) => handleChangeZoom(Number(e.target.value))}
                className="flex-1 accent-orange-500"
                aria-label="ズーム倍率"
              />
            </div>
          </div>
        )}
      </div>

      {/* シャッターバー（縦向き時は下部、横向き時は右サイド） */}
      <div className="relative z-20 px-5 pt-2 pb-8 bg-gradient-to-t from-black/85 via-black/60 to-transparent landscape:bg-none landscape:bg-black/75 landscape:w-28 landscape:px-3 landscape:py-4 landscape:border-l landscape:border-white/10 flex flex-col items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={handleShutter}
          disabled={status !== "ready" || isCapturing}
          aria-label="写真を撮影"
          className="w-20 h-20 landscape:w-18 landscape:h-18 rounded-full border-4 border-white p-1.5 flex items-center justify-center transition active:scale-95 disabled:opacity-40"
        >
          <span className="w-full h-full rounded-full bg-white flex items-center justify-center text-zinc-900">
            {isCapturing && <Loader2 className="w-6 h-6 animate-spin" />}
          </span>
        </button>

        <p className="text-[11px] text-white/80 font-medium text-center leading-tight">
          現地の「気づき」を撮影
        </p>
      </div>

      {/* 起動中スピナー（全画面オーバーレイ） */}
      {status === "loading" && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-black/85 px-6 text-center">
          <Loader2 className="w-8 h-8 animate-spin text-orange-400" />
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
          <div className="w-16 h-16 rounded-full bg-orange-500/15 border border-orange-400/30 flex items-center justify-center text-orange-400">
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
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 transition"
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
        <div className="absolute bottom-28 landscape:bottom-4 inset-x-4 z-30 mx-auto max-w-sm px-4 py-2.5 rounded-2xl bg-red-600/90 text-white text-xs font-semibold text-center shadow-lg">
          {captureError}
        </div>
      )}
    </div>
  );
}
