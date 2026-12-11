"use client";

import { useState, useSyncExternalStore } from "react";
import { Loader2, LogIn } from "lucide-react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import {
  NOTICE_AGREED_KEY,
  hasFlagInLocalStorage,
  setFlagCookie,
  setFlagLocalStorage,
} from "@/lib/onboarding";

const NOTICE_ITEMS = [
  "これは学内ハッカソンのデモアプリです。投稿されたデータは12月20日にすべて削除されます。",
  "全体公開の投稿と位置情報は、ゲストを含む誰でも地図上で閲覧できます。",
  "人の顔、ナンバープレート、自宅周辺など個人や場所が特定されるものは投稿しないでください。",
  "取得した位置情報は、アプリ内の地図表示のみに使用します。",
];

function markNoticeAgreed() {
  setFlagCookie(NOTICE_AGREED_KEY);
  setFlagLocalStorage(NOTICE_AGREED_KEY);
}

const hasAgreedInLocalStorage = () => hasFlagInLocalStorage(NOTICE_AGREED_KEY);
const noopSubscribe = () => () => {};

interface BeforeStartModalProps {
  /** サーバー側で「未同意かつ未ログイン」と判定された場合のみ true */
  initialVisible: boolean;
}

export function BeforeStartModal({ initialVisible }: BeforeStartModalProps) {
  const [checked, setChecked] = useState(false);
  const [closed, setClosed] = useState(false);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Cookie が消えていても localStorage に同意記録があれば表示しない
  const agreedInLocalStorage = useSyncExternalStore(
    noopSubscribe,
    hasAgreedInLocalStorage,
    () => false,
  );

  if (!initialVisible || closed || (agreedInLocalStorage && !isRedirecting)) {
    return null;
  }

  const handleGoogleLogin = async () => {
    if (!checked || isRedirecting) return;
    setErrorMsg(null);
    if (!isSupabaseConfigured()) {
      setErrorMsg(
        "ログイン機能が設定されていません（Supabase 未接続）。「ログインせずに見る」をご利用ください。",
      );
      return;
    }
    setIsRedirecting(true);
    markNoticeAgreed();

    const next = `${window.location.pathname}${window.location.search}`;
    const callbackUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`;
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl },
    });
    if (error) {
      setErrorMsg(error.message);
      setIsRedirecting(false);
    }
  };

  const handleGuest = () => {
    if (!checked || isRedirecting) return;
    markNoticeAgreed();
    setClosed(true);
  };

  return (
    <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="before-start-title"
        className="max-h-full w-full max-w-md overflow-y-auto rounded-3xl bg-white text-zinc-900 shadow-2xl"
      >
        <div className="border-b border-zinc-100 px-5 py-4">
          <h2 id="before-start-title" className="text-base font-bold">
            始める前に
          </h2>
        </div>

        <div className="space-y-5 p-5">
          <ul className="space-y-3">
            {NOTICE_ITEMS.map((item) => (
              <li
                key={item}
                className="flex gap-2.5 text-sm leading-relaxed text-zinc-700"
              >
                <span
                  aria-hidden="true"
                  className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-[#FF8500]"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 select-none">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-[#FF8500]"
            />
            <span className="text-sm font-semibold">上記の内容を確認しました</span>
          </label>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={!checked || isRedirecting}
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-zinc-900 px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:bg-zinc-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
            >
              {isRedirecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogIn className="h-4 w-4" />
              )}
              <span>Googleでログイン</span>
            </button>

            <button
              type="button"
              onClick={handleGuest}
              disabled={!checked || isRedirecting}
              className="w-full rounded-2xl border border-zinc-300 bg-white px-4 py-3 text-sm font-semibold text-zinc-800 transition hover:bg-zinc-50 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
            >
              ログインせずに見る
            </button>

            <p className="pt-1 text-center text-xs text-zinc-500">
              ゲストは全世界公開の「！」を閲覧のみできます
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
