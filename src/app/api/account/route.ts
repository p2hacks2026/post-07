import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AVATARS_BUCKET } from "@/lib/avatar-storage";
import { PIN_IMAGES_BUCKET } from "@/lib/pin-image-storage";
import {
  createAdminSupabaseClient,
  isAdminSupabaseConfigured,
} from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

const LIST_LIMIT = 100;
const MAX_DELETE_ITERATIONS = 500;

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

async function deleteUserStorageFolder(
  adminClient: SupabaseClient<Database>,
  bucket: string,
  userId: string,
): Promise<void> {
  const folderQueue: string[] = [userId];
  const seenFolders = new Set<string>([userId]);
  let iterations = 0;

  while (folderQueue.length > 0) {
    const prefix = folderQueue.shift()!;
    let folderOffset = 0;

    while (true) {
      if (++iterations > MAX_DELETE_ITERATIONS) {
        throw new Error(`Exceeded storage cleanup iterations for ${bucket}`);
      }

      const { data, error } = await adminClient.storage
        .from(bucket)
        .list(prefix, {
          limit: LIST_LIMIT,
          offset: folderOffset,
          sortBy: { column: "name", order: "asc" },
        });

      if (error) {
        throw new Error(
          `Failed to list ${bucket} objects for user cleanup: ${error.message}`,
        );
      }

      if (!data || data.length === 0) {
        break;
      }

      const filePaths: string[] = [];
      let subFolderCount = 0;

      for (const item of data) {
        const fullPath = `${prefix}/${item.name}`;
        if (item.id === null) {
          subFolderCount += 1;
          if (!seenFolders.has(fullPath)) {
            seenFolders.add(fullPath);
            folderQueue.push(fullPath);
          }
        } else {
          filePaths.push(fullPath);
        }
      }

      if (filePaths.length > 0) {
        const { error: removeErr } = await adminClient.storage
          .from(bucket)
          .remove(filePaths);
        if (removeErr) {
          throw new Error(
            `Failed to remove ${bucket} objects for user cleanup: ${removeErr.message}`,
          );
        }
      }

      if (data.length < LIST_LIMIT) {
        break;
      }

      folderOffset += subFolderCount;
    }
  }
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { error: "不正なリクエスト元です" },
      { status: 403 },
    );
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "アカウントを削除するにはログインが必要です" },
      { status: 401 },
    );
  }

  if (!isAdminSupabaseConfigured()) {
    return NextResponse.json(
      {
        error:
          "アカウント削除機能のサーバー設定が完了していません。管理者にお問い合わせください。",
      },
      { status: 503 },
    );
  }

  try {
    const adminClient = createAdminSupabaseClient();

    await deleteUserStorageFolder(adminClient, PIN_IMAGES_BUCKET, user.id);
    await deleteUserStorageFolder(adminClient, AVATARS_BUCKET, user.id);

    const { error: deleteUserError } =
      await adminClient.auth.admin.deleteUser(user.id);

    if (deleteUserError) {
      console.error("Failed to delete auth user:", deleteUserError);
      return NextResponse.json(
        { error: "アカウントの削除処理に失敗しました" },
        { status: 500 },
      );
    }

    await supabase.auth.signOut({ scope: "local" }).catch(() => {});

    return NextResponse.json({ deleted: true }, { status: 200 });
  } catch (err) {
    console.error("Account deletion error:", err);
    return NextResponse.json(
      { error: "アカウントの削除処理中にエラーが発生しました" },
      { status: 500 },
    );
  }
}
