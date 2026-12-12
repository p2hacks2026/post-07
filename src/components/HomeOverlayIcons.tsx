import React from "react";
import { BRAND_COLORS } from "@/lib/theme-colors";

interface IconProps {
  className?: string;
}

export function NotificationBellIcon({ className = "w-7 h-7" }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M12 3.2c-0.75 0-1.35 0.6-1.35 1.35v0.32C7.72 5.46 5.8 7.98 5.8 11.1v3.75c0 0.92-0.44 1.78-1.18 2.32l-0.48 0.35c-0.46 0.34-0.22 1.08 0.35 1.08h15.02c0.57 0 0.81-0.74 0.35-1.08l-0.48-0.35c-0.74-0.54-1.18-1.4-1.18-2.32V11.1c0-3.12-1.92-5.64-4.85-6.23v-0.32C13.35 3.8 12.75 3.2 12 3.2Z"
        fill="currentColor"
      />
      <path
        d="M9.65 19.6a2.35 2.35 0 0 0 4.7 0h-4.7Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function SettingsGearIcon({ className = "w-7 h-7" }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <g fill="currentColor">
        <rect x="10.1" y="2.2" width="3.8" height="19.6" rx="1.2" />
        <rect
          x="10.1"
          y="2.2"
          width="3.8"
          height="19.6"
          rx="1.2"
          transform="rotate(45 12 12)"
        />
        <rect
          x="10.1"
          y="2.2"
          width="3.8"
          height="19.6"
          rx="1.2"
          transform="rotate(90 12 12)"
        />
        <rect
          x="10.1"
          y="2.2"
          width="3.8"
          height="19.6"
          rx="1.2"
          transform="rotate(135 12 12)"
        />
        <circle cx="12" cy="12" r="7.2" />
      </g>
      <circle cx="12" cy="12" r="3.6" className="fill-white" />
    </svg>
  );
}

export function MyRoomUsersIcon({ className = "w-9 h-9" }: IconProps) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* 後ろ（右側）の人物：淡いイエロー */}
      <circle cx="18.3" cy="9.6" r="3.5" fill={BRAND_COLORS.yellow} />
      <path
        d="M12.4 20.5c0-2.95 2.55-5.1 5.9-5.1s5.9 2.15 5.9 5.1c0 0.72-0.58 1.3-1.3 1.3h-9.2c-0.72 0-1.3-0.58-1.3-1.3Z"
        fill={BRAND_COLORS.yellow}
      />
      {/* 前（左側）の人物：オレンジ */}
      <circle cx="10.6" cy="10.8" r="3.9" fill={BRAND_COLORS.orange} />
      <path
        d="M3.8 22.3c0-3.35 2.95-5.8 6.8-5.8s6.8 2.45 6.8 5.8c0 0.78-0.62 1.4-1.4 1.4H5.2c-0.78 0-1.4-0.62-1.4-1.4Z"
        fill={BRAND_COLORS.orange}
      />
    </svg>
  );
}

export function SwapArrowsIcon({ className = "w-3.5 h-3.5" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3.5 5.6h9" />
      <path d="M10.1 3.4l2.4 2.2-2.4 2.2" />
      <path d="M12.5 10.4h-9" />
      <path d="M5.9 8.2l-2.4 2.2 2.4 2.2" />
    </svg>
  );
}

export function CaptureExclamationIcon({ className = "w-7 h-10" }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 36"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="8" y="2" width="8" height="20.5" rx="2" fill="currentColor" />
      <rect x="8" y="26.2" width="8" height="7.8" rx="2" fill="currentColor" />
    </svg>
  );
}

export function CapturePlusIcon({ className = "w-3.5 h-3.5" }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 3.5v9" />
      <path d="M3.5 8h9" />
    </svg>
  );
}

export function CreateRoomHomeIcon({ className = "w-5 h-5" }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M7.8 11.4 12 7.8l4.2 3.6" />
      <path d="M9.2 10.6v5.1h5.6v-5.1" />
    </svg>
  );
}

export function JoinRoomArrowIcon({ className = "w-5 h-5" }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8.2 12h7.6" />
      <path d="m12.8 8.8 3.2 3.2-3.2 3.2" />
    </svg>
  );
}
