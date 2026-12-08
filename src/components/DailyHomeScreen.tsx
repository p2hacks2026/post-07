"use client";

import React from "react";
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  FastForward,
  Heart,
  Map as MapIcon,
  MessageCircle,
  Plus,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import type { FieldworkGroup } from "@/components/StartScreen";
import type { DailyTheme } from "@/lib/themes";
import type {
  PinCommentWithProfile,
  PinLikeRow,
  PinWithProfile,
  ProfileRow,
} from "@/types/database";

interface DailyHomeScreenProps {
  profile: ProfileRow | null;
  groups: FieldworkGroup[];
  activeGroupId: string | null;
  themes: DailyTheme[];
  todayThemeIndex: number;
  selectedThemeIndex: number;
  pins: PinWithProfile[];
  likes: PinLikeRow[];
  comments: PinCommentWithProfile[];
  onSelectGroup: (groupId: string) => void;
  onOpenGroupMap: (groupId: string) => void;
  onAddGroup: () => void;
  onSelectTheme: (index: number) => void;
  onAdvanceDay: () => void;
  onOpenPostModal: () => void;
  onOpenMap: (filterBySelectedTheme: boolean) => void;
  onOpenProfileModal: () => void;
}

interface MemberStatusItem {
  id: string;
  name: string;
  iconUrl: string | null;
  postedTodayCount: number;
  totalCount: number;
  isMe: boolean;
}

function getRelativeDayBadge(
  index: number,
  todayIndex: number,
  total: number,
): string {
  const diff = (todayIndex - index + total) % total;
  if (diff === 0) return "今日";
  if (diff === 1) return "1日前";
  return `${diff}日前`;
}

