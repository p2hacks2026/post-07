"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Loader2, LogIn } from "lucide-react";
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
] as const;

const ACTION_BUTTON_BASE_CLASS =
  "flex w-44 items-center justify-center rounded-2xl text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100";

function markNoticeAgreed() {
  setFlagCookie(NOTICE_AGREED_KEY);
  setFlagLocalStorage(NOTICE_AGREED_KEY);
}

const hasAgreedInLocalStorage = () => hasFlagInLocalStorage(NOTICE_AGREED_KEY);
const noopSubscribe = () => () => {};

interface BeforeStartModalProps {
  /** サーバー側で「未同意かつ未ログイン」と判定された場合のみ true */
  initialVisible: boolean;
  /** 同意完了（または既同意スキップ）時に呼ばれるコールバック */
  onComplete?: () => void;
}

export function BeforeStartModal({
  initialVisible,
  onComplete,
}: BeforeStartModalProps) {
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

  // localStorage にだけ同意記録が残っている場合は Cookie を復元する
  useEffect(() => {
    if (initialVisible && agreedInLocalStorage && !isRedirecting) {
      setFlagCookie(NOTICE_AGREED_KEY);
      onComplete?.();
    }
  }, [initialVisible, agreedInLocalStorage, isRedirecting, onComplete]);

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
      const isRateLimit =
        error.status === 429 || /rate limit/i.test(error.message);
      setErrorMsg(
        isRateLimit
          ? "現在ログインが混み合っています。少し待ってから再度お試しいただくか、「ログインせずに見る」をご利用ください。"
          : error.message,
      );
      setIsRedirecting(false);
    }
  };

  const handleGuest = () => {
    if (!checked || isRedirecting) return;
    markNoticeAgreed();
    setClosed(true);
    onComplete?.();
  };

  return (
    <div className="fixed inset-0 z-[900] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="before-start-title"
        className="max-h-full w-full max-w-[300px] max-h-[500px] overflow-y-auto rounded-3xl bg-white text-zinc-900 shadow-2xl"
      >
        <div className="flex justify-center px-5 pt-6 pb-2">
          <Image
            src="/onbording_logo.svg"
            alt="誰かの！があなたの！に !ROUTE"
            width={149}
            height={71}
            priority
            draggable={false}
            className="h-auto w-40 select-none"
          />
        </div>
        <div className="px-[22px]">
          <div className="border-b border-zinc-100 pt-[25px] text-brand-orange">
            <h2 id="before-start-title" className="text-xl font-bold">
              はじめる前に
            </h2>
          </div>

          <div className="py-1.5">
            <ul className="space-y-1.5">
              {NOTICE_ITEMS.map((item) => (
                <li
                  key={item}
                  className="flex gap-1.5 text-[13px] font-medium leading-[1.5] text-zinc-700"
                >
                  <span
                    aria-hidden="true"
                    className="mt-[0.55em] h-1.5 w-1.5 shrink-0 rounded-full bg-black"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <label className="flex cursor-pointer items-center select-none">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="peer sr-only"
              />
              <span
                aria-hidden="true"
                className="mr-2 flex h-3.75 w-3.75 shrink-0 items-center justify-center rounded border-1 border-brand-orange bg-transparent transition peer-focus-visible:ring-2 peer-focus-visible:ring-brand-orange/40 peer-focus-visible:ring-offset-1"
              >
                {checked && (
                  <Check
                    className="h-3.5 w-3.5 text-brand-orange"
                    strokeWidth={3}
                  />
                )}
              </span>
              <span className="text-[11px] font-medium">
                上記の内容と
                <Link
                  href="/privacy"
                  onClick={(e) => e.stopPropagation()}
                  className="mx-0.5 text-brand-orange underline underline-offset-2 hover:text-brand-orange-hover"
                >
                  プライバシーポリシー
                </Link>
                を確認しました
              </span>
            </label>
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col items-center gap-3 py-6">
            <button
              type="button"
              onClick={handleGuest}
              disabled={!checked || isRedirecting}
              className={`${ACTION_BUTTON_BASE_CLASS} bg-brand-orange px-4 py-3 text-white shadow-md hover:bg-brand-orange-hover`}
            >
              ログインせずに見る
            </button>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={!checked || isRedirecting}
              className={`${ACTION_BUTTON_BASE_CLASS} gap-2.5 border border-brand-orange bg-white px-[14px] py-[9px] text-brand-orange hover:bg-zinc-50`}
            >
              {isRedirecting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <LogIn className="h-4 w-4" />
              )}
              <span>Googleでログイン</span>
            </button>

            <p className="text-center text-[10px] text-zinc-500">
              閲覧はログイン不要・投稿やグループ参加時にログインできます
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
