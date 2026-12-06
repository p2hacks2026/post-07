/**
 * アップロードされた画像ファイルから3Dピン描画用の軽量サムネイルBlob（幅256px〜512px）を生成する
 */
export async function generateThumbnailBlob(
  file: File,
  targetSize = 384,
  quality = 0.84
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      const canvas = document.createElement("canvas");
      canvas.width = targetSize;
      canvas.height = targetSize;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas 2D context could not be initialized"));
        return;
      }

      // 正方形に中央クロップして3Dボックス面・連結テクスチャで見栄え良く描画
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;

      ctx.fillStyle = "#f4f4f5";
      ctx.fillRect(0, 0, targetSize, targetSize);
      ctx.drawImage(
        img,
        sx,
        sy,
        minSide,
        minSide,
        0,
        0,
        targetSize,
        targetSize
      );

      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error("サムネイル画像の生成に失敗しました"));
          }
        },
        "image/jpeg",
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("画像の読み込みに失敗しました"));
    };

    img.src = objectUrl;
  });
}

/**
 * プロフィールアイコン用の軽量正方形画像（256x256）を生成する
 */
export async function generateAvatarBlob(file: File): Promise<Blob> {
  return generateThumbnailBlob(file, 256, 0.86);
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
