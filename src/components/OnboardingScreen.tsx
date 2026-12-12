"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { OnboardingLogoSvg } from "@/components/OnboardingLogoSvg";
import {
  ONBOARDING_SEEN_KEY,
  hasFlagInLocalStorage,
  setFlagCookie,
  setFlagLocalStorage,
} from "@/lib/onboarding";

/** ロゴの登場アニメーション + 表示維持の時間(ms)。この後フェードアウトを開始する */
const DISPLAY_MS = 2900;

/** フェードアウトアニメーションの長さ(ms) */
const FADE_OUT_MS = 600;

const setSeenCookie = () => setFlagCookie(ONBOARDING_SEEN_KEY);
const setSeenLocalStorage = () => setFlagLocalStorage(ONBOARDING_SEEN_KEY);
const hasSeenOnboardingInLocalStorage = () =>
  hasFlagInLocalStorage(ONBOARDING_SEEN_KEY);

interface OnboardingScreenProps {
  /** サーバー側で Cookie を見て「未表示」と判定された場合のみ true */
  initialVisible: boolean;
  /** アニメーション完了（または既視聴スキップ）時に呼ばれるコールバック */
  onFinish?: () => void;
}

const noopSubscribe = () => () => {};

export function OnboardingScreen({
  initialVisible,
  onFinish,
}: OnboardingScreenProps) {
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
    if (seenInLocalStorage) {
      onFinish?.();
      return;
    }

    const leaveTimer = window.setTimeout(() => setLeaving(true), DISPLAY_MS);
    return () => window.clearTimeout(leaveTimer);
  }, [initialVisible, seenInLocalStorage, onFinish]);

  useEffect(() => {
    if (!leaving) return;
    const doneTimer = window.setTimeout(() => {
      setSeenLocalStorage();
      setDismissed(true);
      onFinish?.();
    }, FADE_OUT_MS);
    return () => window.clearTimeout(doneTimer);
  }, [leaving, onFinish]);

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
        <OnboardingLogoSvg className="h-auto w-[min(72vw,360px)] select-none" />
      </div>
    </div>
  );
}
