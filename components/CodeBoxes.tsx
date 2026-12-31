"use client";

import { useEffect, useRef, type InputHTMLAttributes } from "react";
import { looksLikeRoomInvite, normalizeRoomCode, readRoomCodeEntry, ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { pastedSeatClaimPath } from "@/lib/seat-claim";

export interface CodeEntry {
  code: string;
  /** The route of a pasted private seat link, which keeps its claim. */
  claim: string | null;
  error: string | null;
  /** Something typed cannot be in a code. */
  dropped: boolean;
}

export const NO_CODE: CodeEntry = { code: "", claim: null, error: null, dropped: false };

/** Reads what was typed or pasted: a code, a game link or a private seat link. */
export function readCodeEntry(pasted: string): CodeEntry {
  // A whole invite message is read by the link it ends in.
  const raw = /https?:\/\/\S+$/i.exec(pasted.trim())?.[0] ?? pasted;
  try {
    const claim = pastedSeatClaimPath(raw, window.location.origin);
    if (claim) return { ...NO_CODE, code: normalizeRoomCode(claim), claim };
  } catch (error) {
    return { ...NO_CODE, error: (error as Error).message };
  }
  const code = readRoomCodeEntry(raw);
  if (code === null) return { ...NO_CODE, error: "That link has no room code. Paste the full invite link." };
  const dropped = !looksLikeRoomInvite(raw) && /[^A-HJ-NP-Z2-9\s-]/i.test(raw) && code !== raw.trim().toUpperCase();
  return { ...NO_CODE, code, dropped };
}

/** A room code as six boxes over one real input. */
export default function CodeBoxes({ entry, onText, error, id, "aria-describedby": describedBy, ...input }: {
  entry: CodeEntry;
  onText: (raw: string) => void;
  error?: string | null;
  id: string;
} & InputHTMLAttributes<HTMLInputElement>) {
  const field = useRef<HTMLInputElement>(null);
  const message = entry.error ?? error;

  // A keyboard that shortens the window can leave the boxes under it.
  useEffect(() => {
    const reveal = () => { if (document.activeElement === field.current) field.current?.scrollIntoView({ block: "nearest" }); };
    window.addEventListener("resize", reveal);
    return () => window.removeEventListener("resize", reveal);
  }, []);

  return (
    <div>
      <div className="group relative">
        <div aria-hidden="true" className="grid grid-cols-6 gap-1.5">
          {Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => (
            <span key={i} className={`flex h-[54px] items-center justify-center rounded-[10px] border bg-white text-2xl font-bold ${message ? "border-red-700" : "border-(--ante-field-border)"} ${i === Math.min(entry.code.length, ROOM_CODE_LENGTH - 1) ? "group-focus-within:outline-2 group-focus-within:outline-(--ante-ink)" : ""}`}>
              {entry.code[i]}
            </span>
          ))}
        </div>
        <input {...input} ref={field} id={id} value={entry.code} aria-label="Room code" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          aria-invalid={message ? true : undefined} aria-describedby={[message ? `${id}-error` : "", entry.dropped ? `${id}-note` : "", describedBy].filter(Boolean).join(" ") || undefined}
          className="absolute inset-0 size-full text-base opacity-0"
          onChange={(event) => onText(event.target.value)}
          // A paste replaces what is there, wherever the unseen caret is.
          onPaste={(event) => {
            event.preventDefault();
            const text = event.clipboardData.getData("text");
            if (text && !input.readOnly) onText(text);
          }}
          onSelect={(event) => {
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            if (selectionStart === selectionEnd && selectionStart !== value.length) event.currentTarget.setSelectionRange(value.length, value.length);
          }} />
      </div>
      {message ? <p id={`${id}-error`} role="alert" className="mt-1.5 text-sm text-red-700">{message}</p> : null}
      <p id={`${id}-note`} role="status" className="text-sm text-red-700 not-empty:mt-1.5">
        {entry.dropped ? "Some characters were removed. Check the host’s code or paste the invite link." : ""}
      </p>
    </div>
  );
}
