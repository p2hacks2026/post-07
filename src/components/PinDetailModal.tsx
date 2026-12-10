"use client";

import React, { useRef, useState } from "react";
import {
  Box,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Globe,
  Hash,
  Image as ImageIcon,
  Layers,
  Lock,
  MapPin,
  Rotate3d,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { PinDetail3DViewer } from "@/components/PinDetail3DViewer";
import type { ClusterNodeItem, PinWithProfile } from "@/types/database";

interface PinDetailModalProps {
  clusterNode: ClusterNodeItem | null;
  currentUserId: string | null;
  groupNameById: Record<string, string>;
  onClose: () => void;
  onDeletePin: (pin: PinWithProfile) => Promise<void>;
  onSelectTag?: (tag: string) => void;
}

export function PinDetailModal({
  clusterNode,
  currentUserId,
  groupNameById,
  onClose,
  onDeletePin,
  onSelectTag,
}: PinDetailModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [viewMode, setViewMode] = useState<"3d" | "image">("3d");
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const backdropPointerDownRef = useRef(false);

  if (!clusterNode || clusterNode.pins.length === 0) return null;

  const pins = clusterNode.pins;
  const safeIndex = Math.min(activeIndex, pins.length - 1);
  const currentPin = pins[safeIndex];
  const isOwner = Boolean(
    currentUserId && currentPin.user_id === currentUserId
  );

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
      onPointerDown={(e) => {
        backdropPointerDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropPointerDownRef.current && e.target === e.currentTarget) {
          onClose();
        }
        backdropPointerDownRef.current = false;
      }}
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

        <div
          className="relative bg-gradient-to-b from-zinc-900 via-zinc-950 to-zinc-900 flex items-center justify-center h-[48vh] min-h-[300px] max-h-[440px] w-full overflow-hidden"
          onTouchStart={(e) => {
            if (viewMode === "3d") e.stopPropagation();
          }}
          onTouchEnd={(e) => {
            if (viewMode === "3d") e.stopPropagation();
          }}
        >
          {viewMode === "3d" ? (
            <PinDetail3DViewer pin={currentPin} />
          ) : currentPin.image_url ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={currentPin.image_url}
              alt={currentPin.caption || "気づき画像"}
              className="w-full h-full object-contain select-none"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
              <ImageIcon className="w-8 h-8 opacity-60" />
              <span>写真を読み込めませんでした</span>
            </div>
          )}

          {viewMode === "3d" && (
            <div className="absolute top-3 left-3 pointer-events-none flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/55 text-white/90 text-[11px] font-medium backdrop-blur-xs">
              <Rotate3d className="w-3.5 h-3.5 text-orange-400" />
              <span>スワイプで3D回転</span>
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              setViewMode((prev) => (prev === "3d" ? "image" : "3d"))
            }
            className="absolute top-3 right-3 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white text-xs font-semibold backdrop-blur-xs shadow-md transition"
            title={viewMode === "3d" ? "元の写真を表示" : "3Dモデルを表示"}
          >
            {viewMode === "3d" ? (
              <>
                <ImageIcon className="w-3.5 h-3.5" />
                <span>写真</span>
              </>
            ) : (
              <>
                <Box className="w-3.5 h-3.5" />
                <span>3D</span>
              </>
            )}
          </button>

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

          <div className="flex flex-wrap items-center gap-1.5">
            {currentPin.is_public && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-orange-50 text-orange-700 border border-orange-200">
                <Globe className="w-3 h-3" />
                <span>全体</span>
              </span>
            )}
            {currentPin.group_ids.map((gid) => (
              <span
                key={gid}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"
              >
                <Users className="w-3 h-3 shrink-0" />
                <span className="max-w-[160px] truncate">
                  {groupNameById[gid] ?? "グループ"}
                </span>
              </span>
            ))}
            {!currentPin.is_public && currentPin.group_ids.length === 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                <Lock className="w-3 h-3" />
                <span>自分のみ</span>
              </span>
            )}
          </div>

          {currentPin.caption && (
            <p className="text-sm text-zinc-800 leading-relaxed whitespace-pre-wrap bg-zinc-50 p-3.5 rounded-2xl border border-zinc-100">
              {currentPin.caption}
            </p>
          )}

          {currentPin.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {currentPin.tags.map((tag) =>
                onSelectTag ? (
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
                ) : (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700"
                  >
                    <Hash className="w-3 h-3" />
                    <span>{tag}</span>
                  </span>
                ),
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
