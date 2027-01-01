"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import type { BuyIn, GameSnapshot } from "@/lib/types";

function decisionText(entries: BuyIn[], decision: "approved" | "declined") {
  if (entries.length === 1) return `${entries[0].type === "rebuy" ? "Rebuy" : "Buy-in"} request ${decision}.`;
  return `${entries.length} requests ${decision}.`;
}

export function useRoomRequestFeedback(snapshot: GameSnapshot | null, playerId: string | undefined, quiet: boolean) {
  const { toast } = useToast();
  const previousSnapshot = useRef<{ snapshot: GameSnapshot; playerId: string } | null>(null);
  const announcedIds = useRef(new Set<string>());
  const [declinedEventIds, setDeclinedEventIds] = useState<ReadonlySet<string>>(new Set<string>());

  useEffect(() => {
    if (snapshot?.game.status !== "active" || !playerId) {
      previousSnapshot.current = null;
      return;
    }

    const previous = previousSnapshot.current;
    if (previous?.snapshot === snapshot && previous.playerId === playerId) return;
    previousSnapshot.current = { snapshot, playerId };
    const oldPending = previous?.playerId === playerId && previous.snapshot.game.id === snapshot.game.id
      ? previous.snapshot.buyIns.filter(entry => !entry.verified)
      : [];
    const currentIds = new Set(snapshot.buyIns.map(entry => entry.id));
    const approvedIds = new Set(snapshot.buyIns.filter(entry => entry.verified).map(entry => entry.id));
    for (const event of snapshot.events) {
      if (event.metadata.buy_in_id && (event.event_type === "buy_in_verified"
        || (event.event_type === "buy_in_updated" && event.metadata.verified_by_correction === true))) {
        approvedIds.add(event.metadata.buy_in_id);
      }
    }

    // Older removals do not record whether the entry was pending.
    const declined = snapshot.events.filter(event => {
      const id = event.metadata.buy_in_id;
      return event.event_type === "buy_in_removed" && !event.metadata.withdrawn && id && !currentIds.has(id)
        && !approvedIds.has(id) && oldPending.some(entry => entry.id === id);
    });
    if (declined.length) {
      setDeclinedEventIds(current => new Set([...current, ...declined.map(event => event.id)]));
    }

    if (quiet) return;
    const declinedIds = new Set(declined.map(event => event.metadata.buy_in_id));
    const ownPending = oldPending.filter(entry => entry.player_id === playerId && !announcedIds.current.has(entry.id));
    const approved = ownPending.filter(entry => approvedIds.has(entry.id));
    const rejected = ownPending.filter(entry => declinedIds.has(entry.id));
    if (!approved.length && !rejected.length) return;
    for (const entry of [...approved, ...rejected]) announcedIds.current.add(entry.id);
    const message = [
      approved.length ? decisionText(approved, "approved") : null,
      rejected.length ? decisionText(rejected, "declined") : null,
    ].filter(Boolean).join(" ");
    // An approval shows on the screen. A no does not.
    toast(message, rejected.length ? "info" : "quiet");
  }, [snapshot, playerId, quiet, toast]);

  return declinedEventIds;
}
