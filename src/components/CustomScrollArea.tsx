"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";

interface CustomScrollAreaProps {
  children: React.ReactNode;
  className?: string;
  scrollClassName?: string;
  contentClassName?: string;
  trackInsetClassName?: string;
}

interface ScrollMetrics {
  visible: boolean;
  thumbHeight: number;
  thumbTop: number;
}

const MIN_THUMB_HEIGHT = 28;

export function CustomScrollArea({
  children,
  className = "",
  scrollClassName = "",
  contentClassName = "",
  trackInsetClassName = "top-1 bottom-0 right-0",
}: CustomScrollAreaProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startScrollTop: number;
  } | null>(null);

  const [metrics, setMetrics] = useState<ScrollMetrics>({
    visible: false,
    thumbHeight: 0,
    thumbTop: 0,
  });

  const updateMetrics = useCallback(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollEl;
    const maxScrollTop = scrollHeight - clientHeight;

    if (maxScrollTop <= 1 || clientHeight <= 0) {
      setMetrics((prev) =>
        prev.visible ? { visible: false, thumbHeight: 0, thumbTop: 0 } : prev,
      );
      return;
    }

    const trackHeight =
      trackRef.current?.getBoundingClientRect().height || clientHeight;
    if (trackHeight <= 0) return;

    const rawThumbHeight = (clientHeight / scrollHeight) * trackHeight;
    const thumbHeight = Math.min(
      trackHeight,
      Math.max(MIN_THUMB_HEIGHT, rawThumbHeight),
    );
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const isAtTop = scrollTop <= 0.5;
    const isAtBottom = maxScrollTop - scrollTop <= 0.5;
    const ratio = isAtTop
      ? 0
      : isAtBottom
        ? 1
        : Math.min(1, Math.max(0, scrollTop / maxScrollTop));
    const thumbTop = ratio * maxThumbTop;

    setMetrics((prev) => {
      const exactEdgeChanged =
        (thumbTop === 0 && prev.thumbTop !== 0) ||
        (thumbTop === maxThumbTop && prev.thumbTop !== maxThumbTop);
      if (
        prev.visible &&
        !exactEdgeChanged &&
        Math.abs(prev.thumbHeight - thumbHeight) < 0.5 &&
        Math.abs(prev.thumbTop - thumbTop) < 0.5
      ) {
        return prev;
      }
      return { visible: true, thumbHeight, thumbTop };
    });
  }, []);

  useEffect(() => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    const rafId = window.requestAnimationFrame(updateMetrics);

    const observer = new ResizeObserver(() => {
      updateMetrics();
    });
    observer.observe(scrollEl);
    if (contentRef.current) {
      observer.observe(contentRef.current);
    }
    if (trackRef.current) {
      observer.observe(trackRef.current);
    }

    window.addEventListener("resize", updateMetrics);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener("resize", updateMetrics);
    };
  }, [updateMetrics]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!metrics.visible) return;
    const scrollEl = scrollRef.current;
    const trackEl = trackRef.current;
    if (!scrollEl || !trackEl) return;

    e.stopPropagation();
    const trackRect = trackEl.getBoundingClientRect();
    const clickY = e.clientY - trackRect.top;
    const trackHeight = trackRect.height;
    const maxThumbTop = Math.max(1, trackHeight - metrics.thumbHeight);
    const targetThumbTop = Math.min(
      maxThumbTop,
      Math.max(0, clickY - metrics.thumbHeight / 2),
    );
    const maxScrollTop = scrollEl.scrollHeight - scrollEl.clientHeight;
    scrollEl.scrollTop = (targetThumbTop / maxThumbTop) * maxScrollTop;
  };

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const scrollEl = scrollRef.current;
    if (!scrollEl) return;

    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: scrollEl.scrollTop,
    };
  };

  const handleThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const scrollEl = scrollRef.current;
    const trackEl = trackRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !scrollEl || !trackEl) {
      return;
    }

    const maxScrollTop = scrollEl.scrollHeight - scrollEl.clientHeight;
    const trackHeight = trackEl.getBoundingClientRect().height;
    const maxThumbTop = Math.max(1, trackHeight - metrics.thumbHeight);
    const deltaY = e.clientY - drag.startY;
    scrollEl.scrollTop =
      drag.startScrollTop + (deltaY / maxThumbTop) * maxScrollTop;
  };

  const handleThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  return (
    <div className={`relative ${className}`}>
      <div
        ref={scrollRef}
        onScroll={updateMetrics}
        className={`overflow-y-auto no-scrollbar ${scrollClassName}`}
      >
        <div ref={contentRef} className={contentClassName}>
          {children}
        </div>
      </div>

      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        onClick={(e) => e.stopPropagation()}
        aria-hidden="true"
        className={`absolute ${trackInsetClassName} w-3 flex justify-end transition-opacity duration-150 ${
          metrics.visible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div
          onPointerDown={handleThumbPointerDown}
          onPointerMove={handleThumbPointerMove}
          onPointerUp={handleThumbPointerUp}
          onPointerCancel={handleThumbPointerUp}
          style={{
            height: `${metrics.thumbHeight}px`,
            transform: `translateY(${metrics.thumbTop}px)`,
          }}
          className="w-[6px] rounded-full bg-scrollbar-thumb touch-none cursor-pointer"
        />
      </div>
    </div>
  );
}

interface CustomScrollTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  wrapperClassName?: string;
  trackInsetClassName?: string;
}

export function CustomScrollTextarea({
  wrapperClassName = "",
  trackInsetClassName = "top-1 bottom-0 right-0",
  className = "",
  onScroll,
  value,
  ...rest
}: CustomScrollTextareaProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startY: number;
    startScrollTop: number;
  } | null>(null);

  const [metrics, setMetrics] = useState<ScrollMetrics>({
    visible: false,
    thumbHeight: 0,
    thumbTop: 0,
  });

  const updateMetrics = useCallback(() => {
    const scrollEl = textareaRef.current;
    if (!scrollEl) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollEl;
    const maxScrollTop = scrollHeight - clientHeight;

    if (maxScrollTop <= 1 || clientHeight <= 0) {
      setMetrics((prev) =>
        prev.visible ? { visible: false, thumbHeight: 0, thumbTop: 0 } : prev,
      );
      return;
    }

    const trackHeight =
      trackRef.current?.getBoundingClientRect().height || clientHeight;
    if (trackHeight <= 0) return;

    const rawThumbHeight = (clientHeight / scrollHeight) * trackHeight;
    const thumbHeight = Math.min(
      trackHeight,
      Math.max(MIN_THUMB_HEIGHT, rawThumbHeight),
    );
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const isAtTop = scrollTop <= 0.5;
    const isAtBottom = maxScrollTop - scrollTop <= 0.5;
    const ratio = isAtTop
      ? 0
      : isAtBottom
        ? 1
        : Math.min(1, Math.max(0, scrollTop / maxScrollTop));
    const thumbTop = ratio * maxThumbTop;

    setMetrics((prev) => {
      const exactEdgeChanged =
        (thumbTop === 0 && prev.thumbTop !== 0) ||
        (thumbTop === maxThumbTop && prev.thumbTop !== maxThumbTop);
      if (
        prev.visible &&
        !exactEdgeChanged &&
        Math.abs(prev.thumbHeight - thumbHeight) < 0.5 &&
        Math.abs(prev.thumbTop - thumbTop) < 0.5
      ) {
        return prev;
      }
      return { visible: true, thumbHeight, thumbTop };
    });
  }, []);

  useEffect(() => {
    const scrollEl = textareaRef.current;
    if (!scrollEl) return;

    const rafId = window.requestAnimationFrame(updateMetrics);

    const observer = new ResizeObserver(() => {
      updateMetrics();
    });
    observer.observe(scrollEl);
    if (trackRef.current) {
      observer.observe(trackRef.current);
    }

    window.addEventListener("resize", updateMetrics);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener("resize", updateMetrics);
    };
  }, [updateMetrics]);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(updateMetrics);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, updateMetrics]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!metrics.visible) return;
    const scrollEl = textareaRef.current;
    const trackEl = trackRef.current;
    if (!scrollEl || !trackEl) return;

    e.stopPropagation();
    const trackRect = trackEl.getBoundingClientRect();
    const clickY = e.clientY - trackRect.top;
    const trackHeight = trackRect.height;
    const maxThumbTop = Math.max(1, trackHeight - metrics.thumbHeight);
    const targetThumbTop = Math.min(
      maxThumbTop,
      Math.max(0, clickY - metrics.thumbHeight / 2),
    );
    const maxScrollTop = scrollEl.scrollHeight - scrollEl.clientHeight;
    scrollEl.scrollTop = (targetThumbTop / maxThumbTop) * maxScrollTop;
  };

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const scrollEl = textareaRef.current;
    if (!scrollEl) return;

    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startScrollTop: scrollEl.scrollTop,
    };
  };

  const handleThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const scrollEl = textareaRef.current;
    const trackEl = trackRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !scrollEl || !trackEl) {
      return;
    }

    const maxScrollTop = scrollEl.scrollHeight - scrollEl.clientHeight;
    const trackHeight = trackEl.getBoundingClientRect().height;
    const maxThumbTop = Math.max(1, trackHeight - metrics.thumbHeight);
    const deltaY = e.clientY - drag.startY;
    scrollEl.scrollTop =
      drag.startScrollTop + (deltaY / maxThumbTop) * maxScrollTop;
  };

  const handleThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current?.pointerId === e.pointerId) {
      dragStateRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  return (
    <div className={`relative ${wrapperClassName}`}>
      <textarea
        ref={textareaRef}
        value={value}
        onScroll={(e) => {
          updateMetrics();
          onScroll?.(e);
        }}
        className={`no-scrollbar ${className}`}
        {...rest}
      />

      <div
        ref={trackRef}
        onPointerDown={handleTrackPointerDown}
        onClick={(e) => e.stopPropagation()}
        aria-hidden="true"
        className={`absolute ${trackInsetClassName} w-3 flex justify-end transition-opacity duration-150 ${
          metrics.visible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div
          onPointerDown={handleThumbPointerDown}
          onPointerMove={handleThumbPointerMove}
          onPointerUp={handleThumbPointerUp}
          onPointerCancel={handleThumbPointerUp}
          style={{
            height: `${metrics.thumbHeight}px`,
            transform: `translateY(${metrics.thumbTop}px)`,
          }}
          className="w-[6px] rounded-full bg-scrollbar-thumb touch-none cursor-pointer"
        />
      </div>
    </div>
  );
}
