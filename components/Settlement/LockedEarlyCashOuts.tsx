import { formatCurrency, formatSignedNet } from "@/lib/format";
import type { Transfer } from "@/lib/settlement";
import type { EarlyCashOut, Player } from "@/lib/types";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import TransferList from "./TransferList";

export default function LockedEarlyCashOuts({
  cashOuts,
  payments,
  players,
  currentPlayerId,
  isHost,
  paymentStatus,
}: {
  cashOuts: EarlyCashOut[];
  payments: { earlyCashOut: EarlyCashOut; transfer: Transfer }[];
  players: Player[];
  currentPlayerId: string | null;
  isHost: boolean;
  paymentStatus: SettlementPaymentStatusState;
}) {
  if (!cashOuts.length) return null;

  return (
    <section aria-labelledby="locked-early-cash-outs">
      <h2 id="locked-early-cash-outs" className="mb-2 text-sm font-semibold text-gray-950">Early cash-outs</h2>
      <div className="divide-y divide-gray-200 border-t border-gray-200">
        {cashOuts.map((cashOut) => {
          const player = players.find(({ id }) => id === cashOut.player_id);
          const bank = players.find(({ id }) => id === cashOut.bank_player_id);
          const payment = payments.find(({ earlyCashOut }) => earlyCashOut.id === cashOut.id);
          return (
            <article key={cashOut.id} className="space-y-2 py-3">
              <h3 className="text-sm font-semibold text-gray-950"><bdi>{player?.name ?? "Player unavailable"}</bdi></h3>
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-700">
                <span>Final chips <strong className="tabular-nums">{formatCurrency(cashOut.cash_out_amount)}</strong></span>
                <span>Locked result <strong className="tabular-nums">{cashOut.net_amount == null ? "Unavailable" : formatSignedNet(cashOut.net_amount)}</strong></span>
              </p>
              {bank ? <p className="text-sm text-gray-700">Confirmed by <bdi>{bank.name}</bdi>.</p> : null}
              {payment ? (
                <TransferList
                  transfers={[payment.transfer]}
                  gameId={cashOut.game_id}
                  mode="early_exit"
                  currentPlayerId={currentPlayerId}
                  isHost={isHost}
                  earlyCashOut={cashOut}
                  paymentStatus={paymentStatus}
                  inLedger
                />
              ) : (
                <p className="text-sm text-gray-700">
                  {cashOut.net_amount === 0 ? "No early payment needed." : "Locked early cash-out payment details are unavailable."}
                </p>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
