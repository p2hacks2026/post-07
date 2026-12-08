"use client";

import React, { useState } from "react";
import {
  Camera,
  Check,
  Copy,
  LogIn,
  LogOut,
  RotateCcw,
  Save,
  User,
  Users,
  X,
} from "lucide-react";
import type { FieldworkGroup } from "@/components/StartScreen";
import { createClient } from "@/lib/supabase/client";
import { generateAvatarBlob } from "@/lib/image-utils";
import type { ProfileRow } from "@/types/database";

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
  profile: ProfileRow | null;
  activeGroup: FieldworkGroup | null;
  isSupabaseReady: boolean;
  onProfileUpdated: (updated: ProfileRow) => void;
  onReopenStartScreen: () => void;
  onSignOut: () => void;
}

export function ProfileModal({
  isOpen,
  onClose,
  userId,
  profile,
  activeGroup,
  isSupabaseReady,
  onProfileUpdated,
  onReopenStartScreen,
  onSignOut,
}: ProfileModalProps) {
  const [name, setName] = useState(profile?.name ?? "");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    profile?.icon_url ?? null
  );
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inviteUrl =
    activeGroup && typeof window !== "undefined"
      ? `${window.location.origin}/?invite=${activeGroup.inviteCode}`
      : "";

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setErrorMsg("招待URLのコピーに失敗しました");
    }
  };

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    if (!isSupabaseReady) {
      setErrorMsg(
        ".env.local に NEXT_PUBLIC_SUPABASE_URL と NEXT_PUBLIC_SUPABASE_ANON_KEY を設定してください。"
      );
      return;
    }
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (error) setErrorMsg(error.message);
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg("表示名を入力してください");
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
      let nextIconUrl = profile?.icon_url ?? null;

      if (avatarFile) {
        const avatarBlob = await generateAvatarBlob(avatarFile);
        const avatarType = avatarBlob.type || "image/webp";
        const avatarExt = avatarType === "image/webp" ? "webp" : "jpg";
        const filePath = `${userId}/avatar-${Date.now()}.${avatarExt}`;
        const { error: uploadErr } = await supabase.storage
          .from("avatars")
          .upload(filePath, avatarBlob, {
            contentType: avatarType,
            upsert: true,
          });
        if (uploadErr) throw uploadErr;
        const { data: pubUrl } = supabase.storage
          .from("avatars")
          .getPublicUrl(filePath);
        nextIconUrl = pubUrl.publicUrl;
      }

      const { data: saved, error: upsertErr } = await supabase
        .from("profiles")
        .upsert({ id: userId, name: trimmedName, icon_url: nextIconUrl })
        .select()
        .single();
      if (upsertErr) throw upsertErr;
      if (saved) onProfileUpdated(saved);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "プロフィールの保存に失敗しました"
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl bg-white text-zinc-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div className="flex items-center gap-2">
            <User className="w-5 h-5 text-orange-500" />
            <h2 className="text-base font-bold">アカウント＆プロフィール設定</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500"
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
                className="w-full flex items-center justify-center gap-2.5 py-3 px-4 rounded-2xl bg-zinc-900 text-white font-semibold text-sm shadow-md hover:bg-zinc-800 active:scale-98 transition"
              >
                <LogIn className="w-4 h-4" />
                <span>Googleでログイン</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 px-4 rounded-2xl border border-zinc-200 text-zinc-600 font-semibold text-xs hover:bg-zinc-100 transition"
              >
                マップに戻る
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {!isSupabaseReady && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-2">
                  <p className="font-semibold">
                    デモプレビューモード（Supabase未接続）
                  </p>
                  <p>
                    本番のGoogleログインを有効にするには{" "}
                    <code className="font-mono bg-amber-100 px-1 rounded">
                      .env.local
                    </code>{" "}
                    を設定してください。現在もプロフィールの変更と3Dピン投稿をお試しいただけます。
                  </p>
                </div>
              )}

              <div className="flex flex-col items-center gap-3">
                <label className="relative cursor-pointer group">
                  <div className="w-20 h-20 rounded-full overflow-hidden bg-orange-100 border-2 border-orange-500 flex items-center justify-center shadow-md">
                    {avatarPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={avatarPreview}
                        alt="Avatar"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl font-bold text-orange-600">
                        {(name.trim()[0] || "U").toUpperCase()}
                      </span>
                    )}
                  </div>
                  <span className="absolute bottom-0 right-0 p-1.5 rounded-full bg-zinc-900 text-white shadow group-hover:bg-orange-500 transition">
                    <Camera className="w-3.5 h-3.5" />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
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
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例：Haruka (A班)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  required
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-orange-500 text-white font-semibold text-sm shadow hover:bg-orange-600 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? "保存中..." : "プロフィールを保存"}</span>
                </button>
                {userId && isSupabaseReady && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl border border-zinc-200 text-zinc-600 hover:bg-zinc-100 text-xs font-semibold"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>ログアウト</span>
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-zinc-100 space-y-2">
                {activeGroup && (
                  <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-200/70 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-indigo-700 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        <span>参加中のグループ</span>
                      </p>
                      <p className="text-xs font-extrabold text-zinc-900 truncate mt-0.5">
                        {activeGroup.name}（{activeGroup.inviteCode}）
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyInvite}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-bold hover:bg-indigo-700 shrink-0 transition"
                    >
                      {copiedInvite ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>コピー済</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>招待URL</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={onReopenStartScreen}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 text-xs font-bold transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>グループを変更・スタート画面を開く</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
