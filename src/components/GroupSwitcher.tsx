"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  Globe,
  Plus,
  Settings2,
  UserPlus,
  Users,
} from "lucide-react";
import {
  MyRoomUsersIcon,
  SwapArrowsIcon,
} from "@/components/HomeOverlayIcons";
import type { GroupWithRole, MapScope } from "@/types/database";

interface GroupSwitcherProps {
  groups: GroupWithRole[];
  activeScope: MapScope;
  isAuthenticated: boolean;
  onSelectScope: (scope: MapScope) => void;
  onOpenCreate: () => void;
  onOpenJoin: () => void;
  onOpenDetail: (group: GroupWithRole) => void;
}

export function GroupSwitcher({
  groups,
  activeScope,
  isAuthenticated,
  onSelectScope,
  onOpenCreate,
  onOpenJoin,
  onOpenDetail,
}: GroupSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeGroup =
    activeScope.type === "group"
      ? (groups.find((g) => g.id === activeScope.groupId) ?? null)
      : null;

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const isPublicSelected = activeScope.type === "public";
  const isMineSelected = activeScope.type === "mine";

  const triggerLabel = activeGroup
    ? activeGroup.name
    : isMineSelected
      ? "マイルーム"
      : "全体";

  return (
    <div ref={containerRef} className="fixed bottom-6 left-4 z-30">
      {isOpen && (
        <div
          className="absolute bottom-full left-0 mb-3 w-76 max-w-[calc(100vw-2rem)] rounded-3xl bg-white/98 backdrop-blur-md text-zinc-900 shadow-2xl border border-zinc-200/90 overflow-hidden"
          role="menu"
          aria-label="表示する世界の切替メニュー"
        >
          <div className="px-4 pt-3.5 pb-2 border-b border-zinc-100 flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wide text-zinc-500 uppercase">
              表示するマップを切替
            </span>
            {activeGroup && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  onOpenDetail(activeGroup);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700"
              >
                <Settings2 className="w-3 h-3" />
                <span>管理・共有</span>
              </button>
            )}
          </div>

          <div className="p-2 max-h-64 overflow-y-auto space-y-1">
            <button
              type="button"
              onClick={() => {
                onSelectScope({ type: "public" });
                setIsOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl text-left text-xs font-semibold transition ${
                isPublicSelected
                  ? "bg-orange-50 text-orange-700 border border-orange-200"
                  : "hover:bg-zinc-100 text-zinc-800"
              }`}
              role="menuitemradio"
              aria-checked={isPublicSelected}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                    isPublicSelected
                      ? "bg-orange-500 text-white"
                      : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  <Globe className="w-4 h-4" />
                </span>
                <span className="truncate">全体（パブリック）</span>
              </span>
              {isPublicSelected && (
                <Check className="w-4 h-4 text-orange-600 shrink-0" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectScope({ type: "mine" });
                setIsOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl text-left text-xs font-semibold transition ${
                isMineSelected
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                  : "hover:bg-zinc-100 text-zinc-800"
              }`}
              role="menuitemradio"
              aria-checked={isMineSelected}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                    isMineSelected
                      ? "bg-emerald-600 text-white"
                      : "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  <Bookmark className="w-4 h-4" />
                </span>
                <span className="truncate">マイルーム（自分の投稿のみ）</span>
              </span>
              {isMineSelected && (
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
            </button>

            {groups.map((group) => {
              const isSelected =
                activeScope.type === "group" &&
                activeScope.groupId === group.id;
              return (
                <div
                  key={group.id}
                  className={`flex items-center gap-1 rounded-2xl transition ${
                    isSelected
                      ? "bg-indigo-50 border border-indigo-200"
                      : "hover:bg-zinc-100"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectScope({ type: "group", groupId: group.id });
                      setIsOpen(false);
                    }}
                    className={`flex-1 min-w-0 flex items-center justify-between gap-2 pl-3 pr-2 py-2.5 text-left text-xs font-semibold ${
                      isSelected ? "text-indigo-800" : "text-zinc-800"
                    }`}
                    role="menuitemradio"
                    aria-checked={isSelected}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                          isSelected
                            ? "bg-indigo-600 text-white"
                            : "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        <Users className="w-4 h-4" />
                      </span>
                      <span className="truncate">{group.name}</span>
                    </span>
                    {isSelected && (
                      <Check className="w-4 h-4 text-indigo-600 shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsOpen(false);
                      onOpenDetail(group);
                    }}
                    className="p-2 mr-1 rounded-xl text-zinc-500 hover:text-zinc-800 hover:bg-white/80 transition shrink-0"
                    title={`${group.name} の共有・設定`}
                    aria-label={`${group.name} の共有・設定`}
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}

            {!isAuthenticated && (
              <p className="px-3 py-2 text-[11px] text-zinc-500 leading-relaxed">
                Googleログインすると、自分の記録やグループの作成・参加・閲覧ができます。
              </p>
            )}
          </div>

          <div className="p-2 border-t border-zinc-100 bg-zinc-50/80 space-y-1.5">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onOpenCreate();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-xs font-bold text-zinc-800 bg-white hover:bg-orange-50 hover:text-orange-700 border border-zinc-200/80 transition"
            >
              <Plus className="w-4 h-4 text-orange-500 shrink-0" />
              <span>新しくグループを作成</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onOpenJoin();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-xs font-bold text-zinc-800 bg-white hover:bg-indigo-50 hover:text-indigo-700 border border-zinc-200/80 transition"
            >
              <UserPlus className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>グループに参加</span>
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="group inline-flex items-center transition-transform active:scale-95 focus:outline-none"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={`マップ切替：${triggerLabel}`}
      >
        <span className="relative z-10 w-[64px] h-[64px] sm:w-[68px] sm:h-[68px] rounded-full bg-white border-[2.5px] border-[#F38B1C] shadow-[0_4px_14px_rgba(0,0,0,0.14)] flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
          <MyRoomUsersIcon className="w-10 h-10 sm:w-11 sm:h-11" />
          <span
            className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white border-[1.5px] border-[#F38B1C] text-[#F38B1C] flex items-center justify-center shadow-xs"
            aria-hidden="true"
          >
            <SwapArrowsIcon className="w-3.5 h-3.5" />
          </span>
        </span>
        <span className="relative z-0 -ml-5 pl-8 pr-5 py-2.5 rounded-r-full bg-white/95 backdrop-blur-sm shadow-[0_4px_12px_rgba(0,0,0,0.12)] border border-l-0 border-black/[0.04] max-w-[46vw] sm:max-w-[200px]">
          <span className="block truncate text-[15px] sm:text-base font-bold text-zinc-900 leading-tight">
            {triggerLabel}
          </span>
        </span>
      </button>
    </div>
  );
}
