"use client";

import { useEffect, useId, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Info, QrCode, X } from "lucide-react";
import type { Game, GameStatus } from "@/lib/types";
import Badge from "@/components/ui/Badge";
import { formatCurrency } from "@/lib/format";
import { withTimeout } from "@/lib/request-timeout";
import ConfirmButton from "./ConfirmButton";
import FriendInviteList from "./FriendInviteList";
import Button from "@/components/ui/Button";

export interface GameHeaderProps {
  game: Game;
  verifiedPot: number;
  pendingPot: number;
  playerCount: number;
  isLocalMode: boolean;
  isHost: boolean;
  onEndGame: () => void;
  ending: boolean;
  pendingApprovalCount?: number;
  earlyRequestCount?: number;
  onReview?: () => void;
  onAddLocalPlayer?: () => void;
}

const statusMeta: Record<GameStatus, { label: string; variant: "green" | "amber" | "gray" }> = {
  active: { label: "Active", variant: "green" },
  settling: { label: "Settling", variant: "amber" },
  ended: { label: "Ended", variant: "gray" },
};

async function copyInviteText(text: string, dialog: HTMLDialogElement) {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await withTimeout(navigator.clipboard.writeText(text), "Clipboard timed out", 1_000);
      return;
    } catch {
      // Use a selection inside the modal when the Clipboard API is unavailable.
    }
  }
  if (!dialog.open) return;
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.tabIndex = -1;
  field.className = "fixed top-0 left-0 h-px w-px opacity-0";
  dialog.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    field.setSelectionRange(0, text.length);
    if (!document.execCommand("copy")) throw new Error("Copy failed");
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

