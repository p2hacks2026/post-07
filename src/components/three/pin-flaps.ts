import * as THREE from "three";
import type { ClusterNodeItem } from "@/types/database";

export function addTopFlaps(
  boxBodyGroup: THREE.Group,
  flapPivots: THREE.Group[],
  interactiveMeshes: THREE.Object3D[],
  node: ClusterNodeItem,
  texture: THREE.Texture,
  boxW: number,
  boxH: number,
  boxD: number,
  includeSideFlaps: boolean
): void {
  const flapDepth = boxD / 2;
  const flapMat = new THREE.MeshStandardMaterial({
    map: texture,
    side: THREE.DoubleSide,
    roughness: 0.3,
  });

  const frontFlapPivot = new THREE.Group();
  frontFlapPivot.position.set(0, boxH / 2, boxD / 2);
  const frontFlapGeo = new THREE.BoxGeometry(boxW, 0.06, flapDepth);
  frontFlapGeo.translate(0, 0, -flapDepth / 2);
  const frontFlapMesh = new THREE.Mesh(frontFlapGeo, flapMat);
  frontFlapMesh.userData = { clusterNode: node };
  frontFlapPivot.add(frontFlapMesh);
  boxBodyGroup.add(frontFlapPivot);
  flapPivots.push(frontFlapPivot);
  interactiveMeshes.push(frontFlapMesh);

  const backFlapPivot = new THREE.Group();
  backFlapPivot.position.set(0, boxH / 2, -boxD / 2);
  const backFlapGeo = new THREE.BoxGeometry(boxW, 0.06, flapDepth);
  backFlapGeo.translate(0, 0, flapDepth / 2);
  const backFlapMesh = new THREE.Mesh(backFlapGeo, flapMat);
  backFlapMesh.userData = { clusterNode: node };
  backFlapPivot.add(backFlapMesh);
  boxBodyGroup.add(backFlapPivot);
  flapPivots.push(backFlapPivot);
  interactiveMeshes.push(backFlapMesh);

  if (includeSideFlaps) {
    const leftFlapPivot = new THREE.Group();
    leftFlapPivot.position.set(-boxW / 2, boxH / 2, 0);
    const leftFlapGeo = new THREE.BoxGeometry(boxW * 0.45, 0.05, boxD * 0.92);
    leftFlapGeo.translate((boxW * 0.45) / 2, -0.02, 0);
    const leftFlapMesh = new THREE.Mesh(leftFlapGeo, flapMat);
    leftFlapMesh.userData = { clusterNode: node };
    leftFlapPivot.add(leftFlapMesh);
    boxBodyGroup.add(leftFlapPivot);
    flapPivots.push(leftFlapPivot);
    interactiveMeshes.push(leftFlapMesh);

    const rightFlapPivot = new THREE.Group();
    rightFlapPivot.position.set(boxW / 2, boxH / 2, 0);
    const rightFlapGeo = new THREE.BoxGeometry(boxW * 0.45, 0.05, boxD * 0.92);
    rightFlapGeo.translate(-(boxW * 0.45) / 2, -0.02, 0);
    const rightFlapMesh = new THREE.Mesh(rightFlapGeo, flapMat);
    rightFlapMesh.userData = { clusterNode: node };
    rightFlapPivot.add(rightFlapMesh);
    boxBodyGroup.add(rightFlapPivot);
    flapPivots.push(rightFlapPivot);
    interactiveMeshes.push(rightFlapMesh);
  }
}