export function DailyHomeScreen({
  profile,
  groups,
  activeGroupId,
  themes,
  todayThemeIndex,
  selectedThemeIndex,
  pins,
  likes,
  comments,
  onSelectGroup,
  onOpenGroupMap,
  onAddGroup,
  onSelectTheme,
  onAdvanceDay,
  onOpenPostModal,
  onOpenMap,
  onOpenProfileModal,
}: DailyHomeScreenProps) {
  const todayTheme = themes[todayThemeIndex] ?? themes[0];
  const selectedTheme = themes[selectedThemeIndex] ?? todayTheme;

  const selectedThemePins = pins.filter((p) =>
    p.tags.includes(selectedTheme.tag),
  );
  const selectedThemePinIds = new Set(selectedThemePins.map((p) => p.id));
  const selectedLikeCount = likes.filter((l) =>
    selectedThemePinIds.has(l.pin_id),
  ).length;
  const selectedCommentCount = comments.filter((c) =>
    selectedThemePinIds.has(c.pin_id),
  ).length;

  const memberMap = new Map<string, MemberStatusItem>();
  if (profile) {
    memberMap.set(profile.id, {
      id: profile.id,
      name: profile.name,
      iconUrl: profile.icon_url,
      postedTodayCount: 0,
      totalCount: 0,
      isMe: true,
    });
  }

  for (const pin of pins) {
    const memberId = pin.profiles?.id || pin.user_id;
    const existing = memberMap.get(memberId);
    const isForSelectedTheme = pin.tags.includes(selectedTheme.tag);
    if (existing) {
      existing.totalCount += 1;
      if (isForSelectedTheme) existing.postedTodayCount += 1;
    } else {
      memberMap.set(memberId, {
        id: memberId,
        name: pin.profiles?.name || "メンバー",
        iconUrl: pin.profiles?.icon_url ?? null,
        postedTodayCount: isForSelectedTheme ? 1 : 0,
        totalCount: 1,
        isMe: profile?.id === memberId,
      });
    }
  }

  const members = Array.from(memberMap.values()).sort((a, b) => {
    if (a.isMe !== b.isMe) return a.isMe ? -1 : 1;
    return (
      b.postedTodayCount - a.postedTodayCount || b.totalCount - a.totalCount
    );
  });

  const postedMemberCount = members.filter(
    (m) => m.postedTodayCount > 0,
  ).length;

  return (
    <div className="relative w-full h-dvh overflow-y-auto bg-zinc-50 text-zinc-900">
      <div className="max-w-xl mx-auto px-4 pt-5 pb-16 space-y-5">
        {/* シンプルな上部ヘッダー */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-orange-500 text-white font-black text-lg flex items-center justify-center shadow-sm">
              !
            </span>
            <div>
              <h1 className="text-base font-black text-zinc-900 leading-tight">
                気づき共有マップ
              </h1>
              <p className="text-[11px] text-zinc-500 font-medium">
                みんなのお題とグループ
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenProfileModal}
            className="flex items-center gap-2 bg-white pl-1.5 pr-3 py-1.5 rounded-full shadow-xs border border-zinc-200 hover:bg-zinc-100 transition"
          >
            <div className="w-7 h-7 rounded-full overflow-hidden bg-orange-100 border border-orange-400 flex items-center justify-center">
              {profile?.icon_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profile.icon_url}
                  alt={profile.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <User className="w-4 h-4 text-orange-600" />
              )}
            </div>
            <span className="text-xs font-bold text-zinc-800 max-w-[96px] truncate">
              {profile?.name || "設定"}
            </span>
          </button>
        </header>

        {/* 1. 共通の今日のお題 */}
        <section className="rounded-3xl bg-white shadow-sm border border-zinc-200/80 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold text-white ${selectedTheme.accentColor}`}
            >
              <Sparkles className="w-3 h-3" />
              <span>
                {getRelativeDayBadge(
                  selectedThemeIndex,
                  todayThemeIndex,
                  themes.length,
                )}
                のお題
              </span>
            </span>

            <button
              type="button"
              onClick={onAdvanceDay}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-500 hover:text-zinc-800 hover:bg-zinc-200 text-[10px] font-semibold transition"
              title="テスト用：1日進めて翌日のお題を見る"
            >
              <FastForward className="w-3 h-3" />
              <span>テスト: 翌日へ</span>
            </button>
          </div>

          <div>
            <h2 className="text-xl font-black text-zinc-900">
              {selectedTheme.title}
            </h2>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
              {selectedTheme.prompt}
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs text-zinc-600 pt-0.5">
            <span className="font-bold text-orange-600">
              投稿 {selectedThemePins.length}件
            </span>
            <span className="inline-flex items-center gap-1 font-semibold">
              <Heart className="w-3.5 h-3.5 text-rose-500 fill-rose-500" />
              {selectedLikeCount}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold">
              <MessageCircle className="w-3.5 h-3.5 text-indigo-500" />
              {selectedCommentCount}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenPostModal}
              className="flex items-center justify-center gap-1.5 py-3 px-4 rounded-2xl bg-orange-500 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-orange-500/20 hover:bg-orange-600 active:scale-98 transition"
            >
              <Plus className="w-4 h-4 stroke-[2.6]" />
              <span>気づきを投稿</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenMap(true)}
              className="flex items-center justify-center gap-1.5 py-3 px-4 rounded-2xl bg-zinc-900 text-white font-extrabold text-xs sm:text-sm hover:bg-zinc-800 active:scale-98 transition"
            >
              <MapIcon className="w-4 h-4" />
              <span>3Dマップを見る</span>
            </button>
          </div>
        </section>

        {/* 2. グループ一覧（複数グループから選んでマップへ） */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-extrabold text-zinc-700 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-600" />
              <span>参加中のグループ ({groups.length})</span>
            </h3>
            <button
              type="button"
              onClick={onAddGroup}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-zinc-200 text-[11px] font-bold text-indigo-600 hover:bg-indigo-50 transition"
            >
              <Plus className="w-3 h-3" />
              <span>グループ追加</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {groups.map((group) => {
              const isActive = group.id === activeGroupId;
              return (
                <div
                  key={group.id}
                  onClick={() => onSelectGroup(group.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectGroup(group.id);
                    }
                  }}
                  className={`p-3.5 rounded-2xl border transition cursor-pointer flex items-center justify-between gap-2 ${
                    isActive
                      ? "bg-indigo-50/70 border-indigo-400 shadow-xs"
                      : "bg-white border-zinc-200/80 hover:bg-zinc-100/70"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          isActive ? "bg-indigo-600" : "bg-zinc-300"
                        }`}
                      />
                      <p className="text-sm font-extrabold text-zinc-900 truncate">
                        {group.name}
                      </p>
                    </div>
                    <p className="text-[11px] text-zinc-500 font-mono mt-0.5 pl-3.5">
                      コード: {group.inviteCode}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenGroupMap(group.id);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-zinc-200 text-xs font-bold text-zinc-800 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 transition"
                  >
                    <span>開く</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* 3. メンバー状況（コンパクト横並び） */}
        <section className="rounded-3xl bg-white shadow-xs border border-zinc-200/80 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-zinc-700">
              メンバーの状況
            </h3>
            <span className="text-[11px] font-bold text-zinc-500">
              投稿済み {postedMemberCount}/{members.length}人
            </span>
          </div>

          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            {members.map((member) => {
              const hasPosted = member.postedTodayCount > 0;
              return (
                <div
                  key={member.id}
                  className="flex flex-col items-center gap-1 shrink-0 w-16"
                >
                  <div className="relative">
                    <div
                      className={`w-11 h-11 rounded-full overflow-hidden border-2 flex items-center justify-center bg-orange-50 ${
                        hasPosted ? "border-emerald-500" : "border-zinc-200"
                      }`}
                    >
                      {member.iconUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={member.iconUrl}
                          alt={member.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-xs font-bold text-orange-600">
                          {(member.name[0] || "U").toUpperCase()}
                        </span>
                      )}
                    </div>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center border border-white ${
                        hasPosted
                          ? "bg-emerald-500 text-white"
                          : "bg-zinc-300 text-white"
                      }`}
                    >
                      {hasPosted ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : (
                        <Clock className="w-2.5 h-2.5" />
                      )}
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-zinc-700 truncate w-full text-center">
                    {member.isMe ? "あなた" : member.name.split(" ")[0]}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 4. 過去のお題カレンダー */}
        <section className="rounded-3xl bg-white shadow-xs border border-zinc-200/80 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-zinc-700 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-orange-500" />
              <span>過去のお題（7日間）</span>
            </h3>
            <button
              type="button"
              onClick={() => onOpenMap(false)}
              className="text-[11px] font-bold text-indigo-600 hover:underline"
            >
              すべてマップで見る →
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {themes.map((theme, idx) => {
              const isSelected = idx === selectedThemeIndex;
              const isToday = idx === todayThemeIndex;
              const dayPins = pins.filter((p) => p.tags.includes(theme.tag));
              const relLabel = getRelativeDayBadge(
                idx,
                todayThemeIndex,
                themes.length,
              );
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onSelectTheme(idx)}
                  className={`shrink-0 w-32 text-left p-2.5 rounded-2xl border transition space-y-1.5 ${
                    isSelected
                      ? "bg-orange-50 border-orange-400"
                      : "bg-zinc-50 border-zinc-200/80 hover:bg-zinc-100"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold text-white ${
                        isToday ? theme.accentColor : "bg-zinc-500"
                      }`}
                    >
                      {relLabel}
                    </span>
                    <span className="text-[10px] font-bold text-zinc-500">
                      {dayPins.length}件
                    </span>
                  </div>
                  <p className="text-xs font-bold text-zinc-900 line-clamp-1">
                    {theme.title}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
