"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { PinTextureManager } from "@/components/three/pin-textures";
import type { PinWithProfile } from "@/types/database";

export type PinViewerItem = Pick<
  PinWithProfile,
  "id" | "image_url" | "thumbnail_url" | "profiles"
>;

interface PinDetail3DViewerProps {
  pin: PinViewerItem;
  preloadPins?: PinViewerItem[];
  isExpanded: boolean;
  onToggleExpanded: () => void;
}

interface ViewerController {
  applyPin: (pin: PinViewerItem, expanded: boolean) => void;
  updatePinPhoto: (pin: PinViewerItem) => void;
  preloadPins: (pins: PinViewerItem[]) => void;
}

const DOUBLE_TAP_MAX_INTERVAL_MS = 340;
const DOUBLE_TAP_MAX_DISTANCE_PX = 42;
const TAP_MAX_MOVE_PX = 12;
const TAP_MAX_DURATION_MS = 300;
const UNFOLD_DURATION_SEC = 0.52;
const UNFOLD_STAGGER_SEC = 0.1;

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

function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (!disposedGeometries.has(obj.geometry)) {
        disposedGeometries.add(obj.geometry);
        obj.geometry.dispose();
      }
      const materials = Array.isArray(obj.material)
        ? obj.material
        : [obj.material];
      for (const m of materials) {
        if (!disposedMaterials.has(m)) {
          disposedMaterials.add(m);
          m.dispose();
        }
      }
    }
  });
}

function computeUnfoldedSize(imgAspect: number): {
  width: number;
  height: number;
} {
  const clampedAspect = Math.max(0.65, Math.min(2.0, imgAspect));
  const maxWidth = 4.0;
  const maxHeight = 3.55;
  if (clampedAspect >= maxWidth / maxHeight) {
    return {
      width: maxWidth,
      height: Math.max(2.0, maxWidth / clampedAspect),
    };
  }
  return {
    width: Math.max(2.2, maxHeight * clampedAspect),
    height: maxHeight,
  };
}

