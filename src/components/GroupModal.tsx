"use client";

import React, { useEffect, useState } from "react";
import {
  Ban,
  Check,
  Clock,
  Link as LinkIcon,
  Loader2,
  LogOut,
  Plus,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { DEMO_GROUP_INVITES } from "@/lib/demo-pins";
import {
  buildGroupInviteUrl,
  formatInviteExpiry,
  generateDemoInviteToken,
  isValidInviteToken,
  normalizeInviteTokenInput,
} from "@/lib/group-utils";
import { createClient } from "@/lib/supabase/client";
import type {
  GroupInviteRow,
  GroupMemberWithProfile,
  GroupWithRole,
  ProfileRow,
} from "@/types/database";

export type GroupModalMode = "create" | "join" | "detail";

interface GroupModalProps {
  isOpen: boolean;
  mode: GroupModalMode;
  targetGroup: GroupWithRole | null;
  isSupabaseReady: boolean;
  userId: string | null;
  demoGroups: GroupWithRole[];
  onClose: () => void;
  onGroupCreated: (group: GroupWithRole) => void;
  onGroupJoined: (group: GroupWithRole) => void;
  onGroupLeft: (groupId: string) => void;
  onGroupDeleted: (groupId: string) => void;
  onSelectGroup: (groupId: string | null) => void;
}

const EXPIRY_OPTIONS = [
  { label: "1時間", hours: 1 },
  { label: "24時間", hours: 24 },
  { label: "72時間", hours: 72 },
  { label: "7日間", hours: 168 },
] as const;

const MAX_USES_OPTIONS = [
  { label: "1回", value: 1 },
  { label: "10回", value: 10 },
  { label: "30回", value: 30 },
  { label: "無制限", value: null },
] as const;

function isInviteActive(invite: GroupInviteRow): boolean {
  if (invite.revoked_at) return false;
  if (new Date(invite.expires_at).getTime() <= Date.now()) return false;
  if (invite.max_uses !== null && invite.use_count >= invite.max_uses) {
    return false;
  }
  return true;
}

export function GroupModal(props: GroupModalProps) {
  if (!props.isOpen) return null;
  return (
    <GroupModalBody
      key={`${props.mode}-${props.targetGroup?.id ?? "none"}`}
      {...props}
    />
  );
}

function GroupModalBody({
  mode,
  targetGroup,
  isSupabaseReady,
  userId,
  demoGroups,
  onClose,
  onGroupCreated,
  onGroupJoined,
  onGroupLeft,
  onGroupDeleted,
  onSelectGroup,
}: GroupModalProps) {
  const [groupName, setGroupName] = useState("");
  const [joinInput, setJoinInput] = useState("");
  const [createdGroup, setCreatedGroup] = useState<GroupWithRole | null>(null);
  const [createdInvite, setCreatedInvite] = useState<GroupInviteRow | null>(
    null,
  );
  const [invites, setInvites] = useState<GroupInviteRow[]>(() =>
    mode === "detail" &&
    targetGroup &&
    (!isSupabaseReady || !userId || targetGroup.id.startsWith("demo-")) &&
    targetGroup.role === "owner"
      ? DEMO_GROUP_INVITES.filter(
          (inv) => inv.group_id === targetGroup.id && isInviteActive(inv),
        )
      : [],
  );
  const [members, setMembers] = useState<GroupMemberWithProfile[]>(() =>
    mode === "detail" &&
    targetGroup &&
    (!isSupabaseReady || !userId || targetGroup.id.startsWith("demo-"))
      ? [
          {
            group_id: targetGroup.id,
            user_id: targetGroup.created_by,
            role: "owner",
            joined_at: targetGroup.created_at,
            profiles: {
              id: targetGroup.created_by,
              name: "オーナー (デモ)",
              icon_url: null,
            },
          },
        ]
      : [],
  );
  const [isDetailLoading, setIsDetailLoading] = useState(
    () =>
      mode === "detail" &&
      Boolean(targetGroup) &&
      isSupabaseReady &&
      Boolean(userId) &&
      !targetGroup?.id.startsWith("demo-"),
  );

  const [newInviteHours, setNewInviteHours] = useState<number>(24);
  const [newInviteMaxUses, setNewInviteMaxUses] = useState<number | null>(30);
  const [isIssuingInvite, setIsIssuingInvite] = useState(false);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);

  const [confirmKickUserId, setConfirmKickUserId] = useState<string | null>(
    null,
  );
  const [kickingUserId, setKickingUserId] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<"leave" | "delete" | null>(
    null,
  );

  const displayGroup = mode === "detail" ? targetGroup : createdGroup;
  const isOwner = displayGroup?.role === "owner";

  useEffect(() => {
    if (
      mode !== "detail" ||
      !targetGroup ||
      !isSupabaseReady ||
      !userId ||
      targetGroup.id.startsWith("demo-")
    ) {
      return;
    }

    let cancelled = false;

    const loadDetailData = async () => {
      try {
        const supabase = createClient();
        const memberPromise = supabase
          .from("group_members")
          .select(
            "group_id, user_id, role, joined_at, profiles(id, name, icon_url)",
          )
          .eq("group_id", targetGroup.id)
          .order("joined_at", { ascending: true });

        const invitePromise =
          targetGroup.role === "owner"
            ? supabase
                .from("group_invites")
                .select("*")
                .eq("group_id", targetGroup.id)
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
        setMembers(
          rawMembers.map((m) => ({
            group_id: m.group_id,
            user_id: m.user_id,
            role: m.role,
            joined_at: m.joined_at,
            profiles: Array.isArray(m.profiles)
              ? (m.profiles[0] ?? null)
              : m.profiles,
          })),
        );

        const rawInvites = (inviteRes.data ?? []) as GroupInviteRow[];
        setInvites(rawInvites.filter(isInviteActive));
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "グループ詳細情報の読み込みに失敗しました",
        );
      } finally {
        if (!cancelled) {
          setIsDetailLoading(false);
        }
      }
    };

    void loadDetailData();

    return () => {
      cancelled = true;
    };
  }, [isSupabaseReady, mode, targetGroup, userId]);

  const copyInviteUrl = async (invite: GroupInviteRow) => {
    const url = buildGroupInviteUrl(invite.token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(invite.id);
      setTimeout(() => {
        setCopiedInviteId((prev) => (prev === invite.id ? null : prev));
      }, 2000);
    } catch {
      setErrorMsg("クリップボードへのコピーに失敗しました");
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = groupName.trim();
    if (!trimmed) {
      setErrorMsg("グループ名を入力してください");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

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
          expires_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
          max_uses: 30,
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
        {
          p_name: trimmed,
        },
      );

      if (groupErr) throw groupErr;
      if (!groupData) throw new Error("グループを作成できませんでした");

      const newGroup: GroupWithRole = {
        ...groupData,
        role: "owner",
      };

      const { data: inviteData, error: inviteErr } = await supabase.rpc(
        "create_group_invite",
        {
          p_group_id: newGroup.id,
          p_expires_in_hours: 24,
          p_max_uses: 30,
        },
      );

      if (inviteErr) {
        setErrorMsg(
          `グループは作成されましたが、初期招待リンクの発行に失敗しました: ${inviteErr.message}`,
        );
      } else if (inviteData) {
        setCreatedInvite(inviteData);
      }

      onGroupCreated(newGroup);
      setCreatedGroup(newGroup);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "グループの作成に失敗しました",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeInviteTokenInput(joinInput);
    if (!isValidInviteToken(normalized)) {
      setErrorMsg("有効な招待URLまたは招待トークンを入力してください");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (!isSupabaseReady || !userId) {
        const matchedInvite = DEMO_GROUP_INVITES.find(
          (inv) => inv.token === normalized && isInviteActive(inv),
        );
        const matched = matchedInvite
          ? demoGroups.find((g) => g.id === matchedInvite.group_id)
          : null;
        if (!matched) {
          throw new Error("有効な招待リンクが見つかりませんでした");
        }
        onGroupJoined(matched);
        onClose();
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("join_group_by_invite", {
        p_token: normalized,
      });

      if (error) throw error;
      if (!data) throw new Error("グループへの参加に失敗しました");

      const joined: GroupWithRole = {
        ...data,
        role: data.created_by === userId ? "owner" : "member",
      };
      onGroupJoined(joined);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "グループへの参加に失敗しました",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleIssueInvite = async () => {
    if (!displayGroup || !isOwner) return;
    setIsIssuingInvite(true);
    setErrorMsg(null);

    try {
      if (!isSupabaseReady || !userId || displayGroup.id.startsWith("demo-")) {
        const demoInvite: GroupInviteRow = {
          id: `demo-invite-${crypto.randomUUID()}`,
          group_id: displayGroup.id,
          token: generateDemoInviteToken(),
          created_by: userId || "demo-user-a",
          expires_at: new Date(
            Date.now() + newInviteHours * 3600 * 1000,
          ).toISOString(),
          max_uses: newInviteMaxUses,
          use_count: 0,
          revoked_at: null,
          created_at: new Date().toISOString(),
        };
        setInvites((prev) => [demoInvite, ...prev]);
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("create_group_invite", {
        p_group_id: displayGroup.id,
        p_expires_in_hours: newInviteHours,
        p_max_uses: newInviteMaxUses,
      });

      if (error) throw error;
      if (data) {
        setInvites((prev) => [data, ...prev]);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "招待リンクの発行に失敗しました",
      );
    } finally {
      setIsIssuingInvite(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!displayGroup || !isOwner) return;
    setRevokingInviteId(inviteId);
    setErrorMsg(null);

    try {
      if (isSupabaseReady && userId && !displayGroup.id.startsWith("demo-")) {
        const supabase = createClient();
        const { error } = await supabase.rpc("revoke_group_invite", {
          p_invite_id: inviteId,
        });
        if (error) throw error;
      }
      setInvites((prev) => prev.filter((inv) => inv.id !== inviteId));
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "招待リンクの失効に失敗しました",
      );
    } finally {
      setRevokingInviteId(null);
    }
  };

  const handleKickMember = async (targetUserId: string) => {
    if (!displayGroup || !isOwner) return;
    setKickingUserId(targetUserId);
    setErrorMsg(null);

    try {
      if (isSupabaseReady && userId && !displayGroup.id.startsWith("demo-")) {
        const supabase = createClient();
        const { error } = await supabase.rpc("remove_group_member", {
          p_group_id: displayGroup.id,
          p_target_user_id: targetUserId,
        });
        if (error) throw error;
      }
      setMembers((prev) => prev.filter((m) => m.user_id !== targetUserId));
      setConfirmKickUserId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "メンバーの退出処理に失敗しました",
      );
    } finally {
      setKickingUserId(null);
    }
  };

  const handleLeaveGroup = async () => {
    if (!displayGroup) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (isSupabaseReady && userId && !displayGroup.id.startsWith("demo-")) {
        const supabase = createClient();
        const { error } = await supabase
          .from("group_members")
          .delete()
          .eq("group_id", displayGroup.id)
          .eq("user_id", userId);
        if (error) throw error;
      }
      onGroupLeft(displayGroup.id);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "グループの脱退に失敗しました",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!displayGroup) return;
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (isSupabaseReady && userId && !displayGroup.id.startsWith("demo-")) {
        const supabase = createClient();
        const { error } = await supabase
          .from("groups")
          .delete()
          .eq("id", displayGroup.id);
        if (error) throw error;
      }
      onGroupDeleted(displayGroup.id);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "グループの削除に失敗しました",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const title =
    mode === "create"
      ? createdGroup
        ? "グループを作成しました"
        : "新しくグループを作成"
      : mode === "join"
        ? "グループに参加"
        : displayGroup?.name || "グループ情報";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white text-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              {mode === "create" ? (
                <Plus className="w-4 h-4" />
              ) : mode === "join" ? (
                <UserPlus className="w-4 h-4" />
              ) : (
                <Users className="w-4 h-4" />
              )}
            </span>
            <h2 className="text-base font-bold truncate">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500 shrink-0"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          {mode === "create" && !createdGroup && (
            <form onSubmit={handleCreateGroup} className="space-y-4">
              <div>
                <label
                  htmlFor="group-name-input"
                  className="block text-xs font-bold text-zinc-700 mb-1.5"
                >
                  グループ名
                </label>
                <input
                  id="group-name-input"
                  type="text"
                  maxLength={50}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="例：フィールドワーク A班"
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
                  autoFocus
                  required
                />
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  作成すると、有効期限・回数制限付きの安全な招待URLが自動発行されます。
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || !groupName.trim()}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-orange-500 text-white font-bold text-sm shadow-lg shadow-orange-500/25 hover:bg-orange-600 disabled:opacity-50 transition"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>作成中...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>グループを作成して招待URLを発行</span>
                  </>
                )}
              </button>
            </form>
          )}

          {mode === "join" && (
            <form onSubmit={handleJoinGroup} className="space-y-4">
              <div>
                <label
                  htmlFor="group-invite-input"
                  className="block text-xs font-bold text-zinc-700 mb-1.5"
                >
                  招待URL または 招待トークン
                </label>
                <input
                  id="group-invite-input"
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="https://.../join/... または招待トークン"
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-zinc-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  autoFocus
                  required
                />
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  グループ作成者から共有された招待URLをそのまま貼り付けて参加できます。
                </p>
              </div>

              <button
                type="submit"
                disabled={isSubmitting || !joinInput.trim()}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-indigo-600 text-white font-bold text-sm shadow-lg shadow-indigo-600/25 hover:bg-indigo-700 disabled:opacity-50 transition"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>参加中...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>グループに参加する</span>
                  </>
                )}
              </button>
            </form>
          )}

          {displayGroup && (
            <div className="space-y-4">
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200/80">
                <div className="min-w-0">
                  <p className="text-xs text-zinc-500 font-medium">
                    グループ名
                  </p>
                  <p className="text-base font-extrabold text-zinc-900 truncate">
                    {displayGroup.name}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                    isOwner
                      ? "bg-orange-100 text-orange-700"
                      : "bg-indigo-100 text-indigo-700"
                  }`}
                >
                  {isOwner ? "作成者" : "メンバー"}
                </span>
              </div>

              {mode === "create" && createdInvite && (
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-zinc-700">
                    招待URL（24時間 / 最大30回）
                  </span>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0 px-3 py-2.5 rounded-2xl bg-zinc-100 border border-zinc-200 text-xs font-mono text-zinc-700 truncate select-all">
                      {buildGroupInviteUrl(createdInvite.token)}
                    </div>
                    <button
                      type="button"
                      onClick={() => copyInviteUrl(createdInvite)}
                      className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition shrink-0"
                    >
                      {copiedInviteId === createdInvite.id ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>コピー済み</span>
                        </>
                      ) : (
                        <>
                          <LinkIcon className="w-3.5 h-3.5" />
                          <span>URLコピー</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-[11px] text-zinc-500">
                    このリンクは「管理・共有」からいつでも無効化や新規発行ができます。
                  </p>
                </div>
              )}

              {mode === "detail" && isOwner && (
                <div className="space-y-3 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-700">
                      招待リンクの管理
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      有効 {invites.length} / 10件
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-zinc-50 border border-zinc-200/80 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor="invite-expiry-select"
                          className="block text-[11px] font-semibold text-zinc-600 mb-1"
                        >
                          有効期限
                        </label>
                        <select
                          id="invite-expiry-select"
                          value={newInviteHours}
                          onChange={(e) =>
                            setNewInviteHours(Number(e.target.value))
                          }
                          className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-800"
                        >
                          {EXPIRY_OPTIONS.map((opt) => (
                            <option key={opt.hours} value={opt.hours}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="invite-uses-select"
                          className="block text-[11px] font-semibold text-zinc-600 mb-1"
                        >
                          利用回数上限
                        </label>
                        <select
                          id="invite-uses-select"
                          value={
                            newInviteMaxUses === null
                              ? "unlimited"
                              : String(newInviteMaxUses)
                          }
                          onChange={(e) =>
                            setNewInviteMaxUses(
                              e.target.value === "unlimited"
                                ? null
                                : Number(e.target.value),
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-800"
                        >
                          {MAX_USES_OPTIONS.map((opt) => (
                            <option
                              key={opt.label}
                              value={
                                opt.value === null
                                  ? "unlimited"
                                  : String(opt.value)
                              }
                            >
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleIssueInvite}
                      disabled={isIssuingInvite}
                      className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 disabled:opacity-50 transition"
                    >
                      {isIssuingInvite ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>新しい招待リンクを発行</span>
                    </button>
                  </div>

                  {isDetailLoading ? (
                    <div className="py-3 flex justify-center">
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />
                    </div>
                  ) : invites.length === 0 ? (
                    <p className="text-xs text-zinc-500 px-1">
                      現在有効な招待リンクはありません。
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-44 overflow-y-auto">
                      {invites.map((inv) => {
                        const url = buildGroupInviteUrl(inv.token);
                        return (
                          <div
                            key={inv.id}
                            className="p-2.5 rounded-2xl border border-zinc-200 bg-white space-y-1.5"
                          >
                            <div className="flex items-center gap-1.5">
                              <div className="flex-1 min-w-0 text-[11px] font-mono text-zinc-600 truncate select-all">
                                {url}
                              </div>
                              <button
                                type="button"
                                onClick={() => copyInviteUrl(inv)}
                                className="px-2.5 py-1 rounded-lg bg-zinc-900 text-white text-[11px] font-bold hover:bg-zinc-800 shrink-0"
                              >
                                {copiedInviteId === inv.id ? "コピー済" : "コピー"}
                              </button>
                              <button
                                type="button"
                                disabled={revokingInviteId === inv.id}
                                onClick={() => handleRevokeInvite(inv.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 text-[11px] font-bold disabled:opacity-50 shrink-0"
                                title="招待リンクを失効"
                              >
                                <Ban className="w-3 h-3" />
                                <span>失効</span>
                              </button>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-zinc-500">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                <span>
                                  期限: {formatInviteExpiry(inv.expires_at)}
                                </span>
                              </span>
                              <span>
                                利用: {inv.use_count} /{" "}
                                {inv.max_uses === null ? "無制限" : inv.max_uses}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {mode === "detail" && (
                <div className="space-y-2 pt-1 border-t border-zinc-100">
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-xs font-bold text-zinc-700">
                      参加メンバー
                    </span>
                    <span className="text-[11px] text-zinc-500">
                      {members.length}人
                    </span>
                  </div>

                  {isDetailLoading ? (
                    <div className="py-3 flex justify-center">
                      <Loader2 className="w-4 h-4 animate-spin text-zinc-400" />
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {members.map((member) => {
                        const memberName =
                          member.profiles?.name || "フィールドワーカー";
                        const canKick =
                          isOwner &&
                          member.role !== "owner" &&
                          member.user_id !== userId;
                        const isConfirmingKick =
                          confirmKickUserId === member.user_id;

                        return (
                          <div
                            key={member.user_id}
                            className="p-2 rounded-2xl bg-zinc-50 border border-zinc-200/70 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-7 h-7 rounded-full overflow-hidden bg-orange-100 border border-orange-200 flex items-center justify-center shrink-0">
                                  {member.profiles?.icon_url ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={member.profiles.icon_url}
                                      alt={memberName}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <span className="text-[11px] font-bold text-orange-600">
                                      {(memberName[0] || "U").toUpperCase()}
                                    </span>
                                  )}
                                </div>
                                <span className="text-xs font-bold text-zinc-800 truncate">
                                  {memberName}
                                </span>
                                {member.role === "owner" && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-700 shrink-0">
                                    作成者
                                  </span>
                                )}
                              </div>

                              {canKick && !isConfirmingKick && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfirmKickUserId(member.user_id)
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-red-50 text-red-600 hover:bg-red-100 text-[11px] font-bold shrink-0"
                                >
                                  <UserMinus className="w-3 h-3" />
                                  <span>退出させる</span>
                                </button>
                              )}
                            </div>

                            {canKick && isConfirmingKick && (
                              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 space-y-2">
                                <p className="text-[11px] font-semibold text-red-800">
                                  「{memberName}」をグループから退出させますか？（このグループへの投稿共有も解除されます）
                                </p>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={kickingUserId === member.user_id}
                                    onClick={() =>
                                      handleKickMember(member.user_id)
                                    }
                                    className="flex-1 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 disabled:opacity-50"
                                  >
                                    {kickingUserId === member.user_id
                                      ? "処理中..."
                                      : "退出させる"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmKickUserId(null)}
                                    className="px-3 py-1.5 rounded-lg bg-white border border-zinc-200 text-[11px] font-semibold text-zinc-700"
                                  >
                                    キャンセル
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {mode === "create" ? (
                <button
                  type="button"
                  onClick={() => {
                    onSelectGroup(displayGroup.id);
                    onClose();
                  }}
                  className="w-full py-3 rounded-2xl bg-orange-500 text-white font-bold text-sm hover:bg-orange-600 transition"
                >
                  このグループのマップを開く
                </button>
              ) : (
                <div className="pt-2 border-t border-zinc-100 space-y-2">
                  {isOwner ? (
                    confirmAction === "delete" ? (
                      <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 space-y-2.5">
                        <p className="text-xs font-semibold text-red-800">
                          グループ「{displayGroup.name}
                          」を削除すると、このグループへの共有が解除されます（全体や他グループへの同時投稿、各メンバーの自分の記録は残ります）。本当によろしいですか？
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={handleDeleteGroup}
                            className="flex-1 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                          >
                            {isSubmitting ? "削除中..." : "完全に削除する"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmAction(null)}
                            className="px-3.5 py-2 rounded-xl bg-white border border-zinc-200 text-xs font-semibold text-zinc-700"
                          >
                            キャンセル
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmAction("delete")}
                        className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl bg-red-50 text-red-600 hover:bg-red-100 text-xs font-bold transition"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>このグループを削除</span>
                      </button>
                    )
                  ) : confirmAction === "leave" ? (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
                      <p className="text-xs font-semibold text-amber-900">
                        グループ「{displayGroup.name}」から脱退しますか？（このグループへの投稿共有も解除されますが、自分の記録には残ります）
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={handleLeaveGroup}
                          className="flex-1 py-2 rounded-xl bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800 disabled:opacity-50"
                        >
                          {isSubmitting ? "処理中..." : "脱退する"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction(null)}
                          className="px-3.5 py-2 rounded-xl bg-white border border-zinc-200 text-xs font-semibold text-zinc-700"
                        >
                          キャンセル
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmAction("leave")}
                      className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl bg-zinc-100 text-zinc-700 hover:bg-zinc-200 text-xs font-bold transition"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>グループを脱退</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
