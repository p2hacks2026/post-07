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
      this.scene.remove(state.group);
    }
    this.pinStates.clear();
    this.interactiveMeshes = [];
  }

  private rebuildSceneNodes(): void {
    if (!this.map) return;
    this.clearSceneNodes();
    const now = performance.now();
    for (const node of this.nodes) {
      const state = buildPinNodeObject(
        node,
        now,
        this.originMercator,
        this.originScale,
        this.textures,
        this.interactiveMeshes
      );
      this.pinStates.set(node.clusterId, state);
      this.scene.add(state.group);
    }
  }

  render(_gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.map || !this.renderer) return;

    const now = performance.now();
    const zoom = this.map.getZoom();
    const bearingRad = (this.map.getBearing() * Math.PI) / 180;
    const pitchDeg = this.map.getPitch();
    const visualScale = 24 * Math.pow(2, 16 - zoom);
    const tiltBackRad = -((Math.max(15, 62 - pitchDeg) * Math.PI) / 180);

    let hasActiveAnimation = false;

    for (const state of this.pinStates.values()) {
      const elapsed = Math.min((now - state.spawnTime) / 950, 1);
      if (elapsed < 1) hasActiveAnimation = true;

      const easeOutBack =
        1 + 1.7 * Math.pow(elapsed - 1, 3) + 0.7 * Math.pow(elapsed - 1, 2);
      const foldProgress = 1 - Math.pow(1 - elapsed, 3);
      const idleWave = Math.sin(now * 0.0028 + state.baseMercator.x * 10000);

      state.group.scale.setScalar(visualScale * Math.max(0.05, easeOutBack));
      state.billboardGroup.rotation.set(0, -bearingRad, 0);
      state.billboardGroup.rotation.x = tiltBackRad;
      state.boxBodyGroup.position.y = 3.05 + idleWave * 0.12;

      const openAngle =
        (1 - foldProgress) * (Math.PI * 0.75) + (idleWave + 1) * 0.14;
      if (state.flapPivots.length >= 2) {
        state.flapPivots[0].rotation.x = -openAngle;
        state.flapPivots[1].rotation.x = openAngle;
      }
      if (state.flapPivots.length >= 4) {
        state.flapPivots[2].rotation.z = openAngle * 0.85;
        state.flapPivots[3].rotation.z = -openAngle * 0.85;
      }
      if (state.panelPivots.length === 2) {
        const wingAngle =
          (1 - foldProgress) * (Math.PI * 0.55) + idleWave * 0.08;
        state.panelPivots[0].rotation.y = wingAngle;
        state.panelPivots[1].rotation.y = -wingAngle;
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
