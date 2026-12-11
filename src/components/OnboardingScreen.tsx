"use client";

import Image from "next/image";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ONBOARDING_SEEN_KEY } from "@/lib/onboarding";

/** Cookie の有効期限（1年） */
const ONBOARDING_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** ロゴの登場アニメーション + 表示維持の時間(ms)。この後フェードアウトを開始する */
const DISPLAY_MS = 2200;

/** フェードアウトアニメーションの長さ(ms) */
const FADE_OUT_MS = 600;

function setSeenCookie() {
  try {
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${ONBOARDING_SEEN_KEY}=1; Path=/; Max-Age=${ONBOARDING_COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
  } catch {
    // Cookie が使えない環境では無視
  }
}

function setSeenLocalStorage() {
  try {
    window.localStorage.setItem(ONBOARDING_SEEN_KEY, "1");
  } catch {
    // プライベートモード等で localStorage が使えない場合は無視
  }
}

function hasSeenOnboardingInLocalStorage(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

interface OnboardingScreenProps {
  /** サーバー側で Cookie を見て「未表示」と判定された場合のみ true */
  initialVisible: boolean;
}

const noopSubscribe = () => () => {};

export function OnboardingScreen({ initialVisible }: OnboardingScreenProps) {
  const [leaving, setLeaving] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // Cookie が消えていても localStorage に記録があれば表示しない
  // （localStorage への書き込みはアニメーション終了時に行うため、表示中にこの値は変化しない）
  const seenInLocalStorage = useSyncExternalStore(
    noopSubscribe,
    hasSeenOnboardingInLocalStorage,
    () => false,
  );

  const shouldPlay = initialVisible && !seenInLocalStorage;

  useEffect(() => {
    if (!initialVisible) return;

    // 表示した時点で Cookie に記録（途中でリロードされても次回は表示しない）
    // localStorage にだけ記録が残っていた場合も、ここで Cookie を復元する
    setSeenCookie();
    if (seenInLocalStorage) return;

    const leaveTimer = window.setTimeout(() => setLeaving(true), DISPLAY_MS);
    return () => window.clearTimeout(leaveTimer);
  }, [initialVisible, seenInLocalStorage]);

  useEffect(() => {
    if (!leaving) return;
    const doneTimer = window.setTimeout(() => {
      setSeenLocalStorage();
      setDismissed(true);
    }, FADE_OUT_MS);
    return () => window.clearTimeout(doneTimer);
  }, [leaving]);

  // タップでスキップ
  const handleSkip = useCallback(() => setLeaving(true), []);

  if (!shouldPlay || dismissed) return null;

  return (
    <div
      role="presentation"
      onClick={handleSkip}
      className={`fixed inset-0 z-[1000] flex items-center justify-center bg-white px-8 transition-opacity ease-in-out ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      style={{ transitionDuration: `${FADE_OUT_MS}ms` }}
    >
      <div className="onboarding-logo-in">
        <Image
          src="/onbording_logo.svg"
          alt="タイトルロゴ"
          width={149}
          height={71}
          priority
          className="h-auto w-[min(72vw,360px)] select-none"
          draggable={false}
        />
      </div>
    </div>
  );
}
