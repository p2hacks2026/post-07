function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(blob);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("画像の読み込みに失敗しました"));
    };

    img.src = objectUrl;
  });
}

function canvasToWebpBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        canvas.toBlob(
          (fallbackBlob) => {
            if (fallbackBlob) resolve(fallbackBlob);
            else reject(new Error("WebP画像の生成に失敗しました"));
          },
          "image/jpeg",
          quality
        );
      },
      "image/webp",
      quality
    );
  });
}

async function drawResizedWebp(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  quality: number
): Promise<Blob> {
  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight));
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context could not be initialized");
  }

  ctx.drawImage(source, 0, 0, width, height);
  return canvasToWebpBlob(canvas, quality);
}

async function drawSquareThumbnailWebp(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  targetSize: number,
  quality: number
): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = targetSize;
  canvas.height = targetSize;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context could not be initialized");
  }

  // 正方形に中央クロップして3Dボックス面・連結テクスチャで見栄え良く描画
  const minSide = Math.min(srcWidth, srcHeight);
  const sx = (srcWidth - minSide) / 2;
  const sy = (srcHeight - minSide) / 2;

  ctx.fillStyle = "#f4f4f5";
  ctx.fillRect(0, 0, targetSize, targetSize);
  ctx.drawImage(source, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);

  return canvasToWebpBlob(canvas, quality);
}

export const PIN_PHOTO_ASPECT_WIDTH = 18;
export const PIN_PHOTO_ASPECT_HEIGHT = 5;
export const PIN_PHOTO_ASPECT_RATIO =
  PIN_PHOTO_ASPECT_WIDTH / PIN_PHOTO_ASPECT_HEIGHT;

function computeCenterCropRect(
  srcWidth: number,
  srcHeight: number,
  targetAspect: number
): { sx: number; sy: number; sw: number; sh: number } {
  const srcAspect = srcWidth / srcHeight;
  if (srcAspect > targetAspect) {
    const sw = srcHeight * targetAspect;
    return {
      sx: (srcWidth - sw) / 2,
      sy: 0,
      sw,
      sh: srcHeight,
    };
  }
  const sh = srcWidth / targetAspect;
  return {
    sx: 0,
    sy: (srcHeight - sh) / 2,
    sw: srcWidth,
    sh,
  };
}

async function drawAspectCroppedWebp(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  targetAspect: number,
  maxWidth: number,
  quality: number,
  rotateCCW90 = false
): Promise<Blob> {
  const cropAspect = rotateCCW90 ? 1 / targetAspect : targetAspect;
  const crop = computeCenterCropRect(srcWidth, srcHeight, cropAspect);
  const longSide = rotateCCW90 ? crop.sh : crop.sw;
  const outW = Math.max(1, Math.round(Math.min(maxWidth, longSide)));
  const outH = Math.max(1, Math.round(outW / targetAspect));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context could not be initialized");
  }

  if (rotateCCW90) {
    ctx.save();
    ctx.translate(0, outH);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(
      source,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      0,
      outH,
      outW
    );
    ctx.restore();
  } else {
    ctx.drawImage(
      source,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      0,
      0,
      outW,
      outH
    );
  }
  return canvasToWebpBlob(canvas, quality);
}

/**
 * アップロードされた画像をアスペクト比を保ったままWebP形式のBlobに変換する
 */
export async function convertToWebpBlob(
  source: Blob,
  maxDimension = 1600,
  quality = 0.86
): Promise<Blob> {
  const img = await loadImageFromBlob(source);
  return drawResizedWebp(img, img.width, img.height, maxDimension, quality);
}

/**
 * アップロードされた画像ファイルから3Dピン描画用の軽量WebPサムネイルBlobを生成する
 */
export async function generateThumbnailBlob(
  source: Blob,
  targetSize = 384,
  quality = 0.84
): Promise<Blob> {
  const img = await loadImageFromBlob(source);
  return drawSquareThumbnailWebp(
    img,
    img.width,
    img.height,
    targetSize,
    quality
  );
}

/**
 * 静止画Blobを中央から指定アスペクト比（既定18:5）で切り抜き、オリジナルWebPとサムネイルWebPを生成する
 */
export async function capturePhotoBlobToAspectBlobs(
  source: Blob,
  targetAspect = PIN_PHOTO_ASPECT_RATIO,
  maxWidth = 1800,
  thumbMaxWidth = 720,
  rotateCCW90 = false,
  expectedPortrait?: boolean
): Promise<{ origBlob: Blob; thumbBlob: Blob }> {
  const img = await loadImageFromBlob(source);
  if (
    expectedPortrait !== undefined &&
    img.height > img.width !== expectedPortrait
  ) {
    throw new Error("Orientation mismatch between photo and preview");
  }

  const [origBlob, thumbBlob] = await Promise.all([
    drawAspectCroppedWebp(
      img,
      img.width,
      img.height,
      targetAspect,
      maxWidth,
      0.86,
      rotateCCW90
    ),
    drawAspectCroppedWebp(
      img,
      img.width,
      img.height,
      targetAspect,
      thumbMaxWidth,
      0.84,
      rotateCCW90
    ),
  ]);

  return { origBlob, thumbBlob };
}

/**
 * HTMLVideoElement の実ピクセル解像度から直接、指定アスペクト比（既定18:5）のオリジナルWebPとサムネイルWebPを1パスで生成する
 */
export async function captureVideoFrameToBlobs(
  video: HTMLVideoElement,
  maxWidth = 1800,
  thumbMaxWidth = 720,
  targetAspect = PIN_PHOTO_ASPECT_RATIO,
  rotateCCW90 = false
): Promise<{ origBlob: Blob; thumbBlob: Blob }> {
  const srcWidth = video.videoWidth;
  const srcHeight = video.videoHeight;
  if (!srcWidth || !srcHeight) {
    throw new Error("カメラ映像の解像度を取得できませんでした");
  }

  const [origBlob, thumbBlob] = await Promise.all([
    drawAspectCroppedWebp(
      video,
      srcWidth,
      srcHeight,
      targetAspect,
      maxWidth,
      0.86,
      rotateCCW90
    ),
    drawAspectCroppedWebp(
      video,
      srcWidth,
      srcHeight,
      targetAspect,
      thumbMaxWidth,
      0.84,
      rotateCCW90
    ),
  ]);

  return { origBlob, thumbBlob };
}

/**
 * プロフィールアイコン用の軽量正方形WebP画像（256x256）を生成する
 */
export async function generateAvatarBlob(source: Blob): Promise<Blob> {
  return generateThumbnailBlob(source, 256, 0.86);
}

/**
 * ハッシュタグの正規化（先頭の # / ＃ や前後の空白を除去）
 */
export function normalizeHashtag(raw: string): string {
  return raw
    .trim()
    .replace(/^[#＃]+/, "")
    .trim();
}

/**
 * カンマ・空白・改行区切り等のタグ文字列配列から重複のない正規化済みタグ配列を返す
 */
export function normalizeTagList(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of tags) {
    const cleaned = normalizeHashtag(item);
    if (cleaned.length > 0 && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}
