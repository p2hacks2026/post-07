"use client";

import { useCallback, useState } from "react";
import { BeforeStartModal } from "@/components/BeforeStartModal";
import { FieldworkApp } from "@/components/FieldworkApp";
import { OnboardingScreen } from "@/components/OnboardingScreen";
import type { ActiveTopicState } from "@/lib/daily-topics";

interface HomeClientProps {
  initialGroupId: string | null;
  initialAuthError?: string | null;
  initialTopicState: ActiveTopicState;
  initialShowBeforeStart: boolean;
  initialShowOnboarding: boolean;
}

export function HomeClient({
  initialGroupId,
  initialAuthError = null,
  initialTopicState,
  initialShowBeforeStart,
  initialShowOnboarding,
}: HomeClientProps) {
  const [onboardingDone, setOnboardingDone] = useState(!initialShowOnboarding);
  const [beforeStartDone, setBeforeStartDone] = useState(!initialShowBeforeStart);

  const handleOnboardingFinish = useCallback(() => {
    setOnboardingDone(true);
  }, []);

  const handleBeforeStartComplete = useCallback(() => {
    setBeforeStartDone(true);
  }, []);

  const enableGeolocation = onboardingDone && beforeStartDone;

  return (
    <>
      <FieldworkApp
        initialGroupId={initialGroupId}
        initialAuthError={initialAuthError}
        initialTopicState={initialTopicState}
        enableGeolocation={enableGeolocation}
      />
      {/* ロゴアニメーション(z-1000)の下に重ねておき、フェードアウトで現れるようにする */}
      <BeforeStartModal
        initialVisible={initialShowBeforeStart}
        onComplete={handleBeforeStartComplete}
      />
      <OnboardingScreen
        initialVisible={initialShowOnboarding}
        onFinish={handleOnboardingFinish}
      />
    </>
  );
}
