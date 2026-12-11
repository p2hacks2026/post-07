"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, X } from "lucide-react";
import { ExclamationPin3DCanvas } from "@/components/ExclamationPin3DCanvas";

export interface PostCaptureStageProps {
  imageUrl: string;
  avatarUrl: string | null;
  userName: string;
  dailyTopic: string;
  onRetake: () => void;
  onProceedToMemo: () => void;
}

const ROAD_TAP_ENABLE_DELAY_MS = 180;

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
  avatarAnchorY: number | null
): RoadGeometry {
  const w = Math.max(width, 280);
  const h = Math.max(height, 400);

  const strokeWidth = Math.max(38, Math.min(58, Math.min(w, h) * 0.11));
  const pad = strokeWidth * 0.9;

  // 左カーブ入口・右カーブ出口のX座標（左下寄りのS字）
  const edgeStartX = w;
  const edgeEndX = 0;
  const p1x = w * 0.3;
  const p2x = w * 0.25;

  // 画面中央 (x = 0.5w) が入口直線のどこを通るか（tMid = 0.5 / 0.7）
  const tMid = (w * 0.5 - edgeStartX) / (p1x - edgeStartX);

  // 「！」の丸アイコン（球体）の真下に道路の中心が来るように高さを合わせる
  const targetRoadY =
    avatarAnchorY !== null
      ? Math.max(h * 0.52, Math.min(h * 0.78, avatarAnchorY))
      : h * 0.71;

  // 右端→左カーブ入口までの斜め落差を決め、x=0.5w で必ず targetRoadY を通す
  const slopeDy = Math.min(h * 0.16, Math.max(h * 0.1, (h * 0.92 - targetRoadY) * 0.52));
  const edgeStartY = targetRoadY - slopeDy * tMid;
  const p1y = targetRoadY + slopeDy * (1 - tMid);

  // 左下の終点（左端・画面最下部の角付近）
  const edgeEndY = h * 0.97;

  // S字の内側にオレンジの隙間がくっきり出る縦ピッチ（画面下端までに収める）
  const availableDy = Math.max(strokeWidth * 1.7, h * 0.93 - p1y);
  const segDy = Math.min(
    availableDy / 2,
    Math.max(h * 0.082, strokeWidth * 1.25)
  );
  const midY = p1y + segDy;
  const p2y = midY + segDy;

  // 入口直線の方向ベクトル（右上 → 左下）
  const dx1 = p1x - edgeStartX;
  const dy1 = p1y - edgeStartY;
  const len1 = Math.hypot(dx1, dy1) || 1;
  const ux1 = dx1 / len1;
  const uy1 = dy1 / len1;

  // 画面右端の少し外側から同じ傾きで開始（描き始めが右端から自然に生える）
  const startX = edgeStartX - ux1 * pad;
  const startY = edgeStartY - uy1 * pad;

  // S字の横の張り出し幅（スマホでは画面左端を割らず、PC横長では間延びしない上限付き）
  const rX = Math.max(42, Math.min(w * 0.14, 112));
  const midX = p1x + rX * 0.3;

  // 左カーブ（入口直線から C1 連続で左に丸く張り出し mid へ）
  const handle1 = rX * 1.32;
  const cp1x = p1x + ux1 * handle1;
  const cp1y = p1y + uy1 * handle1;
  const cp2x = midX - rX * 1.18;
  const cp2y = midY - segDy * 0.2;

  // 出口直線の方向ベクトル（右上 → 左下）
  const dx2 = edgeEndX - p2x;
  const dy2 = edgeEndY - p2y;
  const len2 = Math.hypot(dx2, dy2) || 1;
  const ux2 = dx2 / len2;
  const uy2 = dy2 / len2;

  // 右カーブ（mid から C1 連続で右に丸く張り出し、出口直線へ C1 連続で合流）
  const handle2 = rX * 1.3;
  const cp3x = midX + rX * 1.18;
  const cp3y = midY + segDy * 0.2;
  const cp4x = p2x - ux2 * handle2;
  const cp4y = p2y - uy2 * handle2;

  // 画面左端の少し外側まで同じ傾きで抜ける
  const endX = edgeEndX + ux2 * pad;
  const endY = edgeEndY + uy2 * pad;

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
  const [avatarAnchorY, setAvatarAnchorY] = useState<number | null>(null);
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
    if (phase !== "road") return;

    const tapTimer = window.setTimeout(() => {
      setCanTapToSkip(true);
    }, ROAD_TAP_ENABLE_DELAY_MS);

    return () => {
      window.clearTimeout(tapTimer);
    };
  }, [phase]);

  const isRoad = phase === "road";
  const roadGeometry = buildRoadGeometry(
    stageSize.width,
    stageSize.height,
    avatarAnchorY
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
        isRoad ? "bg-[#FF7A00] cursor-pointer" : "bg-white"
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
            <defs>
              <mask
                id="road-reveal-mask"
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width={roadGeometry.width}
                height={roadGeometry.height}
              >
                <path
                  d={roadGeometry.pathD}
                  fill="none"
                  stroke="white"
                  strokeWidth={roadGeometry.strokeWidth + 24}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={1}
                  className="animate-road-draw"
                />
              </mask>
            </defs>

            <g mask="url(#road-reveal-mask)">
              {/* 道の落ち影（立体感） */}
              <path
                d={roadGeometry.pathD}
                transform="translate(0, 5)"
                fill="none"
                stroke="rgba(180, 68, 0, 0.28)"
                strokeWidth={roadGeometry.strokeWidth + 6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* 路肩（明るいクリームイエローの縁） */}
              <path
                d={roadGeometry.pathD}
                fill="none"
                stroke="#FFE999"
                strokeWidth={roadGeometry.strokeWidth + 6}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* 道の本体 */}
              <path
                d={roadGeometry.pathD}
                fill="none"
                stroke="#FFCB3B"
                strokeWidth={roadGeometry.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* 中央の白い破線（センターライン） */}
              <path
                d={roadGeometry.pathD}
                fill="none"
                stroke="rgba(255, 255, 255, 0.9)"
                strokeWidth={Math.max(
                  3,
                  Math.round(roadGeometry.strokeWidth * 0.09)
                )}
                strokeDasharray={`${Math.round(
                  roadGeometry.strokeWidth * 0.34
                )} ${Math.round(roadGeometry.strokeWidth * 0.32)}`}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          </svg>
        </div>
      )}

      {/* 上部エリア：折りたたみ時は「←」ボタン、オレンジ時は「今日のお題」 */}
      <div className="relative z-20 w-full max-w-md mx-auto px-6 pt-[max(1.25rem,env(safe-area-inset-top))] shrink-0">
        {!isRoad ? (
          <div className="flex items-center justify-between min-h-[48px]">
            <button
              type="button"
              onClick={onRetake}
              className="w-11 h-11 rounded-full border-2 border-[#FF7A00] bg-white text-[#FF7A00] flex items-center justify-center hover:bg-orange-50 active:scale-95 transition"
              aria-label="撮り直す"
              title="撮り直す"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.4]" />
            </button>
            <span className="text-xs font-bold text-zinc-400 tracking-wide">
              {isFolded ? "「！」が完成しました" : "「！」を組み立て中..."}
            </span>
            <div className="w-11" aria-hidden="true" />
          </div>
        ) : (
          <div className="pt-10 sm:pt-14 px-4 animate-fade-slide-up">
            <p className="text-sm font-bold text-white/95 tracking-wide">
              今日のお題
            </p>
            <h2 className="mt-1.5 text-2xl sm:text-[26px] font-black text-white leading-snug break-words drop-shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
              {dailyTopic}
            </h2>
          </div>
        )}
      </div>

      {/* 中央：同じ3D「！」キャンバスを白→オレンジへシームレスに引き継ぎ */}
      <div className="relative z-20 flex-1 w-full max-w-md mx-auto flex items-center justify-center">
        <div className="w-full h-full max-h-[460px]">
          <ExclamationPin3DCanvas
            imageUrl={imageUrl}
            avatarUrl={avatarUrl}
            userName={userName}
            mode="fold"
            forceFolded={isRoad}
            spinSpeedMultiplier={isRoad ? 1.85 : 1}
            interactive={!isRoad}
            onFoldComplete={() => setIsFolded(true)}
            onAvatarScreenPosition={({ y, radiusPx }) => {
              // アバター球体の少し下を道路の中心に合わせ、道の上にアイコンが乗る配置にする
              setAvatarAnchorY(y + radiusPx * 0.18);
            }}
            className="w-full h-full"
          />
        </div>
      </div>

      {/* 下部エリア：折りたたみ時は「×（撮り直し）」と「✓（決定）」、オレンジ時は控えめなヒント */}
      <div className="relative z-30 w-full max-w-md mx-auto px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-2 shrink-0 min-h-[108px] flex items-center justify-center">
        {!isRoad ? (
          <div className="flex items-center justify-center gap-12">
            <button
              type="button"
              onClick={onRetake}
              className="flex flex-col items-center gap-1.5 group"
              aria-label="撮り直す"
            >
              <span className="w-16 h-16 rounded-full bg-white border-2 border-zinc-200 text-zinc-600 shadow-md flex items-center justify-center group-hover:border-zinc-300 group-hover:bg-zinc-50 group-active:scale-95 transition">
                <X className="w-7 h-7 stroke-[2.5]" />
              </span>
              <span className="text-xs font-bold text-zinc-500">撮り直す</span>
            </button>

            <button
              type="button"
              onClick={() => setPhase("road")}
              className="flex flex-col items-center gap-1.5 group"
              aria-label="この写真で決定する"
            >
              <span
                className={`w-16 h-16 rounded-full bg-[#FF7A00] text-white shadow-lg shadow-orange-500/35 flex items-center justify-center group-hover:bg-[#ea6d00] group-active:scale-95 transition ${
                  isFolded ? "ring-4 ring-orange-200" : ""
                }`}
              >
                <Check className="w-8 h-8 stroke-[2.8]" />
              </span>
              <span className="text-xs font-bold text-[#FF7A00]">
                これにする
              </span>
            </button>
          </div>
        ) : (
          <p className="text-xs font-bold text-white/85 tracking-wide animate-pulse">
            タップして次へ
          </p>
        )}
      </div>
    </div>
  );
}
