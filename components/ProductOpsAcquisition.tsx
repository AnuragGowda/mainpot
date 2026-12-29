"use client";

import { useEffect, useRef } from "react";
import { productOpsEnabled, trackProductOpsEvent } from "@/lib/product-ops";
import { classifyReferrerSource } from "@/lib/referrer-source";

const key = "mainpot_product_ops_acquisition_recorded";

export default function ProductOpsAcquisition() {
  const submitting = useRef(false);

  useEffect(() => {
    if (!productOpsEnabled() || submitting.current) return;
    try {
      if (window.localStorage.getItem(key)) return;
    } catch {
      // Storage may be unavailable; the relay still safely uses an ephemeral actor.
    }

    submitting.current = true;
    void trackProductOpsEvent("acquisition.referrer_attributed", {
      source: classifyReferrerSource(window.location.search, document.referrer),
    })
      .then((accepted) => {
        if (!accepted) return;
        try {
          window.localStorage.setItem(key, "1");
        } catch {
          // A later page visit may retry if persistent storage is unavailable.
        }
      })
      .finally(() => { submitting.current = false; });
  }, []);
  return null;
}
