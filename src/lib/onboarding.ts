/** 一度オンボーディング（ロゴアニメーション）を見たかどうかを記録するキー（Cookie / localStorage 共通） */
export const ONBOARDING_SEEN_KEY = "fw_onboarding_seen";

/** 「はじめる前に」の注意事項に同意したかどうかを記録するキー（Cookie / localStorage 共通） */
export const NOTICE_AGREED_KEY = "fw_notice_agreed";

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

/** Supabase の認証 Cookie が存在するか（表示制御用の簡易判定。認可には使わないこと） */
export function hasSupabaseAuthCookie(
  cookieList: { name: string }[],
): boolean {
  return cookieList.some(
    (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token"),
  );
}
