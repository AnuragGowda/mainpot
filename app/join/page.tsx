"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import GameSetupShell from "@/components/GameSetupShell";
import { JoinTableActions, JoinTableDetails } from "@/components/GameRoom/JoinPrompt";
import RoomCodeField from "@/components/RoomCodeField";
import { useToast } from "@/components/ui/Toast";
import { getGame, joinGame, usingLocalStorage } from "@/lib/data";
import { getCurrentUserId } from "@/lib/auth-client";
import { normalizeRoomCode, readRoomCodeEntry } from "@/lib/roomcode";
import { pastedSeatClaimPath } from "@/lib/seat-claim";
import { getPlayerName, setActiveGame, setPlayerName } from "@/lib/session";
import { markPostGameEntry } from "@/lib/push-client";
import { PLAYER_NAME_MAX_LENGTH, validatePlayerName } from "@/lib/name-validation";
import type { Game } from "@/lib/types";

const malformedInviteMessage = "That link has no room code. Paste the full invite link.";

interface FormErrors {
  name?: string;
  code?: string;
}

type JoinPreview = Pick<Game, "code" | "name" | "host_name" | "buy_in_amount" | "status">;

function joinFailureMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Something went wrong. Please try again.";
  if (message === "Game not found.") return "Game not found. Check the code and try again.";
  if (message === "This game has already ended.") return "This game has already ended.";
  return message;
}

