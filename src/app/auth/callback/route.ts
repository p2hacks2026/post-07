import { NextResponse } from "next/server";
import { sanitizeInitialIconUrl } from "@/lib/avatar-storage";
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
      const user = data.user;
      const meta = user.user_metadata ?? {};
      const defaultName = (
        (typeof meta.full_name === "string" && meta.full_name.trim()) ||
        (typeof meta.name === "string" && meta.name.trim()) ||
        "フィールドワーカー"
      ).slice(0, 50);
      const defaultIconUrl =
        (typeof meta.avatar_url === "string" && meta.avatar_url) ||
        (typeof meta.picture === "string" && meta.picture) ||
        null;

      // 初回ログイン時に profiles レコードが存在しない場合のみ自動作成
      const { data: existingProfile } = await supabase
        .from("profiles")
        .select("id")
        .eq("id", user.id)
        .maybeSingle();

      if (!existingProfile) {
        const { error: createProfileErr } = await supabase.rpc(
          "update_profile",
          {
            p_name: defaultName,
            p_icon_url: sanitizeInitialIconUrl(defaultIconUrl),
          }
        );
        if (createProfileErr) {
          console.error("Failed to initialize profile in auth callback:", createProfileErr);
        }
      }

      return NextResponse.redirect(`${siteOrigin}${next}`);
    }
  }

  return NextResponse.redirect(`${siteOrigin}/?auth_error=true`);
}
