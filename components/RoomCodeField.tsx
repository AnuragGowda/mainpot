"use client";

import { useState } from "react";
import type { InputProps } from "@/components/ui/Input";
import Input from "@/components/ui/Input";
import { normalizeRoomCode } from "@/lib/roomcode";

export default function RoomCodeField({ onChange, ...props }: InputProps) {
  const [correction, setCorrection] = useState("");

  return (
    <Input
      label="Room code"
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="characters"
      className="h-14 text-center font-mono text-xl font-semibold uppercase tracking-[0.28em]"
      {...props}
      onChange={(event) => {
        const raw = event.currentTarget.value;
        const normalized = normalizeRoomCode(raw);
        const looksLikeLink = /[/\\]/.test(raw);
        const removed = /[^A-HJ-NP-Z2-9\s-]/i.test(raw) && normalized !== raw.trim().toUpperCase();
        if (looksLikeLink) {
          setCorrection(normalized ? "" : "That link has no room code. Paste the full invite link.");
        } else {
          setCorrection(removed ? "Some characters were removed. Check the host’s code or paste the invite link." : "");
        }
        onChange?.(event);
      }}
      hint={(
        <>
          <p>Six characters, e.g. <bdi className="font-mono font-semibold">ABC234</bdi>.</p>
          <p>Codes never use 0, 1, I or O.</p>
          <div role="status">
            {correction ? <p className="mt-1 font-medium text-red-700">{correction}</p> : null}
          </div>
        </>
      )}
    />
  );
}
