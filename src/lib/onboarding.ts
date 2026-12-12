/** 一度オンボーディング（ロゴアニメーション）を見たかどうかを記録するキー（Cookie / localStorage 共通） */
export const ONBOARDING_SEEN_KEY = "fw_onboarding_seen";

/** 「はじめる前に」の注意事項に同意したかどうかを記録するキー（Cookie / localStorage 共通） */
export const NOTICE_AGREED_KEY = "fw_notice_agreed";

/** 初回投稿メモ画面のダブルタップ展開ガイド完了フラグのキー接頭辞 */
export const MEMO_DOUBLE_TAP_HINT_KEY_PREFIX = "fw_hint_memo_double_tap";

/** 初回他人の投稿詳細画面のダブルタップ展開ガイド完了フラグのキー接頭辞 */
export const DETAIL_OTHER_DOUBLE_TAP_HINT_KEY_PREFIX =
  "fw_hint_detail_other_double_tap";

/** 複数メモ初回表示時のめくりガイド完了フラグのキー接頭辞 */
export const MEMO_PEEL_HINT_KEY_PREFIX = "fw_hint_memo_peel";

/** Cookie の有効期限（1年） */
const FLAG_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** ブラウザ側で Cookie にフラグを保存する */
export function setFlagCookie(key: string) {
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${key}=1; Path=/; Max-Age=${FLAG_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Cookie が使えない環境では無視
  }
}

/** ブラウザ側で localStorage にフラグを保存する */
export function setFlagLocalStorage(key: string) {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // プライベートモード等で localStorage が使えない場合は無視
  }
}

/** ブラウザ側で localStorage のフラグを読む */
export function hasFlagInLocalStorage(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/** ユーザーID別（未ログイン時は guest）の操作ガイド用キーを返す */
export function getDoubleTapHintStorageKey(
  prefix: string,
  userId: string | null,
): string {
  const scope = userId && userId.trim().length > 0 ? userId.trim() : "guest";
  return `${prefix}:${scope}`;
}

/** 指定の操作ガイドを完了済みか判定する */
export function hasCompletedDoubleTapHint(
  prefix: string,
  userId: string | null,
): boolean {
  return hasFlagInLocalStorage(getDoubleTapHintStorageKey(prefix, userId));
}

/** 指定の操作ガイドを完了済みとして記録する */
export function markDoubleTapHintCompleted(
  prefix: string,
  userId: string | null,
): void {
  setFlagLocalStorage(getDoubleTapHintStorageKey(prefix, userId));
}

/** 複数メモめくりガイドを完了済みか判定する */
export function hasCompletedMemoPeelHint(userId: string | null): boolean {
  return hasCompletedDoubleTapHint(MEMO_PEEL_HINT_KEY_PREFIX, userId);
}

/** 複数メモめくりガイドを完了済みとして記録する */
export function markMemoPeelHintCompleted(userId: string | null): void {
  markDoubleTapHintCompleted(MEMO_PEEL_HINT_KEY_PREFIX, userId);
}

/** Supabase の認証 Cookie が存在するか（表示制御用の簡易判定。認可には使わないこと） */
export function hasSupabaseAuthCookie(
  cookieList: { name: string }[],
): boolean {
  return cookieList.some(
    (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"),
  );
}
