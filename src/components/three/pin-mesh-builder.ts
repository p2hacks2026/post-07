import * as maplibregl from "maplibre-gl";
import * as THREE from "three";
import { BRAND_COLORS } from "@/lib/theme-colors";
import type { ClusterNodeItem, PinWithProfile } from "@/types/database";
import type { PinTextureManager } from "./pin-textures";

export const PIN_AVATAR_Y = 0.86;
export const PIN_AVATAR_RADIUS = 0.5;
export const PIN_AVATAR_TOP_Y = PIN_AVATAR_Y + PIN_AVATAR_RADIUS;
export const PIN_BOX_HEIGHT = 3.6;
/** 真上視点(pitch=0)で斜めに傾けた状態でも「！」の棒が丸アイコンに被らない下端Y位置 */
export const PIN_BOX_BOTTOM_Y = 1.94;
export const PIN_BOX_BODY_Y = PIN_BOX_BOTTOM_Y + PIN_BOX_HEIGHT / 2;
/** 下面キャップの浮動小数点チラつきを防ぎつつ、アイコン直上でクリップするY位置 */
export const PIN_BOX_CLIP_Y = PIN_BOX_BOTTOM_Y - 0.01;
/** クリップ面（PIN_BOX_CLIP_Y）の直下に棒全体が収まる開始Y位置 */
export const PIN_BOX_SPROUT_START_Y = PIN_BOX_CLIP_Y - PIN_BOX_HEIGHT / 2;

export const BASE_CLUSTER_RADIUS_PX = 52;
export const MAX_CLUSTER_SCALE = 1.8;
export const MAX_CLUSTER_PIN_COUNT = 10;
/** 最大スケール時の「！」同士が重ならないよう、最大スケールを基準にクラスタ統合範囲を算出 */
export const CLUSTER_RADIUS_PX = Math.round(
  BASE_CLUSTER_RADIUS_PX * MAX_CLUSTER_SCALE
);

/**
 * 複数枚合体した「！」のスケールを返す。
 * 1枚（1.0倍）から1枚増えるごとに均等に大きくなり、10枚で最大（1.8倍）に到達する。
 */
export function getClusterPinScale(pinCount: number): number {
  if (pinCount <= 1) return 1;
  const t = Math.min(
    (pinCount - 1) / (MAX_CLUSTER_PIN_COUNT - 1),
    1
  );
  return 1 + (MAX_CLUSTER_SCALE - 1) * t;
}

export interface PinSlideshowControl {
  pins: PinWithProfile[];
  photoCanvas: HTMLCanvasElement;
  photoCtx: CanvasRenderingContext2D;
  photoTexture: THREE.CanvasTexture;
  avatarCanvas: HTMLCanvasElement;
  avatarCtx: CanvasRenderingContext2D;
  avatarTileCanvas: HTMLCanvasElement;
  avatarTileCtx: CanvasRenderingContext2D;
  avatarTexture: THREE.CanvasTexture;
  lastRenderedKey: string;
  lastImageVersion: number;
}

export interface PinAnimationState {
  group: THREE.Group;
  billboardGroup: THREE.Group;
  exclamationGroup: THREE.Group;
  boxBodyGroup: THREE.Group;
  avatarGroup: THREE.Group;
  boxClipPlane: THREE.Plane;
  slideshow?: PinSlideshowControl;
  clusterScale: number;
  spawnTime: number;
  /** 画面の内側エリアに入って「！」の棒が生え始めた時刻（未発火なら null） */
  sproutStartTime: number | null;
  spinPhase: number;
  node: ClusterNodeItem;
  baseMercator: maplibregl.MercatorCoordinate;
}

function createPanelGeometry(
  width: number,
  height: number,
  uStart: number,
  uEnd: number,
  fixedV?: number
): THREE.PlaneGeometry {
  const geom = new THREE.PlaneGeometry(width, height);
  const uvAttr = geom.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvAttr.count; i++) {
    const originalU = uvAttr.getX(i);
    uvAttr.setX(i, uStart + originalU * (uEnd - uStart));
    if (fixedV !== undefined) {
      uvAttr.setY(i, fixedV);
    }
  }
  uvAttr.needsUpdate = true;
  return geom;
}

