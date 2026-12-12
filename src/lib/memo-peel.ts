export interface PeelGeometry {
  foldRatio: number;
  frontClipPath: string;
  backClipPath: string;
  backTransform: string;
  backBackground: string;
  backOpacity: number;
}

export function formatPinDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

export function isRemotePinId(
  pinId: string,
  isSupabaseReady: boolean,
): boolean {
  return (
    isSupabaseReady &&
    !pinId.startsWith("demo-") &&
    !pinId.startsWith("local-") &&
    !pinId.startsWith("loadtest-")
  );
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest("button, a, input, textarea, [role='button']"))
  );
}

export function findScrollableContainer(
  target: EventTarget | null,
  boundary: HTMLElement,
): HTMLElement | null {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== boundary) {
    const overflowY = window.getComputedStyle(el).overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      el.scrollHeight > el.clientHeight + 2
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

function clipRectByHalfPlane(
  width: number,
  height: number,
  ux: number,
  uy: number,
  threshold: number,
  keepGreater: boolean,
): Array<[number, number]> {
  const rect: Array<[number, number]> = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const signedVal = (x: number, y: number) =>
    x * ux + (y - height) * uy - threshold;
  const isInside = (val: number) =>
    keepGreater ? val >= -1e-6 : val <= 1e-6;

  const output: Array<[number, number]> = [];
  for (let i = 0; i < rect.length; i += 1) {
    const cur = rect[i];
    const prev = rect[(i + rect.length - 1) % rect.length];
    const curVal = signedVal(cur[0], cur[1]);
    const prevVal = signedVal(prev[0], prev[1]);
    const curIn = isInside(curVal);
    const prevIn = isInside(prevVal);

    if (curIn !== prevIn) {
      const denom = prevVal - curVal;
      const t = Math.abs(denom) > 1e-9 ? prevVal / denom : 0;
      output.push([
        prev[0] + t * (cur[0] - prev[0]),
        prev[1] + t * (cur[1] - prev[1]),
      ]);
    }
    if (curIn) {
      output.push(cur);
    }
  }

  const deduped: Array<[number, number]> = [];
  for (const pt of output) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= 0.01) {
      deduped.push(pt);
    }
  }
  if (
    deduped.length > 1 &&
    Math.hypot(
      deduped[0][0] - deduped[deduped.length - 1][0],
      deduped[0][1] - deduped[deduped.length - 1][1],
    ) < 0.01
  ) {
    deduped.pop();
  }
  return deduped;
}

function toClipPolygon(points: Array<[number, number]>): string {
  return `polygon(${points.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(", ")})`;
}

export function computePeelGeometry(
  width: number,
  height: number,
  peelRatio: number,
): PeelGeometry | null {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const foldRatio = Math.min(2, Math.max(0, peelRatio));
  if (foldRatio <= 0.002) return null;

  const diag = Math.hypot(safeW, safeH);
  const ux = safeW / diag;
  const uy = -safeH / diag;
  const crease = (foldRatio * diag) / 2;

  const frontPoints = clipRectByHalfPlane(safeW, safeH, ux, uy, crease, true);
  const backPoints = clipRectByHalfPlane(safeW, safeH, ux, uy, crease, false);

  const a = 1 - 2 * ux * ux;
  const b = -2 * ux * uy;
  const c = b;
  const d = 1 - 2 * uy * uy;
  const k = 2 * (crease + safeH * uy);
  const e = ux * k;
  const f = uy * k;

  const angleDeg = Math.atan2(ux, -uy) * (180 / Math.PI);
  const creasePct = Math.min(100, foldRatio * 50);
  const stop0 = Math.max(0, Math.min(100, creasePct - 14));
  const stop1 = Math.max(0, Math.min(100, creasePct - 3));
  const backOpacity =
    foldRatio <= 1.45 ? 1 : Math.max(0, 1 - (foldRatio - 1.45) / 0.55);

  return {
    foldRatio,
    frontClipPath:
      frontPoints.length >= 3
        ? toClipPolygon(frontPoints)
        : "polygon(0 0, 0 0, 0 0)",
    backClipPath:
      backPoints.length >= 3
        ? toClipPolygon(backPoints)
        : "polygon(0 0, 0 0, 0 0)",
    backTransform: `matrix(${a.toFixed(6)}, ${b.toFixed(6)}, ${c.toFixed(6)}, ${d.toFixed(6)}, ${e.toFixed(2)}, ${f.toFixed(2)})`,
    backBackground: `linear-gradient(${angleDeg.toFixed(1)}deg, #fffaf5 0%, #ffffff ${stop0.toFixed(1)}%, #ffedd5 ${stop1.toFixed(1)}%, #fed7aa ${creasePct.toFixed(1)}%)`,
    backOpacity,
  };
}
