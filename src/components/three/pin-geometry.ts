import * as THREE from "three";

export const PIN_BOX_WIDTH = 1.0;
export const PIN_BOX_DEPTH = 1.0;
export const PIN_VIEWER_BOX_HEIGHT = 3.5;
export const PIN_PERIMETER = 2 * (PIN_BOX_WIDTH + PIN_BOX_DEPTH);
export const PIN_U0 = 0;
export const PIN_U1 = PIN_BOX_DEPTH / PIN_PERIMETER;
export const PIN_U2 = (PIN_BOX_DEPTH + PIN_BOX_WIDTH) / PIN_PERIMETER;
export const PIN_U3 = (2 * PIN_BOX_DEPTH + PIN_BOX_WIDTH) / PIN_PERIMETER;

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function createPanelGeometry(
  width: number,
  height: number,
  uStart: number,
  uEnd: number,
  fixedV?: number,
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

export function disposeObjectTree(root: THREE.Object3D): void {
  const disposedGeometries = new Set<THREE.BufferGeometry>();
  const disposedMaterials = new Set<THREE.Material>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (
        !obj.geometry.userData?.shared &&
        !disposedGeometries.has(obj.geometry)
      ) {
        disposedGeometries.add(obj.geometry);
        obj.geometry.dispose();
      }
      const materials = Array.isArray(obj.material)
        ? obj.material
        : [obj.material];
      for (const mat of materials) {
        if (!mat.userData?.shared && !disposedMaterials.has(mat)) {
          disposedMaterials.add(mat);
          mat.dispose();
        }
      }
    }
  });
}

export function addViewerLights(scene: THREE.Scene): void {
  scene.add(new THREE.AmbientLight(0xffffff, 1.95));
  const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.35);
  dirLight1.position.set(4, 8, 6);
  const dirLight2 = new THREE.DirectionalLight(0xe0e7ff, 0.7);
  dirLight2.position.set(-5, 4, -4);
  scene.add(dirLight1, dirLight2);
}

export interface FoldableExclamationBox {
  foldGroup: THREE.Group;
  frontPanel: THREE.Mesh;
  leftHinge: THREE.Group;
  rightHinge: THREE.Group;
  backHinge: THREE.Group;
  topCap: THREE.Mesh;
  bottomCap: THREE.Mesh;
  boxWidth: number;
  boxHeight: number;
  boxDepth: number;
}

export function createFoldableExclamationBox(
  panelMaterial: THREE.Material,
  boxHeight = PIN_VIEWER_BOX_HEIGHT,
  capsInitiallyVisible = false,
): FoldableExclamationBox {
  const boxWidth = PIN_BOX_WIDTH;
  const boxDepth = PIN_BOX_DEPTH;

  const foldGroup = new THREE.Group();

  const frontPanel = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxHeight, PIN_U1, PIN_U2),
    panelMaterial,
  );
  frontPanel.position.z = boxDepth / 2;
  foldGroup.add(frontPanel);

  const leftHinge = new THREE.Group();
  leftHinge.position.x = -boxWidth / 2;
  const leftPanel = new THREE.Mesh(
    createPanelGeometry(boxDepth, boxHeight, PIN_U0, PIN_U1),
    panelMaterial,
  );
  leftPanel.position.x = -boxDepth / 2;
  leftHinge.add(leftPanel);
  frontPanel.add(leftHinge);

  const rightHinge = new THREE.Group();
  rightHinge.position.x = boxWidth / 2;
  const rightPanel = new THREE.Mesh(
    createPanelGeometry(boxDepth, boxHeight, PIN_U2, PIN_U3),
    panelMaterial,
  );
  rightPanel.position.x = boxDepth / 2;
  rightHinge.add(rightPanel);
  frontPanel.add(rightHinge);

  const backHinge = new THREE.Group();
  backHinge.position.x = boxDepth;
  const backPanel = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxHeight, PIN_U3, 1),
    panelMaterial,
  );
  backPanel.position.x = boxWidth / 2;
  backHinge.add(backPanel);
  rightHinge.add(backHinge);

  const topCap = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxDepth, PIN_U1, PIN_U2, 1),
    panelMaterial,
  );
  topCap.position.y = boxHeight / 2;
  topCap.rotation.x = -Math.PI / 2;
  topCap.visible = capsInitiallyVisible;
  foldGroup.add(topCap);

  const bottomCap = new THREE.Mesh(
    createPanelGeometry(boxWidth, boxDepth, PIN_U1, PIN_U2, 0),
    panelMaterial,
  );
  bottomCap.position.y = -boxHeight / 2;
  bottomCap.rotation.x = Math.PI / 2;
  bottomCap.visible = capsInitiallyVisible;
  foldGroup.add(bottomCap);

  return {
    foldGroup,
    frontPanel,
    leftHinge,
    rightHinge,
    backHinge,
    topCap,
    bottomCap,
    boxWidth,
    boxHeight,
    boxDepth,
  };
}
