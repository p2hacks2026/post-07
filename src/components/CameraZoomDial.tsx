"use client";

import React, { useCallback, useId, useMemo, useRef, useState } from "react";
import { BRAND_COLORS } from "@/lib/theme-colors";

interface CameraZoomDialProps {
  zoom: number;
  minZoom: number;
  maxZoom: number;
  presets: number[];
  disabled?: boolean;
  isSwitchingLens?: boolean;
  onChangeZoom: (nextZoom: number, options?: { commit?: boolean }) => void;
  children: React.ReactNode;
}

const DIAL_WIDTH = 280;
const DIAL_HEIGHT = 160;
const CENTER_X = 140;
const CENTER_Y = 118;
const TICK_INNER_R = 50;
const TICK_OUTER_R = 55;
const MAJOR_TICK_INNER_R = 48.5;
const MAJOR_TICK_OUTER_R = 57;
const LABEL_RADIUS = 71;

// 2倍ごとの回転角度（0.5x = -40°, 1.0x = 0°, 2.0x = +40°, 3.0x ≈ +63.4°）
const DEG_PER_OCTAVE = 40;
const MAX_VISIBLE_DEG = 76;
const SNAP_THRESHOLD_DEG = 5.5;
const DRAG_THRESHOLD_PX = 6;

function zoomToAngle(zoom: number): number {
  return Math.log2(Math.max(0.25, zoom)) * DEG_PER_OCTAVE;
}

function angleToZoom(angleDeg: number): number {
  return Math.pow(2, angleDeg / DEG_PER_OCTAVE);
}

