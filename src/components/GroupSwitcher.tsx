"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Link2,
  Loader2,
  Plus,
  Settings2,
  User,
  X,
} from "lucide-react";
import {
  CreateRoomHomeIcon,
  JoinRoomArrowIcon,
  MyRoomUsersIcon,
  SwapArrowsIcon,
} from "@/components/HomeOverlayIcons";
import { DEMO_GROUP_INVITES } from "@/lib/demo-pins";
import {
  buildGroupInviteUrl,
  generateDemoInviteToken,
  isValidInviteToken,
  normalizeInviteTokenInput,
} from "@/lib/group-utils";
import { createClient } from "@/lib/supabase/client";
import type {
  GroupInvitePreview,
  GroupInvitePreviewMember,
  GroupInviteRow,
  GroupWithRole,
  MapScope,
  PinWithProfile,
} from "@/types/database";

const FIXED_INVITE_HOURS = 72;
const FIXED_INVITE_MAX_USES = 10;
const MAX_GROUP_NAME_LENGTH = 12;

type SwitcherView = "closed" | "list" | "create" | "join";
type PreviewStatus = "idle" | "invalid" | "loading" | "ready" | "error";

interface GroupSwitcherProps {
  groups: GroupWithRole[];
  activeScope: MapScope;
  isAuthenticated: boolean;
  isSupabaseReady: boolean;
  userId: string | null;
  demoGroups: GroupWithRole[];
  demoPins: PinWithProfile[];
  publicPinCount: number;
  groupPinCounts: Record<string, number>;
  onSelectScope: (scope: MapScope) => void;
  onGroupCreated: (group: GroupWithRole) => void;
  onGroupJoined: (group: GroupWithRole) => void;
  onOpenDetail: (group: GroupWithRole) => void;
  onRequireAuth: () => void;
}

function isInviteActive(invite: GroupInviteRow): boolean {
  if (invite.revoked_at) return false;
  if (new Date(invite.expires_at).getTime() <= Date.now()) return false;
  if (invite.max_uses !== null && invite.use_count >= invite.max_uses) {
    return false;
  }
  return true;
}

function formatHonorificName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "メンバー";
  if (trimmed.endsWith("さん")) return trimmed;
  return `${trimmed}さん`;
}

function formatMembersSummary(
  members: GroupInvitePreviewMember[] | undefined,
  memberCount: number | undefined,
): string | null {
  const count = memberCount ?? members?.length ?? 0;
  if (count <= 0) return null;
  const firstName = members?.[0]?.name
    ? formatHonorificName(members[0].name)
    : "メンバー";
  if (count === 1) return firstName;
  return `${firstName} ほか${count - 1}人`;
}

function RadioDot({ selected }: { selected: boolean }) {
  return (
    <span
      className={`w-[22px] h-[22px] rounded-full border-[1.75px] flex items-center justify-center shrink-0 transition-colors ${
        selected ? "border-brand-orange bg-white" : "border-brand-yellow bg-white"
      }`}
      aria-hidden="true"
    >
      {selected && (
        <span className="w-[12px] h-[12px] rounded-full bg-brand-orange" />
      )}
    </span>
  );
}

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  const label = count > 99 ? "99+" : String(count);
  return (
    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-brand-yellow text-zinc-900 text-[10px] font-extrabold leading-none shrink-0 -mt-2.5">
      {label}
    </span>
  );
}

