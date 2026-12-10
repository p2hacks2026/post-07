"use client";

import React, { useEffect, useRef } from "react";
import * as THREE from "three";
import { PinTextureManager } from "@/components/three/pin-textures";
import type { PinWithProfile } from "@/types/database";

interface PinDetail3DViewerProps {
  pin: PinWithProfile;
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

export function PinDetail3DViewer({ pin }: PinDetail3DViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    // モデル全体(y: 0〜5.1)が上下に余裕をもって収まる横視点
    const getCameraZ = (aspect: number) =>
      Math.max(9.0, 6.4 / Math.max(aspect, 0.55));
    camera.position.set(0, 2.55, getCameraZ(width / height));
    camera.lookAt(0, 2.55, 0);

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
    scene.add(new THREE.AmbientLight(0xffffff, 1.9));
    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.35);
    dirLight1.position.set(4, 8, 6);
    const dirLight2 = new THREE.DirectionalLight(0xe0e7ff, 0.75);
    dirLight2.position.set(-5, 4, -4);
    scene.add(dirLight1, dirLight2);

    const textureManager = new PinTextureManager(() => {
      // テクスチャ読み込み完了時は次フレームで自動描画される
    });

    // 回転対象ルート（ここをスワイプで回す）
    const pivotGroup = new THREE.Group();
    scene.add(pivotGroup);

