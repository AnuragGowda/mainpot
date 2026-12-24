"use client";

import { useEffect } from "react";

// The full-width fixed footer selector also covers existing room and cash-out bars.
const obstacles = "[data-focus-obstacle], main .fixed.inset-x-0.bottom-0.border-t";
const focusGutter = 8;

export default function ViewportFocus() {
  useEffect(() => {
    let frame = 0;

    function revealFocus() {
      cancelAnimationFrame(frame);
      const target = document.activeElement;
      if (!(target instanceof HTMLElement) || !target.closest("main") || target.closest('dialog, [role="dialog"], [role="alertdialog"]')) return;

      frame = requestAnimationFrame(() => {
        // WebKit can finish its own focus scroll after the first layout.
        // Measure the new target once that scroll has had a frame to settle.
        frame = requestAnimationFrame(() => revealTarget(target));
      });
    }

    function revealTarget(target: HTMLElement) {
      if (target !== document.activeElement) return;
      const bounds = target.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;

      let top = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
      let bottom = document.documentElement.clientHeight;
      for (const obstacle of document.querySelectorAll<HTMLElement>(obstacles)) {
        if (obstacle.contains(target)) continue;

        const rect = obstacle.getBoundingClientRect();
        if (!rect.width || !rect.height || rect.right <= bounds.left || rect.left >= bounds.right) continue;

        if (obstacle.dataset.focusObstacle === "top" && rect.top < bottom && rect.bottom > 0) {
          top = Math.max(top, rect.bottom);
        } else if (rect.bottom >= bottom - 1) {
          bottom = Math.min(bottom, rect.top);
        }
      }

      if (bounds.top < top + focusGutter && top > 0) {
        window.scrollBy({ top: bounds.top - top - focusGutter, behavior: "instant" });
      } else if (bounds.bottom > bottom - focusGutter && bottom < document.documentElement.clientHeight) {
        window.scrollBy({ top: bounds.bottom - bottom + focusGutter, behavior: "instant" });
      }
    }

    document.addEventListener("focusin", revealFocus);
    return () => {
      document.removeEventListener("focusin", revealFocus);
      cancelAnimationFrame(frame);
    };
  }, []);

  return null;
}