export function GroupSwitcher({
  groups,
  activeScope,
  isAuthenticated,
  isSupabaseReady,
  userId,
  demoGroups,
  demoPins,
  publicPinCount,
  groupPinCounts,
  onSelectScope,
  onGroupCreated,
  onGroupJoined,
  onOpenDetail,
  onRequireAuth,
}: GroupSwitcherProps) {
  const [view, setView] = useState<SwitcherView>("closed");
  const [isPlusMenuOpen, setIsPlusMenuOpen] = useState(false);

  // 部屋作成ステート
  const [groupName, setGroupName] = useState("");
  const [createdGroup, setCreatedGroup] = useState<GroupWithRole | null>(null);
  const [createdInvite, setCreatedInvite] = useState<GroupInviteRow | null>(
    null,
  );
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [hasCopiedInvite, setHasCopiedInvite] = useState(false);

  // 部屋参加ステート
  const [joinInput, setJoinInput] = useState("");
  const [previewStatus, setPreviewStatus] = useState<PreviewStatus>("idle");
  const [joinPreview, setJoinPreview] = useState<GroupInvitePreview | null>(
    null,
  );
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const listContainerRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  const activeGroup =
    activeScope.type === "group"
      ? (groups.find((g) => g.id === activeScope.groupId) ?? null)
      : null;

  const isPublicSelected = activeScope.type === "public";
  const isMineSelected = activeScope.type === "mine";

  const triggerLabel = activeGroup
    ? activeGroup.name
    : isMineSelected
      ? "マイルーム"
      : "全世界公開";

  const resetCreateState = () => {
    setGroupName("");
    setCreatedGroup(null);
    setCreatedInvite(null);
    setCreateError(null);
    setIsCreating(false);
    setHasCopiedInvite(false);
  };

  const resetJoinState = () => {
    setJoinInput("");
    setPreviewStatus("idle");
    setJoinPreview(null);
    setPreviewError(null);
    setJoinError(null);
    setIsJoining(false);
  };

  const closeAll = () => {
    setView("closed");
    setIsPlusMenuOpen(false);
    resetCreateState();
    resetJoinState();
  };

  const returnToList = () => {
    resetCreateState();
    resetJoinState();
    setIsPlusMenuOpen(false);
    setView("list");
  };

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // 一覧表示中の外側クリック / Escape キー処理
  useEffect(() => {
    if (view === "closed") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (view === "create" || view === "join") {
          setGroupName("");
          setCreatedGroup(null);
          setCreatedInvite(null);
          setCreateError(null);
          setHasCopiedInvite(false);
          setJoinInput("");
          setPreviewStatus("idle");
          setJoinPreview(null);
          setPreviewError(null);
          setJoinError(null);
          setView("list");
          setIsPlusMenuOpen(false);
        } else if (isPlusMenuOpen) {
          setIsPlusMenuOpen(false);
        } else {
          setView("closed");
        }
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (
        view === "list" &&
        listContainerRef.current &&
        !listContainerRef.current.contains(e.target as Node)
      ) {
        setView("closed");
        setIsPlusMenuOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [isPlusMenuOpen, view]);

  // 招待コード入力時のデバウンスプレビュー取得
  useEffect(() => {
    if (view !== "join") return;

    const trimmed = joinInput.trim();
    if (!trimmed) return;

    const normalized = normalizeInviteTokenInput(trimmed);
    if (!isValidInviteToken(normalized)) return;

    const controller = new AbortController();
    const timerId = window.setTimeout(async () => {
      if (!isSupabaseReady || !userId) {
        const matchedInvite = DEMO_GROUP_INVITES.find(
          (inv) => inv.token === normalized && isInviteActive(inv),
        );
        const matchedGroup = matchedInvite
          ? demoGroups.find((g) => g.id === matchedInvite.group_id)
          : null;

        if (!matchedInvite || !matchedGroup) {
          setJoinPreview(null);
          setPreviewError("有効な招待コードが見つかりませんでした");
          setPreviewStatus("error");
          return;
        }

        const memberMap = new Map<string, GroupInvitePreviewMember>();
        for (const pin of demoPins) {
          if (
            pin.group_ids.includes(matchedGroup.id) &&
            pin.profiles &&
            !memberMap.has(pin.profiles.id)
          ) {
            memberMap.set(pin.profiles.id, {
              id: pin.profiles.id,
              name: pin.profiles.name,
              icon_url: pin.profiles.icon_url,
            });
          }
        }
        const members = Array.from(memberMap.values());
        if (members.length === 0) {
          members.push({
            id: matchedGroup.created_by,
            name: "オーナー",
            icon_url: null,
          });
        }

        setJoinPreview({
          group_name: matchedGroup.name,
          expires_at: matchedInvite.expires_at,
          remaining_uses:
            matchedInvite.max_uses === null
              ? null
              : Math.max(matchedInvite.max_uses - matchedInvite.use_count, 0),
          member_count: members.length,
          members: members.slice(0, 3),
        });
        setPreviewError(null);
        setPreviewStatus("ready");
        return;
      }

      try {
        const res = await fetch("/api/groups/invite-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: normalized }),
          signal: controller.signal,
        });

        const payload = (await res.json().catch(() => null)) as {
          preview?: GroupInvitePreview;
          error?: string;
        } | null;

        if (controller.signal.aborted) return;

        if (!res.ok || !payload?.preview) {
          setJoinPreview(null);
          setPreviewError(
            payload?.error || "有効な招待コードが見つかりませんでした",
          );
          setPreviewStatus("error");
          return;
        }

        setJoinPreview(payload.preview);
        setPreviewError(null);
        setPreviewStatus("ready");
      } catch (err) {
        if (controller.signal.aborted) return;
        setJoinPreview(null);
        setPreviewError(
          err instanceof Error
            ? err.message
            : "招待コードの確認に失敗しました",
        );
        setPreviewStatus("error");
      }
    }, 300);

    return () => {
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [demoGroups, demoPins, isSupabaseReady, joinInput, userId, view]);

  const handleOpenCreate = () => {
    setIsPlusMenuOpen(false);
    if (!isAuthenticated) {
      closeAll();
      onRequireAuth();
      return;
    }
    resetCreateState();
    setView("create");
  };

  const handleOpenJoin = () => {
    setIsPlusMenuOpen(false);
    if (!isAuthenticated) {
      closeAll();
      onRequireAuth();
      return;
    }
    resetJoinState();
    setView("join");
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = groupName.trim();
    if (!trimmed) {
      setCreateError("部屋の名前を入力してください");
      return;
    }
    if (trimmed.length > MAX_GROUP_NAME_LENGTH) {
      setCreateError(
        `部屋の名前は${MAX_GROUP_NAME_LENGTH}文字以内で入力してください`,
      );
      return;
    }

    setIsCreating(true);
    setCreateError(null);

    try {
      if (!isSupabaseReady || !userId) {
        const groupId = `demo-group-${crypto.randomUUID()}`;
        const nowIso = new Date().toISOString();
        const newGroup: GroupWithRole = {
          id: groupId,
          name: trimmed,
          created_by: userId || "demo-user-a",
          created_at: nowIso,
          role: "owner",
        };
        const initialInvite: GroupInviteRow = {
          id: `demo-invite-${crypto.randomUUID()}`,
          group_id: groupId,
          token: generateDemoInviteToken(),
          created_by: userId || "demo-user-a",
          expires_at: new Date(
            Date.now() + FIXED_INVITE_HOURS * 3600 * 1000,
          ).toISOString(),
          max_uses: FIXED_INVITE_MAX_USES,
          use_count: 0,
          revoked_at: null,
          created_at: nowIso,
        };
        onGroupCreated(newGroup);
        setCreatedGroup(newGroup);
        setCreatedInvite(initialInvite);
        return;
      }

      const supabase = createClient();
      const { data: groupData, error: groupErr } = await supabase.rpc(
        "create_group",
        { p_name: trimmed },
      );

      if (groupErr) throw groupErr;
      if (!groupData) throw new Error("部屋を作成できませんでした");

      const newGroup: GroupWithRole = {
        ...groupData,
        role: "owner",
      };

      const { data: inviteData, error: inviteErr } = await supabase.rpc(
        "create_group_invite",
        { p_group_id: newGroup.id },
      );

      if (inviteErr) {
        setCreateError(
          `部屋は作成されましたが、招待コードの発行に失敗しました: ${inviteErr.message}`,
        );
      } else if (inviteData) {
        setCreatedInvite(inviteData);
      }

      onGroupCreated(newGroup);
      setCreatedGroup(newGroup);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "部屋の作成に失敗しました",
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleCopyCreatedInvite = async () => {
    if (!createdInvite) return;
    const url = buildGroupInviteUrl(createdInvite.token);
    try {
      await navigator.clipboard.writeText(url);
      setHasCopiedInvite(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setHasCopiedInvite(false);
      }, 2000);
    } catch {
      setCreateError("クリップボードへのコピーに失敗しました");
    }
  };

  const handleJoinInputChange = (value: string) => {
    setJoinInput(value);
    setJoinError(null);
    const trimmed = value.trim();
    if (!trimmed) {
      setJoinPreview(null);
      setPreviewError(null);
      setPreviewStatus("idle");
      return;
    }
    const normalized = normalizeInviteTokenInput(trimmed);
    if (!isValidInviteToken(normalized)) {
      setJoinPreview(null);
      setPreviewError(null);
      setPreviewStatus("invalid");
      return;
    }
    setPreviewError(null);
    setPreviewStatus("loading");
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeInviteTokenInput(joinInput);
    if (!isValidInviteToken(normalized)) {
      setJoinError("有効な招待URLまたは招待コードを入力してください");
      return;
    }

    setIsJoining(true);
    setJoinError(null);

    try {
      if (!isSupabaseReady || !userId) {
        const matchedInvite = DEMO_GROUP_INVITES.find(
          (inv) => inv.token === normalized && isInviteActive(inv),
        );
        const matched = matchedInvite
          ? demoGroups.find((g) => g.id === matchedInvite.group_id)
          : null;
        if (!matched) {
          throw new Error("有効な招待コードが見つかりませんでした");
        }
        onGroupJoined(matched);
        closeAll();
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("join_group_by_invite", {
        p_token: normalized,
      });

      if (error) throw error;
      if (!data) throw new Error("部屋への参加に失敗しました");

      const joined: GroupWithRole = {
        ...data,
        role: data.created_by === userId ? "owner" : "member",
      };
      onGroupJoined(joined);
      closeAll();
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : "部屋への参加に失敗しました",
      );
    } finally {
      setIsJoining(false);
    }
  };

  const membersSummary = joinPreview
    ? formatMembersSummary(joinPreview.members, joinPreview.member_count)
    : null;

  return (
    <>
      {(view === "closed" || view === "list") && (
        <div ref={listContainerRef} className="fixed bottom-6 left-4 z-30">
          {view === "list" && (
            <div
              className="relative mb-3 w-[252px] sm:w-[272px] max-w-[calc(100vw-2rem)] animate-room-panel-pop"
              role="menu"
              aria-label="表示する世界の切替メニュー"
            >
              {isPlusMenuOpen && (
                <div
                  className="absolute -top-2 right-1 -translate-y-full z-20 w-[192px] rounded-[20px] bg-white/98 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.16)] border border-black/[0.06] py-1.5 px-1.5 animate-room-card-pop"
                  role="menu"
                  aria-label="部屋の追加メニュー"
                >
                  <button
                    type="button"
                    onClick={handleOpenCreate}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-left text-[13px] font-bold text-zinc-900 hover:bg-brand-orange/10 transition"
                    role="menuitem"
                  >
                    <CreateRoomHomeIcon className="w-[22px] h-[22px] text-brand-orange shrink-0" />
                    <span>部屋を作成する</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenJoin}
                    className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-left text-[13px] font-bold text-zinc-900 hover:bg-brand-orange/10 transition"
                    role="menuitem"
                  >
                    <JoinRoomArrowIcon className="w-[22px] h-[22px] text-brand-orange shrink-0" />
                    <span>部屋に参加する</span>
                  </button>
                </div>
              )}

              <div className="relative rounded-[24px] bg-white/98 backdrop-blur-md text-zinc-900 shadow-[0_8px_28px_rgba(0,0,0,0.16)] border border-black/[0.06] pt-3 pb-3.5 pl-4 pr-2">
                <button
                  type="button"
                  onClick={() => setIsPlusMenuOpen((prev) => !prev)}
                  className={`absolute top-2.5 right-2.5 z-10 w-8 h-8 rounded-full flex items-center justify-center text-brand-orange transition hover:bg-brand-orange/10 active:scale-95 ${
                    isPlusMenuOpen ? "bg-brand-orange/10" : ""
                  }`}
                  aria-expanded={isPlusMenuOpen}
                  aria-haspopup="menu"
                  aria-label="部屋を作成または参加"
                  title="部屋を作成・参加"
                >
                  <Plus className="w-6 h-6 stroke-[2.4]" />
                </button>

                <div className="max-h-[268px] overflow-y-auto share-list-scrollbar pr-2 pt-2 space-y-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectScope({ type: "mine" });
                      closeAll();
                    }}
                    className="w-full flex items-center gap-3 py-2.5 pl-1 pr-6 rounded-2xl text-left hover:bg-brand-orange/10 transition"
                    role="menuitemradio"
                    aria-checked={isMineSelected}
                  >
                    <RadioDot selected={isMineSelected} />
                    <span className="text-[15px] font-bold text-zinc-900 truncate">
                      マイルーム
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onSelectScope({ type: "public" });
                      closeAll();
                    }}
                    className="w-full flex items-center gap-3 py-2.5 pl-1 pr-2 rounded-2xl text-left hover:bg-brand-orange/10 transition"
                    role="menuitemradio"
                    aria-checked={isPublicSelected}
                  >
                    <RadioDot selected={isPublicSelected} />
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <span className="text-[15px] font-bold text-zinc-900 truncate">
                        全世界公開
                      </span>
                      <CountBadge count={publicPinCount} />
                    </span>
                  </button>

                  {groups.map((group) => {
                    const isSelected =
                      activeScope.type === "group" &&
                      activeScope.groupId === group.id;
                    const pinCount = groupPinCounts[group.id] ?? 0;

                    return (
                      <div
                        key={group.id}
                        className="flex items-center gap-1 rounded-2xl hover:bg-brand-orange/10 transition"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectScope({
                              type: "group",
                              groupId: group.id,
                            });
                            closeAll();
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 py-2.5 pl-1 pr-1 text-left"
                          role="menuitemradio"
                          aria-checked={isSelected}
                        >
                          <RadioDot selected={isSelected} />
                          <span className="inline-flex items-center gap-1 min-w-0">
                            <span className="text-[15px] font-bold text-zinc-900 truncate">
                              {group.name}
                            </span>
                            <CountBadge count={pinCount} />
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            closeAll();
                            onOpenDetail(group);
                          }}
                          className="p-2 rounded-xl text-zinc-400 hover:text-brand-orange hover:bg-white transition shrink-0"
                          title={`${group.name} の共有・設定`}
                          aria-label={`${group.name} の共有・設定`}
                        >
                          <Settings2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}

                  {!isAuthenticated && (
                    <p className="px-2 pt-2 pb-1 text-[11px] text-zinc-500 leading-relaxed">
                      Googleログインすると、マイルームや部屋の作成・参加が使えます。
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {view === "list" ? (
            <button
              type="button"
              onClick={closeAll}
              className="w-[64px] h-[64px] sm:w-[68px] sm:h-[68px] rounded-full bg-white border-[2.5px] border-brand-orange shadow-[0_4px_14px_rgba(0,0,0,0.14)] text-brand-orange flex items-center justify-center transition hover:scale-105 active:scale-95 focus:outline-none"
              aria-label="切替メニューを閉じる"
              title="閉じる"
            >
              <X className="w-8 h-8 stroke-[2.4]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setIsPlusMenuOpen(false);
                setView("list");
              }}
              className="group inline-flex items-center transition-transform active:scale-95 focus:outline-none"
              aria-expanded={false}
              aria-haspopup="menu"
              aria-label={`マップ切替：${triggerLabel}`}
            >
              <span className="relative z-10 w-[64px] h-[64px] sm:w-[68px] sm:h-[68px] rounded-full bg-white border-[2.5px] border-brand-orange shadow-[0_4px_14px_rgba(0,0,0,0.14)] flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                <MyRoomUsersIcon className="w-10 h-10 sm:w-11 sm:h-11" />
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-white border-[1.5px] border-brand-orange text-brand-orange flex items-center justify-center shadow-xs"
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
          )}
        </div>
      )}

      {view === "create" && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-5 bg-black/10"
          onClick={closeAll}
          role="dialog"
          aria-modal="true"
          aria-label="部屋を作成する"
        >
          <div
            className="relative w-full max-w-[332px] rounded-[24px] bg-white/98 backdrop-blur-md text-zinc-900 shadow-[0_12px_36px_rgba(0,0,0,0.18)] border border-black/[0.06] px-6 pt-7 pb-7 animate-room-card-pop"
            onClick={(e) => e.stopPropagation()}
          >
            {!createdGroup ? (
              <form onSubmit={handleCreateSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="room-name-input"
                    className="block text-[11px] font-bold text-zinc-500 mb-1.5"
                  >
                    部屋の名前
                  </label>
                  <input
                    id="room-name-input"
                    type="text"
                    maxLength={MAX_GROUP_NAME_LENGTH}
                    value={groupName}
                    onChange={(e) => {
                      setGroupName(e.target.value);
                      if (createError) setCreateError(null);
                    }}
                    placeholder="デザ組"
                    className="w-full px-4 py-2.5 rounded-2xl border-[1.5px] border-brand-yellow bg-white text-[15px] font-bold text-zinc-900 placeholder:text-zinc-300 focus:outline-none focus:border-brand-orange transition"
                    autoFocus
                    required
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                    <span>
                      {MAX_GROUP_NAME_LENGTH}文字まで。あとから設定で変えられます。
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {groupName.length}/{MAX_GROUP_NAME_LENGTH}
                    </span>
                  </div>
                </div>

                {createError && (
                  <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                    {createError}
                  </p>
                )}

                <div className="pt-1 flex justify-center">
                  <button
                    type="submit"
                    disabled={isCreating || !groupName.trim()}
                    className="min-w-[132px] inline-flex items-center justify-center gap-1.5 px-7 py-2.5 rounded-full bg-brand-orange text-white text-sm font-bold shadow-lg shadow-brand-orange/30 hover:bg-brand-orange-hover active:scale-95 disabled:opacity-50 transition"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>作成中...</span>
                      </>
                    ) : (
                      <span>作成</span>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <h2 className="text-[22px] font-extrabold text-brand-orange leading-tight break-words">
                  {createdGroup.name}
                </h2>

                {createdInvite && (
                  <div>
                    <span className="block text-[11px] font-bold text-zinc-500 mb-1.5">
                      招待コード（{FIXED_INVITE_HOURS}時間/最大
                      {FIXED_INVITE_MAX_USES}回）
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0 px-3.5 py-2.5 rounded-2xl border-[1.5px] border-brand-yellow bg-white text-xs font-mono text-zinc-700 truncate select-all">
                        {buildGroupInviteUrl(createdInvite.token)}
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyCreatedInvite}
                        className="w-10 h-10 rounded-full flex items-center justify-center text-brand-orange hover:bg-brand-orange/10 active:scale-95 transition shrink-0"
                        aria-label="招待URLをコピー"
                        title="招待URLをコピー"
                      >
                        {hasCopiedInvite ? (
                          <Check className="w-5 h-5 stroke-[2.5]" />
                        ) : (
                          <Link2 className="w-5 h-5 stroke-[2.2]" />
                        )}
                      </button>
                    </div>
                    {hasCopiedInvite && (
                      <p className="mt-1.5 text-[11px] font-bold text-brand-orange">
                        招待URLをコピーしました
                      </p>
                    )}
                  </div>
                )}

                {createError && (
                  <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                    {createError}
                  </p>
                )}

                <p className="text-[11px] text-zinc-500 text-center pt-1">
                  部屋を作成して移動しました
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={returnToList}
              className="absolute -bottom-3 -left-3 w-10 h-10 rounded-full bg-white border-[2px] border-brand-orange shadow-[0_4px_12px_rgba(0,0,0,0.14)] text-brand-orange flex items-center justify-center transition hover:scale-105 active:scale-95"
              aria-label="一覧に戻る"
              title="一覧に戻る"
            >
              <X className="w-5 h-5 stroke-[2.4]" />
            </button>
          </div>
        </div>
      )}

      {view === "join" && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-5 bg-black/10"
          onClick={closeAll}
          role="dialog"
          aria-modal="true"
          aria-label="部屋に参加する"
        >
          <div
            className="relative w-full max-w-[332px] rounded-[24px] bg-white/98 backdrop-blur-md text-zinc-900 shadow-[0_12px_36px_rgba(0,0,0,0.18)] border border-black/[0.06] px-6 pt-6 pb-6 animate-room-card-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleJoinSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="room-invite-input"
                  className="block text-[11px] font-bold text-zinc-500 mb-0.5"
                >
                  招待コード
                </label>
                <p className="text-[11px] text-zinc-400 mb-2">
                  招待URL・コードを入力すると部屋が表示されます
                </p>
                <input
                  id="room-invite-input"
                  type="text"
                  value={joinInput}
                  onChange={(e) => handleJoinInputChange(e.target.value)}
                  placeholder="https://.../join/..."
                  className="w-full px-3.5 py-2.5 rounded-2xl border-[1.5px] border-brand-yellow bg-white text-xs font-mono text-zinc-800 placeholder:text-zinc-300 focus:outline-none focus:border-brand-orange transition"
                  autoFocus
                  required
                />
                {previewStatus === "invalid" && (
                  <p className="mt-1.5 text-[11px] text-zinc-400">
                    有効な招待URLまたはコードを入力してください
                  </p>
                )}
              </div>

              {(previewStatus === "loading" ||
                previewStatus === "error" ||
                (previewStatus === "ready" && joinPreview)) && (
                <div className="rounded-2xl border-[1.5px] border-brand-yellow/85 bg-white px-4 py-3.5 flex flex-col justify-center">
                  {previewStatus === "loading" && (
                    <div className="py-2 flex items-center justify-center gap-2 text-xs text-zinc-500">
                      <Loader2 className="w-4 h-4 animate-spin text-brand-orange" />
                      <span>部屋を確認しています...</span>
                    </div>
                  )}

                  {previewStatus === "error" && (
                    <p className="py-1 text-xs font-medium text-red-600 text-center leading-relaxed">
                      {previewError ||
                        "有効な招待コードが見つかりませんでした"}
                    </p>
                  )}

                  {previewStatus === "ready" && joinPreview && (
                    <div className="space-y-2.5">
                      <div>
                        <p className="text-[10px] font-bold text-zinc-400">
                          この部屋に参加します
                        </p>
                        <p className="mt-0.5 text-[20px] font-extrabold text-brand-orange leading-tight truncate">
                          {joinPreview.group_name}
                        </p>
                      </div>

                      {(joinPreview.members?.length || membersSummary) && (
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center -space-x-2">
                            {(joinPreview.members ?? [])
                              .slice(0, 3)
                              .map((m) => (
                                <span
                                  key={m.id}
                                  className="w-7 h-7 rounded-full border-2 border-white bg-brand-orange/15 text-brand-orange shadow-xs overflow-hidden flex items-center justify-center shrink-0"
                                  title={m.name}
                                >
                                  {m.icon_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={m.icon_url}
                                      alt={m.name}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : m.name.trim() ? (
                                    <span className="text-[11px] font-extrabold">
                                      {m.name.trim()[0].toUpperCase()}
                                    </span>
                                  ) : (
                                    <User className="w-3.5 h-3.5" />
                                  )}
                                </span>
                              ))}
                          </div>
                          {membersSummary && (
                            <span className="text-[11px] font-medium text-zinc-500 truncate">
                              {membersSummary}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {joinError && (
                <p className="text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {joinError}
                </p>
              )}

              <div className="flex justify-center">
                <button
                  type="submit"
                  disabled={
                    isJoining ||
                    !joinInput.trim() ||
                    previewStatus === "loading" ||
                    previewStatus === "invalid" ||
                    previewStatus === "error"
                  }
                  className="min-w-[144px] inline-flex items-center justify-center gap-1.5 px-7 py-2.5 rounded-full bg-brand-orange text-white text-sm font-bold shadow-lg shadow-brand-orange/30 hover:bg-brand-orange-hover active:scale-95 disabled:opacity-50 transition"
                >
                  {isJoining ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>参加中...</span>
                    </>
                  ) : (
                    <span>参加する</span>
                  )}
                </button>
              </div>
            </form>

            <button
              type="button"
              onClick={returnToList}
              className="absolute -bottom-3 -left-3 w-10 h-10 rounded-full bg-white border-[2px] border-brand-orange shadow-[0_4px_12px_rgba(0,0,0,0.14)] text-brand-orange flex items-center justify-center transition hover:scale-105 active:scale-95"
              aria-label="一覧に戻る"
              title="一覧に戻る"
            >
              <X className="w-5 h-5 stroke-[2.4]" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
