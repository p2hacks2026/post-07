import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export const PIN_IMAGES_BUCKET = "pin-images";
export const SIGNED_URL_TTL_SECONDS = 3600;
export const SIGNED_URL_REFRESH_BUFFER_MS = 10 * 60 * 1000;

const SIGNED_URL_BATCH_SIZE = 100;
const STORAGE_URL_PATTERN =
  /^https?:\/\/[^/]+\/storage\/v1\/object\/(?:public|authenticated|sign)\/pin-images\/(.+)$/;

const signedUrlCache = new Map<
  string,
  { signedUrl: string; expiresAt: number }
>();

export function clearPinImageUrlCache(): void {
  signedUrlCache.clear();
}

export function extractPinImagePath(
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

  const matched = trimmed.match(STORAGE_URL_PATTERN);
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

export async function resolvePinImageUrls(
  supabase: SupabaseClient<Database>,
  rawValues: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const uniquePaths = new Set<string>();

  for (const value of rawValues) {
    const path = extractPinImagePath(value);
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
    const cached = signedUrlCache.get(path);
    if (cached && cached.expiresAt - now > SIGNED_URL_REFRESH_BUFFER_MS) {
      result.set(path, cached.signedUrl);
    } else {
      pathsToSign.push(path);
    }
  }

  for (let i = 0; i < pathsToSign.length; i += SIGNED_URL_BATCH_SIZE) {
    const chunk = pathsToSign.slice(i, i + SIGNED_URL_BATCH_SIZE);
    const { data, error } = await supabase.storage
      .from(PIN_IMAGES_BUCKET)
      .createSignedUrls(chunk, SIGNED_URL_TTL_SECONDS);

    if (error) {
      console.error("Failed to create signed URLs:", error);
      continue;
    }

    if (!data) continue;

    const expiresAt = Date.now() + SIGNED_URL_TTL_SECONDS * 1000;
    for (const item of data) {
      if (item.path && item.signedUrl && !item.error) {
        signedUrlCache.set(item.path, {
          signedUrl: item.signedUrl,
          expiresAt,
        });
        result.set(item.path, item.signedUrl);
      } else if (item.error) {
        console.error(
          `Failed to sign pin image (${item.path ?? "unknown"}):`,
          item.error,
        );
      }
    }
  }

  return result;
}

export function getResolvedImageUrl(
  rawValue: string | null | undefined,
  signedUrlMap: Map<string, string>,
): string {
  if (!rawValue) return "";
  const path = extractPinImagePath(rawValue);
  if (!path) return rawValue;
  return signedUrlMap.get(path) ?? "";
}

export async function removePinImagesFromStorage(
  supabase: SupabaseClient<Database>,
  rawValues: Array<string | null | undefined>,
): Promise<{ error: Error | null }> {
  const uniquePaths = Array.from(
    new Set(
      rawValues
        .map((v) => extractPinImagePath(v))
        .filter((p): p is string => Boolean(p)),
    ),
  );

  if (uniquePaths.length === 0) {
    return { error: null };
  }

  const { error } = await supabase.storage
    .from(PIN_IMAGES_BUCKET)
    .remove(uniquePaths);

  if (error) {
    console.error("Failed to remove pin images from storage:", error);
    return { error };
  }

  for (const path of uniquePaths) {
    signedUrlCache.delete(path);
  }

  return { error: null };
}
