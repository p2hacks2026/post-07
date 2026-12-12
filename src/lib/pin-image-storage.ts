import {
  DEFAULT_SIGNED_URL_REFRESH_BUFFER_MS,
  DEFAULT_SIGNED_URL_TTL_SECONDS,
  createStorageSignedUrlResolver,
} from "@/lib/signed-url-cache";

export const PIN_IMAGES_BUCKET = "pin-images";
export const SIGNED_URL_TTL_SECONDS = DEFAULT_SIGNED_URL_TTL_SECONDS;
export const SIGNED_URL_REFRESH_BUFFER_MS = DEFAULT_SIGNED_URL_REFRESH_BUFFER_MS;

const STORAGE_URL_PATTERN =
  /^https?:\/\/[^/]+\/storage\/v1\/object\/(?:public|authenticated|sign)\/pin-images\/(.+)$/;

const pinImageResolver = createStorageSignedUrlResolver({
  bucket: PIN_IMAGES_BUCKET,
  storageUrlPattern: STORAGE_URL_PATTERN,
  ttlSeconds: SIGNED_URL_TTL_SECONDS,
  refreshBufferMs: SIGNED_URL_REFRESH_BUFFER_MS,
  label: "pin image",
});

export const clearPinImageUrlCache = pinImageResolver.clearCache;
export const extractPinImagePath = pinImageResolver.extractPath;
export const resolvePinImageUrls = pinImageResolver.resolveUrls;
export const removePinImagesFromStorage = pinImageResolver.removeFromStorage;

export function getResolvedImageUrl(
  rawValue: string | null | undefined,
  signedUrlMap: Map<string, string>,
): string {
  if (!rawValue) return "";
  const path = extractPinImagePath(rawValue);
  if (!path) return rawValue;
  return signedUrlMap.get(path) ?? "";
}

