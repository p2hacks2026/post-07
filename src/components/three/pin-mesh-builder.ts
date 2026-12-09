import * as maplibregl from "maplibre-gl";
import * as THREE from "three";
import type { ClusterNodeItem, PinWithProfile } from "@/types/database";
import type { PinTextureManager } from "./pin-textures";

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
  badgeTopCanvas: HTMLCanvasElement;
  badgeTopCtx: CanvasRenderingContext2D;
  badgeTopTexture: THREE.CanvasTexture;
  lastRenderedKey: string;
  lastBadgeIndex: number;
  lastImageVersion: number;
}

export interface PinAnimationState {
  group: THREE.Group;
  billboardGroup: THREE.Group;
  exclamationGroup: THREE.Group;
  boxBodyGroup: THREE.Group;
  avatarGroup: THREE.Group;
  foldControl?: {
    foldGroup: THREE.Group;
    leftHinge: THREE.Group;
    rightHinge: THREE.Group;
    backHinge: THREE.Group;
    topCap: THREE.Mesh;
    bottomCap: THREE.Mesh;
    boxWidth: number;
    boxDepth: number;
  };
  slideshow?: PinSlideshowControl;
  spawnTime: number;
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
    ctx.fillStyle = "#f97316";
    ctx.fillRect(offsetX, 0, size, size);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 62px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initial, offsetX + size / 2, size / 2 + 2);
  }
  ctx.restore();
}

