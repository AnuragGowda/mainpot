"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

export type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  inlineTarget?: HTMLElement | null;
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType, inlineTarget?: HTMLElement | null) => void;
  clearSuccess: () => void;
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

// The room, stage heading or ledger already shows these changes visually.
const inlineFeedback = new Set([
  "Table updated",
  "Game ended — settling now",
  "Game ended — starting settlement.",
  "Final settlement is ready to review.",
  "Game finalized",
  "Payment marked sent",
  "Payment reopened",
]);

const accentClasses: Record<ToastType, string> = {
  success: "bg-emerald-500",
  error: "bg-red-500",
  info: "bg-gray-400",
};

function ToastPill({ item }: { item: ToastItem }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      className={[
        "flex items-center gap-2.5 rounded-lg bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg",
        "transition-all duration-150",
        visible ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0",
      ].join(" ")}
    >
      <span
        aria-hidden="true"
        className={`h-2 w-2 shrink-0 rounded-full ${accentClasses[item.type]}`}
      />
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
    const timeout = window.setTimeout(() => setNotice(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  useEffect(() => {
    if (!announcement) return;
    const timeout = window.setTimeout(() => setAnnouncement(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timeout);
  }, [announcement]);

  const toast = useCallback((message: string, type: ToastType = "info", inlineTarget?: HTMLElement | null) => {
    nextId.current += 1;
    // A modal sheet covers everything outside it, so an error goes inside.
    const sheet = type === "error" ? [...document.querySelectorAll<HTMLElement>("dialog[open]")].at(-1) : undefined;
    const item = { id: nextId.current, message, type, inlineTarget: inlineTarget ?? sheet };
    if (type !== "error" && inlineFeedback.has(message)) {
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

  const clearSuccess = useCallback(() => {
    setNotice((current) => current?.type === "success" ? null : current);
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ toast, clearSuccess }), [toast, clearSuccess]);

  const inlineTarget = notice?.inlineTarget;

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="status"
        data-focus-obstacle="top"
        className={inlineTarget ? "pointer-events-none fixed" : "app-toast pointer-events-none fixed z-50 break-words"}
      >
        {notice && !inlineTarget ? <ToastPill key={notice.id} item={notice} /> : null}
      </div>
      {notice && inlineTarget ? createPortal(
        <div role={notice.type === "error" ? "alert" : undefined} className={`app-toast mt-3 break-words ${notice.type === "error" ? "sticky bottom-2" : ""}`}>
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
