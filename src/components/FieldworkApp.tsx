"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Compass, Eye, LocateFixed, Plus, User } from "lucide-react";
import { FieldworkMap } from "@/components/FieldworkMap";
import { HashtagFilterBar } from "@/components/HashtagFilterBar";
import { PinDetailModal } from "@/components/PinDetailModal";
import { PostPinModal } from "@/components/PostPinModal";
import { ProfileModal } from "@/components/ProfileModal";
import { DEMO_PINS } from "@/lib/demo-pins";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import type {
  ClusterNodeItem,
  PinWithProfile,
  ProfileRow,
} from "@/types/database";

const DEFAULT_CENTER = {
  lat: Number(process.env.NEXT_PUBLIC_DEFAULT_LAT || 41.84245503141134),
  lng: Number(process.env.NEXT_PUBLIC_DEFAULT_LNG || 140.76725909169784),
  zoom: Number(process.env.NEXT_PUBLIC_DEFAULT_ZOOM || 16),
};

export function FieldworkApp() {
  const supabaseReady = isSupabaseConfigured();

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

  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [activeClusterNode, setActiveClusterNode] =
    useState<ClusterNodeItem | null>(null);
  const [isPostModalOpen, setIsPostModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [mapCenter, setMapCenter] = useState({
    lat: DEFAULT_CENTER.lat,
    lng: DEFAULT_CENTER.lng,
  });
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [isFollowingUser, setIsFollowingUser] = useState(true);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        // 位置情報が拒否・取得不可の場合はデフォルト位置のまま表示
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000,
      }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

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

    ensureUserProfile();
    loadPins();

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

  // 複数タグ選択時は OR 検索（いずれか1つでも含むピンを表示）
  const filteredPins = useMemo(() => {
    if (selectedTags.length === 0) return activePinsSource;
    return activePinsSource.filter((pin) =>
      pin.tags.some((t) => selectedTags.includes(t)),
    );
  }, [activePinsSource, selectedTags]);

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

  return (
    <div className="relative w-full h-dvh overflow-hidden bg-zinc-100 select-none">
      <FieldworkMap
        pins={filteredPins}
        initialCenter={DEFAULT_CENTER}
        userLocation={userLocation}
        isFollowingUser={isFollowingUser}
        onUserDragStart={() => setIsFollowingUser(false)}
        onSelectClusterNode={(node) => setActiveClusterNode(node)}
        onMapCenterChange={(c) => setMapCenter(c)}
      />

      <header className="absolute top-0 inset-x-0 z-20 pointer-events-none flex flex-col gap-1.5 pt-3 pb-2 bg-gradient-to-b from-black/35 via-black/15 to-transparent">
        <div className="px-3 flex items-center justify-between gap-2 pointer-events-auto">
          <div className="flex items-center gap-2 bg-white/95 backdrop-blur-md px-3.5 py-2 rounded-2xl shadow-md border border-zinc-200/70">
            <span className="w-6 h-6 rounded-lg bg-orange-500 text-white font-black text-sm flex items-center justify-center">
              !
            </span>
            <div>
              <h1 className="text-xs sm:text-sm font-extrabold text-zinc-900 leading-tight">
                気づき共有マップ
              </h1>
              <p className="text-[10px] text-zinc-500 font-medium hidden sm:block">
                3D Exclamation Fieldwork Map
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDemoPins((prev) => !prev)}
              className={`flex items-center gap-1 px-3 py-2 rounded-2xl text-xs font-semibold shadow-md border backdrop-blur-md transition ${
                showDemoPins
                  ? "bg-indigo-600/95 text-white border-indigo-500"
                  : "bg-white/95 text-zinc-700 border-zinc-200/80"
              }`}
              title="サンプル3Dピンの表示切替"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">サンプル</span>
            </button>

            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              className="flex items-center gap-2 bg-white/95 backdrop-blur-md pl-2 pr-3 py-1.5 rounded-2xl shadow-md border border-zinc-200/80 hover:bg-white transition"
            >
              <div className="w-7 h-7 rounded-full overflow-hidden bg-orange-100 border border-orange-400 flex items-center justify-center">
                {profile?.icon_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={profile.icon_url}
                    alt={profile.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-4 h-4 text-orange-600" />
                )}
              </div>
              <span className="text-xs font-bold text-zinc-800 max-w-[110px] truncate">
                {profile?.name || (userId ? "設定" : "ログイン")}
              </span>
            </button>
          </div>
        </div>

        <div className="pointer-events-auto">
          <HashtagFilterBar
            allTags={allTagsWithCount}
            selectedTags={selectedTags}
            onToggleTag={handleToggleTag}
            onClearTags={() => setSelectedTags([])}
            totalPinCount={activePinsSource.length}
            filteredPinCount={filteredPins.length}
          />
        </div>
      </header>

      <div className="absolute bottom-6 left-14 z-20 pointer-events-none hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-zinc-900/85 text-white text-xs backdrop-blur-xs shadow-lg">
        <Compass className="w-4 h-4 text-orange-400" />
        <span>
          3D「！」ピンをタップで詳細・重なりピンは展開図＆横スワイプ閲覧
        </span>
      </div>

      <button
        type="button"
        onClick={() => {
          setIsFollowingUser(true);
          if (typeof navigator !== "undefined" && navigator.geolocation) {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                setUserLocation({
                  lat: pos.coords.latitude,
                  lng: pos.coords.longitude,
                });
              },
              () => {},
              { enableHighAccuracy: true, timeout: 8000 }
            );
          }
        }}
        className={`fixed bottom-24 right-5 z-30 flex items-center justify-center w-12 h-12 rounded-full shadow-lg border backdrop-blur-md active:scale-95 transition ${
          isFollowingUser && userLocation
            ? "bg-blue-600 text-white border-blue-500 shadow-blue-500/35"
            : "bg-white/95 text-zinc-700 border-zinc-200/80 hover:bg-white"
        }`}
        title="現在地へ移動・追従"
        aria-label="現在地へ移動・追従"
      >
        <LocateFixed className="w-5 h-5" />
      </button>

      <button
        type="button"
        onClick={handleOpenPostModal}
        className="fixed bottom-6 right-5 z-30 flex items-center gap-2 px-5 py-4 rounded-full bg-orange-500 text-white font-extrabold text-sm shadow-xl shadow-orange-500/40 hover:bg-orange-600 active:scale-95 transition ring-4 ring-white/80"
        aria-label="新しい気づきを投稿"
      >
        <Plus className="w-5 h-5 stroke-[2.8]" />
        <span>気づきを投稿</span>
      </button>

      <ProfileModal
        isOpen={isProfileModalOpen}
        onClose={() => setIsProfileModalOpen(false)}
        userId={userId}
        profile={profile}
        isSupabaseReady={supabaseReady}
        onProfileUpdated={(updated) => setProfile(updated)}
        onSignOut={handleSignOut}
      />

      <PostPinModal
        isOpen={isPostModalOpen}
        onClose={() => setIsPostModalOpen(false)}
        userId={userId}
        profile={profile}
        isSupabaseReady={supabaseReady}
        existingTags={allTagsWithCount.map((t) => t.tag)}
        defaultCenter={userLocation ?? mapCenter}
        onPinCreated={handlePinCreated}
      />

      <PinDetailModal
        clusterNode={activeClusterNode}
        currentUserId={userId}
        onClose={() => setActiveClusterNode(null)}
        onDeletePin={handleDeletePin}
        onSelectTag={(tag) => {
          if (!selectedTags.includes(tag)) {
            setSelectedTags((prev) => [...prev, tag]);
          }
        }}
      />
    </div>
  );
}