export default function GameHeader({
  game,
  verifiedPot,
  pendingPot,
  playerCount,
  isLocalMode,
  isHost,
  onEndGame,
  ending,
  pendingApprovalCount = 0,
  earlyRequestCount = 0,
  onReview,
  onAddLocalPlayer,
}: GameHeaderProps) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteNotice, setInviteNotice] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const inviteDialogRef = useRef<HTMLDialogElement>(null);
  const inviteTriggerRef = useRef<HTMLButtonElement>(null);
  const afterInviteClose = useRef<(() => void) | null>(null);
  const inviteTitleId = useId();

  useEffect(() => {
    setInviteUrl(`${window.location.origin}/game/${game.code}`);
  }, [game.code]);

  useEffect(() => {
    const dialog = inviteDialogRef.current;
    if (!inviteOpen || !dialog) return;
    const previousOverflow = document.body.style.overflow;
    const trigger = inviteTriggerRef.current;
    document.body.style.overflow = "hidden";
    dialog.showModal();

    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      const nextAction = afterInviteClose.current;
      afterInviteClose.current = null;
      if (nextAction) nextAction();
      else trigger?.focus();
    };
  }, [inviteOpen]);

  async function handleCopy() {
    const dialog = inviteDialogRef.current;
    if (!dialog) return;
    try {
      await copyInviteText(game.code, dialog);
      setInviteNotice("Room code copied.");
    } catch {
      setInviteNotice("Couldn't copy the room code.");
    }
  }

  async function handleShare() {
    const url = inviteUrl || `${window.location.origin}/game/${game.code}`;
    const text = `Join ${game.name} on Mainpot. Room code: ${game.code}`;

    if (navigator.share) {
      try {
        await navigator.share({ title: game.name, text, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }

    const dialog = inviteDialogRef.current;
    if (!dialog) return;
    try {
      await copyInviteText(url, dialog);
      setInviteNotice("Invite link copied.");
    } catch {
      setInviteNotice("Couldn't copy the invite link.");
    }
  }

  const status = statusMeta[game.status];
  const reviewLabel = pendingApprovalCount > 0
    ? `Review ${pendingApprovalCount} pending ${pendingApprovalCount === 1 ? "entry" : "entries"}`
    : `Review ${earlyRequestCount} early cash-out${earlyRequestCount === 1 ? "" : "s"}`;
  const needsReview = isHost && (pendingApprovalCount > 0 || earlyRequestCount > 0);

  return (
    <header className="pt-5 md:pt-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 id="active-table-heading" tabIndex={-1} className="min-w-0 wrap-anywhere rounded-sm text-2xl font-semibold tracking-tight text-gray-900 focus-visible:outline-2 focus-visible:outline-offset-2">
              {game.name}
            </h1>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <p className="mt-1 wrap-anywhere text-sm text-gray-500">
            Hosted by {game.host_name}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:shrink-0" role="group" aria-label="Table controls">
          <Button
            ref={inviteTriggerRef}
            type="button"
            variant={needsReview ? "ghost" : "secondary"}
            size="sm"
            onClick={() => {
              setInviteNotice("");
              setInviteOpen(true);
            }}
            aria-label={isLocalMode ? undefined : "Invite players"}
            aria-haspopup="dialog"
            className={isLocalMode ? "h-auto min-h-11 max-w-full py-2" : undefined}
            leftIcon={isLocalMode ? <Info aria-hidden size={18} className="shrink-0" /> : <QrCode aria-hidden size={18} />}
          >
            {isLocalMode ? "On this device" : "Invite"}
          </Button>
          {isHost && pendingApprovalCount > 0 ? (
            <Button variant="ghost" size="sm" onClick={onReview} aria-describedby="end-game-blocked">
              End game
            </Button>
          ) : isHost ? (
            <ConfirmButton
              variant="ghost"
              size="sm"
              confirmationTitle="End the game?"
              confirmationDescription="This stops new buy-ins and moves everyone to cash-out entry."
              confirmLabel="Start cash-outs"
              onConfirm={onEndGame}
              loading={ending}
              className="shrink-0 text-gray-600"
            >
              End game
            </ConfirmButton>
          ) : null}
        </div>
      </div>

      {needsReview ? (
        <div className="mt-4">
          <Button onClick={onReview} className="h-auto min-h-11 max-w-full py-2 text-left">
            {reviewLabel}
          </Button>
          {pendingApprovalCount > 0 ? (
            <span id="end-game-blocked" className="sr-only">Review pending buy-ins before ending the game.</span>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-px overflow-hidden rounded-xl border border-gray-200 bg-gray-200">
        <div className="min-w-0 max-w-full flex-[1_1_max-content] bg-white px-[clamp(12px,3vw,20px)] py-3">
          <p className="text-xs font-medium uppercase tracking-widest text-gray-500">
            Buy-in
          </p>
          <p className="mt-1 whitespace-nowrap text-sm font-semibold tabular-nums text-gray-900 min-[360px]:text-base">
            {formatCurrency(game.buy_in_amount)}
          </p>
        </div>
        <div className="min-w-0 max-w-full flex-[1_1_max-content] bg-white px-[clamp(12px,3vw,20px)] py-3">
          <p className="text-xs font-medium uppercase tracking-widest text-gray-500">
            Pot
          </p>
          <p className="mt-1 whitespace-nowrap text-sm font-semibold tabular-nums text-gray-950 min-[360px]:text-base">
            {formatCurrency(verifiedPot)}
          </p>
          {pendingPot > 0 ? (
            <p className="mt-0.5 text-xs font-medium tabular-nums text-amber-800">
              <span className="whitespace-nowrap">+{formatCurrency(pendingPot)}</span> pending
            </p>
          ) : null}
        </div>
        <div className="min-w-0 max-w-full flex-[1_1_max-content] bg-white px-[clamp(12px,3vw,20px)] py-3">
          <p className="text-xs font-medium uppercase tracking-widest text-gray-500">
            Players
          </p>
          <p className="mt-1 text-sm font-semibold tabular-nums text-gray-900 min-[360px]:text-base">{playerCount}</p>
        </div>
      </div>

      {isLocalMode ? (
        <div className="mt-4 flex items-center gap-2 text-xs text-amber-900">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          Saved on this device · live sync is off
        </div>
      ) : null}

      {inviteOpen ? (
        <dialog
          ref={inviteDialogRef}
          aria-labelledby={inviteTitleId}
          onCancel={(event) => {
            event.preventDefault();
            setInviteOpen(false);
          }}
          onMouseDown={(event) => {
            if (event.target !== event.currentTarget) return;
            const bounds = event.currentTarget.getBoundingClientRect();
            if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
              setInviteOpen(false);
            }
          }}
          onKeyDown={(event) => {
            if (event.key !== "Tab") return;
            const focusable = event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]");
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (document.activeElement === (event.shiftKey ? first : last)) {
              event.preventDefault();
              (event.shiftKey ? last : first)?.focus();
            }
          }}
          className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-dvh w-full max-w-none overflow-y-auto overscroll-contain rounded-t-2xl border border-gray-200 bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-gray-950 shadow-xl backdrop:bg-gray-950/45 sm:inset-0 sm:m-auto sm:max-h-[calc(100dvh-2rem)] sm:max-w-md sm:rounded-2xl sm:p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id={inviteTitleId} className="min-w-0 wrap-anywhere text-xl font-semibold tracking-tight">
              {isLocalMode ? "This table stays in this browser" : "Invite players"}
            </h2>
            <button
              type="button"
              aria-label={isLocalMode ? "Close table details" : "Close invite"}
              autoFocus
              onClick={() => setInviteOpen(false)}
              className="grid size-[44px] shrink-0 place-items-center rounded-lg text-gray-600 transition hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950"
            >
              <X aria-hidden size={18} />
            </button>
          </div>

          {isLocalMode ? (
            <div className="mt-3 space-y-4 text-sm leading-6 text-gray-800">
              <p>Player seats and the ledger are saved here. Use this device to play.</p>
              {isHost && onAddLocalPlayer ? (
                <Button className="h-auto min-h-11 py-2" onClick={() => {
                  afterInviteClose.current = onAddLocalPlayer;
                  setInviteOpen(false);
                }}>Add player</Button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="mx-auto w-fit max-w-full bg-white">
                {inviteUrl ? (
                  <QRCodeSVG
                    value={inviteUrl}
                    title={`QR code for room ${game.code}`}
                    size={196}
                    className="h-auto max-w-full"
                    level="M"
                    marginSize={4}
                    bgColor="#ffffff"
                    fgColor="#111512"
                  />
                ) : (
                  <div className="h-[196px] w-[196px] animate-pulse rounded-lg bg-gray-100" />
                )}
              </div>

              <dl className="text-center">
                <dt className="text-sm text-gray-600">Room code</dt>
                <dd className="mt-1 font-mono text-xl font-semibold tracking-wider text-gray-950">{game.code}</dd>
              </dl>

              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={handleCopy} className="h-auto min-h-11 flex-[1_0_auto] px-2 py-2">Copy code</Button>
                <Button onClick={handleShare} className="h-auto min-h-11 flex-[1_0_auto] px-2 py-2">Share invite</Button>
              </div>
              <p role="status" className="text-center text-sm text-gray-600 not-empty:mt-2">{inviteNotice}</p>
              <FriendInviteList gameId={game.id} isHost={isHost} />
            </>
          )}
        </dialog>
      ) : null}
    </header>
  );
}
