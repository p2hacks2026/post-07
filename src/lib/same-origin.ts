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

export function isSameOriginRequest(request: Request): boolean {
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
