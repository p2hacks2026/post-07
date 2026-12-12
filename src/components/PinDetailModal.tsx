"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  Lock,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { CustomScrollArea } from "@/components/CustomScrollArea";
import { PinDetail3DViewer } from "@/components/PinDetail3DViewer";
import { getDailyTopic } from "@/lib/daily-topics";
import type { ClusterNodeItem, PinWithProfile } from "@/types/database";

interface PinDetailModalProps {
  clusterNode: ClusterNodeItem | null;
  currentUserId: string | null;
  groupNameById: Record<string, string>;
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

function getTopicForPin(createdAt: string): string {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return getDailyTopic();
  }
  return getDailyTopic(date);
}

interface PinDetailModalContentProps {
  clusterNode: ClusterNodeItem;
  currentUserId: string | null;
  groupNameById: Record<string, string>;
  onClose: () => void;
  onDeletePin: (pin: PinWithProfile) => Promise<void>;
}

function PinDetailModalContent({
  clusterNode,
  currentUserId,
  groupNameById,
  onClose,
  onDeletePin,
}: PinDetailModalContentProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const backdropPointerDownRef = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const pins = clusterNode.pins;
  const safeIndex = Math.min(activeIndex, pins.length - 1);
  const currentPin = pins[safeIndex];
  const hasMultiplePins = pins.length > 1;
  const isOwner = Boolean(
    currentUserId && currentPin.user_id === currentUserId
  );

  const pinTopic = getTopicForPin(currentPin.created_at);
  const authorName = currentPin.profiles?.name || "フィールドワーカー";
  const formattedDate = formatPinDate(currentPin.created_at);

  const goPrev = () => {
    setConfirmDeleteId(null);
    setIsExpanded(false);
    setActiveIndex((prev) => (prev > 0 ? prev - 1 : pins.length - 1));
  };

  const goNext = () => {
    setConfirmDeleteId(null);
    setIsExpanded(false);
    setActiveIndex((prev) => (prev < pins.length - 1 ? prev + 1 : 0));
  };

  const handleCardTouchStart = (e: React.TouchEvent) => {
    if (!hasMultiplePins) return;
    setTouchStartX(e.touches[0].clientX);
  };

  const handleCardTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX === null || !hasMultiplePins) return;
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
      setIsExpanded(false);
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
        className="w-full max-w-[440px] mx-auto flex-1 min-h-0 flex flex-col px-5 pt-[max(1.25rem,calc(env(safe-area-inset-top)+0.75rem))] sm:pt-[max(1.5rem,calc(env(safe-area-inset-top)+0.75rem))] pb-[max(1.75rem,calc(env(safe-area-inset-bottom)+1rem))]"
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
          className="relative flex-1 min-h-[210px] w-full flex items-center justify-center mb-1.5"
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
          className="pointer-events-none shrink-0 text-center text-[11px] sm:text-xs font-normal tracking-wide text-white/75 mb-2.5"
        >
          {isExpanded ? "ダブルタップで折りたたみ" : "ダブルタップで展開"}
        </p>

        {/* 重なりピン時のページインジケータ */}
        {hasMultiplePins && (
          <div
            data-detail-backdrop="true"
            className="shrink-0 flex items-center justify-center gap-1.5 mb-2.5"
          >
            {pins.map((p, idx) => (
              <button
                key={p.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDeleteId(null);
                  setIsExpanded(false);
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

        {/* 下部：白いノート罫線付きMEMOカード */}
        <div
          className="shrink-0 rounded-[28px] bg-white text-zinc-900 shadow-[0_10px_30px_rgba(160,60,0,0.2)] px-6 pt-5 pb-4"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={handleCardTouchStart}
          onTouchEnd={handleCardTouchEnd}
        >
          {/* カード上部：MEMO ＋ 投稿者・日付 */}
          <div className="flex items-baseline justify-between gap-3 pb-1.5 border-b border-zinc-400/80">
            <span className="text-sm font-black tracking-wide text-brand-orange shrink-0">
              MEMO
            </span>
            <p className="text-[11px] sm:text-xs font-bold text-zinc-800 truncate tabular-nums">
              <span>{authorName}</span>
              {formattedDate && <span className="ml-1.5">{formattedDate}</span>}
            </p>
          </div>

          {/* ノート罫線付きメモ本文（空でも常に罫線を表示） */}
          <CustomScrollArea
            scrollClassName="memo-ruled-detail min-h-[6.45rem] max-h-[8.6rem] pr-4 text-[13px] sm:text-sm text-zinc-800 whitespace-pre-wrap break-words select-text"
            trackInsetClassName="top-1 bottom-0 right-0"
          >
            {currentPin.caption || ""}
          </CustomScrollArea>

          {/* 下部：公開範囲・グループ名（左）＋ 削除ボタン（右下） */}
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

            {isOwner && (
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
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function PinDetailModal({
  clusterNode,
  currentUserId,
  groupNameById,
  onClose,
  onDeletePin,
}: PinDetailModalProps) {
  if (!clusterNode || clusterNode.pins.length === 0) return null;

  return (
    <PinDetailModalContent
      key={clusterNode.clusterId}
      clusterNode={clusterNode}
      currentUserId={currentUserId}
      groupNameById={groupNameById}
      onClose={onClose}
      onDeletePin={onDeletePin}
    />
  );
}
