import type {
  GroupInviteRow,
  GroupMemberWithProfile,
  GroupRow,
  PinWithProfile,
} from "@/types/database";

export const FIXED_INVITE_HOURS = 72;
export const FIXED_INVITE_MAX_USES = 10;
export const MAX_GROUP_NAME_LENGTH = 12;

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

export function isInviteActive(
  invite: Pick<GroupInviteRow, "revoked_at" | "expires_at" | "max_uses" | "use_count">,
): boolean {
  if (invite.revoked_at) return false;
  if (new Date(invite.expires_at).getTime() <= Date.now()) return false;
  if (invite.max_uses !== null && invite.use_count >= invite.max_uses) {
    return false;
  }
  return true;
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

export function createDemoGroupInvite(
  groupId: string,
  createdBy: string,
): GroupInviteRow {
  const now = Date.now();
  return {
    id: `demo-invite-${crypto.randomUUID()}`,
    group_id: groupId,
    token: generateDemoInviteToken(),
    created_by: createdBy,
    expires_at: new Date(now + FIXED_INVITE_HOURS * 3600 * 1000).toISOString(),
    max_uses: FIXED_INVITE_MAX_USES,
    use_count: 0,
    revoked_at: null,
    created_at: new Date(now).toISOString(),
  };
}

export function buildDemoGroupMembers(
  group: Pick<GroupRow, "id" | "created_by" | "created_at">,
  demoPins: PinWithProfile[],
): GroupMemberWithProfile[] {
  const memberMap = new Map<string, GroupMemberWithProfile>();

  for (const pin of demoPins) {
    if (
      pin.group_ids.includes(group.id) &&
      pin.profiles &&
      !memberMap.has(pin.profiles.id)
    ) {
      memberMap.set(pin.profiles.id, {
        group_id: group.id,
        user_id: pin.profiles.id,
        role: pin.profiles.id === group.created_by ? "owner" : "member",
        joined_at: group.created_at,
        profiles: {
          id: pin.profiles.id,
          name: pin.profiles.name,
          icon_url: pin.profiles.icon_url,
        },
      });
    }
  }

  if (memberMap.size === 0) {
    memberMap.set(group.created_by, {
      group_id: group.id,
      user_id: group.created_by,
      role: "owner",
      joined_at: group.created_at,
      profiles: {
        id: group.created_by,
        name: "オーナー",
        icon_url: null,
      },
    });
  }

  return Array.from(memberMap.values());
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

