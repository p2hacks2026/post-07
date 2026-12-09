export function formatGroupCode(code: string): string {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== 12) return code;
  return `${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8, 12)}`;
}

export function normalizeGroupCodeInput(input: string): string {
  const trimmed = input.trim();
  const joinMatch = trimmed.match(/\/join\/([^/?#]+)/i);
  const target = joinMatch ? decodeURIComponent(joinMatch[1]) : trimmed;
  return target.replace(/\D/g, "");
}

export function isValidGroupCode(code: string): boolean {
  return /^[0-9]{12}$/.test(code);
}

export function buildGroupInviteUrl(code: string, origin?: string): string {
  const normalized = code.replace(/\D/g, "");
  const resolvedOrigin =
    origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  return `${resolvedOrigin}/join/${normalized}`;
}

export function generateDemoGroupCode(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let result = "";
  for (let i = 0; i < 12; i++) {
    const digit = i === 0 ? (bytes[i] % 9) + 1 : bytes[i] % 10;
    result += String(digit);
  }
  return result;
}
