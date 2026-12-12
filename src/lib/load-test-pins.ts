import type { PinWithProfile } from "@/types/database";

const PALETTES: Array<[string, string, string]> = [
  ["#f97316", "#db2777", "#fde047"],
  ["#0284c7", "#4f46e5", "#38bdf8"],
  ["#059669", "#0d9488", "#a7f3d0"],
  ["#7c3aed", "#c026d3", "#f0abfc"],
  ["#e11d48", "#f59e0b", "#fef08a"],
  ["#2563eb", "#06b6d4", "#bae6fd"],
];

const TAG_POOL = [
  "負荷テスト",
  "A班",
  "B班",
  "サイン計画",
  "滞留空間",
  "街並み観察",
];

function createLoadTestSvgDataUrl(
  index: number,
  palette: [string, string, string],
  uniqueTexture: boolean
): string {
  const [bg1, bg2, accent] = palette;
  const label = uniqueTexture ? `LOAD TEST #${index + 1}` : `LOAD TEST`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg1}" />
        <stop offset="100%" stop-color="${bg2}" />
      </linearGradient>
    </defs>
    <rect width="256" height="256" fill="url(#g)" />
    <circle cx="200" cy="56" r="46" fill="${accent}" opacity="0.28" />
    <rect x="20" y="20" width="216" height="216" rx="16" fill="none" stroke="#ffffff" stroke-width="4" opacity="0.55" />
    <rect x="28" y="148" width="200" height="72" rx="12" fill="#09090b" opacity="0.68" />
    <text x="42" y="182" fill="#ffffff" font-family="sans-serif" font-size="20" font-weight="800">${label}</text>
    <text x="42" y="206" fill="#e4e4e7" font-family="sans-serif" font-size="13" font-weight="600">Local Stress Grid</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function createLoadTestAvatarDataUrl(bg: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
    <rect width="128" height="128" fill="${bg}" />
    <text x="64" y="76" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="44" font-weight="800">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export interface LoadTestPinOptions {
  count?: number;
  spacingMeters?: number;
  uniqueTextures?: boolean;
}

/**
 * 中心座標の周囲に一定間隔の格子状（グリッド）で負荷テスト用ピンを生成する
 */
export function generateLoadTestGridPins(
  center: { lat: number; lng: number },
  options: LoadTestPinOptions = {}
): PinWithProfile[] {
  const count = Math.max(1, Math.floor(options.count ?? 200));
  const spacingMeters = Math.max(1, options.spacingMeters ?? 35);
  const uniqueTextures = options.uniqueTextures ?? true;

  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);

  const metersPerLatDeg = 111320;
  const metersPerLngDeg =
    111320 * Math.max(0.1, Math.cos((center.lat * Math.PI) / 180));

  const now = Date.now();
  const sharedTextures = uniqueTextures
    ? null
    : PALETTES.map((p, idx) => createLoadTestSvgDataUrl(idx, p, false));
  const sharedAvatars = PALETTES.map((p, idx) =>
    createLoadTestAvatarDataUrl(p[0], String.fromCharCode(65 + idx))
  );

  const pins: PinWithProfile[] = [];

  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const dyMeters = (row - (rows - 1) / 2) * spacingMeters;
    const dxMeters = (col - (cols - 1) / 2) * spacingMeters;

    const latitude = center.lat + dyMeters / metersPerLatDeg;
    const longitude = center.lng + dxMeters / metersPerLngDeg;

    const paletteIdx = i % PALETTES.length;
    const imageUrl = uniqueTextures
      ? createLoadTestSvgDataUrl(i, PALETTES[paletteIdx], true)
      : sharedTextures![paletteIdx];

    const tag1 = TAG_POOL[0];
    const tag2 = TAG_POOL[1 + (i % (TAG_POOL.length - 1))];

    pins.push({
      id: `loadtest-pin-${i + 1}`,
      user_id: `loadtest-user-${paletteIdx + 1}`,
      group_id: null,
      is_public: true,
      group_ids: [],
      image_url: imageUrl,
      thumbnail_url: imageUrl,
      latitude,
      longitude,
      caption: `ローカル負荷テスト用ピン #${i + 1}（間隔 ${spacingMeters}m / ${rows}x${cols} グリッド）`,
      topic: null,
      tags: [tag1, tag2],
      created_at: new Date(now - i * 1000).toISOString(),
      profiles: {
        id: `loadtest-user-${paletteIdx + 1}`,
        name: `TestUser ${String.fromCharCode(65 + paletteIdx)}`,
        icon_url: sharedAvatars[paletteIdx],
      },
    });
  }

  return pins;
}
