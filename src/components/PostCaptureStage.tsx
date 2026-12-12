"use client";

import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { ExclamationPin3DCanvas } from "@/components/ExclamationPin3DCanvas";
import { DEFAULT_TOPIC_LABEL } from "@/lib/daily-topics";
import { BRAND_COLORS } from "@/lib/theme-colors";

export interface PostCaptureStageProps {
  imageUrl: string;
  avatarUrl: string | null;
  userName: string;
  dailyTopic: string;
  dailyTopicLabel?: string;
  onRetake: () => void;
  onProceedToMemo: () => void;
}

const AUTO_ROAD_DELAY_MS = 300;
const ROAD_TAP_ENABLE_DELAY_MS = 180;
const ROAD_DRAW_FALLBACK_MS = 3650;

interface RoadGeometry {
  width: number;
  height: number;
  pathD: string;
  strokeWidth: number;
}

/**
 * どんな画面サイズ・アスペクト比でも
 * 「右端（下から約38%）→ 中央『！』の下を通過 → 左下のS字カーブ → 左下角（左端）」
 * を滑らかな C1 連続曲線で結ぶ道パスを生成する。
 */
function buildRoadGeometry(
  width: number,
  height: number,
  avatarBottomY: number | null
): RoadGeometry {
  const w = Math.max(width, 280);
  const h = Math.max(height, 400);

  const strokeWidth = Math.max(36, Math.min(56, Math.min(w, h) * 0.115));
  const pad = strokeWidth * 1.15;

  // 「！」の丸アイコン（球体）の底辺が道の上に乗るように、球体下端の少し下を道の中心に合わせる
  const targetRoadY =
    avatarBottomY !== null
      ? Math.max(h * 0.52, Math.min(h * 0.8, avatarBottomY + strokeWidth * 0.08))
      : h * 0.73;

  // 右端から入り、画面左下角に道路の下縁が沿うように抜ける
  const edgeStartX = w;
  const edgeEndX = 0;
  const edgeEndY = h - strokeWidth * 0.34;

  // S字の横方向アンカー（コンパクトな折り返し比率を画面幅に合わせて維持）
  const sSpanX = Math.max(
    strokeWidth * 1.35,
    Math.min(w * 0.16, strokeWidth * 1.75)
  );
  const leftCurveX = Math.max(
    strokeWidth * 1.45,
    Math.min(w * 0.27, w * 0.5 - sSpanX * 1.25)
  );
  const p1x = leftCurveX + strokeWidth * 0.42;
  const p2x = leftCurveX + sSpanX * 0.58;

  // 画面中央 (x = 0.5w) が入口直線のどこを通るか
  const tMid = (w * 0.5 - edgeStartX) / (p1x - edgeStartX);
  const availFromMid = Math.max(strokeWidth * 2.6, edgeEndY - targetRoadY);

  // 入口直線の傾きを決め、x = 0.5w で必ず targetRoadY を通す
  const desiredSlope = Math.min(
    0.47,
    Math.max(0.22, (availFromMid * 0.46) / Math.max(1, w * 0.5))
  );
  const rawSlopeDy = desiredSlope * (edgeStartX - p1x);
  const maxUpperRise = targetRoadY - h * 0.26;
  const maxSlopeDyByTop = maxUpperRise / Math.max(0.2, tMid);
  const maxSlopeDyByBottom =
    (availFromMid * 0.34) / Math.max(0.15, 1 - tMid);
  const slopeDy = Math.max(
    h * 0.1,
    Math.min(rawSlopeDy, maxSlopeDyByTop, maxSlopeDyByBottom)
  );

  const edgeStartY = targetRoadY - slopeDy * tMid;
  const p1y = targetRoadY + slopeDy * (1 - tMid);

  // 出口直線を入口とほぼ平行（わずかに緩やか）にして左下角へ自然に沿わせる
  const upperSlope = slopeDy / Math.max(1, edgeStartX - p1x);
  const lowerSlope = upperSlope * 0.92;
  const idealP2y = edgeEndY - lowerSlope * p2x;

  // S字の縦ピッチはコンパクトに保ち、外側が丸く内側がくっきり折り返す形状にする
  const minP2y = p1y + strokeWidth * 1.55;
  const maxP2y = Math.min(
    edgeEndY - strokeWidth * 0.55,
    p1y + strokeWidth * 2.35
  );
  const p2y = Math.max(minP2y, Math.min(maxP2y, idealP2y));
  const sHeight = p2y - p1y;
  const midY = p1y + sHeight * 0.5;

  // 入口直線の方向ベクトル（右上 → 左下）
  const dx1 = p1x - edgeStartX;
  const dy1 = p1y - edgeStartY;
  const len1 = Math.hypot(dx1, dy1) || 1;
  const ux1 = dx1 / len1;
  const uy1 = dy1 / len1;

  // 画面右端の少し外側から同じ傾きで開始（描き始めが右端から自然に生える）
  const startX = edgeStartX - ux1 * pad;
  const startY = edgeStartY - uy1 * pad;

  // 出口直線の方向ベクトル（右上 → 左下）
  const dx2 = edgeEndX - p2x;
  const dy2 = edgeEndY - p2y;
  const len2 = Math.hypot(dx2, dy2) || 1;
  const ux2 = dx2 / len2;
  const uy2 = dy2 / len2;

  // 画面左端の少し外側まで同じ傾きで抜ける
  const endX = edgeEndX + ux2 * pad;
  const endY = edgeEndY + uy2 * pad;

  // S字の中間点と折り返し方向（左カーブ → 右カーブ）
  const midX = leftCurveX + sSpanX * 0.44;
  const mdx = sSpanX;
  const mdy = sHeight * 0.42;
  const mlen = Math.hypot(mdx, mdy) || 1;
  const umx = mdx / mlen;
  const umy = mdy / mlen;

  const hOut = strokeWidth * 1.15;
  const hMid = strokeWidth * 0.85;

  // 左カーブ（入口直線から C1 連続で左に丸く折り返し mid へ）
  const cp1x = p1x + ux1 * hOut;
  const cp1y = p1y + uy1 * hOut;
  const cp2x = midX - umx * hMid;
  const cp2y = midY - umy * hMid;

  // 右カーブ（mid から C1 連続で右に丸く折り返し、出口直線へ C1 連続で合流）
  const cp3x = midX + umx * hMid;
  const cp3y = midY + umy * hMid;
  const cp4x = p2x - ux2 * hOut;
  const cp4y = p2y - uy2 * hOut;

  const fmt = (n: number) => n.toFixed(1);
  const pathD = [
    `M ${fmt(startX)} ${fmt(startY)}`,
    `L ${fmt(p1x)} ${fmt(p1y)}`,
    `C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(midX)} ${fmt(midY)}`,
    `C ${fmt(cp3x)} ${fmt(cp3y)}, ${fmt(cp4x)} ${fmt(cp4y)}, ${fmt(p2x)} ${fmt(p2y)}`,
    `L ${fmt(endX)} ${fmt(endY)}`,
  ].join(" ");

  return { width: w, height: h, pathD, strokeWidth };
}

