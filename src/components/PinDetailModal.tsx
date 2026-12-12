"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Layers,
  Lock,
  LogIn,
  MessageSquarePlus,
  Pencil,
  RotateCcw,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { CustomScrollArea } from "@/components/CustomScrollArea";
import { PinDetail3DViewer } from "@/components/PinDetail3DViewer";
import { PinMemoComposerModal } from "@/components/PinMemoModals";
import { getResolvedPinTopic } from "@/lib/daily-topics";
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

type MemoCardItem =
  | {
      kind: "author";
      id: string;
      authorName: string;
      dateLabel: string;
      body: string;
    }
  | {
      kind: "comment";
      id: string;
      commentId: string;
      userId: string;
      authorName: string;
      dateLabel: string;
      body: string;
    };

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

function findScrollableContainer(
  target: EventTarget | null,
  boundary: HTMLElement
): HTMLElement | null {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== boundary) {
    const overflowY = window.getComputedStyle(el).overflowY;
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      el.scrollHeight > el.clientHeight + 2
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

interface PeelGeometry {
  foldRatio: number;
  frontClipPath: string;
  backClipPath: string;
  backTransform: string;
  backBackground: string;
  backOpacity: number;
}

function clipRectByHalfPlane(
  width: number,
  height: number,
  ux: number,
  uy: number,
  threshold: number,
  keepGreater: boolean
): Array<[number, number]> {
  const rect: Array<[number, number]> = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  const signedVal = (x: number, y: number) => x * ux + (y - height) * uy - threshold;
  const isInside = (val: number) =>
    keepGreater ? val >= -1e-6 : val <= 1e-6;

  const output: Array<[number, number]> = [];
  for (let i = 0; i < rect.length; i += 1) {
    const cur = rect[i];
    const prev = rect[(i + rect.length - 1) % rect.length];
    const curVal = signedVal(cur[0], cur[1]);
    const prevVal = signedVal(prev[0], prev[1]);
    const curIn = isInside(curVal);
    const prevIn = isInside(prevVal);

    if (curIn !== prevIn) {
      const denom = prevVal - curVal;
      const t = Math.abs(denom) > 1e-9 ? prevVal / denom : 0;
      output.push([
        prev[0] + t * (cur[0] - prev[0]),
        prev[1] + t * (cur[1] - prev[1]),
      ]);
    }
    if (curIn) {
      output.push(cur);
    }
  }

  const deduped: Array<[number, number]> = [];
  for (const pt of output) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= 0.01) {
      deduped.push(pt);
    }
  }
  if (
    deduped.length > 1 &&
    Math.hypot(
      deduped[0][0] - deduped[deduped.length - 1][0],
      deduped[0][1] - deduped[deduped.length - 1][1]
    ) < 0.01
  ) {
    deduped.pop();
  }
  return deduped;
}

function toClipPolygon(points: Array<[number, number]>): string {
  return `polygon(${points.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(", ")})`;
}

