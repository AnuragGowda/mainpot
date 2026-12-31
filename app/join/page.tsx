"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import AceScene from "@/components/AceScene";
import RoomCodeField from "@/components/RoomCodeField";
import Button from "@/components/ui/Button";
import { openGame, usingLocalStorage } from "@/lib/data";
import { normalizeRoomCode, readRoomCodeEntry } from "@/lib/roomcode";
import { pastedSeatClaimPath } from "@/lib/seat-claim";

const malformedInviteMessage = "That link has no room code. Paste the full invite link.";

function joinFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Something went wrong. Please try again.";
  return message === "Game not found." ? "Game not found. Check the code and try again." : message;
}

/** Finds the table by code or invite link; the table itself asks for a name. */
export default function JoinGamePage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | undefined>();
  const [joinError, setJoinError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [seatClaimPath, setSeatClaimPath] = useState<string | null>(null);

  useEffect(() => setReady(true), []);

  function handleCodeChange(value: string) {
    setCodeError(undefined);
    setJoinError(null);
    setSeatClaimPath(null);
    try {
      const claimPath = pastedSeatClaimPath(value, window.location.origin);
      if (claimPath) {
        setSeatClaimPath(claimPath);
        setCode(normalizeRoomCode(claimPath));
        return;
      }
    } catch (error) {
      setCode("");
      setCodeError(joinFailureMessage(error));
      return;
    }
    const entry = readRoomCodeEntry(value);
    setCode(entry ?? "");
    if (entry === null) setCodeError(malformedInviteMessage);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || loading) return;
    if (seatClaimPath) return router.push(seatClaimPath);
    const normalizedCode = normalizeRoomCode(code);
    if (!normalizedCode) {
      setCodeError((current) => current ?? "Enter the six-character code or paste the invite link.");
      document.getElementById("join-code")?.focus();
      return;
    }

    setLoading(true);
    setJoinError(null);
    try {
      const game = await openGame(normalizedCode);
      if (!game) throw new Error("Game not found.");
      if (game.status !== "active") throw new Error("This game has already ended.");
      router.push(`/game/${normalizedCode}`);
    } catch (error) {
      setJoinError(joinFailureMessage(error));
      setLoading(false);
      document.getElementById("join-code")?.focus();
    }
  }

  return (
    <div className="flex min-h-[calc(100dvh-var(--safe-area-top))] flex-col">
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-md px-5 wrap-anywhere focus:outline-none">
        <header className="flex min-h-[60px] flex-wrap items-center justify-between gap-x-3 pt-2">
          <h1 className="app-display-title text-[1.6875rem]">Join a game</h1>
          <Link href="/" className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-2 -mr-2 font-semibold text-gray-600">Cancel</Link>
        </header>
        <form aria-label="Join a game" onSubmit={handleSubmit} noValidate className="mt-3 space-y-4">
          <RoomCodeField
            disabled={!ready}
            // Stays focusable through a lookup, so focus can return to it on failure.
            readOnly={loading}
            id="join-code"
            required
            value={code}
            onChange={(event) => handleCodeChange(event.target.value)}
            error={codeError}
            aria-describedby={joinError ? "join-attempt-error" : undefined}
          />
          {joinError ? <p id="join-attempt-error" role="alert" className="text-sm text-red-700">{joinError}</p> : null}
          {usingLocalStorage() ? (
            <p className="text-sm text-gray-600">Only tables saved in this browser work here. To join from another device, ask the host for a table with live sync.</p>
          ) : null}
          <Button type="submit" fullWidth loading={loading} disabled={!ready} className="h-auto! min-h-[54px] py-2">
            {!ready ? "Loading join form…" : seatClaimPath ? "Open private seat link" : "Join"}
          </Button>
        </form>
      </main>
      <AceScene pose="stroll" />
    </div>
  );
}
