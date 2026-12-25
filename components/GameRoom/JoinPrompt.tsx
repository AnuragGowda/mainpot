"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { joinGame } from "@/lib/data";
import { getCurrentUserId } from "@/lib/auth-client";
import { getPlayerName, setPlayerName } from "@/lib/session";
import { markPostGameEntry } from "@/lib/push-client";
import { formatCurrency } from "@/lib/format";
import type { Game } from "@/lib/types";
import { PLAYER_NAME_MAX_LENGTH, validatePlayerName } from "@/lib/name-validation";

export interface JoinPromptProps {
  game: Pick<Game, "code" | "name" | "host_name" | "buy_in_amount">;
  onJoined: (gameId: string) => Promise<void>;
}

export function JoinTableDetails({ game, id }: { game: JoinPromptProps["game"]; id: string }) {
  return (
    <dl id={id} className="flex flex-wrap gap-x-6 gap-y-1 text-sm leading-5">
      <div className="min-w-0 flex-[1_1_9rem]">
        <dt className="text-gray-600">Host</dt>
        <dd className="font-medium text-gray-950 [overflow-wrap:anywhere]"><bdi>{game.host_name}</bdi></dd>
      </div>
      <div className="max-w-full">
        <dt className="text-gray-600">Opening buy-in</dt>
        <dd className="font-medium text-gray-950 tabular-nums">{formatCurrency(game.buy_in_amount)}</dd>
      </div>
    </dl>
  );
}

export function JoinTableActions({ amount, loading, onJoin }: {
  amount: number;
  loading: boolean;
  onJoin: (requestOpeningBuyIn: boolean) => void;
}) {
  return (
    <div className="space-y-2">
      <Button fullWidth loading={loading} onClick={() => onJoin(false)} className="h-auto! min-h-11 py-2">
        Join without a buy-in
      </Button>
      <div className="space-y-1">
        <Button variant="secondary" fullWidth disabled={loading} onClick={() => onJoin(true)} aria-describedby="join-buy-in-help" className="h-auto! min-h-11 py-2 tabular-nums">
          Join and request {formatCurrency(amount)} buy-in
        </Button>
        <p id="join-buy-in-help" className="text-sm leading-5 text-gray-600">
          Requests are pending host approval.
        </p>
      </div>
      <p className="border-t border-gray-200 pt-2 text-sm leading-5 text-gray-600">
        If the host reserved your seat, use your private link.
      </p>
    </div>
  );
}

export default function JoinPrompt({
  game,
  onJoined,
}: JoinPromptProps) {
  const router = useRouter();
  const { toast } = useToast();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const nameRef = useRef("");
  const joining = useRef(false);

  useEffect(() => {
    const savedName = getPlayerName() ?? "";
    nameRef.current = savedName;
    setName(savedName);
  }, []);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusName = () => nameInputRef.current?.focus();
    const frame = window.requestAnimationFrame(focusName);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (nameRef.current.trim()) setPlayerName(nameRef.current.trim());
        router.push("/join");
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [router]);

  function leaveJoinPrompt() {
    if (name.trim()) setPlayerName(name.trim());
  }

  async function handleJoin(requestOpeningBuyIn: boolean) {
    if (joining.current) return;
    const trimmedName = name.trim();
    const nameError = validatePlayerName(trimmedName, "Enter your name to join.");
    if (nameError) {
      setError(nameError);
      nameInputRef.current?.focus();
      return;
    }

    setError(null);
    joining.current = true;
    setLoading(true);
    try {
      setPlayerName(trimmedName);
      const userId = await getCurrentUserId();
      const result = await joinGame(game.code, trimmedName, userId, { requestOpeningBuyIn });
      markPostGameEntry(game.code);
      try {
        await onJoined(result.gameId);
        toast("Joined!", "success");
      } catch {
        // The database has already committed the seat. Surface recovery rather
        // than falsely telling the player that a retry would join again.
        toast("You joined. Reload this game to finish loading the table.", "success");
        setLoading(false);
      }
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.";
      if (message === "Game not found.") {
        setError("Game not found. Check the code and try again.");
      } else if (message === "This game has already ended.") {
        setError("This game has already ended.");
      } else {
        setError(message);
      }
      setLoading(false);
    } finally {
      joining.current = false;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto overscroll-contain bg-black/40 pt-[env(safe-area-inset-top)] sm:items-center sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-game-title"
        aria-describedby="join-game-details"
        className="max-h-[calc(100dvh-env(safe-area-inset-top))] w-full overflow-y-auto overscroll-contain sm:max-h-[calc(100dvh-2rem)] sm:max-w-sm"
      >
        <Card padding="none" className="w-full space-y-3 rounded-b-none px-[clamp(16px,4.1vw,24px)] pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:rounded-xl sm:py-6">
          <h1
            id="join-game-title"
            className="text-2xl font-semibold tracking-tight text-gray-950 [overflow-wrap:anywhere]"
          >
            <bdi>{game.name}</bdi>
          </h1>
          <JoinTableDetails game={game} id="join-game-details" />
          <div className="space-y-3">
            <Input
              id="join-prompt-name"
              ref={nameInputRef}
              label="Your name"
              value={name}
              onChange={(event) => {
                nameRef.current = event.target.value;
                setName(event.target.value);
              }}
              placeholder="Mike"
              autoComplete="name"
              maxLength={PLAYER_NAME_MAX_LENGTH}
              error={error ?? undefined}
            />
            <JoinTableActions amount={game.buy_in_amount} loading={loading} onJoin={(request) => void handleJoin(request)} />
          </div>
          <nav aria-label="Join options" className="flex flex-wrap items-center gap-x-4 border-t border-gray-200 text-sm">
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="sr-only">Room code</span>
              <span className="font-mono text-gray-600">{game.code}</span>
              <Link
                href="/join"
                onClick={leaveJoinPrompt}
                className="inline-flex min-h-11 items-center rounded-sm font-medium text-gray-700 underline-offset-4 hover:text-gray-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2"
              >
                Change code
              </Link>
            </div>
            <Link
              href={`/signin?next=${encodeURIComponent(`/game/${game.code}`)}`}
              onClick={leaveJoinPrompt}
              className="inline-flex min-h-11 items-center rounded-sm font-medium text-gray-700 underline-offset-4 hover:text-gray-950 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2"
            >
              Sign in to an existing account
            </Link>
          </nav>
        </Card>
      </div>
    </div>
  );
}
