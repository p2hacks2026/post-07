"use client";

import React, {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Eye,
  Filter,
  Plus,
  User,
  X,
} from "lucide-react";
import { DailyHomeScreen } from "@/components/DailyHomeScreen";
import { FieldworkMap } from "@/components/FieldworkMap";
import { HashtagFilterBar } from "@/components/HashtagFilterBar";
import { PinDetailModal } from "@/components/PinDetailModal";
import { PostPinModal } from "@/components/PostPinModal";
import { ProfileModal } from "@/components/ProfileModal";
import {
  StartScreen,
  type FieldworkGroup,
} from "@/components/StartScreen";
import {
  DEMO_PIN_COMMENTS,
  DEMO_PIN_LIKES,
  DEMO_PINS,
} from "@/lib/demo-pins";
import { generateAvatarBlob } from "@/lib/image-utils";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { WEEKLY_THEMES } from "@/lib/themes";
import type {
  ClusterNodeItem,
  PinCommentWithProfile,
  PinLikeRow,
  PinWithProfile,
  ProfileRow,
} from "@/types/database";

const DEFAULT_CENTER = {
  lat: Number(process.env.NEXT_PUBLIC_DEFAULT_LAT || 41.84245503141134),
  lng: Number(process.env.NEXT_PUBLIC_DEFAULT_LNG || 140.76725909169784),
  zoom: Number(process.env.NEXT_PUBLIC_DEFAULT_ZOOM || 16),
};

const SESSION_STORAGE_KEY = "post07_session_v1";
const SESSION_EVENT_NAME = "post07-session-change";

interface StoredSession {
  onboarded: boolean;
  groups: FieldworkGroup[];
  activeGroupId: string | null;
  group?: FieldworkGroup | null;
  demoName?: string;
  demoIconUrl?: string | null;
  todayThemeIndex?: number;
}

function subscribeSession(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => callback();
  window.addEventListener("storage", handler);
  window.addEventListener(SESSION_EVENT_NAME, handler);
  return () => {
    window.removeEventListener("storage", handler);
    window.removeEventListener(SESSION_EVENT_NAME, handler);
  };
}

function getSessionSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(SESSION_STORAGE_KEY) ?? "";
}

function getServerSessionSnapshot(): string | null {
  return null;
}

function getInviteSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  const code = new URLSearchParams(window.location.search).get("invite");
  return code ? code.trim().toUpperCase() : "";
}

function getServerInviteSnapshot(): string | null {
  return null;
}

function writeStoredSession(session: StoredSession): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event(SESSION_EVENT_NAME));
}

