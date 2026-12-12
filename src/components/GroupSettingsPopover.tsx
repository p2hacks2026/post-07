"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Link2, Loader2, Plus, User, X } from "lucide-react";
import { CustomScrollArea } from "@/components/CustomScrollArea";
import { SettingsGearIcon } from "@/components/HomeOverlayIcons";
import { DEMO_GROUP_INVITES } from "@/lib/demo-pins";
import {
  getResolvedAvatarUrl,
  resolveAvatarUrls,
} from "@/lib/avatar-storage";
import {
  buildGroupInviteUrl,
  generateDemoInviteToken,
} from "@/lib/group-utils";
import { createClient } from "@/lib/supabase/client";
import type {
  GroupInviteRow,
  GroupMemberWithProfile,
  GroupWithRole,
  PinWithProfile,
  ProfileRow,
} from "@/types/database";

const FIXED_INVITE_HOURS = 72;
const FIXED_INVITE_MAX_USES = 10;
const MAX_GROUP_NAME_LENGTH = 12;

interface GroupSettingsPopoverProps {
  group: GroupWithRole;
  isOpen: boolean;
  isSupabaseReady: boolean;
  userId: string | null;
  demoPins: PinWithProfile[];
  onOpenChange: (open: boolean) => void;
  onGroupRenamed: (updated: GroupWithRole) => void;
}

function isInviteActive(invite: GroupInviteRow): boolean {
  if (invite.revoked_at) return false;
  if (new Date(invite.expires_at).getTime() <= Date.now()) return false;
  if (invite.max_uses !== null && invite.use_count >= invite.max_uses) {
    return false;
  }
  return true;
}

function buildDemoMembers(
  group: GroupWithRole,
  demoPins: PinWithProfile[],
): GroupMemberWithProfile[] {
  const memberMap = new Map<string, GroupMemberWithProfile>();

  for (const pin of demoPins) {
    if (
      pin.group_ids.includes(group.id) &&
      pin.profiles &&
      !memberMap.has(pin.profiles.id)
    ) {
      memberMap.set(pin.profiles.id, {
        group_id: group.id,
        user_id: pin.profiles.id,
        role: pin.profiles.id === group.created_by ? "owner" : "member",
        joined_at: group.created_at,
        profiles: {
          id: pin.profiles.id,
          name: pin.profiles.name,
          icon_url: pin.profiles.icon_url,
        },
      });
    }
  }

  if (memberMap.size === 0) {
    memberMap.set(group.created_by, {
      group_id: group.id,
      user_id: group.created_by,
      role: "owner",
      joined_at: group.created_at,
      profiles: {
        id: group.created_by,
        name: "オーナー",
        icon_url: null,
      },
    });
  }

  return Array.from(memberMap.values());
}

