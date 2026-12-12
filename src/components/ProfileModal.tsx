"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Loader2,
  LogIn,
  LogOut,
  Save,
  Trash2,
  User,
  X,
} from "lucide-react";
import {
  AVATARS_BUCKET,
  extractAvatarPath,
  getResolvedAvatarUrl,
  normalizeStoredIconValue,
  removeAvatarsFromStorage,
  resolveAvatarUrls,
} from "@/lib/avatar-storage";
import { createClient } from "@/lib/supabase/client";
import { generateAvatarBlob } from "@/lib/image-utils";
import type { ProfileRow } from "@/types/database";

const ALLOWED_AVATAR_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const MAX_AVATAR_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_AVATAR_UPLOAD_BYTES = 2 * 1024 * 1024;

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
  profile: ProfileRow | null;
  isSupabaseReady: boolean;
  redirectNext?: string;
  onProfileUpdated: (updated: ProfileRow) => void;
  onSignOut: () => Promise<void> | void;
  onAccountDeleted: () => Promise<void> | void;
}

export function ProfileModal(props: ProfileModalProps) {
  if (!props.isOpen) return null;
  const modalKey = `${props.userId ?? "guest"}-${props.profile?.name ?? ""}-${props.profile?.icon_path ?? props.profile?.icon_url ?? ""}`;
  return <ProfileModalBody key={modalKey} {...props} />;
}

