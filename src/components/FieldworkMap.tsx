"use client";

import React, { useCallback, useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import Supercluster, { type PointFeature } from "supercluster";
import { ThreePinLayer } from "@/components/ThreePinLayer";
import { CLUSTER_RADIUS_PX } from "@/components/three/pin-mesh-builder";
import { applyCustomMapTheme } from "@/lib/map-style";
import type { ClusterNodeItem, PinWithProfile } from "@/types/database";

const OPENFREEMAP_POSITRON_STYLE =
  "https://tiles.openfreemap.org/styles/positron";

// マップの拡大・縮小の制限（環境変数で上書き可能）
// MapLibre が扱えるズームは 0〜24 のため、不正値・範囲外の値はこの範囲に補正する
const MAPLIBRE_ZOOM_LIMIT = { min: 0, max: 24 } as const;

function parseZoomEnv(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  const zoom = value && Number.isFinite(parsed) ? parsed : fallback;
  return Math.min(MAPLIBRE_ZOOM_LIMIT.max, Math.max(MAPLIBRE_ZOOM_LIMIT.min, zoom));
}

const MAP_MIN_ZOOM_RAW = parseZoomEnv(process.env.NEXT_PUBLIC_MAP_MIN_ZOOM, 12);
const MAP_MAX_ZOOM_RAW = parseZoomEnv(process.env.NEXT_PUBLIC_MAP_MAX_ZOOM, 19);
const MAP_MIN_ZOOM = Math.min(MAP_MIN_ZOOM_RAW, MAP_MAX_ZOOM_RAW);
const MAP_MAX_ZOOM = Math.max(MAP_MIN_ZOOM_RAW, MAP_MAX_ZOOM_RAW);

function clampZoom(zoom: number): number {
  return Math.min(MAP_MAX_ZOOM, Math.max(MAP_MIN_ZOOM, zoom));
}

interface PinPointProps {
  pinId: string;
}

interface FieldworkMapProps {
  pins: PinWithProfile[];
  initialCenter: { lat: number; lng: number; zoom: number };
  userLocation: { lat: number; lng: number } | null;
  isFollowingUser: boolean;
  recenterRequestId?: number;
  cacheClearToken?: number;
  isMapRevealed?: boolean;
  onUserDragStart: () => void;
  onSelectClusterNode: (node: ClusterNodeItem) => void;
  onMapCenterChange: (center: { lat: number; lng: number }) => void;
  onAwayFromLocationChange?: (isAway: boolean) => void;
}

function approxDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const latDiff = (a.lat - b.lat) * 111320;
  const lngDiff =
    (a.lng - b.lng) * 111320 * Math.cos(((a.lat + b.lat) * 0.5 * Math.PI) / 180);
  return Math.hypot(latDiff, lngDiff);
}

