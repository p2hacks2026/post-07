"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  LogIn,
  Users,
} from "lucide-react";
import { DEMO_GROUPS } from "@/lib/demo-pins";
import {
  formatGroupCode,
  isValidGroupCode,
  normalizeGroupCodeInput,
} from "@/lib/group-utils";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type { GroupPreview } from "@/types/database";

interface JoinGroupClientProps {
  rawCode: string;
}

type JoinStatus =
  | "loading"
  | "needs_auth"
  | "joining"
  | "joined"
  | "not_found"
  | "invalid"
  | "error";

export function JoinGroupClient({ rawCode }: JoinGroupClientProps) {
  const router = useRouter();
  const supabaseReady = isSupabaseConfigured();
  const code = normalizeGroupCodeInput(rawCode);
  const validCode = isValidGroupCode(code);

  const [status, setStatus] = useState<JoinStatus>(
    validCode ? "loading" : "invalid",
  );
  const [preview, setPreview] = useState<GroupPreview | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isAuthRedirecting, setIsAuthRedirecting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!validCode) return;

    let cancelled = false;

    const executeJoin = async () => {
      if (!supabaseReady) {
        const matched = DEMO_GROUPS.find((g) => g.code === code);
        if (cancelled) return;
        if (!matched) {
          setStatus("not_found");
          return;
        }
        setPreview({
          id: matched.id,
          code: matched.code,
          name: matched.name,
          member_count: 1,
        });
        setStatus("joined");
        router.replace(`/?group=${encodeURIComponent(matched.id)}`);
        return;
      }

      try {
        const supabase = createClient();
        const [{ data: previewRows, error: previewErr }, { data: authData }] =
          await Promise.all([
            supabase.rpc("get_group_preview_by_code", { p_code: code }),
            supabase.auth.getUser(),
          ]);

        if (cancelled) return;
        if (previewErr) throw previewErr;

        const found = Array.isArray(previewRows) ? previewRows[0] : null;
        if (!found) {
          setStatus("not_found");
          return;
        }

        setPreview(found);

        if (!authData.user) {
          setStatus("needs_auth");
          return;
        }

        setStatus("joining");
        const { data: joined, error: joinErr } = await supabase.rpc(
          "join_group_by_code",
          { p_code: code },
        );

        if (cancelled) return;
        if (joinErr) throw joinErr;

        if (joined) {
          setStatus("joined");
          router.replace(`/?group=${encodeURIComponent(joined.id)}`);
        } else {
          setStatus("error");
          setErrorMsg("グループへの参加結果を取得できませんでした");
        }
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setErrorMsg(
          err instanceof Error ? err.message : "グループへの参加に失敗しました",
        );
      }
    };

    void executeJoin();

    return () => {
      cancelled = true;
    };
  }, [code, retryCount, router, supabaseReady, validCode]);

  const handleRetry = () => {
    setErrorMsg(null);
    setStatus("loading");
    setRetryCount((prev) => prev + 1);
  };

  const handleGoogleLogin = async () => {
    setIsAuthRedirecting(true);
    setErrorMsg(null);
    const supabase = createClient();
    const nextPath = `/join/${code}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      },
    });
    if (error) {
      setIsAuthRedirecting(false);
      setErrorMsg(error.message);
    }
  };

  return (
    <div className="min-h-dvh bg-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white shadow-xl border border-zinc-200/80 overflow-hidden">
        <div className="px-6 py-5 border-b border-zinc-100 flex items-center gap-3">
          <span className="w-8 h-8 rounded-xl bg-orange-500 text-white font-black flex items-center justify-center text-base">
            !
          </span>
          <div>
            <h1 className="text-base font-extrabold text-zinc-900">
              グループへの招待
            </h1>
            <p className="text-xs text-zinc-500">気づき共有マップ</p>
          </div>
        </div>

        <div className="p-6 space-y-5">
          {(status === "loading" || status === "joining") && (
            <div className="py-8 flex flex-col items-center gap-3 text-center">
              <Loader2 className="w-8 h-8 text-orange-500 animate-spin" />
              <p className="text-sm font-semibold text-zinc-700">
                {status === "joining"
                  ? "グループに参加しています..."
                  : "招待リンクを確認しています..."}
              </p>
            </div>
          )}

          {status === "joined" && (
            <div className="py-6 flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="w-10 h-10 text-emerald-500" />
              <p className="text-base font-bold text-zinc-900">
                {preview?.name ?? "グループ"} に参加しました
              </p>
              <p className="text-xs text-zinc-500">マップ画面へ移動します...</p>
            </div>
          )}

          {status === "needs_auth" && preview && (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-100 space-y-2">
                <div className="flex items-center gap-2 text-indigo-700">
                  <Users className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-bold">招待されたグループ</span>
                </div>
                <p className="text-lg font-extrabold text-zinc-900">
                  {preview.name}
                </p>
                <div className="flex items-center justify-between text-xs text-zinc-600">
                  <span className="font-mono">
                    ID: {formatGroupCode(preview.code)}
                  </span>
                  <span>メンバー {preview.member_count}人</span>
                </div>
              </div>

              <p className="text-sm text-zinc-600 leading-relaxed">
                このグループに参加して投稿を閲覧・共有するには、Googleアカウントでログインしてください。
              </p>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {errorMsg}
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isAuthRedirecting}
                className="w-full flex items-center justify-center gap-2.5 py-3.5 px-4 rounded-2xl bg-zinc-900 text-white font-semibold text-sm shadow-md hover:bg-zinc-800 disabled:opacity-60 transition"
              >
                {isAuthRedirecting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>Googleでログインして参加</span>
              </button>
            </div>
          )}

          {(status === "invalid" ||
            status === "not_found" ||
            status === "error") && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-red-50 border border-red-200 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div className="text-xs text-red-800 space-y-1">
                  <p className="font-bold text-sm">
                    {status === "invalid"
                      ? "招待URLの形式が正しくありません"
                      : status === "not_found"
                        ? "グループが見つかりませんでした"
                        : "参加処理でエラーが発生しました"}
                  </p>
                  <p>
                    {status === "invalid"
                      ? "12桁のグループIDを含む正しい招待URLかご確認ください。"
                      : status === "not_found"
                        ? "グループが削除されたか、IDが誤っている可能性があります。"
                        : errorMsg}
                  </p>
                </div>
              </div>

              {status === "error" && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="w-full py-3 rounded-2xl bg-orange-500 text-white font-bold text-sm hover:bg-orange-600 transition"
                >
                  再試行する
                </button>
              )}
            </div>
          )}

          <Link
            href="/"
            className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl border border-zinc-200 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>全体のマップに戻る</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
