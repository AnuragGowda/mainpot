"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { withTimeout } from "@/lib/request-timeout";
import type { Game, GameSnapshot } from "@/lib/types";
import AddPlayerList from "./AddPlayerList";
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
  /** Given to a host who can still seat people. */
  adding?: { snapshot: GameSnapshot; onSaved: () => Promise<void> };
  onClose: () => void;
}

export default function InviteSheet({ game, isHost, isLocalMode, adding, onClose }: InviteSheetProps) {
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [open, setOpen] = useState<"add" | "friends" | null>(null);
  const [invited, setInvited] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  const url = `${window.location.origin}/game/${game.code}`;

  async function copy(what: "code" | "link", text: string, button: HTMLElement, done: string, failed: string) {
    const dialog = button.closest("dialog");
    if (!dialog) return;
    try {
      await copyInviteText(text, dialog);
      setNotice(done);
      setCopied(what);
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
    await copy("link", url, button, "Invite link copied.", "Couldn't copy the invite link.");
  }

  const panelButton = (panel: "add" | "friends", label: string) => (
    <Button variant="secondary" className="flex-1 aria-expanded:bg-gray-200" aria-expanded={open === panel}
      onClick={() => setOpen(open === panel ? null : panel)}>
      {label}
    </Button>
  );
  const addList = adding && open === "add" ? <AddPlayerList snapshot={adding.snapshot} onSaved={adding.onSaved} /> : null;

  if (isLocalMode) {
    return (
      <Sheet title="This table stays in this browser" onClose={onClose}>
        <p className="mt-2 text-gray-600">Player seats and the ledger are saved here. Use this device to play.</p>
        {adding ? <div className="mt-4 flex">{panelButton("add", "Add player")}</div> : null}
        {addList}
      </Sheet>
    );
  }

  return (
    <Sheet title="Invite players" onClose={onClose}>
      {/* Makes room for an open list, and comes back when it closes. */}
      {open ? null : (
        <div className="mx-auto mt-3.5 w-fit">
          <QRCodeSVG value={url} title={`QR code for room ${game.code}`} size={176} level="M" marginSize={2} bgColor="#ffffff" fgColor="#1d1a19" />
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--ante-soft) py-2 pr-2 pl-4">
        <p className="min-w-0">
          <span className="block text-sm text-gray-600">Or type this code</span>
          <strong className="text-2xl font-bold tracking-[0.12em]">{game.code}</strong>
        </p>
        <div className="ml-auto flex gap-1">
          <Button variant="secondary" className="size-[44px] shrink-0 bg-white! px-0!" aria-label="Copy code"
            onClick={(event) => void copy("code", game.code, event.currentTarget, "Room code copied.", "Couldn't copy the room code.")}>
            {copied === "code" ? <Check aria-hidden className="size-5" /> : <Copy aria-hidden className="size-5" />}
          </Button>
          <Button variant="secondary" className="size-[44px] shrink-0 bg-white! px-0!" aria-label="Share link" onClick={(event) => void share(event.currentTarget)}>
            {copied === "link" ? <Check aria-hidden className="size-5" /> : <Share2 aria-hidden className="size-5" />}
          </Button>
        </div>
      </div>
      <p role="status" className="text-center text-sm text-gray-600 not-empty:mt-2">{notice}</p>
      {isHost ? (
        <>
          <div className="mt-2 flex flex-wrap gap-2">
            {adding ? panelButton("add", "Add player") : null}
            {panelButton("friends", "Invite friends")}
          </div>
          {addList}
          {open === "friends" ? <FriendInviteList gameId={game.id} sent={invited} onSent={(id) => setInvited((current) => new Set(current).add(id))} /> : null}
        </>
      ) : null}
    </Sheet>
  );
}
