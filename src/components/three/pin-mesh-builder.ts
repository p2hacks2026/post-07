import * as maplibregl from "maplibre-gl";
import * as THREE from "three";
import type { ClusterNodeItem } from "@/types/database";
import type { PinTextureManager } from "./pin-textures";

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
  spawnTime: number;
  spinPhase: number;
  node: ClusterNodeItem;
  baseMercator: maplibregl.MercatorCoordinate;
  interactiveMeshes: THREE.Object3D[];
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

export function buildPinNodeObject(
  node: ClusterNodeItem,
  now: number,
  originMercator: maplibregl.MercatorCoordinate,
  originScale: number,
  textures: PinTextureManager
): PinAnimationState {
  const interactiveMeshes: THREE.Object3D[] = [];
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
      color: node.isCluster ? 0x4f46e5 : 0xf97316,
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

  // 下部（アイコン球体パーツ：最大3つ＋「+N」バッジ球体）
  avatarGroup.position.set(0, 0.72, 0);
  exclamationGroup.add(avatarGroup);

  const sphereRadius = 0.52;
  const maxSpheres = Math.min(node.pins.length, 3);
  const hasMoreBadge = node.pins.length > 3;
  const totalItems = maxSpheres + (hasMoreBadge ? 1 : 0);
  const spacing = 0.68;
  const startX = -((totalItems - 1) * spacing) / 2;

  for (let i = 0; i < maxSpheres; i++) {
    const pin = node.pins[i];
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
    sphereMesh.position.set(startX + i * spacing, 0, i * 0.06);
    sphereMesh.userData = { clusterNode: node };

    const rimMesh = new THREE.Mesh(
      new THREE.RingGeometry(sphereRadius * 0.98, sphereRadius * 1.11, 28),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    rimMesh.position.set(startX + i * spacing, 0, i * 0.06 - 0.02);
    avatarGroup.add(rimMesh, sphereMesh);
    interactiveMeshes.push(sphereMesh);
  }

  if (hasMoreBadge) {
    const badgeTex = textures.createPlusNBadgeTexture(node.pins.length - 3);
    const badgeGeo = new THREE.SphereGeometry(sphereRadius * 0.95, 24, 24);
    badgeGeo.rotateY(-Math.PI / 2);
    const badgeMesh = new THREE.Mesh(
      badgeGeo,
      new THREE.MeshStandardMaterial({
        map: badgeTex,
        roughness: 0.25,
        metalness: 0.1,
      })
    );
    badgeMesh.position.set(startX + maxSpheres * spacing, 0, maxSpheres * 0.06);
    badgeMesh.userData = { clusterNode: node };
    avatarGroup.add(badgeMesh);
    interactiveMeshes.push(badgeMesh);
  }

  // 上部（1枚は1枚画像のUV分割折りたたみ直方体、複数枚は各面1枚ずつの多角柱）
  boxBodyGroup.position.set(0, 3.2, 0);
  exclamationGroup.add(boxBodyGroup);

  const pinCount = node.pins.length;
  let foldControl: PinAnimationState["foldControl"];

  if (pinCount === 1) {
    const pin = node.pins[0];
    const texture = textures.getUnfoldedPinTexture(
      pin.thumbnail_url || pin.image_url
    );

    const boxWidth = 1.2;
    const boxHeight = 3.4;
    const boxDepth = 0.8;

    const perimeter = 2 * (boxWidth + boxDepth);
    const u0 = 0;
    const u1 = boxDepth / perimeter;
    const u2 = (boxDepth + boxWidth) / perimeter;
    const u3 = (2 * boxDepth + boxWidth) / perimeter;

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

    foldControl = {
      foldGroup,
      leftHinge,
      rightHinge,
      backHinge,
      topCap,
      bottomCap,
      boxWidth,
      boxDepth,
    };
  } else if (pinCount === 2) {
    const [panelW, panelH, panelD] = [2.2, 2.9, 0.16];
    const frontTex = textures.getPinImageTexture(
      node.pins[0].thumbnail_url || node.pins[0].image_url
    );
    const backTex = textures.getPinImageTexture(
      node.pins[1].thumbnail_url || node.pins[1].image_url
    );

    const frontMat = new THREE.MeshBasicMaterial({ map: frontTex });
    const backMat = new THREE.MeshBasicMaterial({ map: backTex });
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x4f46e5 });

    const panelGeo = new THREE.BoxGeometry(panelW, panelH, panelD);
    const panelMesh = new THREE.Mesh(panelGeo, [
      edgeMat,
      edgeMat,
      edgeMat,
      edgeMat,
      frontMat,
      backMat,
    ]);
    panelMesh.userData = { clusterNode: node };
    boxBodyGroup.add(
      panelMesh,
      new THREE.LineSegments(
        new THREE.EdgesGeometry(panelGeo),
        new THREE.LineBasicMaterial({ color: 0xffffff })
      )
    );
    interactiveMeshes.push(panelMesh);
  } else {
    const panelH = 2.9;
    const sideCount = Math.min(pinCount, 8);
    const faceW = Math.max(1.45, 2.2 - (sideCount - 3) * 0.16);
    const inRadius = faceW / (2 * Math.tan(Math.PI / sideCount));
    const outerRadius = faceW / (2 * Math.sin(Math.PI / sideCount));

    const capMat = new THREE.MeshBasicMaterial({ color: 0x4f46e5 });

    const capGeo = new THREE.CylinderGeometry(
      outerRadius,
      outerRadius,
      panelH,
      sideCount
    );
    capGeo.rotateY(Math.PI / sideCount);
    const coreMesh = new THREE.Mesh(capGeo, capMat);
    coreMesh.userData = { clusterNode: node };
    boxBodyGroup.add(
      coreMesh,
      new THREE.LineSegments(
        new THREE.EdgesGeometry(capGeo),
        new THREE.LineBasicMaterial({ color: 0xffffff })
      )
    );
    interactiveMeshes.push(coreMesh);

    const faceGeo = new THREE.PlaneGeometry(faceW * 0.98, panelH * 0.98);
    for (let i = 0; i < sideCount; i++) {
      const pin = node.pins[i];
      const tex = textures.getPinImageTexture(pin.thumbnail_url || pin.image_url);
      const faceMat = new THREE.MeshBasicMaterial({ map: tex });
      const faceMesh = new THREE.Mesh(faceGeo, faceMat);
      const theta = (i * 2 * Math.PI) / sideCount;
      const offsetR = inRadius + 0.015;
      faceMesh.position.set(
        Math.sin(theta) * offsetR,
        0,
        Math.cos(theta) * offsetR
      );
      faceMesh.rotation.y = theta;
      faceMesh.userData = { clusterNode: node };
      boxBodyGroup.add(faceMesh);
      interactiveMeshes.push(faceMesh);
    }
  }

  return {
    group: rootGroup,
    billboardGroup,
    exclamationGroup,
    boxBodyGroup,
    avatarGroup,
    foldControl,
    spawnTime: now,
    spinPhase: (baseMercator.x + baseMercator.y) * 10000,
    node,
    baseMercator,
    interactiveMeshes,
  };
}
