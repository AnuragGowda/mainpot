"use client";

import { useRef, useState, type FormEvent } from "react";
import Button from "@/components/ui/Button";
import SupportLink from "@/components/SupportLink";
import { useToast } from "@/components/ui/Toast";
import { submitFeedbackComment, submitGameFeedback } from "@/lib/data";
import { SUPPORT_URL } from "@/lib/product";
import { withTimeout } from "@/lib/request-timeout";
import { randomUUID } from "@/lib/session";

const STALLED = "Saving your rating is taking too long, tap a score to try again.";
export const COMMENT_MAX_LENGTH = 500;

interface Rating {
  id: string;
  score?: number;
  /** The optional question has been sent or skipped. */
  answered?: boolean;
}

/** Kept on the device so each game asks, and thanks, only once. */
function readRating(key: string): Rating | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as Rating | null;
  } catch {
    return null;
  }
}

function keepRating(key: string, rating: Rating) {
  try {
    window.localStorage.setItem(key, JSON.stringify(rating));
  } catch {
    // Without storage the card simply asks again next visit.
  }
}

/** The coffee link follows a 5 once the optional question is out of the way. */
export function RatingThanks({ score, supportUrl = SUPPORT_URL }: { score: number; supportUrl?: string | null }) {
  return (
    <p role="status" className="flex flex-wrap items-center justify-between gap-x-3 font-semibold">
      Thanks, that helps.
      {score === 5 ? (
        <SupportLink href={supportUrl} className="inline-flex min-h-11 items-center text-gray-600 underline underline-offset-4">Buy me a coffee</SupportLink>
      ) : null}
    </p>
  );
}

/** A score saved on the first tap and changeable while one optional question shows. */
export default function GameRating({ gameId }: { gameId: string }) {
  const key = `mainpot_game_rating_${gameId}`;
  const { toast } = useToast();
  const [rating, setRating] = useState<Rating | null>(() => (typeof window === "undefined" ? null : readRating(key)));
  // A card answered on an earlier visit stays away.
  const [answeredBefore] = useState(() => Boolean(rating?.answered));
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const ratingId = useRef(rating?.id ?? null);

  function keep(next: Rating) {
    keepRating(key, next);
    setRating(next);
  }

  async function save(work: () => Promise<void>, failed: string) {
    // A ref, so a second tap in the same frame cannot write twice.
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      await work();
    } catch (error) {
      toast(error instanceof Error && error.message === STALLED ? STALLED : failed, "error");
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function saveScore(score: number) {
    if (score === rating?.score) return;
    // One id for every try, so a save that lands late is not stored again.
    const id = (ratingId.current ??= randomUUID());
    keepRating(key, { ...rating, id });
    void save(async () => {
      await withTimeout(submitGameFeedback(gameId, score, id), STALLED);
      keep({ id, score });
    }, "Couldn't save your rating, tap a score to try again.");
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (!rating?.score) return;
    const text = comment.trim();
    void save(async () => {
      if (text) await withTimeout(submitFeedbackComment(rating.id, text), "Saving timed out.");
      keep({ ...rating, answered: true });
    }, "Couldn't send that. Try again or skip.");
  }

  if (answeredBefore) return null;
  const score = rating?.score;
  const question = score && score <= 3 ? "What was hard?" : "Anything you’d change?";
  const scores = (
    <div className="flex flex-wrap gap-1.5 min-[360px]:gap-2" role="group" aria-label="Ease of use score">
      {[1, 2, 3, 4, 5].map((value) => (
        <button key={value} type="button" onClick={() => saveScore(value)} aria-disabled={saving || undefined}
          aria-label={`${value} of 5${value === 1 ? ": hard" : value === 5 ? ": easy" : ""}`} aria-pressed={value === score}
          className="min-h-[50px] min-w-11 flex-1 rounded-[10px] bg-white font-semibold focus-visible:outline-2 focus-visible:outline-(--ante-accent) aria-disabled:cursor-wait aria-disabled:opacity-50 aria-pressed:bg-(--ante-accent) aria-pressed:text-white">
          {value}
        </button>
      ))}
    </div>
  );

  return (
    <section aria-label="Feedback" className="rounded-2xl bg-(--ante-soft) p-4 wrap-break-word">
      {!score ? (
        <>
          <h2 className="font-semibold">How easy was Mainpot tonight?</h2>
          <div className="mt-3">{scores}</div>
          <p className="mt-1.5 flex justify-between text-sm text-gray-600"><span>Hard</span><span>Easy</span></p>
        </>
      ) : rating.answered ? (
        <RatingThanks score={score} />
      ) : (
        <form onSubmit={send}>
          {scores}
          <label className="mt-3 block font-semibold">
            {question}
            <textarea rows={2} maxLength={COMMENT_MAX_LENGTH} placeholder="Optional" value={comment} onChange={(event) => setComment(event.target.value)}
              className="mt-2 block w-full rounded-[10px] border border-(--ante-field-border) bg-white p-3 text-base font-normal" />
          </label>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="secondary" className="bg-white!" onClick={() => keep({ ...rating, answered: true })}>Skip</Button>
            <Button type="submit" loading={saving}>Send</Button>
          </div>
        </form>
      )}
    </section>
  );
}
