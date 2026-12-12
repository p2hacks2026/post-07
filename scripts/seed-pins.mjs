#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const SEED_DIR = path.join(REPO_ROOT, "supabase", "seed");
const DEFAULT_SEED_FILE = path.join(SEED_DIR, "pins.json");

const SEED_SOURCE = "post-07-seed";
const AUTHOR_KEY_REGEX = /^[a-z0-9][a-z0-9_-]{0,31}$/;
const PIN_KEY_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const MAX_PIN_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB (0006_storage_upload_hardening.sql)
const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2MB (0006_storage_upload_hardening.sql)
const MAX_CAPTION_LENGTH = 1000;
const MAX_TOPIC_LENGTH = 200;
const MAX_TAG_COUNT = 20;
const MAX_TAG_LENGTH = 30;
const MAX_AUTHOR_NAME_LENGTH = 50;

const ALLOWED_IMAGE_FORMATS = {
  ".jpg": { ext: "jpg", mime: "image/jpeg", format: "jpeg" },
  ".jpeg": { ext: "jpeg", mime: "image/jpeg", format: "jpeg" },
  ".png": { ext: "png", mime: "image/png", format: "png" },
  ".webp": { ext: "webp", mime: "image/webp", format: "webp" },
};

function printHelp() {
  console.log(`
使い方:
  npm run seed:check [-- --file <path>]
    pins.json と画像ファイルをオフラインで検証します（DB 接続不要）。

  npm run seed:push -- [--dry-run] [--prune] [--file <path>]
    pins.json の内容を Supabase へ冪等に反映します（要 SERVICE_ROLE_KEY）。
      --dry-run   変更予定の内容のみ表示し、DB/Storage へは書き込みません
      --prune     pins.json から削除されたシードピンを DB/Storage からも削除します
      --file      参照する JSON ファイルを指定します（既定: supabase/seed/pins.json）

  npm run seed:clean -- [--yes]
    シードスクリプトで投入した偽ユーザー・ピン・画像のみを削除します。
      --yes       確認用ドライランではなく実際に削除を実行します
`.trim());
}

function parseCliArgs(argv) {
  const [subcommand, ...rest] = argv;
  const options = {
    dryRun: false,
    prune: false,
    yes: false,
    help: false,
    file: DEFAULT_SEED_FILE,
    unknownArgs: [],
  };

  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--prune") {
      options.prune = true;
    } else if (arg === "--yes") {
      options.yes = true;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (arg === "--file") {
      const next = rest[i + 1];
      if (!next || next.startsWith("-")) {
        options.unknownArgs.push("--file の後ろにファイルパスを指定してください");
      } else {
        options.file = path.isAbsolute(next)
          ? next
          : path.resolve(REPO_ROOT, next);
        i += 1;
      }
    } else if (arg.startsWith("--file=")) {
      const val = arg.slice("--file=".length);
      if (!val) {
        options.unknownArgs.push("--file= の後ろにファイルパスを指定してください");
      } else {
        options.file = path.isAbsolute(val)
          ? val
          : path.resolve(REPO_ROOT, val);
      }
    } else {
      options.unknownArgs.push(`不明なオプション: ${arg}`);
    }
  }

  return { subcommand, options };
}

function loadEnvFiles() {
  const envFiles = [
    path.join(REPO_ROOT, ".env.local"),
    path.join(REPO_ROOT, ".env"),
  ];

  for (const filePath of envFiles) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, "utf8");
    const lines = raw.split(/\r?\n/);

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const withoutExport = trimmed.startsWith("export ")
        ? trimmed.slice("export ".length).trim()
        : trimmed;

      const eqIndex = withoutExport.indexOf("=");
      if (eqIndex <= 0) continue;

      const key = withoutExport.slice(0, eqIndex).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (process.env[key] !== undefined && process.env[key] !== "") continue;

      let value = withoutExport.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
      ) {
        value = value.slice(1, -1);
      } else {
        const inlineCommentIndex = value.indexOf(" #");
        if (inlineCommentIndex !== -1) {
          value = value.slice(0, inlineCommentIndex).trim();
        }
      }

      process.env[key] = value;
    }
  }
}

