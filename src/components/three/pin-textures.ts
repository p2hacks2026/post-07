import * as THREE from "three";
import { BRAND_COLORS } from "@/lib/theme-colors";

/** 読み込みに失敗した URL を再試行しない期間（ミリ秒） */
const FAILED_URL_RETRY_COOLDOWN_MS = 60_000;


export type CachedPinImage = HTMLImageElement | HTMLCanvasElement;

export interface PinTextureManagerOptions {
  unfoldedSize?: number;
  maxCachedImageSize?: number;
}

export class PinTextureManager {
  private textureCache = new Map<string, THREE.Texture>();
  private imageCache = new Map<string, CachedPinImage>();
  private loadingUrls = new Set<string>();
  /** 失敗した URL → 失敗時刻。429 等で無限に再リクエストしないために保持する */
  private failedUrls = new Map<string, number>();
  private imageVersion = 0;
  private onTextureUpdate: () => void;
  private unfoldedSize: number;
  private maxCachedImageSize: number | null;

  constructor(
    onTextureUpdate: () => void,
    options?: PinTextureManagerOptions
  ) {
    this.onTextureUpdate = onTextureUpdate;
    this.unfoldedSize = options?.unfoldedSize ?? 512;
    this.maxCachedImageSize = options?.maxCachedImageSize ?? null;
  }

  private toCachedImage(img: HTMLImageElement): CachedPinImage {
    const maxDim = this.maxCachedImageSize;
    if (!maxDim || maxDim <= 0) return img;
    const largest = Math.max(img.width, img.height);
    if (!largest || largest <= maxDim) return img;

    const scale = maxDim / largest;
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return img;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas;
  }

  public getImageVersion(): number {
    return this.imageVersion;
  }

  private markFailed(url: string): void {
    this.failedUrls.set(url, Date.now());
  }

  private isInFailureCooldown(url: string): boolean {
    const failedAt = this.failedUrls.get(url);
    if (failedAt === undefined) return false;
    if (Date.now() - failedAt < FAILED_URL_RETRY_COOLDOWN_MS) return true;
    this.failedUrls.delete(url);
    return false;
  }

  public getOrLoadImage(url: string): CachedPinImage | null {
    if (!url) return null;
    const cached = this.imageCache.get(url);
    if (cached) return cached;
    if (this.isInFailureCooldown(url)) return null;
    if (!this.loadingUrls.has(url)) {
      this.loadingUrls.add(url);
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        this.loadingUrls.delete(url);
        this.imageCache.set(url, this.toCachedImage(img));
        this.imageVersion += 1;
        this.onTextureUpdate();
      };
      img.onerror = () => {
        this.loadingUrls.delete(url);
        this.markFailed(url);
      };
      img.src = url;
    }
    return null;
  }

  public clear(): void {
    this.textureCache.forEach((tex) => tex.dispose());
    this.textureCache.clear();
    this.imageCache.clear();
    this.loadingUrls.clear();
    this.imageVersion += 1;
  }

  public dispose(): void {
    this.clear();
  }

  public getUnfoldedPinTexture(url: string): THREE.Texture {

    const cacheKey = `unfolded:${url}`;
    const cached = this.textureCache.get(cacheKey);
    if (cached) return cached;

    const canvas = document.createElement("canvas");
    canvas.width = this.unfoldedSize;
    canvas.height = this.unfoldedSize;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#27272a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(cacheKey, texture);

    if (url) {
      const cachedImg = this.imageCache.get(url);
      if (cachedImg) {
        if (ctx) {
          ctx.drawImage(cachedImg, 0, 0, canvas.width, canvas.height);
          texture.needsUpdate = true;
        }
      } else if (!this.isInFailureCooldown(url)) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          const normalized = this.toCachedImage(img);
          this.imageCache.set(url, normalized);
          if (ctx) {
            ctx.drawImage(normalized, 0, 0, canvas.width, canvas.height);
            texture.needsUpdate = true;
            this.onTextureUpdate();
          }
        };
        img.onerror = () => this.markFailed(url);
        img.src = url;
      }
    }
    return texture;
  }

  public getAvatarTexture(iconUrl: string | null, name: string): THREE.Texture {

    const initial = (name.trim()[0] || "U").toUpperCase();
    const cacheKey = `avatar:${iconUrl || initial}`;
    const cached = this.textureCache.get(cacheKey);
    if (cached) return cached;

    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = BRAND_COLORS.orange;
      ctx.fillRect(0, 0, 256, 128);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 64px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initial, 128, 66);
      ctx.fillText(initial, 0, 66);
      ctx.fillText(initial, 256, 66);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(cacheKey, texture);

    if (iconUrl && !this.isInFailureCooldown(iconUrl)) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!ctx) return;
        ctx.fillStyle = "#18181b";
        ctx.fillRect(0, 0, 256, 128);
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        // 正面（u=0.5）と背面（u=0, 1）の両方に中央正方形トリミングでアイコンを描画
        ctx.drawImage(img, sx, sy, minSide, minSide, 64, 0, 128, 128);
        ctx.drawImage(img, sx, sy, minSide, minSide, -64, 0, 128, 128);
        ctx.drawImage(img, sx, sy, minSide, minSide, 192, 0, 128, 128);
        texture.needsUpdate = true;
        this.onTextureUpdate();
      };
      img.onerror = () => this.markFailed(iconUrl);
      img.src = iconUrl;
    }
    return texture;
  }

  public getPinTopLogoTexture(url = "/pin-top-logo.png"): THREE.Texture {

    const cacheKey = `top-logo:${url}`;
    const cached = this.textureCache.get(cacheKey);
    if (cached) return cached;

    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    this.textureCache.set(cacheKey, texture);

    const drawLogo = (img: CachedPinImage) => {
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const minSide = Math.min(img.width, img.height);
      const sx = (img.width - minSide) / 2;
      const sy = (img.height - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, canvas.width, canvas.height);
      texture.needsUpdate = true;
      this.onTextureUpdate();
    };

    const cachedImg = this.imageCache.get(url);
    if (cachedImg) {
      drawLogo(cachedImg);
      return texture;
    }

    if (url && !this.isInFailureCooldown(url)) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        this.imageCache.set(url, img);
        drawLogo(img);
      };
      img.onerror = () => this.markFailed(url);
      img.src = url;
    }

    return texture;
  }
}
