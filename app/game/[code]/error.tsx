"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import PlainScreen from "@/components/PlainScreen";
import styles from "@/components/public-paper.module.css";
import { classifyProductOpsFailure, trackProductOpsEvent } from "@/lib/product-ops";
import { isSupabaseConfigured } from "@/lib/supabase";
import { roomErrorSupportCode } from "@/lib/room-error";

export default function GameRoomErrorBoundary({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const { code } = useParams<{ code: string }>();
  useEffect(() => {
    trackProductOpsEvent("game.room_load_failed", {
      reason: classifyProductOpsFailure(error),
      storage_mode: isSupabaseConfigured ? "supabase" : "local_storage",
    });
  }, [error]);

  return (
    <PlainScreen title="The game could not load" pose="worry" actions={<>
      <button type="button" className={styles.primary} onClick={retry}>Try again</button>
      {/* A full page load: it drops an out-of-date copy of the app, which trying again cannot. */}
      <div className={`${styles.links} w-full justify-center`}>
        <a href={`/recover.html?game=${encodeURIComponent(code)}`}>Still not working? Update the app</a>
      </div>
      <p className="w-full text-sm text-gray-600">Support code: {roomErrorSupportCode(error, process.env.NEXT_PUBLIC_APP_VERSION ?? "unknown")}</p>
    </>}>
      <p>Your game is still saved.</p>
    </PlainScreen>
  );
}