function computePeelGeometry(
  width: number,
  height: number,
  peelRatio: number
): PeelGeometry | null {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const foldRatio = Math.min(2, Math.max(0, peelRatio));
  if (foldRatio <= 0.002) return null;

  const diag = Math.hypot(safeW, safeH);
  const ux = safeW / diag;
  const uy = -safeH / diag;
  const crease = (foldRatio * diag) / 2;

  const frontPoints = clipRectByHalfPlane(safeW, safeH, ux, uy, crease, true);
  const backPoints = clipRectByHalfPlane(safeW, safeH, ux, uy, crease, false);

  const a = 1 - 2 * ux * ux;
  const b = -2 * ux * uy;
  const c = b;
  const d = 1 - 2 * uy * uy;
  const k = 2 * (crease + safeH * uy);
  const e = ux * k;
  const f = uy * k;

  const angleDeg = Math.atan2(ux, -uy) * (180 / Math.PI);
  const creasePct = Math.min(100, foldRatio * 50);
  const stop0 = Math.max(0, Math.min(100, creasePct - 14));
  const stop1 = Math.max(0, Math.min(100, creasePct - 3));
  const backOpacity =
    foldRatio <= 1.45 ? 1 : Math.max(0, 1 - (foldRatio - 1.45) / 0.55);

  return {
    foldRatio,
    frontClipPath:
      frontPoints.length >= 3 ? toClipPolygon(frontPoints) : "polygon(0 0, 0 0, 0 0)",
    backClipPath:
      backPoints.length >= 3 ? toClipPolygon(backPoints) : "polygon(0 0, 0 0, 0 0)",
    backTransform: `matrix(${a.toFixed(6)}, ${b.toFixed(6)}, ${c.toFixed(6)}, ${d.toFixed(6)}, ${e.toFixed(2)}, ${f.toFixed(2)})`,
    backBackground: `linear-gradient(${angleDeg.toFixed(1)}deg, #fffaf5 0%, #ffffff ${stop0.toFixed(1)}%, #ffedd5 ${stop1.toFixed(1)}%, #fed7aa ${creasePct.toFixed(1)}%)`,
    backOpacity,
  };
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

interface MemoCardBodyProps {
  card: MemoCardItem;
  cardIndex: number;
  totalCount: number;
  pin: PinWithProfile;
  groupNameById: Record<string, string>;
  currentUserId: string | null;
  isOwner: boolean;
  myComment: PinCommentWithProfile | null;
  interactive: boolean;
  confirmDeletePinId: string | null;
  isDeletingPin: boolean;
  confirmDeleteCommentId: string | null;
  deletingCommentId: string | null;
  onStartDeletePin: (pinId: string) => void;
  onCancelDeletePin: () => void;
  onExecuteDeletePin: () => void;
  onStartDeleteComment: (commentId: string) => void;
  onCancelDeleteComment: () => void;
  onExecuteDeleteComment: (commentId: string) => void;
  onOpenComposer: () => void;
  onRequireAuth?: () => void;
}

function MemoCardContent({
  card,
  cardIndex,
  totalCount,
  pin,
  groupNameById,
  currentUserId,
  isOwner,
  myComment,
  interactive,
  confirmDeletePinId,
  isDeletingPin,
  confirmDeleteCommentId,
  deletingCommentId,
  onStartDeletePin,
  onCancelDeletePin,
  onExecuteDeletePin,
  onStartDeleteComment,
  onCancelDeleteComment,
  onExecuteDeleteComment,
  onOpenComposer,
  onRequireAuth,
}: MemoCardBodyProps) {
  const isAuthorCard = card.kind === "author";
  const isMyCommentCard =
    card.kind === "comment" &&
    Boolean(currentUserId && card.userId === currentUserId);

  return (
    <>
      {/* カード上部：MEMO＋役割/枚数バッジ ＋ 投稿者・日付 */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-zinc-400/80">
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-sm font-black tracking-wide text-brand-orange">
            MEMO
          </span>
          {totalCount > 1 && isAuthorCard && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brand-orange text-white text-[10px] font-extrabold leading-none">
              投稿者
            </span>
          )}
          {isMyCommentCard && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brand-yellow/40 text-amber-900 text-[10px] font-extrabold leading-none">
              あなた
            </span>
          )}
          {totalCount > 1 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-orange/12 text-brand-orange text-[10px] font-extrabold tabular-nums leading-none">
              <Layers className="w-3 h-3 shrink-0" />
              <span>
                {cardIndex + 1} / {totalCount}
              </span>
            </span>
          )}
        </div>
        <p className="text-[11px] sm:text-xs font-bold text-zinc-800 truncate tabular-nums">
          <span>{card.authorName}</span>
          {card.dateLabel && <span className="ml-1.5">{card.dateLabel}</span>}
        </p>
      </div>

      {/* ノート罫線付きメモ本文 */}
      {interactive ? (
        <CustomScrollArea
          scrollClassName="memo-ruled-detail min-h-[6.45rem] max-h-[8.6rem] pr-4 text-[13px] sm:text-sm text-zinc-800 whitespace-pre-wrap break-words select-text"
          trackInsetClassName="top-1 bottom-0 right-0"
        >
          {card.body}
        </CustomScrollArea>
      ) : (
        <div className="memo-ruled-detail min-h-[6.45rem] max-h-[8.6rem] overflow-hidden pr-4 text-[13px] sm:text-sm text-zinc-800 whitespace-pre-wrap break-words">
          {card.body}
        </div>
      )}

      {/* 下部：左ラベル／公開範囲 ＋ 右アクションボタン */}
      <div className="mt-3 flex items-end justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {isAuthorCard ? (
            <>
              {pin.is_public && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-orange/10 text-brand-orange border border-brand-orange/30">
                  <Globe className="w-3 h-3 shrink-0" />
                  <span>全体</span>
                </span>
              )}
              {pin.group_ids.map((gid) => (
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
              {!pin.is_public && pin.group_ids.length === 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-green/10 text-brand-green border border-brand-green/30">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>自分のみ</span>
                </span>
              )}
            </>
          ) : (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-zinc-100 text-zinc-600">
              コメントメモ
            </span>
          )}
        </div>

        <div className="shrink-0">
          {isAuthorCard && isOwner ? (
            confirmDeletePinId === pin.id ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isDeletingPin}
                  onClick={onExecuteDeletePin}
                  className="px-2.5 py-1 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 transition"
                >
                  {isDeletingPin ? "削除中..." : "削除する"}
                </button>
                <button
                  type="button"
                  onClick={onCancelDeletePin}
                  className="px-2 py-1 rounded-xl bg-zinc-100 text-zinc-600 text-xs font-semibold hover:bg-zinc-200 transition"
                >
                  戻る
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onStartDeletePin(pin.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 active:scale-95 transition"
                aria-label="この投稿を削除"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>削除</span>
              </button>
            )
          ) : isMyCommentCard && card.kind === "comment" ? (
            confirmDeleteCommentId === card.commentId ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={deletingCommentId === card.commentId}
                  onClick={() => onExecuteDeleteComment(card.commentId)}
                  className="px-2.5 py-1 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 transition"
                >
                  {deletingCommentId === card.commentId
                    ? "削除中..."
                    : "削除する"}
                </button>
                <button
                  type="button"
                  onClick={onCancelDeleteComment}
                  className="px-2 py-1 rounded-xl bg-zinc-100 text-zinc-600 text-xs font-semibold hover:bg-zinc-200 transition"
                >
                  戻る
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onOpenComposer}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold text-brand-orange bg-brand-orange/10 hover:bg-brand-orange/15 active:scale-95 transition"
                >
                  <Pencil className="w-3 h-3" />
                  <span>編集</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartDeleteComment(card.commentId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 active:scale-95 transition"
                  aria-label="自分のメモを削除"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>削除</span>
                </button>
              </div>
            )
          ) : !isOwner && currentUserId ? (
            <button
              type="button"
              onClick={onOpenComposer}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold bg-brand-orange text-white shadow-sm shadow-brand-orange/25 hover:bg-brand-orange-hover active:scale-95 transition"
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
          ) : !isOwner && !currentUserId ? (
            <button
              type="button"
              onClick={() => onRequireAuth?.()}
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-bold bg-brand-orange/10 text-brand-orange border border-brand-orange/30 hover:bg-brand-orange/15 active:scale-95 transition"
            >
              <LogIn className="w-3 h-3" />
              <span>ログインしてメモを書く</span>
            </button>
          ) : null}
        </div>
      </div>
    </>
  );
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
  const [confirmDeletePinId, setConfirmDeletePinId] = useState<string | null>(
    null
  );
  const [isDeletingPin, setIsDeletingPin] = useState(false);
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<
    string | null
  >(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null
  );
  const [isComposerOpen, setIsComposerOpen] = useState(false);
  const [peeledCount, setPeeledCount] = useState(0);
  const [peelRatio, setPeelRatio] = useState(0);
  const [cardSize, setCardSize] = useState({ width: 380, height: 150 });
  const [isDragging, setIsDragging] = useState(false);
  const [isFlyingOut, setIsFlyingOut] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [remoteCommentsByPinId, setRemoteCommentsByPinId] = useState<
    Record<string, PinCommentWithProfile[]>
  >({});

  const backdropPointerDownRef = useRef(false);
  const pointerStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    cardWidth: number;
    cardHeight: number;
    scrollEl: HTMLElement | null;
    startScrollTop: number;
    mode: "pending" | "scroll" | "peel" | "ignore";
  } | null>(null);
  const peelRatioRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const flyTimerRef = useRef<number | null>(null);
  const restoreTimerRef = useRef<number | null>(null);

  const pins = clusterNode.pins;
  const safeIndex = Math.min(activeIndex, pins.length - 1);
  const currentPin = pins[safeIndex];
  const hasMultiplePins = pins.length > 1;
  const isOwner = Boolean(
    currentUserId && currentPin.user_id === currentUserId
  );

  const isRemote = isRemotePinId(currentPin.id, isSupabaseReady);
  const comments: PinCommentWithProfile[] = useMemo(
    () =>
      isRemote
        ? (remoteCommentsByPinId[currentPin.id] ?? [])
        : (demoCommentsByPinId?.[currentPin.id] ?? []),
    [currentPin.id, demoCommentsByPinId, isRemote, remoteCommentsByPinId]
  );

  const myComment = currentUserId
    ? (comments.find((c) => c.user_id === currentUserId) ?? null)
    : null;

  const pinTopic = getResolvedPinTopic(currentPin);
  const authorName = currentPin.profiles?.name || "フィールドワーカー";
  const formattedDate = formatPinDate(currentPin.created_at);

  const memoCards: MemoCardItem[] = useMemo(() => {
    const authorCard: MemoCardItem = {
      kind: "author",
      id: `author-${currentPin.id}`,
      authorName,
      dateLabel: formattedDate,
      body: currentPin.caption || "",
    };
    const commentCards: MemoCardItem[] = comments.map((comment) => ({
      kind: "comment",
      id: comment.id,
      commentId: comment.id,
      userId: comment.user_id,
      authorName: comment.profiles?.name || "フィールドワーカー",
      dateLabel: formatPinDate(comment.updated_at || comment.created_at),
      body: comment.body,
    }));
    return [authorCard, ...commentCards];
  }, [authorName, comments, currentPin.caption, currentPin.id, formattedDate]);

  const totalMemoCount = memoCards.length;
  const safePeeledCount = Math.min(
    peeledCount,
    Math.max(0, totalMemoCount - 1)
  );
  const currentCard = memoCards[safePeeledCount];
  const nextCard = memoCards[safePeeledCount + 1] ?? null;
  const hasThirdCard = safePeeledCount + 2 < totalMemoCount;

  const cancelPeelRaf = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const setPeelState = (value: number) => {
    peelRatioRef.current = value;
    setPeelRatio(value);
  };

  const clearAnimationTimers = useCallback(() => {
    cancelPeelRaf();
    if (flyTimerRef.current !== null) {
      window.clearTimeout(flyTimerRef.current);
      flyTimerRef.current = null;
    }
    if (restoreTimerRef.current !== null) {
      window.clearTimeout(restoreTimerRef.current);
      restoreTimerRef.current = null;
    }
  }, [cancelPeelRaf]);

  useEffect(() => {
    return () => {
      clearAnimationTimers();
    };
  }, [clearAnimationTimers]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (isComposerOpen) {
        setIsComposerOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isComposerOpen, onClose]);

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
          return;
        }
        const rows = (data ?? []) as unknown as PinCommentWithProfile[];
        setRemoteCommentsByPinId((prev) => ({
          ...prev,
          [pinId]: rows,
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [currentPin.id, isRemote]);

  const animatePeelBack = (fromRatio: number) => {
    cancelPeelRaf();
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (fromRatio <= 0.001 || prefersReducedMotion) {
      setPeelState(0);
      return;
    }

    const duration = Math.max(140, Math.min(260, fromRatio * 200));
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextRatio = fromRatio * (1 - eased);
      if (t >= 1) {
        rafIdRef.current = null;
        setPeelState(0);
        return;
      }
      setPeelState(nextRatio);
      rafIdRef.current = window.requestAnimationFrame(step);
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  };

  const animatePeelOut = (fromRatio: number) => {
    cancelPeelRaf();
    setIsFlyingOut(true);

    const finishOut = () => {
      setPeeledCount((prev) => prev + 1);
      setIsFlyingOut(false);
      setPeelState(0);
      setConfirmDeletePinId(null);
      setConfirmDeleteCommentId(null);
    };

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) {
      finishOut();
      return;
    }

    const target = 2.0;
    const remaining = Math.max(0, target - fromRatio);
    const duration = Math.max(120, Math.min(340, remaining * 220));
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const nextRatio = fromRatio + (target - fromRatio) * eased;
      if (t >= 1) {
        rafIdRef.current = null;
        finishOut();
        return;
      }
      setPeelState(nextRatio);
      rafIdRef.current = window.requestAnimationFrame(step);
    };

    rafIdRef.current = window.requestAnimationFrame(step);
  };

  const resetPerPinUi = () => {
    clearAnimationTimers();
    pointerStateRef.current = null;
    setConfirmDeletePinId(null);
    setConfirmDeleteCommentId(null);
    setIsExpanded(false);
    setIsComposerOpen(false);
    setPeeledCount(0);
    setPeelState(0);
    setIsDragging(false);
    setIsFlyingOut(false);
    setIsRestoring(false);
  };

  const goPrev = () => {
    resetPerPinUi();
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : pins.length - 1));
  };

  const goNext = () => {
    resetPerPinUi();
    setActiveIndex((prev) => (prev < pins.length - 1 ? prev + 1 : 0));
  };

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFlyingOut || isRestoring) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (isInteractiveTarget(e.target)) return;

    cancelPeelRaf();

    const rect = e.currentTarget.getBoundingClientRect();
    const cardWidth = Math.max(1, rect.width);
    const cardHeight = Math.max(1, rect.height);
    setCardSize((prev) =>
      Math.abs(prev.width - cardWidth) > 0.5 ||
      Math.abs(prev.height - cardHeight) > 0.5
        ? { width: cardWidth, height: cardHeight }
        : prev
    );

    const scrollEl = findScrollableContainer(e.target, e.currentTarget);

    pointerStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      cardWidth,
      cardHeight,
      scrollEl,
      startScrollTop: scrollEl ? scrollEl.scrollTop : 0,
      mode: "pending",
    };
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = pointerStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;

    if (state.mode === "pending") {
      if (Math.abs(dy) < 8 && Math.abs(dx) < 8) return;
      if (Math.abs(dy) > Math.abs(dx) * 1.2) {
        const canScroll = state.scrollEl
          ? dy < 0
            ? state.scrollEl.scrollTop <
              state.scrollEl.scrollHeight - state.scrollEl.clientHeight - 1
            : state.scrollEl.scrollTop > 1
          : false;

        if (canScroll) {
          state.mode = "scroll";
          return;
        }
      }

      state.mode = "peel";
      setIsDragging(true);
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Pointer capture 非対応環境は無視
        }
      }
    }

    if (state.mode === "scroll") {
      if (state.scrollEl) {
        state.scrollEl.scrollTop = state.startScrollTop - dy;
      }
      return;
    }

    if (state.mode !== "peel") return;
    // 左下 -> 右上方向への射影 (右下・左上の直交成分を抑えつつ対角線長で正規化)
    const diag = Math.hypot(state.cardWidth, state.cardHeight);
    const ux = state.cardWidth / diag;
    const uy = -state.cardHeight / diag;
    const rawProj = dx * ux + dy * uy;
    const rawRatio = rawProj / diag;

    if (rawRatio <= 0) {
      setPeelState(0);
      return;
    }

    if (nextCard) {
      // 右上角の最後まで手でめくり切ったタイミングで次のメモへ確定する
      if (rawRatio >= 1.92) {
        pointerStateRef.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
        setIsDragging(false);
        animatePeelOut(Math.min(2.0, rawRatio));
        return;
      }
      setPeelState(rawRatio);
    } else {
      // 最後の1枚はめくれないことを示すラバーバンド抵抗
      setPeelState(Math.min(0.16, rawRatio * 0.22));
    }
  };

  const finishCardPointer = (
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean
  ) => {
    const state = pointerStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    pointerStateRef.current = null;

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    setIsDragging(false);

    if (state.mode !== "peel" || cancelled) {
      animatePeelBack(peelRatioRef.current);
      return;
    }

    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    const diag = Math.hypot(state.cardWidth, state.cardHeight);
    const ux = state.cardWidth / diag;
    const uy = -state.cardHeight / diag;
    const rawProj = dx * ux + dy * uy;
    const rawRatio = rawProj / diag;
    const elapsed = Date.now() - state.startTime;

    if (nextCard && (rawRatio >= 0.72 || (rawProj >= 48 && elapsed < 260))) {
      animatePeelOut(peelRatioRef.current);
    } else {
      animatePeelBack(peelRatioRef.current);
    }
  };

  const handleRestoreAll = () => {
    if (safePeeledCount === 0 || isFlyingOut) return;
    clearAnimationTimers();
    pointerStateRef.current = null;
    setIsDragging(false);
    setPeelState(0);
    setPeeledCount(0);
    setConfirmDeletePinId(null);
    setConfirmDeleteCommentId(null);
    setIsRestoring(true);
    restoreTimerRef.current = window.setTimeout(() => {
      restoreTimerRef.current = null;
      setIsRestoring(false);
    }, 320);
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
    setDeletingCommentId(commentId);
    try {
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
      } else {
        const nextList = comments.filter((c) => c.id !== commentId);
        onDemoCommentsChange?.(targetPinId, nextList);
      }
      setConfirmDeleteCommentId(null);
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleExecuteDeletePin = async () => {
    setIsDeletingPin(true);
    try {
      await onDeletePin(currentPin);
      resetPerPinUi();
      if (pins.length <= 1) onClose();
      else setActiveIndex(0);
    } finally {
      setIsDeletingPin(false);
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

  const peelGeometry = computePeelGeometry(
    cardSize.width,
    cardSize.height,
    peelRatio
  );

  const frontFaceStyle: React.CSSProperties = peelGeometry
    ? {
        clipPath: peelGeometry.frontClipPath,
      }
    : {};

  const revealProgress = Math.min(1, Math.max(0, peelRatio / 1.2));
  const nextCardStyle: React.CSSProperties = {
    transform: `translate3d(${((1 - revealProgress) * -4).toFixed(2)}px, ${((1 - revealProgress) * 7).toFixed(2)}px, 0) scale(${(0.965 + revealProgress * 0.035).toFixed(4)}) rotate(${((1 - revealProgress) * -1).toFixed(2)}deg)`,
    transition:
      isDragging || peelRatio > 0
        ? "none"
        : "transform 230ms cubic-bezier(0.22, 1, 0.36, 1)",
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
            className="w-full h-full max-h-[395px]"
            onClick={(e) => e.stopPropagation()}
          >
            <PinDetail3DViewer
              pin={currentPin}
              preloadPins={pins}
              isExpanded={isExpanded}
              onToggleExpanded={() => setIsExpanded((prev) => !prev)}
            />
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

        {/* 下部：指でめくれる重ねメモスタック（先頭は常に投稿者） */}
        <div
          className="relative shrink-0 mt-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          {hasThirdCard && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 inset-y-0 z-[1] rounded-[28px] bg-white/80 border border-orange-200/60 shadow-[0_8px_20px_rgba(160,60,0,0.14)] -translate-x-1.5 translate-y-2.5 scale-[0.94] -rotate-[1.6deg]"
            />
          )}

          {nextCard && (
            <div
              aria-hidden="true"
              style={nextCardStyle}
              className="pointer-events-none absolute inset-0 z-[5] rounded-[28px] bg-white text-zinc-900 shadow-[0_8px_24px_rgba(160,60,0,0.16)] border border-orange-100 px-6 pt-5 pb-4"
            >
              <MemoCardContent
                card={nextCard}
                cardIndex={safePeeledCount + 1}
                totalCount={totalMemoCount}
                pin={currentPin}
                groupNameById={groupNameById}
                currentUserId={currentUserId}
                isOwner={isOwner}
                myComment={myComment}
                interactive={false}
                confirmDeletePinId={null}
                isDeletingPin={false}
                confirmDeleteCommentId={null}
                deletingCommentId={null}
                onStartDeletePin={() => {}}
                onCancelDeletePin={() => {}}
                onExecuteDeletePin={() => {}}
                onStartDeleteComment={() => {}}
                onCancelDeleteComment={() => {}}
                onExecuteDeleteComment={() => {}}
                onOpenComposer={() => {}}
              />
            </div>
          )}

          <div
            onPointerDown={handleCardPointerDown}
            onPointerMove={handleCardPointerMove}
            onPointerUp={(e) => finishCardPointer(e, false)}
            onPointerCancel={(e) => finishCardPointer(e, true)}
            className={`relative z-10 origin-top-right touch-none overflow-visible ${
              isRestoring ? "animate-memo-stack-return" : ""
            } ${nextCard ? "cursor-grab active:cursor-grabbing" : ""}`}
          >
            <div
              style={frontFaceStyle}
              className="relative rounded-[28px] bg-white text-zinc-900 shadow-[0_10px_30px_rgba(160,60,0,0.2)] px-6 pt-5 pb-4"
            >
              {nextCard && !peelGeometry && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 left-0 z-20 w-5 h-5 rounded-bl-[28px] overflow-hidden"
                >
                  <div
                    style={{
                      background:
                        "linear-gradient(45deg, rgba(255, 237, 213, 0.92) 48%, rgba(253, 186, 116, 0.52) 50%, rgba(255, 255, 255, 0) 53%)",
                    }}
                    className="w-full h-full"
                  />
                </div>
              )}
              <MemoCardContent
                card={currentCard}
                cardIndex={safePeeledCount}
                totalCount={totalMemoCount}
                pin={currentPin}
                groupNameById={groupNameById}
                currentUserId={currentUserId}
                isOwner={isOwner}
                myComment={myComment}
                interactive={true}
                confirmDeletePinId={confirmDeletePinId}
                isDeletingPin={isDeletingPin}
                confirmDeleteCommentId={confirmDeleteCommentId}
                deletingCommentId={deletingCommentId}
                onStartDeletePin={(id) => setConfirmDeletePinId(id)}
                onCancelDeletePin={() => setConfirmDeletePinId(null)}
                onExecuteDeletePin={() => void handleExecuteDeletePin()}
                onStartDeleteComment={(id) => setConfirmDeleteCommentId(id)}
                onCancelDeleteComment={() => setConfirmDeleteCommentId(null)}
                onExecuteDeleteComment={(id) => void handleDeleteComment(id)}
                onOpenComposer={() => setIsComposerOpen(true)}
                onRequireAuth={onRequireAuth}
              />
            </div>

            {peelGeometry && (
              <div
                aria-hidden="true"
                style={{
                  opacity: peelGeometry.backOpacity,
                  filter: "drop-shadow(-4px 6px 12px rgba(160, 60, 0, 0.22))",
                }}
                className="pointer-events-none absolute inset-0 z-20"
              >
                <div
                  style={{
                    clipPath: peelGeometry.backClipPath,
                    transform: peelGeometry.backTransform,
                    transformOrigin: "0 0",
                    background: peelGeometry.backBackground,
                  }}
                  className="w-full h-full rounded-[28px] border border-orange-200/70"
                />
              </div>
            )}
          </div>
        </div>

        {/* 下部操作エリア：「元に戻す」ボタン ＋ めくりガイド */}
        <div
          data-detail-backdrop="true"
          className="shrink-0 mt-3 min-h-[28px] flex flex-wrap items-center justify-center gap-2.5"
        >
          {safePeeledCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleRestoreAll();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-white text-brand-orange text-xs font-extrabold shadow-[0_4px_12px_rgba(160,60,0,0.2)] hover:bg-white/95 active:scale-95 transition"
            >
              <RotateCcw className="w-3.5 h-3.5 stroke-[2.4]" />
              <span>元に戻す</span>
            </button>
          )}

          {nextCard && (
            <p className="pointer-events-none text-[11px] font-medium tracking-wide text-white/85">
              {safePeeledCount === 0
                ? `左下から右上へめくって他のメモを見る（全${totalMemoCount}枚）`
                : "左下から右上へめくって次のメモを見る"}
            </p>
          )}
        </div>
      </div>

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
      key={clusterNode.clusterId}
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
