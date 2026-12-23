"use client";

import type { ReactNode } from "react";
import PwaRegistration from "@/components/PwaRegistration";
import ProductOpsAcquisition from "@/components/ProductOpsAcquisition";
import { ToastProvider } from "@/components/ui/Toast";
import ViewportFocus from "@/components/ui/ViewportFocus";

export default function Providers({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <ViewportFocus />
      <PwaRegistration />
      <ProductOpsAcquisition />
      {children}
    </ToastProvider>
  );
}
