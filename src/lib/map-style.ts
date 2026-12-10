import type * as maplibregl from "maplibre-gl";

/**
 * マップのカスタムカラーパレット
 */
export const MAP_THEME_COLORS = {
  /** 地面・道路の内側 */
  groundAndRoad: "#FFFFFF",
  /** 公園・緑地・建物 */
  parkAndBuilding: "#E2F0E7",
  /** 道の縁 */
  roadCasing: "#CBE6D4",
  /** 建物の輪郭線 */
  buildingOutline: "#CBE6D4",
  /** 水域（海・川・池） */
  water: "#D5ECE6",
  /** 河川ライン */
  waterway: "#CBE6D4",
  /** 鉄道ベースライン */
  railwayBase: "#CBE6D4",
  /** 鉄道破線 */
  railwayDash: "#FFFFFF",
  /** 行政境界線 */
  boundary: "#CBE6D4",
} as const;

type ColorPaintProperty =
  | "background-color"
  | "fill-color"
  | "fill-outline-color"
  | "line-color";

function setColorPaintIfExists(
  map: maplibregl.Map,
  layerId: string,
  property: ColorPaintProperty,
  value: string | maplibregl.ExpressionSpecification,
): void {
  if (!map.getLayer(layerId)) return;
  switch (property) {
    case "background-color":
      map.setPaintProperty(layerId, "background-color", value);
      break;
    case "fill-color":
      map.setPaintProperty(layerId, "fill-color", value);
      break;
    case "fill-outline-color":
      map.setPaintProperty(layerId, "fill-outline-color", value);
      break;
    case "line-color":
      map.setPaintProperty(layerId, "line-color", value);
      break;
  }
}

function setLineOpacityIfExists(
  map: maplibregl.Map,
  layerId: string,
  opacity: number,
): void {
  if (!map.getLayer(layerId)) return;
  map.setPaintProperty(layerId, "line-opacity", opacity);
}

function setVisibilityIfExists(
  map: maplibregl.Map,
  layerId: string,
  visibility: "visible" | "none",
): void {
  if (!map.getLayer(layerId)) return;
  map.setLayoutProperty(layerId, "visibility", visibility);
}

function findLineLayerSpec(
  styleLayers: maplibregl.LayerSpecification[],
  layerId: string,
): maplibregl.LineLayerSpecification | null {
  const layer = styleLayers.find((l) => l.id === layerId);
  if (!layer || layer.type !== "line" || !("source" in layer)) {
    return null;
  }
  return layer;
}

function ensureRoadCasingLayer(
  map: maplibregl.Map,
  styleLayers: maplibregl.LayerSpecification[],
  baseLayerId: string,
  casingLayerId: string,
  beforeLayerId: string,
  lineWidthExpression: maplibregl.ExpressionSpecification,
): void {
  if (map.getLayer(casingLayerId) || !map.getLayer(beforeLayerId)) return;
  const baseLayer = findLineLayerSpec(styleLayers, baseLayerId);
  if (!baseLayer) return;

  const casingSpec: maplibregl.LineLayerSpecification = {
    id: casingLayerId,
    type: "line",
    source: baseLayer.source,
    ...(baseLayer["source-layer"]
      ? { "source-layer": baseLayer["source-layer"] }
      : {}),
    ...(baseLayer.filter ? { filter: baseLayer.filter } : {}),
    ...(typeof baseLayer.minzoom === "number"
      ? { minzoom: baseLayer.minzoom }
      : {}),
    ...(typeof baseLayer.maxzoom === "number"
      ? { maxzoom: baseLayer.maxzoom }
      : {}),
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": MAP_THEME_COLORS.roadCasing,
      "line-opacity": 1,
      "line-width": lineWidthExpression,
    },
  };

  map.addLayer(casingSpec, beforeLayerId);
}

/**
 * OpenFreeMap Positron スタイルに対してカスタムカラーテーマを冪等に適用する。
 */
