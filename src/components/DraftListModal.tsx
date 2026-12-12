"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bookmark, Camera, Loader2, Trash2, X } from "lucide-react";
import { MAX_DRAFTS_PER_USER, type PinDraft } from "@/lib/pin-drafts";

interface DraftListModalProps {
  isOpen: boolean;
  drafts: PinDraft[];
  groupNameById: Record<string, string>;
  onClose: () => void;
  onSelectDraft: (draft: PinDraft) => void;
  onDeleteDraft: (draftId: string) => Promise<void> | void;
  onNewPost: () => void;
}

function formatDraftDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${m}/${d} ${hh}:${mm}`;
}

function formatDraftTargetSummary(
  draft: PinDraft,
  groupNameById: Record<string, string>
): string {
  const validGroupNames = draft.selectedGroupIds
    .map((id) => groupNameById[id])
    .filter((name): name is string => Boolean(name));

  if (!draft.isPublic && validGroupNames.length === 0) {
    return "マイルームのみ";
  }

  const parts: string[] = [];
  if (draft.isPublic) {
    parts.push("全世界公開");
  }
  parts.push(...validGroupNames);
  return parts.join("・");
}

function DraftThumbnail({ blob, alt }: { blob: Blob; alt: string }) {
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    const url = URL.createObjectURL(blob);
    img.src = url;
    return () => {
      img.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      alt={alt}
      className="w-full h-full object-cover"
    />
  );
}

export function DraftListModal(props: DraftListModalProps) {
  if (!props.isOpen) return null;
  return <DraftListModalBody {...props} />;
}

function DraftListModalBody({
  drafts,
  groupNameById,
  onClose,
  onSelectDraft,
  onDeleteDraft,
  onNewPost,
}: DraftListModalProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !deletingId) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deletingId, onClose]);

  const handleConfirmDelete = async (draftId: string) => {
    if (deletingId) return;
    setDeletingId(draftId);
    setDeleteError(null);
    try {
      await onDeleteDraft(draftId);
      setConfirmDeleteId(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "下書きの削除に失敗しました"
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
      onClick={() => {
        if (!deletingId) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="保存した下書き一覧"
    >
      <div
        className="w-full max-w-md max-h-[82dvh] flex flex-col rounded-[28px] bg-white text-zinc-900 shadow-[0_16px_48px_rgba(0,0,0,0.22)] border border-black/[0.06] overflow-hidden animate-room-card-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-6 pt-5 pb-3.5 border-b border-zinc-100">
          <div>
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-brand-orange shrink-0" />
              <h2 className="text-base font-extrabold text-zinc-900">
                下書き（{drafts.length}件）
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              この端末に保存されています（最大{MAX_DRAFTS_PER_USER}件）
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(deletingId)}
            className="w-9 h-9 -mr-1 -mt-1 rounded-full text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 flex items-center justify-center transition disabled:opacity-50"
            aria-label="閉じる"
            title="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {deleteError && (
          <div className="shrink-0 mx-5 mt-3 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {deleteError}
          </div>
        )}

        {/* 本体 */}
        {drafts.length === 0 ? (
          <div className="px-6 py-12 flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-full bg-brand-yellow/20 text-brand-orange flex items-center justify-center mb-3">
              <Bookmark className="w-5 h-5" />
            </div>
            <p className="text-sm font-bold text-zinc-700">
              保存されている下書きはありません
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              撮影後にメモや投稿先の入力途中で保存できます
            </p>
            <button
              type="button"
              onClick={onNewPost}
              className="mt-5 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-brand-orange text-white text-sm font-extrabold shadow-md shadow-brand-orange/25 hover:bg-brand-orange-hover active:scale-95 transition"
            >
              <Camera className="w-4 h-4" />
              <span>新しく撮影する</span>
            </button>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto share-list-scrollbar px-4 py-3.5 space-y-2.5">
            {drafts.map((draft) => {
              const isConfirming = confirmDeleteId === draft.id;
              const isDeleting = deletingId === draft.id;
              const trimmedCaption = draft.caption.trim();
              const stepLabel =
                draft.lastStep === "share" ? "投稿直前" : "メモ入力";
              const targetSummary = formatDraftTargetSummary(
                draft,
                groupNameById
              );
              const dateLabel = formatDraftDateTime(draft.updatedAt);

              return (
                <div
                  key={draft.id}
                  className="rounded-2xl border border-zinc-200/90 bg-white hover:border-brand-orange/50 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition overflow-hidden"
                >
                  <div className="flex items-stretch gap-3 p-2.5">
                    <button
                      type="button"
                      onClick={() => onSelectDraft(draft)}
                      disabled={Boolean(deletingId)}
                      className="flex-1 min-w-0 flex items-center gap-3 text-left rounded-xl hover:bg-zinc-50/70 active:scale-[0.99] transition p-0.5 disabled:opacity-60"
                    >
                      <div className="w-20 aspect-[4/3] rounded-xl overflow-hidden bg-zinc-100 shrink-0 border border-zinc-200/70">
                        <DraftThumbnail
                          blob={draft.thumbBlob}
                          alt="下書き写真サムネイル"
                        />
                      </div>

                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              draft.lastStep === "share"
                                ? "bg-brand-orange/15 text-brand-orange"
                                : "bg-brand-yellow/30 text-amber-800"
                            }`}
                          >
                            {stepLabel}
                          </span>
                          {dateLabel && (
                            <span className="text-[11px] font-medium text-zinc-400 tabular-nums">
                              {dateLabel}
                            </span>
                          )}
                        </div>

                        <p
                          className={`text-xs leading-snug line-clamp-2 break-words ${
                            trimmedCaption
                              ? "font-medium text-zinc-800"
                              : "text-zinc-400"
                          }`}
                        >
                          {trimmedCaption || "メモなし"}
                        </p>

                        <p className="text-[11px] text-zinc-500 truncate">
                          投稿先: {targetSummary}
                        </p>
                      </div>
                    </button>

                    {!isConfirming && (
                      <div className="shrink-0 flex items-start">
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setConfirmDeleteId(draft.id);
                          }}
                          disabled={Boolean(deletingId)}
                          className="w-8 h-8 rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-500 flex items-center justify-center transition disabled:opacity-50"
                          aria-label="この下書きを削除"
                          title="削除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {isConfirming && (
                    <div className="px-3 py-2 bg-red-50/80 border-t border-red-100 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-red-700">
                        この下書きを削除しますか？
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={isDeleting}
                          className="px-2.5 py-1 rounded-full bg-white border border-zinc-200 text-[11px] font-bold text-zinc-600 hover:bg-zinc-50 transition disabled:opacity-50"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleConfirmDelete(draft.id)}
                          disabled={isDeleting}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-600 text-white text-[11px] font-bold hover:bg-red-700 transition disabled:opacity-50"
                        >
                          {isDeleting ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>削除中</span>
                            </>
                          ) : (
                            <span>削除する</span>
                          )}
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
    </div>
  );
}
