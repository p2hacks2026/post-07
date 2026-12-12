/**
 * 今日のお題リストと日替わり・期間限定選出ロジック。
 *
 * 【期間限定（発表日など）のお題を設定・変更したい場合】
 * 下の `SPECIAL_TOPIC_SCHEDULES` 配列の `topic` / `startAt` / `endAt` を編集してください。
 *
 * 【通常の日替わりお題を追加・削除・差し替えしたい場合】
 * 下の `DAILY_TOPICS` 配列を編集してください。
 * 配列の長さを変えても、自動的に全お題を1サイクル1回ずつランダムな順番でローテーションします。
 */

export interface SpecialTopicSchedule {
  id: string;
  /** 提示する限定お題テキスト */
  topic: string;
  /** バッジ・投稿画面の見出しラベル（省略時は "今日のお題"） */
  label?: string;
  /** 開始日時（ISO 8601・タイムゾーン付き、包含） */
  startAt: string;
  /** 終了日時（ISO 8601・タイムゾーン付き、排他） */
  endAt: string;
}

export interface ActiveTopicState {
  topic: string;
  label: string;
  specialSchedule: SpecialTopicSchedule | null;
}

export const DEFAULT_TOPIC_LABEL = "今日のお題";

/**
 * ============================================================================
 * 期間限定お題スケジュール（発表日など特定期間の特別お題）
 * ----------------------------------------------------------------------------
 * お題の文言や対象期間を変更する場合は、ここを編集してください。
 * ============================================================================
 */
export const SPECIAL_TOPIC_SCHEDULES: readonly SpecialTopicSchedule[] = [
  {
    id: "presentation-2026-12-12",
    // TODO: 発表日限定のお題が決まったら下の文字列を差し替えてください
    topic: "【本日限定!】講堂でいつも見てなかった場所",
    label: "発表日限定のお題",
    startAt: "2026-12-12T00:00:00+09:00",
    endAt: "2026-12-14T00:00:00+09:00",
  },
];

export const DAILY_TOPICS: readonly string[] = [
"手書きの看板・張り紙",
"ちょっと気になる標識",
"惹かれるドアや窓",
"味のある階段・手すり",
"街のあかり・街灯",
"街角の自販機・ポスト",
"街で見つけた「赤」",
"丸い形を探してみよう",
"隙間の向こう側",
"ぽつんと佇むもの",
"足もとの小さな発見",
"見上げると気づく景色",
"振り返って見えた景色",
"ガラスに映り込んだ世界",
"今日いちばんの配色",
"風に揺れるもの",
"季節のサイン",
"なんでここにあるの？",
"映画のワンシーン",
"タイトルをつけたい光景",
"ひと休みできそうな場所",
"時代が止まった場所",
"別の何かに見えたもの",
"自分しか撮らないもの",
"今日初めて気づいたもの",
"自分の目印",
"思わず二度見したもの",
"なんだか強そうなもの",
"名前をつけたくなるもの",
"いま撮らないと消えそうなもの",
"左右対称（シンメトリー）",
"ぴったり収まっているもの",
"斜めのラインがきれいな場所",
"ちょうどいい距離感",
"真上から撮ってみる",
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
 * 指定日時が特別お題スケジュールの有効期間内（startAt <= date < endAt）かどうかを判定する。
 */
export function isDateWithinSchedule(
  date: Date,
  schedule: SpecialTopicSchedule,
): boolean {
  const time = date.getTime();
  const start = Date.parse(schedule.startAt);
  const end = Date.parse(schedule.endAt);
  if (Number.isNaN(time) || Number.isNaN(start) || Number.isNaN(end)) {
    return false;
  }
  return start <= time && time < end;
}

/**
 * 指定された日時（デフォルトは現在時刻）に有効な期間限定お題スケジュールを返す。
 */
export function getActiveSpecialTopic(
  date: Date = new Date(),
  schedules: readonly SpecialTopicSchedule[] = SPECIAL_TOPIC_SCHEDULES,
): SpecialTopicSchedule | null {
  for (const schedule of schedules) {
    if (isDateWithinSchedule(date, schedule)) {
      return schedule;
    }
  }
  return null;
}

/**
 * ピンに紐づくお題を返す。topic 列が未設定の場合は投稿日時から算出する。
 */
export function getResolvedPinTopic(pin: {
  topic?: string | null;
  created_at: string;
}): string {
  const storedTopic = pin.topic?.trim();
  if (storedTopic) {
    return storedTopic;
  }
  const date = new Date(pin.created_at);
  if (Number.isNaN(date.getTime())) {
    return getDailyTopic();
  }
  return getDailyTopic(date);
}

/**
 * ピンのお題が指定されたお題テキストと一致するかを判定する。
 */
export function doesPinMatchTopic(
  pin: { topic?: string | null; created_at: string },
  targetTopic: string,
): boolean {
  return getResolvedPinTopic(pin) === targetTopic.trim();
}

/**
 * 指定された日時（デフォルトは現在時刻）におけるJST基準の「今日のお題」を返す。
 * 有効な期間限定お題がある場合はそれを優先して返す。
 * 同じJST日付では全ユーザー・SSR/CSRで同一のお題となり、
 * 1サイクルで全お題が重複なく1回ずつ登場し、サイクル境界でも2日連続重複しない。
 */
export function getDailyTopic(
  date: Date = new Date(),
  topics: readonly string[] = DAILY_TOPICS,
  schedules: readonly SpecialTopicSchedule[] = SPECIAL_TOPIC_SCHEDULES,
): string {
  const special = getActiveSpecialTopic(date, schedules);
  if (special) {
    return special.topic;
  }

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

/**
 * 指定された日時（デフォルトは現在時刻）におけるお題テキスト・見出しラベル・特別スケジュール状態をまとめて返す。
 */
export function getCurrentTopicState(
  date: Date = new Date(),
  topics: readonly string[] = DAILY_TOPICS,
  schedules: readonly SpecialTopicSchedule[] = SPECIAL_TOPIC_SCHEDULES,
): ActiveTopicState {
  const special = getActiveSpecialTopic(date, schedules);
  if (special) {
    return {
      topic: special.topic,
      label: special.label ?? DEFAULT_TOPIC_LABEL,
      specialSchedule: special,
    };
  }
  return {
    topic: getDailyTopic(date, topics, schedules),
    label: DEFAULT_TOPIC_LABEL,
    specialSchedule: null,
  };
}
