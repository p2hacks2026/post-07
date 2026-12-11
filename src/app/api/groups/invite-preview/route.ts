import { NextResponse } from "next/server";
import {
  AVATARS_BUCKET,
  extractAvatarPath,
  isAllowedGoogleAvatarUrl,
} from "@/lib/avatar-storage";
import {
  isValidInviteToken,
  normalizeInviteTokenInput,
} from "@/lib/group-utils";
import {
  createAdminSupabaseClient,
  isAdminSupabaseConfigured,
} from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  GroupInvitePreview,
  GroupInvitePreviewMember,
  ProfileRow,
} from "@/types/database";

const PREVIEW_SIGNED_AVATAR_TTL_SECONDS = 600;
const MAX_PREVIEW_MEMBERS = 3;

function getAllowedOrigins(requestUrl: string): Set<string> {
  const allowed = new Set<string>([new URL(requestUrl).origin]);
  const configuredSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredSiteUrl) {
    try {
      const parsed = new URL(configuredSiteUrl);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        allowed.add(parsed.origin);
      }
    } catch {
      // 無効な URL は無視
    }
  }
  return allowed;
}

function isSameOriginRequest(request: Request): boolean {
  const allowedOrigins = getAllowedOrigins(request.url);
  const originHeader = request.headers.get("origin");
  if (originHeader) {
    return allowedOrigins.has(originHeader);
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader) {
    try {
      return allowedOrigins.has(new URL(refererHeader).origin);
    } catch {
      return false;
    }
  }

  return false;
}

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return noStoreJson({ error: "不正なリクエスト元です" }, 403);
  }

  let rawInput = "";
  try {
    const body = (await request.json()) as { token?: unknown };
    if (typeof body?.token === "string") {
      rawInput = body.token;
    }
  } catch {
    return noStoreJson({ error: "リクエスト形式が不正です" }, 400);
  }

  const token = normalizeInviteTokenInput(rawInput);
  if (!isValidInviteToken(token)) {
    return noStoreJson(
      { error: "招待コードの形式が正しくありません" },
      400,
    );
  }

  try {
    if (isAdminSupabaseConfigured()) {
      const adminClient = createAdminSupabaseClient();

      const { data: invite, error: inviteErr } = await adminClient
        .from("group_invites")
        .select("group_id, expires_at, max_uses, use_count, revoked_at")
        .eq("token", token)
        .maybeSingle();

      if (inviteErr) {
        console.error("Failed to fetch group invite for preview:", inviteErr);
        return noStoreJson(
          { error: "招待コードの確認に失敗しました" },
          500,
        );
      }

      const isExpired =
        !invite ||
        Boolean(invite.revoked_at) ||
        new Date(invite.expires_at).getTime() <= Date.now() ||
        (invite.max_uses !== null && invite.use_count >= invite.max_uses);

      if (isExpired) {
        return noStoreJson(
          { error: "有効な招待コードが見つかりませんでした" },
          404,
        );
      }

      const [{ data: group, error: groupErr }, { data: memberRows, error: memberErr }] =
        await Promise.all([
          adminClient
            .from("groups")
            .select("id, name")
            .eq("id", invite.group_id)
            .maybeSingle(),
          adminClient
            .from("group_members")
            .select("user_id, role, joined_at, profiles(id, name, icon_url)")
            .eq("group_id", invite.group_id)
            .order("joined_at", { ascending: true }),
        ]);

      if (groupErr || !group) {
        if (groupErr) {
          console.error("Failed to fetch group for invite preview:", groupErr);
        }
        return noStoreJson(
          { error: "有効な招待コードが見つかりませんでした" },
          404,
        );
      }

      if (memberErr) {
        console.error(
          "Failed to fetch group members for invite preview:",
          memberErr,
        );
      }

      type RawMemberRow = {
        user_id: string;
        role: "owner" | "member";
        joined_at: string;
        profiles:
          | Pick<ProfileRow, "id" | "name" | "icon_url">
          | Pick<ProfileRow, "id" | "name" | "icon_url">[]
          | null;
      };

      const rawMembers = ((memberRows ?? []) as unknown as RawMemberRow[]).sort(
        (a, b) => {
          if (a.role === "owner" && b.role !== "owner") return -1;
          if (a.role !== "owner" && b.role === "owner") return 1;
          return (
            new Date(a.joined_at).getTime() - new Date(b.joined_at).getTime()
          );
        },
      );

      const totalMemberCount = rawMembers.length;
      const topMembers = rawMembers.slice(0, MAX_PREVIEW_MEMBERS).map((row) => {
        const profile = Array.isArray(row.profiles)
          ? (row.profiles[0] ?? null)
          : row.profiles;
        return {
          id: row.user_id,
          name: profile?.name?.trim() || "メンバー",
          rawIconUrl: profile?.icon_url ?? null,
        };
      });

      const storagePaths = Array.from(
        new Set(
          topMembers
            .map((m) => extractAvatarPath(m.rawIconUrl))
            .filter((p): p is string => Boolean(p)),
        ),
      );

      const signedUrlMap = new Map<string, string>();
      if (storagePaths.length > 0) {
        const { data: signedData, error: signedErr } = await adminClient.storage
          .from(AVATARS_BUCKET)
          .createSignedUrls(storagePaths, PREVIEW_SIGNED_AVATAR_TTL_SECONDS);

        if (signedErr) {
          console.error(
            "Failed to sign member avatars for invite preview:",
            signedErr,
          );
        } else if (signedData) {
          for (const item of signedData) {
            if (item.path && item.signedUrl && !item.error) {
              signedUrlMap.set(item.path, item.signedUrl);
            }
          }
        }
      }

      const members: GroupInvitePreviewMember[] = topMembers.map((m) => {
        const storagePath = extractAvatarPath(m.rawIconUrl);
        let resolvedIconUrl: string | null = null;
        if (storagePath) {
          resolvedIconUrl = signedUrlMap.get(storagePath) ?? null;
        } else if (isAllowedGoogleAvatarUrl(m.rawIconUrl)) {
          resolvedIconUrl = m.rawIconUrl.trim();
        }
        return {
          id: m.id,
          name: m.name,
          icon_url: resolvedIconUrl,
        };
      });

      const preview: GroupInvitePreview = {
        group_name: group.name,
        expires_at: invite.expires_at,
        remaining_uses:
          invite.max_uses === null
            ? null
            : Math.max(invite.max_uses - invite.use_count, 0),
        member_count: totalMemberCount,
        members,
      };

      return noStoreJson({ preview }, 200);
    }

    // サーバー用キー未設定環境向けのフォールバック（既存 RPC でグループ名のみ取得）
    const supabase = await createServerSupabaseClient();
    const { data: previewRows, error: rpcErr } = await supabase.rpc(
      "get_group_invite_preview",
      { p_token: token },
    );

    if (rpcErr) {
      console.error("Fallback invite preview RPC error:", rpcErr);
      return noStoreJson(
        { error: "招待コードの確認に失敗しました" },
        500,
      );
    }

    const found = Array.isArray(previewRows) ? previewRows[0] : null;
    if (!found) {
      return noStoreJson(
        { error: "有効な招待コードが見つかりませんでした" },
        404,
      );
    }

    const preview: GroupInvitePreview = {
      group_name: found.group_name,
      expires_at: found.expires_at,
      remaining_uses: found.remaining_uses,
    };

    return noStoreJson({ preview }, 200);
  } catch (err) {
    console.error("Unexpected error in invite preview API:", err);
    return noStoreJson(
      { error: "招待コードの確認中にエラーが発生しました" },
      500,
    );
  }
}
