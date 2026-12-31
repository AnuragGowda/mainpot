"use client";

import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import PwaRegistration from "@/components/PwaRegistration";
import ProductOpsAcquisition from "@/components/ProductOpsAcquisition";
import { ToastProvider } from "@/components/ui/Toast";
import ViewportFocus from "@/components/ui/ViewportFocus";
import { inAndroidApp } from "@/lib/android-app";
import { visited } from "@/lib/came-from";

export default function Providers({ children }: { children: ReactNode }) {
  // Recorded on the first page, before any link drops the app’s marker.
  useEffect(() => { inAndroidApp(); }, []);
  const pathname = usePathname();
  useEffect(() => visited(pathname), [pathname]);
  return (
    <ToastProvider>
      <ViewportFocus />
      <PwaRegistration />
      <ProductOpsAcquisition />
      {children}
    </ToastProvider>
  );
}
