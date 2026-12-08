export interface DailyTheme {
  id: string;
  dayNumber: number;
  dayLabel: string;
  title: string;
  prompt: string;
  tag: string;
  accentColor: string;
}

export const WEEKLY_THEMES: DailyTheme[] = [
  {
    id: "theme-day-1",
    dayNumber: 1,
    dayLabel: "Day 1（今日）",
    title: "街の小さな工夫",
    prompt: "誰かの知恵やDIYで、空間が面白くなっている瞬間を見つけよう",
    tag: "街の小さな工夫",
    accentColor: "bg-orange-500",
  },
  {
    id: "theme-day-2",
    dayNumber: 2,
    dayLabel: "Day 2",
    title: "人をつなぐ案内・サイン",
    prompt: "思わず目を引く手書き看板や、道に迷わない工夫を撮ろう",
    tag: "サイン計画",
    accentColor: "bg-sky-600",
  },
  {
    id: "theme-day-3",
    dayNumber: 3,
    dayLabel: "Day 3",
    title: "すきまの自然・都市緑化",
    prompt: "建物のすきまや暮らしに溶け込む植物の風景を探そう",
    tag: "都市緑化",
    accentColor: "bg-emerald-600",
  },
  {
    id: "theme-day-4",
    dayNumber: 4,
    dayLabel: "Day 4",
    title: "みんなの滞留空間",
    prompt: "思わず立ち止まったり座りたくなる心地よい場所を見つけよう",
    tag: "滞留空間",
    accentColor: "bg-violet-600",
  },
  {
    id: "theme-day-5",
    dayNumber: 5,
    dayLabel: "Day 5",
    title: "光と安全のデザイン",
    prompt: "明かり・反射材・目印など、安心感をつくる仕組みを観察しよう",
    tag: "安全デザイン",
    accentColor: "bg-amber-600",
  },
  {
    id: "theme-day-6",
    dayNumber: 6,
    dayLabel: "Day 6",
    title: "路地のマイクロコモンズ",
    prompt: "シェアや貸し借りなど、小さな共有が生まれている場を見つけよう",
    tag: "マイクロコモンズ",
    accentColor: "bg-fuchsia-600",
  },
  {
    id: "theme-day-7",
    dayNumber: 7,
    dayLabel: "Day 7",
    title: "サステナブルな知恵",
    prompt: "雨水利用やリユースなど、街の中の循環のアイデアを切り取ろう",
    tag: "サステナブル",
    accentColor: "bg-teal-600",
  },
];
