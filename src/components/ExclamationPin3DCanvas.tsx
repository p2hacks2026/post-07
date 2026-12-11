"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { PinTextureManager } from "@/components/three/pin-textures";

export interface ExclamationPin3DCanvasProps {
  imageUrl: string;
  avatarUrl: string | null;
  userName: string;
  /** "fold": 展開図（点線あり）から「！」へ折りたたみ後くるくる回転 / "spin": 完成済みの「！」を回転 */
  mode: "fold" | "spin";
  /** 折りたたみ中でも強制的に即座に折りたたみを完了させて回転モードへ移行する */
  forceFolded?: boolean;
  /** 回転速度の倍率（デフォルト 1） */
  spinSpeedMultiplier?: number;
  /** ドラッグで手動回転できるようにするか */
  interactive?: boolean;
  /** コンパクト枠用にカメラを近づけるか（spin専用） */
  compact?: boolean;
  /** 折りたたみが完了した瞬間に1回呼ばれる */
  onFoldComplete?: () => void;
  /** 下部の丸アイコン球体の画面上座標（px）を通知する */
  onAvatarScreenPosition?: (pos: {
    x: number;
    y: number;
    radiusPx: number;
  }) => void;
  className?: string;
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

function createDashedFoldTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 24;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
    const dotRadius = 5.5;
    const spacing = 22;
    for (let y = 11; y < canvas.height - 6; y += spacing) {
      ctx.beginPath();
      ctx.arc(canvas.width / 2, y, dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (!disposedGeometries.has(obj.geometry)) {
        disposedGeometries.add(obj.geometry);
        obj.geometry.dispose();
      }
      const materials = Array.isArray(obj.material)
        ? obj.material
        : [obj.material];
      for (const mat of materials) {
        if (!disposedMaterials.has(mat)) {
          disposedMaterials.add(mat);
          mat.dispose();
        }
      }
    }
  });
}

