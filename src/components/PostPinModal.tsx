"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Globe,
  Loader2,
  Lock,
  MapPin,
  Navigation,
  RotateCcw,
  Send,
  Users,
  X,
} from "lucide-react";
import {
  CameraCaptureView,
  type CapturedPhoto,
} from "@/components/CameraCaptureView";
import { createClient } from "@/lib/supabase/client";
import {
  PIN_IMAGES_BUCKET,
  removePinImagesFromStorage,
  resolvePinImageUrls,
} from "@/lib/pin-image-storage";
import type {
  GroupWithRole,
  MapScope,
  PinWithProfile,
  ProfileRow,
} from "@/types/database";

interface PostPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
  profile: ProfileRow | null;
  isSupabaseReady: boolean;
  defaultCenter: { lat: number; lng: number };
  myGroups: GroupWithRole[];
  activeScope: MapScope;
  onPinCreated: (newPin: PinWithProfile) => void;
}

export function PostPinModal(props: PostPinModalProps) {
  if (!props.isOpen) return null;
  return <PostPinFlow {...props} />;
}

function PostPinFlow({
  onClose,
  userId,
  profile,
  isSupabaseReady,
  defaultCenter,
  myGroups,
  activeScope,
  onPinCreated,
}: PostPinModalProps) {
  const [step, setStep] = useState<"camera" | "review">("camera");
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(
    null
  );
  const previewUrlRef = useRef<string | null>(null);

  const [isPublic, setIsPublic] = useState<boolean>(
    () => activeScope.type === "public",
  );
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(() =>
    activeScope.type === "group" &&
    myGroups.some((g) => g.id === activeScope.groupId)
      ? [activeScope.groupId]
      : [],
  );
  const [caption, setCaption] = useState("");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [gpsStatus, setGpsStatus] = useState<"idle" | "loading" | "ok" | "err">(
    "idle"
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeCoords = coords ?? defaultCenter;

  const revokePreviewUrl = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, []);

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
  }, []);

  const handlePhotoCaptured = (photo: CapturedPhoto) => {
    revokePreviewUrl();
    previewUrlRef.current = photo.previewUrl;
    setCapturedPhoto(photo);
    setErrorMsg(null);
    setStep("review");
  };

  const handleRetake = () => {
    revokePreviewUrl();
    setCapturedPhoto(null);
    setErrorMsg(null);
    setStep("camera");
  };

  const resetFormAndClose = () => {
    revokePreviewUrl();
    setCapturedPhoto(null);
    setCaption("");
    setErrorMsg(null);
    setStep("camera");
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capturedPhoto) {
      setErrorMsg("写真を撮影してください");
      return;
    }

    const trimmedCaption = caption.trim();
    if (trimmedCaption.length > 1000) {
      setErrorMsg("気づきメモは1000文字以内で入力してください");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const { origBlob, thumbBlob } = capturedPhoto;
      const uid = crypto.randomUUID();

      if (!isSupabaseReady || !userId) {
        // デモモード（ローカル即時投稿：resetFormAndCloseのrevokeとは独立したURLを発行）
        const origPreviewUrl = URL.createObjectURL(origBlob);
        const thumbPreviewUrl = URL.createObjectURL(thumbBlob);
        const localPin: PinWithProfile = {
          id: `local-pin-${uid}`,
          user_id: userId || "demo-local-user",
          group_id: null,
          is_public: isPublic,
          group_ids: selectedGroupIds,
          image_url: origPreviewUrl,
          thumbnail_url: thumbPreviewUrl,
          latitude: activeCoords.lat,
          longitude: activeCoords.lng,
          caption: caption.trim() || null,
          tags: [],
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
        supabase.storage.from(PIN_IMAGES_BUCKET).upload(origPath, origBlob, {
          contentType: origType,
          upsert: false,
        }),
        supabase.storage.from(PIN_IMAGES_BUCKET).upload(thumbPath, thumbBlob, {
          contentType: thumbType,
          upsert: false,
        }),
      ]);

      if (origErr || thumbErr) {
        const uploadedPaths: string[] = [];
        if (!origErr) uploadedPaths.push(origPath);
        if (!thumbErr) uploadedPaths.push(thumbPath);
        if (uploadedPaths.length > 0) {
          await removePinImagesFromStorage(supabase, uploadedPaths);
        }
        throw origErr ?? thumbErr;
      }

      const { data: inserted, error: insertErr } = await supabase.rpc(
        "create_pin",
        {
          p_image_url: origPath,
          p_thumbnail_url: thumbPath,
          p_latitude: activeCoords.lat,
          p_longitude: activeCoords.lng,
          p_caption: caption.trim() || null,
          p_tags: [],
          p_is_public: isPublic,
          p_group_ids: selectedGroupIds,
        },
      );

      if (insertErr || !inserted) {
        await removePinImagesFromStorage(supabase, [origPath, thumbPath]);
        if (insertErr) throw insertErr;
        throw new Error("気づきの投稿に失敗しました");
      }

      const signedUrlMap = await resolvePinImageUrls(supabase, [
        origPath,
        thumbPath,
      ]);
      const createdPin: PinWithProfile = {
        ...inserted,
        image_path: origPath,
        thumbnail_path: thumbPath,
        image_url:
          signedUrlMap.get(origPath) || URL.createObjectURL(origBlob),
        thumbnail_url:
          signedUrlMap.get(thumbPath) || URL.createObjectURL(thumbBlob),
        group_ids: selectedGroupIds,
        profiles: profile
          ? {
              id: profile.id,
              name: profile.name,
              icon_url: profile.icon_url,
            }
          : null,
      };
      onPinCreated(createdPin);
      resetFormAndClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "気づきの投稿に失敗しました"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (step === "camera") {
    return (
      <CameraCaptureView
        isOpen={true}
        onCapture={handlePhotoCaptured}
        onClose={resetFormAndClose}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white text-zinc-900 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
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
            aria-label="閉じる"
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

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-bold text-zinc-700">
                1. 撮影した写真（16:12）
              </span>
              <button
                type="button"
                onClick={handleRetake}
                disabled={isSubmitting}
                className="flex items-center gap-1 px-2.5 py-1 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-700 transition disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>撮り直す</span>
              </button>
            </div>
            <div className="relative w-full aspect-[16/12] rounded-2xl overflow-hidden bg-zinc-100 border border-zinc-200">
              {capturedPhoto && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={capturedPhoto.previewUrl}
                  alt="撮影した気づきの写真"
                  className="w-full h-full object-cover"
                />
              )}
            </div>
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
            <span className="block text-xs font-bold text-zinc-700 mb-1.5">
              2. 投稿先（複数選択可）
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setIsPublic((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold border transition ${
                  isPublic
                    ? "bg-orange-500 text-white border-orange-500 shadow-sm"
                    : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                }`}
              >
                {isPublic ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Globe className="w-3.5 h-3.5" />
                )}
                <span>全体</span>
              </button>

              {myGroups.map((group) => {
                const selected = selectedGroupIds.includes(group.id);
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() =>
                      setSelectedGroupIds((prev) =>
                        prev.includes(group.id)
                          ? prev.filter((id) => id !== group.id)
                          : [...prev, group.id],
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold border transition max-w-full ${
                      selected
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                        : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                    }`}
                  >
                    {selected ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Users className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">{group.name}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setIsPublic(false);
                  setSelectedGroupIds([]);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-2xl text-xs font-bold border transition ${
                  !isPublic && selectedGroupIds.length === 0
                    ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                    : "bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100"
                }`}
              >
                {!isPublic && selectedGroupIds.length === 0 ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>自分のみ（非公開）</span>
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-500">
              {!isPublic && selectedGroupIds.length === 0
                ? "「自分の記録」にのみ保存されます（他のユーザーからは見えません）。"
                : `${[
                    isPublic ? "全体" : null,
                    selectedGroupIds.length > 0
                      ? `${selectedGroupIds.length}つのグループ`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" ＋ ")} に投稿され、「自分の記録」にも残ります。`}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="pin-caption"
                className="block text-xs font-bold text-zinc-700"
              >
                3. 気づきメモ（任意）
              </label>
              <span className="text-[11px] text-zinc-400">
                {caption.length} / 1000
              </span>
            </div>
            <textarea
              id="pin-caption"
              rows={3}
              maxLength={1000}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="現地で見つけた工夫、人の動き、空間の特徴などをメモ..."
              className="w-full px-3.5 py-2.5 rounded-2xl border border-zinc-200 text-sm focus:outline-none focus:ring-2 focus:ring-orange-500"
            />
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !capturedPhoto}
            className="w-full flex items-center justify-center gap-2 py-3.5 px-5 rounded-2xl bg-orange-500 text-white font-bold text-sm shadow-lg shadow-orange-500/25 hover:bg-orange-600 disabled:opacity-50 transition"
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
        </form>
      </div>
    </div>
  );
}
