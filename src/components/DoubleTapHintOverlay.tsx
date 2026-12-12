"use client";

import React from "react";
import { BRAND_COLORS } from "@/lib/theme-colors";

interface DoubleTapHintOverlayProps {
  /** 3Dピンの大きさに合わせたアイコンサイズ */
  size?: "sm" | "md";
  className?: string;
}

/**
 * 3D「！」ピンの写真中央に重ねるダブルタップ促進アニメーション。
 * pointer-events-none のため、アイコンの上からでもそのままダブルタップやドラッグ回転が可能。
 */
export function DoubleTapHintOverlay({
  size = "md",
  className = "",
}: DoubleTapHintOverlayProps) {
  const sizeClass =
    size === "sm"
      ? "w-[74px] h-[74px] sm:w-[82px] sm:h-[82px]"
      : "w-[88px] h-[88px] sm:w-[96px] sm:h-[96px]";

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-0 z-10 overflow-visible ${className}`}
    >
      {/* 指先中心 (41, 41) / 120 = (34.2%, 34.2%) が3Dピン写真部の中央 (50%, 38%) に重なるよう配置 */}
      <div
        className={`absolute left-1/2 top-[38%] -translate-x-[34%] -translate-y-[34%] ${sizeClass}`}
      >
        <svg
          viewBox="0 0 120 120"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full overflow-visible drop-shadow-[0_3px_6px_rgba(90,42,0,0.34)]"
        >
          {/* 外側の波紋リング */}
          <path
            d="M 32.9 69.4 A 29.5 29.5 0 1 1 70.1 46.1"
            stroke={BRAND_COLORS.yellow}
            strokeWidth="5.4"
            strokeLinecap="round"
            className="animate-double-tap-ripple-outer"
          />

          {/* 内側の波紋リング */}
          <path
            d="M 36.5 59.0 A 18.5 18.5 0 1 1 59.1 44.8"
            stroke={BRAND_COLORS.yellow}
            strokeWidth="5.4"
            strokeLinecap="round"
            className="animate-double-tap-ripple-inner"
          />

          {/* 指アイコン（2回トントンと押すアニメーション） */}
          <g className="animate-double-tap-hand">
            <g transform="translate(41 41) rotate(-32)">
              <path
                d="M -7.5 0 A 7.5 7.5 0 0 1 7.5 0 L 7.5 24 C 7.5 18.5 19.5 18.5 19.5 25 C 19.5 21.5 31.5 21.5 31.5 28 C 31.5 25 42 25.5 42 34 L 42 54 C 42 63 36.5 68 28 68 L 7 68 C 0 68 -5 64.5 -8.5 59.5 L -13.5 52 C -16 48 -14.5 43 -10.5 40.5 L -7.5 38.5 Z"
                fill={BRAND_COLORS.yellow}
              />
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}