function deterministicUuid(namespace, key) {
  const hash = createHash("sha256")
    .update(`${namespace}:${key}`, "utf8")
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  // RFC 4122 UUID v5 layout
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function authorUuid(authorKey) {
  return deterministicUuid(`${SEED_SOURCE}:author`, authorKey);
}

function pinUuid(pinKey) {
  return deterministicUuid(`${SEED_SOURCE}:pin`, pinKey);
}

function authorEmail(authorKey) {
  return `seed-${authorKey}@seed.post07.invalid`;
}

function isManagedSeedUser(user) {
  return (
    user?.app_metadata?.seed_managed === true &&
    user?.app_metadata?.seed_source === SEED_SOURCE
  );
}

function detectImageFormat(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(4, 8).toString("ascii") === "ftyp"
  ) {
    return "heic/avif";
  }
  if (buffer.length >= 6 && buffer.subarray(0, 3).toString("ascii") === "GIF") {
    return "gif";
  }
  return "unknown";
}

function isPathInside(parentDir, targetPath) {
  const relative = path.relative(parentDir, targetPath);
  return (
    relative !== "" &&
    !relative.startsWith("..") &&
    !path.isAbsolute(relative)
  );
}

function resolveAndValidateImage(rawPath, maxBytes, label) {
  if (typeof rawPath !== "string" || rawPath.trim() === "") {
    return { error: `${label}: 画像パスが空です。` };
  }

  const trimmed = rawPath.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("data:")) {
    return {
      error: `${label}: 画像は URL ではなくリポジトリ内のローカルファイルパス（例: images/sample.jpg）を指定してください（指定値: ${trimmed}）。`,
    };
  }
  if (path.isAbsolute(trimmed)) {
    return {
      error: `${label}: 絶対パスではなく、supabase/seed/ またはリポジトリルートからの相対パスを指定してください（指定値: ${trimmed}）。`,
    };
  }
  if (trimmed.split(/[\\/]/).includes("..")) {
    return {
      error: `${label}: 画像パスに ".." は使用できません（指定値: ${trimmed}）。`,
    };
  }

  const normalizedRel = trimmed.replace(/^\.\//, "");
  const seedRelativeCandidate = path.resolve(SEED_DIR, normalizedRel);
  const repoRelativeCandidate = path.resolve(REPO_ROOT, normalizedRel);

  const candidates = [];
  if (isPathInside(SEED_DIR, seedRelativeCandidate)) {
    candidates.push(seedRelativeCandidate);
  }
  if (isPathInside(REPO_ROOT, repoRelativeCandidate)) {
    candidates.push(repoRelativeCandidate);
  }

  const resolvedPath = candidates.find(
    (p) => fs.existsSync(p) && fs.statSync(p).isFile(),
  );

  if (!resolvedPath) {
    return {
      error: `${label}: 画像ファイルが見つかりません（指定値: "${trimmed}"）。supabase/seed/${normalizedRel} または ${normalizedRel} に配置してください。`,
    };
  }

  const rawExt = path.extname(resolvedPath).toLowerCase();
  const formatMeta = ALLOWED_IMAGE_FORMATS[rawExt];
  if (!formatMeta) {
    return {
      error: `${label}: 対応していない拡張子です（"${path.basename(resolvedPath)}"）。JPG / JPEG / PNG / WebP のみ使用できます。`,
    };
  }

  const stats = fs.statSync(resolvedPath);
  if (stats.size <= 0) {
    return {
      error: `${label}: 画像ファイルが空（0バイト）です（"${path.relative(REPO_ROOT, resolvedPath)}"）。`,
    };
  }
  if (stats.size > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    const actualMb = (stats.size / (1024 * 1024)).toFixed(2);
    return {
      error: `${label}: 画像サイズが大きすぎます（${actualMb}MB / 上限 ${maxMb}MB: "${path.relative(REPO_ROOT, resolvedPath)}"）。画像を縮小してください。`,
    };
  }

  const buffer = fs.readFileSync(resolvedPath);
  const actualFormat = detectImageFormat(buffer);
  if (actualFormat !== formatMeta.format) {
    return {
      error: `${label}: ファイルの拡張子（${rawExt}）と中身の実形式（${actualFormat}）が一致しません（"${path.relative(REPO_ROOT, resolvedPath)}"）。拡張子の書き換えではなく JPG / PNG / WebP 形式で書き出してください。`,
    };
  }

  return {
    file: {
      resolvedPath,
      relativePath: path.relative(REPO_ROOT, resolvedPath),
      ext: formatMeta.ext,
      mime: formatMeta.mime,
      size: stats.size,
      buffer,
    },
  };
}