function EditPencilIcon({ className = "w-5 h-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16.86 3.49a2.1 2.1 0 0 1 2.97 0l.68.68a2.1 2.1 0 0 1 0 2.97l-9.9 9.9-4.18 1.07a.65.65 0 0 1-.79-.79l1.07-4.18 10.15-9.65Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function GroupSettingsPopover({
  group,
  isOpen,
  isSupabaseReady,
  userId,
  demoPins,
  onOpenChange,
  onGroupRenamed,
}: GroupSettingsPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onOpenChange(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onOpenChange(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onOpenChange]);

  return (
    <div
      ref={containerRef}
      className="relative w-[52px] h-[52px] sm:w-14 sm:h-14 flex items-center justify-center"
    >
      <button
        type="button"
        onClick={() => onOpenChange(!isOpen)}
        className={`relative z-20 w-full h-full rounded-full bg-white border-2 flex items-center justify-center transition-all duration-200 hover:scale-105 active:scale-95 focus:outline-none ${
          isOpen
            ? "border-brand-orange shadow-[0_3px_10px_rgba(0,0,0,0.18)] text-brand-orange"
            : "border-brand-yellow shadow-[0_4px_12px_rgba(0,0,0,0.10)] text-brand-yellow"
        }`}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={isOpen ? "設定を閉じる" : `${group.name} の設定を開く`}
        title={isOpen ? "閉じる" : `${group.name} の設定`}
      >
        <span
          className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
            isOpen
              ? "opacity-0 rotate-90 scale-75"
              : "opacity-100 rotate-0 scale-100"
          }`}
          aria-hidden={isOpen}
        >
          <SettingsGearIcon className="w-7 h-7 sm:w-8 sm:h-8" />
        </span>
        <span
          className={`absolute inset-0 flex items-center justify-center transition-all duration-200 ${
            isOpen
              ? "opacity-100 rotate-0 scale-100"
              : "opacity-0 -rotate-90 scale-75"
          }`}
          aria-hidden={!isOpen}
        >
          <X className="w-6 h-6 sm:w-7 sm:h-7 stroke-[2.6]" />
        </span>
      </button>

      {isOpen && (
        <GroupSettingsCard
          key={group.id}
          group={group}
          isSupabaseReady={isSupabaseReady}
          userId={userId}
          demoPins={demoPins}
          onGroupRenamed={onGroupRenamed}
        />
      )}
    </div>
  );
}

interface GroupSettingsCardProps {
  group: GroupWithRole;
  isSupabaseReady: boolean;
  userId: string | null;
  demoPins: PinWithProfile[];
  onGroupRenamed: (updated: GroupWithRole) => void;
}

function GroupSettingsCard({
  group,
  isSupabaseReady,
  userId,
  demoPins,
  onGroupRenamed,
}: GroupSettingsCardProps) {
  const isOwner = group.role === "owner";
  const isDemoMode =
    !isSupabaseReady || !userId || group.id.startsWith("demo-");

  const [isEditingName, setIsEditingName] = useState(false);
  const [editingName, setEditingName] = useState(group.name);
  const [isRenaming, setIsRenaming] = useState(false);

  const [members, setMembers] = useState<GroupMemberWithProfile[]>(() =>
    isDemoMode ? buildDemoMembers(group, demoPins) : [],
  );
  const [invites, setInvites] = useState<GroupInviteRow[]>(() =>
    isDemoMode && isOwner
      ? DEMO_GROUP_INVITES.filter(
          (inv) => inv.group_id === group.id && isInviteActive(inv),
        )
      : [],
  );
  const [isLoading, setIsLoading] = useState(!isDemoMode);
  const [isIssuingInvite, setIsIssuingInvite] = useState(false);
  const [hasCopiedInvite, setHasCopiedInvite] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isDemoMode) return;

    let cancelled = false;

    const loadDetail = async () => {
      try {
        const supabase = createClient();
        const memberPromise = supabase
          .from("group_members")
          .select(
            "group_id, user_id, role, joined_at, profiles(id, name, icon_url)",
          )
          .eq("group_id", group.id)
          .order("joined_at", { ascending: true });

        const invitePromise = isOwner
          ? supabase
              .from("group_invites")
              .select("*")
              .eq("group_id", group.id)
              .is("revoked_at", null)
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [] as GroupInviteRow[], error: null });

        const [memberRes, inviteRes] = await Promise.all([
          memberPromise,
          invitePromise,
        ]);

        if (cancelled) return;
        if (memberRes.error) throw memberRes.error;
        if (inviteRes.error) throw inviteRes.error;

        type RawMember = {
          group_id: string;
          user_id: string;
          role: "owner" | "member";
          joined_at: string;
          profiles:
            | Pick<ProfileRow, "id" | "name" | "icon_url">
            | Pick<ProfileRow, "id" | "name" | "icon_url">[]
            | null;
        };

        const rawMembers = (memberRes.data ?? []) as unknown as RawMember[];
        const normalizedMembers = rawMembers.map((m) => ({
          group_id: m.group_id,
          user_id: m.user_id,
          role: m.role,
          joined_at: m.joined_at,
          profiles: Array.isArray(m.profiles)
            ? (m.profiles[0] ?? null)
            : m.profiles,
        }));

        const avatarUrlMap = await resolveAvatarUrls(
          supabase,
          normalizedMembers.map((m) => m.profiles?.icon_url),
        );

        if (cancelled) return;

        setMembers(
          normalizedMembers.map((m) => ({
            ...m,
            profiles: m.profiles
              ? {
                  ...m.profiles,
                  icon_url: getResolvedAvatarUrl(
                    m.profiles.icon_url,
                    avatarUrlMap,
                  ),
                }
              : null,
          })),
        );

        const rawInvites = (inviteRes.data ?? []) as GroupInviteRow[];
        setInvites(rawInvites.filter(isInviteActive));
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "グループ情報の読み込みに失敗しました",
        );
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadDetail();

    return () => {
      cancelled = true;
    };
  }, [group.id, isDemoMode, isOwner]);

  const activeInvite = invites.find(isInviteActive) ?? null;

  const startEditingName = () => {
    if (!isOwner) return;
    setEditingName(group.name);
    setErrorMsg(null);
    setIsEditingName(true);
  };

  const cancelEditingName = () => {
    setEditingName(group.name);
    setErrorMsg(null);
    setIsEditingName(false);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || isRenaming) return;

    const trimmed = editingName.trim();
    if (!trimmed) {
      setErrorMsg("グループ名を入力してください");
      return;
    }
    if (trimmed.length > MAX_GROUP_NAME_LENGTH) {
      setErrorMsg(
        `グループ名は${MAX_GROUP_NAME_LENGTH}文字以内で入力してください`,
      );
      return;
    }
    if (trimmed === group.name) {
      setIsEditingName(false);
      return;
    }

    setIsRenaming(true);
    setErrorMsg(null);

    try {
      if (isDemoMode) {
        onGroupRenamed({ ...group, name: trimmed });
        setIsEditingName(false);
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("rename_group", {
        p_group_id: group.id,
        p_name: trimmed,
      });

      if (error) throw error;

      onGroupRenamed({
        ...group,
        name: data?.name ?? trimmed,
      });
      setIsEditingName(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "グループ名の変更に失敗しました",
      );
    } finally {
      setIsRenaming(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!activeInvite) return;
    const url = buildGroupInviteUrl(activeInvite.token);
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
      setErrorMsg("クリップボードへのコピーに失敗しました");
    }
  };

  const handleIssueInvite = async () => {
    if (!isOwner || isIssuingInvite) return;
    setIsIssuingInvite(true);
    setErrorMsg(null);

    try {
      if (isDemoMode) {
        const demoInvite: GroupInviteRow = {
          id: `demo-invite-${crypto.randomUUID()}`,
          group_id: group.id,
          token: generateDemoInviteToken(),
          created_by: userId || "demo-user-a",
          expires_at: new Date(
            Date.now() + FIXED_INVITE_HOURS * 3600 * 1000,
          ).toISOString(),
          max_uses: FIXED_INVITE_MAX_USES,
          use_count: 0,
          revoked_at: null,
          created_at: new Date().toISOString(),
        };
        setInvites([demoInvite]);
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("create_group_invite", {
        p_group_id: group.id,
      });

      if (error) throw error;
      if (data) {
        setInvites([data]);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "招待コードの発行に失敗しました",
      );
    } finally {
      setIsIssuingInvite(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label={`${group.name} の設定`}
      className="absolute z-10 top-[26px] sm:top-[28px] right-[18px] sm:right-[20px] w-[min(calc(100vw-48px),317px)] rounded-[28px] bg-white/98 backdrop-blur-md text-zinc-900 shadow-[0_8px_28px_rgba(0,0,0,0.16)] border border-black/[0.04] pl-[37px] pr-[20px] pt-[28px] pb-[28px] max-h-[calc(100dvh-13.5rem)] overflow-y-auto no-scrollbar animate-settings-panel-pop"
    >
      <div className="space-y-[13px]">
        {/* 1. グループ名 */}
        <div className="pr-[16px]">
          {isEditingName ? (
            <form
              onSubmit={handleRenameSubmit}
              className="flex items-center gap-1.5 h-[43px] px-4 rounded-full border-2 border-brand-orange bg-white transition-colors"
            >
              <input
                type="text"
                maxLength={MAX_GROUP_NAME_LENGTH}
                value={editingName}
                onChange={(e) => {
                  setEditingName(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    cancelEditingName();
                  }
                }}
                className="flex-1 min-w-0 bg-transparent text-[16px] font-bold text-zinc-900 focus:outline-none"
                aria-label="グループ名"
                autoFocus
                required
              />
              <button
                type="submit"
                disabled={isRenaming || !editingName.trim()}
                className="w-7 h-7 rounded-full flex items-center justify-center text-brand-orange hover:bg-brand-orange/10 disabled:opacity-40 transition shrink-0"
                aria-label="グループ名を保存"
                title="保存"
              >
                {isRenaming ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Check className="w-4 h-4 stroke-[2.6]" />
                )}
              </button>
              <button
                type="button"
                onClick={cancelEditingName}
                disabled={isRenaming}
                className="w-7 h-7 rounded-full flex items-center justify-center text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 disabled:opacity-40 transition shrink-0"
                aria-label="キャンセル"
                title="キャンセル"
              >
                <X className="w-4 h-4 stroke-[2.4]" />
              </button>
            </form>
          ) : (
            <div className="flex items-center gap-2 h-[43px] px-4 rounded-full border-2 border-brand-yellow bg-white">
              <span className="flex-1 min-w-0 text-[17px] font-bold text-zinc-900 truncate">
                {group.name}
              </span>
              {isOwner && (
                <button
                  type="button"
                  onClick={startEditingName}
                  className="w-7 h-7 -mr-1 rounded-full flex items-center justify-center text-brand-orange hover:bg-brand-orange/10 active:scale-95 transition shrink-0"
                  aria-label="グループ名を変更"
                  title="グループ名を変更"
                >
                  <EditPencilIcon className="w-[18px] h-[18px]" />
                </button>
              )}
            </div>
          )}
          {isEditingName && (
            <div className="mt-1 flex items-center justify-between px-2 text-[10px] text-zinc-400">
              <span>{MAX_GROUP_NAME_LENGTH}文字まで</span>
              <span className="tabular-nums">
                {editingName.length}/{MAX_GROUP_NAME_LENGTH}
              </span>
            </div>
          )}
        </div>

        {errorMsg && (
          <p className="mr-[16px] text-xs font-medium text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {errorMsg}
          </p>
        )}

        {/* 2. メンバー */}
        <div className="pr-[16px]">
          <p className="text-[11px] font-bold text-zinc-900 leading-[16px] mb-[5px] pl-1">
            メンバー
          </p>
          <div className="rounded-[18px] border-2 border-brand-yellow bg-white h-[147px] px-2.5 py-1.5 flex flex-col">
            {isLoading ? (
              <div className="flex-1 flex items-center justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-brand-orange" />
              </div>
            ) : members.length === 0 ? (
              <p className="flex-1 flex items-center justify-center text-xs text-zinc-400">
                メンバーがいません
              </p>
            ) : (
              <CustomScrollArea
                className="flex-1 min-h-0 flex flex-col"
                scrollClassName="flex-1 min-h-0 pr-3.5"
                trackInsetClassName="top-1.5 bottom-1.5 right-0"
              >
                <ul>
                  {members.map((member) => {
                    const memberName =
                      member.profiles?.name || "フィールドワーカー";
                    return (
                      <li
                        key={member.user_id}
                        className="group flex items-center gap-2.5 min-h-[33px]"
                      >
                        <span className="w-[28px] h-[28px] rounded-full border-[1.5px] border-brand-yellow bg-white overflow-hidden flex items-center justify-center shrink-0">
                          {member.profiles?.icon_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={member.profiles.icon_url}
                              alt={memberName}
                              className="w-full h-full object-cover"
                            />
                          ) : memberName.trim() ? (
                            <span className="text-[11px] font-extrabold text-brand-orange">
                              {memberName.trim()[0].toUpperCase()}
                            </span>
                          ) : (
                            <User className="w-3.5 h-3.5 text-brand-yellow" />
                          )}
                        </span>
                        <span className="flex-1 min-w-0 py-[6px] border-b border-brand-yellow/45 group-last:border-b-0 text-[14px] font-bold text-zinc-900 leading-tight truncate">
                          {memberName}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </CustomScrollArea>
            )}
          </div>
        </div>

        {/* 3. 招待コード */}
        <div>
          <p className="text-[11px] font-bold text-zinc-900 leading-[16px] mb-[5px] pl-1">
            招待コード({FIXED_INVITE_HOURS}時間/最大{FIXED_INVITE_MAX_USES}回)
          </p>
          {isOwner ? (
            isLoading ? (
              <div className="flex items-center gap-[12px]">
                <div className="flex-1 min-w-0 h-[43px] px-3.5 rounded-full border-2 border-brand-yellow bg-white flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin text-brand-orange" />
                </div>
                <span
                  className="w-[33px] h-[33px] rounded-full bg-brand-orange/50 text-white flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <Link2 className="w-[17px] h-[17px] -rotate-45 stroke-[2.5]" />
                </span>
              </div>
            ) : activeInvite ? (
              <div>
                <div className="flex items-center gap-[12px]">
                  <div className="flex-1 min-w-0 h-[43px] px-3.5 rounded-full border-2 border-brand-yellow bg-white flex items-center">
                    <span className="text-[13px] font-medium text-zinc-900 truncate select-all">
                      {buildGroupInviteUrl(activeInvite.token)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="w-[33px] h-[33px] rounded-full bg-brand-orange text-white flex items-center justify-center shadow-md shadow-brand-orange/30 hover:bg-brand-orange-hover active:scale-95 transition shrink-0"
                    aria-label="招待URLをコピー"
                    title="招待URLをコピー"
                  >
                    {hasCopiedInvite ? (
                      <Check className="w-[17px] h-[17px] stroke-[2.8]" />
                    ) : (
                      <Link2 className="w-[17px] h-[17px] -rotate-45 stroke-[2.5]" />
                    )}
                  </button>
                </div>
                {hasCopiedInvite && (
                  <p className="mt-1.5 pl-1 text-[11px] font-bold text-brand-orange">
                    招待URLをコピーしました
                  </p>
                )}
              </div>
            ) : (
              <div className="pr-[16px]">
                <button
                  type="button"
                  onClick={handleIssueInvite}
                  disabled={isIssuingInvite}
                  className="w-full h-[43px] px-4 rounded-full bg-brand-orange text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-md shadow-brand-orange/30 hover:bg-brand-orange-hover active:scale-98 disabled:opacity-50 transition"
                >
                  {isIssuingInvite ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>発行中...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                      <span>招待コードを発行する</span>
                    </>
                  )}
                </button>
              </div>
            )
          ) : (
            <div className="pr-[16px]">
              <div className="h-[43px] px-3.5 rounded-full border-2 border-brand-yellow bg-white flex items-center">
                <span className="text-xs text-zinc-400">
                  作成者のみ確認できます
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
