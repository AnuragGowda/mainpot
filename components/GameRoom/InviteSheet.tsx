"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { withTimeout } from "@/lib/request-timeout";
import type { Game } from "@/lib/types";
import FriendInviteList from "./FriendInviteList";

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

interface InviteSheetProps {
  game: Game;
  isHost: boolean;
  isLocalMode: boolean;
  onAddByName?: () => void;
  onClose: () => void;
}

export default function InviteSheet({ game, isHost, isLocalMode, onAddByName, onClose }: InviteSheetProps) {
  const [notice, setNotice] = useState("");
  const url = `${window.location.origin}/game/${game.code}`;

  async function copy(text: string, button: HTMLElement, done: string, failed: string) {
    const dialog = button.closest("dialog");
    if (!dialog) return;
    try {
      await copyInviteText(text, dialog);
      setNotice(done);
    } catch {
      setNotice(failed);
    }
  }

  async function share(button: HTMLElement) {
    if (navigator.share) {
      try {
        await navigator.share({ title: game.name, text: `Join ${game.name} on Mainpot. Room code: ${game.code}`, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copy(url, button, "Invite link copied.", "Couldn't copy the invite link.");
  }

  if (isLocalMode) {
    return (
      <Sheet title="This table stays in this browser" onClose={onClose}>
        <p className="mt-2 text-gray-600">Player seats and the ledger are saved here. Use this device to play.</p>
        {onAddByName ? <Button className="mt-4 h-12!" fullWidth onClick={onAddByName}>Add player</Button> : null}
      </Sheet>
    );
  }

  return (
    <Sheet title="Invite players" onClose={onClose}>
      <div className="mx-auto mt-3.5 w-fit">
        <QRCodeSVG value={url} title={`QR code for room ${game.code}`} size={176} level="M" marginSize={2} bgColor="#ffffff" fgColor="#1d1a19" />
      </div>
      <div className="mt-4 mb-2 flex items-center justify-between gap-3 rounded-xl bg-(--ante-soft) py-2 pr-2 pl-4">
        <p className="min-w-0">
          <span className="block text-sm text-gray-600">Or type this code</span>
          <strong className="text-2xl font-bold tracking-[0.12em]">{game.code}</strong>
        </p>
        <Button variant="secondary" className="bg-white!" onClick={(event) => void copy(game.code, event.currentTarget, "Room code copied.", "Couldn't copy the room code.")}>Copy</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" className="flex-1" onClick={(event) => void share(event.currentTarget)}>Share link</Button>
        {onAddByName ? <Button variant="secondary" className="flex-1" onClick={onAddByName}>Add by name</Button> : null}
      </div>
      <p role="status" className="text-center text-sm text-gray-600 not-empty:mt-2">{notice}</p>
      <FriendInviteList gameId={game.id} isHost={isHost} />
    </Sheet>
  );
}
