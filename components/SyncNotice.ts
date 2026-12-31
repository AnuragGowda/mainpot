"use client";

import { createContext, useContext, type ReactNode } from "react";

/** The room's connection notice, handed down so each screen can put it just above its bottom button. */
export const SyncNotice = createContext<ReactNode>(null);

export const SyncNoticeSlot = () => useContext(SyncNotice);