function drawPinPhotoSimultaneous(
  ctx: CanvasRenderingContext2D,
  currentImg: HTMLImageElement | null,
  nextImg: HTMLImageElement | null,
  slideT: number,
  size: number
): void {
  const numSlices = 4;
  const sliceW = size / numSlices;

  ctx.fillStyle = "#27272a";
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < numSlices; i++) {
    const x0 = i * sliceW;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, 0, sliceW, size);
    ctx.clip();

    if (slideT <= 0.001) {
      if (currentImg) {
        const sw = currentImg.width / numSlices;
        ctx.drawImage(
          currentImg,
          i * sw,
          0,
          sw,
          currentImg.height,
          x0,
          0,
          sliceW,
          size
        );
      }
    } else {
      const shift = slideT * sliceW;
      if (currentImg) {
        const sw = currentImg.width / numSlices;
        ctx.drawImage(
          currentImg,
          i * sw,
          0,
          sw,
          currentImg.height,
          x0 + shift,
          0,
          sliceW,
          size
        );
      }
      if (nextImg) {
        const sw = nextImg.width / numSlices;
        ctx.drawImage(
          nextImg,
          i * sw,
          0,
          sw,
          nextImg.height,
          x0 + shift - sliceW,
          0,
          sliceW,
          size
        );
      }
    }

    ctx.restore();
  }
}

function drawAvatarTile(
  ctx: CanvasRenderingContext2D,
  pin: PinWithProfile,
  textures: PinTextureManager,
  offsetX: number,
  size: number
): void {
  const iconUrl = pin.profiles?.icon_url ?? null;
  const img = iconUrl ? textures.getOrLoadImage(iconUrl) : null;

  ctx.save();
  ctx.beginPath();
  ctx.rect(offsetX, 0, size, size);
  ctx.clip();

  if (img) {
    ctx.fillStyle = "#18181b";
    ctx.fillRect(offsetX, 0, size, size);
    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, offsetX, 0, size, size);
  } else {
    const initial = (pin.profiles?.name?.trim()[0] || "U").toUpperCase();
    ctx.fillStyle = BRAND_COLORS.orange;
    ctx.fillRect(offsetX, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 62px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initial, offsetX + size / 2, size / 2 + 2);
  }
  ctx.restore();
}

export function updatePinSlideshow(
  slideshow: PinSlideshowControl,
  currentIdx: number,
  nextIdx: number,
  slideT: number,
  textures: PinTextureManager
): void {
  const imageVersion = textures.getImageVersion();
  const quantizedT = slideT <= 0.001 ? 0 : Math.round(slideT * 200);
  const renderKey = `${currentIdx}-${nextIdx}-${quantizedT}`;

  if (
    renderKey === slideshow.lastRenderedKey &&
    imageVersion === slideshow.lastImageVersion
  ) {
    return;
  }

  slideshow.lastRenderedKey = renderKey;
  slideshow.lastImageVersion = imageVersion;

  const currentPin = slideshow.pins[currentIdx];
  const nextPin = slideshow.pins[nextIdx];
  const pSize = slideshow.photoCanvas.width;

  const currentUrl = currentPin.thumbnail_url || currentPin.image_url;
  const currentImg = textures.getOrLoadImage(currentUrl);

  // 4面すべてを同時に同じタイミングで横スライド（右へ抜けて左から入る）
  const nextUrl = nextPin.thumbnail_url || nextPin.image_url;
  const nextImg = quantizedT === 0 ? null : textures.getOrLoadImage(nextUrl);
  drawPinPhotoSimultaneous(
    slideshow.photoCtx,
    currentImg,
    nextImg,
    quantizedT === 0 ? 0 : slideT,
    pSize
  );
  slideshow.photoTexture.needsUpdate = true;

  // 下の丸アイコン（128x128 タイルにスライド描画 → 正面と背面へ転写）
  const tileW = slideshow.avatarTileCanvas.width;
  if (quantizedT === 0) {
    drawAvatarTile(slideshow.avatarTileCtx, currentPin, textures, 0, tileW);
  } else {
    const shiftTile = slideT * tileW;
    drawAvatarTile(
      slideshow.avatarTileCtx,
      currentPin,
      textures,
      shiftTile,
      tileW
    );
    drawAvatarTile(
      slideshow.avatarTileCtx,
      nextPin,
      textures,
      shiftTile - tileW,
      tileW
    );
  }

  const aCtx = slideshow.avatarCtx;
  aCtx.fillStyle = "#18181b";
  aCtx.fillRect(0, 0, slideshow.avatarCanvas.width, slideshow.avatarCanvas.height);
  aCtx.drawImage(slideshow.avatarTileCanvas, 64, 0);
  aCtx.drawImage(slideshow.avatarTileCanvas, -64, 0);
  aCtx.drawImage(slideshow.avatarTileCanvas, 192, 0);
  slideshow.avatarTexture.needsUpdate = true;
}

