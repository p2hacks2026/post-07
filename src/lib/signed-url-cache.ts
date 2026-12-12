import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export const DEFAULT_SIGNED_URL_TTL_SECONDS = 900;
export const DEFAULT_SIGNED_URL_REFRESH_BUFFER_MS = 3 * 60 * 1000;
const SIGNED_URL_BATCH_SIZE = 100;

export interface SignedUrlCacheEntry {
  signedUrl: string;
  expiresAt: number;
}

export function extractStorageObjectPath(
  value: string | null | undefined,
  storageUrlPattern: RegExp,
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

  const matched = trimmed.match(storageUrlPattern);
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

export interface StorageSignedUrlResolverOptions {
  bucket: string;
  storageUrlPattern: RegExp;
  ttlSeconds?: number;
  refreshBufferMs?: number;
  label?: string;
}

export function createStorageSignedUrlResolver({
  bucket,
  storageUrlPattern,
  ttlSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
  refreshBufferMs = DEFAULT_SIGNED_URL_REFRESH_BUFFER_MS,
  label = bucket,
}: StorageSignedUrlResolverOptions) {
  const cache = new Map<string, SignedUrlCacheEntry>();

  const extractPath = (value: string | null | undefined): string | null =>
    extractStorageObjectPath(value, storageUrlPattern);

  const clearCache = (): void => {
    cache.clear();
  };

  const resolveUrls = async (
    supabase: SupabaseClient<Database>,
    rawValues: Array<string | null | undefined>,
  ): Promise<Map<string, string>> => {
    const result = new Map<string, string>();
    const uniquePaths = new Set<string>();

    for (const value of rawValues) {
      const path = extractPath(value);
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
      const cached = cache.get(path);
      if (cached && cached.expiresAt - now > refreshBufferMs) {
        result.set(path, cached.signedUrl);
      } else {
        pathsToSign.push(path);
      }
    }

    for (let i = 0; i < pathsToSign.length; i += SIGNED_URL_BATCH_SIZE) {
      const chunk = pathsToSign.slice(i, i + SIGNED_URL_BATCH_SIZE);
      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrls(chunk, ttlSeconds);

      if (error) {
        console.error(`Failed to create ${label} signed URLs:`, error);
        continue;
      }

      if (!data) continue;

      const expiresAt = Date.now() + ttlSeconds * 1000;
      for (const item of data) {
        if (item.path && item.signedUrl && !item.error) {
          cache.set(item.path, {
            signedUrl: item.signedUrl,
            expiresAt,
          });
          result.set(item.path, item.signedUrl);
        } else if (item.error) {
          console.error(
            `Failed to sign ${label} (${item.path ?? "unknown"}):`,
            item.error,
          );
        }
      }
    }

    return result;
  };

  const removeFromStorage = async (
    supabase: SupabaseClient<Database>,
    rawValues: Array<string | null | undefined>,
  ): Promise<{ error: Error | null }> => {
    const uniquePaths = Array.from(
      new Set(
        rawValues
          .map((v) => extractPath(v))
          .filter((p): p is string => Boolean(p)),
      ),
    );

    if (uniquePaths.length === 0) {
      return { error: null };
    }

    const { error } = await supabase.storage.from(bucket).remove(uniquePaths);

    if (error) {
      console.error(`Failed to remove ${label} from storage:`, error);
      return { error };
    }

    for (const path of uniquePaths) {
      cache.delete(path);
    }

    return { error: null };
  };

  return {
    extractPath,
    clearCache,
    resolveUrls,
    removeFromStorage,
  };
}
