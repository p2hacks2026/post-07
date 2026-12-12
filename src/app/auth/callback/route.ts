import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function resolveSiteOrigin(requestOrigin: string): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured) return requestOrigin;

  try {
    const parsed = new URL(configured);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin;
    }
  } catch {
    // 無効な URL の場合はリクエストのオリジンへフォールバック
  }
  return requestOrigin;
}

function getSafeNextPath(rawNext: string | null, origin: string): string {
  if (!rawNext) return "/";
  if (/[\u0000-\u001f\u007f\\]/.test(rawNext)) {
    return "/";
  }
  if (!rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/";
  }
  try {
    const parsed = new URL(rawNext, origin);
    if (parsed.origin !== origin) {
      return "/";
    }
    const isAllowedPath =
      parsed.pathname === "/" ||
      /^\/join\/[A-Za-z0-9_-]{24,64}$/.test(parsed.pathname);
    if (!isAllowedPath) {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export async function GET(request: Request) {
  const { searchParams, origin: requestOrigin } = new URL(request.url);
  const siteOrigin = resolveSiteOrigin(requestOrigin);
  const code = searchParams.get("code");
  const next = getSafeNextPath(searchParams.get("next"), siteOrigin);

  if (code) {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (!error && data.user) {
      // profiles は auth.users INSERT トリガー (handle_new_user) で自動作成済み。
      // 万一欠損しても FieldworkApp 側のフォールバックで補完されるため、ここでは追加クエリを省略。
      return NextResponse.redirect(`${siteOrigin}${next}`);
    }

    if (error?.status === 429 || /rate limit/i.test(error?.message ?? "")) {
      return NextResponse.redirect(`${siteOrigin}/?auth_error=rate_limit`);
    }
  }

  return NextResponse.redirect(`${siteOrigin}/?auth_error=true`);
}