export function disposePinSlideshow(slideshow: PinSlideshowControl): void {
  slideshow.photoTexture.dispose();
  slideshow.avatarTexture.dispose();
}

function createAvatarSphere(
  avatarGroup: THREE.Group,
  sphereRadius: number,
  avatarTexture: THREE.Texture,
  node: ClusterNodeItem,
  interactiveMeshes: THREE.Object3D[]
): void {
  const sphereGeo = new THREE.SphereGeometry(sphereRadius, 40, 40);
  sphereGeo.rotateY(-Math.PI / 2);
  const sphereMesh = new THREE.Mesh(
    sphereGeo,
    new THREE.MeshBasicMaterial({
      map: avatarTexture,
    })
  );
  sphereMesh.userData = { clusterNode: node };

  avatarGroup.add(sphereMesh);
  interactiveMeshes.push(sphereMesh);
}

function createExclamationBoxMeshes(
  boxBodyGroup: THREE.Group,
  boxWidth: number,
  boxHeight: number,
  boxDepth: number,
  photoTexture: THREE.Texture,
  topLogoTexture: THREE.Texture,
  boxClipPlane: THREE.Plane,
  node: ClusterNodeItem,
  interactiveMeshes: THREE.Object3D[]
): void {
  const perimeter = 2 * (boxWidth + boxDepth);
  const u0 = 0;
  const u1 = boxDepth / perimeter;
  const u2 = (boxDepth + boxWidth) / perimeter;
  const u3 = (2 * boxDepth + boxWidth) / perimeter;

  const boxMaterial = new THREE.MeshBasicMaterial({
    map: photoTexture,
    side: THREE.DoubleSide,
    clippingPlanes: [boxClipPlane],
  });

  const frontMesh = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxHeight, u1, u2),
    boxMaterial
  );
  frontMesh.position.z = boxDepth / 2;

  const rightMesh = new THREE.Mesh(
    createPanelGeometry(boxDepth, boxHeight, u2, u3),
    boxMaterial
  );
  rightMesh.position.x = boxWidth / 2;
  rightMesh.rotation.y = Math.PI / 2;

  const backMesh = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxHeight, u3, 1),
    boxMaterial
  );
  backMesh.position.z = -boxDepth / 2;
  backMesh.rotation.y = Math.PI;

  const leftMesh = new THREE.Mesh(
    createPanelGeometry(boxDepth, boxHeight, u0, u1),
    boxMaterial
  );
  leftMesh.position.x = -boxWidth / 2;
  leftMesh.rotation.y = -Math.PI / 2;

  const bottomCapMesh = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxDepth, u1, u2, 0),
    boxMaterial
  );
  bottomCapMesh.position.y = -boxHeight / 2;
  bottomCapMesh.rotation.x = Math.PI / 2;

  // 「！」の上面（てっぺん）にロゴを配置
  const topCapMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(boxWidth, boxDepth),
    new THREE.MeshBasicMaterial({
      map: topLogoTexture,
      side: THREE.DoubleSide,
      clippingPlanes: [boxClipPlane],
    })
  );
  topCapMesh.position.y = boxHeight / 2;
  topCapMesh.rotation.x = -Math.PI / 2;

  for (const mesh of [
    frontMesh,
    rightMesh,
    backMesh,
    leftMesh,
    bottomCapMesh,
    topCapMesh,
  ]) {
    mesh.userData = { clusterNode: node };
    boxBodyGroup.add(mesh);
    interactiveMeshes.push(mesh);
  }
}