export function FieldworkMap({
  pins,
  initialCenter,
  userLocation,
  isFollowingUser,
  recenterRequestId = 0,
  cacheClearToken = 0,
  isMapRevealed = true,
  onUserDragStart,
  onSelectClusterNode,
  onMapCenterChange,
  onAwayFromLocationChange,
}: FieldworkMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const threeLayerRef = useRef<ThreePinLayer | null>(null);
  const superclusterRef = useRef<Supercluster<PinPointProps> | null>(null);
  const pinMapRef = useRef<Map<string, PinWithProfile>>(new Map());
  const visibleClusterIdsRef = useRef<Set<string>>(new Set());
  const userLocationRef = useRef<{ lat: number; lng: number } | null>(
    userLocation
  );
  const hasCenteredInitialRef = useRef(false);
  const lastCameraTargetRef = useRef<{ lat: number; lng: number } | null>(null);
  const onAwayFromLocationChangeRef = useRef(onAwayFromLocationChange);
  const lastAwayRef = useRef(false);
  const prevRecenterRequestIdRef = useRef(recenterRequestId);
  const prevCacheClearTokenRef = useRef(cacheClearToken);
  const isMapRevealedRef = useRef(isMapRevealed);
  const lastClusterZoomRef = useRef<number | null>(null);
  const lastClusterViewportRef = useRef<{
    centerLng: number;
    centerLat: number;
    lngSpan: number;
    latSpan: number;
  } | null>(null);

  useEffect(() => {
    isMapRevealedRef.current = isMapRevealed;
    threeLayerRef.current?.setMapRevealed(isMapRevealed);
  }, [isMapRevealed]);

  useEffect(() => {
    if (cacheClearToken === prevCacheClearTokenRef.current) return;
    prevCacheClearTokenRef.current = cacheClearToken;
    threeLayerRef.current?.clearCaches();
  }, [cacheClearToken]);

  useEffect(() => {
    onAwayFromLocationChangeRef.current = onAwayFromLocationChange;
  }, [onAwayFromLocationChange]);

  const checkAwayFromLocation = useCallback(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const anchor = userLocationRef.current ?? {
      lat: initialCenter.lat,
      lng: initialCenter.lng,
    };
    const projected = map.project([anchor.lng, anchor.lat]);
    const pixelDistance = Math.hypot(
      projected.x - width / 2,
      projected.y - height / 2
    );
    const thresholdPx = Math.max(
      100,
      Math.min(180, Math.min(width, height) * 0.25)
    );
    const nextAway =
      !Number.isFinite(pixelDistance) || pixelDistance >= thresholdPx;

    if (lastAwayRef.current !== nextAway) {
      lastAwayRef.current = nextAway;
      onAwayFromLocationChangeRef.current?.(nextAway);
    }
  }, [initialCenter.lat, initialCenter.lng]);

  const recalculateClusters = useCallback(() => {
    const map = mapRef.current;
    const threeLayer = threeLayerRef.current;
    const index = superclusterRef.current;
    if (!map || !threeLayer || !index) return;

    const zoom = Math.max(0, Math.min(20, Math.floor(map.getZoom())));
    lastClusterZoomRef.current = zoom;
    const bounds = map.getBounds();
    const west = bounds.getWest();
    const south = bounds.getSouth();
    const east = bounds.getEast();
    const north = bounds.getNorth();
    const lngSpan = Math.max(0.0001, east - west);
    const latSpan = Math.max(0.0001, north - south);
    lastClusterViewportRef.current = {
      centerLng: (west + east) * 0.5,
      centerLat: (south + north) * 0.5,
      lngSpan,
      latSpan,
    };

    // 表示維持用：画面より一回り広い保持エリア（+70%余白）
    const lngMargin = Math.max(0.002, lngSpan * 0.7);
    const latMargin = Math.max(0.002, latSpan * 0.7);
    const outerBbox: [number, number, number, number] = [
      Math.max(-180, west - lngMargin),
      Math.max(-85, south - latMargin),
      Math.min(180, east + lngMargin),
      Math.min(85, north + latMargin),
    ];

    // 画面端から丸アイコンが自然に入ってこられるよう +25% 余白で先読み配置する
    const preloadLngMargin = lngSpan * 0.25;
    const preloadLatMargin = latSpan * 0.25;
    const isInsidePreloadArea = (lng: number, lat: number) =>
      lng >= west - preloadLngMargin &&
      lng <= east + preloadLngMargin &&
      lat >= south - preloadLatMargin &&
      lat <= north + preloadLatMargin;

    const rawClusters = index.getClusters(outerBbox, zoom);
    const pinLookup = pinMapRef.current;
    const prevVisibleIds = visibleClusterIdsRef.current;
    const nextVisibleIds = new Set<string>();
    const clusterNodes: ClusterNodeItem[] = [];

    for (const feature of rawClusters) {
      const [lng, lat] = feature.geometry.coordinates;
      const props = feature.properties as {
        cluster?: boolean;
        cluster_id?: number;
        pinId?: string;
      };

      if (props.cluster && typeof props.cluster_id === "number") {
        const leaves = index.getLeaves(props.cluster_id, Infinity);
        const memberPins: PinWithProfile[] = [];
        for (const leaf of leaves) {
          const p = pinLookup.get(leaf.properties.pinId);
          if (p) memberPins.push(p);
        }
        if (memberPins.length > 0) {
          memberPins.sort(
            (a, b) =>
              new Date(b.created_at).getTime() -
              new Date(a.created_at).getTime()
          );
          const clusterId = `cluster-${memberPins
            .map((m) => m.id)
            .sort()
            .join("_")}`;
          if (prevVisibleIds.has(clusterId) || isInsidePreloadArea(lng, lat)) {
            nextVisibleIds.add(clusterId);
            clusterNodes.push({
              clusterId,
              isCluster: memberPins.length > 1,
              longitude: lng,
              latitude: lat,
              pins: memberPins,
            });
          }
        }
      } else if (props.pinId) {
        const singlePin = pinLookup.get(props.pinId);
        if (singlePin) {
          const clusterId = `pin-${singlePin.id}`;
          if (prevVisibleIds.has(clusterId) || isInsidePreloadArea(lng, lat)) {
            nextVisibleIds.add(clusterId);
            clusterNodes.push({
              clusterId,
              isCluster: false,
              longitude: lng,
              latitude: lat,
              pins: [singlePin],
            });
          }
        }
      }
    }

    visibleClusterIdsRef.current = nextVisibleIds;
    threeLayer.setClusterNodes(clusterNodes);
  }, []);

  // ユーザー位置の3D球体同期＆カメラ追従
  useEffect(() => {
    userLocationRef.current = userLocation;
    const map = mapRef.current;
    const threeLayer = threeLayerRef.current;

    if (threeLayer) {
      threeLayer.setUserLocation(userLocation);
    }

    if (!map || !userLocation) return;

    if (!hasCenteredInitialRef.current) {
      hasCenteredInitialRef.current = true;
      lastCameraTargetRef.current = userLocation;
      map.jumpTo({ center: [userLocation.lng, userLocation.lat] });
      recalculateClusters();
      checkAwayFromLocation();
      return;
    }

    if (!isFollowingUser) {
      checkAwayFromLocation();
      return;
    }

    const prevTarget = lastCameraTargetRef.current;
    if (!prevTarget) {
      lastCameraTargetRef.current = userLocation;
    } else if (approxDistanceMeters(prevTarget, userLocation) >= 5) {
      lastCameraTargetRef.current = userLocation;
      map.easeTo({
        center: [userLocation.lng, userLocation.lat],
        duration: 700,
      });
    }
    checkAwayFromLocation();
  }, [userLocation, isFollowingUser, recalculateClusters, checkAwayFromLocation]);

  // 「現在地へ戻る」押下時のカメラ復帰
  useEffect(() => {
    if (recenterRequestId === prevRecenterRequestIdRef.current) return;
    prevRecenterRequestIdRef.current = recenterRequestId;

    const map = mapRef.current;
    if (!map) return;

    const target = userLocationRef.current ?? {
      lat: initialCenter.lat,
      lng: initialCenter.lng,
    };
    lastCameraTargetRef.current = target;
    map.flyTo({
      center: [target.lng, target.lat],
      zoom: clampZoom(Math.max(map.getZoom(), initialCenter.zoom)),
      duration: 800,
    });
  }, [recenterRequestId, initialCenter.lat, initialCenter.lng, initialCenter.zoom]);

  // ピン一覧の更新時に Supercluster インデックスを再構築
  useEffect(() => {
    const lookup = new Map<string, PinWithProfile>();
    const points: PointFeature<PinPointProps>[] = [];

    for (const pin of pins) {
      lookup.set(pin.id, pin);
      points.push({
        type: "Feature",
        properties: { pinId: pin.id },
        geometry: {
          type: "Point",
          coordinates: [pin.longitude, pin.latitude],
        },
      });
    }

    pinMapRef.current = lookup;
    const sc = new Supercluster<PinPointProps>({
      radius: CLUSTER_RADIUS_PX, // 最大スケール時の「！」サイズを基準に重なり判定範囲を決定
      maxZoom: 19,
    });
    sc.load(points);
    superclusterRef.current = sc;

    recalculateClusters();
  }, [pins, recalculateClusters]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    // 仕様に基づき public/maplibre-gl-worker.mjs を setWorkerUrl で読み込む
    maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_POSITRON_STYLE,
      center: [initialCenter.lng, initialCenter.lat],
      zoom: clampZoom(initialCenter.zoom),
      minZoom: MAP_MIN_ZOOM,
      maxZoom: MAP_MAX_ZOOM,
      pitch: 0,
      bearing: 0,
      maxPitch: 60,
    });

    mapRef.current = map;

    const applyTheme = () => {
      applyCustomMapTheme(map);
    };

    map.on("style.load", applyTheme);

    map.on("load", () => {
      applyTheme();
      const threeLayer = new ThreePinLayer(isMapRevealedRef.current);
      threeLayerRef.current = threeLayer;
      map.addLayer(threeLayer);
      if (userLocationRef.current) {
        threeLayer.setUserLocation(userLocationRef.current);
        if (!hasCenteredInitialRef.current) {
          hasCenteredInitialRef.current = true;
          lastCameraTargetRef.current = userLocationRef.current;
          map.jumpTo({
            center: [userLocationRef.current.lng, userLocationRef.current.lat],
          });
        }
      }
      recalculateClusters();
      checkAwayFromLocation();
    });

    map.on("dragstart", () => {
      onUserDragStart();
    });

    map.on("move", () => {
      checkAwayFromLocation();
      const prev = lastClusterViewportRef.current;
      if (!prev) return;
      const c = map.getCenter();
      if (
        Math.abs(c.lng - prev.centerLng) >= prev.lngSpan * 0.2 ||
        Math.abs(c.lat - prev.centerLat) >= prev.latSpan * 0.2
      ) {
        recalculateClusters();
      }
    });
    map.on("resize", checkAwayFromLocation);
    map.on("zoom", () => {
      const nextZoomBucket = Math.max(
        0,
        Math.min(20, Math.floor(map.getZoom()))
      );
      if (lastClusterZoomRef.current !== nextZoomBucket) {
        recalculateClusters();
      }
    });

    // ズーム・移動完了時（moveend / zoomend）にクラスタと中心座標を確定更新する
    const handleMoveOrZoomEnd = () => {
      const c = map.getCenter();
      onMapCenterChange({ lat: c.lat, lng: c.lng });
      recalculateClusters();
      checkAwayFromLocation();
    };

    map.on("moveend", handleMoveOrZoomEnd);
    map.on("zoomend", handleMoveOrZoomEnd);

    // 3Dピンのタップ・クリック検知（Three.js Raycaster）
    map.on("click", (e: maplibregl.MapMouseEvent) => {
      const hit = threeLayerRef.current?.pickNodeAtPoint(e.point.x, e.point.y);
      if (hit) {
        onSelectClusterNode(hit);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      threeLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative select-none bg-white"
      aria-label="気づき共有3Dフィールドワークマップ"
    />
  );
}
