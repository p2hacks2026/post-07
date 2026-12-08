"use client";

import React, { useEffect, useState } from "react";
import {
  Camera,
  Hash,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  convertToWebpBlob,
  generateThumbnailBlob,
  normalizeHashtag,
  normalizeTagList,
} from "@/lib/image-utils";
import type { DailyTheme } from "@/lib/themes";
import type { PinWithProfile, ProfileRow } from "@/types/database";

interface PostPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
  profile: ProfileRow | null;
  isSupabaseReady: boolean;
  existingTags: string[];
  activeTheme: DailyTheme;
  defaultCenter: { lat: number; lng: number };
  onPinCreated: (newPin: PinWithProfile) => void;
}

export function PostPinModal({
  isOpen,
  onClose,
  userId,
  profile,
  isSupabaseReady,
  existingTags,
  activeTheme,
  defaultCenter,
  onPinCreated,
}: PostPinModalProps) {
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [tagInput, setTagInput] = useState("");
  const [selectedTags, setSelectedTags] = useState<string[]>(() => [
    activeTheme.tag,
  ]);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [gpsStatus, setGpsStatus] = useState<"idle" | "loading" | "ok" | "err">(
    "idle"
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeCoords = coords ?? defaultCenter;

  const fetchCurrentGps = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("err");
      return;
    }
    setGpsStatus("loading");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsStatus("ok");
      },
      () => {
        setGpsStatus("err");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 }
    );
  };

  useEffect(() => {
    if (!isOpen) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsStatus("ok");
      },
      () => {
        setGpsStatus("err");
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 }
    );
  }, [isOpen]);

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
    setErrorMsg(null);
  };

  const handleAddTagFromInput = () => {
    const parts = tagInput.split(/[\s,、]+/);
    const next = normalizeTagList([...selectedTags, ...parts]);
    setSelectedTags(next);
    setTagInput("");
  };

  const handleToggleSuggestTag = (rawTag: string) => {
    const tag = normalizeHashtag(rawTag);
    if (!tag) return;
    if (selectedTags.includes(tag)) {
      setSelectedTags(selectedTags.filter((t) => t !== tag));
    } else {
      setSelectedTags([...selectedTags, tag]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageFile || !imagePreview) {
      setErrorMsg("写真を選択または撮影してください");
      return;
    }

    const extraParts = tagInput.trim() ? tagInput.split(/[\s,、]+/) : [];
    const finalTags = normalizeTagList([...selectedTags, ...extraParts]);

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const [origBlob, thumbBlob] = await Promise.all([
        convertToWebpBlob(imageFile),
        generateThumbnailBlob(imageFile, 384, 0.85),
      ]);
      const origPreviewUrl = URL.createObjectURL(origBlob);
      const thumbPreviewUrl = URL.createObjectURL(thumbBlob);

      const uid = crypto.randomUUID();

      if (!isSupabaseReady || !userId) {
        // デモモード（ローカル即時投稿）
        const localPin: PinWithProfile = {
          id: `local-pin-${uid}`,
          user_id: userId || "demo-local-user",
          image_url: origPreviewUrl,
          thumbnail_url: thumbPreviewUrl,
          latitude: activeCoords.lat,
          longitude: activeCoords.lng,
          caption: caption.trim() || null,
          tags: finalTags,
          created_at: new Date().toISOString(),
          profiles: {
            id: userId || "demo-local-user",
            name: profile?.name || "ゲストワーカー",
            icon_url: profile?.icon_url ?? null,
          },
        };
        onPinCreated(localPin);
        resetFormAndClose();
        return;
      }

      const supabase = createClient();
      const origType = origBlob.type || "image/webp";
      const thumbType = thumbBlob.type || "image/webp";
      const origExt = origType === "image/webp" ? "webp" : "jpg";
      const thumbExt = thumbType === "image/webp" ? "webp" : "jpg";
      const origPath = `${userId}/${uid}-orig.${origExt}`;
      const thumbPath = `${userId}/${uid}-thumb.${thumbExt}`;

      const [{ error: origErr }, { error: thumbErr }] = await Promise.all([
        supabase.storage.from("pin-images").upload(origPath, origBlob, {
          contentType: origType,
          upsert: false,
        }),
        supabase.storage.from("pin-images").upload(thumbPath, thumbBlob, {
          contentType: thumbType,
          upsert: false,
        }),
      ]);

      if (origErr) throw origErr;
      if (thumbErr) throw thumbErr;

      const { data: origUrlData } = supabase.storage
        .from("pin-images")
        .getPublicUrl(origPath);
      const { data: thumbUrlData } = supabase.storage
        .from("pin-images")
        .getPublicUrl(thumbPath);

      const { data: inserted, error: insertErr } = await supabase
        .from("pins")
        .insert({
          user_id: userId,
          image_url: origUrlData.publicUrl,
          thumbnail_url: thumbUrlData.publicUrl,
          latitude: activeCoords.lat,
          longitude: activeCoords.lng,
          caption: caption.trim() || null,
          tags: finalTags,
        })
        .select("*, profiles(id, name, icon_url)")
        .single();

      if (insertErr) throw insertErr;
      if (inserted) {
        onPinCreated(inserted as unknown as PinWithProfile);
      }
      resetFormAndClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "気づきの投稿に失敗しました"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetFormAndClose = () => {
    setImageFile(null);
    setImagePreview(null);
    setCaption("");
    setTagInput("");
    setSelectedTags([activeTheme.tag]);
    setErrorMsg(null);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={resetFormAndClose}
    >
      <div
        className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white text-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100">
          <div className="flex items-center gap-2">
            <span className="w-7 h-7 rounded-full bg-orange-500 text-white font-black flex items-center justify-center text-sm">
              !
            </span>
            <h2 className="text-base font-bold">新しい「気づき」を投稿</h2>
          </div>
          <button
            type="button"
            onClick={resetFormAndClose}
            className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-5 overflow-y-auto space-y-4"
        >
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-orange-50/90 border border-orange-200/80">
            <span
              className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold text-white ${activeTheme.accentColor}`}
            >
              <Sparkles className="w-3 h-3" />
              <span>{activeTheme.dayLabel}</span>
            </span>
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-zinc-900">
                お題：{activeTheme.title}
              </p>
              <p className="text-[11px] text-zinc-600 mt-0.5">
                {activeTheme.prompt}（<span className="font-semibold text-indigo-700">#{activeTheme.tag}</span> が自動付与されます）
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1.5">
              1. 気づきの写真（カメラ撮影・ライブラリ選択）
            </label>
            <label className="relative flex flex-col items-center justify-center w-full h-48 rounded-2xl border-2 border-dashed border-zinc-300 bg-zinc-50 hover:bg-zinc-100 cursor-pointer overflow-hidden transition">
              {imagePreview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imagePreview}
                  alt="Preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-zinc-500">
                  <div className="p-3 rounded-full bg-orange-100 text-orange-600">
                    <Camera className="w-6 h-6" />
                  </div>
                  <span className="text-xs font-semibold">
                    タップしてカメラを起動・写真を選択
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    3Dピン表示用の軽量サムネイルも自動生成されます
                  </span>
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleImageSelect}
                className="hidden"
              />
            </label>
          </div>

          <div className="flex items-center justify-between p-3 rounded-2xl bg-zinc-50 border border-zinc-200/80">
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-orange-500 shrink-0" />
              <div className="text-xs">
                <p className="font-bold text-zinc-800">
                  {gpsStatus === "loading"
                    ? "現在地(GPS)を取得中..."
                    : gpsStatus === "ok"
                      ? "現在地(GPS)を取得しました"
                      : "マップ中心座標を使用中"}
                </p>
                <p className="text-[11px] text-zinc-500 font-mono">
                  {activeCoords.lat.toFixed(5)}, {activeCoords.lng.toFixed(5)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchCurrentGps}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-zinc-200 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
            >
              <Navigation className="w-3.5 h-3.5 text-indigo-600" />
              <span>現在地を再取得</span>
            </button>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 mb-1">
              2. 気づきメモ
            </label>
            <textarea
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="現地で見つけた工夫、人の動き、空間の特徴などをメモ..."
              className="w-full px-3.5 py-2.5 rounded-2xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700">
              3. ハッシュタグ（班名・調査テーマなど）
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddTagFromInput();
                  }
                }}
                placeholder="例: #A班 #ストリート観察"
                className="flex-1 px-3.5 py-2 rounded-xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
              />
              <button
                type="button"
                onClick={handleAddTagFromInput}
                className="flex items-center gap-1 px-3 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>追加</span>
              </button>
            </div>

            {selectedTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedTags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-600 text-white"
                  >
                    <Hash className="w-3 h-3" />
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleToggleSuggestTag(tag)}
                      className="ml-0.5 hover:text-indigo-200"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {existingTags.length > 0 && (
              <div className="pt-1">
                <p className="text-[11px] text-zinc-500 mb-1.5">
                  既存のタグからタップして選択：
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {existingTags.map((tag) => {
                    const active = selectedTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleToggleSuggestTag(tag)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                          active
                            ? "bg-indigo-50 border-indigo-400 text-indigo-700 font-semibold"
                            : "bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-zinc-100"
                        }`}
                      >
                        <Hash className="w-3 h-3 opacity-70" />
                        <span>{tag}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={resetFormAndClose}
              disabled={isSubmitting}
              className="px-4 py-3.5 rounded-2xl border border-zinc-200 bg-zinc-50 text-zinc-700 font-bold text-sm hover:bg-zinc-100 disabled:opacity-50 transition"
            >
              戻る
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-orange-500 text-white font-bold text-sm shadow-lg shadow-orange-500/25 hover:bg-orange-600 disabled:opacity-50 transition"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>3Dピンを生成して投稿中...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>マップに「！」を立ち上げる</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
