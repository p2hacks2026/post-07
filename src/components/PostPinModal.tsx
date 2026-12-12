"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Bookmark, Loader2 } from "lucide-react";
import {
  CameraCaptureView,
  type CapturedPhoto,
} from "@/components/CameraCaptureView";
import {
  CustomScrollArea,
  CustomScrollTextarea,
} from "@/components/CustomScrollArea";
import { DoubleTapHintOverlay } from "@/components/DoubleTapHintOverlay";
import { ExclamationPin3DCanvas } from "@/components/ExclamationPin3DCanvas";
import {
  PinDetail3DViewer,
  type PinViewerItem,
} from "@/components/PinDetail3DViewer";
import { PostCaptureStage } from "@/components/PostCaptureStage";
import { DEFAULT_TOPIC_LABEL } from "@/lib/daily-topics";
import {
  hasCompletedDoubleTapHint,
  markDoubleTapHintCompleted,
  MEMO_DOUBLE_TAP_HINT_KEY_PREFIX,
} from "@/lib/onboarding";
import {
  savePinDraft,
  type DraftResumeStep,
  type PinDraft,
} from "@/lib/pin-drafts";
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
  draftOwnerKey: string | null;
  profile: ProfileRow | null;
  dailyTopic: string;
  dailyTopicLabel?: string;
  isSupabaseReady: boolean;
  defaultCenter: { lat: number; lng: number };
  myGroups: GroupWithRole[];
  activeScope: MapScope;
  initialDraft?: PinDraft | null;
  initialDraftPreviewUrl?: string | null;
  onDraftSaved?: (savedDraft: PinDraft) => void;
  onPinCreated: (
    newPin: PinWithProfile,
    consumedDraftId?: string | null
  ) => void;
}

type PostFlowStep = "camera" | "animate" | "memo" | "share";

function SelectionCircle({ selected }: { selected: boolean }) {
  return (
    <span
      className="w-7 h-7 rounded-full border-2 border-brand-orange flex items-center justify-center shrink-0 transition-transform"
      aria-hidden="true"
    >
      <span
        className={`w-4 h-4 rounded-full bg-brand-orange transition-transform duration-150 ${
          selected ? "scale-100" : "scale-0"
        }`}
      />
    </span>
  );
}

export function PostPinModal(props: PostPinModalProps) {
  if (!props.isOpen) return null;
  return <PostPinFlow key={props.initialDraft?.id ?? "new"} {...props} />;
}

