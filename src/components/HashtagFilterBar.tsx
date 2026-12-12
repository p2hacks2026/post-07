"use client";

import React from "react";
import { Hash, Sparkles, X } from "lucide-react";

interface HashtagFilterBarProps {
  allTags: { tag: string; count: number }[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  onClearTags: () => void;
  totalPinCount: number;
  filteredPinCount: number;
}

export function HashtagFilterBar({
  allTags,
  selectedTags,
  onToggleTag,
  onClearTags,
  totalPinCount,
  filteredPinCount,
}: HashtagFilterBarProps) {
  const isAllSelected = selectedTags.length === 0;

  return (
    <div className="w-full overflow-x-auto no-scrollbar py-1.5 px-3">
      <div className="flex items-center gap-2 min-w-max">
        <button
          type="button"
          onClick={onClearTags}
          className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold shadow-sm transition-all active:scale-95 ${
            isAllSelected
              ? "bg-brand-orange text-white shadow-brand-orange/30 ring-2 ring-white/80"
              : "bg-white/95 text-zinc-700 hover:bg-white border border-zinc-200/80"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>すべて</span>
          <span
            className={`px-1.5 py-0.2 rounded-full text-[11px] ${
              isAllSelected
                ? "bg-white/25 text-white"
                : "bg-zinc-100 text-zinc-600"
            }`}
          >
            {totalPinCount}
          </span>
        </button>

        {selectedTags.length > 0 && (
          <button
            type="button"
            onClick={onClearTags}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-medium bg-zinc-900/90 text-white shadow-sm hover:bg-zinc-800 active:scale-95"
            title="絞り込みを解除"
          >
            <span>OR検索中: {filteredPinCount}件</span>
            <X className="w-3.5 h-3.5 text-zinc-300" />
          </button>
        )}

        {allTags.map(({ tag, count }) => {
          const isSelected = selectedTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => onToggleTag(tag)}
              className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold shadow-sm transition-all active:scale-95 ${
                isSelected
                  ? "bg-brand-green text-white shadow-brand-green/30 ring-2 ring-white/80"
                  : "bg-white/95 text-zinc-700 hover:bg-white border border-zinc-200/80"
              }`}
            >
              <Hash className="w-3 h-3 opacity-75" />
              <span>{tag}</span>
              <span
                className={`ml-0.5 px-1.5 rounded-full text-[10px] ${
                  isSelected
                    ? "bg-white/25 text-white"
                    : "bg-zinc-100 text-zinc-500"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
