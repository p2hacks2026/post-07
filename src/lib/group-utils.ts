const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{24,64}$/;

export function normalizeInviteTokenInput(input: string): string {
  const trimmed = input.trim();
  const joinMatch = trimmed.match(/\/join\/([^/?#]+)/i);
  if (joinMatch) {
    try {
      return decodeURIComponent(joinMatch[1]).trim();
    } catch {
      return "";
    }
  }
  return trimmed;
}

export function isValidInviteToken(token: string): boolean {
  return INVITE_TOKEN_PATTERN.test(token);
}

export function buildGroupInviteUrl(token: string, origin?: string): string {
  const resolvedOrigin =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  return `${resolvedOrigin}/join/${encodeURIComponent(token.trim())}`;
}

export function generateDemoInviteToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function formatInviteExpiry(expiresAt: string): string {
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "期限不明";
  return date.toLocaleString("ja-JP", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
