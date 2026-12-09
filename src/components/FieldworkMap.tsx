"use client";

import React, { useCallback, useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import Supercluster, { type PointFeature } from "supercluster";
import { ThreePinLayer } from "@/components/ThreePinLayer";
import type { ClusterNodeItem, PinWithProfile } from "@/types/database";

const OPENFREEMAP_POSITRON_STYLE =
  "https://tiles.openfreemap.org/styles/positron";

interface PinPointProps {
  pinId: string;
}

interface FieldworkMapProps {
  pins: PinWithProfile[];
  initialCenter: { lat: number; lng: number; zoom: number };
  userLocation: { lat: number; lng: number } | null;
  isFollowingUser: boolean;
  onUserDragStart: () => void;
  onSelectClusterNode: (node: ClusterNodeItem) => void;
  onMapCenterChange: (center: { lat: number; lng: number }) => void;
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
  onUserDragStart,
  onSelectClusterNode,
  onMapCenterChange,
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
  const prevFollowingRef = useRef(isFollowingUser);

  const recalculateClusters = useCallback(() => {
    const map = mapRef.current;
    const threeLayer = threeLayerRef.current;
    const index = superclusterRef.current;
    if (!map || !threeLayer || !index) return;

    const zoom = Math.max(0, Math.min(20, Math.floor(map.getZoom())));
    const bounds = map.getBounds();
    const west = bounds.getWest();
    const south = bounds.getSouth();
    const east = bounds.getEast();
    const north = bounds.getNorth();

    // 表示維持用：画面より一回り広い保持エリア（+70%余白）
    const lngMargin = Math.max(0.002, (east - west) * 0.7);
    const latMargin = Math.max(0.002, (north - south) * 0.7);
    const outerBbox: [number, number, number, number] = [
      Math.max(-180, west - lngMargin),
      Math.max(-85, south - latMargin),
      Math.min(180, east + lngMargin),
      Math.min(85, north + latMargin),
    ];

    const isInsideScreen = (lng: number, lat: number) =>
      lng >= west && lng <= east && lat >= south && lat <= north;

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
          if (prevVisibleIds.has(clusterId) || isInsideScreen(lng, lat)) {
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
          if (prevVisibleIds.has(clusterId) || isInsideScreen(lng, lat)) {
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

    const becameFollowing = !prevFollowingRef.current && isFollowingUser;
    prevFollowingRef.current = isFollowingUser;

    if (!map || !userLocation) return;

    if (!hasCenteredInitialRef.current) {
      hasCenteredInitialRef.current = true;
      lastCameraTargetRef.current = userLocation;
      map.jumpTo({ center: [userLocation.lng, userLocation.lat] });
      recalculateClusters();
      return;
    }

    if (!isFollowingUser) return;

    const prevTarget = lastCameraTargetRef.current;
    if (becameFollowing || !prevTarget) {
      lastCameraTargetRef.current = userLocation;
      map.flyTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: Math.max(map.getZoom(), initialCenter.zoom),
        duration: 800,
      });
      return;
    }

    if (approxDistanceMeters(prevTarget, userLocation) >= 5) {
      lastCameraTargetRef.current = userLocation;
      map.easeTo({
        center: [userLocation.lng, userLocation.lat],
        duration: 700,
      });
    }
  }, [userLocation, isFollowingUser, initialCenter.zoom, recalculateClusters]);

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
      radius: 52, // 画面上約50px以内に重なるピンを1つの展開図「！」クラスタにまとめる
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
      zoom: initialCenter.zoom,
      pitch: 0,
      bearing: 0,
      maxPitch: 60,
    });

    mapRef.current = map;

    const hideSymbolLayers = () => {
      const style = map.getStyle();
      if (!style?.layers) return;
      for (const layer of style.layers) {
        if (layer.type === "symbol") {
          map.setLayoutProperty(layer.id, "visibility", "none");
        }
      }
    };

    map.on("style.load", hideSymbolLayers);

    map.on("load", () => {
      hideSymbolLayers();
      const threeLayer = new ThreePinLayer();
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
    });

    map.on("dragstart", () => {
      onUserDragStart();
    });

    // 軽量化のため、ズーム・移動完了時（moveend / zoomend）のみクラスタを再計算する
    const handleMoveOrZoomEnd = () => {
      const c = map.getCenter();
      onMapCenterChange({ lat: c.lat, lng: c.lng });
      recalculateClusters();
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
      className="w-full h-full relative select-none"
      aria-label="気づき共有3Dフィールドワークマップ"
    />
  );
}
