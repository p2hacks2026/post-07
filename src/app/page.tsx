import { cookies } from "next/headers";
import { HomeClient } from "@/components/HomeClient";
import { getCurrentTopicState } from "@/lib/daily-topics";
import {
  NOTICE_AGREED_KEY,
  ONBOARDING_SEEN_KEY,
  hasSupabaseAuthCookie,
} from "@/lib/onboarding";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; auth_error?: string }>;
}) {
  const params = await searchParams;
  const initialGroupId = typeof params.group === "string" ? params.group : null;
  const initialAuthError =
    typeof params.auth_error === "string" ? params.auth_error : null;
  const initialTopicState = getCurrentTopicState();

  // 一度見たユーザーはサーバー側で判定し、オンボーディングを描画しない（チラつき防止）
  const cookieStore = await cookies();
  const hasSeenOnboarding = cookieStore.get(ONBOARDING_SEEN_KEY)?.value === "1";
  // 「はじめる前に」は未同意かつ未ログインのユーザーにだけ表示する
  const hasAgreedNotice = cookieStore.get(NOTICE_AGREED_KEY)?.value === "1";
  const isLoggedIn = hasSupabaseAuthCookie(cookieStore.getAll());

  return (
    <HomeClient
      initialGroupId={initialGroupId}
      initialAuthError={initialAuthError}
      initialTopicState={initialTopicState}
      initialShowBeforeStart={!hasAgreedNotice && !isLoggedIn}
      initialShowOnboarding={!hasSeenOnboarding}
    />
  );
}