function normalizeDeltaDeg(delta: number): number {
  let d = delta;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function formatZoomLabel(value: number): string {
  return `${value.toFixed(1)}x`;
}

export function CameraZoomDial({
  zoom,
  minZoom,
  maxZoom,
  presets,
  disabled = false,
  isSwitchingLens = false,
  onChangeZoom,
  children,
}: CameraZoomDialProps) {
  const reactId = useId();
  const maskId = `zoom-dial-fade-${reactId.replace(/:/g, "")}`;
  const gradId = `zoom-dial-grad-${reactId.replace(/:/g, "")}`;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    lastPointerAngle: number;
    liveDialAngle: number;
    hasMoved: boolean;
    pendingPreset: number | null;
    suppressNextClick: boolean;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastPointerAngle: 0,
    liveDialAngle: 0,
    hasMoved: false,
    pendingPreset: null,
    suppressNextClick: false,
  });

  const minAngle = useMemo(() => zoomToAngle(minZoom), [minZoom]);
  const maxAngle = useMemo(() => zoomToAngle(maxZoom), [maxZoom]);
  const clampedZoom = Math.min(maxZoom, Math.max(minZoom, zoom));
  const currentAngle = zoomToAngle(clampedZoom);

  const presetAngles = useMemo(
    () =>
      presets.map((value) => ({
        value,
        angle: zoomToAngle(value),
      })),
    [presets]
  );

  const tickAngles = useMemo(() => {
    const startStep = Math.ceil(minAngle / 5) * 5;
    const endStep = Math.floor(maxAngle / 5) * 5;
    const ticks: Array<{ angle: number; major: boolean }> = [];
    for (let deg = startStep; deg <= endStep; deg += 5) {
      const isMajor = presetAngles.some((p) => Math.abs(p.angle - deg) < 2.2);
      ticks.push({ angle: deg, major: isMajor });
    }
    for (const preset of presetAngles) {
      if (!ticks.some((t) => Math.abs(t.angle - preset.angle) < 1.5)) {
        ticks.push({ angle: preset.angle, major: true });
      }
    }
    return ticks;
  }, [minAngle, maxAngle, presetAngles]);

  const getPointerAngleFromCenter = useCallback(
    (clientX: number, clientY: number): number => {
      const el = containerRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + (CENTER_X / DIAL_WIDTH) * rect.width;
      const cy = rect.top + (CENTER_Y / DIAL_HEIGHT) * rect.height;
      // 12時方向を0°、左を負、右を正とする極座標角
      return Math.atan2(clientX - cx, -(clientY - cy)) * (180 / Math.PI);
    },
    []
  );

  const clampAngle = useCallback(
    (deg: number) => Math.min(maxAngle, Math.max(minAngle, deg)),
    [minAngle, maxAngle]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("[data-shutter-zone='true']")) {
      return;
    }

    const presetEl = target?.closest<HTMLElement>("[data-zoom-preset]");
    const pendingPreset = presetEl
      ? Number(presetEl.dataset.zoomPreset)
      : null;

    const pointerAngle = getPointerAngleFromCenter(e.clientX, e.clientY);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastPointerAngle: pointerAngle,
      liveDialAngle: currentAngle,
      hasMoved: false,
      pendingPreset:
        pendingPreset !== null && Number.isFinite(pendingPreset)
          ? pendingPreset
          : null,
      suppressNextClick: false,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (state.pointerId !== e.pointerId || disabled) return;

    const pointerAngle = getPointerAngleFromCenter(e.clientX, e.clientY);
    const deltaDeg = normalizeDeltaDeg(pointerAngle - state.lastPointerAngle);
    state.lastPointerAngle = pointerAngle;

    if (!state.hasMoved) {
      const dist = Math.hypot(
        e.clientX - state.startX,
        e.clientY - state.startY
      );
      if (dist < DRAG_THRESHOLD_PX) {
        return;
      }
      state.hasMoved = true;
      setIsDragging(true);
    }

    // 指を左へ回す(deltaDeg < 0)と右側の高倍率が中央へ来る(zoom増加)
    const nextAngle = clampAngle(state.liveDialAngle - deltaDeg);
    state.liveDialAngle = nextAngle;

    const rawZoom = angleToZoom(nextAngle);
    const nextZoom = Math.min(maxZoom, Math.max(minZoom, rawZoom));
    onChangeZoom(Math.round(nextZoom * 100) / 100, { commit: false });
  };

  const finishPointerInteraction = (
    e: React.PointerEvent<HTMLDivElement>,
    canceled: boolean
  ) => {
    const state = dragStateRef.current;
    if (state.pointerId !== e.pointerId) return;

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const wasDrag = state.hasMoved;
    const pendingPreset = state.pendingPreset;
    const finalAngle = state.liveDialAngle;

    state.pointerId = null;
    state.hasMoved = false;
    state.pendingPreset = null;
    state.suppressNextClick = true;
    setIsDragging(false);

    if (canceled || disabled) return;

    if (!wasDrag && pendingPreset !== null) {
      onChangeZoom(pendingPreset, { commit: true });
      return;
    }

    if (wasDrag) {
      // プリセット付近で指を離したら吸着させる
      let snappedPreset: number | null = null;
      let bestDist = Infinity;
      for (const preset of presetAngles) {
        const dist = Math.abs(finalAngle - preset.angle);
        if (dist <= SNAP_THRESHOLD_DEG && dist < bestDist) {
          bestDist = dist;
          snappedPreset = preset.value;
        }
      }

      if (snappedPreset !== null) {
        onChangeZoom(snappedPreset, { commit: true });
      } else {
        const rawZoom = angleToZoom(finalAngle);
        const rounded = Math.round(rawZoom * 10) / 10;
        const nextZoom = Math.min(maxZoom, Math.max(minZoom, rounded));
        onChangeZoom(nextZoom, { commit: true });
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    const dominantDelta =
      Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (dominantDelta === 0) return;

    const nextAngle = clampAngle(currentAngle + dominantDelta * 0.08);
    const rawZoom = angleToZoom(nextAngle);
    const rounded = Math.round(rawZoom * 10) / 10;
    const nextZoom = Math.min(maxZoom, Math.max(minZoom, rounded));
    onChangeZoom(nextZoom, { commit: true });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = Math.min(maxZoom, Math.round((clampedZoom + 0.1) * 10) / 10);
      onChangeZoom(next, { commit: true });
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      const next = Math.max(minZoom, Math.round((clampedZoom - 0.1) * 10) / 10);
      onChangeZoom(next, { commit: true });
    }
  };

  const isOnPreset = presetAngles.some(
    (p) => Math.abs(p.angle - currentAngle) < 2.5
  );
  const showFloatingBadge = isDragging || !isOnPreset || isSwitchingLens;

  const arcTransition = isDragging
    ? "none"
    : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";

  const arcSpanRad = (70 * Math.PI) / 180;
  const guideArcPath = `M ${CENTER_X - 52.5 * Math.sin(arcSpanRad)} ${
    CENTER_Y - 52.5 * Math.cos(arcSpanRad)
  } A 52.5 52.5 0 0 1 ${CENTER_X + 52.5 * Math.sin(arcSpanRad)} ${
    CENTER_Y - 52.5 * Math.cos(arcSpanRad)
  }`;

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="ズーム倍率ダイヤル"
      aria-valuemin={minZoom}
      aria-valuemax={maxZoom}
      aria-valuenow={Number(clampedZoom.toFixed(1))}
      aria-valuetext={formatZoomLabel(clampedZoom)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointerInteraction(e, false)}
      onPointerCancel={(e) => finishPointerInteraction(e, true)}
      onWheel={handleWheel}
      onKeyDown={handleKeyDown}
      style={{ width: DIAL_WIDTH, height: DIAL_HEIGHT }}
      className={`relative select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-brand-orange/70 rounded-3xl ${
        disabled
          ? "opacity-50 pointer-events-none"
          : "cursor-grab active:cursor-grabbing"
      }`}
    >
      {/* ドラッグ中や中間倍率時にのみ表示する現在倍率バッジ */}
      <div
        className={`pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 transition-opacity duration-150 ${
          showFloatingBadge ? "opacity-100" : "opacity-0"
        }`}
      >
        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-zinc-900/90 border border-brand-orange/45 text-[11px] font-bold font-mono text-brand-orange shadow">
          {isSwitchingLens ? "切替中..." : formatZoomLabel(clampedZoom)}
        </span>
      </div>

      {/* シャッターボタンに沿う目盛り・固定オレンジ三角 */}
      <svg
        width={DIAL_WIDTH}
        height={DIAL_HEIGHT}
        viewBox={`0 0 ${DIAL_WIDTH} ${DIAL_HEIGHT}`}
        className="pointer-events-none absolute inset-0 overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={gradId}
            x1={CENTER_X - 60}
            y1={0}
            x2={CENTER_X + 60}
            y2={0}
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="white" stopOpacity="0" />
            <stop offset="18%" stopColor="white" stopOpacity="1" />
            <stop offset="82%" stopColor="white" stopOpacity="1" />
            <stop offset="100%" stopColor="white" stopOpacity="0" />
          </linearGradient>
          <mask id={maskId}>
            <rect
              x={0}
              y={0}
              width={DIAL_WIDTH}
              height={CENTER_Y - 12}
              fill={`url(#${gradId})`}
            />
          </mask>
        </defs>

        {/* ごく薄いガイド円弧 */}
        <path
          d={guideArcPath}
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth={1}
          strokeLinecap="round"
        />

        {/* 円弧に沿って一体回転する目盛りティック */}
        <g mask={`url(#${maskId})`}>
          <g
            style={{
              transform: `rotate(${-currentAngle}deg)`,
              transformOrigin: `${CENTER_X}px ${CENTER_Y}px`,
              transition: arcTransition,
            }}
          >
            {tickAngles.map((tick) => {
              const rad = (tick.angle * Math.PI) / 180;
              const rIn = tick.major ? MAJOR_TICK_INNER_R : TICK_INNER_R;
              const rOut = tick.major ? MAJOR_TICK_OUTER_R : TICK_OUTER_R;
              const x1 = CENTER_X + rIn * Math.sin(rad);
              const y1 = CENTER_Y - rIn * Math.cos(rad);
              const x2 = CENTER_X + rOut * Math.sin(rad);
              const y2 = CENTER_Y - rOut * Math.cos(rad);
              const isCenterTick = Math.abs(tick.angle - currentAngle) < 3.2;

              return (
                <line
                  key={tick.angle}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={
                    isCenterTick
                      ? BRAND_COLORS.orange
                      : tick.major
                        ? "rgba(255,255,255,0.78)"
                        : "rgba(255,255,255,0.3)"
                  }
                  strokeWidth={isCenterTick ? 2 : tick.major ? 1.5 : 1}
                  strokeLinecap="round"
                />
              );
            })}
          </g>
        </g>

        {/* 12時方向の固定オレンジ三角インジケータ */}
        <polygon
          points={`${CENTER_X - 4.5},25 ${CENTER_X + 4.5},25 ${CENTER_X},32.5`}
          fill={BRAND_COLORS.orange}
        />
      </svg>

      {/* シャッターボタン中心を軸に真円軌道で回転する倍率ラベル群 */}
      <div
        style={{ left: `${CENTER_X}px`, top: `${CENTER_Y}px` }}
        className="absolute w-0 h-0"
      >
        {presetAngles.map((preset) => {
          const relDeg = preset.angle - currentAngle;
          const absDeg = Math.abs(relDeg);
          const isActive = absDeg < 6;
          const edgeOpacity =
            absDeg > 50
              ? Math.max(0, 1 - (absDeg - 50) / (MAX_VISIBLE_DEG - 50))
              : 1;
          const opacity = (isActive ? 1 : 0.65) * edgeOpacity;
          const scale = isActive ? 1.08 : Math.max(0.78, 0.9 - absDeg * 0.002);

          return (
            <div
              key={preset.value}
              style={{
                transform: `rotate(${relDeg}deg)`,
                transition: arcTransition,
              }}
              className="absolute left-0 top-0 w-0 h-0"
            >
              <button
                type="button"
                data-zoom-preset={preset.value}
                tabIndex={-1}
                onClick={() => {
                  if (dragStateRef.current.suppressNextClick) {
                    dragStateRef.current.suppressNextClick = false;
                    return;
                  }
                  if (!disabled) {
                    onChangeZoom(preset.value, { commit: true });
                  }
                }}
                style={{
                  transform: `translate(-50%, calc(-50% - ${LABEL_RADIUS}px)) scale(${scale})`,
                  opacity,
                  transition: isDragging
                    ? "none"
                    : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease",
                  pointerEvents: opacity < 0.15 ? "none" : "auto",
                }}
                aria-label={`ズーム ${formatZoomLabel(preset.value)}`}
                aria-pressed={isActive}
                className={`absolute left-0 top-0 px-2 py-1 rounded-full leading-none tracking-tight whitespace-nowrap ${
                  isActive
                    ? "text-[13px] font-extrabold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]"
                    : "text-[11px] font-semibold text-white/80 hover:text-white"
                }`}
              >
                {formatZoomLabel(preset.value)}
              </button>
            </div>
          );
        })}
      </div>

      {/* 中央下部のシャッターボタン領域（ダイヤルより前面に配置） */}
      <div
        data-shutter-zone="true"
        style={{
          left: `${CENTER_X}px`,
          top: `${CENTER_Y}px`,
        }}
        className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
      >
        {children}
      </div>
    </div>
  );
}
