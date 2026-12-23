"use client";

import { useState, type KeyboardEvent } from "react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { lobbyNameKey, PLAYER_NAME_MAX_LENGTH, validatePlayerName } from "@/lib/name-validation";
import { MAX_REGULAR_SEATS, uniqueRosterNames } from "@/lib/regular-roster";

export default function RegularRoster({
  hostName, suggestions, selected, onChange, disabled, canShareSeats,
}: {
  hostName: string;
  suggestions: readonly string[];
  selected: readonly string[];
  onChange: (names: string[]) => void;
  disabled: boolean;
  canShareSeats: boolean;
}) {
  const [newName, setNewName] = useState("");
  const [newcomers, setNewcomers] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const names = uniqueRosterNames([...suggestions, ...newcomers, ...selected]);
  const selectedKeys = selected.map(lobbyNameKey);
  const full = selected.length >= MAX_REGULAR_SEATS;

  function addNewcomer() {
    const nameError = validatePlayerName(newName);
    const key = lobbyNameKey(newName);
    if (nameError) {
      setError(nameError);
    } else if (key === lobbyNameKey(hostName) || selectedKeys.includes(key)) {
      setError("This player is already included.");
    } else if (!full) {
      const existing = names.find((name) => lobbyNameKey(name) === key);
      const name = existing ?? newName.trim();
      if (!existing) setNewcomers([...newcomers, name]);
      onChange([...selected, name]);
      setNewName("");
      setError(null);
    }
  }

  function handleNewcomerKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    addNewcomer();
  }

  return (
    <fieldset disabled={disabled} className="rounded-lg border border-gray-200 bg-gray-50 p-3.5">
      <legend className="px-1 text-sm font-semibold text-gray-900">Players tonight</legend>
      <p className="text-xs leading-5 text-gray-600">
        Include the players who are coming. Their seats start at $0.
        {canShareSeats ? " To join on their phones, each player needs their private link from the Manage menu." : ""}
      </p>
      {names.length ? (
        <ul className="mt-2 divide-y divide-gray-200">
          {names.map((name) => {
            const key = lobbyNameKey(name);
            const checked = selectedKeys.includes(key);
            const isHost = key === lobbyNameKey(hostName);
            return (
              <li key={key}>
                <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-gray-900">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={(isHost || full) && !checked}
                    onChange={() => onChange(checked
                      ? selected.filter((regular) => lobbyNameKey(regular) !== key)
                      : [...selected, name])}
                    className="h-4 w-4 shrink-0 accent-gray-950"
                  />
                  <span className="min-w-0 break-words">{name}{isHost ? " (host)" : ""}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="mt-3 flex flex-wrap items-start gap-2">
        <div className="min-w-40 flex-1">
          <Input
            label="New player"
            value={newName}
            onChange={(event) => { setNewName(event.target.value); setError(null); }}
            onKeyDown={handleNewcomerKey}
            maxLength={PLAYER_NAME_MAX_LENGTH}
            disabled={full}
            error={error ?? undefined}
          />
        </div>
        <Button variant="secondary" className="mt-6" onClick={addNewcomer} disabled={full}>
          Include player
        </Button>
      </div>
      <p aria-live="polite" className="mt-2 text-xs text-gray-600">
        {selected.length} of {MAX_REGULAR_SEATS} additional seats selected
      </p>
    </fieldset>
  );
}
