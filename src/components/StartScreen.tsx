"use client";

import React, { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  Copy,
  Link2,
  Loader2,
  LogIn,
  MapPin,
  Sparkles,
  Users,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { DailyTheme } from "@/lib/themes";
import type { ProfileRow } from "@/types/database";

export interface FieldworkGroup {
  id: string;
  name: string;
  inviteCode: string;
  role: "owner" | "member";
}

interface StartScreenProps {
  isSupabaseReady: boolean;
  userId: string | null;
  initialProfile: ProfileRow | null;
  initialInviteCode: string | null;
  initialGroup: FieldworkGroup | null;
  initialStep?: 1 | 2 | 3;
  todayTheme: DailyTheme;
  onCancel?: () => void;
  onComplete: (payload: {
    name: string;
    iconUrl: string | null;
    avatarFile: File | null;
    group: FieldworkGroup;
  }) => Promise<void>;
}

const PRESET_AVATARS = [
  { label: "オレンジ", bg: "#f97316", mark: "!" },
  { label: "インディゴ", bg: "#4f46e5", mark: "A" },
  { label: "エメラルド", bg: "#059669", mark: "B" },
  { label: "ローズ", bg: "#e11d48", mark: "C" },
  { label: "スカイ", bg: "#0284c7", mark: "D" },
];

function buildPresetAvatarSvg(bg: string, mark: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <rect width="256" height="256" rx="128" fill="${bg}" />
    <circle cx="128" cy="96" r="40" fill="#ffffff" opacity="0.92" />
    <path d="M58 220 C58 170 198 170 198 220" fill="#ffffff" opacity="0.92" />
    <circle cx="196" cy="58" r="34" fill="#18181b" />
    <text x="196" y="69" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="30" font-weight="800">${mark}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function generateInviteCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function extractInviteCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return "";
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const url = new URL(trimmed);
      const param = url.searchParams.get("invite");
      if (param) return param.trim().toUpperCase();
    }
  } catch {
    // URLでない場合はそのままコードとして扱う
  }
  const match = trimmed.match(/invite=([A-Za-z0-9_-]+)/i);
  if (match?.[1]) return match[1].toUpperCase();
  return trimmed.toUpperCase();
}