export function PinDetail3DViewer({
  pin,
  preloadPins,
  isExpanded,
  onToggleExpanded,
}: PinDetail3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<ViewerController | null>(null);
  const initialPinRef = useRef(pin);
  const initialPreloadPinsRef = useRef(preloadPins);
  const isExpandedRef = useRef(isExpanded);
  const onToggleExpandedRef = useRef(onToggleExpanded);

  useEffect(() => {
    isExpandedRef.current = isExpanded;
  }, [isExpanded]);

  useEffect(() => {
    onToggleExpandedRef.current = onToggleExpanded;
  }, [onToggleExpanded]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    let containerAspect = width / height;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      40,
      containerAspect,
      0.1,
      100
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.background = "transparent";

    // ライティング
    scene.add(new THREE.AmbientLight(0xffffff, 1.95));
    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dirLight1.position.set(4, 8, 6);
    const dirLight2 = new THREE.DirectionalLight(0xe0e7ff, 0.7);
    dirLight2.position.set(-5, 4, -4);
    scene.add(dirLight1, dirLight2);

    const textureManager = new PinTextureManager(() => {
      // アバター読み込み完了時は次フレームで自動描画される
    });

    // 高解像度の展開用写真テクスチャ（WebGL2のtexStorage2D制約に合わせキャンバスサイズは固定）
    let imageAspect = 4 / 3;
    const photoCanvas = document.createElement("canvas");
    photoCanvas.width = 1024;
    photoCanvas.height = 1024;
    const photoCtx = photoCanvas.getContext("2d");
    if (photoCtx) {
      photoCtx.fillStyle = "#27272a";
      photoCtx.fillRect(0, 0, photoCanvas.width, photoCanvas.height);
    }
    const photoTexture = new THREE.CanvasTexture(photoCanvas);
    photoTexture.colorSpace = THREE.SRGBColorSpace;
    photoTexture.anisotropy = Math.min(
      renderer.capabilities.getMaxAnisotropy(),
      4
    );

    let disposed = false;
    let pinLoadSeq = 0;
    const loadedImages = new Map<string, HTMLImageElement>();
    const preloadingUrls = new Set<string>();

    const drawPhotoToCanvas = (img: HTMLImageElement) => {
      const naturalW = img.naturalWidth || img.width || 1;
      const naturalH = img.naturalHeight || img.height || 1;
      imageAspect = naturalW / naturalH;
      if (photoCtx) {
        photoCtx.clearRect(0, 0, photoCanvas.width, photoCanvas.height);
        photoCtx.drawImage(img, 0, 0, photoCanvas.width, photoCanvas.height);
        photoTexture.needsUpdate = true;
      }
    };

    const preloadImageUrl = (url: string) => {
      if (!url || loadedImages.has(url) || preloadingUrls.has(url)) return;
      preloadingUrls.add(url);
      const img = new Image();
      if (!url.startsWith("blob:") && !url.startsWith("data:")) {
        img.crossOrigin = "anonymous";
      }
      img.onload = () => {
        preloadingUrls.delete(url);
        if (disposed) return;
        loadedImages.set(url, img);
      };
      img.onerror = () => {
        preloadingUrls.delete(url);
      };
      img.src = url;
    };

    const loadPhotoForPin = (
      primaryUrl: string,
      fallbackUrl: string,
      seq: number
    ) => {
      const cachedPrimary = primaryUrl ? loadedImages.get(primaryUrl) : undefined;
      if (cachedPrimary) {
        drawPhotoToCanvas(cachedPrimary);
        return;
      }

      const cachedFallback = fallbackUrl
        ? loadedImages.get(fallbackUrl)
        : undefined;
      if (cachedFallback) {
        drawPhotoToCanvas(cachedFallback);
      } else if (photoCtx) {
        photoCtx.fillStyle = "#27272a";
        photoCtx.fillRect(0, 0, photoCanvas.width, photoCanvas.height);
        photoTexture.needsUpdate = true;
      }

      const fetchIntoTexture = (url: string, allowFallback: boolean) => {
        if (!url) return;
        const img = new Image();
        if (!url.startsWith("blob:") && !url.startsWith("data:")) {
          img.crossOrigin = "anonymous";
        }
        img.onload = () => {
          if (disposed) return;
          loadedImages.set(url, img);
          if (seq !== pinLoadSeq) return;
          drawPhotoToCanvas(img);
        };
        img.onerror = () => {
          if (disposed || seq !== pinLoadSeq) return;
          if (allowFallback && fallbackUrl) {
            const existingFallback = loadedImages.get(fallbackUrl);
            if (existingFallback) {
              drawPhotoToCanvas(existingFallback);
            } else {
              fetchIntoTexture(fallbackUrl, false);
            }
          }
        };
        img.src = url;
      };

      fetchIntoTexture(primaryUrl, true);
    };

    const pivotGroup = new THREE.Group();
    scene.add(pivotGroup);

    // 下部アバター球体（「！」の点）
    const avatarGroup = new THREE.Group();
    avatarGroup.position.set(0, 0.75, 0);
    pivotGroup.add(avatarGroup);

    const sphereRadius = 0.5;
    const initialPin = initialPinRef.current;
    const sphereMaterial = new THREE.MeshBasicMaterial({
      map: textureManager.getAvatarTexture(
        initialPin.profiles?.icon_url ?? null,
        initialPin.profiles?.name ?? "U"
      ),
    });
    const sphereGeo = new THREE.SphereGeometry(sphereRadius, 48, 48);
    sphereGeo.rotateY(-Math.PI / 2);
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMaterial);
    avatarGroup.add(sphereMesh);

    // 上部直方体（「！」の縦棒：展開図配列 左→正面→右→背面）
    const boxBodyGroup = new THREE.Group();
    boxBodyGroup.position.set(0, 3.35, 0);
    pivotGroup.add(boxBodyGroup);

    const boxWidth = 1.0;
    const boxHeight = 3.5;
    const boxDepth = 1.0;
    const perimeter = 2 * (boxWidth + boxDepth);
    const u0 = 0;
    const u1 = boxDepth / perimeter;
    const u2 = (boxDepth + boxWidth) / perimeter;
    const u3 = (2 * boxDepth + boxWidth) / perimeter;

    const panelMaterial = new THREE.MeshBasicMaterial({
      map: photoTexture,
      side: THREE.DoubleSide,
    });

    const foldGroup = new THREE.Group();
    boxBodyGroup.add(foldGroup);

    const frontPanel = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxHeight, u1, u2),
      panelMaterial
    );
    frontPanel.position.z = boxDepth / 2;
    foldGroup.add(frontPanel);

    const leftHinge = new THREE.Group();
    leftHinge.position.x = -boxWidth / 2;
    const leftPanel = new THREE.Mesh(
      createPanelGeometry(boxDepth, boxHeight, u0, u1),
      panelMaterial
    );
    leftPanel.position.x = -boxDepth / 2;
    leftHinge.add(leftPanel);
    frontPanel.add(leftHinge);

    const rightHinge = new THREE.Group();
    rightHinge.position.x = boxWidth / 2;
    const rightPanel = new THREE.Mesh(
      createPanelGeometry(boxDepth, boxHeight, u2, u3),
      panelMaterial
    );
    rightPanel.position.x = boxDepth / 2;
    rightHinge.add(rightPanel);
    frontPanel.add(rightHinge);

    const backHinge = new THREE.Group();
    backHinge.position.x = boxDepth;
    const backPanel = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxHeight, u3, 1),
      panelMaterial
    );
    backPanel.position.x = boxWidth / 2;
    backHinge.add(backPanel);
    rightHinge.add(backHinge);

    const topCap = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxDepth, u1, u2, 1),
      panelMaterial
    );
    topCap.position.y = boxHeight / 2;
    topCap.rotation.x = -Math.PI / 2;
    foldGroup.add(topCap);

    const bottomCap = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxDepth, u1, u2, 0),
      panelMaterial
    );
    bottomCap.position.y = -boxHeight / 2;
    bottomCap.rotation.x = Math.PI / 2;
    foldGroup.add(bottomCap);

    const getCameraZ = (aspect: number, expanded: boolean) => {
      const safeAspect = Math.max(aspect, 0.4);
      if (expanded) {
        const { width: unfoldedW, height: unfoldedH } =
          computeUnfoldedSize(imageAspect);
        const fitWidthZ = (unfoldedW * 1.24) / (0.7279 * safeAspect);
        const fitHeightZ = ((1.6 + unfoldedH) * 1.08) / 0.7279;
        return Math.max(6.8, fitWidthZ, fitHeightZ);
      }
      return Math.max(7.2, 2.7 / safeAspect);
    };

    let currentCameraY = 2.68;
    let currentCameraZ = getCameraZ(containerAspect, isExpandedRef.current);
    camera.position.set(0, currentCameraY, currentCameraZ);
    camera.lookAt(0, currentCameraY, 0);

    // 展開・折りたたみアニメーション状態（0 = 完全展開, 1 = 完全折りたたみ）
    let prevExpanded = isExpandedRef.current;
    let transitionProgress = prevExpanded ? 0 : 1; // 1 = folded, 0 = expanded
    let transitionDir: -1 | 0 | 1 = 0;
    let transitionElapsed = 0;
    let transitionStartFoldSide = prevExpanded ? 0 : 1;
    let transitionStartFoldBack = prevExpanded ? 0 : 1;
    let foldSide = transitionStartFoldSide;
    let foldBack = transitionStartFoldBack;

    // ドラッグ回転＆ダブルタップ検出状態
    let isDragging = false;
    let activePointerId: number | null = null;
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    let maxMoveDist = 0;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    let targetRotY = prevExpanded ? 0 : -0.35;
    let targetRotX = prevExpanded ? 0 : 0.04;
    let currentRotY = targetRotY;
    let currentRotX = targetRotX;
    let velocityY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      if (activePointerId !== null) return;
      e.stopPropagation();
      activePointerId = e.pointerId;
      isDragging = true;
      downX = e.clientX;
      downY = e.clientY;
      downTime = performance.now();
      maxMoveDist = 0;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      velocityY = 0;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDragging || e.pointerId !== activePointerId) return;
      e.stopPropagation();
      const totalDist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (totalDist > maxMoveDist) {
        maxMoveDist = totalDist;
      }

      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      if (maxMoveDist > 4) {
        const rotDeltaY = dx * 0.012;
        targetRotY += rotDeltaY;
        velocityY = rotDeltaY;
        targetRotX = Math.max(-0.4, Math.min(0.4, targetRotX + dy * 0.005));
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging || e.pointerId !== activePointerId) return;
      e.stopPropagation();
      isDragging = false;
      activePointerId = null;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }

      const now = performance.now();
      if (
        e.type === "pointerup" &&
        maxMoveDist <= TAP_MAX_MOVE_PX &&
        now - downTime <= TAP_MAX_DURATION_MS
      ) {
        const sinceLastTap = now - lastTapTime;
        const distFromLastTap = Math.hypot(
          e.clientX - lastTapX,
          e.clientY - lastTapY
        );
        if (
          lastTapTime > 0 &&
          sinceLastTap <= DOUBLE_TAP_MAX_INTERVAL_MS &&
          distFromLastTap <= DOUBLE_TAP_MAX_DISTANCE_PX
        ) {
          lastTapTime = 0;
          onToggleExpandedRef.current();
        } else {
          lastTapTime = now;
          lastTapX = e.clientX;
          lastTapY = e.clientY;
        }
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointercancel", handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 1);
      const h = Math.max(entry.contentRect.height, 1);
      containerAspect = w / h;
      camera.aspect = containerAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    let lastFrameTime = performance.now();
    let rafId = 0;

    const renderFrame = (now: number, dtSec: number) => {
      const expandedNow = isExpandedRef.current;
      if (expandedNow !== prevExpanded) {
        prevExpanded = expandedNow;
        transitionStartFoldSide = foldSide;
        transitionStartFoldBack = foldBack;
        transitionElapsed = 0;
        transitionDir = expandedNow ? -1 : 1;
        velocityY = 0;

        if (expandedNow) {
          // 展開時は正面へまっすぐ向ける
          targetRotY =
            Math.round(currentRotY / (Math.PI * 2)) * (Math.PI * 2);
          targetRotX = 0;
        }
      }

      if (transitionDir === -1) {
        // 折りたたみ → 展開（背面から開き、少し遅れて左右が開く）
        transitionElapsed += dtSec;
        const tBack = easeInOutCubic(
          Math.min(transitionElapsed / UNFOLD_DURATION_SEC, 1)
        );
        const tSide = easeInOutCubic(
          Math.min(
            Math.max(transitionElapsed - UNFOLD_STAGGER_SEC, 0) /
              UNFOLD_DURATION_SEC,
            1
          )
        );
        foldBack = transitionStartFoldBack * (1 - tBack);
        foldSide = transitionStartFoldSide * (1 - tSide);
        if (tBack >= 1 && tSide >= 1) {
          foldBack = 0;
          foldSide = 0;
          transitionDir = 0;
        }
      } else if (transitionDir === 1) {
        // 展開 → 折りたたみ（左右から閉じ、少し遅れて背面が閉じる）
        transitionElapsed += dtSec;
        const tSide = easeInOutCubic(
          Math.min(transitionElapsed / UNFOLD_DURATION_SEC, 1)
        );
        const tBack = easeInOutCubic(
          Math.min(
            Math.max(transitionElapsed - UNFOLD_STAGGER_SEC, 0) /
              UNFOLD_DURATION_SEC,
            1
          )
        );
        foldSide =
          transitionStartFoldSide + (1 - transitionStartFoldSide) * tSide;
        foldBack =
          transitionStartFoldBack + (1 - transitionStartFoldBack) * tBack;
        if (tSide >= 1 && tBack >= 1) {
          foldSide = 1;
          foldBack = 1;
          transitionDir = 0;
        }
      }

      transitionProgress = (foldSide + foldBack) * 0.5;
      const unfoldT = 1 - transitionProgress;

      leftHinge.rotation.y = (-Math.PI / 2) * foldSide;
      rightHinge.rotation.y = (Math.PI / 2) * foldSide;
      backHinge.rotation.y = (Math.PI / 2) * foldBack;

      foldGroup.position.x = -(boxWidth / 2) * (1 - foldSide);
      foldGroup.position.z = -(boxDepth / 2) * (1 - foldSide);

      const isFullyFolded = foldBack >= 0.995 && foldSide >= 0.995;
      topCap.visible = isFullyFolded;
      bottomCap.visible = isFullyFolded;

      // 展開時は元写真のアスペクト比に合わせて自然に表示
      const { width: unfoldedW, height: unfoldedH } =
        computeUnfoldedSize(imageAspect);
      const targetScaleX = 1 + (unfoldedW / 4.0 - 1) * unfoldT;
      const targetScaleY = 1 + (unfoldedH / boxHeight - 1) * unfoldT;
      boxBodyGroup.scale.set(targetScaleX, targetScaleY, 1);

      const foldedBoxY = 3.35;
      const unfoldedBoxY = 1.85 + unfoldedH / 2;
      const floatOffset =
        Math.sin(now * 0.0025) * 0.06 * transitionProgress;
      const boxY =
        foldedBoxY + (unfoldedBoxY - foldedBoxY) * unfoldT + floatOffset;
      boxBodyGroup.position.y = boxY;

      // カメラの距離と高さ中心をスムーズに追従
      const currentTopY = boxY + (boxHeight * targetScaleY) / 2;
      const desiredCameraY = (0.25 + currentTopY) * 0.5;
      const desiredCameraZ = getCameraZ(containerAspect, expandedNow);
      currentCameraY += (desiredCameraY - currentCameraY) * 0.14;
      currentCameraZ += (desiredCameraZ - currentCameraZ) * 0.14;
      camera.position.set(0, currentCameraY, currentCameraZ);
      camera.lookAt(0, currentCameraY, 0);

      // スワイプ慣性＆折りたたみ中のゆっくり自動回転
      if (!isDragging) {
        if (Math.abs(velocityY) > 0.0005) {
          targetRotY += velocityY;
          velocityY *= 0.94;
        } else if (!expandedNow) {
          targetRotY += 0.42 * dtSec;
        }
      }

      currentRotY += (targetRotY - currentRotY) * 0.16;
      currentRotX += (targetRotX - currentRotX) * 0.16;

      pivotGroup.rotation.y = currentRotY;
      pivotGroup.rotation.x = currentRotX;

      renderer.render(scene, camera);
    };

    const applyPin = (nextPin: PinViewerItem, expanded: boolean) => {
      pinLoadSeq += 1;
      const seq = pinLoadSeq;

      const primaryUrl = nextPin.image_url || nextPin.thumbnail_url || "";
      const fallbackUrl =
        nextPin.thumbnail_url && nextPin.thumbnail_url !== primaryUrl
          ? nextPin.thumbnail_url
          : "";
      loadPhotoForPin(primaryUrl, fallbackUrl, seq);

      const nextAvatarTex = textureManager.getAvatarTexture(
        nextPin.profiles?.icon_url ?? null,
        nextPin.profiles?.name ?? "U"
      );
      if (sphereMaterial.map !== nextAvatarTex) {
        sphereMaterial.map = nextAvatarTex;
        sphereMaterial.needsUpdate = true;
      }

      prevExpanded = expanded;
      isExpandedRef.current = expanded;
      transitionDir = 0;
      transitionElapsed = 0;
      foldSide = expanded ? 0 : 1;
      foldBack = expanded ? 0 : 1;
      transitionStartFoldSide = foldSide;
      transitionStartFoldBack = foldBack;
      transitionProgress = (foldSide + foldBack) * 0.5;

      isDragging = false;
      activePointerId = null;
      lastTapTime = 0;
      velocityY = 0;
      targetRotY = expanded ? 0 : -0.35;
      targetRotX = expanded ? 0 : 0.04;
      currentRotY = targetRotY;
      currentRotX = targetRotX;
      currentCameraY = 2.68;
      currentCameraZ = getCameraZ(containerAspect, expanded);

      renderFrame(performance.now(), 0);
    };

    const updatePinPhoto = (nextPin: PinViewerItem) => {
      pinLoadSeq += 1;
      const seq = pinLoadSeq;
      const primaryUrl = nextPin.image_url || nextPin.thumbnail_url || "";
      const fallbackUrl =
        nextPin.thumbnail_url && nextPin.thumbnail_url !== primaryUrl
          ? nextPin.thumbnail_url
          : "";
      loadPhotoForPin(primaryUrl, fallbackUrl, seq);
    };

    const preloadPinList = (pins: PinViewerItem[]) => {
      for (const item of pins) {
        if (item.image_url) preloadImageUrl(item.image_url);
        if (item.thumbnail_url) preloadImageUrl(item.thumbnail_url);
        textureManager.getAvatarTexture(
          item.profiles?.icon_url ?? null,
          item.profiles?.name ?? "U"
        );
      }
    };

    controllerRef.current = {
      applyPin,
      updatePinPhoto,
      preloadPins: preloadPinList,
    };

    if (initialPreloadPinsRef.current) {
      preloadPinList(initialPreloadPinsRef.current);
    }
    applyPin(initialPin, isExpandedRef.current);

    // 初回描画済みの状態で DOM に追加し、未描画フレームの白フラッシュを防ぐ
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dtSec = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;
      renderFrame(now, dtSec);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      controllerRef.current = null;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("pointercancel", handlePointerUp);
      // DOM から外してから WebGL コンテキストを解放し、終了時の白フラッシュを防ぐ
      container.innerHTML = "";
      disposeObjectTree(pivotGroup);
      photoTexture.dispose();
      textureManager.dispose();
      renderer.forceContextLoss();
      renderer.dispose();
      loadedImages.clear();
      preloadingUrls.clear();
    };
  }, []);

  const prevPinIdRef = useRef(pin.id);
  const prevPinImageUrlRef = useRef(pin.image_url);
  useEffect(() => {
    initialPinRef.current = pin;
    if (prevPinIdRef.current === pin.id) {
      if (prevPinImageUrlRef.current !== pin.image_url) {
        prevPinImageUrlRef.current = pin.image_url;
        controllerRef.current?.updatePinPhoto(pin);
      }
      return;
    }
    prevPinIdRef.current = pin.id;
    prevPinImageUrlRef.current = pin.image_url;
    controllerRef.current?.applyPin(pin, isExpandedRef.current);
  }, [pin]);

  useEffect(() => {
    initialPreloadPinsRef.current = preloadPins;
    if (preloadPins && preloadPins.length > 0) {
      controllerRef.current?.preloadPins(preloadPins);
    }
  }, [preloadPins]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full cursor-grab active:cursor-grabbing touch-none select-none"
      aria-label={
        isExpanded
          ? "展開された写真（ダブルタップで「！」に戻す）"
          : "3Dピンモデル（スワイプで回転・ダブルタップで写真を展開）"
      }
    />
  );
}
