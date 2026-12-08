import * as maplibregl from "maplibre-gl";
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
} from "maplibre-gl";
import * as THREE from "three";
import type { ClusterNodeItem } from "@/types/database";
import {
  buildPinNodeObject,
  type PinAnimationState,
} from "./three/pin-mesh-builder";
import { PinTextureManager } from "./three/pin-textures";

export class ThreePinLayer implements CustomLayerInterface {
  id = "three-3d-pins-layer";
  type = "custom" as const;
  renderingMode = "3d" as const;

  private map: maplibregl.Map | null = null;
  private camera = new THREE.Camera();
  private scene = new THREE.Scene();
  private renderer: THREE.WebGLRenderer | null = null;

  private nodes: ClusterNodeItem[] = [];
  private pinStates = new Map<string, PinAnimationState>();
  private interactiveMeshes: THREE.Object3D[] = [];
  private textures: PinTextureManager;

  private originMercator = maplibregl.MercatorCoordinate.fromLngLat(
    [139.7005, 35.6595],
    0
  );
  private originScale = 1;
  private lastMainMatrix = new THREE.Matrix4();

  constructor() {
    this.textures = new PinTextureManager(() => {
      this.map?.triggerRepaint();
    });
  }

  onAdd(map: maplibregl.Map, gl: WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({
      canvas: map.getCanvas(),
      context: gl,
      antialias: true,
    });
    this.renderer.autoClear = false;

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.85));
    const dirLight1 = new THREE.DirectionalLight(0xffffff, 1.4);
    dirLight1.position.set(40, 120, 80);
    const dirLight2 = new THREE.DirectionalLight(0xe0e7ff, 0.75);
    dirLight2.position.set(-60, 80, -40);
    this.scene.add(dirLight1, dirLight2);

    this.rebuildSceneNodes();
  }

  onRemove(): void {
    this.clearSceneNodes();
    this.textures.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }

  public setClusterNodes(nodes: ClusterNodeItem[]): void {
    this.nodes = nodes;
    if (nodes.length > 0) {
      this.originMercator = maplibregl.MercatorCoordinate.fromLngLat(
        [nodes[0].longitude, nodes[0].latitude],
        0
      );
      this.originScale = this.originMercator.meterInMercatorCoordinateUnits();
    } else if (this.map) {
      const c = this.map.getCenter();
      this.originMercator = maplibregl.MercatorCoordinate.fromLngLat(
        [c.lng, c.lat],
        0
      );
      this.originScale = this.originMercator.meterInMercatorCoordinateUnits();
    }
    this.rebuildSceneNodes();
    this.map?.triggerRepaint();
  }

  private clearSceneNodes(): void {
    for (const state of this.pinStates.values()) {
      this.disposeStateGroup(state.group);
      this.scene.remove(state.group);
    }
    this.pinStates.clear();
    this.interactiveMeshes = [];
  }

  private disposeStateGroup(group: THREE.Group): void {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
  }

  private updateNodePosition(
    state: PinAnimationState,
    node: ClusterNodeItem
  ): void {
    state.baseMercator = maplibregl.MercatorCoordinate.fromLngLat(
      [node.longitude, node.latitude],
      0
    );
    state.group.position.set(
      (state.baseMercator.x - this.originMercator.x) / this.originScale,
      0,
      (state.baseMercator.y - this.originMercator.y) / this.originScale
    );
  }

  private rebuildSceneNodes(): void {
    if (!this.map) return;

    const prevStates = this.pinStates;
    const nextStates = new Map<string, PinAnimationState>();
    const nextInteractiveMeshes: THREE.Object3D[] = [];
    const now = performance.now();

    for (const node of this.nodes) {
      const existing = prevStates.get(node.clusterId);
      if (existing) {
        existing.node = node;
        this.updateNodePosition(existing, node);
        for (const mesh of existing.interactiveMeshes) {
          mesh.userData = { clusterNode: node };
          nextInteractiveMeshes.push(mesh);
        }
        nextStates.set(node.clusterId, existing);
        prevStates.delete(node.clusterId);
      } else {
        const state = buildPinNodeObject(
          node,
          now,
          this.originMercator,
          this.originScale,
          this.textures
        );
        nextStates.set(node.clusterId, state);
        this.scene.add(state.group);
        nextInteractiveMeshes.push(...state.interactiveMeshes);
      }
    }

    for (const removed of prevStates.values()) {
      this.disposeStateGroup(removed.group);
      this.scene.remove(removed.group);
    }

    this.pinStates = nextStates;
    this.interactiveMeshes = nextInteractiveMeshes;
  }

  render(_gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.map || !this.renderer) return;

    const now = performance.now();
    const zoom = this.map.getZoom();
    const bearingRad = (this.map.getBearing() * Math.PI) / 180;
    const pitchDeg = this.map.getPitch();
    const visualScale = 24 * Math.pow(2, 16 - zoom);
    const tiltBackRad = -((Math.max(15, 62 - pitchDeg) * Math.PI) / 180);

    let hasActiveAnimation = this.pinStates.size > 0;
    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    for (const state of this.pinStates.values()) {
      const elapsedSec = (now - state.spawnTime) / 1000;
      const spawnProgress = Math.min(elapsedSec / 0.45, 1);
      if (spawnProgress < 1) hasActiveAnimation = true;

      const easeOutCubic = 1 - Math.pow(1 - spawnProgress, 3);
      const idleWave = Math.sin(now * 0.0028 + state.spinPhase);

      state.group.scale.setScalar(visualScale * Math.max(0.05, easeOutCubic));
      state.billboardGroup.rotation.set(0, -bearingRad, 0);
      state.billboardGroup.rotation.x = tiltBackRad;

      if (state.foldControl) {
        const {
          foldGroup,
          leftHinge,
          rightHinge,
          backHinge,
          topCap,
          bottomCap,
          boxWidth,
          boxDepth,
        } = state.foldControl;

        // 0.4秒かけて展開図が広がったあと、0.4〜1.8秒で左右、0.7〜2.1秒で背面が折れる
        const foldSide = easeInOutCubic(
          Math.min(Math.max(elapsedSec - 0.4, 0) / 1.4, 1)
        );
        const foldBack = easeInOutCubic(
          Math.min(Math.max(elapsedSec - 0.7, 0) / 1.4, 1)
        );

        leftHinge.rotation.y = (-Math.PI / 2) * foldSide;
        rightHinge.rotation.y = (Math.PI / 2) * foldSide;
        backHinge.rotation.y = (Math.PI / 2) * foldBack;

        foldGroup.position.x = -(boxWidth / 2) * (1 - foldSide);
        foldGroup.position.z = -(boxDepth / 2) * (1 - foldSide);

        const isFolded = foldBack >= 0.999;
        topCap.visible = isFolded;
        bottomCap.visible = isFolded;

        const sphereProgress = easeInOutCubic(
          Math.min(Math.max(elapsedSec - 1.5, 0) / 0.7, 1)
        );
        state.avatarGroup.visible = sphereProgress > 0;
        if (sphereProgress > 0) {
          state.avatarGroup.scale.setScalar(Math.max(sphereProgress, 0.001));
        }

        state.boxBodyGroup.position.y = 3.2 + idleWave * 0.08;
        state.exclamationGroup.rotation.y =
          elapsedSec > 0.6 ? (elapsedSec - 0.6) * 0.9 : 0;
      } else {
        state.avatarGroup.visible = true;
        state.avatarGroup.scale.setScalar(1);
        state.boxBodyGroup.position.y = 3.2 + idleWave * 0.1;
        state.exclamationGroup.rotation.y = elapsedSec * 0.85 + state.spinPhase;
      }
    }

    const rotX = new THREE.Matrix4().makeRotationAxis(
      new THREE.Vector3(1, 0, 0),
      Math.PI / 2
    );
    const m = new THREE.Matrix4().fromArray(
      Array.from(args.defaultProjectionData.mainMatrix)
    );
    const l = new THREE.Matrix4()
      .makeTranslation(
        this.originMercator.x,
        this.originMercator.y,
        this.originMercator.z
      )
      .scale(
        new THREE.Vector3(
          this.originScale,
          -this.originScale,
          this.originScale
        )
      )
      .multiply(rotX);

    this.camera.projectionMatrix = m.multiply(l);
    this.lastMainMatrix.copy(this.camera.projectionMatrix);

    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
    if (hasActiveAnimation) this.map.triggerRepaint();
  }

  public pickNodeAtPoint(
    pointX: number,
    pointY: number
  ): ClusterNodeItem | null {
    if (!this.map || this.interactiveMeshes.length === 0) return null;
    const canvas = this.map.getCanvas();
    const [width, height] = [canvas.clientWidth, canvas.clientHeight];
    if (width === 0 || height === 0) return null;

    const ndcX = (pointX / width) * 2 - 1;
    const ndcY = -(pointY / height) * 2 + 1;
    this.scene.updateMatrixWorld(true);

    const invProj = this.lastMainMatrix.clone().invert();
    const nearPt = new THREE.Vector3(ndcX, ndcY, -0.9).applyMatrix4(invProj);
    const farPt = new THREE.Vector3(ndcX, ndcY, 0.9).applyMatrix4(invProj);
    const raycaster = new THREE.Raycaster(
      nearPt,
      farPt.sub(nearPt).normalize()
    );
    const hits = raycaster.intersectObjects(this.interactiveMeshes, true);
    if (hits.length > 0) {
      let obj: THREE.Object3D | null = hits[0].object;
      while (obj) {
        if (obj.userData?.clusterNode) {
          return obj.userData.clusterNode as ClusterNodeItem;
        }
        obj = obj.parent;
      }
    }

    let closestNode: ClusterNodeItem | null = null;
    let minDistancePx = 56;
    for (const state of this.pinStates.values()) {
      for (const localY of [0.72, 2.8]) {
        const worldPos = new THREE.Vector3(0, localY, 0).applyMatrix4(
          state.billboardGroup.matrixWorld
        );
        const clipPos = worldPos.applyMatrix4(this.lastMainMatrix);
        if (clipPos.z < -1 || clipPos.z > 1) continue;
        const sx = (clipPos.x + 1) * 0.5 * width;
        const sy = (1 - clipPos.y) * 0.5 * height;
        const dist = Math.hypot(sx - pointX, sy - pointY);
        if (dist < minDistancePx) {
          minDistancePx = dist;
          closestNode = state.node;
        }
      }
    }
    return closestNode;
  }
}