export function applyCustomMapTheme(map: maplibregl.Map): void {
  const style = map.getStyle();
  if (!style?.layers) return;

  const styleLayers = style.layers;

  // 1. シンボルレイヤー非表示（既存挙動を維持）
  for (const layer of styleLayers) {
    if (layer.type === "symbol") {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
  }

  // 2. 地面系（#FFFFFF）
  setColorPaintIfExists(
    map,
    "background",
    "background-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setVisibilityIfExists(map, "landuse_residential", "none");
  setColorPaintIfExists(
    map,
    "landcover_ice_shelf",
    "fill-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "landcover_glacier",
    "fill-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "road_area_pier",
    "fill-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "aeroway-area",
    "fill-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "road_pier",
    "line-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "aeroway-runway",
    "line-color",
    MAP_THEME_COLORS.groundAndRoad,
  );

  // 3. 公園・緑地・建物系（#E2F0E7）
  setColorPaintIfExists(
    map,
    "park",
    "fill-color",
    MAP_THEME_COLORS.parkAndBuilding,
  );
  setColorPaintIfExists(
    map,
    "landcover_wood",
    "fill-color",
    MAP_THEME_COLORS.parkAndBuilding,
  );
  setColorPaintIfExists(
    map,
    "building",
    "fill-color",
    MAP_THEME_COLORS.parkAndBuilding,
  );
  setColorPaintIfExists(
    map,
    "building",
    "fill-outline-color",
    MAP_THEME_COLORS.buildingOutline,
  );

  // 4. 水域系（パレット調和）
  setColorPaintIfExists(map, "water", "fill-color", MAP_THEME_COLORS.water);
  setColorPaintIfExists(
    map,
    "waterway",
    "line-color",
    MAP_THEME_COLORS.waterway,
  );

  // 5. 細街路・歩道への縁（casing）レイヤー追加と描画順の整理
  ensureRoadCasingLayer(
    map,
    styleLayers,
    "highway_path",
    "highway_path_casing",
    "highway_path",
    ["interpolate", ["exponential", 1.2], ["zoom"], 13, 2.2, 20, 12],
  );

  const minorBeforeId = map.getLayer("highway_path")
    ? "highway_path"
    : "highway_minor";
  ensureRoadCasingLayer(
    map,
    styleLayers,
    "highway_minor",
    "highway_minor_casing",
    minorBeforeId,
    ["interpolate", ["exponential", 1.55], ["zoom"], 13, 3.4, 20, 24],
  );

  const beforeInnerId = map.getLayer("highway_path")
    ? "highway_path"
    : map.getLayer("highway_minor")
      ? "highway_minor"
      : null;
  if (beforeInnerId && map.getLayer("highway_major_casing")) {
    map.moveLayer("highway_major_casing", beforeInnerId);
  }

  // 6. 道路の縁（#CBE6D4）
  const roadCasingLayerIds = [
    "tunnel_motorway_casing",
    "highway_major_casing",
    "highway_major_subtle",
    "highway_motorway_casing",
    "highway_motorway_subtle",
    "highway_motorway_bridge_casing",
    "aeroway-runway-casing",
    "aeroway-taxiway",
    "highway_path_casing",
    "highway_minor_casing",
  ];
  for (const id of roadCasingLayerIds) {
    setColorPaintIfExists(map, id, "line-color", MAP_THEME_COLORS.roadCasing);
  }

  // 7. 道路の内側（#FFFFFF）
  setColorPaintIfExists(
    map,
    "tunnel_motorway_inner",
    "line-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "highway_major_inner",
    "line-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setColorPaintIfExists(
    map,
    "highway_path",
    "line-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setLineOpacityIfExists(map, "highway_path", 1);
  setColorPaintIfExists(
    map,
    "highway_minor",
    "line-color",
    MAP_THEME_COLORS.groundAndRoad,
  );
  setLineOpacityIfExists(map, "highway_minor", 1);

  const motorwayInnerColor: maplibregl.ExpressionSpecification = [
    "interpolate",
    ["linear"],
    ["zoom"],
    5.8,
    MAP_THEME_COLORS.roadCasing,
    6,
    MAP_THEME_COLORS.groundAndRoad,
  ];
  setColorPaintIfExists(
    map,
    "highway_motorway_inner",
    "line-color",
    motorwayInnerColor,
  );
  setColorPaintIfExists(
    map,
    "highway_motorway_bridge_inner",
    "line-color",
    motorwayInnerColor,
  );

  // 8. 鉄道・行政境界（パレット調和）
  for (const id of ["railway_transit", "railway_service", "railway"]) {
    setColorPaintIfExists(map, id, "line-color", MAP_THEME_COLORS.railwayBase);
  }
  for (const id of [
    "railway_transit_dashline",
    "railway_service_dashline",
    "railway_dashline",
  ]) {
    setColorPaintIfExists(map, id, "line-color", MAP_THEME_COLORS.railwayDash);
  }
  for (const id of ["boundary_2", "boundary_3", "boundary_disputed"]) {
    setColorPaintIfExists(map, id, "line-color", MAP_THEME_COLORS.boundary);
  }
}
