"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { submitGameFeedback } from "@/lib/data";
import { withTimeout } from "@/lib/request-timeout";
import { getTabHint, randomUUID, setTabHint } from "@/lib/session";

const STALLED = "Saving your rating is taking too long. Tap a score to try again.";

/** The one-tap rating a seated player sees after a game. */
export default function GameRating({ gameId }: { gameId: string }) {
  const { toast } = useToast();
  const [sent, setSent] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [saving, setSaving] = useState(false);
  const saveStarted = useRef(false);
  const dismissedMeanwhile = useRef(false);
  const ratingId = useRef<string | null>(null);
  const dismissalKey = `ante_game_feedback_dismissed_${gameId}`;

  useEffect(() => {
    setDismissed(getTabHint(dismissalKey) === "true");
  }, [dismissalKey]);

  async function saveScore(score: number) {
    // A ref, so a second tap in the same frame cannot write twice.
    if (saveStarted.current) return;
    saveStarted.current = true;
    setSaving(true);
    // One id for every try, so a save that lands late is not stored again.
    const idKey = `ante_game_rating_id_${gameId}`;
    ratingId.current ??= getTabHint(idKey) ?? randomUUID();
    setTabHint(idKey, ratingId.current);
    try {
      await withTimeout(submitGameFeedback(gameId, score, ratingId.current), STALLED);
      setTabHint(dismissalKey, "true");
      setSent(true);
    } catch (error) {
      saveStarted.current = false;
      if (dismissedMeanwhile.current) return;
      toast(error instanceof Error && error.message === STALLED
        ? STALLED
        : "Couldn't save your rating. Tap a score to try again.", "error");
    } finally {
      setSaving(false);
    }
  }

  function dismiss() {
    dismissedMeanwhile.current = true;
    setTabHint(dismissalKey, "true");
    setDismissed(true);
  }

  if (dismissed) return null;

  return (
    <section aria-label="Feedback" className="mt-5 border-t border-(--ante-border) pt-4 wrap-break-word">
      {sent ? (
        <p role="status" className="flex flex-wrap items-center gap-x-3 font-semibold">
          Thanks!
          <Link href="/feedback" className="inline-flex min-h-11 items-center text-gray-600 underline underline-offset-4">
            Tell us more
          </Link>
        </p>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-semibold">How easy was Mainpot tonight?</h2>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Dismiss feedback prompt"
              className="-mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-2"
            >
              <X aria-hidden size={16} />
            </button>
          </div>
          <p className="text-gray-600">
            <span role="status">{saving ? "Saving your rating…" : ""}</span>
            {saving ? null : "1 is hard, 5 is easy"}
          </p>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Ease of use score">
            {[1, 2, 3, 4, 5].map((score) => (
              <button
                key={score}
                type="button"
                onClick={() => void saveScore(score)}
                aria-disabled={saving || undefined}
                aria-label={`${score} of 5${score === 1 ? ": hard" : score === 5 ? ": easy" : ""}`}
                className="min-h-[50px] min-w-11 flex-1 rounded-lg bg-(--ante-soft) font-semibold hover:bg-gray-200 focus-visible:outline-2 focus-visible:outline-(--ante-accent) aria-disabled:cursor-wait aria-disabled:opacity-50"
              >
                {score}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