export default function JoinGamePage() {
  const router = useRouter();
  const { toast } = useToast();

  const [name, setName] = useState("");
  const [ready, setReady] = useState(false);
  const [code, setCode] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [joinError, setJoinError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<JoinPreview | null>(null);
  const [seatClaimPath, setSeatClaimPath] = useState<string | null>(null);
  const previewTitle = useRef<HTMLHeadingElement>(null);
  const changingCode = useRef(false);
  const [lookupFailures, setLookupFailures] = useState(0);
  const joining = useRef(false);
  const localOnly = usingLocalStorage();

  useEffect(() => {
    setName((current) => current || getPlayerName() || "");
    setReady(true);
  }, []);

  useEffect(() => {
    if (preview) {
      previewTitle.current?.focus();
    } else if (changingCode.current) {
      changingCode.current = false;
      document.getElementById("join-code")?.focus();
    }
  }, [preview]);

  useEffect(() => {
    if (lookupFailures) document.getElementById("join-code")?.focus();
  }, [lookupFailures]);

  function changeCode() {
    changingCode.current = true;
    setJoinError(null);
    setPreview(null);
  }

  function handleCodeChange(value: string) {
    setErrors((current) => ({ ...current, code: undefined }));
    setJoinError(null);
    setPreview(null);
    setSeatClaimPath(null);
    try {
      const claimPath = pastedSeatClaimPath(value, window.location.origin);
      if (claimPath) {
        setSeatClaimPath(claimPath);
        setCode(normalizeRoomCode(claimPath));
        return;
      }
    } catch (err) {
      setCode("");
      setErrors((current) => ({ ...current, code: joinFailureMessage(err) }));
      return;
    }
    const entry = readRoomCodeEntry(value);
    setCode(entry ?? "");
    if (entry === null) setErrors((current) => ({ ...current, code: malformedInviteMessage }));
  }

  function validateDetails() {
    if (!code && errors.code) {
      document.getElementById("join-code")?.focus();
      return null;
    }
    const trimmedName = name.trim();
    const normalizedCode = normalizeRoomCode(code);

    const nextErrors: FormErrors = {};
    nextErrors.name = validatePlayerName(trimmedName) ?? undefined;
    if (!normalizedCode) {
      nextErrors.code = "Enter the six-character code or paste the invite link.";
    }
    setErrors(nextErrors);
    setJoinError(null);
    if (nextErrors.name || nextErrors.code) {
      document.getElementById(nextErrors.name ? "join-name" : "join-code")?.focus();
      return null;
    }
    return { trimmedName, normalizedCode };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || loading || joining.current || preview) return;
    if (seatClaimPath) {
      router.push(seatClaimPath);
      return;
    }
    const details = validateDetails();
    if (!details) return;

    setLoading(true);
    try {
      const game = await getGame(details.normalizedCode);
      if (!game) throw new Error("Game not found.");
      if (game.status !== "active") throw new Error("This game has already ended.");
      setPreview(game);
    } catch (err) {
      setLookupFailures((count) => count + 1);
      setJoinError(joinFailureMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function confirmJoin(requestOpeningBuyIn: boolean) {
    if (joining.current) return;
    const details = validateDetails();
    if (!details || !preview || preview.code !== details.normalizedCode) return;

    joining.current = true;
    setLoading(true);
    try {
      setPlayerName(details.trimmedName);
      const userId = await getCurrentUserId();
      await joinGame(details.normalizedCode, details.trimmedName, userId, { requestOpeningBuyIn });
      setActiveGame(details.normalizedCode);
      markPostGameEntry(details.normalizedCode);
      toast("Joined the game!", "success");
      router.push(`/game/${details.normalizedCode}`);
    } catch (err) {
      setJoinError(joinFailureMessage(err));
      setLoading(false);
      joining.current = false;
    }
  }

  const nameField = (
    <Input
      disabled={!ready || loading}
      id="join-name"
      label="Your name"
      value={name}
      onChange={(event) => { setName(event.target.value); setErrors((current) => ({ ...current, name: undefined })); }}
      required={!seatClaimPath}
      autoComplete="name"
      maxLength={PLAYER_NAME_MAX_LENGTH}
      error={errors.name}
    />
  );
  const errorMessage = joinError ? (
    <p id="join-attempt-error" role="alert" className="text-sm text-red-700">{joinError}</p>
  ) : null;

  const localScope = localOnly ? (
    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-900">
      {preview
        ? "Both options join in this browser only. Other devices won’t sync."
        : "Only tables saved in this browser work here. To join from another device, ask the host for a table with live sync."}
    </p>
  ) : null;

  return (
    <GameSetupShell
      title={preview ? "Confirm your table" : "Join a table"}
      description={preview ? undefined : "Enter your host’s code or paste their invite link."}
    >
      {preview ? (
        <Card padding="none" className="px-[clamp(16px,4.1vw,24px)] py-4 sm:py-6">
          <section aria-label="Confirm table details" className="space-y-3">
            <h2 ref={previewTitle} tabIndex={-1} className="app-display-title scroll-mt-20 text-[1.375rem] leading-[1.15] tracking-[-0.025em] wrap-anywhere focus:outline-none">
              <bdi>{preview.name}</bdi>
            </h2>
            <JoinTableDetails game={preview} id="join-preview-details" />
            {nameField}
            {errorMessage}
            {localScope}
            <JoinTableActions amount={preview.buy_in_amount} loading={loading} onJoin={(request) => void confirmJoin(request)} />
            <div className="flex flex-wrap items-center gap-x-2 border-t border-(--ante-border) text-sm">
              <span className="sr-only">Room code</span>
              <span className="font-mono text-gray-600">{preview.code}</span>
              <Button variant="ghost" className="px-2" disabled={loading} onClick={changeCode}>Change code</Button>
            </div>
          </section>
        </Card>
      ) : (
        <Card padding="none" className="px-[clamp(16px,4.1vw,24px)] py-4 sm:py-6">
          <form
            aria-label="Join a game"
            onSubmit={handleSubmit}
            noValidate
            className="space-y-3"
          >
            {nameField}
            <RoomCodeField
              disabled={!ready || loading}
              id="join-code"
              required
              value={code}
              onChange={(event) => handleCodeChange(event.target.value)}
              error={errors.code}
              aria-describedby={joinError ? "join-attempt-error" : undefined}
            />
            {errorMessage}
            {localScope}
            <Button type="submit" fullWidth loading={loading} disabled={!ready} className="h-auto! min-h-11 py-2">
              {!ready ? "Loading join form…" : seatClaimPath ? "Open private seat link" : "View table details"}
            </Button>
          </form>
        </Card>
      )}
    </GameSetupShell>
  );
}
