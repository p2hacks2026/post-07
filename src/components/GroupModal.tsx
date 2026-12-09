"use client";

import React, { useState } from "react";
import {
  Check,
  Copy,
  Link as LinkIcon,
  Loader2,
  LogOut,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  buildGroupInviteUrl,
  formatGroupCode,
  generateDemoGroupCode,
  isValidGroupCode,
  normalizeGroupCodeInput,
} from "@/lib/group-utils";
import { createClient } from "@/lib/supabase/client";
import type { GroupWithRole } from "@/types/database";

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

export function GroupModal(props: GroupModalProps) {
  if (!props.isOpen) return null;
  return <GroupModalBody key={`${props.mode}-${props.targetGroup?.id ?? "none"}`} {...props} />;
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"code" | "url" | null>(null);
  const [confirmAction, setConfirmAction] = useState<"leave" | "delete" | null>(
    null,
  );

  const displayGroup = mode === "detail" ? targetGroup : createdGroup;

  const copyText = async (text: string, field: "code" | "url") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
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
        const newGroup: GroupWithRole = {
          id: `demo-group-${crypto.randomUUID()}`,
          code: generateDemoGroupCode(),
          name: trimmed,
          created_by: userId || "demo-user-a",
          created_at: new Date().toISOString(),
          role: "owner",
        };
        onGroupCreated(newGroup);
        setCreatedGroup(newGroup);
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("create_group", {
        p_name: trimmed,
      });

      if (error) throw error;
      if (!data) throw new Error("グループを作成できませんでした");

      const newGroup: GroupWithRole = {
        ...data,
        role: "owner",
      };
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
    const normalized = normalizeGroupCodeInput(joinInput);
    if (!isValidGroupCode(normalized)) {
      setErrorMsg("12桁のグループIDまたは招待URLを入力してください");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      if (!isSupabaseReady || !userId) {
        const matched = demoGroups.find((g) => g.code === normalized);
        if (!matched) {
          throw new Error("指定されたグループIDが見つかりませんでした");
        }
        onGroupJoined(matched);
        onClose();
        return;
      }

      const supabase = createClient();
      const { data, error } = await supabase.rpc("join_group_by_code", {
        p_code: normalized,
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

  const inviteUrl = displayGroup ? buildGroupInviteUrl(displayGroup.code) : "";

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
                  作成すると、推測されにくい12桁のグループIDと招待URLが自動発行されます。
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
                    <span>グループを作成してID・URLを発行</span>
                  </>
                )}
              </button>
            </form>
          )}

          {mode === "join" && (
            <form onSubmit={handleJoinGroup} className="space-y-4">
              <div>
                <label
                  htmlFor="group-code-input"
                  className="block text-xs font-bold text-zinc-700 mb-1.5"
                >
                  グループID または 招待URL
                </label>
                <input
                  id="group-code-input"
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value)}
                  placeholder="1234-5678-9012 または https://.../join/..."
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-zinc-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  autoFocus
                  required
                />
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  ハイフンあり・なしどちらでも入力できます。招待URLをそのまま貼り付けても参加できます。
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
                    displayGroup.role === "owner"
                      ? "bg-orange-100 text-orange-700"
                      : "bg-indigo-100 text-indigo-700"
                  }`}
                >
                  {displayGroup.role === "owner" ? "作成者" : "メンバー"}
                </span>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-zinc-700">
                  グループID（12桁）
                </span>
                <div className="flex items-center gap-2">
                  <div className="flex-1 px-3.5 py-2.5 rounded-2xl bg-zinc-100 border border-zinc-200 font-mono text-sm font-bold tracking-wider text-zinc-900 select-all">
                    {formatGroupCode(displayGroup.code)}
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(displayGroup.code, "code")}
                    className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800 transition shrink-0"
                  >
                    {copiedField === "code" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>コピー済み</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>IDコピー</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-zinc-700">
                  招待URL
                </span>
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0 px-3 py-2.5 rounded-2xl bg-zinc-100 border border-zinc-200 text-xs font-mono text-zinc-700 truncate select-all">
                    {inviteUrl}
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(inviteUrl, "url")}
                    className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition shrink-0"
                  >
                    {copiedField === "url" ? (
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
                  IDまたはURLを共有すると、相手はそのままグループに参加できます。
                </p>
              </div>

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
                  {displayGroup.role === "owner" ? (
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
                        グループ「{displayGroup.name}」から脱退しますか？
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
