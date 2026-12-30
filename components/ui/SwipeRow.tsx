"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";

const SWIPE = 90;

/** A row that can be swiped as a shortcut for a control it already shows. */
export default function SwipeRow({ direction, label, onSwipe, disabled = false, className = "", children }: {
  direction: "left" | "right";
  label: string;
  onSwipe: () => void;
  disabled?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const reveal = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  const moved = useRef(false);

  function offset(event: PointerEvent) {
    const dx = event.clientX - (from.current ?? event.clientX);
    return direction === "left" ? Math.min(0, dx) : Math.max(0, dx);
  }
  function place(dx: number) {
    if (content.current) content.current.style.transform = dx ? `translateX(${dx}px)` : "";
    if (reveal.current) reveal.current.style.opacity = dx ? "1" : "0";
  }
  function end(event: PointerEvent) {
    if (from.current === null) return;
    const dx = offset(event);
    from.current = null;
    place(0);
    if (event.type === "pointerup" && Math.abs(dx) > SWIPE) onSwipe();
  }

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <div ref={reveal} aria-hidden="true" className={`absolute inset-0 flex items-center bg-(--ante-accent) px-5 font-semibold text-white opacity-0 ${direction === "left" ? "justify-end" : ""}`}>
        {label}
      </div>
      <div ref={content} className="relative touch-pan-y bg-white select-none"
        onPointerDown={(event) => {
          moved.current = false;
          if (disabled || (event.target as HTMLElement).closest("[data-noswipe], input, a")) return;
          from.current = event.clientX;
        }}
        onPointerMove={(event) => {
          if (from.current === null) return;
          const dx = offset(event);
          if (Math.abs(dx) <= 6) return;
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
          moved.current = true;
          place(dx);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        // A drag must not also count as a tap on the control it started on.
        onClickCapture={(event) => { if (moved.current) { event.preventDefault(); event.stopPropagation(); moved.current = false; } }}
      >
        {children}
      </div>
    </div>
  );
}
