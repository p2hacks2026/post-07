import type {
  PinCommentWithProfile,
  PinLikeRow,
  PinWithProfile,
} from "@/types/database";

function createDemoSvgDataUrl(
  bg1: string,
  bg2: string,
  title: string,
  subtitle: string,
  accent: string
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg1}" />
        <stop offset="100%" stop-color="${bg2}" />
      </linearGradient>
    </defs>
    <rect width="512" height="512" fill="url(#g)" />
    <circle cx="400" cy="110" r="90" fill="${accent}" opacity="0.28" />
    <circle cx="110" cy="390" r="120" fill="#ffffff" opacity="0.14" />
    <rect x="44" y="44" width="424" height="424" rx="28" fill="none" stroke="#ffffff" stroke-width="6" opacity="0.55" />
    <rect x="72" y="290" width="368" height="146" rx="20" fill="#09090b" opacity="0.68" />
    <text x="100" y="352" fill="#ffffff" font-family="sans-serif" font-size="38" font-weight="800">${title}</text>
    <text x="100" y="402" fill="#e4e4e7" font-family="sans-serif" font-size="24" font-weight="600">${subtitle}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function createAvatarSvgDataUrl(bg: string, label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <rect width="256" height="256" rx="128" fill="${bg}" />
    <circle cx="128" cy="96" r="42" fill="#ffffff" opacity="0.92" />
    <path d="M56 220 C56 168 200 168 200 220" fill="#ffffff" opacity="0.92" />
    <circle cx="196" cy="60" r="36" fill="#18181b" />
    <text x="196" y="70" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="28" font-weight="800">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DEMO_PINS: PinWithProfile[] = [
  {
    id: "demo-pin-1",
    user_id: "demo-user-a",
    image_url: createDemoSvgDataUrl("#f97316", "#db2777", "路地裏の仮設ベンチ", "A班・ストリート観察", "#fde047"),
    thumbnail_url: createDemoSvgDataUrl("#f97316", "#db2777", "路地裏の仮設ベンチ", "A班・ストリート観察", "#fde047"),
    latitude: 35.6598,
    longitude: 139.7006,
    caption: "ビールケースと木の板で作られた即席ベンチ。近隣のショップ店員と歩行者が自然に滞留するスポットになっていた。",
    tags: ["A班", "街の小さな工夫", "ストリートファニチャー", "滞留空間"],
    created_at: new Date(Date.now() - 1000 * 60 * 42).toISOString(),
    profiles: {
      id: "demo-user-a",
      name: "Haruka (A班)",
      icon_url: createAvatarSvgDataUrl("#ea580c", "H"),
    },
  },
  {
    id: "demo-pin-2",
    user_id: "demo-user-b",
    image_url: createDemoSvgDataUrl("#0284c7", "#4f46e5", "手書き誘導サイン", "A班・サイン計画調査", "#38bdf8"),
    thumbnail_url: createDemoSvgDataUrl("#0284c7", "#4f46e5", "手書き誘導サイン", "A班・サイン計画調査", "#38bdf8"),
    latitude: 35.65985,
    longitude: 139.70068,
    caption: "工事仮囲いに貼られた手書きの迂回案内。公式サインより視認性が高く、矢印の角度が現地の動線と一致している。",
    tags: ["A班", "サイン計画", "タイポグラフィ"],
    created_at: new Date(Date.now() - 1000 * 60 * 35).toISOString(),
    profiles: {
      id: "demo-user-b",
      name: "Kenji (A班)",
      icon_url: createAvatarSvgDataUrl("#2563eb", "K"),
    },
  },
  {
    id: "demo-pin-3",
    user_id: "demo-user-c",
    image_url: createDemoSvgDataUrl("#059669", "#0d9488", "室外機上のグリーン", "B班・都市の緑化観察", "#a7f3d0"),
    thumbnail_url: createDemoSvgDataUrl("#059669", "#0d9488", "室外機上のグリーン", "B班・都市の緑化観察", "#a7f3d0"),
    latitude: 35.65978,
    longitude: 139.70058,
    caption: "狭い路地の室外機ラック上部を活用した多肉植物の鉢植え群。限られた日照条件に合わせて段差配置されている。",
    tags: ["B班", "都市緑化", "路地観察"],
    created_at: new Date(Date.now() - 1000 * 60 * 27).toISOString(),
    profiles: {
      id: "demo-user-c",
      name: "Mio (B班)",
      icon_url: createAvatarSvgDataUrl("#059669", "M"),
    },
  },
  {
    id: "demo-pin-4",
    user_id: "demo-user-d",
    image_url: createDemoSvgDataUrl("#7c3aed", "#c026d3", "階段下のシェア本棚", "B班・コモンズ調査", "#f5d0fe"),
    thumbnail_url: createDemoSvgDataUrl("#7c3aed", "#c026d3", "階段下のシェア本棚", "B班・コモンズ調査", "#f5d0fe"),
    latitude: 35.65982,
    longitude: 139.70062,
    caption: "雑居ビルの外階段下デッドスペースに設置された小さな無人本棚。「ご自由にどうぞ」の札と感想ノートが置かれている。",
    tags: ["B班", "街の小さな工夫", "マイクロコモンズ", "滞留空間"],
    created_at: new Date(Date.now() - 1000 * 60 * 19).toISOString(),
    profiles: {
      id: "demo-user-d",
      name: "Sota (B班)",
      icon_url: createAvatarSvgDataUrl("#7c3aed", "S"),
    },
  },
  {
    id: "demo-pin-5",
    user_id: "demo-user-a",
    image_url: createDemoSvgDataUrl("#e11d48", "#f59e0b", "ガードレールの反射材", "C班・夜間デザイン", "#fef08a"),
    thumbnail_url: createDemoSvgDataUrl("#e11d48", "#f59e0b", "ガードレールの反射材", "C班・夜間デザイン", "#fef08a"),
    latitude: 35.6612,
    longitude: 139.6989,
    caption: "坂道のカーブに連続配置されたカラー反射ステッカー。歩行者の目線高さと車のヘッドライト高さの2段に分かれている。",
    tags: ["C班", "サイン計画", "安全デザイン"],
    created_at: new Date(Date.now() - 1000 * 60 * 12).toISOString(),
    profiles: {
      id: "demo-user-a",
      name: "Haruka (A班)",
      icon_url: createAvatarSvgDataUrl("#ea580c", "H"),
    },
  },
  {
    id: "demo-pin-6",
    user_id: "demo-user-c",
    image_url: createDemoSvgDataUrl("#0f766e", "#0369a1", "軒先の雨樋プランター", "B班・水循環と植物", "#67e8f9"),
    thumbnail_url: createDemoSvgDataUrl("#0f766e", "#0369a1", "軒先の雨樋プランター", "B班・水循環と植物", "#67e8f9"),
    latitude: 35.6581,
    longitude: 139.7024,
    caption: "古い商店の雨樋から直接プランターへ雨水が誘導される仕組み。水やりの手間を省く生活の知恵。",
    tags: ["B班", "都市緑化", "サステナブル"],
    created_at: new Date(Date.now() - 1000 * 60 * 6).toISOString(),
    profiles: {
      id: "demo-user-c",
      name: "Mio (B班)",
      icon_url: createAvatarSvgDataUrl("#059669", "M"),
    },
  },
];

export const DEMO_PIN_LIKES: PinLikeRow[] = [
  {
    id: "demo-like-1",
    pin_id: "demo-pin-1",
    user_id: "demo-user-b",
    created_at: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
  },
  {
    id: "demo-like-2",
    pin_id: "demo-pin-1",
    user_id: "demo-user-c",
    created_at: new Date(Date.now() - 1000 * 60 * 20).toISOString(),
  },
  {
    id: "demo-like-3",
    pin_id: "demo-pin-2",
    user_id: "demo-user-a",
    created_at: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
  },
];

export const DEMO_PIN_COMMENTS: PinCommentWithProfile[] = [
  {
    id: "demo-comment-1",
    pin_id: "demo-pin-1",
    user_id: "demo-user-b",
    body: "ビールケースの高さがちょうど座りやすそうですね！夕方の人通りも気になります。",
    created_at: new Date(Date.now() - 1000 * 60 * 25).toISOString(),
    profiles: {
      id: "demo-user-b",
      name: "Kenji (A班)",
      icon_url: createAvatarSvgDataUrl("#2563eb", "K"),
    },
  },
  {
    id: "demo-comment-2",
    pin_id: "demo-pin-4",
    user_id: "demo-user-c",
    body: "階段下のデッドスペース活用、同じような仕掛けを他の路地でも探してみたいです。",
    created_at: new Date(Date.now() - 1000 * 60 * 10).toISOString(),
    profiles: {
      id: "demo-user-c",
      name: "Mio (B班)",
      icon_url: createAvatarSvgDataUrl("#059669", "M"),
    },
  },
];
