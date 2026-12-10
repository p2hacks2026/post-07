import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export const AVATARS_BUCKET = "avatars";
export const AVATAR_SIGNED_URL_TTL_SECONDS = 900;
export const AVATAR_SIGNED_URL_REFRESH_BUFFER_MS = 3 * 60 * 1000;

const SIGNED_URL_BATCH_SIZE = 100;
const AVATAR_STORAGE_URL_PATTERN =
  /^https?:\/\/[^/]+\/storage\/v1\/object\/(?:public|authenticated|sign)\/avatars\/(.+)$/;
const GOOGLE_AVATAR_URL_PATTERN =
  /^https:\/\/lh[0-9]*\.googleusercontent\.com\/[^\s"'<>]+$/;

const avatarSignedUrlCache = new Map<
  string,
  { signedUrl: string; expiresAt: number }
>();

export function clearAvatarUrlCache(): void {
  avatarSignedUrlCache.clear();
}

export function extractAvatarPath(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (
    trimmed.startsWith("/") ||
    trimmed.startsWith("blob:") ||
    trimmed.startsWith("data:")
  ) {
    return null;
  }

  const matched = trimmed.match(AVATAR_STORAGE_URL_PATTERN);
  if (matched) {
    const path = matched[1].split("?")[0].replace(/^\/+/, "");
    return path || null;
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return null;
  }

  const normalized = trimmed.split("?")[0].replace(/^\/+/, "");
  return normalized || null;
}

export function isAllowedGoogleAvatarUrl(
  url: string | null | undefined,
): url is string {
  if (!url) return false;
  return GOOGLE_AVATAR_URL_PATTERN.test(url.trim());
}

export function sanitizeInitialIconUrl(
  url: string | null | undefined,
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  return isAllowedGoogleAvatarUrl(trimmed) ? trimmed : null;
}

export function normalizeStoredIconValue(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const storagePath = extractAvatarPath(trimmed);
  if (storagePath) return storagePath;
  if (isAllowedGoogleAvatarUrl(trimmed)) return trimmed;
  return null;
}

export async function resolveAvatarUrls(
  supabase: SupabaseClient<Database>,
  rawValues: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const uniquePaths = new Set<string>();

  for (const value of rawValues) {
    const path = extractAvatarPath(value);
    if (path) {
      uniquePaths.add(path);
    }
  }

  if (uniquePaths.size === 0) {
    return result;
  }

  const now = Date.now();
  const pathsToSign: string[] = [];

  for (const path of uniquePaths) {
    const cached = avatarSignedUrlCache.get(path);
    if (
      cached &&
      cached.expiresAt - now > AVATAR_SIGNED_URL_REFRESH_BUFFER_MS
    ) {
      result.set(path, cached.signedUrl);
    } else {
      pathsToSign.push(path);
    }
  }

  for (let i = 0; i < pathsToSign.length; i += SIGNED_URL_BATCH_SIZE) {
    const chunk = pathsToSign.slice(i, i + SIGNED_URL_BATCH_SIZE);
    const { data, error } = await supabase.storage
      .from(AVATARS_BUCKET)
      .createSignedUrls(chunk, AVATAR_SIGNED_URL_TTL_SECONDS);

    if (error) {
      console.error("Failed to create avatar signed URLs:", error);
      continue;
    }

    if (!data) continue;

    const expiresAt = Date.now() + AVATAR_SIGNED_URL_TTL_SECONDS * 1000;
    for (const item of data) {
      if (item.path && item.signedUrl && !item.error) {
        avatarSignedUrlCache.set(item.path, {
          signedUrl: item.signedUrl,
          expiresAt,
        });
        result.set(item.path, item.signedUrl);
      } else if (item.error) {
        console.error(
          `Failed to sign avatar (${item.path ?? "unknown"}):`,
          item.error,
        );
      }
    }
  }

  return result;
}

export function getResolvedAvatarUrl(
  rawValue: string | null | undefined,
  signedUrlMap: Map<string, string>,
): string | null {
  if (!rawValue) return null;
  const path = extractAvatarPath(rawValue);
  if (!path) return rawValue;
  return signedUrlMap.get(path) ?? null;
}

export async function removeAvatarsFromStorage(
  supabase: SupabaseClient<Database>,
  rawValues: Array<string | null | undefined>,
): Promise<{ error: Error | null }> {
  const uniquePaths = Array.from(
    new Set(
      rawValues
        .map((v) => extractAvatarPath(v))
        .filter((p): p is string => Boolean(p)),
    ),
  );

  if (uniquePaths.length === 0) {
    return { error: null };
  }

  const { error } = await supabase.storage
    .from(AVATARS_BUCKET)
    .remove(uniquePaths);

  if (error) {
    console.error("Failed to remove avatars from storage:", error);
    return { error };
  }

  for (const path of uniquePaths) {
    avatarSignedUrlCache.delete(path);
  }

  return { error: null };
}
