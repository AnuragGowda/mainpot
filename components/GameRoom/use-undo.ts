"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const UNDO_MS = 6000;

export interface Undoable {
  message: string;
  undo: () => void | Promise<void>;
  /** Work held back until the chance to undo has passed. */
  commit?: () => void | Promise<void>;
}

/** Keeps one reversible action on screen; held work runs when it expires or the page is hidden. */
export function useUndo() {
  const [current, setCurrent] = useState<Undoable | null>(null);
  const pending = useRef<Undoable | null>(null);

  const flush = useCallback(async () => {
    const item = pending.current;
    pending.current = null;
    setCurrent(null);
    await item?.commit?.();
  }, []);

  const offer = useCallback((item: Undoable) => {
    void flush();
    pending.current = item;
    setCurrent(item);
  }, [flush]);

  const undo = useCallback(async () => {
    const item = pending.current;
    pending.current = null;
    setCurrent(null);
    await item?.undo();
  }, []);

  useEffect(() => {
    if (!current) return;
    const timer = window.setTimeout(() => void flush(), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [current, flush]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      void flush();
    };
  }, [flush]);

  return { current, offer, undo, flush };
}
