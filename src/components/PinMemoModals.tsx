"use client";

import React, { useState } from "react";
import {
  Layers,
  Loader2,
  LogIn,
  MessageSquarePlus,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import {
  CustomScrollArea,
  CustomScrollTextarea,
} from "@/components/CustomScrollArea";
import type { PinCommentWithProfile, PinWithProfile } from "@/types/database";

function formatMemoDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

interface PinMemoListOverlayProps {
  pin: PinWithProfile;
  pinTopic: string;
  comments: PinCommentWithProfile[];
  isLoading: boolean;
  loadError: string | null;
  currentUserId: string | null;
  isOwner: boolean;
  myComment: PinCommentWithProfile | null;
  onClose: () => void;
  onOpenComposer: () => void;
  onDeleteComment: (commentId: string) => Promise<void>;
  onRequireAuth?: () => void;
}

export function PinMemoListOverlay({
  pin,
  pinTopic,
  comments,
  isLoading,
  loadError,
  currentUserId,
  isOwner,
  myComment,
  onClose,
  onOpenComposer,
  onDeleteComment,
  onRequireAuth,
}: PinMemoListOverlayProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const authorName = pin.profiles?.name || "フィールドワーカー";
  const authorDate = formatMemoDate(pin.created_at);
  const totalCount = 1 + comments.length;

  const handleExecuteDelete = async (commentId: string) => {
    if (deletingId) return;
    setDeletingId(commentId);
    setDeleteError(null);
    try {
      await onDeleteComment(commentId);
      setConfirmDeleteId(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "メモの削除に失敗しました"
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
      onClick={(e) => {
        e.stopPropagation();
        if (!deletingId) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="みんなのMEMO一覧"
    >
      <div
        className="w-full max-w-md max-h-[84dvh] flex flex-col rounded-[28px] bg-[#fff7ed] text-zinc-900 shadow-[0_18px_50px_rgba(0,0,0,0.28)] border border-white/80 overflow-hidden animate-room-card-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-6 pt-5 pb-3.5 bg-white border-b border-zinc-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-brand-orange shrink-0" />
              <h2 className="text-base font-extrabold text-zinc-900">
                みんなのMEMO（{totalCount}枚）
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-zinc-500 truncate">
              お題: {pinTopic}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(deletingId)}
            className="w-9 h-9 -mr-1 -mt-1 rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 flex items-center justify-center transition disabled:opacity-50"
            aria-label="メモ一覧を閉じる"
            title="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {(loadError || deleteError) && (
          <div className="shrink-0 mx-4 mt-3 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {deleteError || loadError}
          </div>
        )}

        {/* メモカード一覧 */}
        <div className="flex-1 min-h-0 overflow-y-auto share-list-scrollbar px-4 py-4 space-y-3">
          {/* 1枚目：投稿者本人のMEMO */}
          <article className="rounded-[24px] bg-white border border-brand-orange/35 shadow-[0_6px_18px_rgba(255,133,0,0.10)] px-5 pt-4 pb-3.5">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-300/90">
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-xs font-black tracking-wide text-brand-orange">
                  MEMO
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brand-orange text-white text-[10px] font-extrabold leading-none">
                  投稿者
                </span>
              </div>
              <p className="text-[11px] font-bold text-zinc-700 truncate tabular-nums">
                <span>{authorName}</span>
                {authorDate && <span className="ml-1.5">{authorDate}</span>}
              </p>
            </div>

            <CustomScrollArea
              scrollClassName="memo-ruled-detail min-h-[4.3rem] max-h-[8.6rem] pr-4 text-[13px] text-zinc-800 whitespace-pre-wrap break-words select-text"
              trackInsetClassName="top-1 bottom-0 right-0"
            >
              {pin.caption?.trim() ? (
                pin.caption
              ) : (
                <span className="text-zinc-400">メモなし</span>
              )}
            </CustomScrollArea>
          </article>

          {/* 読み込み中 */}
          {isLoading && (
            <div className="py-4 flex items-center justify-center gap-2 text-xs font-semibold text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin text-brand-orange" />
              <span>メモを読み込み中...</span>
            </div>
          )}

          {/* 2枚目以降：各ユーザーのコメントMEMO */}
          {comments.map((comment) => {
            const isMine = Boolean(
              currentUserId && comment.user_id === currentUserId
            );
            const commenterName = comment.profiles?.name || "フィールドワーカー";
            const commentDate = formatMemoDate(
              comment.updated_at || comment.created_at
            );
            const isConfirming = confirmDeleteId === comment.id;
            const isDeleting = deletingId === comment.id;

            return (
              <article
                key={comment.id}
                className={`rounded-[24px] bg-white border shadow-[0_4px_14px_rgba(0,0,0,0.05)] px-5 pt-4 pb-3.5 ${
                  isMine ? "border-brand-yellow" : "border-zinc-200/90"
                }`}
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-300/90">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-black tracking-wide text-brand-orange">
                      MEMO
                    </span>
                    {isMine && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brand-yellow/40 text-amber-900 text-[10px] font-extrabold leading-none">
                        あなた
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-bold text-zinc-700 truncate tabular-nums">
                    <span>{commenterName}</span>
                    {commentDate && (
                      <span className="ml-1.5">{commentDate}</span>
                    )}
                  </p>
                </div>

                <CustomScrollArea
                  scrollClassName="memo-ruled-detail min-h-[4.3rem] max-h-[8.6rem] pr-4 text-[13px] text-zinc-800 whitespace-pre-wrap break-words select-text"
                  trackInsetClassName="top-1 bottom-0 right-0"
                >
                  {comment.body}
                </CustomScrollArea>

                {isMine && (
                  <div className="mt-2.5 flex items-center justify-end gap-2">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="px-2.5 py-1 rounded-xl bg-zinc-100 text-zinc-600 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-50 transition"
                        >
                          戻る
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleExecuteDelete(comment.id)}
                          disabled={isDeleting}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 transition"
                        >
                          {isDeleting ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>削除中...</span>
                            </>
                          ) : (
                            <span>削除する</span>
                          )}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={onOpenComposer}
                          disabled={Boolean(deletingId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold text-brand-orange bg-brand-orange/10 hover:bg-brand-orange/15 active:scale-95 disabled:opacity-50 transition"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>編集</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setConfirmDeleteId(comment.id);
                          }}
                          disabled={Boolean(deletingId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 active:scale-95 disabled:opacity-50 transition"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>削除</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}

          {!isLoading && comments.length === 0 && (
            <p className="py-3 text-center text-xs font-medium text-zinc-400">
              まだ他の人のメモはありません
            </p>
          )}
        </div>

        {/* フッター */}
        <div className="shrink-0 px-5 py-3.5 bg-white border-t border-zinc-100 flex items-center justify-center">
          {isOwner ? (
            <p className="text-[11px] font-semibold text-zinc-400 text-center">
              投稿者本人のメモは1枚目に表示されています
            </p>
          ) : currentUserId ? (
            <button
              type="button"
              onClick={onOpenComposer}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-brand-orange text-white text-sm font-extrabold shadow-md shadow-brand-orange/25 hover:bg-brand-orange-hover active:scale-95 transition"
            >
              {myComment ? (
                <>
                  <Pencil className="w-4 h-4" />
                  <span>自分のメモを編集</span>
                </>
              ) : (
                <>
                  <MessageSquarePlus className="w-4 h-4" />
                  <span>＋ 自分のメモを書く</span>
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onRequireAuth?.()}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full bg-white border-2 border-brand-orange text-brand-orange text-sm font-extrabold hover:bg-brand-orange/5 active:scale-95 transition"
            >
              <LogIn className="w-4 h-4" />
              <span>ログインしてメモを書く</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface PinMemoComposerModalProps {
  initialBody: string;
  hasExistingComment: boolean;
  onClose: () => void;
  onSubmit: (body: string) => Promise<void>;
  onDelete?: () => Promise<void>;
}

export function PinMemoComposerModal({
  initialBody,
  hasExistingComment,
  onClose,
  onSubmit,
  onDelete,
}: PinMemoComposerModalProps) {
  const [body, setBody] = useState(initialBody);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isBusy = isSaving || isDeleting;
  const trimmedBody = body.trim();

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (trimmedBody.length === 0) {
      setErrorMsg("メモを入力してください");
      return;
    }
    if (trimmedBody.length > 1000) {
      setErrorMsg("メモは1000文字以内で入力してください");
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onSubmit(trimmedBody);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "メモの保存に失敗しました"
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete || isBusy) return;
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "メモの削除に失敗しました"
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
      onClick={(e) => {
        e.stopPropagation();
        if (!isBusy) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={hasExistingComment ? "自分のMEMOを編集" : "自分のMEMOを書く"}
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[28px] bg-white text-zinc-900 shadow-[0_18px_50px_rgba(0,0,0,0.28)] border border-black/[0.06] px-6 pt-5 pb-5 animate-room-card-pop"
      >
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="pin-comment-memo-input"
              className="text-sm font-black tracking-wide text-brand-orange"
            >
              {hasExistingComment ? "自分のMEMOを編集" : "自分のMEMOを書く"}
            </label>
            <span className="text-[11px] font-medium text-zinc-400">
              1人1枚
            </span>
          </div>

          <div className="flex items-center gap-2">
            {body.length > 0 && (
              <span className="text-[11px] font-medium text-zinc-400 tabular-nums">
                {body.length} / 1000
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={isBusy}
              className="w-8 h-8 -mr-1 rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 flex items-center justify-center transition disabled:opacity-50"
              aria-label="入力画面を閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <CustomScrollTextarea
          id="pin-comment-memo-input"
          rows={4}
          maxLength={1000}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder="この写真を見て気づいたことを書こう..."
          aria-label="コメントメモを入力"
          autoFocus
          className="block w-full resize-none bg-transparent border-0 focus:outline-none pr-4 text-sm text-zinc-800 memo-ruled-textarea min-h-[9.4rem]"
          trackInsetClassName="top-1 bottom-0 right-0"
        />

        {errorMsg && (
          <div className="mt-2 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <div className="mt-4 flex items-center justify-between gap-2">
          {hasExistingComment && onDelete ? (
            confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 transition"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>削除中...</span>
                    </>
                  ) : (
                    <span>削除する</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={isBusy}
                  className="px-2.5 py-1.5 rounded-full bg-zinc-100 text-zinc-600 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-50 transition"
                >
                  戻る
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={isBusy}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 active:scale-95 disabled:opacity-50 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>削除</span>
              </button>
            )
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={isBusy || trimmedBody.length === 0}
            className="inline-flex items-center justify-center gap-1.5 px-6 py-2.5 rounded-full bg-brand-orange text-white text-sm font-extrabold shadow-md shadow-brand-orange/25 hover:bg-brand-orange-hover active:scale-95 disabled:opacity-50 transition"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>保存中...</span>
              </>
            ) : (
              <span>{hasExistingComment ? "更新する" : "メモを残す"}</span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
