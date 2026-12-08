"use client";

import React, { useRef, useState } from "react";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Hash,
  Heart,
  Layers,
  MapPin,
  MessageCircle,
  Send,
  Trash2,
  X,
} from "lucide-react";
import type {
  ClusterNodeItem,
  PinCommentWithProfile,
  PinLikeRow,
  PinWithProfile,
} from "@/types/database";

interface PinDetailModalProps {
  clusterNode: ClusterNodeItem | null;
  currentUserId: string | null;
  likes: PinLikeRow[];
  comments: PinCommentWithProfile[];
  onClose: () => void;
  onDeletePin: (pin: PinWithProfile) => Promise<void>;
  onToggleLike: (pin: PinWithProfile) => Promise<void>;
  onAddComment: (pin: PinWithProfile, body: string) => Promise<void>;
  onDeleteComment: (comment: PinCommentWithProfile) => Promise<void>;
  onSelectTag: (tag: string) => void;
}

export function PinDetailModal({
  clusterNode,
  currentUserId,
  likes,
  comments,
  onClose,
  onDeletePin,
  onToggleLike,
  onAddComment,
  onDeleteComment,
  onSelectTag,
}: PinDetailModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [isTogglingLike, setIsTogglingLike] = useState(false);
  const commentInputRef = useRef<HTMLInputElement | null>(null);

  if (!clusterNode || clusterNode.pins.length === 0) return null;

  const pins = clusterNode.pins;
  const safeIndex = Math.min(activeIndex, pins.length - 1);
  const currentPin = pins[safeIndex];
  const isOwner = Boolean(
    currentUserId && currentPin.user_id === currentUserId
  );

  const effectiveUserId = currentUserId || "demo-user-a";
  const pinLikes = likes.filter((l) => l.pin_id === currentPin.id);
  const isLiked = pinLikes.some((l) => l.user_id === effectiveUserId);
  const pinComments = comments.filter((c) => c.pin_id === currentPin.id);

  const handleLikeClick = async () => {
    if (isTogglingLike) return;
    setIsTogglingLike(true);
    try {
      await onToggleLike(currentPin);
    } finally {
      setIsTogglingLike(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentBody.trim();
    if (!trimmed || isPostingComment) return;
    setIsPostingComment(true);
    try {
      await onAddComment(currentPin, trimmed);
      setCommentBody("");
    } finally {
      setIsPostingComment(false);
    }
  };

  const focusCommentInput = () => {
    commentInputRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
    });
    commentInputRef.current?.focus();
  };

  const goPrev = () => {
    setConfirmDeleteId(null);
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : pins.length - 1));
  };

  const goNext = () => {
    setConfirmDeleteId(null);
    setActiveIndex((prev) => (prev < pins.length - 1 ? prev + 1 : 0));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null || pins.length <= 1) return;
    const deltaX = e.changedTouches[0].clientX - touchStartX;
    if (deltaX > 45) goPrev();
    else if (deltaX < -45) goNext();
    setTouchStartX(null);
  };

  const handleExecuteDelete = async () => {
    setIsDeleting(true);
    try {
      await onDeletePin(currentPin);
      setConfirmDeleteId(null);
      if (pins.length <= 1) onClose();
      else setActiveIndex(0);
    } finally {
      setIsDeleting(false);
    }
  };

  const formattedDate = new Date(currentPin.created_at).toLocaleString(
    "ja-JP",
    {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-3xl bg-white text-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 bg-zinc-50/80">
          <div className="flex items-center gap-2">
            {pins.length > 1 ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-600 text-white">
                <Layers className="w-3.5 h-3.5" />
                <span>
                  重なりピン ({safeIndex + 1} / {pins.length})
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-orange-500 text-white">
                <MapPin className="w-3.5 h-3.5" />
                <span>気づきピン</span>
              </span>
            )}
            {pins.length > 1 && (
              <span className="text-[11px] text-zinc-500">
                左右スワイプで切替
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full bg-zinc-200/70 hover:bg-zinc-300 text-zinc-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative bg-zinc-950 flex items-center justify-center aspect-square max-h-[45vh] w-full overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={currentPin.image_url}
            alt={currentPin.caption || "気づき画像"}
            className="w-full h-full object-contain select-none"
          />

          {pins.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                className="absolute left-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 shadow-lg"
                aria-label="前の気づき"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={goNext}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-2.5 rounded-full bg-black/60 text-white hover:bg-black/80 shadow-lg"
                aria-label="次の気づき"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/50">
                {pins.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    className={`h-2 rounded-full transition-all ${
                      idx === safeIndex ? "w-5 bg-white" : "w-2 bg-white/50"
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-2.5 border-b border-zinc-100 bg-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleLikeClick}
              disabled={isTogglingLike}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition active:scale-95 ${
                isLiked
                  ? "bg-rose-50 border-rose-200 text-rose-600"
                  : "bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100"
              }`}
            >
              <Heart
                className={`w-4 h-4 ${isLiked ? "fill-rose-500 text-rose-500" : ""}`}
              />
              <span>いいね</span>
              <span className="tabular-nums">{pinLikes.length}</span>
            </button>

            <button
              type="button"
              onClick={focusCommentInput}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-zinc-50 border border-zinc-200 text-zinc-700 hover:bg-zinc-100 transition"
            >
              <MessageCircle className="w-4 h-4 text-indigo-600" />
              <span>コメント</span>
              <span className="tabular-nums">{pinComments.length}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={focusCommentInput}
            className="p-2 rounded-full bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition"
            title="コメントを書く"
            aria-label="コメントを書く"
          >
            <MessageCircle className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full overflow-hidden bg-orange-100 border border-orange-300 flex items-center justify-center shrink-0">
                {currentPin.profiles?.icon_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={currentPin.profiles.icon_url}
                    alt={currentPin.profiles.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-sm font-bold text-orange-600">
                    {(currentPin.profiles?.name?.[0] || "U").toUpperCase()}
                  </span>
                )}
              </div>
              <div>
                <p className="text-sm font-bold text-zinc-900">
                  {currentPin.profiles?.name || "フィールドワーカー"}
                </p>
                <p className="flex items-center gap-1 text-xs text-zinc-500">
                  <Calendar className="w-3 h-3" />
                  <span>{formattedDate}</span>
                </p>
              </div>
            </div>

            {isOwner && (
              <div>
                {confirmDeleteId === currentPin.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleExecuteDelete}
                      className="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50"
                    >
                      {isDeleting ? "削除中..." : "削除する"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2.5 py-1.5 rounded-xl bg-zinc-100 text-zinc-600 text-xs font-semibold"
                    >
                      戻る
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(currentPin.id)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>削除</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {currentPin.caption && (
            <p className="text-sm text-zinc-800 leading-relaxed whitespace-pre-wrap bg-zinc-50 p-3.5 rounded-2xl border border-zinc-100">
              {currentPin.caption}
            </p>
          )}

          {currentPin.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {currentPin.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => {
                    onSelectTag(tag);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                >
                  <Hash className="w-3 h-3" />
                  <span>{tag}</span>
                </button>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-zinc-100 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-zinc-700 flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-indigo-600" />
                <span>コメント ({pinComments.length})</span>
              </h3>
            </div>

            {pinComments.length === 0 ? (
              <p className="text-xs text-zinc-400 py-1">
                まだコメントはありません。気づきへの感想を送ってみましょう。
              </p>
            ) : (
              <div className="space-y-2">
                {pinComments.map((comment) => {
                  const canDeleteComment =
                    comment.user_id === effectiveUserId;
                  const commentDate = new Date(
                    comment.created_at
                  ).toLocaleString("ja-JP", {
                    month: "short",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  });
                  return (
                    <div
                      key={comment.id}
                      className="flex items-start gap-2.5 p-2.5 rounded-2xl bg-zinc-50 border border-zinc-100"
                    >
                      <div className="w-7 h-7 rounded-full overflow-hidden bg-indigo-100 border border-indigo-200 flex items-center justify-center shrink-0 mt-0.5">
                        {comment.profiles?.icon_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={comment.profiles.icon_url}
                            alt={comment.profiles.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="text-[11px] font-bold text-indigo-600">
                            {(comment.profiles?.name?.[0] || "U").toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-zinc-800 truncate">
                            {comment.profiles?.name || "フィールドワーカー"}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] text-zinc-400">
                              {commentDate}
                            </span>
                            {canDeleteComment && (
                              <button
                                type="button"
                                onClick={() => onDeleteComment(comment)}
                                className="text-zinc-400 hover:text-red-500 p-0.5"
                                title="コメントを削除"
                                aria-label="コメントを削除"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <p className="text-xs text-zinc-700 leading-relaxed whitespace-pre-wrap mt-0.5">
                          {comment.body}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <form
          onSubmit={handleSubmitComment}
          className="px-4 py-3 border-t border-zinc-100 bg-zinc-50/90 flex items-center gap-2"
        >
          <input
            ref={commentInputRef}
            type="text"
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            placeholder="この気づきにコメントを書く..."
            className="flex-1 px-3.5 py-2 rounded-full border border-zinc-200 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={!commentBody.trim() || isPostingComment}
            className="inline-flex items-center justify-center p-2.5 rounded-full bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 transition shrink-0"
            aria-label="コメントを送信"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
