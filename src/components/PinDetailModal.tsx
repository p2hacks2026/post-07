"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Layers,
  Lock,
  LogIn,
  MessageSquarePlus,
  Pencil,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { CustomScrollArea } from "@/components/CustomScrollArea";
import { DoubleTapHintOverlay } from "@/components/DoubleTapHintOverlay";
import { PinDetail3DViewer } from "@/components/PinDetail3DViewer";
import {
  PinMemoComposerModal,
  PinMemoListOverlay,
} from "@/components/PinMemoModals";
import { getResolvedPinTopic } from "@/lib/daily-topics";
import {
  DETAIL_OTHER_DOUBLE_TAP_HINT_KEY_PREFIX,
  hasCompletedDoubleTapHint,
  markDoubleTapHintCompleted,
} from "@/lib/onboarding";
import { createClient } from "@/lib/supabase/client";
import type {
  ClusterNodeItem,
  PinCommentWithProfile,
  PinWithProfile,
  ProfileRow,
} from "@/types/database";

interface PinDetailModalProps {
  clusterNode: ClusterNodeItem | null;
  currentUserId: string | null;
  currentUserProfile: ProfileRow | null;
  isSupabaseReady: boolean;
  groupNameById: Record<string, string>;
  demoCommentsByPinId?: Record<string, PinCommentWithProfile[]>;
  onDemoCommentsChange?: (
    pinId: string,
    nextComments: PinCommentWithProfile[]
  ) => void;
  onRequireAuth?: () => void;
  onClose: () => void;
  onDeletePin: (pin: PinWithProfile) => Promise<void>;
}

function formatPinDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}/${m}/${d}`;
}

function isRemotePinId(pinId: string, isSupabaseReady: boolean): boolean {
  return (
    isSupabaseReady &&
    !pinId.startsWith("demo-") &&
    !pinId.startsWith("local-") &&
    !pinId.startsWith("loadtest-")
  );
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    Boolean(target.closest("button, a, input, textarea, [role='button']"))
  );
}

interface PinDetailModalContentProps {
  clusterNode: ClusterNodeItem;
  currentUserId: string | null;
  currentUserProfile: ProfileRow | null;
  isSupabaseReady: boolean;
  groupNameById: Record<string, string>;
  demoCommentsByPinId?: Record<string, PinCommentWithProfile[]>;
  onDemoCommentsChange?: (
    pinId: string,
    nextComments: PinCommentWithProfile[]
  ) => void;
  onRequireAuth?: () => void;
  onClose: () => void;
  onDeletePin: (pin: PinWithProfile) => Promise<void>;
}

function PinDetailModalContent({
  clusterNode,
  currentUserId,
  currentUserProfile,
  isSupabaseReady,
  groupNameById,
  demoCommentsByPinId,
  onDemoCommentsChange,
  onRequireAuth,
  onClose,
  onDeletePin,
}: PinDetailModalContentProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [hasDetailOtherHintCompleted, setHasDetailOtherHintCompleted] =
    useState<boolean>(() =>
      hasCompletedDoubleTapHint(
        DETAIL_OTHER_DOUBLE_TAP_HINT_KEY_PREFIX,
        currentUserId
      )
    );
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isMemoListOpen, setIsMemoListOpen] = useState(false);
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [remoteCommentsByPinId, setRemoteCommentsByPinId] = useState<
    Record<string, PinCommentWithProfile[]>
  >({});
  const [commentErrorByPinId, setCommentErrorByPinId] = useState<
    Record<string, string>
  >({});

  const backdropPointerDownRef = useRef(false);
  const touchStartPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(
    null
  );
  const lastDoubleTapOpenAtRef = useRef(0);

  const pins = clusterNode.pins;
  const safeIndex = Math.min(activeIndex, pins.length - 1);
  const currentPin = pins[safeIndex];
  const hasMultiplePins = pins.length > 1;
  const isOwner = Boolean(
    currentUserId && currentPin.user_id === currentUserId
  );
  const shouldShowDoubleTapHint =
    !isOwner && !isExpanded && !hasDetailOtherHintCompleted;

  const handleToggleExpanded = () => {
    setIsExpanded((prev) => !prev);
    if (!isOwner && !hasDetailOtherHintCompleted) {
      markDoubleTapHintCompleted(
        DETAIL_OTHER_DOUBLE_TAP_HINT_KEY_PREFIX,
        currentUserId
      );
      setHasDetailOtherHintCompleted(true);
    }
  };

  const isRemote = isRemotePinId(currentPin.id, isSupabaseReady);
  const comments: PinCommentWithProfile[] = isRemote
    ? (remoteCommentsByPinId[currentPin.id] ?? [])
    : (demoCommentsByPinId?.[currentPin.id] ?? []);
  const isCommentsLoading =
    isRemote &&
    !(currentPin.id in remoteCommentsByPinId) &&
    !(currentPin.id in commentErrorByPinId);
  const commentsLoadError = isRemote
    ? (commentErrorByPinId[currentPin.id] ?? null)
    : null;
  const myComment = currentUserId
    ? (comments.find((c) => c.user_id === currentUserId) ?? null)
    : null;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isComposerOpen) {
        setIsComposerOpen(false);
      } else if (isMemoListOpen) {
        setIsMemoListOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isComposerOpen, isMemoListOpen, onClose]);

  useEffect(() => {
    if (!isRemote) return;
    const pinId = currentPin.id;
    let cancelled = false;
    const supabase = createClient();

    void supabase
      .from("pin_comments")
      .select(
        "id, pin_id, user_id, body, created_at, updated_at, profiles(id, name, icon_url)"
      )
      .eq("pin_id", pinId)
      .order("created_at", { ascending: true })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          console.error("Failed to load pin comments:", error);
          setCommentErrorByPinId((prev) => ({
            ...prev,
            [pinId]: "メモの読み込みに失敗しました",
          }));
          return;
        }
        const rows = (data ?? []) as unknown as PinCommentWithProfile[];
        setRemoteCommentsByPinId((prev) => ({
          ...prev,
          [pinId]: rows,
        }));
        setCommentErrorByPinId((prev) => {
          if (!(pinId in prev)) return prev;
          const next = { ...prev };
          delete next[pinId];
          return next;
        });
      });

    return () => {
      cancelled = true;
    };
  }, [currentPin.id, isRemote]);

  const pinTopic = getResolvedPinTopic(currentPin);
  const authorName = currentPin.profiles?.name || "フィールドワーカー";
  const formattedDate = formatPinDate(currentPin.created_at);
  const totalMemoCount = 1 + comments.length;

  const resetPerPinUi = () => {
    setConfirmDeleteId(null);
    setIsExpanded(false);
    setIsMemoListOpen(false);
    setIsComposerOpen(false);
    lastTapRef.current = null;
  };

  const goPrev = () => {
    resetPerPinUi();
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : pins.length - 1));
  };

  const goNext = () => {
    resetPerPinUi();
    setActiveIndex((prev) => (prev < pins.length - 1 ? prev + 1 : 0));
  };

  const handleCardTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartPointRef.current = { x: touch.clientX, y: touch.clientY };
    if (hasMultiplePins) {
      setTouchStartX(touch.clientX);
    }
  };

  const handleCardTouchEnd = (e: React.TouchEvent) => {
    const touch = e.changedTouches[0];
    const startPoint = touchStartPointRef.current;
    touchStartPointRef.current = null;

    if (touch && hasMultiplePins && touchStartX !== null) {
      const deltaX = touch.clientX - touchStartX;
      if (deltaX > 45) {
        setTouchStartX(null);
        lastTapRef.current = null;
        goPrev();
        return;
      }
      if (deltaX < -45) {
        setTouchStartX(null);
        lastTapRef.current = null;
        goNext();
        return;
      }
    }
    setTouchStartX(null);

    if (!touch || !startPoint) {
      lastTapRef.current = null;
      return;
    }

    const moveDist = Math.hypot(
      touch.clientX - startPoint.x,
      touch.clientY - startPoint.y
    );
    if (moveDist < 12 && !isInteractiveTarget(e.target)) {
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time <= 320 &&
        Math.hypot(touch.clientX - prevTap.x, touch.clientY - prevTap.y) < 36
      ) {
        lastTapRef.current = null;
        lastDoubleTapOpenAtRef.current = now;
        setIsMemoListOpen(true);
      } else {
        lastTapRef.current = {
          time: now,
          x: touch.clientX,
          y: touch.clientY,
        };
      }
    } else {
      lastTapRef.current = null;
    }
  };

  const handleCardDoubleClick = (e: React.MouseEvent) => {
    if (Date.now() - lastDoubleTapOpenAtRef.current < 450) return;
    if (isInteractiveTarget(e.target)) return;
    setIsMemoListOpen(true);
  };

  const handleSubmitComment = async (body: string) => {
    if (!currentUserId) {
      throw new Error("コメントを書くにはログインが必要です");
    }
    if (isOwner) {
      throw new Error("投稿者本人はコメントメモを追加できません");
    }

    const targetPinId = currentPin.id;

    if (isRemote) {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("upsert_pin_comment", {
        p_pin_id: targetPinId,
        p_body: body,
      });

      if (error || !data) {
        throw new Error(error?.message || "メモの保存に失敗しました");
      }

      const savedComment: PinCommentWithProfile = {
        ...data,
        profiles: currentUserProfile
          ? {
              id: currentUserProfile.id,
              name: currentUserProfile.name,
              icon_url: currentUserProfile.icon_url,
            }
          : {
              id: currentUserId,
              name: "あなた",
              icon_url: null,
            },
      };

      setRemoteCommentsByPinId((prev) => {
        const list = prev[targetPinId] ?? [];
        const exists = list.some((c) => c.user_id === currentUserId);
        const nextList = exists
          ? list.map((c) => (c.user_id === currentUserId ? savedComment : c))
          : [...list, savedComment];
        return { ...prev, [targetPinId]: nextList };
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const existing = comments.find((c) => c.user_id === currentUserId);
    const savedDemoComment: PinCommentWithProfile = {
      id: existing?.id ?? `demo-comment-${crypto.randomUUID()}`,
      pin_id: targetPinId,
      user_id: currentUserId,
      body,
      created_at: existing?.created_at ?? nowIso,
      updated_at: nowIso,
      profiles: currentUserProfile
        ? {
            id: currentUserProfile.id,
            name: currentUserProfile.name,
            icon_url: currentUserProfile.icon_url,
          }
        : {
            id: currentUserId,
            name: "ゲストワーカー",
            icon_url: null,
          },
    };
    const nextList = existing
      ? comments.map((c) =>
          c.user_id === currentUserId ? savedDemoComment : c
        )
      : [...comments, savedDemoComment];
    onDemoCommentsChange?.(targetPinId, nextList);
  };

  const handleDeleteComment = async (commentId: string) => {
    const targetPinId = currentPin.id;

    if (isRemote) {
      const supabase = createClient();
      const { error } = await supabase
        .from("pin_comments")
        .delete()
        .eq("id", commentId);
      if (error) {
        throw new Error(error.message);
      }
      setRemoteCommentsByPinId((prev) => ({
        ...prev,
        [targetPinId]: (prev[targetPinId] ?? []).filter(
          (c) => c.id !== commentId
        ),
      }));
      return;
    }

    const nextList = comments.filter((c) => c.id !== commentId);
    onDemoCommentsChange?.(targetPinId, nextList);
  };

  const handleExecuteDelete = async () => {
    setIsDeleting(true);
    try {
      await onDeletePin(currentPin);
      resetPerPinUi();
      if (pins.length <= 1) onClose();
      else setActiveIndex(0);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleBackdropPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement | null;
    backdropPointerDownRef.current = Boolean(
      target && target.dataset.detailBackdrop === "true"
    );
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (
      backdropPointerDownRef.current &&
      target &&
      target.dataset.detailBackdrop === "true"
    ) {
      onClose();
    }
    backdropPointerDownRef.current = false;
  };

  return (
    <div
      data-detail-backdrop="true"
      className="fixed inset-0 z-50 bg-brand-orange text-white flex flex-col overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="投稿の詳細"
      onPointerDown={handleBackdropPointerDown}
      onClick={handleBackdropClick}
    >
      {/* 右上 閉じるボタン */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="fixed top-4 right-4 sm:top-5 sm:right-5 z-20 w-11 h-11 sm:w-12 sm:h-12 rounded-full border-[1.75px] border-white/95 bg-transparent text-white flex items-center justify-center hover:bg-white/15 active:scale-95 transition"
        aria-label="詳細を閉じる"
        title="閉じる"
      >
        <X className="w-6 h-6 stroke-[2]" />
      </button>

      {/* メイン縦レイアウト */}
      <div
        data-detail-backdrop="true"
        className="w-full max-w-[440px] mx-auto flex-1 min-h-0 flex flex-col px-5 pt-[max(1.25rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))]"
      >
        {/* お題 */}
        <div
          data-detail-backdrop="true"
          className="shrink-0 pl-3 pr-14 mb-0.5 text-left"
        >
          <p className="pointer-events-none text-[11px] sm:text-xs font-bold text-white/90 leading-tight">
            お題
          </p>
          <h2 className="pointer-events-none mt-0.5 text-[15px] sm:text-base font-extrabold text-white leading-snug break-words drop-shadow-[0_1px_2px_rgba(160,60,0,0.18)]">
            {pinTopic}
          </h2>
        </div>

        {/* 中央：3D「！」ビューア＋重なりピン時の左右切替 */}
        <div
          data-detail-backdrop="true"
          className="relative flex-1 min-h-[190px] w-full flex items-center justify-center mb-1.5"
        >
          <div
            className="relative w-full h-full max-h-[395px]"
            onClick={(e) => e.stopPropagation()}
          >
            <PinDetail3DViewer
              pin={currentPin}
              preloadPins={pins}
              isExpanded={isExpanded}
              onToggleExpanded={handleToggleExpanded}
            />
            {shouldShowDoubleTapHint && <DoubleTapHintOverlay size="md" />}
          </div>

          {hasMultiplePins && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                className="absolute -left-2 sm:-left-3 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center text-white/95 hover:bg-white/15 active:scale-90 transition"
                aria-label="前の投稿"
                title="前の投稿"
              >
                <ChevronLeft className="w-8 h-8 stroke-[2.5] drop-shadow-[0_1px_3px_rgba(150,55,0,0.3)]" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                className="absolute -right-2 sm:-right-3 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full flex items-center justify-center text-white/95 hover:bg-white/15 active:scale-90 transition"
                aria-label="次の投稿"
                title="次の投稿"
              >
                <ChevronRight className="w-8 h-8 stroke-[2.5] drop-shadow-[0_1px_3px_rgba(150,55,0,0.3)]" />
              </button>
            </>
          )}
        </div>

        {/* 操作ガイド：ダブルタップで展開・折りたたみ */}
        <p
          data-detail-backdrop="true"
          className="pointer-events-none shrink-0 text-center text-[11px] sm:text-xs font-normal tracking-wide text-white/75 mb-2"
        >
          {isExpanded ? "ダブルタップで折りたたみ" : "ダブルタップで展開"}
        </p>

        {/* 重なりピン時のページインジケータ */}
        {hasMultiplePins && (
          <div
            data-detail-backdrop="true"
            className="shrink-0 flex items-center justify-center gap-1.5 mb-2"
          >
            {pins.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  resetPerPinUi();
                  setActiveIndex(idx);
                }}
                className={`h-1.5 rounded-full transition-all ${
                  idx === safeIndex
                    ? "w-5 bg-white"
                    : "w-1.5 bg-white/45 hover:bg-white/70"
                }`}
                aria-label={`${idx + 1}件目の投稿を表示`}
              />
            ))}
          </div>
        )}

        {/* 下部：重ねメモカード（最前面は常に投稿者のMEMO） */}
        <div
          className="relative shrink-0 mt-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          {comments.length >= 2 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3 -bottom-2.5 top-2 rounded-[28px] bg-white/80 border border-orange-200/60 shadow-[0_8px_20px_rgba(160,60,0,0.14)] -rotate-[1.1deg]"
            />
          )}
          {comments.length >= 1 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-1.5 -bottom-1.5 top-1 rounded-[28px] bg-white/92 border border-orange-200/70 shadow-[0_8px_22px_rgba(160,60,0,0.16)] rotate-[1.1deg]"
            />
          )}

          <div
            className="relative z-10 rounded-[28px] bg-white text-zinc-900 shadow-[0_10px_30px_rgba(160,60,0,0.2)] px-6 pt-5 pb-4"
            onDoubleClick={handleCardDoubleClick}
            onTouchStart={handleCardTouchStart}
            onTouchEnd={handleCardTouchEnd}
          >
            {/* カード上部：MEMO＋枚数バッジ ＋ 投稿者・日付 */}
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-400/80">
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-sm font-black tracking-wide text-brand-orange">
                  MEMO
                </span>
                <button
                  type="button"
                  onClick={() => setIsMemoListOpen(true)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold transition active:scale-95 ${
                    comments.length > 0
                      ? "bg-brand-orange/15 text-brand-orange hover:bg-brand-orange/20"
                      : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"
                  }`}
                  aria-label={`メモ一覧を開く（全${totalMemoCount}枚）`}
                  title="メモ一覧を開く"
                >
                  <Layers className="w-3 h-3 shrink-0" />
                  <span>全{totalMemoCount}枚</span>
                </button>
              </div>
              <p className="text-[11px] sm:text-xs font-bold text-zinc-800 truncate tabular-nums">
                <span>{authorName}</span>
                {formattedDate && (
                  <span className="ml-1.5">{formattedDate}</span>
                )}
              </p>
            </div>

            {/* ノート罫線付きメモ本文（空でも常に罫線を表示） */}
            <CustomScrollArea
              scrollClassName="memo-ruled-detail min-h-[6.45rem] max-h-[8.6rem] pr-4 text-[13px] sm:text-sm text-zinc-800 whitespace-pre-wrap break-words select-text"
              trackInsetClassName="top-1 bottom-0 right-0"
            >
              {currentPin.caption || ""}
            </CustomScrollArea>

            {/* 下部：公開範囲・グループ名（左）＋ 操作ボタン（右下） */}
            <div className="mt-3 flex items-end justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {currentPin.is_public && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-orange/10 text-brand-orange border border-brand-orange/30">
                    <Globe className="w-3 h-3 shrink-0" />
                    <span>全体</span>
                  </span>
                )}
                {currentPin.group_ids.map((gid) => (
                  <span
                    key={gid}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-yellow/25 text-zinc-900 border border-brand-yellow/70"
                  >
                    <Users className="w-3 h-3 shrink-0" />
                    <span className="max-w-[140px] truncate">
                      {groupNameById[gid] ?? "グループ"}
                    </span>
                  </span>
                ))}
                {!currentPin.is_public && currentPin.group_ids.length === 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-green/10 text-brand-green border border-brand-green/30">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>自分のみ</span>
                  </span>
                )}
              </div>

              {isOwner ? (
                <div className="shrink-0">
                  {confirmDeleteId === currentPin.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={handleExecuteDelete}
                        className="px-2.5 py-1 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 transition"
                      >
                        {isDeleting ? "削除中..." : "削除する"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-1 rounded-xl bg-zinc-100 text-zinc-600 text-xs font-semibold hover:bg-zinc-200 transition"
                      >
                        戻る
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(currentPin.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 active:scale-95 transition"
                      aria-label="この投稿を削除"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>削除</span>
                    </button>
                  )}
                </div>
              ) : currentUserId ? (
                <button
                  type="button"
                  onClick={() => setIsComposerOpen(true)}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold bg-brand-orange text-white shadow-sm shadow-brand-orange/25 hover:bg-brand-orange-hover active:scale-95 transition"
                >
                  {myComment ? (
                    <>
                      <Pencil className="w-3 h-3" />
                      <span>メモを編集</span>
                    </>
                  ) : (
                    <>
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      <span>メモを書く</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRequireAuth?.()}
                  className="shrink-0 inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold bg-brand-orange/10 text-brand-orange border border-brand-orange/30 hover:bg-brand-orange/15 active:scale-95 transition"
                >
                  <LogIn className="w-3 h-3" />
                  <span>ログインしてメモを書く</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 操作ガイド：ダブルタップでメモ一覧 */}
        <p
          data-detail-backdrop="true"
          className="pointer-events-none shrink-0 mt-3 text-center text-[11px] font-medium tracking-wide text-white/80"
        >
          ダブルタップでメモ一覧（全{totalMemoCount}枚）
        </p>
      </div>

      {isMemoListOpen && (
        <PinMemoListOverlay
          pin={currentPin}
          pinTopic={pinTopic}
          comments={comments}
          isLoading={isCommentsLoading}
          loadError={commentsLoadError}
          currentUserId={currentUserId}
          isOwner={isOwner}
          myComment={myComment}
          onClose={() => setIsMemoListOpen(false)}
          onOpenComposer={() => setIsComposerOpen(true)}
          onDeleteComment={handleDeleteComment}
          onRequireAuth={onRequireAuth}
        />
      )}

      {isComposerOpen && (
        <PinMemoComposerModal
          initialBody={myComment?.body ?? ""}
          hasExistingComment={Boolean(myComment)}
          onClose={() => setIsComposerOpen(false)}
          onSubmit={handleSubmitComment}
          onDelete={
            myComment
              ? () => handleDeleteComment(myComment.id)
              : undefined
          }
        />
      )}
    </div>
  );
}

export function PinDetailModal({
  clusterNode,
  currentUserId,
  currentUserProfile,
  isSupabaseReady,
  groupNameById,
  demoCommentsByPinId,
  onDemoCommentsChange,
  onRequireAuth,
  onClose,
  onDeletePin,
}: PinDetailModalProps) {
  if (!clusterNode || clusterNode.pins.length === 0) return null;

  return (
    <PinDetailModalContent
      key={`${clusterNode.clusterId}:${currentUserId ?? "guest"}`}
      clusterNode={clusterNode}
      currentUserId={currentUserId}
      currentUserProfile={currentUserProfile}
      isSupabaseReady={isSupabaseReady}
      groupNameById={groupNameById}
      demoCommentsByPinId={demoCommentsByPinId}
      onDemoCommentsChange={onDemoCommentsChange}
      onRequireAuth={onRequireAuth}
      onClose={onClose}
      onDeletePin={onDeletePin}
    />
  );
}