function validateSeedData(filePath) {
  const errors = [];
  const warnings = [];

  if (!fs.existsSync(filePath)) {
    return {
      ok: false,
      errors: [`シード定義ファイルが見つかりません: ${filePath}`],
      warnings,
    };
  }

  let rawJson;
  try {
    rawJson = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    return {
      ok: false,
      errors: [
        `シード定義ファイルを読み込めませんでした: ${err instanceof Error ? err.message : String(err)}`,
      ],
      warnings,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    return {
      ok: false,
      errors: [
        `JSON の構文エラーです（カンマや括弧の過不足を確認してください）: ${err instanceof Error ? err.message : String(err)}`,
      ],
      warnings,
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      errors: ['JSON のルートは { "authors": [...], "pins": [...] } のオブジェクトにしてください。'],
      warnings,
    };
  }

  if (!Array.isArray(parsed.authors) || parsed.authors.length === 0) {
    errors.push('"authors" は 1 件以上の投稿者配列である必要があります。');
  }
  if (!Array.isArray(parsed.pins)) {
    errors.push('"pins" は配列である必要があります。');
  }

  const normalizedAuthors = [];
  const authorKeySet = new Set();

  if (Array.isArray(parsed.authors)) {
    parsed.authors.forEach((rawAuthor, index) => {
      const label = `authors[${index}]`;
      if (!rawAuthor || typeof rawAuthor !== "object" || Array.isArray(rawAuthor)) {
        errors.push(`${label}: オブジェクト形式で記述してください。`);
        return;
      }

      const key = typeof rawAuthor.key === "string" ? rawAuthor.key.trim() : "";
      if (!AUTHOR_KEY_REGEX.test(key)) {
        errors.push(
          `${label}.key: 半角小文字英数字・ハイフン(-)・アンダースコア(_)のみで1〜32文字にしてください（先頭は英数字、指定値: "${String(rawAuthor.key ?? "")}"）。`,
        );
      } else if (authorKeySet.has(key)) {
        errors.push(`${label}.key: "${key}" が重複しています。`);
      } else {
        authorKeySet.add(key);
      }

      const name = typeof rawAuthor.name === "string" ? rawAuthor.name.trim() : "";
      if (name.length < 1 || name.length > MAX_AUTHOR_NAME_LENGTH) {
        errors.push(
          `${label}.name: 1〜${MAX_AUTHOR_NAME_LENGTH}文字で入力してください。`,
        );
      }

      let avatarFile = null;
      if (rawAuthor.avatar !== undefined && rawAuthor.avatar !== null && rawAuthor.avatar !== "") {
        const res = resolveAndValidateImage(
          rawAuthor.avatar,
          MAX_AVATAR_BYTES,
          `${label}.avatar`,
        );
        if (res.error) {
          errors.push(res.error);
        } else {
          avatarFile = res.file;
        }
      }

      normalizedAuthors.push({
        key,
        userId: AUTHOR_KEY_REGEX.test(key) ? authorUuid(key) : "",
        email: AUTHOR_KEY_REGEX.test(key) ? authorEmail(key) : "",
        name,
        avatarFile,
      });
    });
  }

  const normalizedPins = [];
  const pinKeySet = new Set();

  if (Array.isArray(parsed.pins)) {
    parsed.pins.forEach((rawPin, index) => {
      const label = `pins[${index}]`;
      if (!rawPin || typeof rawPin !== "object" || Array.isArray(rawPin)) {
        errors.push(`${label}: オブジェクト形式で記述してください。`);
        return;
      }

      const key = typeof rawPin.key === "string" ? rawPin.key.trim() : "";
      if (!PIN_KEY_REGEX.test(key)) {
        errors.push(
          `${label}.key: 半角小文字英数字・ハイフン(-)・アンダースコア(_)のみで1〜64文字にしてください（先頭は英数字、指定値: "${String(rawPin.key ?? "")}"）。`,
        );
      } else if (pinKeySet.has(key)) {
        errors.push(`${label}.key: "${key}" が重複しています。`);
      } else {
        pinKeySet.add(key);
      }

      const authorKey =
        typeof rawPin.authorKey === "string" ? rawPin.authorKey.trim() : "";
      if (!authorKey) {
        errors.push(`${label}.authorKey: 投稿者の key を指定してください。`);
      } else if (!authorKeySet.has(authorKey)) {
        errors.push(
          `${label}.authorKey: "${authorKey}" は authors に登録されていません。`,
        );
      }

      const imageRes = resolveAndValidateImage(
        rawPin.image,
        MAX_PIN_IMAGE_BYTES,
        `${label}.image`,
      );
      if (imageRes.error) {
        errors.push(imageRes.error);
      }

      const lat = rawPin.latitude;
      if (typeof lat !== "number" || !Number.isFinite(lat) || lat < -90 || lat > 90) {
        errors.push(
          `${label}.latitude: -90〜90 の数値で指定してください（指定値: ${String(lat)}）。`,
        );
      }

      const lng = rawPin.longitude;
      if (typeof lng !== "number" || !Number.isFinite(lng) || lng < -180 || lng > 180) {
        errors.push(
          `${label}.longitude: -180〜180 の数値で指定してください（指定値: ${String(lng)}）。`,
        );
      }

      let caption = null;
      if (rawPin.caption !== undefined && rawPin.caption !== null) {
        if (typeof rawPin.caption !== "string") {
          errors.push(`${label}.caption: 文字列または null で指定してください。`);
        } else {
          const trimmedCaption = rawPin.caption.trim();
          if (trimmedCaption.length > MAX_CAPTION_LENGTH) {
            errors.push(
              `${label}.caption: ${MAX_CAPTION_LENGTH}文字以内で入力してください（現在 ${trimmedCaption.length} 文字）。`,
            );
          } else {
            caption = trimmedCaption.length > 0 ? trimmedCaption : null;
          }
        }
      }

      let topic = null;
      if (rawPin.topic !== undefined && rawPin.topic !== null) {
        if (typeof rawPin.topic !== "string") {
          errors.push(`${label}.topic: 文字列または null を指定してください。`);
        } else {
          const trimmedTopic = rawPin.topic.trim();
          if (trimmedTopic.length > MAX_TOPIC_LENGTH) {
            errors.push(
              `${label}.topic: ${MAX_TOPIC_LENGTH}文字以内で入力してください（現在 ${trimmedTopic.length} 文字）。`,
            );
          } else {
            topic = trimmedTopic.length > 0 ? trimmedTopic : null;
          }
        }
      }

      const normalizedTags = [];
      const seenTags = new Set();
      if (rawPin.tags !== undefined && rawPin.tags !== null) {
        if (!Array.isArray(rawPin.tags)) {
          errors.push(`${label}.tags: 文字列の配列で指定してください。`);
        } else {
          let strippedHash = false;
          rawPin.tags.forEach((rawTag, tagIndex) => {
            if (typeof rawTag !== "string") {
              errors.push(`${label}.tags[${tagIndex}]: 文字列で指定してください。`);
              return;
            }
            let tag = rawTag.trim();
            if (tag.startsWith("#")) {
              tag = tag.replace(/^#+/, "").trim();
              strippedHash = true;
            }
            if (tag.length < 1 || tag.length > MAX_TAG_LENGTH) {
              errors.push(
                `${label}.tags[${tagIndex}]: トリム後 1〜${MAX_TAG_LENGTH}文字で入力してください（指定値: "${rawTag}"）。`,
              );
              return;
            }
            if (!seenTags.has(tag)) {
              seenTags.add(tag);
              normalizedTags.push(tag);
            }
          });
          if (strippedHash) {
            warnings.push(
              `${label}.tags: 先頭の "#" を自動除去して登録します。`,
            );
          }
          if (normalizedTags.length > MAX_TAG_COUNT) {
            errors.push(
              `${label}.tags: タグは最大 ${MAX_TAG_COUNT} 件までです（現在 ${normalizedTags.length} 件）。`,
            );
          }
        }
      }

      let isPublic = true;
      if (rawPin.isPublic !== undefined) {
        if (typeof rawPin.isPublic !== "boolean") {
          errors.push(`${label}.isPublic: true または false を指定してください。`);
        } else {
          isPublic = rawPin.isPublic;
        }
      }

      let createdAt = null;
      if (rawPin.createdAt !== undefined && rawPin.createdAt !== null && rawPin.createdAt !== "") {
        if (typeof rawPin.createdAt !== "string") {
          errors.push(`${label}.createdAt: ISO 8601 日時文字列で指定してください。`);
        } else {
          const ms = Date.parse(rawPin.createdAt);
          if (!Number.isFinite(ms)) {
            errors.push(
              `${label}.createdAt: 日時として解釈できません（指定値: "${rawPin.createdAt}"）。`,
            );
          } else {
            createdAt = new Date(ms).toISOString();
          }
        }
      }

      const userId = AUTHOR_KEY_REGEX.test(authorKey) ? authorUuid(authorKey) : "";
      const storagePath =
        userId && PIN_KEY_REGEX.test(key) && imageRes.file
          ? `${userId}/seed-${key}.${imageRes.file.ext}`
          : "";

      normalizedPins.push({
        key,
        pinId: PIN_KEY_REGEX.test(key) ? pinUuid(key) : "",
        authorKey,
        userId,
        imageFile: imageRes.file ?? null,
        storagePath,
        latitude: lat,
        longitude: lng,
        caption,
        topic,
        tags: normalizedTags,
        isPublic,
        createdAt,
      });
    });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    authors: normalizedAuthors,
    pins: normalizedPins,
  };
}

function decodeJwtRole(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    );
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

function createSupabaseAdminClient() {
  loadEnvFiles();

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
    throw new Error(
      "SUPABASE_URL または NEXT_PUBLIC_SUPABASE_URL が正しく設定されていません（.env.local 等を確認してください）。",
    );
  }

  if (!serviceRoleKey || serviceRoleKey === "your-service-role-key") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY が設定されていません。Supabase ダッシュボードの Settings > API から service_role（または secret）キーを取得し、.env.local に設定してください。",
    );
  }

  if (serviceRoleKey.startsWith("sb_publishable_")) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY に publishable キー（sb_publishable_...）が設定されています。必ず service_role / secret キーを設定してください。",
    );
  }

  const jwtRole = decodeJwtRole(serviceRoleKey);
  if (jwtRole === "anon") {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY に anon キーが設定されています。必ず service_role キーを設定してください。",
    );
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return {
    client,
    supabaseUrl: supabaseUrl.replace(/\/+$/, ""),
  };
}

