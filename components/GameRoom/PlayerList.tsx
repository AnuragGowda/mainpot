"use client";

import Button from "@/components/ui/Button";
import SwipeRow from "@/components/ui/SwipeRow";
import { formatMoney } from "@/lib/format";
import { playerVerifiedInvested } from "@/lib/game";
import type { GameSnapshot, Player } from "@/lib/types";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import { canCashOut, ReturnToTableButton } from "./HostPlayerControls";
import LeftPayment from "./LeftPayment";

export interface PlayerListProps {
  snapshot: GameSnapshot;
  currentPlayerId: string;
  isHost: boolean;
  /** Players with a one-tap entry still saving. */
  adding: ReadonlySet<string>;
  /** Shows a visible control for the sheet where there is no swiping. */
  onAdd: (player: Player) => void;
  onManage: (player: Player) => void;
  onCashOut: (player: Player) => void;
  onSaved: () => Promise<void>;
  paymentStatus: SettlementPaymentStatusState;
}

/** The host sees everyone with one-tap rebuys; a player sees the others. */
export default function PlayerList({ snapshot, currentPlayerId, isHost, adding, onAdd, onManage, onCashOut, onSaved, paymentStatus }: PlayerListProps) {
  const { game, players } = snapshot;
  const leftEarly = (player: Player) => snapshot.earlyCashOuts.find((item) => item.player_id === player.id && item.status === "locked");
  // Whoever left early goes to the bottom, so the others keep their place.
  const visible = players.filter((player) => isHost || player.id !== currentPlayerId)
    .sort((a, b) => Number(Boolean(leftEarly(a))) - Number(Boolean(leftEarly(b))));
  return (
    <ul aria-label="Players">
      {visible.map((player) => {
        const left = leftEarly(player);
        if (left) {
          const words = <><bdi className="text-lg font-semibold text-gray-950">{player.name}</bdi>, left with {formatMoney(left.cash_out_amount)}</>;
          return (
            <li key={player.id} className="flex min-h-[62px] flex-wrap items-center gap-x-3 border-t border-(--ante-border) py-1.5 wrap-anywhere lg:min-h-[68px]">
              {isHost ? (
                <button type="button" aria-haspopup="dialog" onClick={() => onManage(player)}
                  className="min-h-11 min-w-0 flex-[1_1_8rem] rounded-lg text-left text-gray-600 focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
                  {words}<span aria-hidden="true" className="ms-1.5 text-[#978d94]">›</span>
                </button>
              ) : <p className="min-w-0 flex-[1_1_8rem] text-gray-600">{words}</p>}
              <LeftPayment earlyCashOut={left} players={players} currentPlayerId={currentPlayerId} isHost={isHost} status={paymentStatus} />
            </li>
          );
        }
        const owed = snapshot.buyIns.filter((entry) => entry.player_id === player.id && entry.fronted_by_player_id);
        const status = player.left_at ? "Left" : "";
        const name = (
          <>
            <span className="block text-lg font-semibold wrap-anywhere">
              <bdi>{player.name}</bdi>{isHost && player.id === currentPlayerId ? " (you)" : ""}
              {isHost ? <span aria-hidden="true" className="ms-1.5 text-[#978d94]">›</span> : null}
            </span>
            {status ? <span className="block text-sm text-gray-600 lg:text-base">{status}</span> : null}
            {owed.map((entry) => (
              <span key={entry.id} className="block text-sm text-gray-600 lg:text-base">
                Owes <bdi>{players.find((item) => item.id === entry.fronted_by_player_id)?.name ?? "another player"}</bdi> {formatMoney(entry.amount)}
              </span>
            ))}
          </>
        );
        const amount = <span className="ms-auto text-lg font-semibold tabular-nums lg:text-xl">{formatMoney(playerVerifiedInvested(snapshot, player.id))}</span>;
        if (!isHost) {
          return (
            <li key={player.id} className="flex min-h-[50px] flex-wrap lg:min-h-[68px] items-center gap-3 border-t border-(--ante-border) py-1.5 wrap-anywhere">
              <div className="min-w-0 flex-[1_1_5rem]">{name}</div>
              {amount}
            </li>
          );
        }
        return (
          <li key={player.id} className="border-t border-(--ante-border)">
            <SwipeRow direction="left" label="Cash out" disabled={!canCashOut(snapshot, player)} onSwipe={() => onCashOut(player)}>
              <div className="flex min-h-[62px] flex-wrap items-center gap-3 py-1.5 lg:min-h-[68px] wrap-anywhere">
                <button type="button" aria-haspopup="dialog" onClick={() => onManage(player)}
                  className="flex min-h-11 min-w-0 flex-[1_1_8rem] flex-wrap items-center gap-x-3 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-(--ante-accent)">
                  <span className="min-w-0 flex-[1_1_5rem]">{name}</span>
                  {amount}
                </button>
                {player.left_at ? (
                  <ReturnToTableButton snapshot={snapshot} player={player} onSaved={onSaved} />
                ) : (
                  <Button variant="secondary" data-noswipe className="ms-auto tabular-nums" loading={adding.has(player.id)}
                    aria-label={`Add ${formatMoney(game.buy_in_amount)} for ${player.name}`} onClick={() => onAdd(player)}>
                    + {formatMoney(game.buy_in_amount)}
                  </Button>
                )}
              </div>
            </SwipeRow>
          </li>
        );
      })}
    </ul>
  );
}
