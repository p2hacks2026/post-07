"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  UserPlus,
  Users,
} from "lucide-react";
import { DEMO_GROUP_INVITES, DEMO_GROUPS } from "@/lib/demo-pins";
import {
  formatInviteExpiry,
  isValidInviteToken,
  normalizeInviteTokenInput,
} from "@/lib/group-utils";
import {
  createClient,
  isProductionSupabaseConfigError,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
import type { GroupInvitePreview } from "@/types/database";

interface JoinGroupClientProps {
  rawCode: string;
}

type JoinStatus =
  | "loading"
  | "needs_auth"
  | "ready_to_join"
  | "joining"
  | "joined"
  | "not_found"
  | "invalid"
  | "error";

export function JoinGroupClient({ rawCode }: JoinGroupClientProps) {
  const router = useRouter();
  const supabaseReady = isSupabaseConfigured();
  const isProdConfigError = isProductionSupabaseConfigError();
  const token = normalizeInviteTokenInput(rawCode);
  const validToken = isValidInviteToken(token);

  const [status, setStatus] = useState<JoinStatus>(
    isProdConfigError ? "error" : validToken ? "loading" : "invalid",
  );
  const [preview, setPreview] = useState<GroupInvitePreview | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    isProdConfigError
      ? "本番環境に必要な認証・データベース設定が構成されていません。"
      : null,
  );
  const [isAuthRedirecting, setIsAuthRedirecting] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!validToken || isProdConfigError) return;

    let cancelled = false;

    const loadPreview = async () => {
      if (!supabaseReady) {
        const matchedInvite = DEMO_GROUP_INVITES.find(
          (inv) =>
            inv.token === token &&
            !inv.revoked_at &&
            new Date(inv.expires_at).getTime() > Date.now() &&
            (inv.max_uses === null || inv.use_count < inv.max_uses),
        );
        const matchedGroup = matchedInvite
          ? DEMO_GROUPS.find((g) => g.id === matchedInvite.group_id)
          : null;
        if (cancelled) return;
        if (!matchedInvite || !matchedGroup) {
          setStatus("not_found");
          return;
        }
        setPreview({
          group_name: matchedGroup.name,
          expires_at: matchedInvite.expires_at,
          remaining_uses:
            matchedInvite.max_uses === null
              ? null
              : Math.max(matchedInvite.max_uses - matchedInvite.use_count, 0),
        });
        setStatus("ready_to_join");
        return;
      }

      try {
        const supabase = createClient();
        const [{ data: previewRows, error: previewErr }, { data: authData }] =
          await Promise.all([
            supabase.rpc("get_group_invite_preview", { p_token: token }),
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
        setStatus(authData.user ? "ready_to_join" : "needs_auth");
      } catch (err) {
        if (cancelled) return;
        setStatus("error");
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "招待リンクの確認に失敗しました",
        );
      }
    };

    void loadPreview();

    return () => {
      cancelled = true;
    };
  }, [isProdConfigError, retryCount, supabaseReady, token, validToken]);

  const handleConfirmJoin = async () => {
    if (!validToken || isProdConfigError) return;
    setErrorMsg(null);
    setStatus("joining");

    if (!supabaseReady) {
      const matchedInvite = DEMO_GROUP_INVITES.find((i) => i.token === token);
      const matchedGroup = matchedInvite
        ? DEMO_GROUPS.find((g) => g.id === matchedInvite.group_id)
        : null;
      if (!matchedGroup) {
        setStatus("not_found");
        return;
      }
      setStatus("joined");
      router.replace(`/?group=${encodeURIComponent(matchedGroup.id)}`);
      return;
    }

    try {
      const supabase = createClient();
      const { data: joined, error: joinErr } = await supabase.rpc(
        "join_group_by_invite",
        { p_token: token },
      );

      if (joinErr) throw joinErr;
      if (!joined) {
        throw new Error("グループへの参加結果を取得できませんでした");
      }

      setStatus("joined");
      router.replace(`/?group=${encodeURIComponent(joined.id)}`);
    } catch (err) {
      setStatus("error");
      setErrorMsg(
        err instanceof Error ? err.message : "グループへの参加に失敗しました",
      );
    }
  };

  const handleRetry = () => {
    setErrorMsg(null);
    setStatus("loading");
    setRetryCount((prev) => prev + 1);
  };

  const handleGoogleLogin = async () => {
    if (isAuthRedirecting) return;
    setIsAuthRedirecting(true);
    setErrorMsg(null);
    const supabase = createClient();
    const nextPath = `/join/${encodeURIComponent(token)}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
      },
    });
    if (error) {
      const isRateLimit =
        error.status === 429 || /rate limit/i.test(error.message);
      setIsAuthRedirecting(false);
      setErrorMsg(
        isRateLimit
          ? "現在ログインが混み合っています。少し待ってから再度お試しください。"
          : error.message,
      );
    }
  };

  return (
    <div className="min-h-dvh bg-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl bg-white shadow-xl border border-zinc-200/80 overflow-hidden">
        <div className="px-6 py-5 border-b border-zinc-100 flex items-center gap-3">
          <span className="w-8 h-8 rounded-xl bg-brand-orange text-white font-black flex items-center justify-center text-base">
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
              <Loader2 className="w-8 h-8 text-brand-orange animate-spin" />
              <p className="text-sm font-semibold text-zinc-700">
                {status === "joining"
                  ? "グループに参加しています..."
                  : "招待リンクを確認しています..."}
              </p>
            </div>
          )}

          {status === "joined" && (
            <div className="py-6 flex flex-col items-center gap-3 text-center">
              <CheckCircle2 className="w-10 h-10 text-brand-green" />
              <p className="text-base font-bold text-zinc-900">
                {preview?.group_name ?? "グループ"} に参加しました
              </p>
              <p className="text-xs text-zinc-500">マップ画面へ移動します...</p>
            </div>
          )}

          {(status === "needs_auth" || status === "ready_to_join") &&
            preview && (
              <div className="space-y-5">
                <div className="p-4 rounded-2xl bg-brand-green/10 border border-brand-green/25 space-y-2">
                  <div className="flex items-center gap-2 text-brand-green">
                    <Users className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold">招待されたグループ</span>
                  </div>
                  <p className="text-lg font-extrabold text-zinc-900">
                    {preview.group_name}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-brand-green" />
                      <span>有効期限: {formatInviteExpiry(preview.expires_at)}</span>
                    </span>
                    {preview.remaining_uses !== null && (
                      <span>残り参加可能数: {preview.remaining_uses}回</span>
                    )}
                  </div>
                </div>

                {status === "needs_auth" ? (
                  <>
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
                      <span>Googleでログインして続ける</span>
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-sm text-zinc-600 leading-relaxed">
                      参加すると、このグループに共有された「気づき」ピンを閲覧・投稿できるようになります。参加しますか？
                    </p>

                    {errorMsg && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                        {errorMsg}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleConfirmJoin}
                      className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-2xl bg-brand-green text-white font-bold text-sm shadow-lg shadow-brand-green/25 hover:bg-brand-green-hover transition"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>このグループに参加する</span>
                    </button>
                  </>
                )}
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
                        ? "有効な招待リンクが見つかりませんでした"
                        : "参加処理でエラーが発生しました"}
                  </p>
                  <p>
                    {status === "invalid"
                      ? "正しい招待URLかご確認のうえ、もう一度お試しください。"
                      : status === "not_found"
                        ? "招待リンクの有効期限切れ、利用回数上限、無効化、またはグループ削除の可能性があります。"
                        : errorMsg}
                  </p>
                </div>
              </div>

              {status === "error" && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="w-full py-3 rounded-2xl bg-brand-orange text-white font-bold text-sm hover:bg-brand-orange-hover transition"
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
