"use client";

import React, { useId, useSyncExternalStore } from "react";

interface MemoPeelHintOverlayProps {
  className?: string;
}

/** 軌跡画像 (memo-peel-line.png) のサイズ */
const PATH_IMAGE_WIDTH = 102;
const PATH_IMAGE_HEIGHT = 122;

/** 軌跡画像の線の中心をなぞるパス。左下の端から右上の端へ向かう（両端は丸い端と影が切れないよう少し延長） */
const TRACE_PATH =
  "M 0 117 L 4 115 C 38 100.5, 73 46, 95 4 L 97 0";
const TRACE_START = { x: 4, y: 115 };

/** 指アイコン (memo-peel-hand.png 64x63) を画像と同じ原寸で表示し、指先をパス上に乗せる */
const HAND_WIDTH = 64;
const HAND_HEIGHT = 63;
const FINGERTIP_X = 5;
const FINGERTIP_Y = 4;

/** アニメーション1周期 */
const DURATION = "1.7s";
/**
 * タイムライン:
 * 0 → 0.12  指が線の左下の端に現れて押し込む
 * 0.12 → 0.56 指が素早く線をなぞり、なぞった所から軌跡の線が描かれる
 * 0.56 → 0.72 右上でひと呼吸
 * 0.72 → 0.86 フェードアウト
 */
const KEY_TIMES = "0; 0.12; 0.56; 0.72; 0.86; 1";
const KEY_SPLINES =
  "0 0 1 1; 0.35 0 0.15 1; 0 0 1 1; 0 0 1 1; 0 0 1 1";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION_QUERY).matches,
    () => false
  );
}

/**
 * 複数枚のメモを左下から右上へめくる操作を案内する初回限定ガイドアニメーション。
 * 指がカーブの端から軌跡をなぞり、なぞった所に線が描かれていく。
 * pointer-events-none のため、ガイドの上からでもそのままドラッグしてめくれる。
 */
export function MemoPeelHintOverlay({
  className = "",
}: MemoPeelHintOverlayProps) {
  const rawId = useId();
  const maskId = `memo-peel-trace-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const prefersReducedMotion = usePrefersReducedMotion();

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-0 z-30 overflow-visible ${className}`}
    >
      <div className="absolute left-3.5 bottom-4 w-[102px] h-[122px] overflow-visible">
        <svg
          viewBox={`0 0 ${PATH_IMAGE_WIDTH} ${PATH_IMAGE_HEIGHT}`}
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full overflow-visible"
        >
          {prefersReducedMotion ? (
            <>
              <image
                href="/hints/memo-peel-line.png"
                width={PATH_IMAGE_WIDTH}
                height={PATH_IMAGE_HEIGHT}
              />
              <image
                href="/hints/memo-peel-hand.png"
                x={TRACE_START.x - FINGERTIP_X}
                y={TRACE_START.y - FINGERTIP_Y}
                width={HAND_WIDTH}
                height={HAND_HEIGHT}
              />
            </>
          ) : (
            <>
              <defs>
                {/* なぞった所だけ軌跡画像を見せるマスク */}
                <mask
                  id={maskId}
                  maskUnits="userSpaceOnUse"
                  x={-20}
                  y={-20}
                  width={188}
                  height={160}
                >
                  <path
                    d={TRACE_PATH}
                    pathLength={1}
                    fill="none"
                    stroke="#fff"
                    strokeWidth={28}
                    strokeLinecap="butt"
                    strokeLinejoin="round"
                    strokeDasharray="1 2"
                    strokeDashoffset={1}
                  >
                    <animate
                      attributeName="stroke-dashoffset"
                      dur={DURATION}
                      repeatCount="indefinite"
                      values="1; 1; 0; 0; 0; 0"
                      keyTimes={KEY_TIMES}
                      calcMode="spline"
                      keySplines={KEY_SPLINES}
                    />
                  </path>
                </mask>
              </defs>

              <g opacity={0}>
                <animate
                  attributeName="opacity"
                  dur={DURATION}
                  repeatCount="indefinite"
                  values="0; 1; 1; 1; 0; 0"
                  keyTimes={KEY_TIMES}
                />

                {/* 指がなぞった所から描かれる軌跡の線 */}
                <image
                  href="/hints/memo-peel-line.png"
                  width={PATH_IMAGE_WIDTH}
                  height={PATH_IMAGE_HEIGHT}
                  mask={`url(#${maskId})`}
                />

                {/* 線をなぞる指アイコン（指先がパス上に乗る） */}
                <g>
                  <animateMotion
                    dur={DURATION}
                    repeatCount="indefinite"
                    path={TRACE_PATH}
                    keyPoints="0; 0; 1; 1; 1; 1"
                    keyTimes={KEY_TIMES}
                    calcMode="spline"
                    keySplines={KEY_SPLINES}
                  />
                  <g>
                    <animateTransform
                      attributeName="transform"
                      type="scale"
                      dur={DURATION}
                      repeatCount="indefinite"
                      values="1.08; 1; 1; 1; 1; 1"
                      keyTimes={KEY_TIMES}
                    />
                    <image
                      href="/hints/memo-peel-hand.png"
                      x={-FINGERTIP_X}
                      y={-FINGERTIP_Y}
                      width={HAND_WIDTH}
                      height={HAND_HEIGHT}
                    />
                  </g>
                </g>
              </g>
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