async function listAllAuthUsers(supabase) {
  const users = [];
  let page = 1;
  const perPage = 1000;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) {
      throw new Error(`Auth ユーザー一覧の取得に失敗しました: ${error.message}`);
    }
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < perPage) break;
    page += 1;
  }

  return users;
}

async function runCheck(options) {
  const result = validateSeedData(options.file);
  const relFile = path.relative(REPO_ROOT, options.file);

  if (result.warnings.length > 0) {
    console.warn("⚠ 警告:");
    for (const w of result.warnings) {
      console.warn(`  - ${w}`);
    }
  }

  if (!result.ok) {
    console.error(`✖ 検証エラー（${relFile}）:`);
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(
    `✔ 検証成功（${relFile}）: 投稿者 ${result.authors.length}名 / ピン ${result.pins.length}件 / すべての画像・制約が有効です。`,
  );
}

async function runPush(options) {
  const validation = validateSeedData(options.file);
  const relFile = path.relative(REPO_ROOT, options.file);

  if (validation.warnings.length > 0) {
    console.warn("⚠ 警告:");
    for (const w of validation.warnings) {
      console.warn(`  - ${w}`);
    }
  }

  if (!validation.ok) {
    console.error(`✖ 検証エラーのため中断しました（${relFile}）:`);
    for (const err of validation.errors) {
      console.error(`  - ${err}`);
    }
    process.exitCode = 1;
    return;
  }

  const { client: supabase, supabaseUrl } = createSupabaseAdminClient();
  const allAuthUsers = await listAllAuthUsers(supabase);

  const authUserById = new Map(allAuthUsers.map((u) => [u.id, u]));
  const authUserByEmail = new Map(
    allAuthUsers
      .filter((u) => typeof u.email === "string")
      .map((u) => [u.email.toLowerCase(), u]),
  );

  // 安全ガード: 既存の実ユーザーと ID / Email が衝突しないか確認
  for (const author of validation.authors) {
    const byId = authUserById.get(author.userId);
    const byEmail = authUserByEmail.get(author.email.toLowerCase());
    if (byId && !isManagedSeedUser(byId)) {
      throw new Error(
        `安全ガード: ユーザーID "${author.userId}" はシード管理外の既存ユーザーと衝突しているため中断しました。`,
      );
    }
    if (byEmail && !isManagedSeedUser(byEmail)) {
      throw new Error(
        `安全ガード: メールアドレス "${author.email}" はシード管理外の既存ユーザーと衝突しているため中断しました。`,
      );
    }
  }

  const managedUsers = allAuthUsers.filter(isManagedSeedUser);
  const allManagedUserIds = Array.from(
    new Set([
      ...managedUsers.map((u) => u.id),
      ...validation.authors.map((a) => a.userId),
    ]),
  );

  let existingSeedPins = [];
  if (allManagedUserIds.length > 0) {
    const { data: existingPinsData, error: existingPinsErr } = await supabase
      .from("pins")
      .select("id, user_id, image_url, thumbnail_url, created_at")
      .in("user_id", allManagedUserIds);

    if (existingPinsErr) {
      throw new Error(
        `既存シードピンの取得に失敗しました: ${existingPinsErr.message}`,
      );
    }
    existingSeedPins = existingPinsData ?? [];
  }

  const existingPinById = new Map(existingSeedPins.map((p) => [p.id, p]));
  const desiredPinIdSet = new Set(validation.pins.map((p) => p.pinId));

  const authorsToCreate = validation.authors.filter(
    (a) => !authUserById.has(a.userId),
  );
  const authorsToUpdate = validation.authors.filter((a) =>
    authUserById.has(a.userId),
  );
  const pinsToCreate = validation.pins.filter((p) => !existingPinById.has(p.pinId));
  const pinsToUpdate = validation.pins.filter((p) => existingPinById.has(p.pinId));
  const pinsToPrune = options.prune
    ? existingSeedPins.filter((p) => !desiredPinIdSet.has(p.id))
    : [];

  if (options.dryRun) {
    console.log("=== ドライラン結果（DB/Storage への変更は行っていません） ===");
    console.log(`接続先: ${supabaseUrl}`);
    console.log(
      `投稿者: 新規作成 ${authorsToCreate.length}名 / 更新 ${authorsToUpdate.length}名`,
    );
    console.log(
      `ピン: 新規作成 ${pinsToCreate.length}件 / 更新 ${pinsToUpdate.length}件`,
    );
    if (options.prune) {
      console.log(`--prune 削除予定ピン: ${pinsToPrune.length}件`);
      for (const p of pinsToPrune) {
        console.log(`  - pin ${p.id} (${p.image_url})`);
      }
    }
    return;
  }

  // 1. 投稿者（Auth ユーザー + アバター + profiles）を同期
  for (const author of validation.authors) {
    const existingUser = authUserById.get(author.userId);
    if (!existingUser) {
      const { error: createUserErr } = await supabase.auth.admin.createUser({
        id: author.userId,
        email: author.email,
        email_confirm: true,
        ban_duration: "876000h",
        user_metadata: {
          full_name: author.name,
        },
        app_metadata: {
          seed_managed: true,
          seed_source: SEED_SOURCE,
          seed_key: author.key,
        },
      });
      if (createUserErr) {
        throw new Error(
          `投稿者 "${author.key}" の作成に失敗しました: ${createUserErr.message}`,
        );
      }
    } else {
      const currentName = existingUser.user_metadata?.full_name;
      if (currentName !== author.name) {
        const { error: updateUserErr } =
          await supabase.auth.admin.updateUserById(author.userId, {
            user_metadata: {
              ...(existingUser.user_metadata ?? {}),
              full_name: author.name,
            },
          });
        if (updateUserErr) {
          throw new Error(
            `投稿者 "${author.key}" のメタデータ更新に失敗しました: ${updateUserErr.message}`,
          );
        }
      }
    }

    let iconUrl = null;
    if (author.avatarFile) {
      const avatarPath = `${author.userId}/seed-avatar.${author.avatarFile.ext}`;
      const { error: uploadAvatarErr } = await supabase.storage
        .from("avatars")
        .upload(avatarPath, author.avatarFile.buffer, {
          contentType: author.avatarFile.mime,
          cacheControl: "3600",
          upsert: true,
        });
      if (uploadAvatarErr) {
        throw new Error(
          `投稿者 "${author.key}" のアバターアップロードに失敗しました: ${uploadAvatarErr.message}`,
        );
      }
      iconUrl = avatarPath;
    }

    const { error: profileErr } = await supabase.from("profiles").upsert(
      {
        id: author.userId,
        name: author.name,
        icon_url: iconUrl,
      },
      { onConflict: "id" },
    );
    if (profileErr) {
      throw new Error(
        `投稿者 "${author.key}" の profiles 更新に失敗しました: ${profileErr.message}`,
      );
    }
  }

  // 2. ピン画像アップロード + pins テーブル upsert
  const baseNowMs = Date.now();
  const staleStoragePaths = new Set();

  for (let i = 0; i < validation.pins.length; i += 1) {
    const pin = validation.pins[i];
    const existingPin = existingPinById.get(pin.pinId);

    const { error: uploadErr } = await supabase.storage
      .from("pin-images")
      .upload(pin.storagePath, pin.imageFile.buffer, {
        contentType: pin.imageFile.mime,
        cacheControl: "3600",
        upsert: true,
      });

    if (uploadErr) {
      throw new Error(
        `ピン "${pin.key}" の画像アップロードに失敗しました: ${uploadErr.message}`,
      );
    }

    const createdAt =
      pin.createdAt ??
      existingPin?.created_at ??
      new Date(baseNowMs - i * 60_000).toISOString();

    const { error: upsertPinErr } = await supabase.from("pins").upsert(
      {
        id: pin.pinId,
        user_id: pin.userId,
        group_id: null,
        image_url: pin.storagePath,
        thumbnail_url: pin.storagePath,
        latitude: pin.latitude,
        longitude: pin.longitude,
        caption: pin.caption,
        topic: pin.topic,
        tags: pin.tags,
        is_public: pin.isPublic,
        created_at: createdAt,
      },
      { onConflict: "id" },
    );

    if (upsertPinErr) {
      throw new Error(
        `ピン "${pin.key}" の DB 反映に失敗しました: ${upsertPinErr.message}`,
      );
    }

    if (existingPin) {
      if (existingPin.image_url && existingPin.image_url !== pin.storagePath) {
        staleStoragePaths.add(existingPin.image_url);
      }
      if (
        existingPin.thumbnail_url &&
        existingPin.thumbnail_url !== pin.storagePath
      ) {
        staleStoragePaths.add(existingPin.thumbnail_url);
      }
    }
  }

  if (staleStoragePaths.size > 0) {
    const { error: removeStaleErr } = await supabase.storage
      .from("pin-images")
      .remove(Array.from(staleStoragePaths));
    if (removeStaleErr) {
      console.warn(
        `⚠ 旧ピン画像の削除で警告が発生しました: ${removeStaleErr.message}`,
      );
    }
  }

  // 3. --prune: JSON から消されたシードピンを削除
  if (options.prune && pinsToPrune.length > 0) {
    const pruneIds = pinsToPrune.map((p) => p.id);
    const prunePaths = Array.from(
      new Set(
        pinsToPrune
          .flatMap((p) => [p.image_url, p.thumbnail_url])
          .filter((v) => typeof v === "string" && v.length > 0),
      ),
    );

    const { error: deletePinsErr } = await supabase
      .from("pins")
      .delete()
      .in("id", pruneIds);
    if (deletePinsErr) {
      throw new Error(
        `不要ピンの DB 削除に失敗しました: ${deletePinsErr.message}`,
      );
    }

    if (prunePaths.length > 0) {
      const { error: removeFilesErr } = await supabase.storage
        .from("pin-images")
        .remove(prunePaths);
      if (removeFilesErr) {
        console.warn(
          `⚠ 不要ピン画像の削除で警告が発生しました: ${removeFilesErr.message}`,
        );
      }
    }
  }

  console.log(
    `✔ 本番反映完了: 投稿者 ${validation.authors.length}名（新規 ${authorsToCreate.length} / 更新 ${authorsToUpdate.length}）、ピン ${validation.pins.length}件（新規 ${pinsToCreate.length} / 更新 ${pinsToUpdate.length}${options.prune ? ` / 削除 ${pinsToPrune.length}` : ""}）を反映しました。`,
  );
}

async function runClean(options) {
  const { client: supabase, supabaseUrl } = createSupabaseAdminClient();
  const allAuthUsers = await listAllAuthUsers(supabase);
  const managedUsers = allAuthUsers.filter(isManagedSeedUser);

  if (managedUsers.length === 0) {
    console.log("削除対象のシード管理データはありませんでした。");
    return;
  }

  const managedUserIds = managedUsers.map((u) => u.id);
  const { data: seedPins, error: pinsErr } = await supabase
    .from("pins")
    .select("id, image_url, thumbnail_url")
    .in("user_id", managedUserIds);

  if (pinsErr) {
    throw new Error(`シードピンの取得に失敗しました: ${pinsErr.message}`);
  }

  const targetPins = seedPins ?? [];
  const pinStoragePaths = Array.from(
    new Set(
      targetPins
        .flatMap((p) => [p.image_url, p.thumbnail_url])
        .filter((v) => typeof v === "string" && v.length > 0),
    ),
  );

  if (!options.yes) {
    console.log("=== シードデータ削除プレビュー（まだ削除されていません） ===");
    console.log(`接続先: ${supabaseUrl}`);
    console.log(`削除対象のシード管理ユーザー: ${managedUsers.length}名`);
    console.log(`削除対象のシードピン: ${targetPins.length}件`);
    console.log(`削除対象の pin-images ファイル: ${pinStoragePaths.length}件`);
    console.log(
      "\n実際に削除するには、以下を実行してください:\n  npm run seed:clean -- --yes",
    );
    return;
  }

  if (pinStoragePaths.length > 0) {
    for (let i = 0; i < pinStoragePaths.length; i += 100) {
      const chunk = pinStoragePaths.slice(i, i + 100);
      const { error: removePinImgErr } = await supabase.storage
        .from("pin-images")
        .remove(chunk);
      if (removePinImgErr) {
        console.warn(
          `⚠ pin-images 削除時の警告: ${removePinImgErr.message}`,
        );
      }
    }
  }

  for (const userId of managedUserIds) {
    const { data: avatarObjects, error: listAvatarErr } = await supabase.storage
      .from("avatars")
      .list(userId, { limit: 100 });
    if (!listAvatarErr && avatarObjects && avatarObjects.length > 0) {
      const avatarPaths = avatarObjects.map((obj) => `${userId}/${obj.name}`);
      const { error: removeAvatarErr } = await supabase.storage
        .from("avatars")
        .remove(avatarPaths);
      if (removeAvatarErr) {
        console.warn(
          `⚠ avatars 削除時の警告 (${userId}): ${removeAvatarErr.message}`,
        );
      }
    }
  }

  if (targetPins.length > 0) {
    const { error: deletePinsErr } = await supabase
      .from("pins")
      .delete()
      .in("user_id", managedUserIds);
    if (deletePinsErr) {
      throw new Error(
        `シードピンの削除に失敗しました: ${deletePinsErr.message}`,
      );
    }
  }

  for (const user of managedUsers) {
    const { error: deleteUserErr } = await supabase.auth.admin.deleteUser(
      user.id,
    );
    if (deleteUserErr) {
      throw new Error(
        `シードユーザー (${user.id}) の削除に失敗しました: ${deleteUserErr.message}`,
      );
    }
  }

  console.log(
    `✔ シードデータの削除完了: ユーザー ${managedUsers.length}名・ピン ${targetPins.length}件・画像 ${pinStoragePaths.length}件を削除しました。`,
  );
}

async function main() {
  const { subcommand, options } = parseCliArgs(process.argv.slice(2));

  if (options.help || !subcommand || subcommand === "help" || subcommand === "--help" || subcommand === "-h") {
    printHelp();
    return;
  }

  if (options.unknownArgs.length > 0) {
    for (const msg of options.unknownArgs) {
      console.error(`✖ ${msg}`);
    }
    printHelp();
    process.exitCode = 1;
    return;
  }

  if (subcommand === "check") {
    await runCheck(options);
    return;
  }

  if (subcommand === "push") {
    await runPush(options);
    return;
  }

  if (subcommand === "clean") {
    await runClean(options);
    return;
  }

  console.error(`✖ 不明なコマンド: ${subcommand}`);
  printHelp();
  process.exitCode = 1;
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`✖ 実行エラー: ${message}`);
  if (/permission denied/i.test(message)) {
    console.error(
      "ヒント: 最新マイグレーション（supabase/migrations/0015_service_role_table_and_validator_grants.sql）が対象 DB に適用されているか確認してください。",
    );
  }
  process.exitCode = 1;
});
