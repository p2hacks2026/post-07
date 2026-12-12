import * as maplibregl from "maplibre-gl";
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
} from "maplibre-gl";
import * as THREE from "three";
import type { ClusterNodeItem } from "@/types/database";
import {
  buildPinNodeObject,
  disposePinSlideshow,
  updatePinSlideshow,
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
  private pinStates = new Map<
    string,
    { state: PinAnimationState; meshes: THREE.Object3D[] }
  >();
  private interactiveMeshes: THREE.Object3D[] = [];
  private textures: PinTextureManager;

  private userLocation: { lat: number; lng: number } | null = null;
  private userLocationGroup: THREE.Group | null = null;
  private userPulseRing: THREE.Mesh | null = null;

  private hasOrigin = false;
  private originMercator = maplibregl.MercatorCoordinate.fromLngLat(
    [139.7005, 35.6595],
    0
  );
  private originScale = 1;
  private lastMainMatrix = new THREE.Matrix4();
  private readonly rotXMatrix = new THREE.Matrix4().makeRotationAxis(
    new THREE.Vector3(1, 0, 0),
    Math.PI / 2
  );
  private readonly mainMatrixScratch = new THREE.Matrix4();
  private readonly localMatrixScratch = new THREE.Matrix4();
  private readonly scaleVecScratch = new THREE.Vector3();

  constructor() {
    this.textures = new PinTextureManager(
      () => {
        this.map?.triggerRepaint();
      },
      {
        unfoldedSize: 256,
        maxCachedImageSize: 256,
      }
    );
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

    if (this.map && !this.hasOrigin) {
      const c = this.map.getCenter();
      this.setOrigin(c.lng, c.lat);
    }

    this.syncClusterNodes();
    this.syncUserLocationMesh();
  }

  private setOrigin(lng: number, lat: number): void {
    this.originMercator = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    this.originScale = this.originMercator.meterInMercatorCoordinateUnits();
    this.hasOrigin = true;
  }

  onRemove(): void {
    this.clearSceneNodes();
    if (this.userLocationGroup) {
      this.scene.remove(this.userLocationGroup);
      this.userLocationGroup = null;
      this.userPulseRing = null;
    }
    this.textures.dispose();
    this.renderer?.dispose();
    this.renderer = null;
    this.map = null;
  }

  public setUserLocation(location: { lat: number; lng: number } | null): void {
    this.userLocation = location;
    if (!this.map) return;
    if (location && !this.hasOrigin) {
      this.setOrigin(location.lng, location.lat);
    }
    this.syncUserLocationMesh();
    this.map.triggerRepaint();
  }

  public setClusterNodes(nodes: ClusterNodeItem[]): void {
    this.nodes = nodes;
    if (!this.map) return;
    if (!this.hasOrigin) {
      if (nodes.length > 0) {
        this.setOrigin(nodes[0].longitude, nodes[0].latitude);
      } else {
        const c = this.map.getCenter();
        this.setOrigin(c.lng, c.lat);
      }
    }
    this.syncClusterNodes();
    this.map.triggerRepaint();
  }

  private disposeGroupResources(group: THREE.Object3D): void {
    const disposedGeometries = new Set<THREE.BufferGeometry>();
    const disposedMaterials = new Set<THREE.Material>();

    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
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
        for (const m of materials) {
          if (!m.userData?.shared && !disposedMaterials.has(m)) {
            disposedMaterials.add(m);
            m.dispose();
          }
        }
      }
    });
  }

  private clearSceneNodes(): void {
    for (const entry of this.pinStates.values()) {
      if (entry.state.slideshow) {
        disposePinSlideshow(entry.state.slideshow);
      }
      this.disposeGroupResources(entry.state.group);
      this.scene.remove(entry.state.group);
    }
    this.pinStates.clear();
    this.interactiveMeshes = [];
  }

  public clearCaches(): void {
    this.clearSceneNodes();
    this.textures.clear();
    if (!this.map) return;
    this.syncClusterNodes();
    this.map.triggerRepaint();
  }

  private syncClusterNodes(): void {
    if (!this.map) return;

    const nextIds = new Set(this.nodes.map((n) => n.clusterId));
    let changed = false;

    // 範囲外に出たピンだけ削除
    for (const [id, entry] of this.pinStates.entries()) {
      if (!nextIds.has(id)) {
        if (entry.state.slideshow) {
          disposePinSlideshow(entry.state.slideshow);
        }
        this.disposeGroupResources(entry.state.group);
        this.scene.remove(entry.state.group);
        this.pinStates.delete(id);
        changed = true;
      }
    }

    // 新しく入ったピンだけ生成（既存ピンはデータを更新してアニメーション継続）
    const now = performance.now();
    for (const node of this.nodes) {
      const existing = this.pinStates.get(node.clusterId);
      if (existing) {
        existing.state.node = node;
        for (const mesh of existing.meshes) {
          mesh.userData = { clusterNode: node };
        }
        continue;
      }
      const nodeMeshes: THREE.Object3D[] = [];
      const state = buildPinNodeObject(
        node,
        now,
        this.originMercator,
        this.originScale,
        this.textures,
        nodeMeshes
      );
      this.pinStates.set(node.clusterId, { state, meshes: nodeMeshes });
      this.scene.add(state.group);
      changed = true;
    }

    if (changed) {
      this.interactiveMeshes = Array.from(this.pinStates.values()).flatMap(
        (entry) => entry.meshes
      );
    }
  }

  private syncUserLocationMesh(): void {
    if (!this.map || !this.userLocation) {
      if (this.userLocationGroup) {
        this.userLocationGroup.visible = false;
      }
      return;
    }

    if (!this.userLocationGroup) {
      const group = new THREE.Group();

      // 足元の波紋パルスリング（ピンより下に描画）
      const pulseGeo = new THREE.RingGeometry(0.22, 0.36, 32);
      pulseGeo.rotateX(-Math.PI / 2);
      const pulseMat = new THREE.MeshBasicMaterial({
        color: 0x3b82f6,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      });
      const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);
      pulseRing.position.y = 0.01;
      pulseRing.renderOrder = -3;
      group.add(pulseRing);
      this.userPulseRing = pulseRing;

      // 白い外周リング
      const haloGeo = new THREE.RingGeometry(0.26, 0.34, 32);
      haloGeo.rotateX(-Math.PI / 2);
      const haloMesh = new THREE.Mesh(
        haloGeo,
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      haloMesh.position.y = 0.02;
      haloMesh.renderOrder = -2;
      group.add(haloMesh);

      // 現在地を表す青い3D球体（コンパクトサイズ・ピンと重なったら下になる）
      const sphereGeo = new THREE.SphereGeometry(0.26, 28, 28);
      const sphereMat = new THREE.MeshStandardMaterial({
        color: 0x2563eb,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        metalness: 0.1,
        depthWrite: false,
      });
      const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
      sphereMesh.position.y = 0.22;
      sphereMesh.renderOrder = -1;
      group.add(sphereMesh);

      this.userLocationGroup = group;
      this.scene.add(group);
    }

    this.userLocationGroup.visible = true;
    const mercator = maplibregl.MercatorCoordinate.fromLngLat(
      [this.userLocation.lng, this.userLocation.lat],
      0
    );
    this.userLocationGroup.position.set(
      (mercator.x - this.originMercator.x) / this.originScale,
      0,
      (mercator.y - this.originMercator.y) / this.originScale
    );
  }

  render(_gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.map || !this.renderer) return;

    const now = performance.now();
    const zoom = this.map.getZoom();
    const bearingRad = (this.map.getBearing() * Math.PI) / 180;
    const pitchDeg = this.map.getPitch();
    const visualScale = 24 * Math.pow(2, 16 - zoom);
    // マップが真上(pitch=0)でもピンの先(足元)を起点に斜めに立ち上げ、立体図が見える角度にする
    const tiltBackRad = -((Math.max(15, 50 - pitchDeg * 0.6) * Math.PI) / 180);

    let hasActiveAnimation =
      this.pinStates.size > 0 || Boolean(this.userLocationGroup?.visible);
    const easeInOutCubic = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    if (this.userLocationGroup?.visible) {
      this.userLocationGroup.scale.setScalar(visualScale);
      if (this.userPulseRing) {
        const pulseT = (now % 1800) / 1800;
        const pulseScale = 1 + pulseT * 1.45;
        this.userPulseRing.scale.setScalar(pulseScale);
        const pulseMat = this.userPulseRing.material as THREE.MeshBasicMaterial;
        pulseMat.opacity = (1 - pulseT) * 0.55;
      }
    }

    for (const { state } of this.pinStates.values()) {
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

        state.boxBodyGroup.position.y = 3.3 + idleWave * 0.08;
        state.exclamationGroup.rotation.y =
          elapsedSec > 0.6 ? (elapsedSec - 0.6) * 0.9 : 0;
      } else {
        state.avatarGroup.visible = true;
        state.avatarGroup.scale.setScalar(1);
        state.boxBodyGroup.position.y = 3.3 + idleWave * 0.08;

        if (state.slideshow && state.slideshow.pins.length > 1) {
          const period = 5.0;
          const slideSec = 0.5;
          const holdSec = Math.max(0.1, period - slideSec);
          const count = state.slideshow.pins.length;
          const cycleIdx = Math.floor(elapsedSec / period);
          const currentIdx = cycleIdx % count;
          const nextIdx = (currentIdx + 1) % count;
          const localSec = elapsedSec - cycleIdx * period;
          const slideT =
            localSec < holdSec
              ? 0
              : easeInOutCubic((localSec - holdSec) / slideSec);

          // 普段はゆっくり回り、切り替わる瞬間だけシュッと1/4回転（90°）加速する
          const slowSpinRad = elapsedSec * 0.42;
          const turboSpinRad = (cycleIdx + slideT) * (Math.PI / 2);
          state.exclamationGroup.rotation.y =
            state.spinPhase + slowSpinRad + turboSpinRad;

          updatePinSlideshow(
            state.slideshow,
            currentIdx,
            nextIdx,
            slideT,
            this.textures
          );
        } else {
          state.exclamationGroup.rotation.y = elapsedSec * 0.85 + state.spinPhase;
        }
      }
    }

    this.mainMatrixScratch.fromArray(
      args.defaultProjectionData.mainMatrix as number[]
    );
    this.scaleVecScratch.set(
      this.originScale,
      -this.originScale,
      this.originScale
    );
    this.localMatrixScratch
      .makeTranslation(
        this.originMercator.x,
        this.originMercator.y,
        this.originMercator.z
      )
      .scale(this.scaleVecScratch)
      .multiply(this.rotXMatrix);

    this.camera.projectionMatrix
      .copy(this.mainMatrixScratch)
      .multiply(this.localMatrixScratch);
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
    for (const { state } of this.pinStates.values()) {
      for (const localY of [0.72, 3.2]) {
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
