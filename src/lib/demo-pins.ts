import type {
  GroupInviteRow,
  GroupWithRole,
  PinWithProfile,
} from "@/types/database";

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

const DEMO_AVATARS = {
  a: createAvatarSvgDataUrl("#ea580c", "H"),
  b: createAvatarSvgDataUrl("#2563eb", "K"),
  c: createAvatarSvgDataUrl("#059669", "M"),
  d: createAvatarSvgDataUrl("#7c3aed", "S"),
};

export const DEMO_GROUPS: GroupWithRole[] = [
  {
    id: "demo-group-a",
    name: "A班 フィールドワーク",
    created_by: "demo-user-a",
    created_at: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
    role: "owner",
  },
  {
    id: "demo-group-b",
    name: "B班 都市観察",
    created_by: "demo-user-c",
    created_at: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
    role: "member",
  },
];

export const DEMO_GROUP_INVITES: GroupInviteRow[] = [
  {
    id: "demo-invite-a",
    group_id: "demo-group-a",
    token: "demoInviteTokenGroupA_0123456789ab",
    created_by: "demo-user-a",
    expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString(),
    max_uses: 30,
    use_count: 1,
    revoked_at: null,
    created_at: new Date(Date.now() - 1000 * 60 * 180).toISOString(),
  },
  {
    id: "demo-invite-b",
    group_id: "demo-group-b",
    token: "demoInviteTokenGroupB_0123456789ab",
    created_by: "demo-user-c",
    expires_at: new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString(),
    max_uses: 30,
    use_count: 2,
    revoked_at: null,
    created_at: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
  },
];

