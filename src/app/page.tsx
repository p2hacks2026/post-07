import { cookies } from "next/headers";
import { BeforeStartModal } from "@/components/BeforeStartModal";
import { FieldworkApp } from "@/components/FieldworkApp";
import { OnboardingScreen } from "@/components/OnboardingScreen";
import { getCurrentTopicState } from "@/lib/daily-topics";
import {
  NOTICE_AGREED_KEY,
  ONBOARDING_SEEN_KEY,
  hasSupabaseAuthCookie,
} from "@/lib/onboarding";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string }>;
}) {
  const params = await searchParams;
  const initialGroupId = typeof params.group === "string" ? params.group : null;
  const initialTopicState = getCurrentTopicState();

  // 一度見たユーザーはサーバー側で判定し、オンボーディングを描画しない（チラつき防止）
  const cookieStore = await cookies();
  const hasSeenOnboarding = cookieStore.get(ONBOARDING_SEEN_KEY)?.value === "1";
  // 「はじめる前に」は未同意かつ未ログインのユーザーにだけ表示する
  const hasAgreedNotice = cookieStore.get(NOTICE_AGREED_KEY)?.value === "1";
  const isLoggedIn = hasSupabaseAuthCookie(cookieStore.getAll());

  return (
    <>
      <FieldworkApp
        initialGroupId={initialGroupId}
        initialTopicState={initialTopicState}
      />
      {/* ロゴアニメーション(z-1000)の下に重ねておき、フェードアウトで現れるようにする */}
      <BeforeStartModal initialVisible={!hasAgreedNotice && !isLoggedIn} />
      <OnboardingScreen initialVisible={!hasSeenOnboarding} />
    </>
  );
}
