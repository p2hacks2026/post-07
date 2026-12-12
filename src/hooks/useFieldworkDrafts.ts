import { useCallback, useEffect, useRef, useState } from "react";
import {
  deletePinDraft,
  listPinDrafts,
  type PinDraft,
} from "@/lib/pin-drafts";

export interface ActiveDraftSession {
  draft: PinDraft;
  previewUrl: string;
}

export function useFieldworkDrafts(draftOwnerKey: string | null) {
  const [drafts, setDrafts] = useState<PinDraft[]>([]);
  const [activeDraft, setActiveDraft] = useState<ActiveDraftSession | null>(
    null,
  );
  const activeDraftUrlRef = useRef<string | null>(null);
  const [draftToast, setDraftToast] = useState<string | null>(null);
  const draftToastTimerRef = useRef<number | null>(null);

  const revokeActiveDraftUrl = useCallback(() => {
    if (activeDraftUrlRef.current) {
      URL.revokeObjectURL(activeDraftUrlRef.current);
      activeDraftUrlRef.current = null;
    }
  }, []);

  const showDraftToast = useCallback((message: string) => {
    setDraftToast(message);
    if (draftToastTimerRef.current !== null) {
      window.clearTimeout(draftToastTimerRef.current);
    }
    draftToastTimerRef.current = window.setTimeout(() => {
      setDraftToast(null);
      draftToastTimerRef.current = null;
    }, 2500);
  }, []);

  useEffect(() => {
    return () => {
      revokeActiveDraftUrl();
      if (draftToastTimerRef.current !== null) {
        window.clearTimeout(draftToastTimerRef.current);
        draftToastTimerRef.current = null;
      }
    };
  }, [revokeActiveDraftUrl]);

  useEffect(() => {
    if (!draftOwnerKey) return;
    let cancelled = false;
    void listPinDrafts(draftOwnerKey)
      .then((items) => {
        if (!cancelled) {
          setDrafts(items);
        }
      })
      .catch((err) => {
        console.error("Failed to load pin drafts:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [draftOwnerKey]);

  const clearActiveDraft = useCallback(() => {
    revokeActiveDraftUrl();
    setActiveDraft(null);
  }, [revokeActiveDraftUrl]);

  const startResumingDraft = useCallback(
    (draft: PinDraft) => {
      revokeActiveDraftUrl();
      const previewUrl = URL.createObjectURL(draft.origBlob);
      activeDraftUrlRef.current = previewUrl;
      setActiveDraft({ draft, previewUrl });
    },
    [revokeActiveDraftUrl],
  );

  const handleDraftSaved = useCallback(
    (savedDraft: PinDraft) => {
      setDrafts((prev) => [
        savedDraft,
        ...prev.filter((d) => d.id !== savedDraft.id),
      ]);
      showDraftToast("下書きに保存しました");
    },
    [showDraftToast],
  );

  const handleDeleteDraft = useCallback(async (draftId: string) => {
    await deletePinDraft(draftId);
    setDrafts((prev) => prev.filter((d) => d.id !== draftId));
  }, []);

  const consumeDraft = useCallback((consumedDraftId: string) => {
    setDrafts((prev) => prev.filter((d) => d.id !== consumedDraftId));
    void deletePinDraft(consumedDraftId).catch((err) =>
      console.error("Failed to delete consumed draft:", err),
    );
  }, []);

  const resetDraftSessionState = useCallback(() => {
    revokeActiveDraftUrl();
    setActiveDraft(null);
    setDrafts([]);
    setDraftToast(null);
    if (draftToastTimerRef.current !== null) {
      window.clearTimeout(draftToastTimerRef.current);
      draftToastTimerRef.current = null;
    }
  }, [revokeActiveDraftUrl]);

  return {
    drafts,
    visibleDrafts: draftOwnerKey ? drafts : [],
    activeDraft,
    draftToast,
    clearActiveDraft,
    startResumingDraft,
    handleDraftSaved,
    handleDeleteDraft,
    consumeDraft,
    resetDraftSessionState,
  };
}
