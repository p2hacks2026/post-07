import * as maplibregl from "maplibre-gl";
import * as THREE from "three";
import type { ClusterNodeItem } from "@/types/database";
import { addTopFlaps } from "./pin-flaps";
import type { PinTextureManager } from "./pin-textures";

export interface PinAnimationState {
  group: THREE.Group;
  billboardGroup: THREE.Group;
  boxBodyGroup: THREE.Group;
  flapPivots: THREE.Group[];
  panelPivots: THREE.Group[];
  avatarGroup: THREE.Group;
  spawnTime: number;
  node: ClusterNodeItem;
  baseMercator: maplibregl.MercatorCoordinate;
}

export function buildPinNodeObject(
  node: ClusterNodeItem,
  now: number,
  originMercator: maplibregl.MercatorCoordinate,
  originScale: number,
  textures: PinTextureManager,
  interactiveMeshes: THREE.Object3D[]
): PinAnimationState {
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

  const boxBodyGroup = new THREE.Group();
  const flapPivots: THREE.Group[] = [];
  const panelPivots: THREE.Group[] = [];
  const avatarGroup = new THREE.Group();

  // 下部（アイコン球体パーツ：最大3つ＋「+N」バッジ球体）
  avatarGroup.position.set(0, 0.72, 0);
  billboardGroup.add(avatarGroup);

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

  // 上部（画像直方体＋上部折りたたみフラップ）
  boxBodyGroup.position.set(0, 3.05, 0);
  billboardGroup.add(boxBodyGroup);

  const openTopMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
  });

  if (!node.isCluster || node.pins.length === 1) {
    const pin = node.pins[0];
    const mainTex = textures.getPinImageTexture(
      pin.thumbnail_url || pin.image_url
    );
    const [boxW, boxH, boxD] = [2.4, 2.75, 0.86];
    const imgMat = new THREE.MeshStandardMaterial({
      map: mainTex,
      roughness: 0.25,
    });
    const bottomMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.35,
    });

    const boxGeo = new THREE.BoxGeometry(boxW, boxH, boxD);
    const boxMesh = new THREE.Mesh(boxGeo, [
      imgMat,
      imgMat,
      openTopMat,
      bottomMat,
      imgMat,
      imgMat,
    ]);
    boxMesh.userData = { clusterNode: node };
    boxBodyGroup.add(
      boxMesh,
      new THREE.LineSegments(
        new THREE.EdgesGeometry(boxGeo),
        new THREE.LineBasicMaterial({ color: 0xffffff })
      )
    );
    interactiveMeshes.push(boxMesh);
    addTopFlaps(
      boxBodyGroup,
      flapPivots,
      interactiveMeshes,
      node,
      mainTex,
      boxW,
      boxH,
      boxD,
      true
    );
  } else {
    const stripTex = textures.createClusterStripTexture(node.pins);
    const panelCount = Math.min(node.pins.length, 4);
    const [totalW, boxH, boxD] = [
      Math.min(1.6 + (panelCount - 1) * 0.95, 4.4),
      2.45,
      0.78,
    ];
    const stripMat = new THREE.MeshStandardMaterial({
      map: stripTex,
      roughness: 0.25,
    });
    const sideMat = new THREE.MeshStandardMaterial({
      color: 0x312e81,
      roughness: 0.35,
    });
    const bottomMat = new THREE.MeshStandardMaterial({
      color: 0x4f46e5,
      roughness: 0.35,
    });

    const clusterBoxGeo = new THREE.BoxGeometry(totalW, boxH, boxD);
    const clusterBoxMesh = new THREE.Mesh(clusterBoxGeo, [
      sideMat,
      sideMat,
      openTopMat,
      bottomMat,
      stripMat,
      stripMat,
    ]);
    clusterBoxMesh.userData = { clusterNode: node };
    boxBodyGroup.add(
      clusterBoxMesh,
      new THREE.LineSegments(
        new THREE.EdgesGeometry(clusterBoxGeo),
        new THREE.LineBasicMaterial({ color: 0xffffff })
      )
    );
    interactiveMeshes.push(clusterBoxMesh);

    for (const dir of [-1, 1] as const) {
      const wingW = 0.55;
      const wingPivot = new THREE.Group();
      wingPivot.position.set((dir * totalW) / 2, 0, boxD / 2);
      const wingGeo = new THREE.BoxGeometry(wingW, boxH * 0.92, 0.12);
      wingGeo.translate((dir * wingW) / 2, 0, 0);
      const wingMesh = new THREE.Mesh(wingGeo, stripMat);
      wingMesh.userData = { clusterNode: node };
      wingPivot.add(wingMesh);
      boxBodyGroup.add(wingPivot);
      panelPivots.push(wingPivot);
      interactiveMeshes.push(wingMesh);
    }

    addTopFlaps(
      boxBodyGroup,
      flapPivots,
      interactiveMeshes,
      node,
      stripTex,
      totalW,
      boxH,
      boxD,
      false
    );
  }

  return {
    group: rootGroup,
    billboardGroup,
    boxBodyGroup,
    flapPivots,
    panelPivots,
    avatarGroup,
    spawnTime: now,
    node,
    baseMercator,
  };
}