function drawCounterBadge(
  ctx: CanvasRenderingContext2D,
  currentOneBased: number,
  total: number,
  width: number,
  height: number,
  fontSize = 54
): void {
  ctx.fillStyle = "#4338ca";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, width - 10, height - 10);

  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${fontSize}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${currentOneBased} / ${total}`, width / 2, height / 2 + 2);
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

  // 頭のてっぺん（上面 +Y）の件数表示（スライド中間点を超えたら次の番号に切替）
  const badgeIdx = slideT >= 0.5 ? nextIdx : currentIdx;
  if (badgeIdx !== slideshow.lastBadgeIndex) {
    slideshow.lastBadgeIndex = badgeIdx;
    drawCounterBadge(
      slideshow.badgeTopCtx,
      badgeIdx + 1,
      slideshow.pins.length,
      slideshow.badgeTopCanvas.width,
      slideshow.badgeTopCanvas.height,
      74
    );
    slideshow.badgeTopTexture.needsUpdate = true;
  }
}

export function disposePinSlideshow(slideshow: PinSlideshowControl): void {
  slideshow.photoTexture.dispose();
  slideshow.avatarTexture.dispose();
  slideshow.badgeTopTexture.dispose();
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

  const groundRingGeo = new THREE.RingGeometry(0.18, 0.34, 24);
  groundRingGeo.rotateX(-Math.PI / 2);
  const groundRing = new THREE.Mesh(
    groundRingGeo,
    new THREE.MeshBasicMaterial({
      color: sortedPins.length > 1 ? 0x4f46e5 : 0xf97316,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    })
  );
  groundRing.position.y = 0.02;
  rootGroup.add(groundRing);

  const billboardGroup = new THREE.Group();
  rootGroup.add(billboardGroup);

  const exclamationGroup = new THREE.Group();
  billboardGroup.add(exclamationGroup);

  const boxBodyGroup = new THREE.Group();
  const avatarGroup = new THREE.Group();

  // 下部（常に1つのアイコン球体パーツ）
  avatarGroup.position.set(0, 0.7, 0);
  exclamationGroup.add(avatarGroup);

  const sphereRadius = 0.5;
  const boxWidth = 1.0;
  const boxHeight = 3.6;
  const boxDepth = 1.0;

  boxBodyGroup.position.set(0, 3.3, 0);
  exclamationGroup.add(boxBodyGroup);

  const perimeter = 2 * (boxWidth + boxDepth);
  const u0 = 0;
  const u1 = boxDepth / perimeter;
  const u2 = (boxDepth + boxWidth) / perimeter;
  const u3 = (2 * boxDepth + boxWidth) / perimeter;

  if (sortedPins.length === 1) {
    const pin = sortedPins[0];
    const avatarTex = textures.getAvatarTexture(
      pin.profiles?.icon_url ?? null,
      pin.profiles?.name ?? "U"
    );
    const sphereGeo = new THREE.SphereGeometry(sphereRadius, 28, 28);
    sphereGeo.rotateY(-Math.PI / 2);
    const sphereMesh = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshStandardMaterial({
        map: avatarTex,
        roughness: 0.28,
        metalness: 0.05,
      })
    );
    sphereMesh.userData = { clusterNode: node };

    const rimMesh = new THREE.Mesh(
      new THREE.RingGeometry(sphereRadius * 0.98, sphereRadius * 1.11, 28),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    rimMesh.position.z = -0.02;
    avatarGroup.add(rimMesh, sphereMesh);
    interactiveMeshes.push(sphereMesh);

    const texture = textures.getUnfoldedPinTexture(
      pin.thumbnail_url || pin.image_url
    );
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
    });

    const leftGeometry = createPanelGeometry(boxDepth, boxHeight, u0, u1);
    const frontGeometry = createPanelGeometry(boxWidth, boxHeight, u1, u2);
    const rightGeometry = createPanelGeometry(boxDepth, boxHeight, u2, u3);
    const backGeometry = createPanelGeometry(boxWidth, boxHeight, u3, 1);
    const topCapGeometry = createPanelGeometry(boxWidth, boxDepth, u1, u2, 1);
    const bottomCapGeometry = createPanelGeometry(boxWidth, boxDepth, u1, u2, 0);

    const foldGroup = new THREE.Group();
    boxBodyGroup.add(foldGroup);

    const frontPanel = new THREE.Mesh(frontGeometry, material);
    frontPanel.position.z = boxDepth / 2;
    frontPanel.userData = { clusterNode: node };
    foldGroup.add(frontPanel);

    const leftHinge = new THREE.Group();
    leftHinge.position.x = -boxWidth / 2;
    const leftPanel = new THREE.Mesh(leftGeometry, material);
    leftPanel.position.x = -boxDepth / 2;
    leftPanel.userData = { clusterNode: node };
    leftHinge.add(leftPanel);
    frontPanel.add(leftHinge);

    const rightHinge = new THREE.Group();
    rightHinge.position.x = boxWidth / 2;
    const rightPanel = new THREE.Mesh(rightGeometry, material);
    rightPanel.position.x = boxDepth / 2;
    rightPanel.userData = { clusterNode: node };
    rightHinge.add(rightPanel);
    frontPanel.add(rightHinge);

    const backHinge = new THREE.Group();
    backHinge.position.x = boxDepth;
    const backPanel = new THREE.Mesh(backGeometry, material);
    backPanel.position.x = boxWidth / 2;
    backPanel.userData = { clusterNode: node };
    backHinge.add(backPanel);
    rightHinge.add(backHinge);

    const topCap = new THREE.Mesh(topCapGeometry, material);
    topCap.position.y = boxHeight / 2;
    topCap.rotation.x = -Math.PI / 2;
    topCap.visible = false;
    topCap.userData = { clusterNode: node };
    foldGroup.add(topCap);

    const bottomCap = new THREE.Mesh(bottomCapGeometry, material);
    bottomCap.position.y = -boxHeight / 2;
    bottomCap.rotation.x = Math.PI / 2;
    bottomCap.visible = false;
    bottomCap.userData = { clusterNode: node };
    foldGroup.add(bottomCap);

    interactiveMeshes.push(
      frontPanel,
      leftPanel,
      rightPanel,
      backPanel,
      topCap,
      bottomCap
    );

    return {
      group: rootGroup,
      billboardGroup,
      exclamationGroup,
      boxBodyGroup,
      avatarGroup,
      foldControl: {
        foldGroup,
        leftHinge,
        rightHinge,
        backHinge,
        topCap,
        bottomCap,
        boxWidth,
        boxDepth,
      },
      spawnTime: now,
      spinPhase: (baseMercator.x + baseMercator.y) * 10000,
      node,
      baseMercator,
    };
  }

  // 複数投稿時：1人用と同じ縦長「！」形状に統一し、写真・アイコン・上部件数バッジを1秒ごとにスライド切替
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

  const badgeTopCanvas = document.createElement("canvas");
  badgeTopCanvas.width = 256;
  badgeTopCanvas.height = 256;
  const badgeTopCtx = badgeTopCanvas.getContext("2d")!;
  drawCounterBadge(
    badgeTopCtx,
    1,
    sortedPins.length,
    badgeTopCanvas.width,
    badgeTopCanvas.height,
    74
  );
  const badgeTopTexture = new THREE.CanvasTexture(badgeTopCanvas);
  badgeTopTexture.colorSpace = THREE.SRGBColorSpace;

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
    badgeTopCanvas,
    badgeTopCtx,
    badgeTopTexture,
    lastRenderedKey: "",
    lastBadgeIndex: 0,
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

  // 下の丸アイコン球体（1個）
  const sphereGeo = new THREE.SphereGeometry(sphereRadius, 28, 28);
  sphereGeo.rotateY(-Math.PI / 2);
  const sphereMesh = new THREE.Mesh(
    sphereGeo,
    new THREE.MeshStandardMaterial({
      map: avatarTexture,
      roughness: 0.28,
      metalness: 0.05,
    })
  );
  sphereMesh.userData = { clusterNode: node };

  const rimMesh = new THREE.Mesh(
    new THREE.RingGeometry(sphereRadius * 0.98, sphereRadius * 1.11, 28),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  );
  rimMesh.position.z = -0.02;
  avatarGroup.add(rimMesh, sphereMesh);
  interactiveMeshes.push(sphereMesh);

  // 上部の直方体（4面すべてをフルサイズ写真にし、頭のてっぺん(+Y)だけに「1 / 4」を表示）
  const boxMaterial = new THREE.MeshBasicMaterial({
    map: photoTexture,
    side: THREE.DoubleSide,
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

  const topCapMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(boxWidth, boxDepth),
    new THREE.MeshBasicMaterial({
      map: badgeTopTexture,
      side: THREE.DoubleSide,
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

  return {
    group: rootGroup,
    billboardGroup,
    exclamationGroup,
    boxBodyGroup,
    avatarGroup,
    slideshow,
    spawnTime: now,
    spinPhase: (baseMercator.x + baseMercator.y) * 10000,
    node,
    baseMercator,
  };
}