export const DEMO_PINS: PinWithProfile[] = [
  {
    id: "demo-pin-1",
    user_id: "demo-user-a",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-a"],
    image_url: "/dummy-pins/pin-01.jpg",
    thumbnail_url: "/dummy-pins/pin-01.jpg",
    // 公立はこだて未来大学・亀田中野エリア
    latitude: 41.8414,
    longitude: 140.7666,
    caption:
      "野菜と青ネギがたっぷり乗ったコク深い一杯。寒い函館の風で冷えた体に染みわたる。",
    tags: ["函館グルメ", "ラーメン", "こってり"],
    created_at: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
    profiles: {
      id: "demo-user-a",
      name: "Haruka (A班)",
      icon_url: DEMO_AVATARS.a,
    },
  },
  {
    id: "demo-pin-2",
    user_id: "demo-user-b",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-a"],
    image_url: "/dummy-pins/pin-02.jpg",
    thumbnail_url: "/dummy-pins/pin-02.jpg",
    // 美原エリア
    latitude: 41.8152,
    longitude: 140.7535,
    caption:
      "海苔3枚とほうれん草、大判チャーシューが嬉しい濃厚豚骨醤油。太麺にスープがよく絡む。",
    tags: ["函館グルメ", "ラーメン", "豚骨醤油"],
    created_at: new Date(Date.now() - 1000 * 60 * 84).toISOString(),
    profiles: {
      id: "demo-user-b",
      name: "Kenji (A班)",
      icon_url: DEMO_AVATARS.b,
    },
  },
  {
    id: "demo-pin-3",
    user_id: "demo-user-c",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-b"],
    image_url: "/dummy-pins/pin-03.jpg",
    thumbnail_url: "/dummy-pins/pin-03.jpg",
    // 十字街・元町ベイエリア
    latitude: 41.7648,
    longitude: 140.7186,
    caption:
      "香り高い温かいお蕎麦とサクサクの海老・かぼちゃ天丼セット。坂道散策のランチにぴったり。",
    tags: ["函館グルメ", "そば", "天丼"],
    created_at: new Date(Date.now() - 1000 * 60 * 73).toISOString(),
    profiles: {
      id: "demo-user-c",
      name: "Mio (B班)",
      icon_url: DEMO_AVATARS.c,
    },
  },
  {
    id: "demo-pin-4",
    user_id: "demo-user-d",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-b"],
    image_url: "/dummy-pins/pin-04.jpg",
    thumbnail_url: "/dummy-pins/pin-04.jpg",
    // 五稜郭公園前・本町エリア
    latitude: 41.7908,
    longitude: 140.7522,
    caption:
      "味噌ラーメンに半チャーハンと焼き餃子まで揃った大満足セット。香ばしい餃子が絶品。",
    tags: ["函館グルメ", "ラーメン", "餃子", "チャーハン"],
    created_at: new Date(Date.now() - 1000 * 60 * 62).toISOString(),
    profiles: {
      id: "demo-user-d",
      name: "Sota (B班)",
      icon_url: DEMO_AVATARS.d,
    },
  },
  {
    id: "demo-pin-5",
    user_id: "demo-user-a",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-a"],
    image_url: "/dummy-pins/pin-05.jpg",
    thumbnail_url: "/dummy-pins/pin-05.jpg",
    // 湯の川温泉エリア
    latitude: 41.7815,
    longitude: 140.7892,
    caption:
      "ピリ辛で旨味たっぷりの濃厚スープに厚切りチャーシューが主役。湯の川散策のあとに最高。",
    tags: ["函館グルメ", "ラーメン", "辛味噌"],
    created_at: new Date(Date.now() - 1000 * 60 * 51).toISOString(),
    profiles: {
      id: "demo-user-a",
      name: "Haruka (A班)",
      icon_url: DEMO_AVATARS.a,
    },
  },
  {
    id: "demo-pin-6",
    user_id: "demo-user-b",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-a"],
    image_url: "/dummy-pins/pin-06.jpg",
    thumbnail_url: "/dummy-pins/pin-06.jpg",
    // 石川町エリア（蔦屋書店周辺）
    latitude: 41.8296,
    longitude: 140.7503,
    caption:
      "香ばしい焦がしネギと背脂の甘みが広がる一杯。丼いっぱいの大きなチャーシューも食べ応え抜群。",
    tags: ["函館グルメ", "ラーメン", "焦がしネギ"],
    created_at: new Date(Date.now() - 1000 * 60 * 41).toISOString(),
    profiles: {
      id: "demo-user-b",
      name: "Kenji (A班)",
      icon_url: DEMO_AVATARS.b,
    },
  },
  {
    id: "demo-pin-7",
    user_id: "demo-user-c",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-b"],
    image_url: "/dummy-pins/pin-07.jpg",
    thumbnail_url: "/dummy-pins/pin-07.jpg",
    // 柏木町・深堀町エリア
    latitude: 41.7872,
    longitude: 140.7698,
    caption:
      "まろやかでクリーミーな白濁スープに、なるととキクラゲの食感がアクセント。",
    tags: ["函館グルメ", "ラーメン", "まろやか"],
    created_at: new Date(Date.now() - 1000 * 60 * 32).toISOString(),
    profiles: {
      id: "demo-user-c",
      name: "Mio (B班)",
      icon_url: DEMO_AVATARS.c,
    },
  },
  {
    id: "demo-pin-8",
    user_id: "demo-user-d",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-b"],
    image_url: "/dummy-pins/pin-08.jpg",
    thumbnail_url: "/dummy-pins/pin-08.jpg",
    // 函館駅前・大門エリア
    latitude: 41.7726,
    longitude: 140.7288,
    caption:
      "透き通る黄金スープが美しい王道の函館塩ラーメン。スープを吸ったお麩と細麺の相性が抜群。",
    tags: ["函館グルメ", "ラーメン", "塩ラーメン"],
    created_at: new Date(Date.now() - 1000 * 60 * 24).toISOString(),
    profiles: {
      id: "demo-user-d",
      name: "Sota (B班)",
      icon_url: DEMO_AVATARS.d,
    },
  },
  {
    id: "demo-pin-9",
    user_id: "demo-user-a",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-a"],
    image_url: "/dummy-pins/pin-09.jpg",
    thumbnail_url: "/dummy-pins/pin-09.jpg",
    // 昭和エリア
    latitude: 41.8185,
    longitude: 140.7358,
    caption:
      "シャキシャキの白髪ネギと大きな海苔が映える濃厚スープ。友達と別々の味を食べ比べ。",
    tags: ["函館グルメ", "ラーメン", "食べ比べ"],
    created_at: new Date(Date.now() - 1000 * 60 * 15).toISOString(),
    profiles: {
      id: "demo-user-a",
      name: "Haruka (A班)",
      icon_url: DEMO_AVATARS.a,
    },
  },
  {
    id: "demo-pin-10",
    user_id: "demo-user-c",
    group_id: null,
    is_public: true,
    group_ids: ["demo-group-b"],
    image_url: "/dummy-pins/pin-10.jpg",
    thumbnail_url: "/dummy-pins/pin-10.jpg",
    // 鍛治・神山エリア
    latitude: 41.8118,
    longitude: 140.7745,
    caption:
      "豚しゃぶ・わかめ・ねぎ・なすを贅沢に盛り付けたぶっかけうどん。さっぱりしつつボリューム満点。",
    tags: ["函館グルメ", "うどん", "ランチ"],
    created_at: new Date(Date.now() - 1000 * 60 * 6).toISOString(),
    profiles: {
      id: "demo-user-c",
      name: "Mio (B班)",
      icon_url: DEMO_AVATARS.c,
    },
  },
];