export function ExclamationPin3DCanvas({
  imageUrl,
  avatarUrl,
  userName,
  mode,
  forceFolded = false,
  spinSpeedMultiplier = 1,
  interactive = true,
  compact = false,
  onFoldComplete,
  onAvatarScreenPosition,
  className = "w-full h-full",
}: ExclamationPin3DCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const forceFoldedRef = useRef(forceFolded);
  const spinSpeedRef = useRef(spinSpeedMultiplier);
  const interactiveRef = useRef(interactive);
  const onFoldCompleteRef = useRef(onFoldComplete);
  const onAvatarScreenPositionRef = useRef(onAvatarScreenPosition);

  useEffect(() => {
    forceFoldedRef.current = forceFolded;
  }, [forceFolded]);

  useEffect(() => {
    spinSpeedRef.current = spinSpeedMultiplier;
  }, [spinSpeedMultiplier]);

  useEffect(() => {
    interactiveRef.current = interactive;
  }, [interactive]);

  useEffect(() => {
    onFoldCompleteRef.current = onFoldComplete;
  }, [onFoldComplete]);

  useEffect(() => {
    onAvatarScreenPositionRef.current = onAvatarScreenPosition;
  }, [onAvatarScreenPosition]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);

    const getCameraZ = (aspect: number, isExpandedView: boolean) => {
      if (isExpandedView) {
        // 展開図の横幅4.0とモデル高さ5.1がスマホ縦画面でも見切れず収まる距離
        return Math.max(8.8, 6.7 / Math.max(aspect, 0.42));
      }
      if (compact) {
        return Math.max(7.6, 2.7 / Math.max(aspect, 0.32));
      }
      return Math.max(8.4, 3.6 / Math.max(aspect, 0.4));
    };

    const targetCenterY = 2.65;
    let currentCameraZ = getCameraZ(width / height, mode === "fold");
    camera.position.set(0, targetCenterY, currentCameraZ);
    camera.lookAt(0, targetCenterY, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    // ライティング
    scene.add(new THREE.AmbientLight(0xffffff, 1.95));
    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dirLight1.position.set(4, 8, 6);
    const dirLight2 = new THREE.DirectionalLight(0xe0e7ff, 0.7);
    dirLight2.position.set(-5, 4, -4);
    scene.add(dirLight1, dirLight2);

    const textureManager = new PinTextureManager(() => {
      // 次フレームで自動描画される
    });

    const pivotGroup = new THREE.Group();
    scene.add(pivotGroup);

    // 下部アバター球体（「！」の点）
    const avatarGroup = new THREE.Group();
    avatarGroup.position.set(0, 0.75, 0);
    pivotGroup.add(avatarGroup);

    const sphereRadius = 0.5;
    const avatarTex = textureManager.getAvatarTexture(avatarUrl, userName);
    const sphereGeo = new THREE.SphereGeometry(sphereRadius, 48, 48);
    sphereGeo.rotateY(-Math.PI / 2);
    const sphereMesh = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshBasicMaterial({
        map: avatarTex,
      })
    );
    avatarGroup.add(sphereMesh);

    // 上部直方体（「！」の縦棒：展開図から折りたたまれる4面＋上下蓋）
    const boxBodyGroup = new THREE.Group();
    boxBodyGroup.position.set(0, 3.35, 0);
    pivotGroup.add(boxBodyGroup);

    const texture = textureManager.getUnfoldedPinTexture(imageUrl);
    const boxWidth = 1.0;
    const boxHeight = 3.5;
    const boxDepth = 1.0;
    const perimeter = 2 * (boxWidth + boxDepth);
    const u0 = 0;
    const u1 = boxDepth / perimeter;
    const u2 = (boxDepth + boxWidth) / perimeter;
    const u3 = (2 * boxDepth + boxWidth) / perimeter;

    const panelMaterial = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
    });

    const foldGroup = new THREE.Group();
    boxBodyGroup.add(foldGroup);

    // マップ上の pin-mesh-builder.ts と同一の展開図配列（左→正面→右→背面で1枚写真になる）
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
    topCap.visible = mode === "spin";
    foldGroup.add(topCap);

    const bottomCap = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxDepth, u1, u2, 0),
      panelMaterial
    );
    bottomCap.position.y = -boxHeight / 2;
    bottomCap.rotation.x = Math.PI / 2;
    bottomCap.visible = mode === "spin";
    foldGroup.add(bottomCap);

    // 展開図の白い点線（3本の折り目）
    let dashedTexture: THREE.CanvasTexture | null = null;
    let dashedMaterial: THREE.MeshBasicMaterial | null = null;
    const seamMeshes: THREE.Mesh[] = [];

    if (mode === "fold") {
      dashedTexture = createDashedFoldTexture();
      dashedMaterial = new THREE.MeshBasicMaterial({
        map: dashedTexture,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      const seamGeo = new THREE.PlaneGeometry(0.06, boxHeight * 0.99);

      const seamLeft = new THREE.Mesh(seamGeo, dashedMaterial);
      seamLeft.position.set(-boxWidth / 2, 0, 0.015);
      frontPanel.add(seamLeft);

      const seamRight = new THREE.Mesh(seamGeo, dashedMaterial);
      seamRight.position.set(boxWidth / 2, 0, 0.015);
      frontPanel.add(seamRight);

      const seamBack = new THREE.Mesh(seamGeo, dashedMaterial);
      seamBack.position.set(boxDepth, 0, 0.015);
      rightHinge.add(seamBack);

      seamMeshes.push(seamLeft, seamRight, seamBack);
    }

    // ドラッグ回転制御
    let isDragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let targetRotY = mode === "spin" ? -0.35 : 0;
    let targetRotX = mode === "spin" ? 0.04 : 0;
    let currentRotY = targetRotY;
    let currentRotX = targetRotX;
    let velocityY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      if (!interactiveRef.current) return;
      isDragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      velocityY = 0;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDragging || !interactiveRef.current) return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      const rotDeltaY = dx * 0.012;
      targetRotY += rotDeltaY;
      velocityY = rotDeltaY;
      targetRotX = Math.max(-0.4, Math.min(0.4, targetRotX + dy * 0.005));
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointercancel", handlePointerUp);

    let containerAspect = width / height;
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

    const startTime = performance.now();
    let foldCompletedNotified = mode === "spin";
    let foldProgressSide = mode === "spin" ? 1 : 0;
    let foldProgressBack = mode === "spin" ? 1 : 0;
    let lastFrameTime = startTime;
    let rafId = 0;
    const avatarWorldPos = new THREE.Vector3();
    const avatarBottomWorldPos = new THREE.Vector3();
    let lastReportedX = -1;
    let lastReportedY = -1;
    let lastReportedR = -1;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dtSec = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;
      const elapsedSec = (now - startTime) / 1000;

      if (mode === "fold") {
        if (forceFoldedRef.current) {
          // 決定ボタンが折りたたみ途中に押されたら素早く閉じ切る
          foldProgressSide = Math.min(1, foldProgressSide + dtSec * 5.0);
          foldProgressBack = Math.min(1, foldProgressBack + dtSec * 5.0);
        } else {
          // 0.55秒まで展開図＋点線を見せ、0.55〜1.65秒で左右、0.8〜1.9秒で背面を折る
          foldProgressSide = Math.max(
            foldProgressSide,
            easeInOutCubic(Math.min(Math.max(elapsedSec - 0.55, 0) / 1.1, 1))
          );
          foldProgressBack = Math.max(
            foldProgressBack,
            easeInOutCubic(Math.min(Math.max(elapsedSec - 0.8, 0) / 1.1, 1))
          );
        }

        leftHinge.rotation.y = (-Math.PI / 2) * foldProgressSide;
        rightHinge.rotation.y = (Math.PI / 2) * foldProgressSide;
        backHinge.rotation.y = (Math.PI / 2) * foldProgressBack;

        foldGroup.position.x = -(boxWidth / 2) * (1 - foldProgressSide);
        foldGroup.position.z = -(boxDepth / 2) * (1 - foldProgressSide);

        const isFolded = foldProgressBack >= 0.999;
        topCap.visible = isFolded;
        bottomCap.visible = isFolded;

        // 折り始めると白い点線を滑らかに消す
        if (dashedMaterial) {
          const seamOpacity = Math.max(0, 1 - foldProgressSide * 2.4) * 0.95;
          dashedMaterial.opacity = seamOpacity;
          for (const seam of seamMeshes) {
            seam.visible = seamOpacity > 0.01;
          }
        }

        if (isFolded && !foldCompletedNotified) {
          foldCompletedNotified = true;
          onFoldCompleteRef.current?.();
        }

        // 折れるにつれてカメラを少しずつ近づけ、「！」を堂々と見せる
        const expandedZ = getCameraZ(containerAspect, true);
        const foldedZ = getCameraZ(containerAspect, false);
        const desiredZ =
          expandedZ + (foldedZ - expandedZ) * easeInOutCubic(foldProgressBack);
        currentCameraZ += (desiredZ - currentCameraZ) * 0.12;
        camera.position.z = currentCameraZ;
      } else {
        leftHinge.rotation.y = -Math.PI / 2;
        rightHinge.rotation.y = Math.PI / 2;
        backHinge.rotation.y = Math.PI / 2;
        foldGroup.position.x = 0;
        foldGroup.position.z = 0;
        topCap.visible = true;
        bottomCap.visible = true;

        const desiredZ = getCameraZ(containerAspect, false);
        currentCameraZ += (desiredZ - currentCameraZ) * 0.15;
        camera.position.z = currentCameraZ;
      }

      // 回転アニメーション（展開静止中は正面維持、折り始めたらゆっくり回転開始）
      const canAutoSpin =
        mode === "spin" || forceFoldedRef.current || elapsedSec > 0.7;

      if (!isDragging) {
        if (Math.abs(velocityY) > 0.0005) {
          targetRotY += velocityY;
          velocityY *= 0.93;
        } else if (canAutoSpin) {
          const baseRadPerSec = 0.85 * spinSpeedRef.current;
          targetRotY += baseRadPerSec * dtSec;
        }
      }

      currentRotY += (targetRotY - currentRotY) * 0.18;
      currentRotX += (targetRotX - currentRotX) * 0.18;

      pivotGroup.rotation.y = currentRotY;
      pivotGroup.rotation.x = currentRotX;

      // 軽い浮遊感（折り始め〜完成後）
      const floatStrength =
        mode === "spin" ? 1 : easeInOutCubic(foldProgressSide);
      boxBodyGroup.position.y =
        3.35 + Math.sin(now * 0.0028) * 0.06 * floatStrength;

      renderer.render(scene, camera);

      if (onAvatarScreenPositionRef.current) {
        avatarGroup.getWorldPosition(avatarWorldPos);
        avatarBottomWorldPos
          .copy(avatarWorldPos)
          .add(new THREE.Vector3(0, -sphereRadius, 0));

        avatarWorldPos.project(camera);
        avatarBottomWorldPos.project(camera);

        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const sx = rect.left + (avatarWorldPos.x * 0.5 + 0.5) * rect.width;
          const sy = rect.top + (-avatarWorldPos.y * 0.5 + 0.5) * rect.height;
          const bottomSy =
            rect.top + (-avatarBottomWorldPos.y * 0.5 + 0.5) * rect.height;
          const rPx = Math.abs(bottomSy - sy);

          if (
            Math.abs(sx - lastReportedX) >= 1.5 ||
            Math.abs(sy - lastReportedY) >= 1.5 ||
            Math.abs(rPx - lastReportedR) >= 1.5
          ) {
            lastReportedX = sx;
            lastReportedY = sy;
            lastReportedR = rPx;
            onAvatarScreenPositionRef.current({ x: sx, y: sy, radiusPx: rPx });
          }
        }
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("pointercancel", handlePointerUp);
      disposeObjectTree(pivotGroup);
      dashedTexture?.dispose();
      textureManager.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      container.innerHTML = "";
    };
  }, [imageUrl, avatarUrl, userName, mode, compact]);

  return (
    <div
      ref={containerRef}
      className={`${className} ${
        interactive ? "cursor-grab active:cursor-grabbing" : ""
      } touch-none select-none`}
      aria-label="3D「！」ピンプレビュー"
    />
  );
}
