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
  focusTarget?: { lng: number; lat: number; requestId: number } | null;
  onSelectClusterNode: (node: ClusterNodeItem) => void;
  onMapCenterChange: (center: { lat: number; lng: number }) => void;
}

export function FieldworkMap({
  pins,
  initialCenter,
  focusTarget,
  onSelectClusterNode,
  onMapCenterChange,
}: FieldworkMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const threeLayerRef = useRef<ThreePinLayer | null>(null);
  const superclusterRef = useRef<Supercluster<PinPointProps> | null>(null);
  const pinMapRef = useRef<Map<string, PinWithProfile>>(new Map());

  const recalculateClusters = useCallback(() => {
    const map = mapRef.current;
    const threeLayer = threeLayerRef.current;
    const index = superclusterRef.current;
    if (!map || !threeLayer || !index) return;

    const zoom = Math.max(0, Math.min(20, Math.floor(map.getZoom())));
    const bounds = map.getBounds();
    const bbox: [number, number, number, number] = [
      Math.max(-180, bounds.getWest() - 0.05),
      Math.max(-85, bounds.getSouth() - 0.05),
      Math.min(180, bounds.getEast() + 0.05),
      Math.min(85, bounds.getNorth() + 0.05),
    ];

    const rawClusters = index.getClusters(bbox, zoom);
    const pinLookup = pinMapRef.current;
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
          const sortedIds = memberPins
            .map((m) => m.id)
            .sort()
            .join("_");
          clusterNodes.push({
            clusterId: `cluster-${sortedIds}`,
            isCluster: memberPins.length > 1,
            longitude: lng,
            latitude: lat,
            pins: memberPins,
          });
        }
      } else if (props.pinId) {
        const singlePin = pinLookup.get(props.pinId);
        if (singlePin) {
          clusterNodes.push({
            clusterId: `pin-${singlePin.id}`,
            isCluster: false,
            longitude: lng,
            latitude: lat,
            pins: [singlePin],
          });
        }
      }
    }

    threeLayer.setClusterNodes(clusterNodes);
  }, []);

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
      pitch: 48,
      bearing: -12,
      maxPitch: 75,
    });

    mapRef.current = map;
    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      "bottom-left"
    );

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
      recalculateClusters();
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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo({
      center: [focusTarget.lng, focusTarget.lat],
      zoom: Math.max(map.getZoom(), 17.5),
      pitch: Math.max(map.getPitch(), 52),
      duration: 850,
      essential: true,
    });
  }, [focusTarget]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full relative select-none"
      aria-label="気づき共有3Dフィールドワークマップ"
    />
  );
}
