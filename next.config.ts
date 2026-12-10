import type { NextConfig } from "next";

function getSupabaseOrigins(): { httpOrigin: string | null; wsOrigin: string | null } {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl) {
    return { httpOrigin: null, wsOrigin: null };
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { httpOrigin: null, wsOrigin: null };
    }
    const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
    return {
      httpOrigin: parsed.origin,
      wsOrigin: `${wsProtocol}//${parsed.host}`,
    };
  } catch {
    return { httpOrigin: null, wsOrigin: null };
  }
}

function buildContentSecurityPolicy(): string {
  const isDev = process.env.NODE_ENV !== "production";
  const { httpOrigin, wsOrigin } = getSupabaseOrigins();

  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isDev ? ["'unsafe-eval'"] : []),
  ];

  const imgSrc = [
    "'self'",
    "data:",
    "blob:",
    "https://lh3.googleusercontent.com",
    "https://*.googleusercontent.com",
    ...(httpOrigin ? [httpOrigin] : ["https://*.supabase.co"]),
    ...(isDev ? ["http://127.0.0.1:54321", "http://localhost:54321"] : []),
  ];

  const connectSrc = [
    "'self'",
    "https://tiles.openfreemap.org",
    "https://*.openfreemap.org",
    ...(httpOrigin ? [httpOrigin] : ["https://*.supabase.co"]),
    ...(wsOrigin ? [wsOrigin] : ["wss://*.supabase.co"]),
    ...(isDev
      ? [
          "http://127.0.0.1:54321",
          "http://localhost:54321",
          "ws://127.0.0.1:54321",
          "ws://localhost:54321",
        ]
      : []),
  ];

  const directives = [
    "default-src 'self'",
    `script-src ${Array.from(new Set(scriptSrc)).join(" ")}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${Array.from(new Set(imgSrc)).join(" ")}`,
    "font-src 'self' data:",
    `connect-src ${Array.from(new Set(connectSrc)).join(" ")}`,
    "worker-src 'self' blob:",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(!isDev ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    const baseHeaders = [
      {
        key: "Content-Security-Policy",
        value: buildContentSecurityPolicy(),
      },
      {
        key: "X-Frame-Options",
        value: "DENY",
      },
      {
        key: "X-Content-Type-Options",
        value: "nosniff",
      },
      {
        key: "Referrer-Policy",
        value: "strict-origin-when-cross-origin",
      },
      {
        key: "Permissions-Policy",
        value: "camera=(self), geolocation=(self), microphone=(), payment=(), usb=()",
      },
      ...(isProd
        ? [
            {
              key: "Strict-Transport-Security",
              value: "max-age=63072000; includeSubDomains",
            },
          ]
        : []),
    ];

    return [
      {
        source: "/:path*",
        headers: baseHeaders,
      },
      {
        source: "/join/:path*",
        headers: [
          {
            key: "Referrer-Policy",
            value: "no-referrer",
          },
          {
            key: "Cache-Control",
            value: "no-store, private",
          },
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow, noarchive",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