export function StartScreen({
  isSupabaseReady,
  userId,
  initialProfile,
  initialInviteCode,
  initialGroup,
  initialStep,
  todayTheme,
  onCancel,
  onComplete,
}: StartScreenProps) {
  const [step, setStep] = useState<1 | 2 | 3>(() =>
    initialStep ?? (userId ? 2 : 1),
  );
  const [name, setName] = useState(initialProfile?.name ?? "");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(
    initialProfile?.icon_url ?? buildPresetAvatarSvg("#f97316", "!"),
  );

  const [groupMode, setGroupMode] = useState<"create" | "join">(() =>
    initialInviteCode ? "join" : "create",
  );
  const [groupName, setGroupName] = useState(
    initialGroup?.role === "owner" ? initialGroup.name : "フィールドワーク A班",
  );
  const [createdCode, setCreatedCode] = useState(
    () => initialGroup?.inviteCode || generateInviteCode(),
  );
  const [joinInput, setJoinInput] = useState(initialInviteCode ?? "");
  const [copied, setCopied] = useState(false);

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inviteUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?invite=${createdCode}`
      : `/?invite=${createdCode}`;

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    if (!isSupabaseReady) {
      setStep(2);
      return;
    }
    setIsLoggingIn(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) setErrorMsg(error.message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleCopyInviteUrl = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg("コピーに失敗しました。URLを手動でコピーしてください。");
    }
  };

  const handleGoStep3 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg("表示名を入力してください");
      return;
    }
    setErrorMsg(null);
    setStep(3);
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const trimmedName = name.trim() || "フィールドワーカー";
    let targetGroup: FieldworkGroup;

    if (groupMode === "create") {
      const gName = groupName.trim();
      if (!gName) {
        setErrorMsg("グループ名を入力してください");
        return;
      }
      targetGroup = {
        id: `group-${createdCode}`,
        name: gName,
        inviteCode: createdCode,
        role: "owner",
      };
    } else {
      const code = extractInviteCode(joinInput);
      if (!code) {
        setErrorMsg("友達の招待URLまたは招待コードを入力してください");
        return;
      }
      targetGroup = {
        id: `group-${code}`,
        name: `招待グループ (${code})`,
        inviteCode: code,
        role: "member",
      };
    }

    setIsSubmitting(true);
    try {
      await onComplete({
        name: trimmedName,
        iconUrl: avatarPreview,
        avatarFile,
        group: targetGroup,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "初期設定の保存に失敗しました",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative w-full h-dvh overflow-y-auto bg-gradient-to-br from-orange-50 via-white to-indigo-50 text-zinc-900 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-3xl bg-white/95 backdrop-blur-md shadow-2xl border border-zinc-200/80 overflow-hidden my-auto">
        {/* 上部ステップインジケータ */}
        <div className="px-6 pt-5 pb-4 border-b border-zinc-100 bg-zinc-50/70">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-orange-500 text-white font-black text-base flex items-center justify-center shadow-sm">
                !
              </span>
              <div>
                <h1 className="text-sm font-extrabold text-zinc-900 leading-tight">
                  気づき共有マップ
                </h1>
                <p className="text-[11px] text-zinc-500 font-medium">
                  3D Exclamation Fieldwork
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-2.5 py-1 rounded-full bg-white border border-zinc-200 text-zinc-600 text-[11px] font-bold hover:bg-zinc-100"
                >
                  閉じる
                </button>
              )}
              <span className="px-2.5 py-1 rounded-full bg-zinc-900 text-white text-[11px] font-bold">
                STEP {step} / 3
              </span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {[
              { num: 1, label: "はじめる" },
              { num: 2, label: "名前・アイコン" },
              { num: 3, label: "グループ" },
            ].map((item) => (
              <div key={item.num} className="space-y-1">
                <div
                  className={`h-1.5 rounded-full transition-all ${
                    step >= item.num ? "bg-orange-500" : "bg-zinc-200"
                  }`}
                />
                <p
                  className={`text-[10px] font-bold text-center ${
                    step === item.num ? "text-orange-600" : "text-zinc-400"
                  }`}
                >
                  {item.label}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          {/* STEP 1: アプリ概要 ＋ ログイン */}
          {step === 1 && (
            <div className="space-y-5">
              <div className="text-center space-y-2">
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-orange-100 text-orange-700 text-xs font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>街の「！」をみんなで集めよう</span>
                </span>
                <h2 className="text-xl font-black text-zinc-900 leading-snug">
                  歩いて見つけた気づきを、
                  <br />
                  立体「！」ピンで地図に共有
                </h2>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  グループに出る共通のお題に沿って写真を撮り、地図上で仲間と見比べられるフィールドワークアプリです。
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-3 rounded-2xl bg-orange-50/80 border border-orange-100 space-y-1">
                  <Camera className="w-5 h-5 text-orange-500 mx-auto" />
                  <p className="text-[11px] font-bold text-zinc-800">
                    1. 撮って投稿
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    お題に合う発見を撮影
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-indigo-50/80 border border-indigo-100 space-y-1">
                  <MapPin className="w-5 h-5 text-indigo-600 mx-auto" />
                  <p className="text-[11px] font-bold text-zinc-800">
                    2.「！」が立つ
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    地図に3Dピンが出現
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-100 space-y-1">
                  <Users className="w-5 h-5 text-emerald-600 mx-auto" />
                  <p className="text-[11px] font-bold text-zinc-800">
                    3. 仲間と共有
                  </p>
                  <p className="text-[10px] text-zinc-500">
                    いいね・コメントで交流
                  </p>
                </div>
              </div>

              {initialInviteCode && (
                <div className="p-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span>
                    招待コード{" "}
                    <strong className="font-mono">{initialInviteCode}</strong>{" "}
                    での参加リンクから開かれました
                  </span>
                </div>
              )}

              <div className="space-y-2.5 pt-1">
                {isSupabaseReady ? (
                  <>
                    <button
                      type="button"
                      onClick={handleGoogleLogin}
                      disabled={isLoggingIn}
                      className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-2xl bg-zinc-900 text-white font-bold text-sm shadow-lg hover:bg-zinc-800 disabled:opacity-50 transition"
                    >
                      {isLoggingIn ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <LogIn className="w-4 h-4" />
                      )}
                      <span>Googleでログインして始める</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="w-full py-2.5 px-4 rounded-2xl border border-zinc-200 bg-white text-zinc-600 font-semibold text-xs hover:bg-zinc-50 transition"
                    >
                      ログインせずに体験（デモモード）
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-2xl bg-orange-500 text-white font-extrabold text-sm shadow-lg shadow-orange-500/30 hover:bg-orange-600 active:scale-98 transition"
                  >
                    <span>はじめる（デモモード）</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* STEP 2: 名前とアイコンを決める */}
          {step === 2 && (
            <form onSubmit={handleGoStep3} className="space-y-5">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold text-zinc-900">
                  名前とアイコンを決めよう
                </h2>
                <p className="text-xs text-zinc-500">
                  3D「！」ピンの丸い玉にあなたのアイコンが表示されます
                </p>
              </div>

              <div className="flex flex-col items-center gap-3">
                <label className="relative cursor-pointer group">
                  <div className="w-24 h-24 rounded-full overflow-hidden bg-orange-100 border-3 border-orange-500 flex items-center justify-center shadow-md">
                    {avatarPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={avatarPreview}
                        alt="アイコンプレビュー"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-3xl font-black text-orange-600">
                        {(name.trim()[0] || "U").toUpperCase()}
                      </span>
                    )}
                  </div>
                  <span className="absolute bottom-0 right-0 p-2 rounded-full bg-zinc-900 text-white shadow group-hover:bg-orange-500 transition">
                    <Camera className="w-4 h-4" />
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </label>

                <div className="flex items-center gap-2">
                  {PRESET_AVATARS.map((preset) => {
                    const svgUrl = buildPresetAvatarSvg(preset.bg, preset.mark);
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setAvatarFile(null);
                          setAvatarPreview(svgUrl);
                        }}
                        className="w-7 h-7 rounded-full border-2 border-white shadow ring-1 ring-zinc-200 transition hover:scale-110"
                        style={{ backgroundColor: preset.bg }}
                        title={`${preset.label}アイコン`}
                        aria-label={`${preset.label}アイコン`}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 mb-1.5">
                  表示名（ニックネームや班名）
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例：はるか（A班）"
                  className="w-full px-4 py-3 rounded-2xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  required
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                {!userId && (
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="inline-flex items-center gap-1 px-4 py-3.5 rounded-2xl border border-zinc-200 text-zinc-700 font-bold text-sm hover:bg-zinc-100 transition"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>戻る</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="flex-1 flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-orange-500 text-white font-extrabold text-sm shadow-lg shadow-orange-500/25 hover:bg-orange-600 transition"
                >
                  <span>次へ（グループ設定）</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: グループ作成 or 友達招待URLで参加 */}
          {step === 3 && (
            <form onSubmit={handleFinish} className="space-y-4">
              <div className="text-center space-y-1">
                <h2 className="text-lg font-extrabold text-zinc-900">
                  グループを作成・参加しよう
                </h2>
                <p className="text-xs text-zinc-500">
                  グループに参加すると共通のお題とマップが開きます
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-zinc-100">
                <button
                  type="button"
                  onClick={() => setGroupMode("create")}
                  className={`py-2 px-3 rounded-xl text-xs font-bold transition ${
                    groupMode === "create"
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  グループを作る
                </button>
                <button
                  type="button"
                  onClick={() => setGroupMode("join")}
                  className={`py-2 px-3 rounded-xl text-xs font-bold transition ${
                    groupMode === "join"
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-500 hover:text-zinc-800"
                  }`}
                >
                  招待URLで参加
                </button>
              </div>

              {groupMode === "create" ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-bold text-zinc-700 mb-1">
                      グループ名
                    </label>
                    <input
                      type="text"
                      value={groupName}
                      onChange={(e) => setGroupName(e.target.value)}
                      placeholder="例：はこだて街歩きチーム"
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                      required
                    />
                  </div>

                  <div className="p-3.5 rounded-2xl bg-indigo-50/80 border border-indigo-200/80 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-indigo-600" />
                        <span>友達招待URL</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setCreatedCode(generateInviteCode())}
                        className="text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        コード再生成
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={inviteUrl}
                        className="flex-1 px-2.5 py-1.5 rounded-xl bg-white border border-indigo-200 text-[11px] font-mono text-zinc-700 truncate"
                      />
                      <button
                        type="button"
                        onClick={handleCopyInviteUrl}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 shrink-0 transition"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>コピー済</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>コピー</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-indigo-700">
                      このURLを友達に送ると、同じグループですぐ参加できます。
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-zinc-700">
                    友達の招待URL または 招待コード
                  </label>
                  <input
                    type="text"
                    value={joinInput}
                    onChange={(e) => setJoinInput(e.target.value)}
                    placeholder="例：https://.../?invite=AB12CD または AB12CD"
                    className="w-full px-3.5 py-3 rounded-2xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    required
                  />
                  <p className="text-[11px] text-zinc-500">
                    URLをそのまま貼り付けても自動で招待コードを読み取ります。
                  </p>
                </div>
              )}

              {/* グループに出る今日のお題プレビュー */}
              <div className="p-3 rounded-2xl bg-orange-50/90 border border-orange-200/80 space-y-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold text-white ${todayTheme.accentColor}`}
                  >
                    {todayTheme.dayLabel}
                  </span>
                  <span className="text-xs font-extrabold text-zinc-900">
                    お題：{todayTheme.title}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-600">
                  {todayTheme.prompt}
                </p>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1 px-4 py-3.5 rounded-2xl border border-zinc-200 text-zinc-700 font-bold text-sm hover:bg-zinc-100 disabled:opacity-50 transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>戻る</span>
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-orange-500 text-white font-extrabold text-sm shadow-lg shadow-orange-500/30 hover:bg-orange-600 disabled:opacity-50 transition"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>準備中...</span>
                    </>
                  ) : (
                    <>
                      <span>マップへ進む</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