    // 足元リング
    const groundRingGeo = new THREE.RingGeometry(0.45, 0.72, 32);
    groundRingGeo.rotateX(-Math.PI / 2);
    const groundRing = new THREE.Mesh(
      groundRingGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf97316,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
      })
    );
    groundRing.position.y = 0.02;
    pivotGroup.add(groundRing);

    // 下部アバター球体
    const avatarGroup = new THREE.Group();
    avatarGroup.position.set(0, 0.7, 0);
    pivotGroup.add(avatarGroup);

    const sphereRadius = 0.5;
    const avatarTex = textureManager.getAvatarTexture(
      pin.profiles?.icon_url ?? null,
      pin.profiles?.name ?? "U"
    );
    const sphereGeo = new THREE.SphereGeometry(sphereRadius, 48, 48);
    sphereGeo.rotateY(-Math.PI / 2);
    const sphereMesh = new THREE.Mesh(
      sphereGeo,
      new THREE.MeshBasicMaterial({
        map: avatarTex,
      })
    );
    avatarGroup.add(sphereMesh);

    // 上部直方体（展開図から折りたたまれる3Dボックス）
    const boxBodyGroup = new THREE.Group();
    boxBodyGroup.position.set(0, 3.3, 0);
    pivotGroup.add(boxBodyGroup);

    const texture = textureManager.getUnfoldedPinTexture(
      pin.image_url || pin.thumbnail_url || ""
    );

    const boxWidth = 1.0;
    const boxHeight = 3.6;
    const boxDepth = 1.0;
    const perimeter = 2 * (boxWidth + boxDepth);
    const u0 = 0;
    const u1 = boxWidth / perimeter;
    const u2 = (boxWidth + boxDepth) / perimeter;
    const u3 = (2 * boxWidth + boxDepth) / perimeter;

    const panelMaterial = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
    });

    const foldGroup = new THREE.Group();
    boxBodyGroup.add(foldGroup);

    const frontPanel = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxHeight, u0, u1),
      panelMaterial
    );
    frontPanel.position.z = boxDepth / 2;
    foldGroup.add(frontPanel);

    const leftHinge = new THREE.Group();
    leftHinge.position.x = -boxWidth / 2;
    const leftPanel = new THREE.Mesh(
      createPanelGeometry(boxDepth, boxHeight, u3, 1),
      panelMaterial
    );
    leftPanel.position.x = -boxDepth / 2;
    leftHinge.add(leftPanel);
    frontPanel.add(leftHinge);

    const rightHinge = new THREE.Group();
    rightHinge.position.x = boxWidth / 2;
    const rightPanel = new THREE.Mesh(
      createPanelGeometry(boxDepth, boxHeight, u1, u2),
      panelMaterial
    );
    rightPanel.position.x = boxDepth / 2;
    rightHinge.add(rightPanel);
    frontPanel.add(rightHinge);

    const backHinge = new THREE.Group();
    backHinge.position.x = boxDepth;
    const backPanel = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxHeight, u2, u3),
      panelMaterial
    );
    backPanel.position.x = boxWidth / 2;
    backHinge.add(backPanel);
    rightHinge.add(backHinge);

    const topCap = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxDepth, u0, u1, 1),
      panelMaterial
    );
    topCap.position.y = boxHeight / 2;
    topCap.rotation.x = -Math.PI / 2;
    topCap.visible = false;
    foldGroup.add(topCap);

    const bottomCap = new THREE.Mesh(
      createPanelGeometry(boxWidth, boxDepth, u0, u1, 0),
      panelMaterial
    );
    bottomCap.position.y = -boxHeight / 2;
    bottomCap.rotation.x = Math.PI / 2;
    bottomCap.visible = false;
    foldGroup.add(bottomCap);

    // スワイプ（ポインタードラッグ）による回転状態
    let isDragging = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let targetRotY = -0.35; // 初期角度：少し斜め横から立体感が見える角度
    let targetRotX = 0.04;
    let currentRotY = targetRotY;
    let currentRotX = targetRotX;
    let velocityY = 0;

    const handlePointerDown = (e: PointerEvent) => {
      e.stopPropagation();
      isDragging = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      velocityY = 0;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      e.stopPropagation();
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      const rotDeltaY = dx * 0.012;
      targetRotY += rotDeltaY;
      velocityY = rotDeltaY;
      targetRotX = Math.max(-0.45, Math.min(0.45, targetRotX + dy * 0.006));
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      e.stopPropagation();
      isDragging = false;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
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
      const aspect = w / h;
      camera.aspect = aspect;
      camera.position.z = getCameraZ(aspect);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const startTime = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const elapsedSec = (now - startTime) / 1000;

      // 折りたたみアニメーション（0.2〜1.4秒）
      const foldSide = easeInOutCubic(
        Math.min(Math.max(elapsedSec - 0.15, 0) / 0.9, 1)
      );
      const foldBack = easeInOutCubic(
        Math.min(Math.max(elapsedSec - 0.35, 0) / 0.9, 1)
      );

      leftHinge.rotation.y = (-Math.PI / 2) * foldSide;
      rightHinge.rotation.y = (Math.PI / 2) * foldSide;
      backHinge.rotation.y = (Math.PI / 2) * foldBack;

      foldGroup.position.x = -(boxWidth / 2) * (1 - foldSide);
      foldGroup.position.z = -(boxDepth / 2) * (1 - foldSide);

      const isFolded = foldBack >= 0.999;
      topCap.visible = isFolded;
      bottomCap.visible = isFolded;

      // スワイプ慣性＆未操作時のゆっくり回転
      if (!isDragging) {
        if (Math.abs(velocityY) > 0.0005) {
          targetRotY += velocityY;
          velocityY *= 0.94;
        } else {
          targetRotY += 0.0035;
        }
      }

      currentRotY += (targetRotY - currentRotY) * 0.18;
      currentRotX += (targetRotX - currentRotX) * 0.18;

      pivotGroup.rotation.y = currentRotY;
      pivotGroup.rotation.x = currentRotX;

      // 軽い浮遊感
      boxBodyGroup.position.y = 3.3 + Math.sin(now * 0.0025) * 0.06;

      renderer.render(scene, camera);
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
      textureManager.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      container.innerHTML = "";
    };
  }, [pin]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full cursor-grab active:cursor-grabbing touch-none select-none"
      aria-label="3Dピンモデルビューア（スワイプで回転）"
    />
  );
}
