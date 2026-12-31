"use client";

import { useEffect, useRef, useState } from "react";
import { addHostPlayer, getEarlierNames } from "@/lib/data";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { lobbyNameKey, PLAYER_NAME_MAX_LENGTH } from "@/lib/name-validation";
import { randomUUID } from "@/lib/session";
import type { GameSnapshot } from "@/lib/types";
import PickList, { type PickRow } from "./PickList";
import RoomAmountInput from "./RoomAmountInput";

/** Seats people who have no phone: from this host's earlier games, or by a new name. */
export default function AddPlayerList({ snapshot, onSaved }: { snapshot: GameSnapshot; onSaved: () => Promise<void> }) {
  const gameId = snapshot.game.id;
  const [query, setQuery] = useState("");
  const [amount, setAmount] = useState(String(snapshot.game.buy_in_amount));
  const [earlier, setEarlier] = useState<string[]>([]);
  // Those added stay listed, so a second tap cannot fall on the next name.
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  // The same name and amount keep their key, so a retry after a lost reply cannot seat two.
  const requests = useRef(new Map<string, string>());

  useEffect(() => {
    let cancelled = false;
    // Without them a name can still be typed.
    void getEarlierNames(gameId).then((names) => { if (!cancelled) setEarlier(names); }, () => {});
    return () => { cancelled = true; };
  }, [gameId]);

  async function add(name: string) {
    const key = lobbyNameKey(name);
    if (inFlight.current || added.has(key)) return;
    setNotice("");
    const invalid = amount.trim() ? validateCurrencyAmount(amount) : "Enter an opening buy-in, or 0 to add it later.";
    if (invalid) { setError(invalid); return; }
    inFlight.current = true;
    setAdding(key);
    setError("");
    const signature = JSON.stringify([name, Number(amount)]);
    const operation = requests.current.get(signature) ?? randomUUID();
    requests.current.set(signature, operation);
    try {
      await addHostPlayer(gameId, name, Number(amount), operation);
      requests.current.delete(signature);
      setAdded((current) => new Set(current).add(key));
      setNotice(`${name} added.`);
      // The player is in: a failed refresh must not offer to add them again.
      void onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the player. Try again.");
    } finally {
      inFlight.current = false;
      setAdding(null);
    }
  }

  const seated = new Set(snapshot.players.map((player) => lobbyNameKey(player.name)));
  const names = earlier.filter((name) => {
    const key = lobbyNameKey(name);
    return !seated.has(key) || key === adding || added.has(key);
  });
  const typed = query.trim();
  const typedKey = lobbyNameKey(typed);
  const known = names.find((name) => lobbyNameKey(name) === typedKey);

  function row(name: string, isNew: boolean): PickRow & { player: string } {
    const key = lobbyNameKey(name);
    const done = added.has(key);
    return {
      player: name,
      key: isNew ? `new:${key}` : key,
      name: isNew && !done ? `Add “${name}”` : name,
      label: done ? `Added ${name}` : isNew ? `Add “${name}”` : `Add ${name}`,
      action: done ? "Added" : adding === key ? "Adding…" : isNew ? undefined : "Add",
      inert: done || adding !== null,
    };
  }

  const rows = names.filter((name) => lobbyNameKey(name).includes(typedKey)).map((name) => row(name, false));
  if (typedKey && !known) rows.push(row(typed, true));

  return (
    <PickList rows={rows} onPick={(picked) => void add(picked.player)} search={{
      label: "Player name",
      placeholder: "Name",
      value: query,
      maxLength: PLAYER_NAME_MAX_LENGTH,
      onChange: (value) => { setQuery(value); setError(""); },
      onEnter: () => { if (typed) void add(known ?? typed); },
      beside: (
        <label className="flex items-center gap-2 text-sm text-gray-600">
          Buy-in
          <span className="w-24">
            <RoomAmountInput aria-label="Opening buy-in" inputMode="decimal" value={amount}
              onChange={(event) => { setAmount(event.target.value); setError(""); }} />
          </span>
        </label>
      ),
    }}>
      {error ? <p role="alert" className="mt-1 text-sm text-red-700">{error}</p> : null}
      <p role="status" className="sr-only">{notice}</p>
    </PickList>
  );
}
