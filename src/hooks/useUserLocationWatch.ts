import { useCallback, useEffect, useState } from "react";

export interface LatLng {
  lat: number;
  lng: number;
}

export function useUserLocationWatch(enableGeolocation: boolean) {
  const [userLocation, setUserLocation] = useState<LatLng | null>(null);

  useEffect(() => {
    if (!enableGeolocation) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        // 位置情報が拒否・取得不可の場合はデフォルト位置のまま表示
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [enableGeolocation]);

  const refreshCurrentLocation = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }, []);

  return {
    userLocation,
    refreshCurrentLocation,
  };
}