export function PostCaptureStage({
  imageUrl,
  avatarUrl,
  userName,
  dailyTopic,
  dailyTopicLabel = DEFAULT_TOPIC_LABEL,
  onRetake,
  onProceedToMemo,
}: PostCaptureStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>(
    () => ({
      width: typeof window !== "undefined" ? window.innerWidth : 390,
      height: typeof window !== "undefined" ? window.innerHeight : 844,
    })
  );
  const [phase, setPhase] = useState<"fold" | "road">("fold");
  const [isFolded, setIsFolded] = useState(false);
  const [canTapToSkip, setCanTapToSkip] = useState(false);
  const [isRoadDrawn, setIsRoadDrawn] = useState(false);
  const [avatarBottomY, setAvatarBottomY] = useState<number | null>(null);
  const hasAdvancedRef = useRef(false);
  const onProceedRef = useRef(onProceedToMemo);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize((prev) =>
          Math.abs(prev.width - rect.width) < 1 &&
          Math.abs(prev.height - rect.height) < 1
            ? prev
            : { width: rect.width, height: rect.height }
        );
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    onProceedRef.current = onProceedToMemo;
  }, [onProceedToMemo]);

  const advanceToMemo = () => {
    if (hasAdvancedRef.current) return;
    hasAdvancedRef.current = true;
    onProceedRef.current();
  };

  useEffect(() => {
    if (!isFolded || phase !== "fold") return;

    const autoRoadTimer = window.setTimeout(() => {
      setPhase("road");
    }, AUTO_ROAD_DELAY_MS);

    return () => {
      window.clearTimeout(autoRoadTimer);
    };
  }, [isFolded, phase]);

  useEffect(() => {
    if (phase !== "road") return;

    const tapTimer = window.setTimeout(() => {
      setCanTapToSkip(true);
    }, ROAD_TAP_ENABLE_DELAY_MS);

    const roadDoneFallbackTimer = window.setTimeout(() => {
      setIsRoadDrawn(true);
    }, ROAD_DRAW_FALLBACK_MS);

    return () => {
      window.clearTimeout(tapTimer);
      window.clearTimeout(roadDoneFallbackTimer);
    };
  }, [phase]);

  const isRoad = phase === "road";
  const roadGeometry = buildRoadGeometry(
    stageSize.width,
    stageSize.height,
    avatarBottomY
  );

  return (
    <div
      ref={stageRef}
      onClick={() => {
        if (isRoad && canTapToSkip) {
          advanceToMemo();
        }
      }}
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden select-none transition-colors duration-700 ease-out ${
        isRoad ? "bg-brand-orange cursor-pointer" : "bg-white"
      }`}
    >
      {/* オレンジ背景フェーズ：どの画面サイズでも右端から左下角へ引かれるS字の黄色い道（背面レイヤー） */}
      {isRoad && (
        <div
          className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
          aria-hidden="true"
        >
          <svg
            viewBox={`0 0 ${roadGeometry.width} ${roadGeometry.height}`}
            width={roadGeometry.width}
            height={roadGeometry.height}
            className="block w-full h-full"
          >
            <path
              d={roadGeometry.pathD}
              fill="none"
              stroke={BRAND_COLORS.yellow}
              strokeWidth={roadGeometry.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1}
              className="animate-road-draw"
              onAnimationEnd={() => setIsRoadDrawn(true)}
            />
          </svg>
        </div>
      )}

      {/* 上部エリア：折りたたみ中も高さを固定し、白→オレンジ遷移で「！」の位置がずれないようにする */}
      <div className="relative z-20 w-full max-w-md mx-auto px-6 pt-[max(1.25rem,env(safe-area-inset-top))] shrink-0">
        <div className="flex items-center min-h-[48px]">
          {isRoad && isRoadDrawn && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRetake();
              }}
              className="w-11 h-11 rounded-full border-2 border-white/90 bg-white/15 text-white backdrop-blur-sm flex items-center justify-center hover:bg-white/25 active:scale-95 transition animate-fade-slide-up"
              aria-label="カメラに戻る"
              title="カメラに戻る"
            >
              <X className="w-5 h-5 stroke-[2.5]" />
            </button>
          )}
        </div>
        <div
          className={`pt-2 sm:pt-4 px-4 ${
            isRoad ? "animate-fade-slide-up" : "invisible pointer-events-none"
          }`}
          aria-hidden={!isRoad}
        >
          <p className="text-sm font-bold text-white/95 tracking-wide">
            {dailyTopicLabel}
          </p>
          <h2 className="mt-1.5 text-2xl sm:text-[26px] font-black text-white leading-snug break-words drop-shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
            {dailyTopic}
          </h2>
        </div>
      </div>

      {/* 中央：同じ3D「！」キャンバスを白→オレンジへシームレスに引き継ぎ */}
      <div className="relative z-20 flex-1 w-full max-w-md mx-auto flex items-center justify-center">
        <div className="w-full h-full max-h-[min(46dvh,360px)]">
          <ExclamationPin3DCanvas
            imageUrl={imageUrl}
            avatarUrl={avatarUrl}
            userName={userName}
            mode="fold"
            forceFolded={isRoad}
            spinSpeedMultiplier={isRoad ? 1.85 : 1}
            interactive={false}
            onFoldComplete={() => setIsFolded(true)}
            onAvatarScreenPosition={({ y, radiusPx }) => {
              // 球体の底辺Yを渡し、道の上にアイコンが乗る配置に合わせる
              setAvatarBottomY(y + radiusPx);
            }}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* 下部エリア：オレンジ時のみ「タップして次へ」を表示 */}
      <div className="relative z-30 w-full max-w-md mx-auto px-6 pb-[max(1.75rem,env(safe-area-inset-bottom))] pt-2 shrink-0 min-h-[88px] flex items-center justify-center">
        {isRoad && (
          <p className="text-xs font-bold text-white/85 tracking-wide animate-pulse">
            タップして次へ
          </p>
        )}
      </div>
    </div>
  );
}