export function FieldworkApp() {
  const supabaseReady = isSupabaseConfigured();
  const rawSession = useSyncExternalStore(
    subscribeSession,
    getSessionSnapshot,
    getServerSessionSnapshot,
  );
  const rawInviteCode = useSyncExternalStore(
    subscribeSession,
    getInviteSnapshot,
    getServerInviteSnapshot,
  );

  const storedSession = useMemo<StoredSession | null>(() => {
    if (rawSession === null) return null;
    if (!rawSession) {
      return { onboarded: false, groups: [], activeGroupId: null };
    }
    try {
      const parsed = JSON.parse(rawSession) as Partial<StoredSession>;
      const legacyGroup = parsed.group ?? null;
      const groups = Array.isArray(parsed.groups)
        ? parsed.groups
        : legacyGroup
          ? [legacyGroup]
          : [];
      const activeGroupId =
        parsed.activeGroupId ?? groups[0]?.id ?? null;
      return {
        onboarded: Boolean(parsed.onboarded),
        groups,
        activeGroupId,
        demoName: parsed.demoName,
        demoIconUrl: parsed.demoIconUrl,
        todayThemeIndex: parsed.todayThemeIndex,
      };
    } catch {
      return { onboarded: false, groups: [], activeGroupId: null };
    }
  }, [rawSession]);

  const inviteCodeParam = rawInviteCode ? rawInviteCode : null;

  const [userId, setUserId] = useState<string | null>(() =>
    supabaseReady ? null : "demo-user-a",
  );
  const [profile, setProfile] = useState<ProfileRow | null>(() =>
    supabaseReady
      ? null
      : {
          id: "demo-user-a",
          name: "Haruka (A班)",
          icon_url: DEMO_PINS[0].profiles?.icon_url ?? null,
          created_at: DEMO_PINS[0].created_at,
        },
  );
  const [dbPins, setDbPins] = useState<PinWithProfile[]>([]);
  const [demoPins, setDemoPins] = useState<PinWithProfile[]>(DEMO_PINS);
  const [showDemoPins, setShowDemoPins] = useState<boolean>(!supabaseReady);

  const [dbLikes, setDbLikes] = useState<PinLikeRow[]>([]);
  const [demoLikes, setDemoLikes] = useState<PinLikeRow[]>(DEMO_PIN_LIKES);
  const [dbComments, setDbComments] = useState<PinCommentWithProfile[]>([]);
  const [demoComments, setDemoComments] =
    useState<PinCommentWithProfile[]>(DEMO_PIN_COMMENTS);

  const [activeView, setActiveView] = useState<"daily" | "map">("daily");
  const [isAddingGroup, setIsAddingGroup] = useState(false);
  const [activeThemeIndex, setActiveThemeIndex] = useState(0);
  const [filterByActiveTheme, setFilterByActiveTheme] = useState(false);
  const [mapFocusTarget, setMapFocusTarget] = useState<{
    lng: number;
    lat: number;
    requestId: number;
  } | null>(null);
  const [focusedFriendId, setFocusedFriendId] = useState<string | null>(null);
  const [friendPinCycle, setFriendPinCycle] = useState<Record<string, number>>(
    {},
  );

  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [activeClusterNode, setActiveClusterNode] =
    useState<ClusterNodeItem | null>(null);
  const [isPostModalOpen, setIsPostModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [mapCenter, setMapCenter] = useState({
    lat: DEFAULT_CENTER.lat,
    lng: DEFAULT_CENTER.lng,
  });

  useEffect(() => {
    if (!supabaseReady) {
      return;
    }

    const supabase = createClient();

    const loadPins = async () => {
      const { data, error } = await supabase
        .from("pins")
        .select("*, profiles(id, name, icon_url)")
        .order("created_at", { ascending: false });

      if (!error && data) {
        const loaded = data as unknown as PinWithProfile[];
        setDbPins(loaded);
        if (loaded.length === 0) {
          setShowDemoPins(true);
        }
      }
    };

    const ensureUserProfile = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setUserId(null);
        setProfile(null);
        return;
      }

      setUserId(user.id);
      const { data: existing } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();

      if (existing) {
        setProfile(existing);
      } else {
        const meta = user.user_metadata ?? {};
        const defaultName =
          (typeof meta.full_name === "string" && meta.full_name.trim()) ||
          (typeof meta.name === "string" && meta.name.trim()) ||
          (user.email ? user.email.split("@")[0] : "フィールドワーカー");
        const defaultIcon =
          (typeof meta.avatar_url === "string" && meta.avatar_url) ||
          (typeof meta.picture === "string" && meta.picture) ||
          null;

        const { data: created } = await supabase
          .from("profiles")
          .upsert({
            id: user.id,
            name: defaultName,
            icon_url: defaultIcon,
          })
          .select()
          .single();

        if (created) setProfile(created);
      }
    };

    const loadLikes = async () => {
      const { data, error } = await supabase.from("pin_likes").select("*");
      if (!error && data) {
        setDbLikes(data as PinLikeRow[]);
      }
    };

    const loadComments = async () => {
      const { data, error } = await supabase
        .from("pin_comments")
        .select("*, profiles(id, name, icon_url)")
        .order("created_at", { ascending: true });
      if (!error && data) {
        setDbComments(data as unknown as PinCommentWithProfile[]);
      }
    };

    ensureUserProfile();
    loadPins();
    loadLikes();
    loadComments();

    const { data: authListener } = supabase.auth.onAuthStateChange(() => {
      ensureUserProfile();
    });

    const channel = supabase
      .channel("public:pins")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pins" },
        () => {
          loadPins();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pin_likes" },
        () => {
          loadLikes();
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "pin_comments" },
        () => {
          loadComments();
        },
      )
      .subscribe();

    return () => {
      authListener.subscription.unsubscribe();
      supabase.removeChannel(channel);
    };
  }, [supabaseReady]);

  const activePinsSource = useMemo(() => {
    if (showDemoPins) {
      const merged = [...dbPins, ...demoPins];
      const seen = new Set<string>();
      return merged.filter((p) => {
        if (seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
      });
    }
    return dbPins;
  }, [dbPins, demoPins, showDemoPins]);

  const todayThemeIndex =
    typeof storedSession?.todayThemeIndex === "number"
      ? storedSession.todayThemeIndex % WEEKLY_THEMES.length
      : 0;

  const activeTheme = WEEKLY_THEMES[activeThemeIndex] ?? WEEKLY_THEMES[0];

  // ハッシュタグ一覧と出現回数の集計
  const allTagsWithCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pin of activePinsSource) {
      for (const tag of pin.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }, [activePinsSource]);

  // 選択中のお題 ＋ 複数タグ選択時は OR 検索
  const filteredPins = useMemo(() => {
    let result = activePinsSource;
    if (filterByActiveTheme) {
      result = result.filter((pin) => pin.tags.includes(activeTheme.tag));
    }
    if (selectedTags.length > 0) {
      result = result.filter((pin) =>
        pin.tags.some((t) => selectedTags.includes(t)),
      );
    }
    return result;
  }, [activePinsSource, filterByActiveTheme, activeTheme.tag, selectedTags]);

  const allLikes = useMemo(
    () => [...dbLikes, ...demoLikes],
    [dbLikes, demoLikes],
  );

  const allComments = useMemo(
    () => [...dbComments, ...demoComments],
    [dbComments, demoComments],
  );

  // マップ下部に並べる友達アイコン一覧（現在表示中のピンから投稿者ごとにまとめる）
  const friendTargets = useMemo(() => {
    const byAuthor = new Map<
      string,
      {
        id: string;
        name: string;
        iconUrl: string | null;
        pins: PinWithProfile[];
      }
    >();

    for (const pin of filteredPins) {
      const authorId = pin.profiles?.id || pin.user_id;
      const existing = byAuthor.get(authorId);
      if (existing) {
        existing.pins.push(pin);
      } else {
        byAuthor.set(authorId, {
          id: authorId,
          name: pin.profiles?.name || "メンバー",
          iconUrl: pin.profiles?.icon_url ?? null,
          pins: [pin],
        });
      }
    }
    return Array.from(byAuthor.values());
  }, [filteredPins]);

  const handleFlyToFriend = (friend: {
    id: string;
    pins: PinWithProfile[];
  }) => {
    if (friend.pins.length === 0) return;
    const currentIdx =
      focusedFriendId === friend.id ? (friendPinCycle[friend.id] ?? 0) : -1;
    const nextIdx = (currentIdx + 1) % friend.pins.length;
    const targetPin = friend.pins[nextIdx];
    setFocusedFriendId(friend.id);
    setFriendPinCycle((prev) => ({ ...prev, [friend.id]: nextIdx }));
    setMapFocusTarget((prev) => ({
      lng: targetPin.longitude,
      lat: targetPin.latitude,
      requestId: (prev?.requestId ?? 0) + 1,
    }));
  };

  const handleToggleLike = async (targetPin: PinWithProfile) => {
    const isLocalPin =
      !supabaseReady ||
      targetPin.id.startsWith("demo-") ||
      targetPin.id.startsWith("local-");

    if (!isLocalPin && !userId) {
      setIsProfileModalOpen(true);
      return;
    }

    const effectiveUserId = userId || "demo-user-a";
    const existing = allLikes.find(
      (l) => l.pin_id === targetPin.id && l.user_id === effectiveUserId,
    );

    if (isLocalPin) {
      if (existing) {
        setDemoLikes((prev) =>
          prev.filter(
            (l) =>
              !(l.pin_id === targetPin.id && l.user_id === effectiveUserId),
          ),
        );
      } else {
        setDemoLikes((prev) => [
          ...prev,
          {
            id: `local-like-${crypto.randomUUID()}`,
            pin_id: targetPin.id,
            user_id: effectiveUserId,
            created_at: new Date().toISOString(),
          },
        ]);
      }
      return;
    }

    const supabase = createClient();
    if (existing) {
      const { error } = await supabase
        .from("pin_likes")
        .delete()
        .eq("pin_id", targetPin.id)
        .eq("user_id", effectiveUserId);
      if (!error) {
        setDbLikes((prev) =>
          prev.filter(
            (l) =>
              !(l.pin_id === targetPin.id && l.user_id === effectiveUserId),
          ),
        );
      }
    } else {
      const { data, error } = await supabase
        .from("pin_likes")
        .insert({ pin_id: targetPin.id, user_id: effectiveUserId })
        .select()
        .single();
      if (!error && data) {
        setDbLikes((prev) => [...prev, data as PinLikeRow]);
      }
    }
  };

  const handleAddComment = async (targetPin: PinWithProfile, body: string) => {
    const trimmed = body.trim();
    if (!trimmed) return;

    const isLocalPin =
      !supabaseReady ||
      targetPin.id.startsWith("demo-") ||
      targetPin.id.startsWith("local-");

    if (!isLocalPin && !userId) {
      setIsProfileModalOpen(true);
      return;
    }

    const effectiveUserId = userId || "demo-user-a";

    if (isLocalPin) {
      const localComment: PinCommentWithProfile = {
        id: `local-comment-${crypto.randomUUID()}`,
        pin_id: targetPin.id,
        user_id: effectiveUserId,
        body: trimmed,
        created_at: new Date().toISOString(),
        profiles: {
          id: effectiveUserId,
          name: profile?.name || "ゲストワーカー",
          icon_url: profile?.icon_url ?? null,
        },
      };
      setDemoComments((prev) => [...prev, localComment]);
      return;
    }

    const supabase = createClient();
    const { data, error } = await supabase
      .from("pin_comments")
      .insert({
        pin_id: targetPin.id,
        user_id: effectiveUserId,
        body: trimmed,
      })
      .select("*, profiles(id, name, icon_url)")
      .single();

    if (error) {
      alert(`コメントの投稿に失敗しました: ${error.message}`);
      return;
    }
    if (data) {
      setDbComments((prev) => [
        ...prev,
        data as unknown as PinCommentWithProfile,
      ]);
    }
  };

  const handleDeleteComment = async (comment: PinCommentWithProfile) => {
    const isLocalComment =
      !supabaseReady ||
      comment.id.startsWith("demo-") ||
      comment.id.startsWith("local-");

    if (isLocalComment) {
      setDemoComments((prev) => prev.filter((c) => c.id !== comment.id));
      return;
    }

    const supabase = createClient();
    const { error } = await supabase
      .from("pin_comments")
      .delete()
      .eq("id", comment.id);
    if (!error) {
      setDbComments((prev) => prev.filter((c) => c.id !== comment.id));
    }
  };

  const handleToggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handlePinCreated = (newPin: PinWithProfile) => {
    if (supabaseReady && !newPin.id.startsWith("local-pin-")) {
      setDbPins((prev) => [newPin, ...prev]);
    } else {
      setDemoPins((prev) => [newPin, ...prev]);
      setShowDemoPins(true);
    }
  };

  const handleDeletePin = async (targetPin: PinWithProfile) => {
    if (
      supabaseReady &&
      !targetPin.id.startsWith("demo-") &&
      !targetPin.id.startsWith("local-")
    ) {
      const supabase = createClient();
      const { error } = await supabase
        .from("pins")
        .delete()
        .eq("id", targetPin.id);
      if (error) {
        alert(`削除に失敗しました: ${error.message}`);
        return;
      }
      setDbPins((prev) => prev.filter((p) => p.id !== targetPin.id));
    } else {
      setDemoPins((prev) => prev.filter((p) => p.id !== targetPin.id));
    }

    setActiveClusterNode((prev) => {
      if (!prev) return null;
      const remaining = prev.pins.filter((p) => p.id !== targetPin.id);
      if (remaining.length === 0) return null;
      return { ...prev, isCluster: remaining.length > 1, pins: remaining };
    });
  };

  const handleSignOut = async () => {
    if (supabaseReady) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    setUserId(null);
    setProfile(null);
    setIsProfileModalOpen(false);
  };

  const handleOpenPostModal = () => {
    if (supabaseReady && !userId) {
      setIsProfileModalOpen(true);
      return;
    }
    setIsPostModalOpen(true);
  };

  const effectiveProfile = useMemo<ProfileRow | null>(() => {
    if (supabaseReady && profile) return profile;
    if (!supabaseReady && storedSession?.demoName) {
      return {
        id: userId || "demo-user-a",
        name: storedSession.demoName,
        icon_url:
          storedSession.demoIconUrl !== undefined
            ? storedSession.demoIconUrl
            : (profile?.icon_url ?? null),
        created_at: profile?.created_at ?? new Date().toISOString(),
      };
    }
    return profile;
  }, [supabaseReady, profile, storedSession, userId]);

  const handleCompleteOnboarding = async (payload: {
    name: string;
    iconUrl: string | null;
    avatarFile: File | null;
    group: FieldworkGroup;
  }) => {
    let resolvedIconUrl = payload.iconUrl;

    if (supabaseReady && userId) {
      const supabase = createClient();
      if (payload.avatarFile) {
        const avatarBlob = await generateAvatarBlob(payload.avatarFile);
        const avatarType = avatarBlob.type || "image/webp";
        const avatarExt = avatarType === "image/webp" ? "webp" : "jpg";
        const filePath = `${userId}/avatar-${Date.now()}.${avatarExt}`;
        const { error: uploadErr } = await supabase.storage
          .from("avatars")
          .upload(filePath, avatarBlob, {
            contentType: avatarType,
            upsert: true,
          });
        if (uploadErr) throw uploadErr;
        const { data: pubUrl } = supabase.storage
          .from("avatars")
          .getPublicUrl(filePath);
        resolvedIconUrl = pubUrl.publicUrl;
      }

      const { data: saved, error: upsertErr } = await supabase
        .from("profiles")
        .upsert({
          id: userId,
          name: payload.name,
          icon_url: resolvedIconUrl,
        })
        .select()
        .single();
      if (upsertErr) throw upsertErr;
      if (saved) setProfile(saved);
    } else {
      setProfile({
        id: userId || "demo-user-a",
        name: payload.name,
        icon_url: resolvedIconUrl,
        created_at: new Date().toISOString(),
      });
    }

    const prevGroups = storedSession?.groups ?? [];
    const mergedGroups: FieldworkGroup[] = [
      payload.group,
      ...prevGroups.filter((g) => g.inviteCode !== payload.group.inviteCode),
    ];
    if (mergedGroups.length === 1) {
      mergedGroups.push({
        id: "sample-group-b",
        name: "路上観察 B班",
        inviteCode: "DEMO02",
        role: "member",
      });
    }

    writeStoredSession({
      onboarded: true,
      groups: mergedGroups,
      activeGroupId: payload.group.id,
      demoName: payload.name,
      demoIconUrl: resolvedIconUrl,
      todayThemeIndex,
    });

    setIsAddingGroup(false);
    setActiveView("daily");
    setActiveThemeIndex(todayThemeIndex);

    if (typeof window !== "undefined" && window.location.search.includes("invite=")) {
      window.history.replaceState({}, "", window.location.pathname);
      window.dispatchEvent(new Event(SESSION_EVENT_NAME));
    }
  };

  const handleReopenStartScreen = () => {
    setIsProfileModalOpen(false);
    setIsAddingGroup(false);
    writeStoredSession({
      onboarded: false,
      groups: storedSession?.groups ?? [],
      activeGroupId: storedSession?.activeGroupId ?? null,
      demoName: effectiveProfile?.name,
      demoIconUrl: effectiveProfile?.icon_url ?? null,
      todayThemeIndex,
    });
  };

  const handleAdvanceDay = () => {
    const nextDay = (todayThemeIndex + 1) % WEEKLY_THEMES.length;
    setActiveThemeIndex(nextDay);
    writeStoredSession({
      onboarded: storedSession?.onboarded ?? true,
      groups: storedSession?.groups ?? [],
      activeGroupId: storedSession?.activeGroupId ?? null,
      demoName: storedSession?.demoName,
      demoIconUrl: storedSession?.demoIconUrl,
      todayThemeIndex: nextDay,
    });
  };

  const handleSelectGroup = (groupId: string) => {
    writeStoredSession({
      onboarded: storedSession?.onboarded ?? true,
      groups: storedSession?.groups ?? [],
      activeGroupId: groupId,
      demoName: storedSession?.demoName,
      demoIconUrl: storedSession?.demoIconUrl,
      todayThemeIndex,
    });
  };

  if (storedSession === null) {
    return (
      <div className="w-full h-dvh bg-zinc-100 flex items-center justify-center">
        <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-white shadow-md text-xs font-bold text-zinc-600">
          <span className="w-6 h-6 rounded-lg bg-orange-500 text-white font-black flex items-center justify-center">
            !
          </span>
          <span>読み込み中...</span>
        </div>
      </div>
    );
  }

  const activeGroup =
    storedSession.groups.find((g) => g.id === storedSession.activeGroupId) ??
    storedSession.groups[0] ??
    null;

  const hasInviteForNewGroup = Boolean(
    inviteCodeParam &&
      !storedSession.groups.some((g) => g.inviteCode === inviteCodeParam),
  );

  const shouldShowStartScreen =
    !storedSession.onboarded || hasInviteForNewGroup || isAddingGroup;

  if (shouldShowStartScreen) {
    return (
      <StartScreen
        isSupabaseReady={supabaseReady}
        userId={userId}
        initialProfile={effectiveProfile}
        initialInviteCode={inviteCodeParam}
        initialGroup={activeGroup}
        initialStep={isAddingGroup ? 3 : undefined}
        todayTheme={WEEKLY_THEMES[todayThemeIndex] ?? WEEKLY_THEMES[0]}
        onCancel={
          storedSession.onboarded && isAddingGroup
            ? () => setIsAddingGroup(false)
            : undefined
        }
        onComplete={handleCompleteOnboarding}
      />
    );
  }

  return (
    <div className="relative w-full h-dvh overflow-hidden bg-zinc-100 select-none">
      {activeView === "daily" ? (
        <DailyHomeScreen
          profile={effectiveProfile}
          groups={storedSession.groups}
          activeGroupId={activeGroup?.id ?? null}
          themes={WEEKLY_THEMES}
          todayThemeIndex={todayThemeIndex}
          selectedThemeIndex={activeThemeIndex}
          pins={activePinsSource}
          likes={allLikes}
          comments={allComments}
          onSelectGroup={handleSelectGroup}
          onOpenGroupMap={(groupId) => {
            handleSelectGroup(groupId);
            setFilterByActiveTheme(true);
            setSelectedTags([]);
            setActiveView("map");
          }}
          onAddGroup={() => setIsAddingGroup(true)}
          onSelectTheme={(idx) => setActiveThemeIndex(idx)}
          onAdvanceDay={handleAdvanceDay}
          onOpenPostModal={handleOpenPostModal}
          onOpenMap={(filterBySelected) => {
            setFilterByActiveTheme(filterBySelected);
            setSelectedTags([]);
            setActiveView("map");
          }}
          onOpenProfileModal={() => setIsProfileModalOpen(true)}
        />
      ) : (
        <>
          <FieldworkMap
            pins={filteredPins}
            initialCenter={DEFAULT_CENTER}
            focusTarget={mapFocusTarget}
            onSelectClusterNode={(node) => setActiveClusterNode(node)}
            onMapCenterChange={(c) => setMapCenter(c)}
          />

          <header className="absolute top-0 inset-x-0 z-20 pointer-events-none flex flex-col gap-1.5 pt-3 pb-2 bg-gradient-to-b from-black/30 via-black/10 to-transparent">
            <div className="px-3 flex items-center justify-between gap-2 pointer-events-auto">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveView("daily")}
                  className="w-10 h-10 rounded-full bg-white/95 backdrop-blur-md shadow-md border border-zinc-200/80 flex items-center justify-center text-zinc-800 hover:bg-white active:scale-95 transition shrink-0"
                  title="ホーム（お題・グループ画面）に戻る"
                  aria-label="ホームに戻る"
                >
                  <X className="w-5 h-5" />
                </button>

                <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md pl-3 pr-2 py-1.5 rounded-2xl shadow-md border border-zinc-200/70 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold text-indigo-600 truncate leading-tight">
                      {activeGroup?.name || "気づきマップ"}
                    </p>
                    <p className="text-xs font-extrabold text-zinc-900 truncate leading-tight">
                      {activeTheme.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFilterByActiveTheme((prev) => !prev)}
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] font-bold transition ${
                      filterByActiveTheme
                        ? "bg-orange-500 text-white"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    }`}
                    title={`#${activeTheme.tag} で絞り込み`}
                  >
                    <Filter className="w-3 h-3" />
                    <span className="hidden sm:inline">
                      {filterByActiveTheme ? "お題中" : "お題で絞る"}
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowDemoPins((prev) => !prev)}
                  className={`flex items-center gap-1 px-2.5 py-2 rounded-2xl text-xs font-semibold shadow-md border backdrop-blur-md transition ${
                    showDemoPins
                      ? "bg-indigo-600/95 text-white border-indigo-500"
                      : "bg-white/95 text-zinc-700 border-zinc-200/80"
                  }`}
                  title="サンプルピンの表示切替"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">サンプル</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsProfileModalOpen(true)}
                  className="flex items-center gap-1.5 bg-white/95 backdrop-blur-md p-1 sm:pr-2.5 rounded-full shadow-md border border-zinc-200/80 hover:bg-white transition"
                  aria-label="プロフィール設定"
                >
                  <div className="w-8 h-8 rounded-full overflow-hidden bg-orange-100 border border-orange-400 flex items-center justify-center">
                    {effectiveProfile?.icon_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={effectiveProfile.icon_url}
                        alt={effectiveProfile.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-4 h-4 text-orange-600" />
                    )}
                  </div>
                  <span className="text-xs font-bold text-zinc-800 max-w-[80px] truncate hidden sm:inline">
                    {effectiveProfile?.name || "設定"}
                  </span>
                </button>
              </div>
            </div>

            <div className="pointer-events-auto">
              <HashtagFilterBar
                allTags={allTagsWithCount}
                selectedTags={selectedTags}
                onToggleTag={handleToggleTag}
                onClearTags={() => {
                  setSelectedTags([]);
                  setFilterByActiveTheme(false);
                }}
                totalPinCount={activePinsSource.length}
                filteredPinCount={filteredPins.length}
              />
            </div>
          </header>

          {/* 友達のもとへすぐ飛べるアイコンバー */}
          {friendTargets.length > 0 && (
            <div className="fixed bottom-6 left-14 right-36 sm:right-48 z-20 flex items-center pointer-events-none">
              <div className="pointer-events-auto flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-white/92 backdrop-blur-md shadow-xl border border-zinc-200/80 overflow-x-auto no-scrollbar max-w-full">
                {friendTargets.map((friend) => {
                  const isFocused = focusedFriendId === friend.id;
                  return (
                    <button
                      key={friend.id}
                      type="button"
                      onClick={() => handleFlyToFriend(friend)}
                      title={`${friend.name} のピンへ移動`}
                      aria-label={`${friend.name} のピンへ移動`}
                      className={`relative shrink-0 w-9 h-9 rounded-full overflow-hidden bg-orange-100 transition active:scale-90 ${
                        isFocused
                          ? "ring-2 ring-orange-500 ring-offset-2 scale-105"
                          : "ring-1 ring-zinc-300 hover:ring-indigo-400"
                      }`}
                    >
                      {friend.iconUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={friend.iconUrl}
                          alt={friend.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="w-full h-full flex items-center justify-center text-xs font-extrabold text-orange-700">
                          {(friend.name[0] || "U").toUpperCase()}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleOpenPostModal}
            className="fixed bottom-6 right-4 z-30 flex items-center gap-1.5 px-4 sm:px-5 py-3.5 sm:py-4 rounded-full bg-orange-500 text-white font-extrabold text-xs sm:text-sm shadow-xl shadow-orange-500/40 hover:bg-orange-600 active:scale-95 transition ring-4 ring-white/80"
            aria-label="新しい気づきを投稿"
          >
            <Plus className="w-5 h-5 stroke-[2.8]" />
            <span>投稿</span>
          </button>
        </>
      )}

      {isProfileModalOpen && (
        <ProfileModal
          key={effectiveProfile?.id ?? "guest"}
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
          userId={userId}
          profile={effectiveProfile}
          activeGroup={activeGroup}
          isSupabaseReady={supabaseReady}
          onProfileUpdated={(updated) => {
            setProfile(updated);
            if (!supabaseReady) {
              writeStoredSession({
                onboarded: true,
                groups: storedSession.groups,
                activeGroupId: storedSession.activeGroupId,
                demoName: updated.name,
                demoIconUrl: updated.icon_url,
                todayThemeIndex,
              });
            }
          }}
          onReopenStartScreen={handleReopenStartScreen}
          onSignOut={handleSignOut}
        />
      )}

      {isPostModalOpen && (
        <PostPinModal
          isOpen={isPostModalOpen}
          onClose={() => setIsPostModalOpen(false)}
          userId={userId}
          profile={effectiveProfile}
          isSupabaseReady={supabaseReady}
          existingTags={allTagsWithCount.map((t) => t.tag)}
          activeTheme={activeTheme}
          defaultCenter={mapCenter}
          onPinCreated={handlePinCreated}
        />
      )}

      {activeClusterNode && (
        <PinDetailModal
          key={activeClusterNode.clusterId}
          clusterNode={activeClusterNode}
          currentUserId={userId}
          likes={allLikes}
          comments={allComments}
          onClose={() => setActiveClusterNode(null)}
          onDeletePin={handleDeletePin}
          onToggleLike={handleToggleLike}
          onAddComment={handleAddComment}
          onDeleteComment={handleDeleteComment}
          onSelectTag={(tag) => {
            if (!selectedTags.includes(tag)) {
              setSelectedTags((prev) => [...prev, tag]);
            }
          }}
        />
      )}
    </div>
  );
}