function ProfileModalBody({
  onClose,
  userId,
  profile,
  isSupabaseReady,
  redirectNext,
  onProfileUpdated,
  onSignOut,
  onAccountDeleted,
}: ProfileModalProps) {
  const [name, setName] = useState(profile?.name ?? "");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    profile?.icon_url ?? null
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isAuthRedirecting, setIsAuthRedirecting] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const previewObjectUrlRef = useRef<string | null>(null);
  const isBusy =
    isSaving || isSigningOut || isDeletingAccount || isAuthRedirecting;

  useEffect(() => {
    return () => {
      if (previewObjectUrlRef.current) {
        URL.revokeObjectURL(previewObjectUrlRef.current);
        previewObjectUrlRef.current = null;
      }
    };
  }, []);

  const handleGoogleLogin = async () => {
    if (isAuthRedirecting) return;
    setErrorMsg(null);
    if (!isSupabaseReady) {
      setErrorMsg(
        ".env.local に NEXT_PUBLIC_SUPABASE_URL と NEXT_PUBLIC_SUPABASE_ANON_KEY を設定してください。"
      );
      return;
    }
    setIsAuthRedirecting(true);
    const supabase = createClient();
    const callbackUrl = redirectNext
      ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(redirectNext)}`
      : `${window.location.origin}/auth/callback`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callbackUrl,
      },
    });
    if (error) {
      const isRateLimit =
        error.status === 429 || /rate limit/i.test(error.message);
      setErrorMsg(
        isRateLimit
          ? "現在ログインが混み合っています。少し待ってから再度お試しください。"
          : error.message
      );
      setIsAuthRedirecting(false);
    }
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_AVATAR_MIME_TYPES.has(file.type)) {
      setErrorMsg("アイコン画像は JPEG / PNG / WebP 形式のみ選択できます");
      e.target.value = "";
      return;
    }

    if (file.size > MAX_AVATAR_INPUT_BYTES) {
      setErrorMsg("選択できる画像サイズは 10MB 以下です");
      e.target.value = "";
      return;
    }

    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(file);
    previewObjectUrlRef.current = nextUrl;

    setErrorMsg(null);
    setAvatarFile(file);
    setAvatarPreview(nextUrl);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg("表示名を入力してください");
      return;
    }
    if (trimmedName.length > 50) {
      setErrorMsg("表示名は50文字以内で入力してください");
      return;
    }
    setIsSaving(true);
    setErrorMsg(null);

    try {
      if (!isSupabaseReady || !userId) {
        onProfileUpdated({
          id: userId || "demo-local-user",
          name: trimmedName,
          icon_url: avatarPreview,
          created_at: new Date().toISOString(),
        });
        onClose();
        return;
      }

      const supabase = createClient();
      const prevIconPath =
        profile?.icon_path ?? normalizeStoredIconValue(profile?.icon_url);
      let nextIconValue = prevIconPath;
      let uploadedFilePath: string | null = null;

      if (avatarFile) {
        const avatarBlob = await generateAvatarBlob(avatarFile);
        if (avatarBlob.size > MAX_AVATAR_UPLOAD_BYTES) {
          throw new Error("アイコン画像は変換後 2MB 以下にしてください");
        }
        const avatarType = avatarBlob.type || "image/webp";
        const avatarExt = avatarType === "image/webp" ? "webp" : "jpg";
        const filePath = `${userId}/avatar-${Date.now()}.${avatarExt}`;
        const { error: uploadErr } = await supabase.storage
          .from(AVATARS_BUCKET)
          .upload(filePath, avatarBlob, {
            contentType: avatarType,
            upsert: true,
          });
        if (uploadErr) throw uploadErr;
        uploadedFilePath = filePath;
        nextIconValue = filePath;
      }

      const { data: saved, error: upsertErr } = await supabase.rpc(
        "update_profile",
        {
          p_name: trimmedName,
          p_icon_url: nextIconValue,
        }
      );
      if (upsertErr) {
        if (uploadedFilePath) {
          await removeAvatarsFromStorage(supabase, [uploadedFilePath]);
        }
        throw upsertErr;
      }

      if (
        uploadedFilePath &&
        prevIconPath &&
        extractAvatarPath(prevIconPath) &&
        prevIconPath !== uploadedFilePath
      ) {
        await removeAvatarsFromStorage(supabase, [prevIconPath]);
      }

      if (saved) {
        const avatarMap = await resolveAvatarUrls(supabase, [saved.icon_url]);
        onProfileUpdated({
          ...saved,
          icon_path: normalizeStoredIconValue(saved.icon_url),
          icon_url: getResolvedAvatarUrl(saved.icon_url, avatarMap),
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "プロフィールの保存に失敗しました"
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSignOutClick = async () => {
    setErrorMsg(null);
    setIsSigningOut(true);
    try {
      await onSignOut();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "ログアウトに失敗しました"
      );
      setIsSigningOut(false);
    }
  };

  const handleDeleteAccount = async () => {
    setErrorMsg(null);
    setIsDeletingAccount(true);
    try {
      const response = await fetch("/api/account", {
        method: "DELETE",
      });
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(body.error || "アカウントの削除に失敗しました");
      }
      await onAccountDeleted();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "アカウントの削除に失敗しました"
      );
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-3xl bg-white text-zinc-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-brand-orange" />
            <h2 className="text-base font-bold">アカウント＆プロフィール設定</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          {!userId && isSupabaseReady ? (
            <div className="space-y-4 text-center py-3">
              <p className="text-sm text-zinc-600 leading-relaxed">
                フィールドワークの「気づき」を投稿・共有するには、Googleアカウントでログインしてください。
              </p>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isAuthRedirecting}
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-2xl bg-zinc-900 text-white font-semibold text-sm shadow-md hover:bg-zinc-800 active:scale-98 disabled:opacity-60 disabled:cursor-not-allowed transition"
              >
                {isAuthRedirecting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>
                  {isAuthRedirecting ? "リダイレクト中..." : "Googleでログイン"}
                </span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {!isSupabaseReady && (
                <div className="p-3 rounded-xl bg-brand-yellow/20 border border-brand-yellow/60 text-xs text-zinc-800 space-y-2">
                  <p className="font-semibold">
                    デモプレビューモード（Supabase未接続）
                  </p>
                  <p>
                    本番のGoogleログインを有効にするには{" "}
                    <code className="font-mono bg-brand-yellow/35 px-1 rounded">
                      .env.local
                    </code>{" "}
                    を設定してください。現在もプロフィールの変更と3Dピン投稿をお試しいただけます。
                  </p>
                </div>
              )}

              <div className="flex flex-col items-center gap-3">
                <label className="relative cursor-pointer group">
                  <div className="w-20 h-20 rounded-full overflow-hidden bg-brand-orange/15 border-2 border-brand-yellow flex items-center justify-center shadow-md">
                    {avatarPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={avatarPreview}
                        alt="Avatar"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl font-bold text-brand-orange">
                        {(name.trim()[0] || "U").toUpperCase()}
                      </span>
                    )}
                  </div>
                  <span className="absolute bottom-0 right-0 p-1.5 rounded-full bg-zinc-900 text-white shadow group-hover:bg-brand-orange transition">
                    <Camera className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarChange}
                    className="hidden"
                  />
                </label>
                <span className="text-xs text-zinc-500">
                  タップしてアイコン画像を変更（3Dピンの球体に反映されます）
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  表示名（班名やニックネーム推奨）
                </label>
                <input
                  type="text"
                  maxLength={50}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例：Haruka (A班)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-orange"
                  required
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isBusy}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-brand-orange text-white font-semibold text-sm shadow hover:bg-brand-orange-hover disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? "保存中..." : "プロフィールを保存"}</span>
                </button>
                {userId && isSupabaseReady && (
                  <button
                    type="button"
                    onClick={handleSignOutClick}
                    disabled={isBusy}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 text-xs font-semibold disabled:opacity-50"
                  >
                    {isSigningOut ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogOut className="w-4 h-4" />
                    )}
                    <span>{isSigningOut ? "処理中..." : "ログアウト"}</span>
                  </button>
                )}
              </div>

              {userId && isSupabaseReady && (
                <div className="pt-3 border-t border-zinc-100">
                  {isConfirmingDelete ? (
                    <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 space-y-2.5">
                      <p className="text-xs font-semibold text-red-800 leading-relaxed">
                        アカウントを削除すると、投稿したすべての気づきピン・写真、作成したグループ、プロフィール情報が完全に削除され、元に戻せません。本当に削除しますか？
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={handleDeleteAccount}
                          className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                        >
                          {isDeletingAccount ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>削除中...</span>
                            </>
                          ) : (
                            <span>完全に削除する</span>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setIsConfirmingDelete(false)}
                          className="px-3.5 py-2 rounded-xl bg-white border border-zinc-200 text-xs font-semibold text-zinc-700 disabled:opacity-50"
                        >
                          キャンセル
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setIsConfirmingDelete(true)}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl bg-red-50 text-red-600 hover:bg-red-100 text-xs font-bold transition disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>アカウントを削除</span>
                    </button>
                  )}
                </div>
              )}
            </form>
          )}

          <div className="pt-3 border-t border-zinc-100 text-center">
            <Link
              href="/privacy"
              className="text-xs font-medium text-zinc-500 underline underline-offset-2 hover:text-brand-orange transition"
            >
              プライバシーポリシー
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