export function buildPinNodeObject(
  node: ClusterNodeItem,
  now: number,
  originMercator: maplibregl.MercatorCoordinate,
  originScale: number,
  textures: PinTextureManager,
  interactiveMeshes: THREE.Object3D[]
): PinAnimationState {
  const sortedPins = [...node.pins].sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const clusterScale = getClusterPinScale(sortedPins.length);
  const boxClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  const baseMercator = maplibregl.MercatorCoordinate.fromLngLat(
    [node.longitude, node.latitude],
    0
  );

  const rootGroup = new THREE.Group();
  rootGroup.position.set(
    (baseMercator.x - originMercator.x) / originScale,
    0,
    (baseMercator.y - originMercator.y) / originScale
  );

  const billboardGroup = new THREE.Group();
  rootGroup.add(billboardGroup);

  const exclamationGroup = new THREE.Group();
  billboardGroup.add(exclamationGroup);

  const boxBodyGroup = new THREE.Group();
  const avatarGroup = new THREE.Group();

  // 下部（常に1つのアイコン球体パーツ）
  avatarGroup.position.set(0, PIN_AVATAR_Y, 0);
  avatarGroup.scale.setScalar(0.001);
  exclamationGroup.add(avatarGroup);

  const sphereRadius = PIN_AVATAR_RADIUS;
  const boxWidth = 1.0;
  const boxHeight = PIN_BOX_HEIGHT;
  const boxDepth = 1.0;

  // 初期フレームで一瞬飛び出さないようアイコン位置の奥に隠して開始
  boxBodyGroup.position.set(0, PIN_BOX_SPROUT_START_Y, 0);
  boxBodyGroup.visible = false;
  exclamationGroup.add(boxBodyGroup);

  const topLogoTexture = textures.getPinTopLogoTexture();

  if (sortedPins.length === 1) {
    const pin = sortedPins[0];
    const avatarTex = textures.getAvatarTexture(
      pin.profiles?.icon_url ?? null,
      pin.profiles?.name ?? "U"
    );
    createAvatarSphere(
      avatarGroup,
      sphereRadius,
      avatarTex,
      node,
      interactiveMeshes
    );

    const photoTexture = textures.getUnfoldedPinTexture(
      pin.thumbnail_url || pin.image_url
    );
    createExclamationBoxMeshes(
      boxBodyGroup,
      boxWidth,
      boxHeight,
      boxDepth,
      photoTexture,
      topLogoTexture,
      boxClipPlane,
      node,
      interactiveMeshes
    );

    return {
      group: rootGroup,
      billboardGroup,
      exclamationGroup,
      boxBodyGroup,
      avatarGroup,
      boxClipPlane,
      clusterScale,
      spawnTime: now,
      sproutStartTime: null,
      spinPhase: (baseMercator.x + baseMercator.y) * 10000,
      node,
      baseMercator,
    };
  }

  // 複数投稿時：1人用と同じ縦長「！」形状に統一し、写真とアイコンをスライド切替
  const photoCanvas = document.createElement("canvas");
  photoCanvas.width = 512;
  photoCanvas.height = 512;
  const photoCtx = photoCanvas.getContext("2d")!;
  const photoTexture = new THREE.CanvasTexture(photoCanvas);
  photoTexture.colorSpace = THREE.SRGBColorSpace;

  const avatarCanvas = document.createElement("canvas");
  avatarCanvas.width = 256;
  avatarCanvas.height = 128;
  const avatarCtx = avatarCanvas.getContext("2d")!;
  const avatarTexture = new THREE.CanvasTexture(avatarCanvas);
  avatarTexture.colorSpace = THREE.SRGBColorSpace;

  const avatarTileCanvas = document.createElement("canvas");
  avatarTileCanvas.width = 128;
  avatarTileCanvas.height = 128;
  const avatarTileCtx = avatarTileCanvas.getContext("2d")!;

  const slideshow: PinSlideshowControl = {
    pins: sortedPins,
    photoCanvas,
    photoCtx,
    photoTexture,
    avatarCanvas,
    avatarCtx,
    avatarTileCanvas,
    avatarTileCtx,
    avatarTexture,
    lastRenderedKey: "",
    lastImageVersion: -1,
  };

  // 全画像のプリロードを開始
  for (const p of sortedPins) {
    textures.getOrLoadImage(p.thumbnail_url || p.image_url);
    if (p.profiles?.icon_url) {
      textures.getOrLoadImage(p.profiles.icon_url);
    }
  }
  updatePinSlideshow(slideshow, 0, 1 % sortedPins.length, 0, textures);

  createAvatarSphere(
    avatarGroup,
    sphereRadius,
    avatarTexture,
    node,
    interactiveMeshes
  );

  createExclamationBoxMeshes(
    boxBodyGroup,
    boxWidth,
    boxHeight,
    boxDepth,
    photoTexture,
    topLogoTexture,
    boxClipPlane,
    node,
    interactiveMeshes
  );

  return {
    group: rootGroup,
    billboardGroup,
    exclamationGroup,
    boxBodyGroup,
    avatarGroup,
    boxClipPlane,
    slideshow,
    clusterScale,
    spawnTime: now,
    sproutStartTime: null,
    spinPhase: (baseMercator.x + baseMercator.y) * 10000,
    node,
    baseMercator,
  };
}
