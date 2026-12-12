import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseAuthCookie } from "@/lib/onboarding";

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (
    !supabaseUrl ||
    !supabaseAnonKey ||
    supabaseUrl.includes("your-project-id.supabase.co")
  ) {
    return supabaseResponse;
  }

  // 未ログイン（Auth Cookie なし）および Next.js プリフェッチ時は Auth 処理をスキップ
  if (
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("purpose") === "prefetch" ||
    !hasSupabaseAuthCookie(request.cookies.getAll())
  ) {
    return supabaseResponse;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // getUser() の代わりに getClaims() を使用（JWKS ローカル検証 + 必要時のみリフレッシュ）
  await supabase.auth.getClaims();

  return supabaseResponse;
}

export const config = {
  matcher: [
    // /auth/callback と /api/* も除外（各 Route Handler 側で必要に応じて認証する）
    "/((?!_next/static|_next/image|favicon.ico|maplibre-gl-worker\\.mjs|auth/callback|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
