"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import type { Player } from "@/lib/types";

/** Players who can take over: active, and holding their own device. */
export function hostCandidates(players: Player[], currentPlayerId: string): Player[] {
  return players.filter((player) => player.id !== currentPlayerId && !player.left_at && player.session_id !== null);
}

/** Requires an active successor before the current host can leave an active table. */
export default function HostLeaveSheet({ players, currentPlayerId, leaving, onConfirm, onClose }: {
  players: Player[];
  currentPlayerId: string;
  leaving: boolean;
  onConfirm: (nextHostId: string) => void;
  onClose: () => void;
}) {
  const candidates = hostCandidates(players, currentPlayerId);
  const [selected, setSelected] = useState("");
  const nextHostId = candidates.some((player) => player.id === selected) ? selected : (candidates[0]?.id ?? "");
  return (
    <Sheet title="Choose the next host" onClose={onClose} busy={leaving}>
      <p className="mt-2 text-gray-600">An active player must take over the ledger and end-game controls before you leave.</p>
      <label className="mt-4 block font-semibold">
        New host
        <select value={nextHostId} disabled={leaving} onChange={(event) => setSelected(event.target.value)}
          className="mt-2 h-12 w-full rounded-lg border border-(--ante-field-border) bg-white px-3 font-normal">
          {candidates.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}
        </select>
      </label>
      <Button fullWidth variant="danger" className="mt-4 h-12!" loading={leaving} disabled={!nextHostId} onClick={() => onConfirm(nextHostId)}>
        Transfer &amp; leave
      </Button>
    </Sheet>
  );
}
