"use client";

import { useEffect, type ReactNode } from "react";
import PwaRegistration from "@/components/PwaRegistration";
import ProductOpsAcquisition from "@/components/ProductOpsAcquisition";
import { ToastProvider } from "@/components/ui/Toast";
import ViewportFocus from "@/components/ui/ViewportFocus";
import { inAndroidApp } from "@/lib/android-app";

export default function Providers({ children }: { children: ReactNode }) {
  // Recorded on the first page, before any link drops the app’s marker.
  useEffect(() => { inAndroidApp(); }, []);
  return (
    <ToastProvider>
      <ViewportFocus />
      <PwaRegistration />
      <ProductOpsAcquisition />
      {children}
    </ToastProvider>
  );
}
