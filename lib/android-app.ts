"use client";

import { useSyncExternalStore } from "react";

const KEY = "mainpot_android_app";

/**
 * True inside the Android app, where store rules on tips and payments are not settled.
 * The app announces itself on the first page, so the answer is kept for the session.
 */
export function inAndroidApp(): boolean {
  const announced = new URLSearchParams(window.location.search).get("source") === "play"
    || document.referrer.startsWith("android-app://app.mainpot");
  try {
    if (announced) window.sessionStorage.setItem(KEY, "1");
    return announced || window.sessionStorage.getItem(KEY) === "1";
  } catch {
    return announced;
  }
}

const subscribe = () => () => undefined;

/** Assumes the app until the browser has answered, so nothing flashes up inside it. */
export function useInAndroidApp(): boolean {
  return useSyncExternalStore(subscribe, inAndroidApp, () => true);
}
