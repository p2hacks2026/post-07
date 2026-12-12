import * as maplibregl from "maplibre-gl";
import type {
  CustomLayerInterface,
  CustomRenderMethodInput,
} from "maplibre-gl";
import * as THREE from "three";
import type { ClusterNodeItem } from "@/types/database";
import {
  PIN_AVATAR_Y,
  PIN_BOX_BODY_Y,
  PIN_SPROUT_START_Y,
  buildPinNodeObject,
  disposePinSlideshow,
  updatePinSlideshow,
  type PinAnimationState,
} from "./three/pin-mesh-builder";
import { PinTextureManager } from "./three/pin-textures";

const EMERGE_DELAY_SEC = 0.08;
const EMERGE_RISE_SEC = 0.62;
const EMERGE_SETTLE_SEC = 0.38;
const SPROUT_TOTAL_SEC = EMERGE_DELAY_SEC + EMERGE_RISE_SEC + EMERGE_SETTLE_SEC;
const EMERGE_PEAK_Y = 0.36;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export class ThreePinLayer implements CustomLayerInterface {
  id = "three-3d-pins-layer";
  type = "custom" as const;
  renderingMode = "3d" as const;

  private map: maplibregl.Map | null = null;
  private camera = new THREE.Camera();
  private scene = new THREE.Scene();
  private renderer: THREE.WebGLRenderer | null = null;

  /** 地面（worldY = 0）より下に潜っている部分を隠すクリップ面 */
  private groundClipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private nodes: ClusterNodeItem[] = [];
  private pinStates = new Map<
    string,
    { state: PinAnimationState; meshes: THREE.Object3D[] }
  >();
  private interactiveMeshes: THREE.Object3D[] = [];
  private textures: PinTextureManager;

  private isMapRevealed = true;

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

  constructor(initialMapRevealed = true) {
    this.isMapRevealed = initialMapRevealed;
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
    this.renderer.localClippingEnabled = true;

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

  /**
   * オンボーディングや開始前モーダルが閉じてマップが開いたタイミングで、
   * 画面上の全ピンを一斉に「にょきっと生えてくる」アニメーションで出現させる。
   */
  public setMapRevealed(revealed: boolean): void {
    const wasRevealed = this.isMapRevealed;
    this.isMapRevealed = revealed;
    if (!wasRevealed && revealed) {
      const now = performance.now();
      for (const { state } of this.pinStates.values()) {
        state.spawnTime = now;
      }
      this.map?.triggerRepaint();
    }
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

    // 範囲外に出たピン・合体／分離で入れ替わった旧ピンを削除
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

    // 新規出現ピン・複数枚合体で新たに構成されたクラスタを生成（spawnTime=now でにょきっと再アニメーション）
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
        this.groundClipPlane,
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
      (this.isMapRevealed && this.pinStates.size > 0) ||
      Boolean(this.userLocationGroup?.visible);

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
      const elapsedSec = this.isMapRevealed
        ? Math.max(0, (now - state.spawnTime) / 1000)
        : 0;
      const idleWave = Math.sin(now * 0.0028 + state.spinPhase);

      // 複数枚合体時は枚数に応じて全体スケールを大きくする
      state.group.scale.setScalar(visualScale * state.clusterScale);
      state.billboardGroup.rotation.set(0, -bearingRad, 0);
      state.billboardGroup.rotation.x = tiltBackRad;

      // 地中からにょきっと生え、最後にぷるんと弾むアニメーション（単体・複数共通）
      const sproutElapsed = elapsedSec - EMERGE_DELAY_SEC;
      let emergeY = 0;
      let scaleY = 1;
      let scaleXZ = 1;

      if (!this.isMapRevealed || sproutElapsed <= 0) {
        emergeY = PIN_SPROUT_START_Y;
        if (this.isMapRevealed) hasActiveAnimation = true;
      } else if (sproutElapsed < EMERGE_RISE_SEC) {
        hasActiveAnimation = true;
        const p = sproutElapsed / EMERGE_RISE_SEC;
        const riseEase = 1 - Math.pow(1 - p, 2.6);
        emergeY =
          PIN_SPROUT_START_Y + (EMERGE_PEAK_Y - PIN_SPROUT_START_Y) * riseEase;
        const stretch = Math.sin(p * Math.PI) * 0.09;
        scaleY = 1 + stretch;
        scaleXZ = 1 / Math.sqrt(scaleY);
      } else if (sproutElapsed < EMERGE_RISE_SEC + EMERGE_SETTLE_SEC) {
        hasActiveAnimation = true;
        const q = (sproutElapsed - EMERGE_RISE_SEC) / EMERGE_SETTLE_SEC;
        emergeY =
          EMERGE_PEAK_Y *
          Math.pow(1 - q, 2) *
          Math.abs(Math.cos(q * Math.PI * 1.5));
        const wobble =
          -Math.sin(q * Math.PI * 2.5) * Math.pow(1 - q, 1.5) * 0.085;
        scaleY = 1 + wobble;
        scaleXZ = 1 / Math.sqrt(scaleY);
      }

      state.exclamationGroup.position.y = emergeY;
      state.exclamationGroup.scale.set(scaleXZ, scaleY, scaleXZ);

      state.avatarGroup.visible = true;
      state.avatarGroup.scale.setScalar(1);

      const floatFade = Math.min(
        Math.max((elapsedSec - (SPROUT_TOTAL_SEC - 0.15)) / 0.35, 0),
        1
      );
      state.boxBodyGroup.position.y = PIN_BOX_BODY_Y + idleWave * 0.08 * floatFade;

      if (state.slideshow && state.slideshow.pins.length > 1) {
        const slideshowElapsed = Math.max(0, elapsedSec - SPROUT_TOTAL_SEC);
        const period = 5.0;
        const slideSec = 0.5;
        const holdSec = Math.max(0.1, period - slideSec);
        const count = state.slideshow.pins.length;
        const cycleIdx = Math.floor(slideshowElapsed / period);
        const currentIdx = cycleIdx % count;
        const nextIdx = (currentIdx + 1) % count;
        const localSec = slideshowElapsed - cycleIdx * period;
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
    let bestScore = Infinity;
    for (const { state } of this.pinStates.values()) {
      const hitThresholdPx = 56 * state.clusterScale;
      for (const localY of [PIN_AVATAR_Y, PIN_BOX_BODY_Y]) {
        const worldPos = new THREE.Vector3(0, localY, 0).applyMatrix4(
          state.billboardGroup.matrixWorld
        );
        const clipPos = worldPos.applyMatrix4(this.lastMainMatrix);
        if (clipPos.z < -1 || clipPos.z > 1) continue;
        const sx = (clipPos.x + 1) * 0.5 * width;
        const sy = (1 - clipPos.y) * 0.5 * height;
        const dist = Math.hypot(sx - pointX, sy - pointY);
        if (dist < hitThresholdPx && dist < bestScore) {
          bestScore = dist;
          closestNode = state.node;
        }
      }
    }
    return closestNode;
  }
}
