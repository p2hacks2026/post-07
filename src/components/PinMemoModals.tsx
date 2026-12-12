"use client";

import React, { useState } from "react";
import { Loader2, Trash2, X } from "lucide-react";
import { CustomScrollTextarea } from "@/components/CustomScrollArea";

interface PinMemoComposerModalProps {
  mode?: "comment" | "pin";
  initialBody: string;
  hasExistingComment: boolean;
  onClose: () => void;
  onSubmit: (body: string) => Promise<void>;
  onDelete?: () => Promise<void>;
}

export function PinMemoComposerModal({
  mode = "comment",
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

  const isPinMode = mode === "pin";
  const isBusy = isSaving || isDeleting;
  const trimmedBody = body.trim();
  const canDelete = Boolean(onDelete && (isPinMode || hasExistingComment));
  const modalTitle = isPinMode
    ? "投稿のMEMOを編集"
    : hasExistingComment
      ? "自分のMEMOを編集"
      : "自分のMEMOを書く";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    if (!isPinMode && trimmedBody.length === 0) {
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
        err instanceof Error ? err.message : "メモの保存に失敗しました",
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
        err instanceof Error
          ? err.message
          : isPinMode
            ? "投稿の削除に失敗しました"
            : "メモの削除に失敗しました",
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
      aria-label={modalTitle}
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
              {modalTitle}
            </label>
            {!isPinMode && (
              <span className="text-[11px] font-medium text-zinc-400">
                1人1枚
              </span>
            )}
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
          placeholder={
            isPinMode
              ? "この写真のメモを書こう..."
              : "この写真を見て気づいたことを書こう..."
          }
          aria-label={isPinMode ? "投稿メモを入力" : "コメントメモを入力"}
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
          {canDelete ? (
            confirmDelete ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={isBusy}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold text-[#168a3b] bg-[#e2f0e7] hover:bg-[#d2e8da] active:scale-95 disabled:opacity-50 transition"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>削除中...</span>
                    </>
                  ) : (
                    <span>{isPinMode ? "投稿を削除する" : "削除する"}</span>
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
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold text-[#168a3b] bg-[#e2f0e7] hover:bg-red-100 active:scale-95 disabled:opacity-50 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isPinMode ? "投稿を削除" : "削除"}</span>
              </button>
            )
          ) : (
            <span />
          )}

          <button
            type="submit"
            disabled={isBusy || (!isPinMode && trimmedBody.length === 0)}
            className="inline-flex items-center justify-center gap-1.5 px-6 py-2.5 rounded-full bg-brand-orange text-white text-sm font-extrabold shadow-md shadow-brand-orange/25 hover:bg-brand-orange-hover active:scale-95 disabled:opacity-50 transition"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>保存中...</span>
              </>
            ) : (
              <span>
                {isPinMode || hasExistingComment ? "更新する" : "メモを残す"}
              </span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
