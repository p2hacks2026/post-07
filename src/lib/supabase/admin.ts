import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

function assertServerOnly(): void {
  if (typeof window !== "undefined") {
    throw new Error(
      "createAdminSupabaseClient must only be called on the server",
    );
  }
}

function decodeJwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as { role?: unknown };
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

function resolveAdminCredentials(): {
  supabaseUrl: string;
  serviceRoleKey: string;
} {
  assertServerOnly();

  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    ""
  ).trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();

  if (
    !supabaseUrl ||
    !supabaseUrl.startsWith("http") ||
    supabaseUrl.includes("your-project-id.supabase.co")
  ) {
    throw new Error("Supabase URL is not configured for server admin client");
  }

  if (
    !serviceRoleKey ||
    serviceRoleKey === "your-service-role-key" ||
    serviceRoleKey.startsWith("sb_publishable_")
  ) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY is missing or invalid for server admin client",
    );
  }

  const jwtRole = decodeJwtRole(serviceRoleKey);
  if (jwtRole === "anon") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY must not be an anon key",
    );
  }

  return { supabaseUrl, serviceRoleKey };
}

export function isAdminSupabaseConfigured(): boolean {
  try {
    resolveAdminCredentials();
    return true;
  } catch {
    return false;
  }
}

export function createAdminSupabaseClient(): SupabaseClient<Database> {
  const { supabaseUrl, serviceRoleKey } = resolveAdminCredentials();

  return createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
