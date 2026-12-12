import { NextResponse } from "next/server";
import {
  AVATARS_BUCKET,
  extractAvatarPath,
  isAllowedGoogleAvatarUrl,
} from "@/lib/avatar-storage";
import { getActiveSpecialTopic } from "@/lib/daily-topics";
import {
  PIN_IMAGES_BUCKET,
  extractPinImagePath,
} from "@/lib/pin-image-storage";
import {
  createAdminSupabaseClient,
  isAdminSupabaseConfigured,
} from "@/lib/supabase/admin";
import type { PinRow, PinWithProfile, ProfileRow } from "@/types/database";

const SIGNED_TTL_SECONDS = 900;
const SIGNED_URL_BATCH_SIZE = 100;

export async function GET() {
  if (!isAdminSupabaseConfigured()) {
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  try {
    const admin = createAdminSupabaseClient();
    const activeSpecial = getActiveSpecialTopic();
    const filterSchedule = activeSpecial?.filterPinsToPeriod
      ? activeSpecial
      : null;

    let query = admin
      .from("pins")
      .select("*, profiles(id, name, icon_url)")
      .eq("is_public", true);

    if (filterSchedule) {
      query = query
        .gte("created_at", filterSchedule.startAt)
        .lt("created_at", filterSchedule.endAt);
    }

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) {
      console.error("Failed to fetch public pins:", error);
      return NextResponse.json({ error: "db_error" }, { status: 500 });
    }

    type RawRow = PinRow & {
      profiles: Pick<ProfileRow, "id" | "name" | "icon_url"> | null;
    };
    const rows = (data ?? []) as unknown as RawRow[];

    const thumbPaths = Array.from(
      new Set(
        rows
          .map((r) => extractPinImagePath(r.thumbnail_url || r.image_url))
          .filter((p): p is string => Boolean(p)),
      ),
    );
    const avatarPaths = Array.from(
      new Set(
        rows
          .map((r) => extractAvatarPath(r.profiles?.icon_url))
          .filter((p): p is string => Boolean(p)),
      ),
    );

    const signInChunks = async (bucket: string, paths: string[]) => {
      const map = new Map<string, string>();
      for (let i = 0; i < paths.length; i += SIGNED_URL_BATCH_SIZE) {
        const chunk = paths.slice(i, i + SIGNED_URL_BATCH_SIZE);
        const { data: signed, error: signErr } = await admin.storage
          .from(bucket)
          .createSignedUrls(chunk, SIGNED_TTL_SECONDS);

        if (signErr) {
          console.error(`Failed to sign ${bucket} URLs:`, signErr);
          continue;
        }

        for (const item of signed ?? []) {
          if (item.path && item.signedUrl && !item.error) {
            map.set(item.path, item.signedUrl);
          }
        }
      }
      return map;
    };

    const [thumbMap, avatarMap] = await Promise.all([
      signInChunks(PIN_IMAGES_BUCKET, thumbPaths),
      signInChunks(AVATARS_BUCKET, avatarPaths),
    ]);

    const pins: PinWithProfile[] = rows.map((row) => {
      const imagePath = extractPinImagePath(row.image_url);
      const thumbnailPath = extractPinImagePath(row.thumbnail_url);

      const resolvedThumb = row.thumbnail_url
        ? thumbnailPath
          ? (thumbMap.get(thumbnailPath) ?? null)
          : row.thumbnail_url
        : null;

      const resolvedImage = imagePath
        ? thumbMap.get(imagePath) || resolvedThumb || ""
        : row.image_url;

      const rawIcon = row.profiles?.icon_url ?? null;
      const avatarPath = extractAvatarPath(rawIcon);
      const resolvedIcon = avatarPath
        ? (avatarMap.get(avatarPath) ?? null)
        : isAllowedGoogleAvatarUrl(rawIcon)
          ? rawIcon.trim()
          : null;

      return {
        ...row,
        image_path: imagePath,
        thumbnail_path: thumbnailPath,
        image_url: resolvedImage,
        thumbnail_url: resolvedThumb,
        group_ids: [],
        profiles: row.profiles
          ? { ...row.profiles, icon_url: resolvedIcon }
          : null,
      };
    });

    return NextResponse.json(
      { pins },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
        },
      },
    );
  } catch (err) {
    console.error("Unexpected error in /api/pins/public:", err);
    return NextResponse.json({ error: "unexpected_error" }, { status: 500 });
  }
}
