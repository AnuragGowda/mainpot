"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** `quiet` is read out but not shown, for what the screen already shows. */
export type ToastType = "success" | "error" | "info" | "quiet";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  inlineTarget?: HTMLElement;
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return context;
}

const TOAST_DURATION_MS = 3000;
/** Long enough to read what went wrong and what to do. */
const ERROR_DURATION_MS = 6000;

const SlotContext = createContext<{ pill: ReactNode; hold: () => () => void }>({ pill: null, hold: () => () => undefined });

/** Where a screen shows the message: in flow above its bottom bar, so it covers nothing. */
export function ToastSlot() {
  const { pill, hold } = useContext(SlotContext);
  useLayoutEffect(hold, [hold]);
  return <div role="status" className="break-words not-empty:mb-2">{pill}</div>;
}

function ToastPill({ item }: { item: ToastItem }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      className={[
        "app-toast flex min-h-[50px] items-center rounded-xl bg-gray-950 px-4 py-2 text-white",
        "transition-all duration-150",
        visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
      ].join(" ")}
    >
      <span>{item.message}</span>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<ToastItem | null>(null);
  const [announcement, setAnnouncement] = useState<ToastItem | null>(null);
  const lastAnnouncement = useRef<{ message: string; time: number } | null>(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(null), notice.type === "error" ? ERROR_DURATION_MS : TOAST_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!announcement) return;
    const timeout = window.setTimeout(() => setAnnouncement(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [announcement]);

  const [slots, setSlots] = useState(0);
  const hold = useCallback(() => {
    setSlots((count) => count + 1);
    return () => setSlots((count) => count - 1);
  }, []);

  const toast = useCallback((message: string, type: ToastType = "info") => {
    nextId.current += 1;
    // A modal sheet covers everything outside it, so an error goes inside.
    const sheet = type === "error" ? [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) : undefined;
    const item = { id: nextId.current, message, type, inlineTarget: sheet };
    if (type === "quiet") {
      const now = performance.now();
      const previous = lastAnnouncement.current;
      if (previous?.message !== message || now - previous.time >= TOAST_DURATION_MS) {
        lastAnnouncement.current = { message, time: now };
        setAnnouncement(item);
      }
      return;
    }

    setNotice((current) => current?.type === "error" && type !== "error" ? current : item);
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ toast }), [toast]);

  const inlineTarget = notice?.inlineTarget;

  const pill = notice && !inlineTarget ? <ToastPill key={notice.id} item={notice} /> : null;

  return (
    <ToastContext.Provider value={value}>
      <SlotContext.Provider value={{ pill, hold }}>{children}</SlotContext.Provider>
      {/* For a screen with no slot of its own. */}
      <div role="status" className="pointer-events-none fixed inset-x-5 bottom-[calc(9rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-[25.5rem] break-words">
        {slots ? null : pill}
      </div>
      {notice && inlineTarget ? createPortal(
        <div role={notice.type === "error" ? "alert" : undefined} className="sticky bottom-2 mt-3 break-words">
          <ToastPill key={notice.id} item={notice} />
        </div>,
        inlineTarget,
      ) : null}
      <div role="status" className="sr-only">
        {announcement ? <span key={announcement.id}>{announcement.message}</span> : null}
      </div>
    </ToastContext.Provider>
  );
}
