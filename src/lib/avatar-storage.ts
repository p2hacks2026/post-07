import {
  DEFAULT_SIGNED_URL_REFRESH_BUFFER_MS,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  createStorageSignedUrlResolver,
} from "@/lib/signed-url-cache";

export const AVATARS_BUCKET = "avatars";
export const AVATAR_SIGNED_URL_TTL_SECONDS = DEFAULT_SIGNED_URL_TTL_SECONDS;
export const AVATAR_SIGNED_URL_REFRESH_BUFFER_MS =
  DEFAULT_SIGNED_URL_REFRESH_BUFFER_MS;

const AVATAR_STORAGE_URL_PATTERN =
  /^https?:\/\/[^/]+\/storage\/v1\/object\/(?:public|authenticated|sign)\/avatars\/(.+)$/;
const GOOGLE_AVATAR_URL_PATTERN =
  /^https:\/\/lh[0-9]*\.googleusercontent\.com\/[^\s"'<>]+$/;

const avatarResolver = createStorageSignedUrlResolver({
  bucket: AVATARS_BUCKET,
  storageUrlPattern: AVATAR_STORAGE_URL_PATTERN,
  ttlSeconds: AVATAR_SIGNED_URL_TTL_SECONDS,
  refreshBufferMs: AVATAR_SIGNED_URL_REFRESH_BUFFER_MS,
  label: "avatar",
});

export const clearAvatarUrlCache = avatarResolver.clearCache;
export const extractAvatarPath = avatarResolver.extractPath;
export const resolveAvatarUrls = avatarResolver.resolveUrls;
export const removeAvatarsFromStorage = avatarResolver.removeFromStorage;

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

export function getResolvedAvatarUrl(
  rawValue: string | null | undefined,
  signedUrlMap: Map<string, string>,
): string | null {
  if (!rawValue) return null;
  const path = extractAvatarPath(rawValue);
  if (!path) return rawValue;
  return signedUrlMap.get(path) ?? null;
}

