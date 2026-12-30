"use client";

import Button from "@/components/ui/Button";
import { formatMoney } from "@/lib/format";
import { playerVerifiedInvested } from "@/lib/game";
import type { GameSnapshot, Player } from "@/lib/types";
import { ReturnToTableButton } from "./HostPlayerControls";

export interface PlayerListProps {
  snapshot: GameSnapshot;
  currentPlayerId: string;
  isHost: boolean;
  /** Players with a one-tap entry still saving. */
  adding: ReadonlySet<string>;
  onAdd: (player: Player) => void;
  onManage: (player: Player) => void;
  onSaved: () => Promise<void>;
}

/** The host sees everyone with one-tap rebuys; a player sees the others. */
export default function PlayerList({ snapshot, currentPlayerId, isHost, adding, onAdd, onManage, onSaved }: PlayerListProps) {
  const { game, players } = snapshot;
  const visible = isHost ? players : players.filter((player) => player.id !== currentPlayerId);
  return (
    <ul aria-label="Players">
      {visible.map((player) => {
        const cashedOut = snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status === "locked");
        const owed = snapshot.buyIns.filter((entry) => entry.player_id === player.id && entry.fronted_by_player_id);
        const status = cashedOut ? "Cashed out" : player.left_at ? "Left" : "";
        const name = (
          <>
            <span className="block text-lg font-semibold wrap-anywhere">
              <bdi>{player.name}</bdi>{isHost && player.id === currentPlayerId ? " (you)" : ""}
            </span>
            {status ? <span className="block text-sm text-gray-600">{status}</span> : null}
            {owed.map((entry) => (
              <span key={entry.id} className="block text-sm text-gray-600">
                Owes {players.find((item) => item.id === entry.fronted_by_player_id)?.name ?? "another player"} {formatMoney(entry.amount)}
              </span>
            ))}
          </>
        );
        const amount = <span className="ms-auto text-lg font-semibold tabular-nums">{formatMoney(playerVerifiedInvested(snapshot, player.id))}</span>;
        return (
          <li key={player.id} className="flex min-h-[58px] flex-wrap items-center gap-3 border-t border-(--ante-border) py-1.5 wrap-anywhere">
            {isHost ? (
              <>
                <button type="button" aria-haspopup="dialog" onClick={() => onManage(player)}
                  className="flex min-h-11 min-w-0 flex-[1_1_8rem] flex-wrap items-center gap-x-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
                  <span className="min-w-0 flex-[1_1_5rem]">{name}</span>
                  {amount}
                </button>
                {player.left_at ? (
                  <ReturnToTableButton snapshot={snapshot} player={player} onSaved={onSaved} />
                ) : cashedOut ? null : (
                  <Button variant="secondary" className="ms-auto tabular-nums" loading={adding.has(player.id)}
                    aria-label={`Add ${formatMoney(game.buy_in_amount)} for ${player.name}`} onClick={() => onAdd(player)}>
                    + {formatMoney(game.buy_in_amount)}
                  </Button>
                )}
              </>
            ) : (
              <>
                <div className="min-w-0 flex-[1_1_5rem]">{name}</div>
                {amount}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