function PostPinFlow({
  onClose,
  userId,
  draftOwnerKey,
  profile,
  dailyTopic,
  dailyTopicLabel = DEFAULT_TOPIC_LABEL,
  isSupabaseReady,
  defaultCenter,
  myGroups,
  activeScope,
  initialDraft = null,
  initialDraftPreviewUrl = null,
  onDraftSaved,
  onPinCreated,
}: PostPinModalProps) {
  const [step, setStep] = useState<PostFlowStep>(() =>
    initialDraft && initialDraftPreviewUrl ? initialDraft.lastStep : "camera"
  );
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(() =>
    initialDraft && initialDraftPreviewUrl
      ? {
          origBlob: initialDraft.origBlob,
          thumbBlob: initialDraft.thumbBlob,
          previewUrl: initialDraftPreviewUrl,
        }
      : null
  );
  // 新規撮影したプレビューURLのみ自前で管理し、下書き由来のURLは親側で破棄する
  const ownedPreviewUrlRef = useRef<string | null>(null);

  const [isPublic, setIsPublic] = useState<boolean>(() =>
    initialDraft ? initialDraft.isPublic : activeScope.type === "public"
  );
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(() => {
    if (initialDraft) {
      return initialDraft.selectedGroupIds.filter((id) =>
        myGroups.some((g) => g.id === id)
      );
    }
    return activeScope.type === "group" &&
      myGroups.some((g) => g.id === activeScope.groupId)
      ? [activeScope.groupId]
      : [];
  });
  const [caption, setCaption] = useState(() => initialDraft?.caption ?? "");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    () => (initialDraft ? initialDraft.coords : null)
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const hintUserKey = userId ?? draftOwnerKey ?? null;
  const [isMemoExpanded, setIsMemoExpanded] = useState(false);
  const [hasMemoHintCompleted, setHasMemoHintCompleted] = useState<boolean>(
    () =>
      hasCompletedDoubleTapHint(MEMO_DOUBLE_TAP_HINT_KEY_PREFIX, hintUserKey)
  );

  const activeCoords = coords ?? defaultCenter;
  const effectiveDailyTopic = initialDraft?.dailyTopic?.trim() || dailyTopic;
  const avatarUrl = profile?.icon_url ?? null;
  const userName = profile?.name || "ゲストワーカー";

  const memoPreviewPin = useMemo<PinViewerItem | null>(() => {
    if (!capturedPhoto) return null;
    return {
      id: `memo-preview-${initialDraft?.id ?? "new"}`,
      image_url: capturedPhoto.previewUrl,
      thumbnail_url: capturedPhoto.previewUrl,
      profiles: {
        id: userId ?? draftOwnerKey ?? "guest",
        name: userName,
        icon_url: avatarUrl,
      },
    };
  }, [
    avatarUrl,
    capturedPhoto,
    draftOwnerKey,
    initialDraft?.id,
    userId,
    userName,
  ]);

  const handleToggleMemoExpanded = useCallback(() => {
    setIsMemoExpanded((prev) => !prev);
    if (!hasMemoHintCompleted) {
      markDoubleTapHintCompleted(MEMO_DOUBLE_TAP_HINT_KEY_PREFIX, hintUserKey);
      setHasMemoHintCompleted(true);
    }
  }, [hasMemoHintCompleted, hintUserKey]);

  const revokeOwnedPreviewUrl = () => {
    if (ownedPreviewUrlRef.current) {
      URL.revokeObjectURL(ownedPreviewUrlRef.current);
      ownedPreviewUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      revokeOwnedPreviewUrl();
    };
  }, []);

  const fetchCurrentCoords = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => {
        // 取得できない場合はマップ中心座標をフォールバックとして使用
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 10000 }
    );
  }, []);

  useEffect(() => {
    if (initialDraft) return;
    fetchCurrentCoords();
  }, [fetchCurrentCoords, initialDraft]);

  const handlePhotoCaptured = (photo: CapturedPhoto) => {
    revokeOwnedPreviewUrl();
    ownedPreviewUrlRef.current = photo.previewUrl;
    setCapturedPhoto(photo);
    setIsMemoExpanded(false);
    setErrorMsg(null);
    setStep("animate");
  };

  const handleRetake = () => {
    revokeOwnedPreviewUrl();
    setCapturedPhoto(null);
    setIsMemoExpanded(false);
    setErrorMsg(null);
    setStep("camera");
    fetchCurrentCoords();
  };

  const resetFormAndClose = () => {
    revokeOwnedPreviewUrl();
    setCapturedPhoto(null);
    setCaption("");
    setIsMemoExpanded(false);
    setErrorMsg(null);
    setStep("camera");
    onClose();
  };

  const handleSaveDraft = async (currentStep: DraftResumeStep) => {
    if (!capturedPhoto || !draftOwnerKey || isSubmitting || isSavingDraft) {
      return;
    }

    if (caption.length > 1000) {
      setErrorMsg("メモは1000文字以内で入力してください");
      return;
    }

    setIsSavingDraft(true);
    setErrorMsg(null);

    try {
      const saved = await savePinDraft({
        id: initialDraft?.id,
        ownerKey: draftOwnerKey,
        origBlob: capturedPhoto.origBlob,
        thumbBlob: capturedPhoto.thumbBlob,
        caption,
        coords: activeCoords,
        isPublic,
        selectedGroupIds,
        lastStep: currentStep,
        dailyTopic: effectiveDailyTopic,
        createdAt: initialDraft?.createdAt,
      });
      onDraftSaved?.(saved);
      resetFormAndClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "下書きの保存に失敗しました"
      );
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleSubmit = async () => {
    if (!capturedPhoto || isSubmitting || isSavingDraft) return;

    const trimmedCaption = caption.trim();
    if (trimmedCaption.length > 1000) {
      setErrorMsg("メモは1000文字以内で入力してください");
      return;
    }

    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      const { origBlob, thumbBlob } = capturedPhoto;
      const uid = crypto.randomUUID();
      const consumedDraftId = initialDraft?.id ?? null;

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
          caption: trimmedCaption || null,
          topic: effectiveDailyTopic,
          tags: [],
          created_at: new Date().toISOString(),
          profiles: {
            id: userId || "demo-local-user",
            name: profile?.name || "ゲストワーカー",
            icon_url: profile?.icon_url ?? null,
          },
        };
        onPinCreated(localPin, consumedDraftId);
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
          p_caption: trimmedCaption || null,
          p_tags: [],
          p_is_public: isPublic,
          p_group_ids: selectedGroupIds,
          p_topic: effectiveDailyTopic,
        }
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
        topic: inserted.topic ?? effectiveDailyTopic,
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
      onPinCreated(createdPin, consumedDraftId);
      resetFormAndClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "気づきの投稿に失敗しました"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // Step 1: カメラ撮影
  if (step === "camera" || !capturedPhoto) {
    return (
      <CameraCaptureView
        isOpen={true}
        onCapture={handlePhotoCaptured}
        onClose={resetFormAndClose}
      />
    );
  }

  // Step 2 & 3: 展開図→「！」折りたたみ確認 → オレンジ背景＋道アニメーション
  if (step === "animate") {
    return (
      <PostCaptureStage
        imageUrl={capturedPhoto.previewUrl}
        avatarUrl={avatarUrl}
        userName={userName}
        dailyTopic={effectiveDailyTopic}
        dailyTopicLabel={dailyTopicLabel}
        onRetake={handleRetake}
        onProceedToMemo={() => setStep("memo")}
      />
    );
  }

  // Step 4: メモ入力画面
  if (step === "memo") {
    const hasMemo = caption.trim().length > 0;
    return (
      <div className="fixed inset-0 z-50 bg-white text-zinc-900 flex flex-col h-[100dvh] overflow-hidden">
        <div className="w-full max-w-md mx-auto flex flex-col flex-1 min-h-0 px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {/* トップバー（撮り直しへ戻る） */}
          <div className="flex items-center shrink-0 mb-2">
            <button
              type="button"
              onClick={handleRetake}
              disabled={isSavingDraft}
              className="w-10 h-10 rounded-full border-2 border-brand-orange bg-white text-brand-orange flex items-center justify-center hover:bg-brand-orange/10 active:scale-95 transition disabled:opacity-50"
              aria-label="写真を撮り直す"
              title="写真を撮り直す"
            >
              <ArrowLeft className="w-5 h-5 stroke-[2.4]" />
            </button>
          </div>

          {/* 今日のお題ピル */}
          <div className="shrink-0 px-1 mb-2">
            <div className="w-full rounded-full bg-brand-orange text-white px-6 py-3 shadow-sm">
              <p className="text-[11px] font-bold text-white/95 leading-tight">
                {dailyTopicLabel}
              </p>
              <p className="text-sm sm:text-base font-extrabold leading-snug truncate">
                {effectiveDailyTopic}
              </p>
            </div>
          </div>

          {/* 中央：くるくる回る3D「！」（ダブルタップで展開・折りたたみ、キーボード表示時に自動で縮む） */}
          <div className="flex-1 min-h-[116px] flex items-center justify-center my-1">
            <div className="relative w-full h-full max-h-[260px]">
              {memoPreviewPin && (
                <PinDetail3DViewer
                  pin={memoPreviewPin}
                  isExpanded={isMemoExpanded}
                  onToggleExpanded={handleToggleMemoExpanded}
                />
              )}
              {!hasMemoHintCompleted && !isMemoExpanded && (
                <DoubleTapHintOverlay size="sm" />
              )}
            </div>
          </div>

          {/* 操作ガイド：ダブルタップで展開・折りたたみ */}
          <p className="pointer-events-none shrink-0 text-center text-[11px] sm:text-xs font-medium tracking-wide text-zinc-500 mb-2">
            {isMemoExpanded ? "ダブルタップで折りたたみ" : "ダブルタップで展開"}
          </p>

          {errorMsg && (
            <div className="shrink-0 mb-2 px-4 py-2 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          {/* 下部：ノート罫線風MEMOカード */}
          <div className="shrink-0 rounded-[28px] bg-white border border-zinc-200/90 shadow-[0_6px_24px_rgba(0,0,0,0.06)] px-6 pt-5 pb-4">
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="post-memo-input"
                className="text-sm font-black tracking-wide text-brand-orange"
              >
                MEMO
              </label>
              {caption.length > 0 && (
                <span className="text-[11px] font-medium text-zinc-400">
                  {caption.length} / 1000
                </span>
              )}
            </div>

            <CustomScrollTextarea
              id="post-memo-input"
              rows={4}
              maxLength={1000}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder=""
              aria-label="気づきメモを入力"
              className="block w-full resize-none bg-transparent border-0 focus:outline-none pr-4 text-sm text-zinc-800 memo-ruled-textarea min-h-[9.4rem]"
              trackInsetClassName="top-1 bottom-0 right-0"
            />

            <div className="mt-2 flex items-center justify-between gap-2">
              {draftOwnerKey ? (
                <button
                  type="button"
                  onClick={() => void handleSaveDraft("memo")}
                  disabled={isSavingDraft}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-brand-orange/60 text-xs font-bold text-brand-orange hover:bg-brand-orange/5 active:scale-95 disabled:opacity-50 transition"
                >
                  {isSavingDraft ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>保存中...</span>
                    </>
                  ) : (
                    <>
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>下書き保存</span>
                    </>
                  )}
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setIsMemoExpanded(false);
                  setStep("share");
                }}
                disabled={isSavingDraft}
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-brand-orange hover:text-brand-orange-hover active:scale-95 disabled:opacity-50 transition py-1 px-2 rounded-full"
              >
                <span>{hasMemo ? "次へ" : "スキップする"}</span>
                <ArrowRight className="w-5 h-5 stroke-[2.5]" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Step 5: 投稿先を選ぶ画面
  const isMyRoomOnly = !isPublic && selectedGroupIds.length === 0;
  const trimmedCaption = caption.trim();

  return (
    <div className="fixed inset-0 z-50 bg-white text-zinc-900 flex flex-col h-[100dvh] overflow-hidden">
      <div className="w-full max-w-md mx-auto flex flex-col flex-1 min-h-0 px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        {/* 上部ヘッダー（戻る「←」） */}
        <div className="flex items-center shrink-0 mb-2">
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setStep("memo");
            }}
            disabled={isSubmitting || isSavingDraft}
            className="w-11 h-11 rounded-full border-2 border-brand-orange bg-white text-brand-orange flex items-center justify-center hover:bg-brand-orange/10 active:scale-95 transition disabled:opacity-50"
            aria-label="メモ画面に戻る"
            title="メモ画面に戻る"
          >
            <ArrowLeft className="w-5 h-5 stroke-[2.4]" />
          </button>
        </div>

        {/* 上部ミニプレビュー：左に3D「！」、右に今日のお題ピル＋ミニMEMOカード */}
        <div className="shrink-0 flex items-center gap-3 mb-4">
          <div className="w-[104px] h-[168px] shrink-0">
            <ExclamationPin3DCanvas
              imageUrl={capturedPhoto.previewUrl}
              avatarUrl={avatarUrl}
              userName={userName}
              mode="spin"
              compact={true}
              interactive={true}
              className="w-full h-full"
            />
          </div>

          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            <div className="rounded-full bg-brand-orange text-white px-4 py-2 shadow-sm">
              <p className="text-[10px] font-bold text-white/95 leading-tight">
                {dailyTopicLabel}
              </p>
              <p className="text-xs font-extrabold leading-snug truncate">
                {effectiveDailyTopic}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-zinc-200/90 shadow-[0_3px_14px_rgba(0,0,0,0.05)] px-3.5 py-2.5">
              <p className="text-[10px] font-black text-brand-orange tracking-wide mb-0.5">
                MEMO
              </p>
              <div className="memo-ruled-preview h-[6.2rem] overflow-y-auto no-scrollbar text-[11px] text-zinc-700 whitespace-pre-wrap break-words">
                {trimmedCaption || ""}
              </div>
            </div>
          </div>
        </div>

        {/* 中央：投稿先を選ぶカード（複数選択可） */}
        <div className="flex-1 min-h-0 rounded-[28px] bg-white border border-zinc-200/90 shadow-[0_6px_24px_rgba(0,0,0,0.05)] px-6 py-5 flex flex-col">
          <div className="flex items-center justify-between shrink-0 mb-3">
            <h2 className="text-xs font-extrabold text-brand-orange">
              投稿先を選ぶ
            </h2>
            <span className="text-[11px] font-semibold text-zinc-400">
              複数選択可
            </span>
          </div>

          <CustomScrollArea
            className="flex-1 min-h-0 flex flex-col"
            scrollClassName="flex-1 min-h-0 pr-5"
            contentClassName="space-y-5 pb-3"
            trackInsetClassName="top-1 bottom-0 right-0"
          >
            {/* マイルーム（自分のみ / 非公開） */}
            <button
              type="button"
              onClick={() => {
                setIsPublic(false);
                setSelectedGroupIds([]);
              }}
              className="w-full flex items-center gap-4 text-left py-1 active:opacity-75 transition"
              aria-pressed={isMyRoomOnly}
            >
              <SelectionCircle selected={isMyRoomOnly} />
              <span className="text-lg font-bold text-zinc-800 truncate">
                マイルームのみ
              </span>
            </button>

            {/* 全世界公開 */}
            <button
              type="button"
              onClick={() => setIsPublic((prev) => !prev)}
              className="w-full flex items-center gap-4 text-left py-1 active:opacity-75 transition"
              aria-pressed={isPublic}
            >
              <SelectionCircle selected={isPublic} />
              <span className="text-lg font-bold text-zinc-800 truncate">
                全世界公開
              </span>
            </button>

            {/* 所属グループ一覧 */}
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
                        : [...prev, group.id]
                    )
                  }
                  className="w-full flex items-center gap-4 text-left py-1 active:opacity-75 transition"
                  aria-pressed={selected}
                >
                  <SelectionCircle selected={selected} />
                  <span className="text-lg font-bold text-zinc-800 truncate">
                    {group.name}
                  </span>
                </button>
              );
            })}
          </CustomScrollArea>

          <p className="shrink-0 pt-2 border-t border-zinc-100 text-[11px] text-zinc-400">
            {isMyRoomOnly
              ? "マイルーム（自分のみ）に保存されます。"
              : `${[
                  isPublic ? "全世界公開" : null,
                  selectedGroupIds.length > 0
                    ? `${selectedGroupIds.length}つのグループ`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" ＋ ")} に共有されます（マイルームにも残ります）。`}
          </p>
        </div>

        {/* エラー表示 */}
        {errorMsg && (
          <div className="shrink-0 mt-3 px-4 py-2.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        {/* 下部：「下書き保存」＋「！を共有」ボタン */}
        <div className="shrink-0 pt-5 flex items-center justify-center gap-3">
          {draftOwnerKey && (
            <button
              type="button"
              onClick={() => void handleSaveDraft("share")}
              disabled={isSubmitting || isSavingDraft}
              className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-3.5 rounded-full bg-white border-2 border-brand-orange text-brand-orange font-extrabold text-sm hover:bg-brand-orange/5 active:scale-95 disabled:opacity-50 transition whitespace-nowrap"
            >
              {isSavingDraft ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>保存中...</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-4 h-4" />
                  <span>下書き保存</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || isSavingDraft}
            className="min-w-[156px] sm:min-w-[180px] inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-brand-orange text-white font-extrabold text-base shadow-lg shadow-brand-orange/30 hover:bg-brand-orange-hover active:scale-95 disabled:opacity-50 transition whitespace-nowrap"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>共有中...</span>
              </>
            ) : (
              <span>！を共有</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
