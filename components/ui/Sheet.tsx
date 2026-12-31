"use client";

import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

const FOCUSABLE = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary";
const DRAG_TO_CLOSE = 90;

/**
 * A modal sheet: at the bottom of a phone, in the middle of a wider window. Closes on Close, Escape, a tap
 * outside or, on a phone, a downward drag, then returns focus.
 */
export default function Sheet({ title, onClose, busy = false, describedBy, children }: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  /** Makes it a question that must be answered: the id of the text that explains it. */
  describedBy?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dragFrom = useRef<number | null>(null);
  const titleId = useId();

  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element?.showModal();
    element?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
      // The next sheet may already hold focus, and the opener may be gone.
      if (previousFocus?.isConnected) previousFocus.focus();
      else document.getElementById("active-table-heading")?.focus();
    };
  }, []);

  // A keyboard covers the foot of the window without making it shorter: a sheet being searched sits above it.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const element = dialog.current;
      const field = element?.querySelector("[data-keyboard-top]");
      if (!element || !field) return;
      const covered = viewport.scale === 1 ? window.innerHeight - viewport.height - viewport.offsetTop : 0;
      element.style.bottom = covered > 1 ? `${covered}px` : "";
      element.style.maxHeight = covered > 1 ? `${viewport.height - 8}px` : "";
      if (covered > 1 && field.contains(document.activeElement)) field.scrollIntoView({ block: "start" });
    };
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => { viewport.removeEventListener("resize", fit); viewport.removeEventListener("scroll", fit); };
  }, []);

  const close = () => { if (!busy) onClose(); };

  function drag(event: PointerEvent<HTMLDivElement>) {
    if (dragFrom.current === null || !dialog.current) return;
    dialog.current.style.transform = `translateY(${Math.max(0, event.clientY - dragFrom.current)}px)`;
  }

  function drop(event: PointerEvent<HTMLDivElement>) {
    if (dragFrom.current === null || !dialog.current) return;
    const distance = event.clientY - dragFrom.current;
    dragFrom.current = null;
    dialog.current.style.transform = "";
    if (distance > DRAG_TO_CLOSE) close();
  }

  return createPortal(
    <dialog
      ref={dialog}
      role={describedBy ? "alertdialog" : undefined}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(event) => { event.preventDefault(); close(); }}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right) close();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const focusable = event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE);
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (document.activeElement === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }}
      className="fixed inset-x-0 top-auto bottom-0 mx-auto my-0 max-h-[calc(100dvh-1rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[18px] bg-white px-[20px] pb-[calc(1.375rem+env(safe-area-inset-bottom))] text-gray-950 wrap-anywhere backdrop:bg-gray-950/40 md:bottom-0 md:top-0 md:my-auto md:h-fit md:rounded-[18px] md:pb-[1.375rem] [&:has([data-pick-list])]:flex [&:has([data-pick-list])]:flex-col"
    >
      <div
        className="cursor-grab touch-none pt-2.5 md:cursor-auto md:pt-3"
        onPointerDown={(event) => {
          // Only a sheet with a handle, on a phone, is dragged away.
          if ((event.target as HTMLElement).closest("button") || window.matchMedia("(min-width: 48rem)").matches) return;
          dragFrom.current = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={drag}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <div aria-hidden="true" className="mx-auto mb-2.5 h-[5px] w-10 rounded-full bg-gray-300 md:hidden" />
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h2 id={titleId} className="app-display-title min-w-0 text-[1.4375rem]">{title}</h2>
          <button type="button" onClick={close} disabled={busy} className="min-h-11 shrink-0 rounded-lg px-2 -mr-2 font-semibold text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
            Close
          </button>
        </div>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}
