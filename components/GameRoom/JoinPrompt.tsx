"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { joinGame } from "@/lib/data";
import { getCurrentUserId } from "@/lib/auth-client";
import { getAccountName } from "@/lib/friends";
import { getPlayerName, setAskingToJoin, setPlayerName } from "@/lib/session";
import { markPostGameEntry } from "@/lib/push-client";
import { formatMoney } from "@/lib/format";
import type { Game } from "@/lib/types";
import { PLAYER_NAME_MAX_LENGTH, validatePlayerName } from "@/lib/name-validation";

export interface JoinPromptProps {
  game: Pick<Game, "code" | "name" | "host_name" | "buy_in_amount">;
  playerCount: number;
  onJoined: (gameId: string) => Promise<void>;
}

export default function JoinPrompt({
  game,
  playerCount,
  onJoined,
}: JoinPromptProps) {
  const { toast } = useToast();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const joining = useRef(false);
  const nameEdited = useRef(false);

  useEffect(() => {
    // Someone quick can type before this runs; what they typed stays.
    const used = getPlayerName();
    if (used) {
      if (!nameEdited.current) setName(used);
      return;
    }
    void getAccountName().then((accountName) => {
      if (accountName && !nameEdited.current) setName(accountName);
    }).catch(() => undefined);
  }, []);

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
      setAskingToJoin(result.playerId, requestOpeningBuyIn);
      try {
        await onJoined(result.gameId);
        // Someone who asked for chips is not in yet; the waiting screen says so.
        if (!requestOpeningBuyIn) toast("Joined!", "success");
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
    <main id="main-content" tabIndex={-1} className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5 wrap-anywhere focus:outline-none">
      <header className="flex flex-wrap items-start justify-end gap-x-3 pt-4">
        <div className="min-w-0 flex-[1_1_7em]">
          <h1 id="active-table-heading" className="app-display-title text-[1.75rem]">Join <bdi>{game.name}</bdi></h1>
          <p className="text-gray-600"><bdi>{game.host_name}</bdi> is hosting, {playerCount} {playerCount === 1 ? "player" : "players"}</p>
        </div>
        <Link href="/" className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-2 -mr-2 font-semibold text-gray-600">Cancel</Link>
      </header>
      <form noValidate className="flex flex-1 flex-col" onSubmit={(event) => { event.preventDefault(); void handleJoin(true); }}>
        <div className="mt-5 space-y-4">
          <Input
            id="join-prompt-name"
            ref={nameInputRef}
            label="Your name"
            value={name}
            onChange={(event) => { nameEdited.current = true; setName(event.target.value); }}
            autoComplete="name"
            className="h-[54px]!"
            maxLength={PLAYER_NAME_MAX_LENGTH}
            error={error ?? undefined}
          />
          <p className="text-gray-600">Buy-in is {formatMoney(game.buy_in_amount)}. <bdi>{game.host_name}</bdi> approves it on their phone.</p>
        </div>
        <div data-focus-obstacle="bottom" className="sticky bottom-0 mt-auto bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button type="submit" fullWidth loading={loading} className="h-auto! min-h-[54px] py-2 tabular-nums">Join for {formatMoney(game.buy_in_amount)}</Button>
          <button type="button" disabled={loading} onClick={() => void handleJoin(false)} className="app-link mt-1 min-h-11 w-full">
            Join without a buy-in
          </button>
        </div>
      </form>
    </main>
  );
}
