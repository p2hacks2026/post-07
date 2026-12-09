/**
 * 今日のお題リストと日替わり選出ロジック。
 *
 * お題の追加・削除・差し替えを行いたい場合は、下の `DAILY_TOPICS` 配列を編集してください。
 * 配列の長さを変えても、自動的に全お題を1サイクル1回ずつランダムな順番でローテーションします。
 */
export const DAILY_TOPICS: readonly string[] = [
  "街で見つけた「赤」",
  "手書きの看板・貼り紙",
  "思わず座りたくなる場所",
  "路地裏のグリーン",
  "影がつくる面白い模様",
  "ちょっと気になる標識",
  "年季の入ったいい素材",
  "人の気配が残る場所",
  "街角のタイポグラフィ",
  "絶妙なすき間の活用",
  "水辺・雨の痕跡",
  "見上げると気づく景色",
  "足もとの小さな発見",
  "丸い形を探してみよう",
  "街で見つけた「黄色」",
  "誰かのやさしい工夫",
  "境界線・仕切りのデザイン",
  "光がきれいに差し込む場所",
  "思わずクスッとする風景",
  "古いものと新しいものの境目",
  "通り抜けてみたくなる道",
  "並ぶ・重なるリズム",
  "街のちょっとした違和感",
  "音や匂いがしそうな場所",
  "仮設・即席のアイデア",
  "動物や生き物のモチーフ",
  "街で見つけた「青」",
  "隠れた特等席",
  "風に揺れるもの",
  "誰かに教えたくなる一角",
];

const FALLBACK_TOPIC = "街のちょっとした発見";
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * サイクル番号に基づく決定論的PRNG（Mulberry32）。
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 指定サイクルに対する [0..n-1] のFisher-Yatesシャッフル順列を生成する。
 */
function buildRawPermutation(n: number, cycle: number): number[] {
  const perm = Array.from({ length: n }, (_, i) => i);
  const seed = Math.imul(cycle ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  const rand = createSeededRng(seed);

  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  return perm;
}

/**
 * 指定された日時（デフォルトは現在時刻）におけるJST基準の「今日のお題」を返す。
 * 同じJST日付では全ユーザー・SSR/CSRで同一のお題となり、
 * 1サイクルで全お題が重複なく1回ずつ登場し、サイクル境界でも2日連続重複しない。
 */
export function getDailyTopic(
  date: Date = new Date(),
  topics: readonly string[] = DAILY_TOPICS,
): string {
  const n = topics.length;
  if (n === 0) return FALLBACK_TOPIC;
  if (n === 1) return topics[0];

  const dayIndex = Math.floor((date.getTime() + JST_OFFSET_MS) / MS_PER_DAY);

  if (n === 2) {
    return topics[((dayIndex % 2) + 2) % 2];
  }

  const cycle = Math.floor(dayIndex / n);
  const offset = ((dayIndex % n) + n) % n;

  const perm = buildRawPermutation(n, cycle);
  const prevPerm = buildRawPermutation(n, cycle - 1);

  // n >= 3 のため perm[0] と perm[1] を入れ替えても末尾 perm[n - 1] は不変
  if (perm[0] === prevPerm[n - 1]) {
    [perm[0], perm[1]] = [perm[1], perm[0]];
  }

  return topics[perm[offset]];
}
